// Proves on the real charting library that a selected toolbar control is told apart by its fill, not
// only by its text colour: the interval buttons, the starred chart types, the active drawing tool and
// the starred drawing-tools bar (docs/runtime-guardrails.md §4). For the desktop chart in both themes
// and the phone chart in the light theme it works the controls through the library's own UI and reads
// one screenshot pixel of each control's plate, clear of its label. It fails unless exactly the
// selected control is painted in the selected fill and every other one in the canvas colour, unless an
// unselected interval under the pointer stays lighter, and unless choosing an interval leaves every
// button where it was. Chromium only:
// node apps/terminal/tests/browser/chart-selected-state-probe.mjs <origin> [screenshot directory]
import { chromium } from "@playwright/test";

const origin = (process.argv[2] ?? "http://localhost:3005").replace(/\/+$/, "");
const screenshots = process.argv[3];
// Fills composited over the canvas (#ffffff light, #0f1a1f dark) of the two theme stylesheets.
const PAINT = {
	light: { canvas: [255, 255, 255], hover: [240, 240, 242], selected: [220, 220, 221], selectedHover: [208, 209, 210] },
	dark: { canvas: [15, 26, 31], hover: [29, 40, 44], selected: [48, 58, 63], selectedHover: [59, 68, 73] },
};
const PIXEL_RATIO = 2;
const FRAME = 'iframe[id^="tradingview_"]';
const INTERVALS = "#header-toolbar-intervals [role=radio]";
const CHART_TYPES = "#header-toolbar-chart-styles [role=radio]";
const TOOLS = '.layout__area--left button[class*="isTransparent-"][aria-pressed]';
const STARRED = ".tv-favorited-drawings-toolbar__widget";

const browser = await chromium.launch({ headless: true });
const decoder = await browser.newPage();
const failures = [];
const results = [];

async function readControls(page, selector) {
	const image = (await page.screenshot()).toString("base64");
	const controls = await page.evaluate(
		([frame, target]) => {
			const element = document.querySelector(frame);
			const origin = element.getBoundingClientRect();
			return [...element.contentDocument.querySelectorAll(target)].map((node) => {
				const box = node.getBoundingClientRect();
				const plate = node.querySelector('[class*="bg-"]')?.getBoundingClientRect() ?? box;
				const inset = node.matches(".tv-favorited-drawings-toolbar__widget") ? 4 : 2;
				return {
					name: node.dataset.value ?? node.getAttribute("aria-label") ?? node.dataset.name ?? "",
					selected: node.matches('[aria-checked="true"], [aria-pressed="true"], .i-active'),
					x: box.x,
					width: box.width,
					point: [origin.x + plate.x + inset, origin.y + plate.y + plate.height / 2],
				};
			});
		},
		[FRAME, selector],
	);
	const colours = await decoder.evaluate(
		async ([source, points, scale]) => {
			const picture = new Image();
			picture.src = `data:image/png;base64,${source}`;
			await picture.decode();
			const canvas = new OffscreenCanvas(picture.width, picture.height);
			const context = canvas.getContext("2d");
			context.drawImage(picture, 0, 0);
			return points.map(([x, y]) => [...context.getImageData(x * scale, y * scale, 1, 1).data.slice(0, 3)]);
		},
		[image, controls.map((control) => control.point), PIXEL_RATIO],
	);
	return controls.map((control, index) => ({ ...control, painted: colours[index] }));
}

function isPainted(control, colour) {
	return control !== undefined && control.painted.every((channel, index) => Math.abs(channel - colour[index]) <= 2);
}

function check(step, condition, detail) {
	results.push({ step, ok: Boolean(condition) });
	if (!condition) failures.push({ step, detail });
}

function checkSelected(step, theme, controls, { name, fill = PAINT[theme].selected } = {}) {
	const selected = controls.filter((control) => control.selected);
	check(
		step,
		selected.length === 1 &&
			(name === undefined || selected[0].name === name) &&
			controls.every((control) => isPainted(control, control.selected ? fill : PAINT[theme].canvas)),
		controls,
	);
}

async function openChart(theme, phone) {
	const context = await browser.newContext(
		phone
			? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: PIXEL_RATIO }
			: { viewport: { width: 1440, height: 1200 }, deviceScaleFactor: PIXEL_RATIO },
	);
	await context.addInitScript((value) => {
		localStorage.setItem("global-settings-v2", JSON.stringify({ state: { theme: value }, version: 0 }));
	}, theme);
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	await page.goto(`${origin}/trade/BTC`, { waitUntil: "domcontentloaded" });
	if (phone) await page.getByRole("button", { name: "Markets", exact: true }).tap();
	const frame = page.frameLocator(FRAME);
	await frame.locator(INTERVALS).first().waitFor({ timeout: 45_000 });
	await page.waitForTimeout(1_500);
	return { page, frame };
}

async function park(page) {
	const box = await page.locator(FRAME).boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.waitForTimeout(250);
}

async function capture(page, name, height) {
	if (!screenshots) return;
	const box = await page.locator(FRAME).boundingBox();
	await page.screenshot({
		path: `${screenshots}/${name}.png`,
		clip: { x: box.x, y: box.y, width: Math.min(box.width, 440), height },
	});
}

async function checkIntervals(page, frame, label, theme, phone) {
	const before = await readControls(page, INTERVALS);
	// A tapped button keeps the browser's :hover until the next tap elsewhere.
	const fill = phone ? PAINT[theme].selectedHover : PAINT[theme].selected;
	checkSelected(`${label}: initial interval`, theme, before);
	for (const value of ["240", "1D"]) {
		const button = frame.locator(`${INTERVALS}[data-value="${value}"]`);
		await (phone ? button.tap() : button.click());
		await page.waitForTimeout(400);
		if (!phone) {
			checkSelected(`${label}: ${value} under the pointer`, theme, await readControls(page, INTERVALS), {
				name: value,
				fill: PAINT[theme].selectedHover,
			});
			await park(page);
		}
		const after = await readControls(page, INTERVALS);
		checkSelected(`${label}: ${value} at rest`, theme, after, { name: value, fill });
		check(
			`${label}: ${value} moves no button`,
			after.every((control, index) => control.x === before[index].x && control.width === before[index].width),
			{ before, after },
		);
		await capture(page, `${label}-${value}`, 80);
	}
	if (phone) return;
	await frame.locator(`${INTERVALS}[data-value="5"]`).hover();
	await page.waitForTimeout(250);
	const hovering = await readControls(page, INTERVALS);
	check(
		`${label}: an unselected interval under the pointer stays lighter than the selected one`,
		hovering.every((control) => {
			if (control.name === "5") return !control.selected && isPainted(control, PAINT[theme].hover);
			return isPainted(control, control.selected ? PAINT[theme].selected : PAINT[theme].canvas);
		}) && hovering.filter((control) => control.selected).length === 1,
		hovering,
	);
	await capture(page, `${label}-hover-other`, 80);
}

async function star(page, frame, opener, row) {
	await frame.locator(opener).click();
	await frame.locator(row).hover();
	await frame.locator(row).getByRole("button").click();
	await page.keyboard.press("Escape");
}

async function checkChartTypes(page, frame, label, theme) {
	for (const type of ["bar", "candle"]) {
		const opener = "#header-toolbar-chart-styles button:not([role=radio])";
		await star(page, frame, opener, `[data-name=menu-inner] [data-value=${type}]`);
	}
	await park(page);
	checkSelected(`${label}: starred chart type`, theme, await readControls(page, CHART_TYPES), { name: "candle" });
	await capture(page, `${label}-chart-type`, 80);
}

async function checkDrawingTools(page, frame, label, theme) {
	checkSelected(`${label}: initial drawing tool`, theme, await readControls(page, TOOLS));
	for (const tool of ["LineToolTrendLine", "LineToolRay"]) {
		const opener = '.layout__area--left [class*="arrow-"] >> nth=1';
		await star(page, frame, opener, `[data-role=menuitem][data-name=${tool}]`);
	}
	await frame.locator(TOOLS).nth(1).click();
	await park(page);
	const [tools, starred] = [await readControls(page, TOOLS), await readControls(page, STARRED)];
	checkSelected(`${label}: chosen drawing tool`, theme, tools, { name: tools[1].name });
	checkSelected(`${label}: the same tool in the starred bar`, theme, starred, {
		name: "FavoriteToolbarLineToolTrendLine",
	});
	await capture(page, `${label}-drawing`, 460);
}

const SURFACES = [
	{ label: "desktop-light", theme: "light", phone: false },
	{ label: "desktop-dark", theme: "dark", phone: false },
	{ label: "phone-light", theme: "light", phone: true },
];

try {
	await Promise.all(
		SURFACES.map(async ({ label, theme, phone }) => {
			try {
				const { page, frame } = await openChart(theme, phone);
				await checkIntervals(page, frame, label, theme, phone);
				if (phone) return;
				await checkChartTypes(page, frame, label, theme);
				await checkDrawingTools(page, frame, label, theme);
			} catch (error) {
				failures.push({ step: `${label}: did not finish`, detail: String(error).slice(0, 600) });
			}
		}),
	);
} finally {
	await browser.close();
}
console.log(JSON.stringify({ ok: failures.length === 0, results, failures }, null, 2));
process.exitCode = failures.length === 0 ? 0 : 1;

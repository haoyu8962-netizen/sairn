// Proves on the real charting library that a selected toolbar control is told apart by its fill, not
// only by its text colour: the interval buttons, the starred chart types, the active drawing tool and
// the starred drawing-tools bar (docs/runtime-guardrails.md §4). For the desktop chart in both themes
// and the phone chart in the light theme it works the controls through the library's own UI, reads the
// painted fill of each one and fails unless exactly the selected one carries the selected fill, unless
// an unselected interval under the pointer stays lighter, and unless choosing an interval leaves every
// button where it was. It reads computed styles in Chromium, not pixels:
// node apps/terminal/tests/browser/chart-selected-state-probe.mjs <origin> [screenshot directory]
import { chromium } from "@playwright/test";

const origin = (process.argv[2] ?? "http://localhost:3005").replace(/\/+$/, "");
const screenshots = process.argv[3];
const SELECTED = { light: "rgba(21, 23, 30, 0.15)", dark: "rgba(237, 238, 242, 0.15)" };
const SELECTED_HOVER = { light: "rgba(21, 23, 30, 0.2)", dark: "rgba(237, 238, 242, 0.2)" };
const HOVER = { light: "rgba(0, 6, 38, 0.06)", dark: "rgba(255, 255, 255, 0.06)" };
const FRAME = 'iframe[id^="tradingview_"]';
const INTERVALS = "#header-toolbar-intervals [role=radio]";
const CHART_TYPES = "#header-toolbar-chart-styles [role=radio]";
const TOOLS = '.layout__area--left button[class*="isTransparent-"][aria-pressed]';
const STARRED = ".tv-favorited-drawings-toolbar__widget";

const failures = [];
const results = [];

function readFills(page, selector) {
	return page.evaluate(
		([frame, target]) => {
			const view = document.querySelector(frame).contentWindow;
			return [...view.document.querySelectorAll(target)].map((node) => {
				const plate = node.querySelector('[class*="bg-"]');
				const style = view.getComputedStyle(plate ?? node, plate ? undefined : "::before");
				const { x, width } = node.getBoundingClientRect();
				return {
					name: node.dataset.value ?? node.getAttribute("aria-label") ?? node.dataset.name ?? "",
					selected: node.matches('[aria-checked="true"], [aria-pressed="true"], .i-active'),
					fill: plate || style.content !== "none" ? style.backgroundColor : "none",
					x,
					width,
				};
			});
		},
		[FRAME, selector],
	);
}

function check(step, condition, detail) {
	results.push({ step, ok: Boolean(condition) });
	if (!condition) failures.push({ step, detail });
}

function checkSelected(step, fill, controls, name) {
	const filled = controls.filter((control) => ![undefined, "none", "rgba(0, 0, 0, 0)"].includes(control.fill));
	check(
		step,
		filled.length === 1 && filled[0].selected && filled[0].fill === fill && (!name || filled[0].name === name),
		controls,
	);
}

async function openChart(browser, theme, phone) {
	const context = await browser.newContext(
		phone
			? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
			: { viewport: { width: 1440, height: 1200 }, deviceScaleFactor: 2 },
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
	const before = await readFills(page, INTERVALS);
	// A tapped button keeps the browser's :hover until the next tap elsewhere.
	const restingFill = phone ? SELECTED_HOVER[theme] : SELECTED[theme];
	checkSelected(`${label}: initial interval`, SELECTED[theme], before);
	for (const value of ["240", "1D"]) {
		const button = frame.locator(`${INTERVALS}[data-value="${value}"]`);
		await (phone ? button.tap() : button.click());
		await page.waitForTimeout(400);
		if (!phone) {
			const hovered = (await readFills(page, INTERVALS)).find((control) => control.selected);
			check(`${label}: ${value} under the pointer`, hovered?.fill === SELECTED_HOVER[theme], hovered);
			await park(page);
		}
		const after = await readFills(page, INTERVALS);
		checkSelected(`${label}: ${value} at rest`, restingFill, after, value);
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
	const hovering = await readFills(page, INTERVALS);
	check(
		`${label}: an unselected interval under the pointer stays lighter than the selected one`,
		hovering.find((control) => control.name === "5")?.fill === HOVER[theme] &&
			hovering.find((control) => control.selected)?.fill === SELECTED[theme],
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
	checkSelected(`${label}: starred chart type`, SELECTED[theme], await readFills(page, CHART_TYPES));
	await capture(page, `${label}-chart-type`, 80);
}

async function checkDrawingTools(page, frame, label, theme) {
	checkSelected(`${label}: initial drawing tool`, SELECTED[theme], await readFills(page, TOOLS));
	for (const tool of ["LineToolTrendLine", "LineToolRay"]) {
		const opener = '.layout__area--left [class*="arrow-"] >> nth=1';
		await star(page, frame, opener, `[data-role=menuitem][data-name=${tool}]`);
	}
	await frame.locator(TOOLS).nth(1).click();
	await park(page);
	const [tools, starred] = [await readFills(page, TOOLS), await readFills(page, STARRED)];
	checkSelected(`${label}: chosen drawing tool`, SELECTED[theme], tools, tools[1].name);
	checkSelected(`${label}: the same tool in the starred bar`, SELECTED[theme], starred);
	await capture(page, `${label}-drawing`, 460);
}

const SURFACES = [
	{ label: "desktop-light", theme: "light", phone: false },
	{ label: "desktop-dark", theme: "dark", phone: false },
	{ label: "phone-light", theme: "light", phone: true },
];

const browser = await chromium.launch({ headless: true });
try {
	await Promise.all(
		SURFACES.map(async ({ label, theme, phone }) => {
			try {
				const { page, frame } = await openChart(browser, theme, phone);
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

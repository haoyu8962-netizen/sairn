import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

// Connection dialog control stability (docs/layout-integrity.md, .claude/rules/style-ui-guide.md
// "State changes inside an open dialog"). Every state change is driven through the fixture's real
// callbacks: a dispatched `beforeinstallprompt` / `appinstalled` event, the camera stand-in's decode
// callback, and the Agent registration and legal acceptance states the real hooks would report.
// Input path: Playwright protocol input and script-dispatched events in Chromium; no wallet, camera
// or network is involved. The config runs the fixture with mobile pairing on: the Link Desktop
// Wallet entry and the scanner exist only then.
//
// Set CONNECTION_SHIFT_RECORD=1 to print the control-replacement readings instead of comparing them
// with REPLACEMENTS (used to read the operator's options; never in CI).

const PAGE = "/connection-dialog-shift.html";
const RECORD = process.env.CONNECTION_SHIFT_RECORD === "1";
const TOLERANCE_PX = 0.5;
const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const MAIN_LOCALES = ["en", "ar", "ru"] as const;
const THEMES = ["dark", "light"] as const;
const DRAWER_VIEWPORTS = [
	{ width: 390, height: 844 },
	{ width: 375, height: 667 },
	{ width: 320, height: 568 },
	{ width: 667, height: 375 },
	{ width: 568, height: 320 },
] as const;
const DESKTOP_VIEWPORTS = [
	{ width: 1440, height: 900 },
	{ width: 1100, height: 800 },
	{ width: 1001, height: 700 },
] as const;
const FONT_SPECS = [
	"400 11px",
	"400 12px",
	"500 12px",
	"400 13px",
	"500 13px",
	"400 14px",
	"500 14px",
	"600 14px",
	"700 14px",
	"500 16px",
	"700 17px",
	"400 20px",
	"700 20px",
];

interface Viewport {
	width: number;
	height: number;
}

interface ControlReading {
	key: string;
	label: string;
	before: { x: number; y: number; width: number; height: number };
	maxMove: number;
	connected: boolean;
	inViewport: boolean;
	hits: number;
}

interface ChangeResult {
	readings: (ControlReading & { relaxed: boolean })[];
	replacements: string[];
}

declare global {
	interface Window {
		__shiftProbe: {
			start: () => number;
			stop: () => { readings: ControlReading[]; replacements: string[] };
			overflowed: () => boolean;
			topControlAt: (x: number, y: number) => string | null;
			controls: () => ControlReading[];
		};
	}
}

function installProbe() {
	const SELECTOR =
		'button, a[href], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"]), [contenteditable]';
	interface Tracked {
		element: Element;
		key: string;
		label: string;
		before: DOMRect;
		points: { x: number; y: number }[];
		maxMove: number;
	}
	let tracked: Tracked[] = [];
	let frame = 0;
	function dialog() {
		const dialogs = [...document.querySelectorAll('[role="dialog"]')];
		return dialogs.at(-1) ?? null;
	}
	function labelOf(element: Element) {
		return (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/gu, " ").trim();
	}
	function roleOf(element: Element) {
		if (element.getAttribute("role") === "checkbox") return "checkbox";
		if (element.tagName === "A") return "link";
		if (element.tagName === "BUTTON") return "button";
		return "other";
	}
	function isRendered(element: Element) {
		const rect = element.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return false;
		const style = getComputedStyle(element);
		return style.visibility === "visible" && style.display !== "none";
	}
	function renderedControls() {
		const root = dialog();
		if (!root) return [];
		return [...root.querySelectorAll(SELECTOR)].filter(isRendered);
	}
	function keyed(elements: Element[]) {
		const counts = new Map<string, number>();
		return elements.map((element) => {
			const role = roleOf(element);
			const index = counts.get(role) ?? 0;
			counts.set(role, index + 1);
			return { element, key: `${role}${index}` };
		});
	}
	function interactiveAt(x: number, y: number) {
		return document.elementFromPoint(x, y)?.closest(SELECTOR) ?? null;
	}
	function pointsOf(element: Element) {
		const lines = [...element.getClientRects()];
		if (lines.length > 1) return lines.map((line) => ({ x: line.left + line.width / 2, y: line.top + line.height / 2 }));
		const rect = element.getBoundingClientRect();
		const points: { x: number; y: number }[] = [];
		for (const fx of [0.15, 0.5, 0.85]) {
			for (const fy of [0.15, 0.5, 0.85]) points.push({ x: rect.left + rect.width * fx, y: rect.top + rect.height * fy });
		}
		return points;
	}
	function read(entry: Tracked): ControlReading {
		const rect = entry.element.getBoundingClientRect();
		const points = pointsOf(entry.element);
		const hitCount = points.filter((point) => interactiveAt(point.x, point.y) === entry.element).length;
		return {
			key: entry.key,
			label: entry.label,
			before: { x: entry.before.x, y: entry.before.y, width: entry.before.width, height: entry.before.height },
			maxMove: entry.maxMove,
			connected: entry.element.isConnected,
			inViewport:
				rect.top >= -0.5 && rect.left >= -0.5 && rect.bottom <= innerHeight + 0.5 && rect.right <= innerWidth + 0.5,
			hits: hitCount === points.length ? 9 : hitCount,
		};
	}
	function sample() {
		for (const entry of tracked) {
			if (!entry.element.isConnected) continue;
			const rect = entry.element.getBoundingClientRect();
			entry.maxMove = Math.max(
				entry.maxMove,
				Math.abs(rect.x - entry.before.x),
				Math.abs(rect.y - entry.before.y),
				Math.abs(rect.width - entry.before.width),
				Math.abs(rect.height - entry.before.height),
			);
		}
		frame = requestAnimationFrame(sample);
	}
	window.__shiftProbe = {
		start() {
			tracked = keyed(renderedControls()).map(({ element, key }) => ({
				element,
				key,
				label: labelOf(element),
				before: element.getBoundingClientRect(),
				points: pointsOf(element),
				maxMove: 0,
			}));
			if (tracked.length === 0) throw new Error("No controls in the open dialog");
			frame = requestAnimationFrame(sample);
			return tracked.length;
		},
		stop() {
			cancelAnimationFrame(frame);
			sample();
			cancelAnimationFrame(frame);
			const before = new Map(tracked.map((entry) => [entry.element, entry.key]));
			const added = keyed(renderedControls().filter((element) => !before.has(element)));
			const after = new Map([...before, ...added.map(({ element, key }) => [element, `new-${key}`] as const)]);
			const replacements = new Set<string>();
			for (const entry of tracked) {
				for (const point of entry.points) {
					const top = interactiveAt(point.x, point.y);
					if (top && top !== entry.element) replacements.add(`${entry.key}>${after.get(top) ?? "outside"}`);
				}
			}
			return { readings: tracked.map(read), replacements: [...replacements].sort() };
		},
		overflowed() {
			const root = dialog();
			if (!root) return false;
			return [root, ...root.querySelectorAll("*")].some((element) => {
				const overflowY = getComputedStyle(element).overflowY;
				return (overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight + 1;
			});
		},
		topControlAt(x, y) {
			const element = interactiveAt(x, y);
			return element ? labelOf(element) : null;
		},
		controls() {
			return keyed(renderedControls()).map(({ element, key }) =>
				read({
					element,
					key,
					label: labelOf(element),
					before: element.getBoundingClientRect(),
					points: [],
					maxMove: 0,
				}),
			);
		},
	};
}

async function frames(page: Page, count: number) {
	await page.evaluate(
		(total) =>
			new Promise<void>((resolve) => {
				let left = total;
				function tick() {
					left -= 1;
					if (left <= 0) resolve();
					else requestAnimationFrame(tick);
				}
				requestAnimationFrame(tick);
			}),
		count,
	);
}

// Loads every face the dialogs draw with for the text on the page, then waits for the font set, so
// no reading starts while a webfont is still swapping in (a late face moved a link by 7.94px).
async function loadFonts(page: Page) {
	await page.evaluate(async (specs) => {
		const sample = document.body.innerText;
		for (const spec of specs) {
			const faces = await document.fonts.load(`${spec} "IBM Plex Sans Variable"`, sample);
			if (faces.length === 0) throw new Error(`No IBM Plex Sans face matched ${spec}`);
		}
		await document.fonts.ready;
		if (document.fonts.status !== "loaded") throw new Error(`Font set is ${document.fonts.status}`);
	}, FONT_SPECS);
}

async function settle(page: Page) {
	await expect(page.getByRole("dialog")).toBeVisible();
	await loadFonts(page);
	await expect
		.poll(
			async () => {
				const first = await page.getByRole("dialog").boundingBox();
				await frames(page, 6);
				const second = await page.getByRole("dialog").boundingBox();
				return (
					JSON.stringify(first) === JSON.stringify(second) &&
					(await page.getByRole("dialog").evaluate((node) => getComputedStyle(node).opacity === "1"))
				);
			},
			{ timeout: 10_000 },
		)
		.toBe(true);
}

async function open(page: Page, query: Record<string, string>, viewport: Viewport) {
	await page.setViewportSize(viewport);
	await page.addInitScript(installProbe);
	await page.goto(`${PAGE}?${new URLSearchParams(query)}`);
	const theme = query.theme ?? "dark";
	await expect(page.locator("[data-fixture-ready]")).toHaveCount(1);
	const rootState = await page.evaluate(() => ({
		theme: ["dark", "light"].filter((name) => document.documentElement.classList.contains(name)),
		surface: getComputedStyle(document.querySelector("[data-fixture-ready]") as Element).backgroundColor,
		dir: document.documentElement.dir,
		lang: document.documentElement.lang,
	}));
	expect(rootState).toEqual({
		theme: [theme],
		surface: theme === "dark" ? "rgb(15, 26, 31)" : "rgb(255, 255, 255)",
		dir: query.locale === "ar" ? "rtl" : "ltr",
		lang: query.locale,
	});
}

// Cells whose dialog, once the change has added to it, no longer fits under its maximum height and
// scrolls. Each key names the scenario and viewport and lists the languages in which that happens
// (read 2026-12-08); there the added content has to push something, so movement is read, not held to
// zero, except for the scanner, whose two buttons are held still even then. A listed language that
// does not scroll, or an unlisted one that does, fails.
const SCROLLS_AFTER_CHANGE: Record<string, readonly string[]> = {
	"establish-error@568x320": ["en", "ru"],
	"legal-error@320x568": ["en", "es", "fr", "id", "ja", "pt", "ru", "tr", "vi"],
	"legal-error@568x320": ["ar", "en", "ru"],
	"legal-error@667x375": ["ar", "en", "ru"],
	"legal-submitting@320x568": ["ru"],
	"scan-error@320x568": ["fr", "ru"],
	"scan-error@568x320": ["ar", "en", "ru"],
	"scan-error@667x375": ["ar", "en", "ru"],
};

// Cells in which, after the change, a point of a control's former box (nine points, or the centre of
// each line box of a wrapped link) lands on another control. Key: scenario@viewport@locale, the same
// in both themes. Value: "former>now", controls named by role and order among the controls present
// before the change ("new-" for a control the change added, numbered among the added ones). In the
// trading-connection dialog checkbox0 is Stay Connected and new-button0 is Reset trading connection.
// Pending an operator decision (docs/layout-integrity.md); every other cell must stay empty.
const REPLACEMENTS: Record<string, readonly string[]> = {
	"establish-error@1000x701@en": ["checkbox0>new-button0"],
	"establish-error@1001x700@ar": ["checkbox0>new-button0"],
	"establish-error@1001x700@hi": ["checkbox0>new-button0"],
	"establish-error@1001x700@id": ["checkbox0>new-button0"],
	"establish-error@1001x700@ko": ["checkbox0>new-button0"],
	"establish-error@1001x700@zh": ["checkbox0>new-button0"],
	"establish-error@1001x700@zh-TW": ["checkbox0>new-button0"],
	"establish-error@1100x800@ar": ["checkbox0>new-button0"],
	"establish-error@1440x900@ar": ["checkbox0>new-button0"],
	"establish-error@568x320@ar": ["checkbox0>new-button0"],
	"establish-error@568x320@en": ["button1>new-button0"],
	"establish-error@568x320@ru": ["button1>new-button0"],
	"establish-error@667x375@ar": ["checkbox0>new-button0"],
	"establish-error@667x375@en": ["checkbox0>new-button0"],
	"establish-error@667x375@ru": ["checkbox0>new-button0"],
	"establish-error@999x701@en": ["checkbox0>new-button0"],
	"legal-error@320x568@en": ["button1>button0", "link2>link0"],
	"legal-error@320x568@es": ["button0>link3", "button1>button0", "link2>link0"],
	"legal-error@320x568@fr": ["button0>link3", "button1>button0"],
	"legal-error@320x568@id": ["button0>link3", "button1>button0", "link2>link0"],
	"legal-error@320x568@ja": ["button1>button0"],
	"legal-error@320x568@pt": ["button0>link3", "button1>button0", "checkbox1>checkbox0"],
	"legal-error@320x568@ru": ["button0>link3", "button1>button0", "link2>link0"],
	"legal-error@320x568@tr": ["button1>button0"],
	"legal-error@320x568@vi": ["button1>button0", "link1>link0", "link2>link1"],
	"legal-error@568x320@ar": ["button1>button0", "checkbox1>checkbox0"],
	"legal-error@568x320@ru": ["button0>link3", "checkbox1>checkbox0"],
	"legal-error@667x375@ar": ["button1>button0", "checkbox1>checkbox0"],
	"legal-error@667x375@en": ["button1>button0", "checkbox1>checkbox0"],
	"legal-error@667x375@ru": ["button1>button0", "link2>link0"],
	"legal-submitting@390x844@ru": ["button0>button1", "link0>link1", "link0>link2", "link1>link2"],
	"pwa-used-up@320x568@en": ["button2>button1", "button3>button2", "button4>button3"],
	"pwa-used-up@390x844@en": ["button2>button1", "button3>button2", "button4>button3"],
};

// Readings only Linux gives (the same split as account-tables.pw.ts, LINUX_*), pending like REPLACEMENTS. CI's
// headless Chromium on Linux lays text out on whole-pixel glyph advances and falls back to other fonts, so lines
// wrap elsewhere and other controls land on the former boxes. Read 2026-12-12 in
// mcr.microsoft.com/playwright:v1.59.1-noble (arm64, the fonts `playwright install --with-deps chromium` adds);
// these three cells ran in no CI job before PR #88 was split into four shards. Korean is drawn in the container's
// CJK fallback (WenQuanYi Zen Hei); the CI runner may pick another CJK font, so the ko reading is the container's
// and may differ on CI. On Linux a key listed here replaces the REPLACEMENTS entry; every other cell reads as on macOS.
const ON_LINUX = process.platform === "linux";

const LINUX_REPLACEMENTS: Record<string, readonly string[]> = {
	"establish-error@1001x700@ko": [],
	"establish-error@1001x700@tr": ["checkbox0>new-button0"],
	"legal-error@320x568@vi": ["button0>link3", "button1>button0", "link2>link0"],
};

function platformReplacements(key: string): readonly string[] {
	if (ON_LINUX && key in LINUX_REPLACEMENTS) return LINUX_REPLACEMENTS[key];
	return REPLACEMENTS[key] ?? [];
}

async function measureChange(page: Page, name: string, change: () => Promise<void>, settleFrames = 30) {
	await settle(page);
	expect(await page.evaluate(() => window.__shiftProbe.start())).toBeGreaterThan(0);
	await change();
	await frames(page, settleFrames);
	await settle(page);
	const { readings, replacements } = await page.evaluate(() => window.__shiftProbe.stop());
	const scrolls = await page.evaluate(() => window.__shiftProbe.overflowed());
	const viewport = page.viewportSize();
	const locale = new URL(page.url()).searchParams.get("locale") ?? "en";
	const cell = `${name}@${viewport?.width}x${viewport?.height}`;
	const scrollLocales = SCROLLS_AFTER_CHANGE[cell] ?? [];
	test.info().annotations.push({
		type: "readings",
		description: JSON.stringify({
			cell: `${cell}@${locale}`,
			scrolls,
			replacements,
			moves: readings.map(({ label, maxMove }) => [label, maxMove]),
		}),
	});
	if (!RECORD) expect(scrolls, `${cell}@${locale} scrolls after the change`).toBe(scrollLocales.includes(locale));
	if (!RECORD) expect(replacements, `${cell}@${locale} replacements`).toEqual(platformReplacements(`${cell}@${locale}`));
	const relaxed = scrolls && name !== "scan-error";
	return { readings: readings.map((entry) => ({ ...entry, relaxed })), replacements } satisfies ChangeResult;
}

function reading<T extends ControlReading>(readings: T[], key: string): T {
	const match = readings.find((entry) => entry.key === key);
	if (!match) throw new Error(`No tracked control ${key}; tracked ${readings.map((entry) => entry.key).join(" | ")}`);
	return match;
}

function expectStill(entry: ControlReading & { relaxed?: boolean }) {
	expect(entry.connected, `${entry.label} stays mounted`).toBe(true);
	if (entry.relaxed) return;
	expect(entry.maxMove, `${entry.label} moved`).toBeLessThanOrEqual(TOLERANCE_PX);
	expect(entry.inViewport, `${entry.label} stays in the viewport`).toBe(true);
	expect(entry.hits, `${entry.label} nine-point hits`).toBe(9);
}

// Stay Connected sits above Reset trading connection, which must appear between it and the primary
// action; it moves by that button and its gap (40 + 8) and by nothing else (pending operator decision).
// Carried over from the first version of this spec; it found Stay Connected by its empty label there and
// finds it by its key (checkbox0) here, since readings are now keyed.
function expectStayConnectedBound(readings: (ControlReading & { relaxed?: boolean })[]) {
	const stayConnected = reading(readings, "checkbox0");
	if (stayConnected.relaxed) return;
	expect(stayConnected.maxMove, "Stay Connected moves by the Reset entry only").toBeLessThanOrEqual(48.5);
}

async function openScanner(page: Page) {
	await settle(page);
	await page.getByRole("dialog").locator("button.h-13").last().click();
	await expect(page.getByRole("dialog").locator("video")).toHaveCount(1);
	await settle(page);
	await page.getByRole("dialog").locator(".grid.gap-2 > button").first().click();
	await expect(page.getByRole("dialog").locator(".inset-\\[12\\%\\]")).toHaveCount(1);
	const controls = await page.evaluate(() => window.__shiftProbe.controls());
	const [start, back] = controls.slice(-2);
	return { start: start.key, back: back.key };
}

async function dispatchInstallPrompt(page: Page) {
	await page.evaluate(() => {
		const event = new Event("beforeinstallprompt", { cancelable: true });
		Object.defineProperties(event, {
			prompt: { value: () => Promise.reject(new Error("Fixture install prompt")) },
			userChoice: { value: Promise.resolve({ outcome: "dismissed" }) },
		});
		window.dispatchEvent(event);
	});
}

function surfaceName(viewport: Viewport) {
	return `${viewport.width}x${viewport.height}`;
}

// The cells the tests declare they measure. Every test that measures a change is registered through
// sampledTest with a hand-written list of cells, and this set collects those declarations when the
// test is registered. The declared cells are not compared at run time with the viewport and language
// the test body actually opens.
const sampledCells = new Set<string>();

type Cell = readonly [scenario: string, viewport: Viewport, locale: string];

function sampledTest(cells: readonly Cell[], title: string, body: (args: { page: Page }) => Promise<void>) {
	for (const [scenario, viewport, locale] of cells) sampledCells.add(`${scenario}@${surfaceName(viewport)}@${locale}`);
	test(title, body);
}

async function emitInvalidQr(page: Page) {
	await page.evaluate(() => window.__connectionFixture.emitQrValue("not a desktop wallet link"));
	await expect(page.getByRole("alert")).toBeVisible();
}

test.describe("phone drawers", () => {
	test.use({ hasTouch: true, isMobile: true });

	for (const viewport of DRAWER_VIEWPORTS) {
		for (const theme of THEMES) {
			for (const locale of MAIN_LOCALES) {
				const name = `${surfaceName(viewport)} ${theme} ${locale}`;

				sampledTest([["pwa-arrives", viewport, locale]], `wallet drawer keeps its entries when an install prompt arrives while open, ${name}`, async ({ page }) => {
					await open(page, { surface: "wallet", open: "1", theme, locale }, viewport);
					const { readings } = await measureChange(page, "pwa-arrives", () => dispatchInstallPrompt(page));
					expect(readings.length).toBe(4);
					for (const entry of readings) expectStill(entry);
					expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
					await page.evaluate(() => window.__connectionFixture.setWalletOpen(false));
					await expect(page.getByRole("dialog")).toHaveCount(0);
					await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
					await settle(page);
					expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(5);
				});

				sampledTest([["scan-error", viewport, locale]], `scanner keeps Start camera and Back when an invalid QR is read, ${name}`, async ({ page }) => {
					await open(page, { surface: "wallet", open: "1", theme, locale }, viewport);
					const { start, back } = await openScanner(page);
					const { readings } = await measureChange(page, "scan-error", () => emitInvalidQr(page));
					expectStill(reading(readings, start));
					expectStill(reading(readings, back));
					const geometry = await page.evaluate(() => {
						const video = document.querySelector("video");
						return {
							alert: document.querySelector('[role="alert"]')?.getBoundingClientRect(),
							frame: document.querySelector(".inset-\\[12\\%\\]")?.getBoundingClientRect(),
							preview: video?.parentElement?.getBoundingClientRect(),
							objectFit: video ? getComputedStyle(video).objectFit : null,
						};
					});
					expect(geometry.objectFit).toBe("cover");
					expect(geometry.preview && geometry.alert && geometry.preview.bottom <= geometry.alert.top + 0.5).toBe(true);
					expect(geometry.frame && geometry.alert && geometry.frame.bottom <= geometry.alert.top).toBe(true);
					expect(await findLayoutIntegrityIssues(page, { root: '[role="alert"]' })).toEqual([]);
				});
			}
		}
	}

	for (const locale of LOCALES) {
		sampledTest([["scan-error", { width: 320, height: 568 }, locale]], `scanner error in ${locale} at 320x568 keeps the controls`, async ({ page }) => {
			await open(page, { surface: "wallet", open: "1", locale }, { width: 320, height: 568 });
			const { start, back } = await openScanner(page);
			const { readings } = await measureChange(page, "scan-error", () => emitInvalidQr(page));
			expectStill(reading(readings, start));
			expectStill(reading(readings, back));
		});
	}
});

async function triggerEstablishError(page: Page) {
	await page.evaluate(() => {
		window.__connectionFixture.setRegistration({
			status: "error",
			error: new Error("Fixture verification failure"),
			failurePhase: "verification",
			canResetConnection: true,
		});
	});
	await expect(page.getByRole("alert")).toBeVisible();
}

async function triggerLegalError(page: Page) {
	await page.evaluate(() => window.__connectionFixture.setLegal({ state: "required", error: true }));
	await expect(page.getByRole("alert")).toBeVisible();
}

async function checkBothLegalItems(page: Page) {
	const boxes = page.getByRole("dialog").getByRole("checkbox");
	await expect(boxes).toHaveCount(2);
	for (const box of await boxes.all()) {
		await box.evaluate((element) => (element as HTMLElement).click());
	}
	await expect(boxes.first()).toHaveAttribute("aria-checked", "true");
	await expect(boxes.last()).toHaveAttribute("aria-checked", "true");
}

async function mainActionKey(page: Page) {
	const controls = await page.evaluate(() => window.__shiftProbe.controls());
	const label = await page
		.getByRole("dialog")
		.locator("button.h-10")
		.last()
		.evaluate((element) => (element.textContent ?? "").replace(/\s+/gu, " ").trim());
	const main = controls.find((entry) => entry.label === label);
	if (!main) throw new Error(`No primary action among ${controls.map((entry) => entry.label).join(" | ")}`);
	return main.key;
}

const COPY_FOCUSABLE =
	'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable], [role="button"], [role="link"], [onclick]';

// In every cell of the error cases: the copy exists exactly when the viewport is wider than 1000px,
// and then it carries `inert` and none of its descendants matches COPY_FOCUSABLE (a selector check).
async function expectCopyInert(page: Page, slot: "establish-connection" | "legal-acceptance") {
	const balance = page.locator(`[data-slot="${slot}-growth-balance"]`);
	const centred = (page.viewportSize()?.width ?? 0) > 1000;
	await expect(balance).toHaveCount(centred ? 1 : 0);
	if (!centred) return;
	expect(await balance.evaluate((node) => node.hasAttribute("inert"))).toBe(true);
	expect(await balance.locator(COPY_FOCUSABLE).count()).toBe(0);
}

async function establishErrorCase(page: Page) {
	await settle(page);
	const mainKey = await mainActionKey(page);
	const { readings } = await measureChange(page, "establish-error", () => triggerEstablishError(page));
	const main = reading(readings, mainKey);
	expectStill(main);
	expectStayConnectedBound(readings);
	await expect(page.getByRole("alert")).toBeVisible();
	await expectCopyInert(page, "establish-connection");
	if (!main.relaxed) {
		const center = { x: main.before.x + main.before.width / 2, y: main.before.y + main.before.height / 2 };
		expect(await page.evaluate(({ x, y }) => window.__shiftProbe.topControlAt(x, y), center)).toBe(main.label);
	}
	return readings;
}

async function legalErrorCase(page: Page) {
	await settle(page);
	await checkBothLegalItems(page);
	const { readings } = await measureChange(page, "legal-error", () => triggerLegalError(page));
	expect(readings.length).toBeGreaterThanOrEqual(8);
	expect(readings.filter((entry) => entry.label).length).toBeGreaterThanOrEqual(4);
	for (const entry of readings) expectStill(entry);
	await expect(page.getByRole("alert")).toBeVisible();
	await expectCopyInert(page, "legal-acceptance");
	expect(await findLayoutIntegrityIssues(page, { root: '[role="alert"]' })).toEqual([]);
	return readings;
}

for (const [group, viewports, extra] of [
	["desktop modal", DESKTOP_VIEWPORTS, {}],
	["phone drawer", DRAWER_VIEWPORTS, { hasTouch: true, isMobile: true }],
] as const) {
	test.describe(group, () => {
		test.use(extra);
		for (const viewport of viewports) {
			for (const theme of THEMES) {
				for (const locale of MAIN_LOCALES) {
					const name = `${surfaceName(viewport)} ${theme} ${locale}`;

					sampledTest([["establish-error", viewport, locale]], `establish connection keeps its primary action on an error, ${name}`, async ({ page }) => {
						await open(page, { surface: "establish", theme, locale }, viewport);
						const readings = await establishErrorCase(page);
						expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(readings.length + 1);
					});

					sampledTest([["legal-error", viewport, locale]], `legal acceptance keeps its controls on an acceptance error, ${name}`, async ({ page }) => {
						await open(page, { surface: "legal", theme, locale }, viewport);
						await legalErrorCase(page);
					});
				}
			}
		}
	});
}

for (const locale of LOCALES) {
	for (const viewport of [
		{ width: 1001, height: 700 },
		{ width: 320, height: 568 },
	]) {
		sampledTest(
			[
				["establish-error", viewport, locale],
				["legal-error", viewport, locale],
			],
			`establish and legal errors in ${locale} at ${surfaceName(viewport)}`,
			async ({ page }) => {
				await open(page, { surface: "establish", locale }, viewport);
				await establishErrorCase(page);
				await open(page, { surface: "legal", locale }, viewport);
				await legalErrorCase(page);
			},
		);
	}
}

// The centred modal and the phone sheet switch at `(max-width: 1000px)` (useIsMobile); the balancing
// copy below the last control exists only in the centred modal, so 1000px must behave like a phone.
test.describe("at the presentation switch", () => {
	for (const width of [999, 1000, 1001]) {
		const viewport = { width, height: 701 };
		const centred = width > 1000;

		sampledTest([["establish-error", viewport, "en"]], `establish connection at ${width}px`, async ({ page }) => {
			await open(page, { surface: "establish", locale: "en" }, viewport);
			const readings = await establishErrorCase(page);
			await expect(page.locator('[data-slot="establish-connection-growth-balance"]')).toHaveCount(centred ? 1 : 0);
			const stayConnected = reading(readings, "checkbox0");
			const close = readings.find((entry) => entry.label === "Close");
			for (const former of [stayConnected, close]) {
				if (!former) throw new Error("Missing a tracked control");
				await page.mouse.click(former.before.x + former.before.width / 2, former.before.y + former.before.height / 2);
			}
			expect(await page.evaluate(() => window.__connectionFixture.getRegisterCalls())).toBe(0);
		});

		sampledTest([["legal-error", viewport, "en"]], `legal acceptance at ${width}px`, async ({ page }) => {
			await open(page, { surface: "legal", locale: "en" }, viewport);
			await legalErrorCase(page);
			await expect(page.locator('[data-slot="legal-acceptance-growth-balance"]')).toHaveCount(centred ? 1 : 0);
		});
	}

	test("a window dragged across 1000px with the error showing keeps the copy only in the centred modal", async ({
		page,
	}) => {
		for (const surface of ["establish", "legal"] as const) {
			await open(page, { surface, locale: "en" }, { width: 1001, height: 701 });
			if (surface === "legal") {
				await settle(page);
				await checkBothLegalItems(page);
				await triggerLegalError(page);
			} else {
				await triggerEstablishError(page);
			}
			const balance = page.locator(`[data-slot="${surface === "legal" ? "legal-acceptance" : "establish-connection"}-growth-balance"]`);
			await expect(balance).toHaveCount(1);
			await page.setViewportSize({ width: 1000, height: 701 });
			await settle(page);
			await expect(balance).toHaveCount(0);
			await page.setViewportSize({ width: 1001, height: 701 });
			await settle(page);
			await expect(balance).toHaveCount(1);
		}
	});
});

// The copies are presentation only: nothing inside them can take focus or a click, and keyboard focus
// walks the same controls in the same order as the dialog without them.
test.describe("balancing copies take no focus", () => {
	const FOCUSABLE =
		'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable], [role="button"], [role="link"], [onclick]';

	// Starts on the first checkbox and presses Tab until focus leaves the dialog's controls (Base UI's
	// focus guards or the page) or comes back to that checkbox, recording every stop.
	async function focusChain(page: Page) {
		await page.getByRole("dialog").getByRole("checkbox").first().focus();
		await page.evaluate(() => {
			(window as unknown as { __focusStart: Element | null }).__focusStart = document.activeElement;
		});
		const labels = ["checkbox"];
		for (let index = 0; index < 12; index += 1) {
			await page.keyboard.press("Tab");
			const label = await page.evaluate(() => {
				const active = document.activeElement;
				if (!active || active === document.body) return "";
				if (active === (window as unknown as { __focusStart: Element | null }).__focusStart) return "";
				if (active.closest('[data-slot$="growth-balance"]')) return "COPY";
				if (!active.closest('[role="dialog"]')) return "";
				if (active.getAttribute("role") === "checkbox") return "checkbox";
				return (active.getAttribute("aria-label") ?? active.textContent ?? "").replace(/\s+/gu, " ").trim();
			});
			if (label === "") break;
			labels.push(label);
		}
		return labels;
	}

	test("establish connection, 1440x900", async ({ page }) => {
		await open(page, { surface: "establish", locale: "en" }, { width: 1440, height: 900 });
		await settle(page);
		expect(await focusChain(page)).toEqual(["checkbox", "Establish Connection", "Close"]);
		await triggerEstablishError(page);
		await settle(page);
		const balance = page.locator('[data-slot="establish-connection-growth-balance"]');
		await expect(balance).toHaveCount(1);
		expect(await balance.locator(FOCUSABLE).count()).toBe(0);
		expect(await balance.evaluate((node) => node.hasAttribute("inert"))).toBe(true);
		expect(await focusChain(page)).toEqual(["checkbox", "Reset trading connection", "Establish Connection", "Close"]);
	});

	test("legal acceptance, 1440x900", async ({ page }) => {
		await open(page, { surface: "legal", locale: "en" }, { width: 1440, height: 900 });
		await settle(page);
		await checkBothLegalItems(page);
		const expected = [
			"checkbox",
			"Terms of Use",
			"Privacy Policy",
			"Hyperliquid Terms of Use",
			"checkbox",
			"Cookie Policy",
			"Decline",
			"Confirm in wallet",
		];
		expect(await focusChain(page)).toEqual(expected);
		await triggerLegalError(page);
		await settle(page);
		const balance = page.locator('[data-slot="legal-acceptance-growth-balance"]');
		await expect(balance).toHaveCount(1);
		expect(await balance.locator(FOCUSABLE).count()).toBe(0);
		expect(await balance.evaluate((node) => node.hasAttribute("inert"))).toBe(true);
		expect(await focusChain(page)).toEqual(expected);
	});
});

test.describe("a late webfont", () => {
	sampledTest([["legal-error", { width: 1001, height: 700 }, "en"]], "legal acceptance at 1001x700 waits for the fonts it draws with", async ({ page }) => {
		await page.route("**/*.woff2", async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 1_000));
			await route.continue();
		});
		await open(page, { surface: "legal", locale: "en" }, { width: 1001, height: 700 });
		await legalErrorCase(page);
	});
});

test.describe("iOS install instructions", () => {
	test.use({
		hasTouch: true,
		isMobile: true,
		userAgent:
			"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
	});

	test("are offered at opening and dropped, also on reopening, once the app is installed", async ({ page }) => {
		await open(page, { surface: "wallet", open: "1", locale: "en" }, { width: 390, height: 844 });
		await settle(page);
		expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(5);
		await page.evaluate(() => {
			window.dispatchEvent(new Event("appinstalled"));
		});
		await settle(page);
		expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
		await page.evaluate(() => window.__connectionFixture.setWalletOpen(false));
		await expect(page.getByRole("dialog")).toHaveCount(0);
		await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
		await settle(page);
		expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
	});
});

// Readings without a zero-movement guarantee (reported in docs/layout-integrity.md). Each test still
// proves that the state it reads actually appeared, and the replacement registry applies to them too.
test.describe("readings", () => {
	test.use({ hasTouch: true, isMobile: true });

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 },
	]) {
		for (const locale of ["en", "ru"]) {
			sampledTest([["legal-submitting", viewport, locale]], `legal footer status line through submitting, ${surfaceName(viewport)} ${locale}`, async ({ page }) => {
				await open(page, { surface: "legal", locale }, viewport);
				await settle(page);
				await checkBothLegalItems(page);
				const { readings } = await measureChange(page, "legal-submitting", async () => {
					await page.evaluate(() => window.__connectionFixture.setLegal({ state: "submitting" }));
					await expect(page.getByRole("dialog").locator("[aria-busy=true]")).toHaveCount(1);
				});
				expect(readings.length).toBeGreaterThanOrEqual(8);
			});
		}

		sampledTest([["pwa-used-up", viewport, "en"]], `wallet drawer when the offered install prompt is used up, ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "wallet", locale: "en" }, viewport);
			await dispatchInstallPrompt(page);
			await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
			await settle(page);
			expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(5);
			const { readings } = await measureChange(page, "pwa-used-up", () =>
				page.evaluate(() => {
					window.dispatchEvent(new Event("appinstalled"));
				}),
			);
			expect(readings.filter((entry) => !entry.connected)).toHaveLength(1);
			expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
		});

		sampledTest([["install-failed", viewport, "en"]], `wallet install view when the browser prompt fails, ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "wallet", locale: "en" }, viewport);
			await dispatchInstallPrompt(page);
			await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
			await settle(page);
			await page.getByRole("dialog").locator("button.h-13").last().click();
			await settle(page);
			const controls = await page.evaluate(() => window.__shiftProbe.controls());
			const install = controls.find((entry) => entry.label === "Install app");
			const back = controls.find((entry) => entry.label === "Back");
			if (!install || !back) throw new Error("Missing Install app or Back");
			const { readings } = await measureChange(page, "install-failed", async () => {
				await page.getByRole("dialog").getByRole("button", { name: "Install app" }).click();
				await expect(page.getByRole("alert")).toBeVisible();
			});
			expect(reading(readings, install.key).connected).toBe(false);
			expect(reading(readings, back.key).connected).toBe(true);
		});
	}
});

// Every key of the two registries must be declared by at least one registered sampledTest. Limits:
// keys do not name the theme, so a key stays satisfied while any test (of either theme) declares it;
// declarations are not compared with what the test body opens; a registered test that is filtered
// out with -g or skipped at run time still counts.
test("the registries name only sampled cells", () => {
	const cells = sampledCells;
	expect(cells.size).toBeGreaterThan(0);
	for (const key of Object.keys(REPLACEMENTS)) expect(cells.has(key), `REPLACEMENTS ${key}`).toBe(true);
	for (const key of Object.keys(LINUX_REPLACEMENTS)) expect(cells.has(key), `LINUX_REPLACEMENTS ${key}`).toBe(true);
	for (const [key, locales] of Object.entries(SCROLLS_AFTER_CHANGE)) {
		for (const locale of locales) expect(cells.has(`${key}@${locale}`), `SCROLLS_AFTER_CHANGE ${key}@${locale}`).toBe(true);
	}
});

// Ordinary-state positions written by hand from the 2026-12-07 audit readings (English, dark theme, real
// WalletModal with PwaInstallProvider), so a change that moves the entries of a drawer whose state has not
// changed fails here.
test.describe("ordinary state matches the audit readings", () => {
	test.use({ hasTouch: true, isMobile: true });
	for (const [viewport, tops] of [
		[{ width: 390, height: 844 }, [620, 712, 776]],
		[{ width: 320, height: 568 }, [344, 436, 500]],
	] as const) {
		test(`wallet entries at ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "wallet", open: "1", locale: "en" }, viewport);
			await settle(page);
			const measured = await page
				.getByRole("dialog")
				.locator("button.h-13")
				.evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
			expect(measured).toEqual([...tops]);
		});
	}
});

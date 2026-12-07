import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

// Connection dialog control stability (docs/layout-integrity.md, .claude/rules/style-ui-guide.md
// "State changes inside an open dialog"). Every state change is driven through the fixture's real
// callbacks: a dispatched `beforeinstallprompt` / `appinstalled` event, the camera stand-in's decode
// callback, and the Agent registration and legal acceptance states the real hooks would report.
// Input path: Playwright protocol input and script-dispatched events in Chromium; no wallet, camera
// or network is involved.

const PAGE = "/connection-dialog-shift/index.html";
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

interface Viewport {
	width: number;
	height: number;
}

interface ControlReading {
	label: string;
	before: { x: number; y: number; width: number; height: number };
	maxMove: number;
	connected: boolean;
	inViewport: boolean;
	hits: number;
}

declare global {
	interface Window {
		__shiftProbe: {
			start: () => number;
			stop: () => ControlReading[];
			overflowed: () => boolean;
			topControlAt: (x: number, y: number) => string | null;
			controls: () => ControlReading[];
		};
	}
}

function installProbe() {
	const SELECTOR =
		'button, a[href], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), [role="checkbox"], [role="switch"]';
	let tracked: { element: Element; label: string; before: DOMRect; maxMove: number }[] = [];
	let frame = 0;
	function dialog() {
		const dialogs = [...document.querySelectorAll('[role="dialog"]')];
		return dialogs.at(-1) ?? null;
	}
	function labelOf(element: Element) {
		return (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/gu, " ").trim();
	}
	function isRendered(element: Element) {
		const rect = element.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return false;
		const style = getComputedStyle(element);
		return style.visibility === "visible" && style.display !== "none";
	}
	function interactiveAt(x: number, y: number) {
		return document.elementFromPoint(x, y)?.closest(SELECTOR) ?? null;
	}
	function read(entry: (typeof tracked)[number]): ControlReading {
		const rect = entry.element.getBoundingClientRect();
		const lines = [...entry.element.getClientRects()];
		let hits = 0;
		if (lines.length > 1) {
			const hitLines = lines.filter(
				(line) => interactiveAt(line.left + line.width / 2, line.top + line.height / 2) === entry.element,
			).length;
			hits = hitLines === lines.length ? 9 : hitLines;
		} else {
			for (const fx of [0.15, 0.5, 0.85]) {
				for (const fy of [0.15, 0.5, 0.85]) {
					if (interactiveAt(rect.left + rect.width * fx, rect.top + rect.height * fy) === entry.element) hits += 1;
				}
			}
		}
		return {
			label: entry.label,
			before: { x: entry.before.x, y: entry.before.y, width: entry.before.width, height: entry.before.height },
			maxMove: entry.maxMove,
			connected: entry.element.isConnected,
			inViewport:
				rect.top >= -0.5 && rect.left >= -0.5 && rect.bottom <= innerHeight + 0.5 && rect.right <= innerWidth + 0.5,
			hits,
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
			const root = dialog();
			if (!root) throw new Error("No open dialog");
			const seen = new Map<string, number>();
			tracked = [...root.querySelectorAll(SELECTOR)].filter(isRendered).map((element) => {
				const base = labelOf(element);
				const count = seen.get(base) ?? 0;
				seen.set(base, count + 1);
				return {
					element,
					label: count === 0 ? base : `${base} #${count + 1}`,
					before: element.getBoundingClientRect(),
					maxMove: 0,
				};
			});
			frame = requestAnimationFrame(sample);
			return tracked.length;
		},
		stop() {
			cancelAnimationFrame(frame);
			sample();
			cancelAnimationFrame(frame);
			return tracked.map(read);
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
			const root = dialog();
			if (!root) return [];
			return [...root.querySelectorAll(SELECTOR)].filter(isRendered).map((element) =>
				read({ element, label: labelOf(element), before: element.getBoundingClientRect(), maxMove: 0 }),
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

async function settle(page: Page) {
	await expect(page.getByRole("dialog")).toBeVisible();
	await expect
		.poll(
			async () => {
				const first = await page.getByRole("dialog").boundingBox();
				await frames(page, 6);
				const second = await page.getByRole("dialog").boundingBox();
				return JSON.stringify(first) === JSON.stringify(second) && (await page.getByRole("dialog").evaluate((node) => getComputedStyle(node).opacity === "1"));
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

// Dialogs whose content, once the change has added to it, no longer fits under the dialog's maximum
// height and starts to scroll. There the added content has to push something, so these cases are
// read and reported, not held to zero movement. A listed case that does not scroll in a language is held to zero movement.
const SCROLLS_AFTER_CHANGE = new Set(["legal@320x568", "legal@667x375", "legal@568x320", "establish@568x320"]);

async function measureChange(page: Page, change: () => Promise<void>, settleFrames = 30) {
	await settle(page);
	const count = await page.evaluate(() => window.__shiftProbe.start());
	expect(count).toBeGreaterThan(0);
	await change();
	await frames(page, settleFrames);
	await settle(page);
	const readings = await page.evaluate(() => window.__shiftProbe.stop());
	const scrolls = await page.evaluate(() => window.__shiftProbe.overflowed());
	const viewport = page.viewportSize();
	const key = `${new URL(page.url()).searchParams.get("surface")}@${viewport?.width}x${viewport?.height}`;
	const relaxed = SCROLLS_AFTER_CHANGE.has(key) && scrolls;
	test.info().annotations.push({
		type: "readings",
		description: JSON.stringify({ key, scrolls, moves: readings.map(({ label, maxMove }) => [label, maxMove]) }),
	});
	return readings.map((entry) => ({ ...entry, relaxed }));
}

function reading<T extends ControlReading>(readings: T[], label: string | RegExp): T {
	const match = readings.find((entry) =>
		typeof label === "string" ? entry.label === label : label.test(entry.label),
	);
	if (!match) throw new Error(`No tracked control ${label}; tracked ${readings.map((entry) => entry.label).join(" | ")}`);
	return match;
}

function expectStill(entry: ControlReading & { relaxed?: boolean }) {
	if (entry.relaxed) {
		expect(entry.connected, `${entry.label} stays mounted`).toBe(true);
		return;
	}
	expect(entry.connected, `${entry.label} stays mounted`).toBe(true);
	expect(entry.maxMove, `${entry.label} moved`).toBeLessThanOrEqual(TOLERANCE_PX);
	expect(entry.inViewport, `${entry.label} stays in the viewport`).toBe(true);
	expect(entry.hits, `${entry.label} nine-point hits`).toBe(9);
}

// Stay Connected sits above Reset trading connection, which must appear between it and the primary
// action; it moves by that button and its gap (40 + 8) and by nothing else (pending operator decision).
function expectStayConnectedBound(readings: (ControlReading & { relaxed?: boolean })[]) {
	const stayConnected = reading(readings, "");
	if (stayConnected.relaxed) return;
	expect(stayConnected.maxMove, "Stay Connected moves by the Reset entry only").toBeLessThanOrEqual(48.5);
}

async function expectOldSpotHolds(page: Page, entry: ControlReading) {
	const center = { x: entry.before.x + entry.before.width / 2, y: entry.before.y + entry.before.height / 2 };
	expect(await page.evaluate(({ x, y }) => window.__shiftProbe.topControlAt(x, y), center)).toBe(entry.label);
}

async function labelAt(page: Page, selector: string, index: "first" | "last" | number = "first") {
	const locator = page.getByRole("dialog").locator(selector);
	const target = index === "first" ? locator.first() : index === "last" ? locator.last() : locator.nth(index);
	return target.evaluate((element) =>
		(element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/gu, " ").trim(),
	);
}

async function openScanner(page: Page) {
	await settle(page);
	await page.getByRole("dialog").locator("button.h-13").last().click();
	await expect(page.getByRole("dialog").locator("video")).toHaveCount(1);
	await settle(page);
	const start = await labelAt(page, ".grid.gap-2 > button", 0);
	const back = await labelAt(page, ".grid.gap-2 > button", 1);
	await page.getByRole("dialog").locator(".grid.gap-2 > button").first().click();
	await expect(page.getByRole("dialog").locator(".inset-\\[12\\%\\]")).toHaveCount(1);
	return { start, back };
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

test.describe("phone drawers", () => {
	test.use({ hasTouch: true, isMobile: true });

	for (const viewport of DRAWER_VIEWPORTS) {
		for (const theme of THEMES) {
			for (const locale of MAIN_LOCALES) {
				const name = `${surfaceName(viewport)} ${theme} ${locale}`;

				test(`wallet drawer keeps its entries when an install prompt arrives while open, ${name}`, async ({ page }) => {
					await open(page, { surface: "wallet", open: "1", theme, locale }, viewport);
					const readings = await measureChange(page, () => dispatchInstallPrompt(page));
					expect(readings.length).toBe(4);
					for (const entry of readings) expectStill(entry);
					expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
					await page.evaluate(() => window.__connectionFixture.setWalletOpen(false));
					await expect(page.getByRole("dialog")).toHaveCount(0);
					await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
					await settle(page);
					expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(5);
				});

				test(`scanner keeps Start camera and Back when an invalid QR is read, ${name}`, async ({ page }) => {
					await open(page, { surface: "wallet", open: "1", theme, locale }, viewport);
					const { start, back } = await openScanner(page);
					const readings = await measureChange(page, async () => {
						await page.evaluate(() => window.__connectionFixture.emitQrValue("not a desktop wallet link"));
						await expect(page.getByRole("alert")).toBeVisible();
					});
					expectStill(reading(readings, start));
					expectStill(reading(readings, back));
					const geometry = await page.evaluate(() => {
						const alert = document.querySelector('[role="alert"]')?.getBoundingClientRect();
						const frame = document.querySelector(".inset-\\[12\\%\\]")?.getBoundingClientRect();
						const preview = document.querySelector("video")?.parentElement?.getBoundingClientRect();
						return { alert, frame, preview };
					});
					expect(geometry.preview && geometry.alert && geometry.preview.bottom <= geometry.alert.top + 0.5).toBe(true);
					expect(geometry.frame && geometry.alert && geometry.frame.bottom <= geometry.alert.top).toBe(true);
					expect(
						await findLayoutIntegrityIssues(page, {
							root: '[role="alert"]',
						}),
					).toEqual([]);
				});
			}
		}
	}

	for (const locale of LOCALES) {
		test(`scanner error in ${locale} at 320x568 keeps the controls`, async ({ page }) => {
			await open(page, { surface: "wallet", open: "1", locale }, { width: 320, height: 568 });
			const { start, back } = await openScanner(page);
			const readings = await measureChange(page, async () => {
				await page.evaluate(() => window.__connectionFixture.emitQrValue("not a desktop wallet link"));
				await expect(page.getByRole("alert")).toBeVisible();
			});
			expectStill(reading(readings, start));
			expectStill(reading(readings, back));
		});
	}
});

async function triggerEstablishError(page: Page) {
	await page.evaluate(() => {
		const error = new Error("Fixture verification failure");
		window.__connectionFixture.setRegistration({
			status: "error",
			error,
			failurePhase: "verification",
			canResetConnection: true,
		});
	});
}

async function triggerLegalError(page: Page) {
	await page.evaluate(() => window.__connectionFixture.setLegal({ state: "required", error: true }));
}

async function checkBothLegalItems(page: Page) {
	const boxes = page.getByRole("dialog").getByRole("checkbox");
	await expect(boxes).toHaveCount(2);
	for (const box of await boxes.all()) {
		await box.evaluate((element) => (element as HTMLElement).click());
	}
	await expect(boxes.first()).toHaveAttribute("aria-checked", "true");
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

					test(`establish connection keeps its primary action on an error, ${name}`, async ({ page }) => {
						await open(page, { surface: "establish", theme, locale }, viewport);
						await settle(page);
						const mainLabel = await labelAt(page, "button.h-10", "last");
						const readings = await measureChange(page, () => triggerEstablishError(page));
						const main = reading(readings, mainLabel);
						expectStill(main);
						expectStayConnectedBound(readings);
						if (!main.relaxed) await expectOldSpotHolds(page, main);
						await expect(page.getByRole("alert")).toBeVisible();
						expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(readings.length + 1);
						test.info().annotations.push({
							type: "readings",
							description: JSON.stringify(readings.map(({ label, maxMove }) => ({ label, maxMove }))),
						});
					});

					test(`legal acceptance keeps its controls on an acceptance error, ${name}`, async ({ page }) => {
						await open(page, { surface: "legal", theme, locale }, viewport);
						await settle(page);
						await checkBothLegalItems(page);
						const readings = await measureChange(page, () => triggerLegalError(page));
						expect(readings.filter((entry) => entry.label).length).toBeGreaterThanOrEqual(4);
						for (const entry of readings) expectStill(entry);
						await expect(page.getByRole("alert")).toBeVisible();
						expect(await findLayoutIntegrityIssues(page, { root: '[role="alert"]' })).toEqual([]);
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
		test(`establish and legal errors in ${locale} at ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "establish", locale }, viewport);
			await settle(page);
			const mainLabel = await labelAt(page, "button.h-10", "last");
			const establish = await measureChange(page, () => triggerEstablishError(page));
			const main = reading(establish, mainLabel);
			expectStill(main);
			expectStayConnectedBound(establish);
			if (!main.relaxed) await expectOldSpotHolds(page, main);
			await open(page, { surface: "legal", locale }, viewport);
			await settle(page);
			await checkBothLegalItems(page);
			const legal = await measureChange(page, () => triggerLegalError(page));
			for (const entry of legal) expectStill(entry);
		});
	}
}

// Readings without a zero-movement guarantee (reported in docs/layout-integrity.md). Each test still
// proves that the state it reads actually appeared.
test.describe("readings", () => {
	test.use({ hasTouch: true, isMobile: true });

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 320, height: 568 },
	]) {
		for (const locale of ["en", "ru"]) {
			test(`legal footer status line through submitting, ${surfaceName(viewport)} ${locale}`, async ({ page }) => {
				await open(page, { surface: "legal", locale }, viewport);
				await settle(page);
				await checkBothLegalItems(page);
				const readings = await measureChange(page, async () => {
					await page.evaluate(() => window.__connectionFixture.setLegal({ state: "submitting" }));
					await expect(page.getByRole("dialog").locator("[aria-busy=true]")).toHaveCount(1);
				});
				expect(readings.length).toBeGreaterThanOrEqual(4);
			});
		}

		test(`wallet drawer when the offered install prompt is used up, ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "wallet", locale: "en" }, viewport);
			await dispatchInstallPrompt(page);
			await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
			await settle(page);
			expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(5);
			const readings = await measureChange(page, () =>
				page.evaluate(() => {
					window.dispatchEvent(new Event("appinstalled"));
				}),
			);
			expect(readings.filter((entry) => !entry.connected)).toHaveLength(1);
			expect(await page.evaluate(() => window.__shiftProbe.controls().length)).toBe(4);
		});

		test(`wallet install view when the browser prompt fails, ${surfaceName(viewport)}`, async ({ page }) => {
			await open(page, { surface: "wallet", locale: "en" }, viewport);
			await dispatchInstallPrompt(page);
			await page.evaluate(() => window.__connectionFixture.setWalletOpen(true));
			await settle(page);
			await page.getByRole("dialog").locator("button.h-13").last().click();
			await settle(page);
			const install = await labelAt(page, "button.w-full", 0);
			const back = await labelAt(page, "button.w-full", 1);
			const readings = await measureChange(page, async () => {
				await page.getByRole("dialog").getByRole("button", { name: install }).click();
				await expect(page.getByRole("alert")).toBeVisible();
			});
			expect(reading(readings, install).connected).toBe(false);
			expect(reading(readings, back).connected).toBe(true);
		});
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

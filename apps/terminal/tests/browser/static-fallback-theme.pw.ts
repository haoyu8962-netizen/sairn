import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContextOptions, expect, type Page, test } from "@playwright/test";

// The two pages that render without the application stylesheet follow the application's theme rule
// (`.claude/rules/startup-rendering.md`, Static fallback pages): the real `public/404.html`, served byte
// for byte, and the real startup failure page, rendered by `renderBootstrapErrorPage` or by the shell's
// watchdog script after the real theme bootstrap. Both use system fonts only, so no webfont is awaited
// (`document.fonts.ready` is still awaited before reading positions or pixels). The theme comes from a
// persisted `global-settings-v2` value written before any page script runs and from Playwright's
// `colorScheme` emulation; the input path is Playwright protocol emulation in Chromium only.

const NOT_FOUND_FILE = fileURLToPath(new URL("../../public/404.html", import.meta.url));
const NOT_FOUND_PATH = "/static-fallback/404.html";
const BASELINE_NOT_FOUND_PATH = "/static-fallback/404-baseline.html";
const HEAD_ORDER_PATH = "/static-fallback/404-head-order.html";
const FAILURE_PAGE_PATH = "/static-fallback-theme.html";
const SETTINGS_KEY = "global-settings-v2";

// The not-found page as it was before it followed the theme, the dark reference.
const BASELINE_NOT_FOUND = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="robots" content="noindex" />
		<title>Not found</title>
		<style>
			body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f1a1f; color: #d2dad7; font: 14px system-ui, sans-serif; }
			main { text-align: center; }
			a { color: #1fa67d; }
		</style>
	</head>
	<body>
		<main>
			<p>The requested file does not exist.</p>
			<p><a href="/">Open the trading terminal</a></p>
		</main>
	</body>
</html>
`;

type Stored = "light" | "dark" | "none" | "unknown" | "throws";
type Scheme = "light" | "dark";
type Theme = "light" | "dark";

const STORED: readonly Stored[] = ["light", "dark", "none", "unknown", "throws"];
const SCHEMES: readonly Scheme[] = ["light", "dark"];
const WIDTHS = [320, 390, 1440] as const;

const NOT_FOUND_COLORS: Record<Theme, { background: string; text: string; link: string }> = {
	dark: { background: "rgb(15, 26, 31)", text: "rgb(210, 218, 215)", link: "rgb(31, 166, 125)" },
	light: { background: "rgb(255, 255, 255)", text: "rgba(0, 6, 38, 0.898)", link: "rgb(23, 107, 100)" },
};

const FAILURE_COLORS: Record<Theme, { background: string; text: string; muted: string; action: string; onAction: string }> =
	{
		dark: {
			background: "rgb(15, 26, 31)",
			text: "rgb(255, 255, 255)",
			muted: "rgb(170, 180, 185)",
			action: "rgb(134, 229, 211)",
			onAction: "rgb(8, 9, 13)",
		},
		light: {
			background: "rgb(255, 255, 255)",
			text: "rgba(0, 6, 38, 0.898)",
			muted: "rgba(0, 9, 51, 0.65)",
			action: "rgb(21, 23, 30)",
			onAction: "rgb(255, 255, 255)",
		},
	};

function expectedTheme(stored: Stored): Theme {
	return stored === "light" ? "light" : "dark";
}

function storageInitScript() {
	return ({ key, stored }: { key: string; stored: Stored }) => {
		if (stored === "throws") {
			Storage.prototype.getItem = () => {
				throw new Error("storage unavailable");
			};
			return;
		}
		if (sessionStorage.getItem("static-fallback-seeded")) return;
		sessionStorage.setItem("static-fallback-seeded", "1");
		localStorage.clear();
		const values: Record<string, string> = {
			light: JSON.stringify({ state: { theme: "light" }, version: 0 }),
			dark: JSON.stringify({ state: { theme: "dark" }, version: 0 }),
			unknown: JSON.stringify({ state: { theme: "sepia" }, version: 0 }),
		};
		if (values[stored]) localStorage.setItem(key, values[stored]);
	};
}

async function openContext(browser: Browser, options: BrowserContextOptions, stored: Stored | null) {
	const context = await browser.newContext({ deviceScaleFactor: 1, ...options });
	await context.route(`**${NOT_FOUND_PATH}`, (route) =>
		route.fulfill({ status: 404, contentType: "text/html; charset=utf-8", body: readFileSync(NOT_FOUND_FILE) }),
	);
	await context.route(`**${BASELINE_NOT_FOUND_PATH}`, (route) =>
		route.fulfill({ status: 404, contentType: "text/html; charset=utf-8", body: BASELINE_NOT_FOUND }),
	);
	// The real file with one synchronous observer inserted right before its <style>: it records what the page
	// has applied by the time the parser reaches the stylesheet, before the body exists.
	await context.route(`**${HEAD_ORDER_PATH}`, (route) =>
		route.fulfill({
			status: 404,
			contentType: "text/html; charset=utf-8",
			body: readFileSync(NOT_FOUND_FILE, "utf8").replace(
				"<style>",
				"<script>window.__atStyle=[document.documentElement.className,document.body===null]</script><style>",
			),
		}),
	);
	if (stored) await context.addInitScript(storageInitScript(), { key: SETTINGS_KEY, stored });
	return context;
}

async function waitForFonts(page: Page) {
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
}

function parseColor(color: string): [number, number, number, number] {
	const match = /^rgba?\(([^)]+)\)$/.exec(color.trim());
	if (!match) throw new Error(`not an rgb colour: ${color}`);
	const [red, green, blue, alpha = 1] = match[1].split(",").map((part) => Number.parseFloat(part));
	return [red, green, blue, alpha];
}

function luminance(red: number, green: number, blue: number): number {
	const [r, g, b] = [red, green, blue].map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
	const [red, green, blue, alpha] = parseColor(foreground);
	const [baseRed, baseGreen, baseBlue] = parseColor(background);
	const fg = luminance(
		red * alpha + baseRed * (1 - alpha),
		green * alpha + baseGreen * (1 - alpha),
		blue * alpha + baseBlue * (1 - alpha),
	);
	const bg = luminance(baseRed, baseGreen, baseBlue);
	return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

// What decides whether text is drawn: its colour alpha, and visibility, opacity, filter, clip-path and
// mask on the element and every ancestor.
async function paintBlockers(page: Page, selector: string): Promise<string[]> {
	return page.locator(selector).evaluate((element) => {
		const problems: string[] = [];
		if (!element.textContent?.trim()) problems.push("no text");
		const rect = element.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) problems.push("empty box");
		for (let node: Element | null = element; node; node = node.parentElement) {
			const style = getComputedStyle(node);
			if (style.visibility !== "visible") problems.push(`${node.tagName} visibility ${style.visibility}`);
			if (style.opacity !== "1") problems.push(`${node.tagName} opacity ${style.opacity}`);
			if (style.filter !== "none") problems.push(`${node.tagName} filter ${style.filter}`);
			if (style.clipPath !== "none") problems.push(`${node.tagName} clip-path ${style.clipPath}`);
			if (style.maskImage && style.maskImage !== "none") problems.push(`${node.tagName} mask ${style.maskImage}`);
		}
		return problems;
	});
}

async function readNotFound(page: Page) {
	return page.evaluate(() => {
		const body = getComputedStyle(document.body);
		const paragraph = getComputedStyle(document.querySelector("p") as Element);
		const link = getComputedStyle(document.querySelector("a") as Element);
		return {
			className: document.documentElement.className,
			background: body.backgroundColor,
			text: paragraph.color,
			link: link.color,
			forced: matchMedia("(forced-colors: active)").matches,
			scheme: matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
			stored: (() => {
				try {
					return localStorage.getItem("global-settings-v2");
				} catch {
					return "throws";
				}
			})(),
		};
	});
}

async function readFailurePage(page: Page) {
	return page.evaluate(() => {
		const main = document.querySelector("[data-terminal-bootstrap-error]") as HTMLElement;
		const description = main.querySelector("p") as HTMLElement;
		const button = main.querySelector("button") as HTMLElement;
		const mainStyle = getComputedStyle(main);
		const buttonStyle = getComputedStyle(button);
		return {
			className: document.documentElement.className,
			background: mainStyle.backgroundColor,
			text: getComputedStyle(main.querySelector("h1") as Element).color,
			muted: getComputedStyle(description).color,
			action: buttonStyle.backgroundColor,
			onAction: buttonStyle.color,
			focused: document.activeElement === button,
			focusVisible: button.matches(":focus-visible"),
			outlineStyle: buttonStyle.outlineStyle,
			outlineColor: buttonStyle.outlineColor,
			scheme: matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
			fontFamily: mainStyle.fontFamily,
		};
	});
}

// Highest contrast against the page background among the pixels of a 4px band just outside the button:
// that band holds only the focus ring (and the page when there is none).
async function focusRingContrast(page: Page, background: string): Promise<number> {
	const box = await page.locator("[data-terminal-bootstrap-error] button").boundingBox();
	if (!box) throw new Error("no reload button box");
	const band = 4;
	const clip = { x: box.x - band, y: box.y - band, width: box.width + band * 2, height: box.height + band * 2 };
	const png = (await page.screenshot({ clip })).toString("base64");
	const pixels = await page.evaluate(async ({ png, band }) => {
		const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
		context.drawImage(bitmap, 0, 0);
		const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
		const ring: [number, number, number][] = [];
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const inside = x >= band && x < width - band && y >= band && y < height - band;
				if (inside) continue;
				const offset = (y * width + x) * 4;
				ring.push([data[offset], data[offset + 1], data[offset + 2]]);
			}
		}
		return ring;
	}, { png, band });
	return Math.max(...pixels.map(([r, g, b]) => contrast(`rgb(${r}, ${g}, ${b})`, background)));
}

test.describe("static not-found page theme", () => {
	for (const width of WIDTHS) {
		for (const stored of STORED) {
			for (const scheme of SCHEMES) {
				test(`404 at ${width}px, stored ${stored}, system ${scheme}`, async ({ browser }) => {
					const context = await openContext(browser, { colorScheme: scheme, viewport: { width, height: 640 } }, stored);
					const page = await context.newPage();
					await page.goto(NOT_FOUND_PATH);
					await waitForFonts(page);
					const theme = expectedTheme(stored);
					const read = await readNotFound(page);
					expect(read.scheme).toBe(scheme);
					expect(read.stored === null).toBe(stored === "none");
					expect(read.className).toBe(theme);
					expect({ background: read.background, text: read.text, link: read.link }).toEqual(NOT_FOUND_COLORS[theme]);
					expect(contrast(read.text, read.background)).toBeGreaterThanOrEqual(4.5);
					expect(contrast(read.link, read.background)).toBeGreaterThanOrEqual(4.5);
					expect(await paintBlockers(page, "p >> nth=0")).toEqual([]);
					expect(await paintBlockers(page, "a")).toEqual([]);
					if (theme === "dark") {
						const fixed = await page.screenshot({ fullPage: true });
						await page.goto(BASELINE_NOT_FOUND_PATH);
						await waitForFonts(page);
						expect((await page.screenshot({ fullPage: true })).equals(fixed)).toBe(true);
					}
					await context.close();
				});
			}
		}

		test(`404 at ${width}px with JavaScript disabled stays the dark baseline`, async ({ browser }) => {
			const context = await openContext(
				browser,
				{
					colorScheme: "light",
					javaScriptEnabled: false,
					viewport: { width, height: 640 },
					storageState: {
						cookies: [],
						origins: [
							{
								origin: new URL(test.info().project.use.baseURL ?? "").origin,
								localStorage: [{ name: SETTINGS_KEY, value: JSON.stringify({ state: { theme: "light" }, version: 0 }) }],
							},
						],
					},
				},
				null,
			);
			const page = await context.newPage();
			await page.goto(NOT_FOUND_PATH);
			const fixed = await page.screenshot({ fullPage: true });
			await page.goto(BASELINE_NOT_FOUND_PATH);
			expect((await page.screenshot({ fullPage: true })).equals(fixed)).toBe(true);
			await context.close();
		});
	}

	for (const stored of ["light", "dark"] as const) {
		test(`404 applies the stored ${stored} theme before its stylesheet and body`, async ({ browser }) => {
			const context = await openContext(browser, { colorScheme: "light", viewport: { width: 390, height: 640 } }, stored);
			const page = await context.newPage();
			await page.goto(HEAD_ORDER_PATH);
			const atStyle = await page.evaluate(() => (window as unknown as { __atStyle?: unknown }).__atStyle);
			expect(atStyle).toEqual([stored, true]);
			expect(await page.evaluate(() => document.documentElement.className)).toBe(stored);
			await context.close();
		});
	}

	for (const stored of ["light", "dark"] as const) {
		test(`404 in forced colours with stored ${stored} paints like the baseline`, async ({ browser }) => {
			const context = await openContext(
				browser,
				{ colorScheme: "light", forcedColors: "active", viewport: { width: 390, height: 640 } },
				stored,
			);
			const page = await context.newPage();
			await page.goto(NOT_FOUND_PATH);
			await waitForFonts(page);
			const fixed = await readNotFound(page);
			expect(fixed.forced).toBe(true);
			expect(fixed.className).toBe(expectedTheme(stored));
			await page.goto(BASELINE_NOT_FOUND_PATH);
			await waitForFonts(page);
			const baseline = await readNotFound(page);
			expect({ background: fixed.background, text: fixed.text, link: fixed.link }).toEqual({
				background: baseline.background,
				text: baseline.text,
				link: baseline.link,
			});
			expect(contrast(fixed.text, fixed.background)).toBeGreaterThanOrEqual(4.5);
			await context.close();
		});
	}
});

test.describe("startup failure page theme", () => {
	for (const mode of ["client", "watchdog"] as const) {
		test(`${mode} failure page in Arabic (right to left) with stored light at 320px`, async ({ browser }) => {
			const context = await openContext(browser, { colorScheme: "dark", viewport: { width: 320, height: 640 } }, "light");
			await context.addInitScript(() => localStorage.setItem("locale-v1", "ar"));
			const page = await context.newPage();
			await page.goto(`${FAILURE_PAGE_PATH}?mode=${mode}&bootstrap=1`);
			await page.waitForFunction(() => window.__staticFallbackReady === true, undefined, { timeout: 30_000 });
			await waitForFonts(page);
			const direction = await page.evaluate(() => ({
				lang: document.documentElement.lang,
				dir: document.documentElement.dir,
				mainDir: document.querySelector("[data-terminal-bootstrap-error]")?.getAttribute("dir"),
				text: document.querySelector("[data-terminal-bootstrap-error] h1")?.textContent,
			}));
			expect(direction).toEqual({ lang: "ar", dir: "rtl", mainDir: "rtl", text: "حدث خطأ ما" });
			const read = await readFailurePage(page);
			expect(read.className).toBe("light");
			expect({
				background: read.background,
				text: read.text,
				muted: read.muted,
				action: read.action,
				onAction: read.onAction,
			}).toEqual(FAILURE_COLORS.light);
			await context.close();
		});
	}

	for (const mode of ["client", "watchdog"] as const) {
		for (const width of WIDTHS) {
			const cases: { stored: Stored; scheme: Scheme; bootstrap: boolean }[] = [
				...STORED.flatMap((stored) => SCHEMES.map((scheme) => ({ stored, scheme, bootstrap: true }))),
				{ stored: "light", scheme: "light", bootstrap: false },
			];
			for (const { stored, scheme, bootstrap } of cases) {
				const label = bootstrap ? `stored ${stored}, system ${scheme}` : "no theme class";
				test(`${mode} failure page at ${width}px, ${label}`, async ({ browser }) => {
					const context = await openContext(browser, { colorScheme: scheme, viewport: { width, height: 640 } }, stored);
					const page = await context.newPage();
					await page.goto(`${FAILURE_PAGE_PATH}?mode=${mode}&bootstrap=${bootstrap ? 1 : 0}`);
					await page.waitForFunction(() => window.__staticFallbackReady === true, undefined, { timeout: 30_000 });
					await waitForFonts(page);
					const theme: Theme = bootstrap ? expectedTheme(stored) : "dark";
					const read = await readFailurePage(page);
					expect(read.scheme).toBe(scheme);
					expect(read.className).toBe(bootstrap ? theme : "");
					expect(read.fontFamily).toBe("system-ui, sans-serif");
					expect({
						background: read.background,
						text: read.text,
						muted: read.muted,
						action: read.action,
						onAction: read.onAction,
					}).toEqual(FAILURE_COLORS[theme]);
					expect(contrast(read.text, read.background)).toBeGreaterThanOrEqual(4.5);
					expect(contrast(read.muted, read.background)).toBeGreaterThanOrEqual(4.5);
					expect(contrast(read.onAction, read.action)).toBeGreaterThanOrEqual(4.5);
					for (const selector of ["h1", "p", "button"]) {
						expect(await paintBlockers(page, `[data-terminal-bootstrap-error] ${selector}`), selector).toEqual([]);
					}
					expect(read.focused).toBe(true);
					expect(read.focusVisible).toBe(true);
					expect(read.outlineStyle).toBe("auto");
					const ringContrast = await focusRingContrast(page, read.background);
					test.info().annotations.push({ type: "focus-ring-contrast", description: ringContrast.toFixed(2) });
					expect(ringContrast).toBeGreaterThanOrEqual(3);
					if (theme === "dark") {
						const fixed = await page.screenshot({ fullPage: true });
						await page.goto(`${FAILURE_PAGE_PATH}?mode=baseline&bootstrap=0`);
						await page.waitForFunction(() => window.__staticFallbackReady === true, undefined, { timeout: 30_000 });
						await waitForFonts(page);
						expect((await page.screenshot({ fullPage: true })).equals(fixed)).toBe(true);
					}
					await context.close();
				});
			}
		}
	}
});

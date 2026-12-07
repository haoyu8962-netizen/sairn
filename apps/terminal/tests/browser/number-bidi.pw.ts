import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

interface Measured {
	name: string;
	context: string;
	control: boolean;
	logical: string;
	visual: string;
	logicalCore: string;
	visualCore: string;
}

const DIRECTION_CONTROLS = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069];
const SAMPLE_SELECTOR = "[data-sample]";
const TRADE_CELL_SELECTOR = "[data-trade] a > div[title]:nth-child(-n + 2)";

/** Orders the characters of each matched element's text by the horizontal centre the browser drew them at. */
async function measure(page: Page, selector: string): Promise<Measured[]> {
	return page.evaluate(
		({ controls, selector }) => {
			const isDigit = (character: string) => character >= "0" && character <= "9";
			return [...document.querySelectorAll<HTMLElement>(selector)].map((element, index) => {
				const node = element.firstChild;
				if (!(node instanceof Text)) throw new Error(`Element ${index} of ${selector} has no text`);
				const text = node.data;
				const characters: { character: string; x: number }[] = [];
				for (let offset = 0; offset < text.length; offset += 1) {
					if (controls.includes(text.charCodeAt(offset))) continue;
					const range = document.createRange();
					range.setStart(node, offset);
					range.setEnd(node, offset + 1);
					const box = range.getBoundingClientRect();
					characters.push({ character: text[offset] ?? "", x: box.left + box.width / 2 });
				}
				const visualOrder = [...characters].sort((left, right) => left.x - right.x);
				const first = characters.findIndex((entry) => isDigit(entry.character));
				let last = characters.length - 1;
				while (last >= 0 && !isDigit(characters[last]?.character ?? "")) last -= 1;
				const core = new Set(characters.slice(first, last + 1));
				return {
					name: element.dataset.sample ?? element.closest<HTMLElement>("[data-trade]")?.dataset.trade ?? `${index}`,
					context: element.dataset.context ?? "bare",
					control: element.dataset.control === "true",
					logical: characters.map((entry) => entry.character).join(""),
					visual: visualOrder.map((entry) => entry.character).join(""),
					logicalCore: characters
						.filter((entry) => core.has(entry))
						.map((entry) => entry.character)
						.join(""),
					visualCore: visualOrder
						.filter((entry) => core.has(entry))
						.map((entry) => entry.character)
						.join(""),
				};
			});
		},
		{ controls: DIRECTION_CONTROLS, selector },
	);
}

const THEME_BACKGROUNDS = { dark: "rgb(15, 26, 31)", light: "rgb(255, 255, 255)" } as const;

async function open(page: Page, numberFormat: string, locale: "ar" | "en", theme: "dark" | "light") {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto(`/number-bidi.html?numberFormat=${numberFormat}&locale=${locale}&theme=${theme}`);
	await expect(page.locator(`main[data-ready="true"][data-format="${numberFormat}"][data-theme="${theme}"]`)).toBeVisible();
	await page.evaluate(async () => {
		await document.fonts.load("14px 'IBM Plex Sans Variable'", "0123456789,.$%-+");
		await document.fonts.ready;
	});
	const state = await page.evaluate(() => ({
		usesPlex: document.fonts.check("14px 'IBM Plex Sans Variable'", `1${String.fromCodePoint(0xa0)}234`),
		rootClasses: [...document.documentElement.classList],
		background: getComputedStyle(document.querySelector("main") ?? document.body).backgroundColor,
	}));
	expect(state.usesPlex).toBe(true);
	expect(state.rootClasses).toContain(theme);
	expect(state.rootClasses).not.toContain(theme === "dark" ? "light" : "dark");
	expect(state.background).toBe(THEME_BACKGROUNDS[theme]);
	expect(errors).toEqual([]);
}

function expectLogicalOrder(samples: Measured[]) {
	for (const sample of samples) {
		if (sample.control) continue;
		if (sample.context === "bare") {
			expect(sample.visual, `${sample.name} ${JSON.stringify(sample.logical)}`).toBe(sample.logical);
		} else {
			expect(sample.visualCore, `${sample.name} in a sentence`).toBe(sample.logicalCore);
		}
	}
}

/**
 * At 320px the full row's price column is 53px wide and truncates a 9-character price (`95,123.45`) in every
 * number format alike, before and after this change (measured 2026-12-07); the separators have the same advance,
 * so the format cannot add or remove that truncation. Every other cell, and every cell at other widths, must
 * show in full.
 */
const NARROW_PRICE_COLUMN = {
	selector: '[data-trade="full-row"] a > div:first-child',
	reason: "53px price column at 320px truncates a 9-character price in every number format",
};

async function findTradeRowIssues(page: Page, viewportWidth: number) {
	return findLayoutIntegrityIssues(page, {
		root: '[data-surface="trade-rows"]',
		exceptions: viewportWidth === 320 ? [NARROW_PRICE_COLUMN] : [],
	});
}

const SURFACES = [
	{ label: "desktop dark", viewport: { width: 1440, height: 900 }, theme: "dark" as const, hasTouch: false },
	{ label: "phone 320 light coarse", viewport: { width: 320, height: 640 }, theme: "light" as const, hasTouch: true },
	{ label: "phone 375 light coarse", viewport: { width: 375, height: 812 }, theme: "light" as const, hasTouch: true },
	{ label: "phone 390 dark coarse", viewport: { width: 390, height: 844 }, theme: "dark" as const, hasTouch: true },
];

for (const surface of SURFACES) {
	test.describe(surface.label, () => {
		test.use({ viewport: surface.viewport, colorScheme: surface.theme, hasTouch: surface.hasTouch });

		for (const numberFormat of ["en-US", "de-DE", "fr-FR"]) {
			test(`lays out every ${numberFormat} number in logical order in an Arabic line`, async ({ page }) => {
				await open(page, numberFormat, "ar", surface.theme);
				const samples = await measure(page, SAMPLE_SELECTOR);
				expect(samples.filter((sample) => !sample.control)).toHaveLength(20);
				expectLogicalOrder(samples);

				const control = samples.find((sample) => sample.control && sample.context === "bare");
				expect(control?.visual, "an ASCII space still splits the digits, so the measurement can see a split").toBe("000 10");

				const cells = await measure(page, TRADE_CELL_SELECTOR);
				expect(cells).toHaveLength(4);
				expectLogicalOrder(cells);
				expect(await findTradeRowIssues(page, surface.viewport.width)).toEqual([]);
			});

			test(`keeps every ${numberFormat} number unchanged in an English line`, async ({ page }) => {
				await open(page, numberFormat, "en", surface.theme);
				expectLogicalOrder(await measure(page, SAMPLE_SELECTOR));
				const cells = await measure(page, TRADE_CELL_SELECTOR);
				expect(cells).toHaveLength(4);
				expectLogicalOrder(cells);
				expect(await findTradeRowIssues(page, surface.viewport.width)).toEqual([]);
			});
		}
	});
}

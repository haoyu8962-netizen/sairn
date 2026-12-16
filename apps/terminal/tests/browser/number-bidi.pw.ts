import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

interface Measured {
	name: string;
	context: string;
	control: boolean;
	unit: boolean;
	logical: string;
	visual: string;
	logicalCore: string;
	visualCore: string;
	/** The element's whole `textContent`, direction controls included. */
	raw: string;
	/** How many child nodes the element has; a sample is one text node. */
	childNodes: number;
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
					unit: element.dataset.unit === "true",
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
					raw: element.textContent ?? "",
					childNodes: element.childNodes.length,
				};
			});
		},
		{ controls: DIRECTION_CONTROLS, selector },
	);
}

const THEME_BACKGROUNDS = { dark: "rgb(15, 26, 31)", light: "rgb(255, 255, 255)" } as const;

/** Each sample's expected en-US text; other formats swap `,` and `.` character by character. */
const EXPECTED_SAMPLES: Record<string, string> = {
	whole: "10,000",
	"nine-digits": "123,456,789.12",
	"beyond-double": "9,007,199,254,740,993.01",
	tiny: "0.000000012345",
	negative: "-10,000.5",
	usd: "$95,000",
	"negative-usd": "-$1,234.50",
	price: "$88,140",
	percent: "+12,345.60%",
	token: "12,345.6789",
	"number-compact-grouped": "10,000T",
	"quote-compact": "1,234.56 USDH",
	"control-ascii-space": "10 000",
};
const EXPECTED_TRADE_CELLS = ["95,123.45", "123,456.7891", "3,456.78", "1,234.5678"];
const SEPARATORS: Record<string, { group: string; decimal: string }> = {
	"en-US": { group: ",", decimal: "." },
	"de-DE": { group: ".", decimal: "," },
	"fr-FR": { group: String.fromCodePoint(0xa0), decimal: "," },
};

function inFormat(english: string, numberFormat: string): string {
	const separators = SEPARATORS[numberFormat];
	if (!separators) throw new Error(`no separators for ${numberFormat}`);
	return [...english]
		.map((character) => {
			if (character === ",") return separators.group;
			if (character === ".") return separators.decimal;
			return character;
		})
		.join("");
}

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
		rootClasses: [...document.documentElement.classList],
		background: getComputedStyle(document.querySelector("main") ?? document.body).backgroundColor,
	}));
	expect(state.rootClasses).toContain(theme);
	expect(state.rootClasses).not.toContain(theme === "dark" ? "light" : "dark");
	expect(state.background).toBe(THEME_BACKGROUNDS[theme]);
	expect(errors).toEqual([]);
}

/**
 * Asks Chromium which fonts drew the text of each matched element (DevTools protocol
 * `CSS.getPlatformFontsForNode`). Only a web font the page loaded counts as custom, so a system
 * fallback for any digit or separator fails here even when styles.css still declares the face.
 */
async function readDrawingFonts(page: Page, selector: string) {
	const session = await page.context().newCDPSession(page);
	await session.send("DOM.enable");
	await session.send("CSS.enable");
	const { root } = await session.send("DOM.getDocument", { depth: -1 });
	const { nodeIds } = await session.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector });
	const result: { familyName: string; isCustomFont: boolean; glyphCount: number }[][] = [];
	for (const nodeId of nodeIds) {
		const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });
		result.push(fonts.map(({ familyName, isCustomFont, glyphCount }) => ({ familyName, isCustomFont, glyphCount })));
	}
	await session.detach();
	return result;
}

async function expectDrawnWithApplicationFont(page: Page, selector: string, count: number) {
	const fonts = await readDrawingFonts(page, selector);
	expect(fonts, selector).toHaveLength(count);
	for (const [index, used] of fonts.entries()) {
		expect(used, `${selector} #${index} is drawn with exactly one font`).toHaveLength(1);
		for (const font of used) {
			expect(font, `${selector} #${index}`).toMatchObject({ familyName: "IBM Plex Sans", isCustomFont: true });
		}
	}
}

function expectSamples(samples: Measured[], numberFormat: string) {
	for (const sample of samples) {
		expect(sample.childNodes, `${sample.name} (${sample.context}) is a single text node`).toBe(1);
		const english = EXPECTED_SAMPLES[sample.name];
		if (english === undefined) throw new Error(`unexpected sample ${sample.name}`);
		const expected = sample.control ? english : inFormat(english, numberFormat);
		expect(sample.logical, `${sample.name} (${sample.context}) text`).toBe(expected);
		if (sample.control) continue;
		if (sample.context === "bare" && !sample.unit) {
			expect(sample.visual, `${sample.name} drawn in logical order`).toBe(sample.logical);
		} else {
			expect(sample.visualCore, `${sample.name}: digits and separators of the sentence's number in logical order`).toBe(
				sample.logicalCore,
			);
		}
	}
}

/**
 * Compact notation past its largest unit still writes a group part (`1e16` → `10,000T`); the other compact
 * samples write none. Pins the code points of the element's whole raw `textContent` (direction controls
 * included, a single text node) and, bare and in a sentence, the drawn order of its digits.
 */
function expectCompactGroupedSample(samples: Measured[], numberFormat: string) {
	const group = SEPARATORS[numberFormat]?.group;
	if (group === undefined) throw new Error(`no separators for ${numberFormat}`);
	const compact = samples.filter((sample) => sample.name === "number-compact-grouped");
	expect(compact.map((sample) => sample.context)).toEqual(["bare", "sentence"]);
	for (const sample of compact) {
		expect(sample.childNodes, `${sample.context}: a single text node`).toBe(1);
		expect([...sample.raw].map((character) => character.codePointAt(0)), `${sample.context}: code points of the whole raw text`).toEqual([
			0x31,
			0x30,
			group.codePointAt(0),
			0x30,
			0x30,
			0x30,
			0x54,
		]);
		expect(sample.visualCore, `${sample.context}: digits drawn in logical order`).toBe(`10${group}000`);
	}
	expect(compact[0]?.visual, "bare: drawn in logical order").toBe(`10${group}000T`);
}

function expectTradeCells(cells: Measured[], numberFormat: string) {
	expect(cells.map((cell) => cell.logical)).toEqual(EXPECTED_TRADE_CELLS.map((text) => inFormat(text, numberFormat)));
	for (const cell of cells) expect(cell.visual, `${cell.name} drawn in logical order`).toBe(cell.logical);
}

/**
 * Reads every truncated or clipped element of the real trade rows without exceptions. At 320px exactly one is
 * expected: the full row's 53px price column truncates the 9-character price `95,123.45` in every number format
 * (content 57px wide on 2026-12-07; the separators have the same advance, so the format neither adds nor removes
 * it). The check fails when it disappears, when it grows past 59px, when its box changes, or when anything else
 * is cut off; at every other width nothing may be cut off.
 */
async function expectTradeRowGeometry(page: Page, viewportWidth: number, numberFormat: string) {
	const findings = await findLayoutIntegrityIssues(page, { root: '[data-surface="trade-rows"]' });
	if (viewportWidth !== 320) {
		expect(findings).toEqual([]);
		return;
	}
	expect(findings).toHaveLength(1);
	const [finding] = findings;
	expect(finding?.anchor, "the full row's price cell: section > row > link > first cell").toBe("0.0.0");
	expect(finding?.kind).toBe("truncated");
	expect(finding?.text).toBe(inFormat("95,123.45", numberFormat));
	const measured = /^content (\d+)px wide in a (\d+)px box$/u.exec(finding?.detail ?? "");
	expect(measured, finding?.detail).not.toBeNull();
	expect(Number(measured?.[2])).toBe(53);
	expect(Number(measured?.[1])).toBeGreaterThan(53);
	expect(Number(measured?.[1])).toBeLessThanOrEqual(59);
}

/** The words around a sentence sample, by interface language. */
const SENTENCE_AFFIXES = { en: ["Limit ", " per day"], ar: ["الحد ", " دولار"] } as const;

async function expectSentenceWording(page: Page, locale: "ar" | "en") {
	const lines = await page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('p[data-line="sentence"]')].map((line) => ({
			text: line.textContent ?? "",
			value: line.querySelector("[data-sample]")?.textContent ?? "",
		})),
	);
	expect(lines).toHaveLength(13);
	const [before, after] = SENTENCE_AFFIXES[locale];
	for (const line of lines) expect(line.text).toBe(`${before}${line.value}${after}`);
}

/**
 * Rule 14 relies on U+00A0 having the advance of U+0020 in the application font. The CDP family name cannot tell
 * two files of the same family apart, so this reads both advances from one element: a face that draws only U+00A0
 * from another file (another size, another subset) changes the no-break space and fails here. Range boxes snap to
 * 1/64px, so the two may differ by that much; a different face differs by about a pixel at this size.
 */
async function expectNoBreakSpaceAdvance(page: Page) {
	const widths = await page.evaluate(() => {
		const node = document.querySelector("[data-advance]")?.firstChild;
		if (!(node instanceof Text)) throw new Error("missing advance probe");
		const width = (offset: number) => {
			const range = document.createRange();
			range.setStart(node, offset);
			range.setEnd(node, offset + 1);
			return range.getBoundingClientRect().width;
		};
		return { space: width(1), noBreakSpace: width(3), text: node.data };
	});
	expect(widths.text).toBe(`1 2${String.fromCodePoint(0xa0)}3`);
	expect(widths.space).toBeGreaterThan(0);
	expect(Math.abs(widths.noBreakSpace - widths.space), JSON.stringify(widths)).toBeLessThan(0.05);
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
			test(`draws every ${numberFormat} number in logical order in the application font in Arabic (sentences: the number's digit run only, not the place of $ or the unit)`, async ({
				page,
			}) => {
				await open(page, numberFormat, "ar", surface.theme);
				const samples = await measure(page, SAMPLE_SELECTOR);
				expect(samples.filter((sample) => !sample.control)).toHaveLength(24);
				expectSamples(samples, numberFormat);
				expectCompactGroupedSample(samples, numberFormat);

				const control = samples.find((sample) => sample.control && sample.context === "bare");
				expect(control?.visual, "an ASCII space still splits the digits, so the measurement can see a split").toBe("000 10");

				const cells = await measure(page, TRADE_CELL_SELECTOR);
				expectTradeCells(cells, numberFormat);
				await expectDrawnWithApplicationFont(page, SAMPLE_SELECTOR, 26);
				await expectDrawnWithApplicationFont(page, TRADE_CELL_SELECTOR, 4);
				await expectNoBreakSpaceAdvance(page);
				await expectSentenceWording(page, "ar");
				await expectTradeRowGeometry(page, surface.viewport.width, numberFormat);
			});

			test(`draws every ${numberFormat} number unchanged in the application font in English (sentences: the number's digit run only)`, async ({
				page,
			}) => {
				await open(page, numberFormat, "en", surface.theme);
				const samples = await measure(page, SAMPLE_SELECTOR);
				expectSamples(samples, numberFormat);
				expectCompactGroupedSample(samples, numberFormat);
				expectTradeCells(await measure(page, TRADE_CELL_SELECTOR), numberFormat);
				await expectDrawnWithApplicationFont(page, SAMPLE_SELECTOR, 26);
				await expectDrawnWithApplicationFont(page, TRADE_CELL_SELECTOR, 4);
				await expectNoBreakSpaceAdvance(page);
				await expectSentenceWording(page, "en");
				await expectTradeRowGeometry(page, surface.viewport.width, numberFormat);
			});
		}
	});
}

test.describe("phone 320 dark coarse", () => {
	test.use({ viewport: { width: 320, height: 640 }, colorScheme: "dark", hasTouch: true });

	test("draws fr-FR numbers in the application font without new clipping in Arabic at 320px in the dark theme", async ({
		page,
	}) => {
		await open(page, "fr-FR", "ar", "dark");
		const samples = await measure(page, SAMPLE_SELECTOR);
		expectSamples(samples, "fr-FR");
		expectCompactGroupedSample(samples, "fr-FR");
		expectTradeCells(await measure(page, TRADE_CELL_SELECTOR), "fr-FR");
		await expectDrawnWithApplicationFont(page, SAMPLE_SELECTOR, 26);
		await expectDrawnWithApplicationFont(page, TRADE_CELL_SELECTOR, 4);
		await expectNoBreakSpaceAdvance(page);
		await expectSentenceWording(page, "ar");
		await expectTradeRowGeometry(page, 320, "fr-FR");
	});
});

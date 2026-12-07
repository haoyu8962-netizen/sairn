// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { i18n } from "@lingui/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type NumberFormatLocale,
	normalizeNumberFormatLocale,
	numberFormatLocales,
	numberSeparatorsByFormatLocale,
} from "@/config/i18n";
import {
	type FormatOptions,
	getNumberFormatters,
	type NumberFormatters,
	normalizeDecimalInput,
	useNumberFormat,
} from "@/lib/format";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { readWoff2GlyphCoverage } from "@/lib/tests/harness/woff2-cmap";
import type { AccountLedgerRow } from "@/lib/trade/account-ledger";
import { formatAccountLedgerAmount, formatAccountLedgerFee } from "@/lib/trade/account-ledger-format";

const formatSettings = vi.hoisted(() => ({ numberFormatLocale: "en-US" as string }));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => formatSettings.numberFormatLocale,
}));

const FORMATS = Object.keys(numberFormatLocales) as NumberFormatLocale[];
const LEGACY_FORMAT_VALUES = ["auto", "en-GB", "zh-CN", "ja-JP", "hi-IN", "ar-SA", "es-ES", "pt-BR", "ru-RU", "bogus"];

/**
 * Separators that the Unicode bidirectional algorithm keeps inside a run of digits. They have the
 * bidirectional class CS, and rule W4 joins a single CS between two digits into the number, so a
 * right-to-left line cannot split the number at them. U+202F (also CS) is left out on purpose: the
 * application font (IBM Plex Sans) has no glyph for it, so it would render in a fallback font at half
 * the width of the other separators (measured 2026-12-07, `docs/number-format-setting.md` rule 14).
 */
const RUN_JOINING_SEPARATORS = new Set([",", ".", "\u00A0"]);

/** Characters whose bidirectional class is WS, S or B: each one ends a digit run (UAX #9 W4-W7, L1). */
const RUN_BREAKING_RANGES: readonly (readonly [number, number])[] = [
	[0x09, 0x0d],
	[0x1c, 0x20],
	[0x85, 0x85],
	[0x1680, 0x1680],
	[0x2000, 0x200a],
	[0x2028, 0x2029],
	[0x205f, 0x205f],
	[0x3000, 0x3000],
];

function hasRunBreakingCharacter(text: string): boolean {
	for (const character of text) {
		const codePoint = character.codePointAt(0) ?? 0;
		if (RUN_BREAKING_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last)) return true;
	}
	return false;
}
const DIRECTION_CONTROL = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
const LRM = "\u200E";

function createRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let next = state;
		next = Math.imul(next ^ (next >>> 15), next | 1);
		next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
		return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
	};
}

function digits(random: () => number, length: number): string {
	let text = "";
	for (let index = 0; index < length; index += 1) text += String(Math.floor(random() * 10));
	return text;
}

/** Plain protocol decimal strings: whole, fractional, beyond nine digits, tiny and signed. */
function createDecimalStrings(seed: number, count: number): string[] {
	const random = createRandom(seed);
	const boundaries = [
		"0",
		"1",
		"999",
		"1000",
		"9999",
		"10000",
		"999999",
		"1000000",
		"123456789",
		"1234567890.12",
		"9007199254740993.01",
		"123456789012345678901234567890",
		"0.00000001",
		"0.000000000000000001",
		"-0.0001",
		"-10000",
		"+10000.5",
		"0001234.50",
	];
	const values = [...boundaries];
	for (let index = 0; index < count; index += 1) {
		const sign = ["", "", "-", "+"][Math.floor(random() * 4)];
		const shape = Math.floor(random() * 4);
		let integer = "0";
		if (shape === 1) integer = String(1 + Math.floor(random() * 9)) + digits(random, Math.floor(random() * 6));
		if (shape >= 2) integer = String(1 + Math.floor(random() * 9)) + digits(random, 6 + Math.floor(random() * 24));
		const fractionLength = shape === 0 ? 1 + Math.floor(random() * 18) : Math.floor(random() * 9);
		const fraction = fractionLength === 0 ? "" : `.${digits(random, fractionLength)}`;
		values.push(`${sign}${integer}${fraction}`);
	}
	return values;
}

function createNumbers(seed: number, count: number): number[] {
	const random = createRandom(seed);
	const values = [0, 1, -1, 999.995, 1000, -1000, 10000, 123456789.12, 9876543210.5, 0.00001234, -0.5, 1e15, 0.0001];
	for (let index = 0; index < count; index += 1) {
		const magnitude = 10 ** Math.floor(random() * 22 - 8);
		values.push((random() < 0.3 ? -1 : 1) * random() * magnitude);
	}
	return values;
}

type FormattedSample = { label: string; text: string };

function formatSamples(formatters: NumberFormatters, seed: number): FormattedSample[] {
	const samples: FormattedSample[] = [];
	for (const value of createDecimalStrings(seed, 150)) {
		samples.push({ label: `formatDecimalString(${value})`, text: formatters.formatDecimalString(value) });
	}
	for (const value of createNumbers(seed + 1, 150)) {
		samples.push(
			{ label: `formatNumber(${value})`, text: formatters.formatNumber(value) },
			{ label: `formatNumber(${value}, 2)`, text: formatters.formatNumber(value, 2) },
			{ label: `formatUSD(${value})`, text: formatters.formatUSD(value) },
			{ label: `formatUSD(${value}, full)`, text: formatters.formatUSD(value, { compact: false }) },
			{ label: `formatPrice(${value})`, text: formatters.formatPrice(value, { szDecimals: 2 }) },
			{
				label: `formatPrice(${value}, spot)`,
				text: formatters.formatPrice(value, { szDecimals: 0, marketType: "spot" }),
			},
			{ label: `formatLiquidationPrice(${value})`, text: formatters.formatLiquidationPrice(value, 3) },
			{ label: `formatPercent(${value})`, text: formatters.formatPercent(value / 100) },
			{ label: `formatToken(${value})`, text: formatters.formatToken(value, { decimals: 4, symbol: "ETH" }) },
			{ label: `formatQuoteAmount(${value})`, text: formatters.formatQuoteAmount(value, "USDC", 2) },
			{ label: `formatSlippageBps(${Math.abs(value)})`, text: formatters.formatSlippageBps(Math.abs(value)) ?? "" },
		);
	}
	return samples;
}

/** The text from the first digit to the last: what the bidirectional algorithm must keep as one run. */
function digitCore(text: string): string {
	const first = text.search(/\d/u);
	if (first === -1) return "";
	let last = text.length - 1;
	while (!/\d/u.test(text[last] ?? "")) last -= 1;
	return text.slice(first, last + 1);
}

function setFormat(format: string) {
	formatSettings.numberFormatLocale = format;
	notifyNumberFormatChange();
}

function toEnglishSeparators(text: string, format: NumberFormatLocale): string {
	const { group, decimal } = numberSeparatorsByFormatLocale[format];
	let result = "";
	for (const character of text) {
		if (character === group) continue;
		result += character === decimal ? "." : character;
	}
	return result;
}

function toEnglishGrouping(text: string, format: NumberFormatLocale): string {
	const { group, decimal } = numberSeparatorsByFormatLocale[format];
	let result = "";
	for (const character of text) {
		if (character === group) result += ",";
		else result += character === decimal ? "." : character;
	}
	return result;
}

function groupInteger(integer: string, group: string): string {
	let result = "";
	for (const [index, character] of [...integer].entries()) {
		if (index > 0 && (integer.length - index) % 3 === 0) result += group;
		result += character;
	}
	return result;
}

interface FontFace {
	source: string;
	ranges: readonly (readonly [number, number])[];
	covers: (codePoint: number) => boolean;
	hasGlyph: (codePoint: number) => boolean;
}

const FONT_FACE_DESCRIPTORS: Readonly<Record<string, string | null>> = {
	"font-family": '"IBM Plex Sans Variable"',
	"font-style": "normal",
	"font-display": "block",
	"font-weight": "100 700",
	src: null,
	"unicode-range": null,
};
const FONT_SOURCE_PATTERN =
	/^url\("(@fontsource-variable\/ibm-plex-sans\/files\/ibm-plex-sans-[a-z-]+-wght-normal\.woff2)"\) format\("woff2-variations"\)$/u;
const UNICODE_RANGE_TOKEN = /^U\+([0-9A-F]{1,6})(?:-([0-9A-F]{1,6}))?$/u;
const APPLICATION_FONT_SUBSETS = ["cyrillic-ext", "cyrillic", "greek", "vietnamese", "latin-ext", "latin"];
const requireFromTerminal = createRequire(resolve(__dirname, "../../../package.json"));

/** Removes CSS comments, keeping strings intact; an unterminated comment or string throws. */
function stripCssComments(css: string): string {
	let result = "";
	let index = 0;
	while (index < css.length) {
		const character = css[index] ?? "";
		if (character === "/" && css[index + 1] === "*") {
			const end = css.indexOf("*/", index + 2);
			if (end < 0) throw new Error("unterminated CSS comment");
			result += " ";
			index = end + 2;
			continue;
		}
		if (character === '"' || character === "'") {
			const end = css.indexOf(character, index + 1);
			if (end < 0) throw new Error("unterminated CSS string");
			result += css.slice(index, end + 1);
			index = end + 1;
			continue;
		}
		result += character;
		index += 1;
	}
	return result;
}

/** Splits comment-free CSS into its top-level statements and blocks, matching braces outside strings. */
function readTopLevelCss(css: string): { prelude: string; body: string | null }[] {
	const items: { prelude: string; body: string | null }[] = [];
	let index = 0;
	let start = 0;
	while (index < css.length) {
		const character = css[index] ?? "";
		if (character === '"' || character === "'") {
			index = css.indexOf(character, index + 1) + 1;
			continue;
		}
		if (character === ";") {
			items.push({ prelude: css.slice(start, index).trim(), body: null });
			start = index + 1;
		} else if (character === "{") {
			let depth = 1;
			let cursor = index + 1;
			while (depth > 0) {
				const inner = css[cursor];
				if (inner === undefined) throw new Error("unbalanced CSS braces");
				if (inner === '"' || inner === "'") cursor = css.indexOf(inner, cursor + 1);
				else if (inner === "{") depth += 1;
				else if (inner === "}") depth -= 1;
				cursor += 1;
			}
			items.push({ prelude: css.slice(start, index).trim(), body: css.slice(index + 1, cursor - 1) });
			index = cursor;
			start = cursor;
			continue;
		} else if (character === "}") {
			throw new Error("unbalanced CSS braces");
		}
		index += 1;
	}
	if (css.slice(start).trim() !== "") throw new Error("CSS ends inside a statement");
	return items.filter((item) => item.prelude !== "" || item.body !== null);
}

/**
 * Reads the application's @font-face rules in the one form styles.css writes them: lowercase
 * `@font-face` blocks at the top level of the stylesheet (never inside @media, @supports, @layer or
 * any other block), each with exactly the six known descriptors and their expected values, one woff2
 * source resolved to a file of the font package, and explicit uppercase hexadecimal ranges within
 * 0 to 10FFFF. Comments are ignored. Anything else that mentions @font-face throws, so a declaration
 * the browser would not apply cannot satisfy the contract; the browser check confirms the font that
 * actually draws the digits.
 */
function parseFontFaces(css: string): FontFace[] {
	const faces: FontFace[] = [];
	const stripped = stripCssComments(css);
	if (/@[\w-]*\\/u.test(stripped)) throw new Error("an at-rule name with a CSS escape cannot be read");
	for (const { prelude, body } of readTopLevelCss(stripped)) {
		const mentionsFontFace = /@font-face/iu.test(prelude) || /@font-face/iu.test(body ?? "");
		if (prelude !== "@font-face" || body === null) {
			if (mentionsFontFace)
				throw new Error(`@font-face outside a top-level @font-face block: ${JSON.stringify(prelude)}`);
			continue;
		}
		if (/[{}]/u.test(body)) throw new Error("nested block inside @font-face");
		const declarations = new Map<string, string>();
		for (const declaration of body.split(";")) {
			if (declaration.trim() === "") continue;
			const colon = declaration.indexOf(":");
			const property = declaration.slice(0, colon).trim();
			if (colon < 0 || !Object.hasOwn(FONT_FACE_DESCRIPTORS, property) || declarations.has(property)) {
				throw new Error(`unreadable @font-face declaration ${JSON.stringify(declaration.trim())}`);
			}
			declarations.set(
				property,
				declaration
					.slice(colon + 1)
					.replace(/\s+/gu, " ")
					.trim(),
			);
		}
		for (const [property, expected] of Object.entries(FONT_FACE_DESCRIPTORS)) {
			const value = declarations.get(property);
			if (value === undefined) throw new Error(`@font-face without ${property}`);
			if (expected !== null && value !== expected)
				throw new Error(`@font-face ${property} is ${JSON.stringify(value)}`);
		}
		const source = FONT_SOURCE_PATTERN.exec(declarations.get("src") ?? "")?.[1];
		if (!source) throw new Error(`unreadable @font-face src ${JSON.stringify(declarations.get("src"))}`);
		const file = requireFromTerminal.resolve(source);
		if (!existsSync(file)) throw new Error(`font file ${source} does not exist`);
		const ranges = (declarations.get("unicode-range") ?? "").split(",").map((token) => {
			const match = UNICODE_RANGE_TOKEN.exec(token.trim());
			if (!match) throw new Error(`unreadable unicode-range token ${JSON.stringify(token.trim())}`);
			const first = Number.parseInt(match[1] ?? "", 16);
			const last = match[2] === undefined ? first : Number.parseInt(match[2], 16);
			if (first > last || last > 0x10ffff) throw new Error(`invalid unicode-range ${JSON.stringify(token.trim())}`);
			return [first, last] as const;
		});
		faces.push({
			source,
			ranges,
			covers: (codePoint) => ranges.some(([first, last]) => codePoint >= first && codePoint <= last),
			hasGlyph: readWoff2GlyphCoverage(new Uint8Array(readFileSync(file))),
		});
	}
	return faces;
}

function readApplicationFontFaces(): FontFace[] {
	return parseFontFaces(readFileSync(resolve(__dirname, "../../styles.css"), "utf8"));
}

describe("number separators and right-to-left text", () => {
	let container: HTMLDivElement;
	let root: Root;
	const renders: NumberFormatters[] = [];

	function Probe() {
		renders.push(useNumberFormat());
		return null;
	}

	function currentRendered(): NumberFormatters {
		const formatters = renders.at(-1);
		if (!formatters) throw new Error("the probe did not render");
		return formatters;
	}

	beforeAll(() => {
		(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
		act(() => root.render(<Probe />));
	});

	afterAll(() => {
		act(() => root.unmount());
		container.remove();
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
	});

	beforeEach(() => {
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		act(() => setFormat("en-US"));
	});

	it("uses only separators that keep a number in one digit run, written the same way in each option label", () => {
		for (const format of FORMATS) {
			const { group, decimal } = numberSeparatorsByFormatLocale[format];
			expect(RUN_JOINING_SEPARATORS.has(group), `${format} group U+${group.codePointAt(0)?.toString(16)}`).toBe(true);
			expect(RUN_JOINING_SEPARATORS.has(decimal), `${format} decimal`).toBe(true);
			expect(group).not.toBe(decimal);
			expect(numberFormatLocales[format]).toBe(`1${group}234${decimal}56`);
		}
	});

	it("draws every separator and digit with the one declared application font face that covers it", () => {
		const faces = readApplicationFontFaces();
		expect(faces.map((face) => face.source).sort()).toEqual(
			APPLICATION_FONT_SUBSETS.map(
				(subset) => `@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-${subset}-wght-normal.woff2`,
			).sort(),
		);
		const separators = FORMATS.flatMap((format) => Object.values(numberSeparatorsByFormatLocale[format]));
		for (const character of [...separators, ..."0123456789$%+-"]) {
			const codePoint = character.codePointAt(0) ?? 0;
			const covering = faces.filter((face) => face.covers(codePoint));
			expect(
				covering.map((face) => face.source),
				`U+${codePoint.toString(16)}`,
			).toHaveLength(1);
			expect(covering[0]?.hasGlyph(codePoint), `U+${codePoint.toString(16)}`).toBe(true);
		}
		const narrowNoBreakSpace = 0x202f;
		expect(faces.some((face) => face.covers(narrowNoBreakSpace))).toBe(true);
		expect(faces.some((face) => face.covers(narrowNoBreakSpace) && face.hasGlyph(narrowNoBreakSpace))).toBe(false);
	});

	it("refuses a font-face declaration it cannot read or that a browser would not apply", () => {
		const valid = `@import "tailwindcss";\n@font-face {\n  font-family: "IBM Plex Sans Variable";\n  font-style: normal;\n  font-display: block;\n  font-weight: 100 700;\n  src: url("@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2")\n    format("woff2-variations");\n  unicode-range: U+0000-00FF, U+2000-206F;\n}\n/* a comment */\n@theme inline {\n  --font-sans: "IBM Plex Sans Variable";\n}`;
		expect(parseFontFaces(valid)).toHaveLength(1);
		expect(parseFontFaces(valid.replace("U+0000-00FF", "U+0000-007F, U+0080-00FF"))).toHaveLength(1);
		const face = valid.slice(valid.indexOf("@font-face"), valid.indexOf("}") + 1);
		for (const [from, to] of [
			["U+0000-00FF", "INVALID(U+0000-00FF)"],
			["U+0000-00FF", "U+00??"],
			["U+0000-00FF", "u+0000-00ff"],
			["U+0000-00FF", "U+00FF-0000"],
			["U+0000-00FF", "U+0000-110000"],
			["ibm-plex-sans-latin-wght-normal.woff2", "missing/ibm-plex-sans-latin-wght-normal.woff2"],
			["ibm-plex-sans-latin-wght-normal.woff2", "ibm-plex-sans-latin-missing-normal.woff2"],
			['format("woff2-variations")', 'format("woff2-variations"), local("Plex")'],
			["font-display: block;", "font-display: block; size-adjust: 90%;"],
			["font-style: normal;", "font-style: oblique;"],
			['font-family: "IBM Plex Sans Variable";', "font-family: 'IBM Plex Sans Variable';"],
			["@font-face {", "@FONT-FACE {"],
			[face, `/* ${face} */`],
			[face, `@media (max-width: 0px) {\n${face}\n}`],
			[face, `@supports (display: nonsense) {\n${face}\n}`],
			[face, `@layer fonts {\n${face}\n}`],
			["}\n/* a comment */", "\n/* unterminated"],
			[face, `${face}\n@f\\6f nt-face {\n  font-family: "IBM Plex Sans Variable";\n  unicode-range: U+A0;\n}`],
			["@theme inline {", "@th\\65me inline {"],
		] as const) {
			const mutated = valid.replace(from, to);
			expect(mutated, to).not.toBe(valid);
			const read = () => {
				const faces = parseFontFaces(mutated);
				if (faces.length !== 1) throw new Error(`read ${faces.length} faces`);
			};
			expect(read, to).toThrow();
		}
	});

	for (const direction of ["ltr", "rtl"] as const) {
		for (const format of FORMATS) {
			it(`keeps the digits of every ${format} result in one run in a ${direction} interface`, () => {
				act(() => i18n.loadAndActivate({ locale: direction === "rtl" ? "ar" : "en", messages: {} }));
				act(() => setFormat(format));
				const failures: string[] = [];
				for (const seed of [7, 20261207, 424242]) {
					for (const { label, text } of formatSamples(currentRendered(), seed)) {
						const core = digitCore(text);
						if (core === "") continue;
						if (hasRunBreakingCharacter(core) || !/^\d+(?:[^\d]\d+)*$/u.test(core))
							failures.push(`${label} -> ${JSON.stringify(text)}`);
						for (const character of core.replace(/\d/gu, "")) {
							if (!RUN_JOINING_SEPARATORS.has(character)) failures.push(`${label} -> ${JSON.stringify(text)}`);
						}
					}
				}
				expect(failures.slice(0, 5)).toEqual([]);
			});
		}
	}

	for (const format of FORMATS) {
		it(`can recover every ${format} result losslessly from the en-US result`, () => {
			act(() => setFormat("en-US"));
			const english = formatSamples(getNumberFormatters(), 99);
			act(() => setFormat(format));
			const formatted = formatSamples(getNumberFormatters(), 99);
			expect(formatted).toHaveLength(english.length);
			for (const [index, sample] of formatted.entries()) {
				expect(toEnglishSeparators(sample.text, format), sample.label).toBe(english[index]?.text.replaceAll(",", ""));
			}
		});

		it(`groups every ${format} result where an independent en-US Intl formatter groups it`, () => {
			act(() => setFormat(format));
			const { formatNumber, formatPercent, formatUSD } = getNumberFormatters();
			const englishNumber = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
			const englishUsd = new Intl.NumberFormat("en-US", {
				style: "currency",
				currency: "USD",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2,
			});
			const englishPercent = new Intl.NumberFormat("en-US", {
				style: "percent",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2,
				signDisplay: "exceptZero",
			});
			for (const value of createNumbers(73, 300)) {
				expect(toEnglishGrouping(formatNumber(value, 2), format), String(value)).toBe(englishNumber.format(value));
				expect(toEnglishGrouping(formatUSD(value, { compact: false }), format), String(value)).toBe(
					englishUsd.format(value),
				);
				expect(toEnglishGrouping(formatPercent(value / 100), format), String(value)).toBe(
					englishPercent.format(value / 100),
				);
			}
		});

		it(`writes an exact decimal string with the ${format} separators in the independently expected places`, () => {
			act(() => setFormat(format));
			const { group, decimal } = numberSeparatorsByFormatLocale[format];
			const { formatDecimalString } = getNumberFormatters();
			for (const value of createDecimalStrings(41, 300)) {
				const [, sign = "", integer = "", fraction] = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(value) ?? [];
				const grouped = groupInteger(integer.replace(/^0+(?=\d)/u, ""), group);
				const expected = fraction === undefined ? `${sign}${grouped}` : `${sign}${grouped}${decimal}${fraction}`;
				expect(formatDecimalString(value), value).toBe(expected);
			}
		});

		it(`keeps every digit of an exact decimal string with the ${format} separators`, () => {
			act(() => setFormat(format));
			const { formatDecimalString } = getNumberFormatters();
			for (const value of createDecimalStrings(31, 300)) {
				const [, sign = "", integer = "", fraction = ""] = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(value) ?? [];
				const expectedDigits = `${integer.replace(/^0+(?=\d)/u, "")}${fraction}`;
				const text = formatDecimalString(value);
				expect(text.startsWith(sign), value).toBe(true);
				expect(text.replace(/\D/gu, ""), value).toBe(expectedDigits);
			}
		});

		it(`round-trips typed decimal input with the ${format} decimal sign to the protocol string`, () => {
			act(() => setFormat(format));
			const { decimal } = numberSeparatorsByFormatLocale[format];
			for (const value of createDecimalStrings(57, 200)) {
				const protocol = value.replace(/^\+/u, "");
				expect(normalizeDecimalInput(protocol), protocol).toBe(protocol);
				expect(normalizeDecimalInput(normalizeDecimalInput(protocol))).toBe(protocol);
				if (decimal === ",") expect(normalizeDecimalInput(protocol.replace(".", ",")), protocol).toBe(protocol);
			}
		});
	}

	it("adds no direction control outside a right-to-left interface and only a leading mark inside one", () => {
		for (const format of FORMATS) {
			act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
			act(() => setFormat(format));
			const plain = formatSamples(getNumberFormatters(), 11);
			for (const { label, text } of [...plain, ...formatSamples(currentRendered(), 11)]) {
				expect(DIRECTION_CONTROL.test(text), `${format} ${label} ${JSON.stringify(text)}`).toBe(false);
			}
			act(() => i18n.loadAndActivate({ locale: "ar", messages: {} }));
			const arabic = formatSamples(currentRendered(), 11);
			for (const [index, { label, text }] of arabic.entries()) {
				const unmarked = plain[index]?.text ?? "";
				expect([unmarked, `${LRM}${unmarked}`], `${format} ${label}`).toContain(text);
				expect(DIRECTION_CONTROL.test(text.replace(/^\u200E/u, "")), label).toBe(false);
			}
		}
	});

	it("maps every legacy stored value to its option, whose separators keep digit runs", () => {
		const expected: Record<string, NumberFormatLocale> = {
			auto: "en-US",
			"en-GB": "en-US",
			"zh-CN": "en-US",
			"ja-JP": "en-US",
			"hi-IN": "en-US",
			"ar-SA": "en-US",
			"es-ES": "de-DE",
			"pt-BR": "de-DE",
			"ru-RU": "fr-FR",
			bogus: "en-US",
		};
		for (const value of LEGACY_FORMAT_VALUES) {
			const format = normalizeNumberFormatLocale(value);
			expect(format, value).toBe(expected[value]);
			expect(RUN_JOINING_SEPARATORS.has(numberSeparatorsByFormatLocale[format].group), value).toBe(true);
		}
		expect(normalizeNumberFormatLocale(42)).toBe("en-US");
	});

	for (const format of FORMATS) {
		it(`marks exactly the signed ${format} results with one leading left-to-right mark in Arabic`, () => {
			act(() => setFormat(format));
			const { group, decimal } = numberSeparatorsByFormatLocale[format];
			const expectedSigned = `-1${group}234${decimal}50`;
			const expectedUnsigned = `1${group}234${decimal}50`;
			for (const locale of ["en", "ar"] as const) {
				act(() => i18n.loadAndActivate({ locale, messages: {} }));
				const mark = locale === "ar" ? LRM : "";
				const formatters = currentRendered();
				expect(formatters.formatNumber(-1234.5, 2), locale).toBe(`${mark}${expectedSigned}`);
				expect(formatters.formatDecimalString("-1234.50"), locale).toBe(`${mark}${expectedSigned}`);
				expect(formatters.formatPercent(0.125, { signDisplay: "always" }), locale).toBe(`${mark}+12${decimal}50%`);
				expect(formatters.formatUSD(-1234.5, { compact: false }), locale).toBe(`${mark}-$1${group}234${decimal}50`);
				expect(formatters.formatNumber(1234.5, 2), locale).toBe(expectedUnsigned);
				expect(formatters.formatUSD(1234.5, { compact: false }), locale).toBe(`$1${group}234${decimal}50`);
				expect(formatters.formatDecimalString("not a number"), locale).toBe("-");
				expect(formatters.formatNumber(Number.NaN), locale).toBe("-");
				expect(formatters.markLeadingSign("+1.5%"), locale).toBe(`${mark}+1.5%`);
				expect(formatters.markLeadingSign("-"), locale).toBe("-");
			}
		});
	}

	it("isolates a number containing an ASCII or a no-break space in Arabic and nothing else", () => {
		const lri = String.fromCodePoint(0x2066);
		const pdi = String.fromCodePoint(0x2069);
		const nbsp = String.fromCodePoint(0xa0);
		const samples = [`10${nbsp}000`, "10 000", "10,000", "10.000", "10000"];
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		for (const sample of samples) expect(currentRendered().isolateNumber(sample), sample).toBe(sample);
		for (const sample of samples) expect(getNumberFormatters().isolateNumber(sample), sample).toBe(sample);
		act(() => i18n.loadAndActivate({ locale: "ar", messages: {} }));
		const { isolateNumber } = currentRendered();
		expect(isolateNumber(`10${nbsp}000`)).toBe(`${lri}10${nbsp}000${pdi}`);
		expect(isolateNumber("10 000")).toBe(`${lri}10 000${pdi}`);
		expect(isolateNumber("10,000")).toBe("10,000");
		expect(isolateNumber("10.000")).toBe("10.000");
		expect(isolateNumber("10000")).toBe("10000");
	});

	for (const viewportWidth of [320, 375, 390, 667, 1001, 1440]) {
		it(`gives an Arabic interface the same digit runs at a ${viewportWidth}px viewport`, () => {
			const original = window.innerWidth;
			try {
				Object.defineProperty(window, "innerWidth", { configurable: true, value: viewportWidth });
				window.dispatchEvent(new Event("resize"));
				act(() => i18n.loadAndActivate({ locale: "ar", messages: {} }));
				for (const format of FORMATS) {
					act(() => setFormat(format));
					const { group, decimal } = numberSeparatorsByFormatLocale[format];
					const formatters = currentRendered();
					expect(formatters.formatDecimalString("123456789.12")).toBe(`123${group}456${group}789${decimal}12`);
					expect(formatters.formatNumber(10000, 0)).toBe(`10${group}000`);
					expect(formatters.formatUSD(95000, { compact: false, decimals: 0 })).toBe(`$95${group}000`);
					expect(formatters.formatToken("12345.6789", 4)).toBe(`12${group}345${decimal}6789`);
				}
			} finally {
				Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
			}
		});
	}

	for (const format of FORMATS) {
		it(`writes every ${format} amount with its unit where an independent en-US Intl formatter writes it`, () => {
			act(() => setFormat(format));
			const { formatPrice, formatQuoteAmount, formatToken } = getNumberFormatters();
			const fixed = (digits: number) =>
				new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
			const usd = new Intl.NumberFormat("en-US", {
				style: "currency",
				currency: "USD",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2,
			});
			for (const value of createNumbers(97, 300)) {
				const token = formatToken(value, { decimals: 4, symbol: "ETH" });
				const quote = formatQuoteAmount(value, "USDC", 2);
				const price = formatPrice(value, { decimals: 2, trimZeros: false });
				for (const text of [token, quote, price]) expect(text, String(value)).toMatch(/\d/u);
				expect(toEnglishGrouping(token, format), String(value)).toBe(`${fixed(4).format(value)} ETH`);
				expect(toEnglishGrouping(quote, format), String(value)).toBe(`${fixed(2).format(value)} USDC`);
				expect(toEnglishGrouping(price, format), String(value)).toBe(usd.format(value));
			}
		});
	}

	/** The en-US text with the format's separators swapped in, character by character. */
	/** The expected separators, written in the test rather than read from the production table. */
	const EXPECTED_SEPARATORS: Record<NumberFormatLocale, { group: string; decimal: string }> = {
		"en-US": { group: ",", decimal: "." },
		"de-DE": { group: ".", decimal: "," },
		"fr-FR": { group: String.fromCodePoint(0xa0), decimal: "," },
	};

	function inFormat(english: string, format: NumberFormatLocale): string {
		const { group, decimal } = EXPECTED_SEPARATORS[format];
		return [...english]
			.map((character) => (character === "," ? group : character === "." ? decimal : character))
			.join("");
	}

	const BRANCH_EXPECTATIONS: {
		label: string;
		format: (formatters: NumberFormatters) => string | null;
		english: string;
	}[] = [
		{ label: "USD below the compact threshold", format: (f) => f.formatUSD(9999.99), english: "$9,999.99" },
		{ label: "negative USD below the threshold", format: (f) => f.formatUSD(-9999.5), english: "-$9,999.50" },
		{ label: "USD at the compact threshold", format: (f) => f.formatUSD(10000), english: "$10K" },
		{ label: "compact USD with a fraction", format: (f) => f.formatUSD(12345.678), english: "$12.35K" },
		{ label: "negative compact USD", format: (f) => f.formatUSD(-1234567), english: "-$1.23M" },
		{ label: "compact liquidation price", format: (f) => f.formatLiquidationPrice(1234567.891, 3), english: "$1.235M" },
		{
			label: "negative compact liquidation",
			format: (f) => f.formatLiquidationPrice(-1234567.891, 3),
			english: "-$1.235M",
		},
		{
			label: "liquidation below 1,000,000",
			format: (f) => f.formatLiquidationPrice(-123456.78, 3),
			english: "-$123,457",
		},
		{
			label: "liquidation just below the compact cut",
			format: (f) => f.formatLiquidationPrice(999999.4, 3),
			english: "$999,999",
		},
		{
			label: "market price, protocol zeros kept",
			format: (f) => f.formatPrice("85.81", { szDecimals: 2 }),
			english: "$85.810",
		},
		{
			label: "market price, five significant figures",
			format: (f) => f.formatPrice(88140.123, { szDecimals: 4 }),
			english: "$88,140",
		},
		{
			label: "negative market price",
			format: (f) => f.formatPrice("-3456.789", { szDecimals: 3 }),
			english: "-$3,456.8",
		},
		{ label: "tiny market price", format: (f) => f.formatPrice("0.00001234", { szDecimals: 0 }), english: "$0.000012" },
		{ label: "slippage in basis points", format: (f) => f.formatSlippageBps(37), english: "0.37%" },
		{ label: "sub-basis-point slippage", format: (f) => f.formatSlippageBps(0.0793), english: "0.0008%" },
		{ label: "slippage below the display floor", format: (f) => f.formatSlippageBps(0.005), english: "<0.0001%" },
		{ label: "slippage lower bound", format: (f) => f.formatSlippageBps(120, { lowerBound: true }), english: ">1.20%" },
		{ label: "large slippage", format: (f) => f.formatSlippageBps(1234567), english: "12,345.67%" },
		{
			label: "compact token with a symbol",
			format: (f) => f.formatToken(123456.78, { compact: true, decimals: 2, symbol: "ETH" }),
			english: "123.46K ETH",
		},
		{ label: "compact number", format: (f) => f.formatNumber(123456, { compact: true }), english: "123.456K" },
		{
			label: "number just below the compact threshold",
			format: (f) => f.formatNumber(9999, { compact: true }),
			english: "9,999",
		},
		{
			label: "percent without a sign",
			format: (f) => f.formatPercent(0.125, { signDisplay: "never" }),
			english: "12.50%",
		},
		{ label: "negative percent with one decimal", format: (f) => f.formatPercent(-0.125, 1), english: "-12.5%" },
		{
			label: "large percent asked to be compact",
			format: (f) => f.formatPercent(150, { compact: true }),
			english: "+15,000.00%",
		},
		{
			label: "compact market price",
			format: (f) => f.formatPrice(1234567.5, { szDecimals: 2, compact: true }),
			english: "$1.2346M",
		},
		{
			label: "market price with trimmed zeros",
			format: (f) => f.formatPrice("85.81", { szDecimals: 2, trimZeros: true }),
			english: "$85.81",
		},
		{ label: "price with explicit decimals", format: (f) => f.formatPrice(1234.5, { decimals: 0 }), english: "$1,235" },
		{ label: "USD with a numeric precision", format: (f) => f.formatUSD(1234.5, 0), english: "$1,235" },
		{
			label: "USD with an explicit sign",
			format: (f) => f.formatUSD(1234.5, { signDisplay: "always", compact: false }),
			english: "+$1,234.50",
		},
		{
			label: "exact decimal with trimmed zeros",
			format: (f) => f.formatDecimalString("1234.5000", { trimTrailingZeros: true }),
			english: "1,234.5",
		},
		{
			label: "compact liquidation price without currency",
			format: (f) => f.formatLiquidationPrice(1234567.891, 3, { style: "decimal" }),
			english: "1.235M",
		},
		{
			label: "Earn phone stat: compact USD with at most one decimal",
			format: (f) => f.formatUSD(12345.67, { compact: true, minimumFractionDigits: 0, maximumFractionDigits: 1 }),
			english: "$12.3K",
		},
		{
			label: "Earn phone stat below the compact threshold",
			format: (f) => f.formatUSD(9876.5, { compact: true, minimumFractionDigits: 0, maximumFractionDigits: 1 }),
			english: "$9,876.5",
		},
		{
			label: "collateral USD with a narrow symbol",
			format: (f) => f.formatUSD(1234.5, { compact: false, currencyDisplay: "narrowSymbol" }),
			english: "$1,234.50",
		},
		{
			label: "spot volume quote with fixed fraction digits",
			format: (f) => f.formatQuoteAmount(1234567.891, "USDC", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
			english: "1,234,567.89 USDC",
		},
		{
			label: "signed quote amount",
			format: (f) => f.formatQuoteAmount(12.5, "USDH", { decimals: 2, signDisplay: "always" }),
			english: "+12.50 USDH",
		},
		{
			label: "token with a maximum below the default five decimals (the default minimum wins)",
			format: (f) => f.formatToken(1234.56789, { symbol: "HYPE", maximumFractionDigits: 2 }),
			english: "1,234.56789 HYPE",
		},
		{
			label: "ledger token amount: up to eight decimals, none required",
			format: (f) => f.formatToken(1234.5, { compact: false, maximumFractionDigits: 8, minimumFractionDigits: 0 }),
			english: "1,234.5",
		},
		{
			label: "signed token amount",
			format: (f) => f.formatToken(-12.3, { compact: false, decimals: 2, signDisplay: "exceptZero" }),
			english: "-12.30",
		},
		{
			label: "funding rate with four fraction digits",
			format: (f) => f.formatPercent(0.000123, { maximumFractionDigits: 4, minimumFractionDigits: 4 }),
			english: "+0.0123%",
		},
		{
			label: "price with fixed fraction digits",
			format: (f) => f.formatNumber(95123.456, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
			english: "95,123.46",
		},
		{
			label: "signed change with fixed fraction digits",
			format: (f) =>
				f.formatNumber(-123.4, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
			english: "-123.4",
		},
		{
			label: "ledger token amount keeps all eight decimals",
			format: (f) =>
				f.formatToken(1234.56789123, { compact: false, maximumFractionDigits: 8, minimumFractionDigits: 0 }),
			english: "1,234.56789123",
		},
		{
			label: "ledger token amount rounds past eight decimals",
			format: (f) =>
				f.formatToken(1234.567891235, { compact: false, maximumFractionDigits: 8, minimumFractionDigits: 0 }),
			english: "1,234.56789124",
		},
		{
			label: "referral reward keeps all eight decimals (weiDecimals 8)",
			format: (f) => f.formatToken(1234.56789123, { symbol: "HYPE", maximumFractionDigits: 8 }),
			english: "1,234.56789123 HYPE",
		},
		{
			label: "referral reward rounds past eight decimals",
			format: (f) => f.formatToken(1234.567891235, { symbol: "HYPE", maximumFractionDigits: 8 }),
			english: "1,234.56789124 HYPE",
		},
		{
			label: "positive rate without a plus sign (signDisplay auto)",
			format: (f) =>
				f.formatPercent(0.000123, { signDisplay: "auto", minimumFractionDigits: 4, maximumFractionDigits: 4 }),
			english: "0.0123%",
		},
		{
			label: "four-decimal rate padded with a zero",
			format: (f) => f.formatPercent(0.00012, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
			english: "+0.0120%",
		},
		{
			label: "four-decimal rate rounded",
			format: (f) => f.formatPercent(0.0000123456, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
			english: "+0.0012%",
		},
		{
			label: "four-decimal rate rounded up in the last digit (not truncated)",
			format: (f) => f.formatPercent(0.00001256, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
			english: "+0.0013%",
		},
		{
			label: "USD with no decimals",
			format: (f) => f.formatUSD(1234.567, { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
			english: "$1,235",
		},
		{
			label: "quote amount with no decimals",
			format: (f) => f.formatQuoteAmount(1234.567, "USDH", { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
			english: "1,235 USDH",
		},
	];

	for (const format of FORMATS) {
		it(`writes every compact, signed, liquidation, market-price and slippage branch in ${format} as expected`, () => {
			act(() => setFormat(format));
			for (const locale of ["en", "ar"] as const) {
				act(() => i18n.loadAndActivate({ locale, messages: {} }));
				const formatters = currentRendered();
				for (const { label, format: write, english } of BRANCH_EXPECTATIONS) {
					const mark = locale === "ar" && /^[+-]\d|^[+-]\$/u.test(english) ? LRM : "";
					expect(write(formatters), `${label} (${locale})`).toBe(`${mark}${inFormat(english, format)}`);
				}
			}
		});
	}

	/**
	 * `formatQuoteAmount` with an options object, as the desktop order table calls it for a market quoted in another
	 * stablecoin, on both sides of the compact threshold. Each format's expectation is written out by hand, the
	 * fr-FR group as U+00A0 (`NB`), so a branch that writes another separator cannot match.
	 */
	const NB = String.fromCodePoint(0xa0);
	const QUOTE_CASES: { value: number; options: FormatOptions; expected: Record<NumberFormatLocale, string> }[] = [
		{
			value: 1234.56,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "1,234.56 USDH", "de-DE": "1.234,56 USDH", "fr-FR": `1${NB}234,56 USDH` },
		},
		{
			value: -1234.56,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "-1,234.56 USDH", "de-DE": "-1.234,56 USDH", "fr-FR": `-1${NB}234,56 USDH` },
		},
		{
			value: 9999.99,
			options: { compact: true },
			expected: { "en-US": "9,999.99000 USDH", "de-DE": "9.999,99000 USDH", "fr-FR": `9${NB}999,99000 USDH` },
		},
		{
			value: 10000,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "10.00K USDH", "de-DE": "10,00K USDH", "fr-FR": "10,00K USDH" },
		},
		{
			value: -10000,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "-10.00K USDH", "de-DE": "-10,00K USDH", "fr-FR": "-10,00K USDH" },
		},
		{
			value: 12345.678,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "12.35K USDH", "de-DE": "12,35K USDH", "fr-FR": "12,35K USDH" },
		},
		{
			value: -1234567,
			options: { compact: true, decimals: 2 },
			expected: { "en-US": "-1.23M USDH", "de-DE": "-1,23M USDH", "fr-FR": "-1,23M USDH" },
		},
		{
			value: 123456.789,
			options: { compact: false, decimals: 3 },
			expected: { "en-US": "123,456.789 USDH", "de-DE": "123.456,789 USDH", "fr-FR": `123${NB}456,789 USDH` },
		},
	];

	for (const format of FORMATS) {
		it(`writes quote amounts with options in ${format} on both sides of the compact threshold`, () => {
			act(() => setFormat(format));
			for (const locale of ["en", "ar"] as const) {
				act(() => i18n.loadAndActivate({ locale, messages: {} }));
				const { formatQuoteAmount } = currentRendered();
				for (const { value, options, expected } of QUOTE_CASES) {
					const mark = locale === "ar" && value < 0 ? LRM : "";
					expect(formatQuoteAmount(value, "USDH", options), `${value} ${JSON.stringify(options)} (${locale})`).toBe(
						`${mark}${expected[format]}`,
					);
				}
			}
		});
	}

	/**
	 * Compact notation that still writes a group part: past the largest compact unit (T) Intl groups the
	 * mantissa, so `1e16` becomes `10,000T`. The samples above stay below that and write no group part in
	 * compact notation. Each format's text is written out by hand, the fr-FR group as U+00A0 (`NB`).
	 */
	const COMPACT_GROUP_CASES: {
		label: string;
		write: (f: NumberFormatters) => string;
		expected: Record<NumberFormatLocale, string>;
	}[] = [
		{
			label: "formatNumber",
			write: (f) => f.formatNumber(1e16, { compact: true }),
			expected: { "en-US": "10,000T", "de-DE": "10.000T", "fr-FR": `10${NB}000T` },
		},
		{
			label: "formatUSD",
			write: (f) => f.formatUSD(1e16),
			expected: { "en-US": "$10,000T", "de-DE": "$10.000T", "fr-FR": `$10${NB}000T` },
		},
		{
			label: "formatToken",
			write: (f) => f.formatToken(1e16, { compact: true, decimals: 2, symbol: "ETH" }),
			expected: { "en-US": "10,000.00T ETH", "de-DE": "10.000,00T ETH", "fr-FR": `10${NB}000,00T ETH` },
		},
		{
			label: "formatQuoteAmount",
			write: (f) => f.formatQuoteAmount(1e16, "USDH", { compact: true, decimals: 2 }),
			expected: { "en-US": "10,000.00T USDH", "de-DE": "10.000,00T USDH", "fr-FR": `10${NB}000,00T USDH` },
		},
	];

	for (const format of FORMATS) {
		it(`writes the group part of compact notation past the largest unit in ${format}`, () => {
			act(() => setFormat(format));
			for (const locale of ["en", "ar"] as const) {
				act(() => i18n.loadAndActivate({ locale, messages: {} }));
				const formatters = currentRendered();
				for (const { label, write, expected } of COMPACT_GROUP_CASES) {
					expect(write(formatters), `${label} (${locale})`).toBe(expected[format]);
				}
			}
		});
	}

	/**
	 * The account ledger's own helpers, so the real `LEDGER_FORMAT_OPTIONS` (up to eight decimals) is what is
	 * checked, not a copy of it: an amount with all eight decimals and a fee that rounds up in the eighth.
	 */
	const LEDGER_ROW: AccountLedgerRow = {
		action: "withdrawal",
		amount: "1234.56789123",
		destination: { kind: "arbitrum" },
		explorer: "hyperliquid",
		fee: { amount: "1234.567891235", token: "USDC" },
		hash: "0xabc",
		id: "withdrawal-1",
		rawType: "withdraw",
		source: { kind: "perps" },
		time: Date.UTC(2026, 9, 2, 8, 30),
		token: "USDC",
	};
	const LEDGER_EXPECTED: Record<NumberFormatLocale, { amount: string; fee: string }> = {
		"en-US": { amount: "+1,234.56789123 USDC", fee: "1,234.56789124 USDC" },
		"de-DE": { amount: "+1.234,56789123 USDC", fee: "1.234,56789124 USDC" },
		"fr-FR": { amount: `+1${NB}234,56789123 USDC`, fee: `1${NB}234,56789124 USDC` },
	};

	for (const format of FORMATS) {
		it(`writes ledger amounts and fees through the ledger helpers with eight decimals in ${format}`, () => {
			act(() => setFormat(format));
			for (const locale of ["en", "ar"] as const) {
				act(() => i18n.loadAndActivate({ locale, messages: {} }));
				const formatters = currentRendered();
				const displayName = (token: string) => token;
				const mark = locale === "ar" ? LRM : "";
				expect(formatAccountLedgerAmount(LEDGER_ROW, formatters, displayName), `amount (${locale})`).toBe(
					`${mark}${LEDGER_EXPECTED[format].amount}`,
				);
				expect(formatAccountLedgerFee(LEDGER_ROW, formatters, displayName), `fee (${locale})`).toBe(
					LEDGER_EXPECTED[format].fee,
				);
			}
		});
	}
});

// @vitest-environment jsdom
import { readFileSync } from "node:fs";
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
import { getNumberFormatters, type NumberFormatters, normalizeDecimalInput, useNumberFormat } from "@/lib/format";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";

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

	it("keeps every separator inside the unicode-range of the application font's Latin face", () => {
		const styles = readFileSync(resolve(__dirname, "../../styles.css"), "utf8");
		const latinFace = /@font-face\s*\{[^}]*ibm-plex-sans-latin-wght-normal[^}]*\}/u.exec(styles)?.[0];
		if (!latinFace) throw new Error("the Latin IBM Plex Sans face is missing from styles.css");
		const ranges = [
			...(/unicode-range:([^;]+);/u.exec(latinFace)?.[1] ?? "").matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/giu),
		];
		const covered = (codePoint: number) =>
			ranges.some(
				([, start, end]) => codePoint >= Number.parseInt(start, 16) && codePoint <= Number.parseInt(end ?? start, 16),
			);
		for (const format of FORMATS) {
			for (const separator of Object.values(numberSeparatorsByFormatLocale[format])) {
				expect(covered(separator.codePointAt(0) ?? 0), `${format} ${JSON.stringify(separator)}`).toBe(true);
			}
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

	it("maps every legacy stored value to an option whose separators keep digit runs", () => {
		for (const value of LEGACY_FORMAT_VALUES) {
			const { group } = numberSeparatorsByFormatLocale[normalizeNumberFormatLocale(value)];
			expect(RUN_JOINING_SEPARATORS.has(group), value).toBe(true);
		}
	});
});

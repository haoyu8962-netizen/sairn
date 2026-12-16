import { i18n } from "@lingui/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import {
	bpsToPercentage,
	formatDateTime,
	formatDateTimeShort,
	formatDecimalString,
	formatDuration,
	formatLiquidationPrice,
	formatNumber,
	formatPercent,
	formatPrice,
	formatQuoteAmount,
	formatSlippageBps,
	formatTime,
	formatToken,
	formatUSD,
	getNumberFormatters,
	type NumberFormatters,
	normalizeDecimalInput,
	shortenAddress,
	szDecimalsToPriceDecimals,
} from "@/lib/format";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";

const formatSettings = vi.hoisted(() => ({
	numberFormatLocale: "en-US" as "en-US" | "de-DE" | "fr-FR",
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => formatSettings.numberFormatLocale,
}));

vi.mock("@lingui/core/macro", () => ({
	msg: (strings: TemplateStringsArray | string, ...values: unknown[]) => {
		if (typeof strings === "string") return strings;
		return strings.reduce((message, part, index) => `${message}${part}${values[index] ?? ""}`, "");
	},
	t: (strings: TemplateStringsArray | string, ...values: unknown[]) => {
		if (typeof strings === "string") return strings;
		return strings.reduce((message, part, index) => `${message}${part}${values[index] ?? ""}`, "");
	},
}));

const NUMBER_FORMATTER_NAMES: (keyof NumberFormatters)[] = [
	"formatDecimalString",
	"formatLiquidationPrice",
	"formatNumber",
	"formatPercent",
	"formatPrice",
	"formatQuoteAmount",
	"formatSlippageBps",
	"formatToken",
	"formatUSD",
];

const SAMPLE_CALLS: { [Name in keyof NumberFormatters]: Parameters<NumberFormatters[Name]> } = {
	formatDecimalString: ["1234.56"],
	formatLiquidationPrice: ["1234.56", 2],
	formatNumber: [1234.56, 2],
	formatPercent: [12.5, 2],
	formatPrice: [1234.56, { szDecimals: 2 }],
	formatQuoteAmount: ["1234.56", "USDC", 2],
	formatSlippageBps: [37],
	formatToken: ["1234.56", 2],
	formatUSD: [1234.56],
	markLeadingSign: ["+1.5"],
	isolateNumber: ["10 000"],
};

function callFormatter(formatters: NumberFormatters, name: keyof NumberFormatters) {
	return (formatters[name] as (...args: unknown[]) => string | null)(...SAMPLE_CALLS[name]);
}

describe("number formatters from useNumberFormat()", () => {
	beforeEach(() => {
		formatSettings.numberFormatLocale = "en-US";
	});

	it("lists every formatter the snapshot carries", () => {
		expect(Object.keys(getNumberFormatters()).sort()).toEqual(
			[...NUMBER_FORMATTER_NAMES, "markLeadingSign", "isolateNumber"].sort(),
		);
	});

	it.each(NUMBER_FORMATTER_NAMES)("gives %s a new identity on each change and keeps it until the next", (name) => {
		const before = getNumberFormatters();
		expect(getNumberFormatters()[name]).toBe(before[name]);

		notifyNumberFormatChange();
		const after = getNumberFormatters();

		expect(after).not.toBe(before);
		expect(after[name]).not.toBe(before[name]);
		expect(getNumberFormatters()[name]).toBe(after[name]);
	});

	it.each(NUMBER_FORMATTER_NAMES)("lets %s from an earlier snapshot format with the current setting", (name) => {
		const before = getNumberFormatters();
		const english = callFormatter(before, name);
		formatSettings.numberFormatLocale = "de-DE";
		notifyNumberFormatChange();
		const german = callFormatter(getNumberFormatters(), name);

		expect(german).not.toBe(english);
		expect(callFormatter(before, name)).toBe(german);
	});
});

describe("format", () => {
	beforeEach(() => {
		formatSettings.numberFormatLocale = "en-US";
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("formats USD values with fixed digits", () => {
		expect(formatUSD(1234.56)).toBe("$1,234.56");
		expect(formatUSD(1234.56, 0)).toBe("$1,235");
		expect(formatUSD(150000)).toBe("$150K");
		expect(formatUSD(150000, { compact: false })).toBe("$150,000.00");
	});

	it("formats market prices as the official terminal does: five significant figures, protocol cap, zeros kept", () => {
		expect(szDecimalsToPriceDecimals(4)).toBe(2);
		expect(szDecimalsToPriceDecimals(0, "spot")).toBe(8);
		expect(formatPrice(88140.123, { szDecimals: 4 })).toBe("$88,140");
		expect(formatPrice("123456", { szDecimals: 0 })).toBe("$123,456");
		expect(formatPrice("85.81", { szDecimals: 2 })).toBe("$85.810");
		expect(formatPrice("0.00000011", { szDecimals: 0, marketType: "spot" })).toBe("$0.00000011");
		expect(formatPrice("447.934", { szDecimals: 3, style: "decimal" })).toBe("447.93");
		expect(formatPrice("85.81", { szDecimals: 2, trimZeros: true })).toBe("$85.81");
		expect(formatPrice("85.81", { szDecimals: 2, decimals: 4 })).toBe("$85.81");
		expect(formatLiquidationPrice("447.934", 3, { style: "decimal" })).toBe("447.93");
		expect(formatLiquidationPrice("150000.5", 5)).toBe("$150,001");
		expect(formatPrice("-85.81", { szDecimals: 2 })).toBe("-$85.810");
		expect(formatPrice("NaN", { szDecimals: 2 })).toBe(formatPrice(undefined, { szDecimals: 2 }));
	});

	it("takes a market price's decimals from the price before rounding, as the official R3 does", () => {
		expect(formatPrice("99.9996", { szDecimals: 2 })).toBe("$100.000");
		expect(formatPrice("100", { szDecimals: 2 })).toBe("$100.00");
		expect(formatPrice("1000", { szDecimals: 2 })).toBe("$1,000.0");
	});

	it("formats token amounts and percentages", () => {
		expect(formatToken(1.23456, 2)).toBe("1.23");
		expect(formatToken(1.23456, { decimals: 3, symbol: "ETH" })).toBe("1.235 ETH");
		expect(formatQuoteAmount("12345.67", "USDH", 2)).toBe("12,345.67 USDH");
		expect(formatPercent(0.125, 2)).toBe("+12.50%");
	});

	it("formats numbers and shortens addresses", () => {
		expect(formatNumber(1234.56, 1)).toBe("1,234.6");
		expect(shortenAddress("0x1234567890123456789012345678901234567890")).toBe("0x1234...7890");
	});

	it.each([
		["en-US", "1,234.56", "$1,234.56", "+12.50%", "$12.5K"],
		["de-DE", "1.234,56", "$1.234,56", "+12,50%", "$12,5K"],
		["fr-FR", "1\u00a0234,56", "$1\u00a0234,56", "+12,50%", "$12,5K"],
	] as const)("changes only number separators for the %s preset", (locale, number, usd, percent, compactUsd) => {
		formatSettings.numberFormatLocale = locale;

		expect(formatNumber(1234.56, 2)).toBe(number);
		expect(formatUSD(1234.56, { compact: false })).toBe(usd);
		expect(formatPercent(0.125, 2)).toBe(percent);
		expect(formatUSD(12500, { decimals: 1 })).toBe(compactUsd);
	});

	it.each([
		["en-US", "9,007,199,254,740,993.01", "-1,234.50", "+2,345", "12,345.6789", "1,234", "0.0450"],
		["de-DE", "9.007.199.254.740.993,01", "-1.234,50", "+2.345", "12.345,6789", "1.234", "0,0450"],
		[
			"fr-FR",
			"9\u00a0007\u00a0199\u00a0254\u00a0740\u00a0993,01",
			"-1\u00a0234,50",
			"+2\u00a0345",
			"12\u00a0345,6789",
			"1\u00a0234",
			"0,0450",
		],
	] as const)(
		"writes exact decimal strings with the %s separators and unchanged digits",
		(locale, beyondDouble, negative, signed, trimmed, whole, rate) => {
			formatSettings.numberFormatLocale = locale;

			expect(formatDecimalString("9007199254740993.01")).toBe(beyondDouble);
			expect(formatDecimalString("-1234.50")).toBe(negative);
			expect(formatDecimalString("+2345")).toBe(signed);
			expect(formatDecimalString("12345.67890000", { trimTrailingZeros: true })).toBe(trimmed);
			expect(formatDecimalString("1234.000", { trimTrailingZeros: true })).toBe(whole);
			expect(formatDecimalString("0.0450")).toBe(rate);
			expect(formatDecimalString("123")).toBe("123");
		},
	);

	it("drops redundant leading zeros so grouping cannot misstate a zero-padded value", () => {
		formatSettings.numberFormatLocale = "en-US";
		expect(formatDecimalString("0005")).toBe("5");
		expect(formatDecimalString("-0001234.50")).toBe("-1,234.50");
		expect(formatDecimalString("000.5")).toBe("0.5");
		expect(formatDecimalString("0000")).toBe("0");
	});

	it("refuses anything that is not a plain decimal string instead of guessing its separators", () => {
		for (const value of ["1e-7", "1.2346e+5", "<0.0001", "1,234.5", "1.", ".5", "", " 1", "NaN", null, undefined]) {
			expect(formatDecimalString(value)).toBe(FALLBACK_VALUE_PLACEHOLDER);
		}
	});

	it.each([
		["en-US", "1,5", "1,5"],
		["de-DE", "1,5", "1.5"],
		["fr-FR", "12,", "12."],
		["de-DE", "1.5", "1.5"],
	] as const)("normalizes typed decimal input under the %s preset", (locale, typed, expected) => {
		formatSettings.numberFormatLocale = locale;
		expect(normalizeDecimalInput(typed)).toBe(expected);
	});

	it("formats dates from the active interface language independently of number separators", () => {
		const value = new Date("2026-08-12T14:35:00Z");
		const options = { timeZone: "UTC" } as const;

		formatSettings.numberFormatLocale = "fr-FR";
		expect(formatDateTimeShort(value, options)).toBe("08/12, 14:35");
		expect(formatDateTime(value, { ...options, dateStyle: "short", timeStyle: "short" })).toBe("8/12/26, 2:35 PM");
		expect(formatTime(value, options)).toBe("2:35 PM");

		i18n.loadAndActivate({ locale: "fr", messages: {} });
		expect(formatDateTimeShort(value, options)).toBe("12/08 14:35");
		expect(formatDateTime(value, { ...options, dateStyle: "short", timeStyle: "short" })).toBe("12/08/2026 14:35");
		expect(formatTime(value, options)).toBe("14:35");

		formatSettings.numberFormatLocale = "de-DE";
		expect(formatDateTimeShort(value, options)).toBe("12/08 14:35");
		expect(formatDateTimeShort(value, { ...options, locale: "en-US" })).toBe("08/12, 14:35");
	});

	it("keeps Latin digits in dates for every interface language", () => {
		const value = new Date("2026-08-12T14:35:09Z");
		const options = { timeZone: "UTC" } as const;

		i18n.loadAndActivate({ locale: "ar", messages: {} });
		expect(formatTime(value, { ...options, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })).toMatch(/^14:35$/);
		expect(formatDateTime(value, { ...options, dateStyle: "medium", timeStyle: "short" })).toMatch(/2026/);
		expect(formatDateTime(value, { ...options, dateStyle: "medium", timeStyle: "short" })).not.toMatch(/[٠-٩]/);
		expect(formatDateTimeShort(value, options)).toContain("14:35");
		expect(formatDateTimeShort(value, options)).not.toMatch(/[٠-٩]/);

		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("respects an explicit date-only or time-only style instead of appending the defaults", () => {
		const value = new Date("2026-08-12T14:35:00Z");
		const options = { timeZone: "UTC" } as const;

		expect(formatDateTime(value, { ...options, dateStyle: "medium" })).toBe("Aug 12, 2026");
		expect(formatDateTime(value, { ...options, timeStyle: "short" })).toBe("2:35 PM");
		expect(formatDateTime(value, options)).toBe("Aug 12, 2026, 2:35 PM");
	});

	it("maps an interface language code passed as locale to its Intl locale", () => {
		const value = new Date("2026-08-12T14:35:00Z");
		const options = { timeZone: "UTC" } as const;

		expect(formatDateTime(value, { ...options, locale: "zh", dateStyle: "short", timeStyle: "short" })).toBe(
			formatDateTime(value, { ...options, locale: "zh-CN", dateStyle: "short", timeStyle: "short" }),
		);
		expect(formatTime(value, { ...options, locale: "fr" })).toBe("14:35");
	});

	it("resolves sub-basis-point slippage instead of collapsing it to zero", () => {
		expect(formatSlippageBps(37)).toBe("0.37%");
		expect(formatSlippageBps(1.5)).toBe("0.015%");
		expect(formatSlippageBps(0.7556)).toBe("0.0076%");
		expect(formatSlippageBps(0.0793)).toBe("0.0008%");
	});

	it("keeps slippage distinguishable from the tenth-of-a-bp builder fee conversion", () => {
		expect(formatSlippageBps(100)).toBe("1.00%");
		expect(bpsToPercentage(100)).toBe("0.10");
	});

	it("labels a floor value and a depth-exhausted lower bound", () => {
		expect(formatSlippageBps(0.0001)).toBe("<0.0001%");
		expect(formatSlippageBps(0)).toBe("0.0000%");
		expect(formatSlippageBps(120, { lowerBound: true })).toBe(">1.20%");
	});

	it("reports no slippage text without a usable number", () => {
		expect(formatSlippageBps(null)).toBeNull();
		expect(formatSlippageBps(undefined)).toBeNull();
		expect(formatSlippageBps(Number.NaN)).toBeNull();
		expect(formatSlippageBps(-1)).toBeNull();
	});

	it("preserves remaining minutes for durations longer than one day", () => {
		expect(formatDuration(5)).toBe("5m");
		expect(formatDuration(60)).toBe("1h");
		expect(formatDuration(90)).toBe("1h 30m");
		expect(formatDuration(1439)).toBe("23h 59m");
		expect(formatDuration(1440)).toBe("1d");
		expect(formatDuration(1441)).toBe("1d 1m");
		expect(formatDuration(1499)).toBe("1d 59m");
		expect(formatDuration(1500)).toBe("1d 1h");
		expect(formatDuration(1501)).toBe("1d 1h 1m");
		expect(formatDuration(10_080)).toBe("7d");
	});

	it("localizes duration units for every maintained language while keeping Latin digits", () => {
		const formatLocalized = formatDuration as (minutes: number, opts?: { locale?: string }) => string;
		expect(formatLocalized(1501, { locale: "en" })).toBe("1d 1h 1m");
		expect(formatLocalized(1501, { locale: "zh" })).toBe("1天 1小时 1分钟");
		expect(formatLocalized(1501, { locale: "ja" })).toBe("1 日 1 時間 1 分");
		expect(formatLocalized(1501, { locale: "hi" })).toBe("1 दि 1 घं 1 मि");
		expect(formatLocalized(1501, { locale: "es" })).toBe("1d 1h 1min");
		expect(formatLocalized(1501, { locale: "fr" })).toBe("1j 1h 1min");
		const arabic = formatLocalized(1501, { locale: "ar" });
		expect(arabic).toBe("1 ي 1 س 1 د");
		expect(arabic).not.toMatch(/[٠-٩]/);
	});
});

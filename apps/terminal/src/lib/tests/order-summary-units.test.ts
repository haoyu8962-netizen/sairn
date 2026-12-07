import { describe, expect, it, vi } from "vitest";
import { getNumberFormatters } from "@/lib/format";
import {
	formatOrderSummaryAmount,
	formatOrderSummaryPrice,
	getOrderSummaryQuoteSymbol,
} from "@/lib/trade/order-summary-units";

const numberFormatSetting = vi.hoisted(() => ({ locale: "en-US" }));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => numberFormatSetting.locale,
}));

const FORMAT_LOCALES = ["en-US", "de-DE", "fr-FR", "ar"] as const;
const QUOTES = ["USDH", "USDE", "USDT", "USDT0", "HYPE", "UBTC", "USDC0", "usdc"] as const;
const DOLLAR_SIGNS = /\$|USD\b/u;

function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1_664_525 + 1_013_904_223) >>> 0;
		return state / 2 ** 32;
	};
}

function sampleValues(count: number): number[] {
	const random = createRandom(20_261_208);
	const edges = [1e-8, 0.000_012_34, 0.123, 1, 9.999_99, 99_999.5, 123_456_789.123, 1e12];
	const values = [...edges];
	for (let index = 0; index < count; index += 1) {
		const magnitude = 10 ** Math.floor(random() * 20 - 8);
		values.push(Number((random() * magnitude).toPrecision(8)) || 1e-8);
	}
	return values;
}

describe("order summary units", () => {
	it("reads the quote of the selected market's pair name and falls back to USDC", () => {
		expect(getOrderSummaryQuoteSymbol({ pairName: "HYPE/USDH", kind: "spot" })).toBe("USDH");
		expect(getOrderSummaryQuoteSymbol({ pairName: "PURR/USDC", kind: "spot" })).toBe("USDC");
		expect(getOrderSummaryQuoteSymbol({ pairName: "TSLA-USDE", kind: "builderPerp" })).toBe("USDE");
		expect(getOrderSummaryQuoteSymbol({ pairName: "BTC-USDC", kind: "perp" })).toBe("USDC");
		expect(getOrderSummaryQuoteSymbol({ pairName: "", kind: "perp" })).toBe("USDC");
		expect(getOrderSummaryQuoteSymbol(undefined)).toBe("USDC");
		expect(getOrderSummaryQuoteSymbol(null)).toBe("USDC");
	});

	it("never writes a dollar sign for a market quoted in another token, in any number format", () => {
		const values = sampleValues(200);
		for (const locale of FORMAT_LOCALES) {
			numberFormatSetting.locale = locale;
			const numberFormat = getNumberFormatters();
			for (const quote of QUOTES) {
				for (const [index, value] of values.entries()) {
					const szDecimals = index % 6;
					const marketType = index % 2 === 0 ? "perp" : "spot";
					const price = formatOrderSummaryPrice(value, quote, { szDecimals, marketType }, numberFormat);
					const amount = formatOrderSummaryAmount(value, quote, numberFormat);
					expect(price, `${locale} ${quote} ${value}`).not.toMatch(DOLLAR_SIGNS);
					expect(price).toMatch(/\d/u);
					expect(amount, `${locale} ${quote} ${value}`).not.toMatch(DOLLAR_SIGNS);
					expect(amount.endsWith(` ${quote}`)).toBe(true);
				}
			}
		}
	});

	it("keeps a USDC market exactly as the dollar formatters write it", () => {
		const values = sampleValues(200);
		for (const locale of FORMAT_LOCALES) {
			numberFormatSetting.locale = locale;
			const numberFormat = getNumberFormatters();
			for (const [index, value] of values.entries()) {
				const options = { szDecimals: index % 6, marketType: index % 2 === 0 ? "perp" : "spot" } as const;
				expect(formatOrderSummaryPrice(value, "USDC", options, numberFormat)).toBe(
					numberFormat.formatPrice(value, options),
				);
				expect(formatOrderSummaryAmount(value, "USDC", numberFormat)).toBe(
					numberFormat.formatUSD(value, { compact: false }),
				);
			}
		}
	});

	it("writes the same digits with and without the dollar sign", () => {
		numberFormatSetting.locale = "en-US";
		const numberFormat = getNumberFormatters();
		expect(formatOrderSummaryPrice(0.123, "USDH", { szDecimals: 5, marketType: "spot" }, numberFormat)).toBe("0.123");
		expect(formatOrderSummaryPrice(0.123, "USDC", { szDecimals: 5, marketType: "spot" }, numberFormat)).toBe("$0.123");
		expect(formatOrderSummaryPrice(88_140.123, "USDE", { szDecimals: 4 }, numberFormat)).toBe("88,140");
		expect(formatOrderSummaryAmount(150_000, "USDH", numberFormat)).toBe("150,000.00 USDH");
		expect(formatOrderSummaryAmount(150_000, "USDC", numberFormat)).toBe("$150,000.00");
		expect(formatOrderSummaryAmount(0.004, "USDH", numberFormat)).toBe("0.00 USDH");
	});
});

import { describe, expect, it } from "vitest";
import { createPositionPnlShareData } from "@/components/trade/positions/position-pnl-share-data";
import { getNumberFormatters } from "@/lib/format";
import type { UnifiedMarket } from "@/lib/hyperliquid";
import { formatCollateralAmount, getCollateralPriceStyle, getCollateralSymbol } from "@/lib/trade/collateral-amount";
import { getFundingPositionPresentation } from "@/lib/trade/funding-position";
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";

const numberFormat = getNumberFormatters();
const USDC_PERP = { kind: "perp", shortName: "BTC", szDecimals: 5 } as UnifiedMarket;
const USDE_DEX = {
	kind: "builderPerp",
	quoteToken: { displayName: "USDE" },
	shortName: "TSLA",
	szDecimals: 3,
} as UnifiedMarket;

describe("collateral amounts", () => {
	it("settles USDC markets in dollars and HIP-3 DEX markets in their collateral token", () => {
		expect(getCollateralSymbol("BTC", USDC_PERP)).toBe("USDC");
		expect(getCollateralSymbol("xyz:TSLA", USDE_DEX)).toBe("USDE");

		expect(formatCollateralAmount("-12.345", "USDC", numberFormat)).toBe("-$12.35");
		expect(formatCollateralAmount("1234567.5", "USDC", numberFormat)).toBe("$1,234,567.50");
		expect(formatCollateralAmount("-12.345", "USDE", numberFormat)).toBe("-12.35 USDE");
		expect(formatCollateralAmount("3", "USDE", numberFormat, { signDisplay: "exceptZero" })).toBe("+3.00 USDE");
	});

	it("names a position's or funding payment's collateral only when the catalog knows it", () => {
		expect(getCollateralSymbol("xyz:TSLA", { ...USDE_DEX, quoteToken: undefined } as UnifiedMarket)).toBeNull();
		expect(getCollateralSymbol("xyz:DELISTED", undefined)).toBeNull();
		expect(getCollateralSymbol("OLDPERP", undefined)).toBe("USDC");
	});

	it("shows an amount in an unknown collateral as a bare number instead of dollars", () => {
		expect(formatCollateralAmount("-12.345", null, numberFormat)).toBe("-12.35");
		expect(formatCollateralAmount("3", null, numberFormat, { signDisplay: "exceptZero" })).toBe("+3.00");
	});

	it("builds no PNL share card for a position whose collateral is unknown", () => {
		const position = {
			coin: "xyz:TSLA",
			dex: "xyz",
			szi: "2",
			entryPx: "250",
			unrealizedPnl: "10",
			returnOnEquity: "0.1",
			leverage: { type: "isolated", value: 5 },
		} as Parameters<typeof createPositionPnlShareData>[0]["position"];
		const options = {
			position,
			markPx: "255",
			env: "Mainnet",
			symbol: "TSLA",
			szDecimals: 3,
			capturedAtMs: 1,
		} as const;

		expect(createPositionPnlShareData({ ...options, quoteSymbol: null })).toBeNull();
		expect(createPositionPnlShareData({ ...options, quoteSymbol: "USDE" })?.quoteSymbol).toBe("USDE");
	});

	it("keeps the side of a funded position next to its size", () => {
		const translate = (descriptor: { message?: string }) => descriptor.message ?? "";

		expect(getFundingPositionPresentation("-2.5", USDE_DEX, numberFormat.formatToken, translate)).toEqual({
			side: "short",
			sideLabel: "Short",
			size: "2.500 TSLA",
		});
		expect(getFundingPositionPresentation("0.1", USDC_PERP, numberFormat.formatToken, translate)).toMatchObject({
			side: "long",
			sideLabel: "Long",
		});
	});

	it("formats prices with the market's protocol decimals instead of a compact or cent format", () => {
		expect(getMarketPriceFormatOptions(USDC_PERP)).toEqual({ decimals: 1 });
		expect(getMarketPriceFormatOptions({ kind: "spot", szDecimals: 2 })).toEqual({ decimals: 6 });
		expect(numberFormat.formatPrice("29780.5", getMarketPriceFormatOptions(USDC_PERP))).toBe("$29,780.5");
		expect(numberFormat.formatPrice("29780", getMarketPriceFormatOptions(USDC_PERP))).toBe("$29,780");
		expect(numberFormat.formatPrice("0.18342", getMarketPriceFormatOptions(undefined))).toBe("$0.18342");
	});

	it("writes prices with a dollar sign only for USDC collateral", () => {
		expect(getCollateralPriceStyle("USDC")).toBe("currency");
		expect(getCollateralPriceStyle("USDH")).toBe("decimal");
		expect(getCollateralPriceStyle(null)).toBe("decimal");
		expect(numberFormat.formatPrice("7.5", { szDecimals: 1, style: getCollateralPriceStyle("USDH") })).toBe("7.5000");
		expect(numberFormat.formatPrice("7.5", { szDecimals: 1, style: getCollateralPriceStyle("USDC") })).toBe("$7.5000");
	});
});

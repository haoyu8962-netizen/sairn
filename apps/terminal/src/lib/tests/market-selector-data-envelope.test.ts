import type { MetaResponse, PerpDexsResponse, SpotMetaResponse } from "@nktkas/hyperliquid";
import { describe, expect, it } from "vitest";
import { getMarketSelectorPairName, type MarketRow } from "@/components/trade/chart/token-selector-categories";
import { formatNumber } from "@/lib/format";
import { createMarkets } from "@/lib/hyperliquid/markets/use-markets";
import { getTradePriceDecimals } from "@/lib/trade/trades";
import { SPOT_META_SNAPSHOT } from "./fixtures/spot-meta-snapshot";

/**
 * The data envelope of the phone market bar and the phone market list (docs/layout-integrity.md,
 * "Phone market bar and market list"): how long a market name and a formatted market price can be.
 * Names come from the captured mainnet catalog of 2026-11-01; prices from the price rules the bar and
 * the list share (five significant figures, `6 - szDecimals` decimals for perps and `8 - szDecimals`
 * for spot, no decimals from six integer digits on).
 */

function parseTokens(snapshot: string) {
	return snapshot.split(" ").map((entry) => {
		const separator = entry.indexOf(":");
		return { index: Number(entry.slice(0, separator)), name: entry.slice(separator + 1) };
	});
}

function parsePairs(snapshot: string) {
	return snapshot.split(" ").map((entry) => {
		const [index, base, quote] = entry.split(":").map(Number);
		return { index, name: index === 0 ? "PURR/USDC" : `@${index}`, tokens: [base, quote], isCanonical: false };
	});
}

function mainnetMarkets() {
	const perpMeta = {
		universe: SPOT_META_SNAPSHOT.mainnetPerps.split(" ").map((name) => ({ name, szDecimals: 2, maxLeverage: 3 })),
		marginTables: [],
		collateralToken: 0,
	} as unknown as MetaResponse;
	const spotMeta = {
		tokens: parseTokens(SPOT_META_SNAPSHOT.mainnetTokens).map((token) => ({
			...token,
			szDecimals: 2,
			weiDecimals: 8,
			tokenId: `0x${token.index.toString(16).padStart(32, "0")}`,
			isCanonical: false,
			evmContract: null,
			fullName: null,
			deployerTradingFeeShare: "0",
		})),
		universe: parsePairs(SPOT_META_SNAPSHOT.mainnetPairs),
	} as SpotMetaResponse;
	return createMarkets({
		env: "Mainnet",
		perpMeta,
		spotMeta,
		allPerpMetas: [perpMeta],
		perpDexs: [null] as unknown as PerpDexsResponse,
		isLoading: false,
		error: null,
	}).all;
}

function longest(names: readonly string[]) {
	const length = Math.max(...names.map((name) => name.length));
	return { length, names: [...new Set(names.filter((name) => name.length === length))].sort() };
}

function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state * 1_664_525 + 1_013_904_223) >>> 0;
		return state / 2 ** 32;
	};
}

function formatMarketPrice(price: string, szDecimals: number, marketType: "perp" | "spot") {
	const decimals = getTradePriceDecimals(price, szDecimals, marketType);
	return formatNumber(price, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function samplePrices(): string[] {
	const random = createRandom(20261208);
	const prices: string[] = [];
	for (let exponent = -10; exponent <= 6; exponent += 1) {
		for (const mantissa of [
			"1",
			"1.2345",
			"4.99995",
			"9.99995",
			"9.9999949",
			"9.99999949",
			"9.9999995",
			"9.99999999",
		]) {
			prices.push(`${mantissa}e${exponent}`);
		}
		for (let sample = 0; sample < 40; sample += 1) {
			prices.push(`${(1 + random() * 8.99999).toFixed(9)}e${exponent}`);
		}
	}
	return prices.map((price) => Number(price).toPrecision(12));
}

describe("phone market selector data envelope", () => {
	const markets = mainnetMarkets();

	it("bounds mainnet market names at 13 characters for every market kind in the captured catalog", () => {
		const perps = markets.filter((market) => market.kind === "perp").map((market) => market.pairName);
		const spot = markets.filter((market) => market.kind === "spot").map((market) => market.pairName);

		expect(perps.length).toBeGreaterThan(150);
		expect(spot.length).toBeGreaterThan(300);
		expect(longest(perps)).toEqual({ length: 13, names: ["FARTCOIN-USDC", "GRIFFAIN-USDC"] });
		expect(longest(spot)).toEqual({ length: 13, names: ["ANSEM-19/USDC", "FARTCOIN/USDC"] });
	});

	it("shows the same name in the bar trigger and the phone list row unless a perp carries an annotation name", () => {
		for (const market of markets) {
			expect(getMarketSelectorPairName(market as MarketRow)).toBe(market.pairName);
		}
		const annotated = {
			...markets.find((market) => market.kind === "perp"),
			annotation: { category: "indices", displayName: "S&P 500 Index" },
		} as MarketRow;
		expect(getMarketSelectorPairName(annotated)).not.toBe(annotated.pairName);
	});

	it("bounds formatted perp prices at nine characters below 9,999,999.5 and at ten once they round up to 10,000,000", () => {
		let longestBelowCarry = "";
		for (const szDecimals of [0, 1, 2, 3, 4, 5]) {
			for (const price of samplePrices()) {
				const text = formatMarketPrice(price, szDecimals, "perp");
				const label = `${price} szDecimals ${szDecimals} -> ${text}`;
				if (Number(price) < 9_999_999.5) {
					expect(text.length, label).toBeLessThanOrEqual(9);
					if (text.length > longestBelowCarry.length) longestBelowCarry = text;
				} else {
					expect(text, label).toBe("10,000,000");
				}
			}
		}
		expect(longestBelowCarry.length).toBe(9);
		expect(formatMarketPrice("9999999.49", 1, "perp")).toBe("9,999,999");
		expect(formatMarketPrice("9999999.5", 1, "perp")).toBe("10,000,000");
	});

	it("bounds formatted spot prices below ten million at ten characters: tiny szDecimals-0 prices or the 10,000,000 carry", () => {
		for (const szDecimals of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
			for (const price of samplePrices()) {
				const text = formatMarketPrice(price, szDecimals, "spot");
				const label = `${price} szDecimals ${szDecimals} -> ${text}`;
				expect(text.length, label).toBeLessThanOrEqual(10);
				if (text.length === 10) {
					const tiny = szDecimals === 0 && Number(price) < 0.001;
					const carried = text === "10,000,000" && Number(price) >= 9_999_999.5;
					expect(tiny || carried, label).toBe(true);
				}
			}
		}
		expect(formatMarketPrice("0.0000012345", 0, "spot")).toBe("0.00000123");
		expect(formatMarketPrice("0.0000012345", 0, "perp")).toBe("0.000001");
		expect(formatMarketPrice("9999999.49", 8, "spot")).toBe("9,999,999");
		expect(formatMarketPrice("9999999.5", 8, "spot")).toBe("10,000,000");
	});

	it("never shows decimals from six integer digits on, so a price like 1,234,567.89 cannot be displayed", () => {
		for (const price of ["100000", "123456.789", "1234567.89", "9999999.4"]) {
			for (const marketType of ["perp", "spot"] as const) {
				expect(formatMarketPrice(price, 0, marketType)).not.toContain(".");
			}
		}
		expect(formatMarketPrice("1234567.89", 0, "perp")).toBe("1,234,568");
	});
});

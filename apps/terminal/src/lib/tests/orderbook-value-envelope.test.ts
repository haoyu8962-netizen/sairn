import Big from "big.js";
import { describe, expect, it } from "vitest";
import { formatNumber, szDecimalsToPriceDecimals } from "@/lib/format";
import { getOrderbookQuoteDecimals, getPriceGroupingOptions, getSnapshotPriceDecimals } from "@/lib/trade/orderbook";

/**
 * The longest price string the desktop and phone order books can show for one market, from the market's own
 * metadata (docs/orderbook-layout.md, 长数值包络). Perpetuals and HIP-3 markets share the perpetual decimal cap.
 * Prices from 1 up to seven integer digits are bounded by the five-significant-figure rule; prices below 1 by
 * the decimal cap. Hand-written; the enumeration below must reach exactly these lengths.
 */
const LONGEST_PRICE: Record<"perp" | "spot", Record<number, { belowOne: string; fromOne: string }>> = {
	perp: {
		0: { belowOne: "0.000012", fromOne: "1,234,567" },
		1: { belowOne: "0.00001", fromOne: "1,234,567" },
		2: { belowOne: "0.0001", fromOne: "1,234,567" },
		3: { belowOne: "0.001", fromOne: "1,234,567" },
		4: { belowOne: "0.01", fromOne: "1,234,567" },
		5: { belowOne: "0.1", fromOne: "1,234,567" },
	},
	spot: {
		0: { belowOne: "0.00001234", fromOne: "1,234,567" },
		1: { belowOne: "0.0000123", fromOne: "1,234,567" },
		2: { belowOne: "0.000012", fromOne: "1,234,567" },
		3: { belowOne: "0.00001", fromOne: "1,234,567" },
		4: { belowOne: "0.0001", fromOne: "1,234,567" },
		5: { belowOne: "0.001", fromOne: "1,234,567" },
	},
};

const MANTISSAS = ["1", "1.0001", "1.2345", "2.5", "5.4321", "9.9", "9.9999"];

function isProtocolPrice(price: Big, maxDecimals: number): boolean {
	if (price.lte(0)) return false;
	const decimals = Math.max(0, price.c.length - price.e - 1);
	if (decimals > maxDecimals) return false;
	const significant = price.c.length;
	return significant <= 5 || decimals === 0;
}

function snapshotAround(mid: Big, tick: Big, maxDecimals: number) {
	const anchor = mid.div(tick).round(0, Big.roundDown).times(tick);
	const side = (direction: 1 | -1) =>
		Array.from({ length: 24 }, (_, rank) => anchor.plus(tick.times(direction * (rank + (direction > 0 ? 1 : 0)))))
			.filter((price) => isProtocolPrice(price, maxDecimals))
			.map((price) => ({ px: price.toFixed(), sz: "1", n: 1 }));
	return [side(-1), side(1)] as [{ px: string; sz: string; n: number }[], { px: string; sz: string; n: number }[]];
}

function longestDisplayedPrice(market: "perp" | "spot", szDecimals: number, belowOne: boolean): string {
	const maxDecimals = szDecimalsToPriceDecimals(szDecimals, market);
	let longest = "";
	for (let exponent = belowOne ? -9 : 0; exponent <= (belowOne ? -1 : 6); exponent += 1) {
		for (const mantissa of MANTISSAS) {
			const mid = new Big(mantissa).times(new Big(10).pow(exponent));
			for (const option of getPriceGroupingOptions(mid.toNumber(), maxDecimals)) {
				const tick = new Big(option.tickSize.toPrecision(12));
				const levels = snapshotAround(mid, tick, maxDecimals);
				const decimals = getSnapshotPriceDecimals(levels, option.decimals);
				for (const side of levels)
					for (const level of side) {
						if (new Big(level.px).gte(1) === belowOne || new Big(level.px).gte(10_000_000)) continue;
						const text = formatNumber(level.px, decimals);
						if (text.length > longest.length) longest = text;
					}
			}
		}
	}
	return longest;
}

describe("order book long-value envelope", () => {
	for (const market of ["perp", "spot"] as const)
		for (const szDecimals of [0, 1, 2, 3, 4, 5])
			it(`${market} szDecimals ${szDecimals} never shows a price longer than the documented table`, () => {
				const expected = LONGEST_PRICE[market][szDecimals];
				expect(longestDisplayedPrice(market, szDecimals, true).length).toBe(expected.belowOne.length);
				expect(longestDisplayedPrice(market, szDecimals, false).length).toBe(expected.fromOne.length);
			});

	it("never pairs a price's decimals with more size decimals than the protocol allows", () => {
		for (const market of ["perp", "spot"] as const)
			for (let szDecimals = 0; szDecimals <= 5; szDecimals += 1) {
				const cap = market === "perp" ? 6 : 8;
				expect(szDecimalsToPriceDecimals(szDecimals, market) + szDecimals).toBe(cap);
			}
	});

	it("shows quote amounts of one or more without decimals, so a nine-digit quote amount stays eleven characters", () => {
		for (const value of ["1", "999.99", "123456789", "123456789.49", "999999999.4"]) {
			const text = formatNumber(value, getOrderbookQuoteDecimals(value));
			expect(text.length).toBeLessThanOrEqual(11);
			expect(text).not.toContain(".");
		}
		expect(formatNumber("123456789.12", getOrderbookQuoteDecimals("123456789.12"))).toBe("123,456,789");
	});
});

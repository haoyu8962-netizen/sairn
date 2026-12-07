import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Big from "big.js";
import { describe, expect, it } from "vitest";
import { formatNumber, szDecimalsToPriceDecimals } from "@/lib/format";
import { getOrderbookQuoteDecimals, getPriceGroupingOptions, getSnapshotPriceDecimals } from "@/lib/trade/orderbook";

/**
 * The longest strings the desktop and phone order books can show for one market (docs/orderbook-layout.md,
 * 长数值包络), hand-written. Every price of a snapshot is shown at the snapshot's common precision: the most decimals
 * of any level, so one distant level pads the whole book. `nearBelowOne` is the longest price below 1 when every
 * level is near the mid; `withFarLevel` the longest price once one level carries the market's full decimals, with
 * the integer part capped at seven digits; `nineDigitSize` the audit's nine-digit base size at szDecimals.
 * Perpetuals and HIP-3 markets share the perpetual decimal cap.
 */
const LONGEST: Record<
	"perp" | "spot",
	Record<number, { nearBelowOne: string; withFarLevel: string; nineDigitSize: string }>
> = {
	perp: {
		0: { nearBelowOne: "0.000012", withFarLevel: "9,999,999.000000", nineDigitSize: "123,456,789" },
		1: { nearBelowOne: "0.00001", withFarLevel: "9,999,999.00000", nineDigitSize: "123,456,789.1" },
		2: { nearBelowOne: "0.0001", withFarLevel: "9,999,999.0000", nineDigitSize: "123,456,789.12" },
		3: { nearBelowOne: "0.001", withFarLevel: "9,999,999.000", nineDigitSize: "123,456,789.120" },
		4: { nearBelowOne: "0.01", withFarLevel: "9,999,999.00", nineDigitSize: "123,456,789.1200" },
		5: { nearBelowOne: "0.1", withFarLevel: "9,999,999.0", nineDigitSize: "123,456,789.12000" },
	},
	spot: {
		0: { nearBelowOne: "0.00001234", withFarLevel: "9,999,999.00000000", nineDigitSize: "123,456,789" },
		1: { nearBelowOne: "0.0000123", withFarLevel: "9,999,999.0000000", nineDigitSize: "123,456,789.1" },
		2: { nearBelowOne: "0.000012", withFarLevel: "9,999,999.000000", nineDigitSize: "123,456,789.12" },
		3: { nearBelowOne: "0.00001", withFarLevel: "9,999,999.00000", nineDigitSize: "123,456,789.120" },
		4: { nearBelowOne: "0.0001", withFarLevel: "9,999,999.0000", nineDigitSize: "123,456,789.1200" },
		5: { nearBelowOne: "0.001", withFarLevel: "9,999,999.000", nineDigitSize: "123,456,789.12000" },
	},
};

const MANTISSAS = ["1", "1.0001", "1.2345", "2.5", "5.4321", "9.9", "9.9999"];
type RawLevel = { px: string; sz: string; n: number };

function isProtocolPrice(price: Big, maxDecimals: number): boolean {
	if (price.lte(0)) return false;
	const decimals = Math.max(0, price.c.length - price.e - 1);
	if (decimals > maxDecimals) return false;
	return price.c.length <= 5 || decimals === 0;
}

function snapshotAround(mid: Big, tick: Big, maxDecimals: number): [RawLevel[], RawLevel[]] {
	const anchor = mid.div(tick).round(0, Big.roundDown).times(tick);
	const side = (direction: 1 | -1) =>
		Array.from({ length: 24 }, (_, rank) => anchor.plus(tick.times(direction * (rank + (direction > 0 ? 1 : 0)))))
			.filter((price) => isProtocolPrice(price, maxDecimals))
			.map((price) => ({ px: price.toFixed(), sz: "1", n: 1 }));
	return [side(-1), side(1)];
}

/** The longest price of every enumerated snapshot, near-mid only or with one far level at the market's full decimals. */
function longestDisplayedPrice(market: "perp" | "spot", szDecimals: number, mode: "nearBelowOne" | "withFarLevel") {
	const maxDecimals = szDecimalsToPriceDecimals(szDecimals, market);
	const farLevel = { px: new Big(1).div(new Big(10).pow(maxDecimals)).times(1234).toFixed(), sz: "1", n: 1 };
	let longest = "";
	for (let exponent = -9; exponent <= (mode === "nearBelowOne" ? -1 : 6); exponent += 1) {
		for (const mantissa of MANTISSAS) {
			const mid = new Big(mantissa).times(new Big(10).pow(exponent));
			for (const option of getPriceGroupingOptions(mid.toNumber(), maxDecimals)) {
				const tick = new Big(option.tickSize.toPrecision(12));
				const levels = snapshotAround(mid, tick, maxDecimals);
				if (mode === "withFarLevel" && isProtocolPrice(new Big(farLevel.px), maxDecimals)) levels[0].push(farLevel);
				const decimals = getSnapshotPriceDecimals(levels, option.decimals);
				for (const side of levels)
					for (const level of side) {
						const price = new Big(level.px);
						if (price.gte(10_000_000)) continue;
						if (mode === "nearBelowOne" && price.gte(1)) continue;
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
			it(`${market} szDecimals ${szDecimals} reaches exactly the documented longest strings`, () => {
				const expected = LONGEST[market][szDecimals];
				expect(longestDisplayedPrice(market, szDecimals, "nearBelowOne").length).toBe(expected.nearBelowOne.length);
				expect(longestDisplayedPrice(market, szDecimals, "withFarLevel").length).toBe(expected.withFarLevel.length);
				expect(formatNumber("123456789.12", szDecimals)).toBe(expected.nineDigitSize);
			});

	it("pads every price of a snapshot to the decimals of its most precise level", () => {
		const levels: [RawLevel[], RawLevel[]] = [
			[
				{ px: "1000", sz: "1", n: 1 },
				{ px: "0.00001234", sz: "1000000", n: 1 },
			],
			[{ px: "1000.1", sz: "123444", n: 1 }],
		];
		const decimals = getSnapshotPriceDecimals(levels, 1);
		expect(formatNumber("1000.1", decimals)).toBe("1,000.10000000");
	});

	it("shows quote amounts of one or more without decimals, so a nine-digit quote amount stays eleven characters", () => {
		for (const value of ["1", "999.99", "123456789", "123456789.49", "999999999.4"]) {
			const text = formatNumber(value, getOrderbookQuoteDecimals(value));
			expect(text.length).toBeLessThanOrEqual(11);
			expect(text).not.toContain(".");
		}
		expect(formatNumber("123456789.12", getOrderbookQuoteDecimals("123456789.12"))).toBe("123,456,789");
	});

	it("matches the table in docs/orderbook-layout.md", () => {
		const document = readFileSync(
			resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../docs/orderbook-layout.md"),
			"utf8",
		);
		const section = document.slice(document.indexOf("长数值包络"));
		const rows = [
			...section.matchAll(/^\s*\| (\d) \| `([^`]+)` \| `([^`]+)` \| `([^`]+)` \| `([^`]+)` \| `([^`]+)` \|$/gmu),
		];
		expect(rows.map((row) => row.slice(1))).toEqual(
			[0, 1, 2, 3, 4, 5].map((szDecimals) => [
				String(szDecimals),
				LONGEST.perp[szDecimals].nearBelowOne,
				LONGEST.spot[szDecimals].nearBelowOne,
				LONGEST.perp[szDecimals].withFarLevel,
				LONGEST.spot[szDecimals].withFarLevel,
				LONGEST.perp[szDecimals].nineDigitSize,
			]),
		);
	});
});

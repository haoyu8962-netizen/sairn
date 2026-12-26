import Big from "big.js";
import { describe, expect, it } from "vitest";
import { readBoundedDecimal } from "../decimal.ts";
import {
	checkOrderDraft,
	type DraftCheckInput,
	getDraftLimitPriceMaxDeviation,
	resolveDraftSize,
	resolveDraftSizing,
} from "../draft-check.ts";
import { buildMarketDirectory, type MarketEntry } from "../market-ids.ts";
import { MAINNET_PERP_META, MAINNET_SPOT_META } from "./fixtures.ts";

const directory = buildMarketDirectory("mainnet", MAINNET_PERP_META, MAINNET_SPOT_META);

function market(id: string): MarketEntry {
	const entry = directory.byId.get(id)?.[0];
	if (!entry) throw new Error(`missing ${id}`);
	return entry;
}

function draft(overrides: Partial<DraftCheckInput> = {}): DraftCheckInput {
	return {
		market: market("perp:BTC"),
		side: "buy",
		type: "limit",
		size: "0.001",
		limitPrice: "60000",
		reduceOnly: false,
		reference: { mark: "60000", mid: "60010" },
		...overrides,
	};
}

function codes(input: DraftCheckInput): string[] {
	return checkOrderDraft(input).map((issue) => issue.code);
}

describe("checkOrderDraft", () => {
	it("passes a well-formed limit and market draft", () => {
		expect(checkOrderDraft(draft())).toEqual([]);
		expect(checkOrderDraft(draft({ type: "market", limitPrice: undefined, size: undefined, notional: "20" }))).toEqual(
			[],
		);
	});

	it("requires exactly one positive amount", () => {
		expect(codes(draft({ size: undefined }))).toEqual(["amount-missing"]);
		expect(codes(draft({ notional: "20" }))).toEqual(["amount-missing"]);
		expect(codes(draft({ size: "0.0001", notional: "10" }))).toEqual(["amount-missing"]);
		expect(checkOrderDraft(draft({ size: "0" }))).toEqual([{ code: "amount-invalid", field: "size" }]);
		expect(checkOrderDraft(draft({ size: undefined, notional: "abc" }))).toEqual([
			{ code: "amount-invalid", field: "notional" },
		]);
	});

	it("reports amounts finer than the market or the quote allows, with a valid example", () => {
		expect(checkOrderDraft(draft({ size: "0.0012345" }))).toContainEqual({
			code: "size-precision",
			maxDecimals: 5,
			example: "0.00123",
		});
		expect(checkOrderDraft(draft({ size: undefined, notional: "20.129" }))).toContainEqual({
			code: "notional-precision",
			maxDecimals: 2,
			example: "20.12",
		});
	});

	it("reports a notional that rounds to no size, and one below the minimum", () => {
		expect(codes(draft({ size: undefined, notional: "0.5" }))).toEqual(["size-too-small"]);
		expect(checkOrderDraft(draft({ size: "0.0001" }))).toEqual([
			{ code: "below-min-notional", minimum: "10", notional: "6" },
		]);
	});

	it("applies the minimum to reduce-only drafts too, as the order form does", () => {
		const closing = draft({ side: "sell", size: "0.0001", reduceOnly: true });
		expect(checkOrderDraft(closing)).toEqual([{ code: "below-min-notional", minimum: "10", notional: "6" }]);
		expect(codes({ ...closing, reduceOnly: false })).toEqual(["below-min-notional"]);
	});

	it("needs a limit price for a limit draft and refuses one on a market draft", () => {
		expect(codes(draft({ limitPrice: undefined }))).toEqual(["limit-price-missing"]);
		expect(codes(draft({ type: "market" }))).toEqual(["limit-price-not-allowed"]);
	});

	it("reports invalid and off-tick prices with an example rounded toward the side's bound", () => {
		expect(checkOrderDraft(draft({ limitPrice: "-1" }))).toContainEqual({ code: "price-invalid", field: "limitPrice" });
		expect(checkOrderDraft(draft({ limitPrice: "60000.5" }))).toContainEqual({
			code: "price-off-tick",
			field: "limitPrice",
			example: "60000",
		});
		expect(checkOrderDraft(draft({ side: "sell", limitPrice: "60000.5" }))).toContainEqual({
			code: "price-off-tick",
			field: "limitPrice",
			example: "60001",
		});
		expect(checkOrderDraft(draft({ takeProfit: "65000.5" }))).toContainEqual({
			code: "price-off-tick",
			field: "takeProfit",
			example: "65000",
		});
	});

	it("needs the mark for every draft and the mid for a limit draft", () => {
		expect(checkOrderDraft(draft({ reference: { mid: "60010" } }))).toContainEqual({
			code: "reference-missing",
			reference: "mark",
		});
		expect(checkOrderDraft(draft({ reference: { mark: "60000", mid: null } }))).toEqual([
			{ code: "reference-missing", reference: "mid" },
		]);
		expect(checkOrderDraft(draft({ type: "market", limitPrice: undefined, reference: { mark: "60000" } }))).toEqual([]);
	});

	it("bounds a limit price on its losing side against mark and mid", () => {
		expect(codes(draft({ limitPrice: "60600" }))).toEqual([]);
		expect(checkOrderDraft(draft({ limitPrice: "60605" }))).toEqual([
			{
				code: "limit-price-deviation",
				reference: "mark",
				referencePrice: "60000",
				maxDeviation: "0.01",
				bound: "60600",
			},
		]);
		expect(codes(draft({ limitPrice: "60700" }))).toEqual(["limit-price-deviation", "limit-price-deviation"]);
		expect(codes(draft({ size: "1", limitPrice: "1000" }))).toEqual([]);
		expect(checkOrderDraft(draft({ side: "sell", limitPrice: "59000" }))).toEqual([
			{
				code: "limit-price-deviation",
				reference: "mark",
				referencePrice: "60000",
				maxDeviation: "0.01",
				bound: "59400",
			},
			{
				code: "limit-price-deviation",
				reference: "mid",
				referencePrice: "60010",
				maxDeviation: "0.01",
				bound: "59410",
			},
		]);
		expect(codes(draft({ side: "sell", limitPrice: "59000", reduceOnly: true }))).toEqual([]);
	});

	it("allows 3% only to reduce a position or to sell spot for USDC", () => {
		const spot = market("spot:BTC/USDC");
		expect(getDraftLimitPriceMaxDeviation({ market: spot, side: "sell", reduceOnly: false })).toBe("0.03");
		expect(getDraftLimitPriceMaxDeviation({ market: spot, side: "buy", reduceOnly: false })).toBe("0.01");
		expect(getDraftLimitPriceMaxDeviation({ market: market("spot:BTC/HYPE"), side: "sell", reduceOnly: false })).toBe(
			"0.01",
		);
		expect(getDraftLimitPriceMaxDeviation({ market: market("perp:BTC"), side: "sell", reduceOnly: true })).toBe("0.03");
		expect(getDraftLimitPriceMaxDeviation({ market: market("perp:BTC"), side: "sell", reduceOnly: false })).toBe(
			"0.01",
		);
	});

	it("refuses take-profit or stop-loss on spot and reduce-only drafts, and reduce-only on spot", () => {
		expect(codes(draft({ market: market("spot:BTC/USDC"), takeProfit: "70000" }))).toEqual(["tpsl-not-allowed"]);
		expect(codes(draft({ reduceOnly: true, stopLoss: "50000" }))).toEqual(["tpsl-not-allowed"]);
		expect(codes(draft({ market: market("spot:BTC/USDC"), reduceOnly: true }))).toEqual(["reduce-only-not-allowed"]);
	});

	it("puts take-profit and stop-loss on the winning and losing side of the entry", () => {
		expect(codes(draft({ takeProfit: "65000", stopLoss: "55000" }))).toEqual([]);
		expect(checkOrderDraft(draft({ takeProfit: "55000", stopLoss: "65000" }))).toEqual([
			{ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: "60000" },
			{ code: "tpsl-wrong-side", field: "stopLoss", referencePrice: "60000" },
		]);
		expect(codes(draft({ side: "sell", limitPrice: "60000", takeProfit: "55000", stopLoss: "65000" }))).toEqual([]);
		expect(
			codes(
				draft({
					type: "market",
					limitPrice: undefined,
					side: "sell",
					takeProfit: "61000",
					reference: { mark: "60000" },
				}),
			),
		).toEqual(["tpsl-wrong-side"]);
	});
});

describe("resolveDraftSize", () => {
	it("reports exactly the price used to convert a quote amount and none for an explicit size", () => {
		expect(resolveDraftSizing(draft())).toEqual({ size: "0.001", conversion: null });
		const quote = { size: undefined, notional: "100", reference: { mark: "130000", mid: "73500" } };
		expect(resolveDraftSizing(draft({ ...quote, type: "market", limitPrice: undefined }))).toEqual({
			size: "0.00076",
			conversion: { price: Big("130000"), basis: "mark" },
		});
		expect(resolveDraftSizing(draft({ ...quote, limitPrice: "50000" }))).toEqual({
			size: "0.002",
			conversion: { price: Big("50000"), basis: "limit" },
		});
	});

	it("keeps a size, and floors a notional at the limit price or the mark", () => {
		expect(resolveDraftSize(draft())).toBe("0.001");
		expect(resolveDraftSize(draft({ size: undefined, notional: "100", limitPrice: "30000" }))).toBe("0.00333");
		expect(
			resolveDraftSize(
				draft({
					type: "market",
					limitPrice: undefined,
					size: undefined,
					notional: "100",
					reference: { mark: "60000" },
				}),
			),
		).toBe("0.00166");
		expect(resolveDraftSize(draft({ size: undefined, notional: "100", limitPrice: undefined }))).toBeNull();
		expect(resolveDraftSize(draft({ size: "0" }))).toBeNull();
	});
});

describe("market draft take-profit and stop-loss reference", () => {
	function marketDraft(overrides: Partial<DraftCheckInput>): DraftCheckInput {
		return draft({ type: "market", limitPrice: undefined, size: "0.001", ...overrides });
	}

	it("compares with the mid when there is one, not the mark", () => {
		const reference = { mark: "60000", mid: "61000" };
		expect(checkOrderDraft(marketDraft({ side: "buy", takeProfit: "60500", reference }))).toEqual([
			{ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: "61000" },
		]);
		expect(codes(marketDraft({ side: "buy", stopLoss: "60500", reference }))).toEqual([]);
		expect(codes(marketDraft({ side: "sell", takeProfit: "60500", reference }))).toEqual([]);
		expect(checkOrderDraft(marketDraft({ side: "sell", stopLoss: "60500", reference }))).toEqual([
			{ code: "tpsl-wrong-side", field: "stopLoss", referencePrice: "61000" },
		]);
	});

	it("falls back to the mark without a mid", () => {
		const reference = { mark: "60000", mid: null };
		expect(codes(marketDraft({ side: "buy", takeProfit: "60500", reference }))).toEqual([]);
		expect(checkOrderDraft(marketDraft({ side: "sell", takeProfit: "60500", reference }))).toEqual([
			{ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: "60000" },
		]);
	});

	it("rounds the reference to the tick first, so a price equal after rounding is on the wrong side", () => {
		expect(
			checkOrderDraft(marketDraft({ side: "sell", takeProfit: "60000", reference: { mark: "59000", mid: "60000.4" } })),
		).toEqual([{ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: "60000" }]);
		expect(
			checkOrderDraft(marketDraft({ side: "buy", takeProfit: "60000", reference: { mark: "61000", mid: "59999.6" } })),
		).toEqual([{ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: "60000" }]);
		expect(
			codes(marketDraft({ side: "buy", stopLoss: "60000", reference: { mark: "61000", mid: "60000.4" } })),
		).toEqual(["tpsl-wrong-side"]);
		expect(
			codes(marketDraft({ side: "buy", stopLoss: "59999", reference: { mark: "61000", mid: "60000.4" } })),
		).toEqual([]);
	});

	it("reports a reference with nothing positive to compare with instead of skipping the side check", () => {
		const base = { type: "market", limitPrice: undefined, size: "10000", takeProfit: "0.1", stopLoss: "0.2" } as const;
		expect(checkOrderDraft(draft({ ...base, reference: { mark: "0.01", mid: null } }))).toEqual([
			{ code: "reference-missing", reference: "mark" },
		]);
		expect(checkOrderDraft(draft({ ...base, reference: { mark: "0.2", mid: "0" } }))).toEqual([
			{ code: "reference-missing", reference: "mid" },
		]);
		expect(checkOrderDraft(draft({ ...base, reference: { mark: "0", mid: null } }))).toEqual([
			{ code: "reference-missing", reference: "mark" },
		]);
		const withoutTargets = { ...base, takeProfit: undefined, stopLoss: undefined };
		expect(checkOrderDraft(draft({ ...withoutTargets, reference: { mark: "0.2", mid: "0" } }))).toEqual([]);
	});

	it("still converts a market notional at the mark", () => {
		const input = marketDraft({ size: undefined, notional: "100", reference: { mark: "50000", mid: "60000" } });
		expect(resolveDraftSize(input)).toBe("0.002");
	});
});

describe("market precision", () => {
	function withDecimals(id: string, szDecimals: number): MarketEntry {
		return { ...market(id), szDecimals };
	}

	it("accepts the largest size decimals each kind allows", () => {
		expect(codes(draft({ market: withDecimals("perp:BTC", 6), size: "1", limitPrice: "60000" }))).toEqual([]);
		expect(
			codes(
				draft({
					market: withDecimals("spot:BTC/USDC", 8),
					size: "1",
					limitPrice: "60000",
					reference: { mark: "60000", mid: "60000" },
				}),
			),
		).toEqual([]);
	});

	it("reports invalid size decimals and draws no conclusion that depends on them", () => {
		const offEverything: Partial<DraftCheckInput> = {
			size: "0.000000001",
			limitPrice: "60000.123",
			takeProfit: "1",
			stopLoss: "99999999",
		};
		for (const entry of [
			withDecimals("perp:BTC", 7),
			withDecimals("perp:BTC", -1),
			withDecimals("perp:BTC", 1.5),
			withDecimals("spot:BTC/USDC", 9),
		]) {
			const input = draft({
				market: entry,
				...offEverything,
				...(entry.kind === "spot" ? { takeProfit: undefined, stopLoss: undefined } : null),
			});
			expect(checkOrderDraft(input), `${entry.id} ${entry.szDecimals}`).toEqual([{ code: "market-precision-invalid" }]);
			expect(resolveDraftSize(input)).toBeNull();
		}
	});

	it("keeps the checks that do not depend on the decimals", () => {
		const entry = withDecimals("perp:BTC", 7);
		expect(codes(draft({ market: entry, size: undefined, reference: {} }))).toEqual([
			"market-precision-invalid",
			"reference-missing",
			"reference-missing",
			"amount-missing",
		]);
		expect(codes(draft({ market: entry, reduceOnly: true, takeProfit: "1" }))).toEqual([
			"market-precision-invalid",
			"tpsl-not-allowed",
		]);
	});
});

describe("bounded decimal reading", () => {
	const huge = ["1e100000000", "1e-100000000", "9".repeat(100_000), `0.${"0".repeat(100_000)}1`, "1e41", "1e-41"];

	it("refuses every amount and price beyond the bounds quickly, without expanding it", () => {
		const started = performance.now();
		for (const value of huge) {
			expect(checkOrderDraft(draft({ size: value })), value).toContainEqual({ code: "amount-invalid", field: "size" });
			expect(checkOrderDraft(draft({ size: undefined, notional: value })), value).toContainEqual({
				code: "amount-invalid",
				field: "notional",
			});
			expect(checkOrderDraft(draft({ limitPrice: value })), value).toContainEqual({
				code: "price-invalid",
				field: "limitPrice",
			});
			expect(checkOrderDraft(draft({ takeProfit: value })), value).toContainEqual({
				code: "price-invalid",
				field: "takeProfit",
			});
			expect(checkOrderDraft(draft({ stopLoss: value })), value).toContainEqual({
				code: "price-invalid",
				field: "stopLoss",
			});
			expect(checkOrderDraft(draft({ reference: { mark: value, mid: value } })), value).toContainEqual({
				code: "reference-missing",
				reference: "mark",
			});
		}
		expect(performance.now() - started).toBeLessThan(1000);
	});

	it("never calls a conversion beyond the input bounds too small", () => {
		const input = draft({
			type: "market",
			limitPrice: undefined,
			size: undefined,
			notional: "1e40",
			reference: { mark: "0.1" },
		});
		expect(resolveDraftSize(input)).toBe(`1${"0".repeat(41)}`);
		expect(checkOrderDraft(input)).toEqual([]);
	});

	it("measures the text before trimming it", () => {
		expect(readBoundedDecimal("1".padStart(64))?.toFixed()).toBe("1");
		expect(readBoundedDecimal("1".padStart(65))).toBeNull();
		expect(readBoundedDecimal("1".padEnd(40, "0"))).not.toBeNull();
		expect(readBoundedDecimal(`0.${"0".repeat(30)}${"1".repeat(32)}`)).not.toBeNull();
		expect(readBoundedDecimal(`0.${"0".repeat(30)}${"1".repeat(33)}`)).toBeNull();
	});

	it("reads an amount with surrounding spaces the same everywhere", () => {
		const market = { type: "market", limitPrice: undefined } as const;
		expect(checkOrderDraft(draft({ ...market, size: " 1 " }))).toEqual([]);
		expect(resolveDraftSize(draft({ ...market, size: " 1e-3 " }))).toBe("0.001");
		expect(checkOrderDraft(draft({ ...market, size: undefined, notional: " 20 " }))).toEqual([]);
		expect(checkOrderDraft(draft({ limitPrice: " 60000 ", takeProfit: " 61000 ", stopLoss: " 59000 " }))).toEqual([]);
	});

	it("never throws for text it cannot read", () => {
		for (const text of ["", " ", "+", ".", "1 2", "0x10", "NaN", "Infinity", "1,000", "\u00a01", "-1", "1e", "١"]) {
			for (const field of ["size", "notional", "limitPrice", "takeProfit", "stopLoss"] as const) {
				const amount = field === "notional" ? { size: undefined } : {};
				const input = draft({ ...amount, [field]: text });
				expect(() => checkOrderDraft(input), `${field} ${JSON.stringify(text)}`).not.toThrow();
			}
		}
	});

	it("still reads ordinary exponents", () => {
		expect(codes(draft({ size: "1e-3", limitPrice: "6e4" }))).toEqual([]);
	});
});

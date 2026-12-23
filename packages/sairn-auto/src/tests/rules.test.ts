import type { SpotMetaInput } from "@sairn/hl-core/market-ids";
import { describe, expect, it } from "vitest";
import type { AccountSnapshot, MarketSnapshot } from "../exchange-port.ts";
import type { AttemptState, OrderAttempt } from "../journal/ledger.ts";
import { hardLimits } from "../limits.ts";
import { RefusedError } from "../refusal.ts";
import { readOrderRequest } from "../request.ts";
import { findSpotMarket, type SpotMarket } from "../rules/market.ts";
import { readReferencePrices, resolveLimitPrice } from "../rules/price.ts";
import { planSpotOrder } from "../rules/spot-order.ts";
import { readUsage } from "../rules/usage.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const BTC: SpotMarket = {
	id: "spot:BTC/USDC",
	assetId: 11054,
	coin: "@1054",
	baseToken: 1129,
	quoteToken: 0,
	szDecimals: 5,
};

function refusalOf(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof RefusedError) return error.refusal.code;
		throw error;
	}
	return "none";
}

describe("finding a market", () => {
	const META: SpotMetaInput = {
		tokens: [
			{ name: "USDC", index: 0, szDecimals: 8 },
			{ name: "UNIT", index: 1129, szDecimals: 5 },
			{ name: "USDC", index: 5, szDecimals: 8 },
		],
		universe: [{ name: "@1054", index: 1054, tokens: [1129, 0] }],
	};
	const pair = (change: object): SpotMetaInput => ({ ...META, universe: [{ ...META.universe[0], ...change }] });

	it("takes the pinned pair with its tokens and decimals", () => {
		expect(findSpotMarket("testnet", META, "spot:BTC/USDC")).toEqual(BTC);
	});

	it.each<[string, SpotMetaInput]>([
		["another pair index", pair({ name: "@77", index: 77 })],
		["a quote that is only called USDC", pair({ tokens: [1129, 5] })],
		["no pair", { ...META, universe: [] }],
		["the pair twice", { ...META, universe: [META.universe[0], META.universe[0]] }],
		["impossible decimals", { ...META, tokens: META.tokens.map((token) => ({ ...token, szDecimals: 99 })) }],
	])("refuses %s", (_, meta) => {
		expect(findSpotMarket("testnet", meta, "spot:BTC/USDC")).toBeNull();
	});

	it("is not confused by another pair that shows the same name", () => {
		const twin = {
			tokens: [{ name: "BTC", index: 77, szDecimals: 0 }, ...META.tokens],
			universe: [{ name: "@7", index: 7, tokens: [77, 0] }, ...META.universe],
		};
		expect(findSpotMarket("testnet", twin, "spot:BTC/USDC")).toEqual(BTC);
	});

	it("does not take the testnet pair for mainnet's", () => {
		expect(findSpotMarket("mainnet", META, "spot:BTC/USDC")).toBeNull();
	});
});

describe("reference prices", () => {
	const book = (change: Partial<MarketSnapshot>): MarketSnapshot => ({
		time: NOW,
		mark: "100",
		bestBid: "99",
		bestAsk: "101",
		...change,
	});
	const priceOf = (side: "buy" | "sell", snapshot: MarketSnapshot, requested: string | null = null) => {
		const references = readReferencePrices(side, snapshot);
		return references && resolveLimitPrice(side, requested, references, BTC).toFixed();
	};

	it("limit a buy to 1% above the lower of mark and mid", () => {
		expect(priceOf("buy", book({}))).toBe("101");
		expect(priceOf("buy", book({ mark: "90" }))).toBe("90.9");
		expect(priceOf("buy", book({ bestBid: "79", bestAsk: "81" }))).toBe("80.8");
	});

	it("limit a sell to 3% below the higher of mark and best bid", () => {
		expect(priceOf("sell", book({}))).toBe("97");
		expect(priceOf("sell", book({ mark: "90" }))).toBe("96.03");
		expect(priceOf("sell", book({ mark: "110" }))).toBe("106.7");
	});

	it("need both sides of the book for a buy and only the bids for a sell", () => {
		expect(priceOf("buy", book({ bestAsk: null }))).toBeNull();
		expect(priceOf("sell", book({ bestAsk: null }))).toBe("97");
		expect(priceOf("sell", book({ bestAsk: "500" }))).toBe("97");
		for (const side of ["buy", "sell"] as const) {
			expect(priceOf(side, book({ bestBid: null }))).toBeNull();
			expect(priceOf(side, book({ mark: "0" }))).toBeNull();
			expect(priceOf(side, book({ mark: "?" }))).toBeNull();
			expect(priceOf(side, book({ bestBid: "102" }))).toBeNull();
		}
	});

	it("accept the caller's price inside the band and refuse one off the tick, never rounding it", () => {
		expect(priceOf("buy", book({}), "101")).toBe("101");
		expect(priceOf("buy", book({}), "50")).toBe("50");
		expect(refusalOf(() => priceOf("buy", book({}), "101.01"))).toBe("PRICE_OUT_OF_RANGE");
		expect(refusalOf(() => priceOf("sell", book({}), "96.99"))).toBe("PRICE_OUT_OF_RANGE");
		expect(refusalOf(() => priceOf("buy", book({}), "100.123456"))).toBe("PRICE_OFF_TICK");
	});
});

describe("planning an order", () => {
	const account = (free: string): AccountSnapshot => ({
		mode: "disabled",
		requestBudget: 10_000,
		balances: [
			{ token: 0, total: free, hold: "0" },
			{ token: 1129, total: "2", hold: "0.5" },
		],
	});
	const references = readReferencePrices("buy", { time: NOW, mark: "100", bestBid: "100", bestAsk: "100" });
	const plan = (request: object, balance = account("5000")) => {
		if (!references) throw new Error("no references");
		return planSpotOrder({
			request: readOrderRequest({ requestId: "x", market: BTC.id, side: "buy", ...request }),
			market: BTC,
			references,
			account: balance,
			orders: [],
			limits: hardLimits("testnet"),
			now: NOW,
			wallNow: NOW,
		});
	};

	it("rounds a USDC amount down to whole size steps", () => {
		expect(plan({ notional: "100", limitPrice: "99.99" })).toEqual({
			size: "1.0001",
			limitPrice: "99.99",
			notional: "99.999999",
		});
	});

	it("refuses a size with too many decimals instead of rounding it", () => {
		expect(refusalOf(() => plan({ size: "1.000001" }))).toBe("SIZE_PRECISION");
		expect(plan({ size: "1.00001" }).size).toBe("1.00001");
	});

	it("keeps to the minimums of 12 USDC for a buy and 10 for a sell", () => {
		expect(refusalOf(() => plan({ size: "0.11999", limitPrice: "100" }))).toBe("BELOW_MINIMUM");
		expect(plan({ size: "0.12", limitPrice: "100" }).notional).toBe("12");
		expect(refusalOf(() => plan({ side: "sell", size: "0.09999", limitPrice: "100" }))).toBe("BELOW_MINIMUM");
		expect(plan({ side: "sell", size: "0.1", limitPrice: "100" }).notional).toBe("10");
	});

	it("needs the worst cost to be free, and treats a missing token as zero", () => {
		expect(plan({ size: "1", limitPrice: "100" }, account("100")).size).toBe("1");
		expect(refusalOf(() => plan({ size: "1", limitPrice: "100" }, account("99.99")))).toBe("INSUFFICIENT_BALANCE");
		const empty = { ...account("0"), balances: [] };
		expect(refusalOf(() => plan({ side: "sell", size: "1" }, empty))).toBe("INSUFFICIENT_BALANCE");
	});

	it("does not guess at balances that make no sense", () => {
		const { balances } = account("5000");
		for (const usdc of [
			[{ token: 0, total: "?", hold: "0" }],
			[{ token: 0, total: "500", hold: "-1" }],
			[{ token: 0, total: "-500", hold: "0" }],
			[balances[0], balances[0]],
		]) {
			expect(refusalOf(() => plan({ notional: "100" }, { ...account("0"), balances: usdc }))).toBe("DATA_UNAVAILABLE");
		}
	});
});

describe("usage of the last 24 hours", () => {
	const attempt = (state: AttemptState, change: Partial<OrderAttempt> = {}): OrderAttempt => ({
		requestId: "x",
		digest: "",
		cloid: "",
		attempt: 1,
		market: BTC.id,
		assetId: BTC.assetId,
		coin: BTC.coin,
		side: "buy",
		size: "2",
		limitPrice: "101",
		notional: "202",
		mark: "100",
		book: "100",
		sentAt: NOW,
		expiresAfter: NOW + 15_000,
		recordedAt: NOW,
		state,
		reason: null,
		settledBy: null,
		oid: null,
		filledSize: null,
		averagePrice: null,
		...change,
	});
	const used = (...orders: OrderAttempt[]) => {
		const { spentUsd, orders: count, sends } = readUsage(orders, NOW, NOW);
		return [spentUsd.toFixed(), count, sends];
	};

	it("counts what each outcome can have cost", () => {
		expect(used(attempt("executed", { filledSize: "1", averagePrice: "100" }))).toEqual(["100", 1, 1]);
		expect(used(attempt("executed", { filledSize: "1" }))).toEqual(["101", 1, 1]);
		expect(used(attempt("executed"))).toEqual(["202", 1, 1]);
		expect(used(attempt("sending"))).toEqual(["202", 1, 1]);
		expect(used(attempt("unknown"))).toEqual(["202", 1, 1]);
		expect(used(attempt("rejected"))).toEqual(["0", 0, 1]);
		expect(used(attempt("not-executed"))).toEqual(["0", 0, 1]);
		expect(used(attempt("not-sent"))).toEqual(["0", 0, 0]);
		expect(used(attempt("unknown", { side: "sell" }))).toEqual(["0", 0, 0]);
	});

	describe("end 24 hours after the last moment the order could execute", () => {
		const END = DAY + 15_000;
		const isCounted = (order: OrderAttempt, now: number, wallNow: number) =>
			readUsage([order], now, wallNow).sends === 1;

		it("on both clocks", () => {
			expect(isCounted(attempt("unknown"), NOW + END, NOW + END)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW + END + 1, NOW + END)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW + END, NOW + END + 1)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW + END + 1, NOW + END + 1)).toBe(false);
		});

		it.each([-60_000, 60_000, -2 * DAY, 2 * DAY])("each compared with itself, when they differ by %i ms", (offset) => {
			const order = attempt("unknown", { recordedAt: NOW + offset });
			expect(isCounted(order, NOW + END, NOW + offset + END)).toBe(true);
			expect(isCounted(order, NOW + END + 1, NOW + offset + END + 1)).toBe(false);
		});

		it("later when a clock was corrected or jumped meanwhile, never earlier", () => {
			expect(isCounted(attempt("unknown"), NOW + 2 * DAY, NOW + END)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW + END, NOW + 2 * DAY)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW - 2 * DAY, NOW + 2 * DAY)).toBe(true);
		});
	});

	it("limits orders to 50 and sends to 200", () => {
		const early = NOW - 60_000;
		const tryAfter = (state: AttemptState, count: number) =>
			refusalOf(() => {
				const references = readReferencePrices("buy", { time: NOW, mark: "100", bestBid: "100", bestAsk: "100" });
				if (!references) throw new Error("no references");
				planSpotOrder({
					request: readOrderRequest({ requestId: "x", market: BTC.id, side: "buy", notional: "20" }),
					market: BTC,
					references,
					account: { mode: "disabled", requestBudget: 9_999, balances: [{ token: 0, total: "99", hold: "0" }] },
					orders: Array.from({ length: count }, () =>
						attempt(state, { sentAt: early, recordedAt: early, notional: "12", filledSize: "0.1" }),
					),
					limits: hardLimits("testnet"),
					now: NOW,
					wallNow: NOW,
				});
			});
		expect(tryAfter("executed", 49)).toBe("none");
		expect(tryAfter("executed", 50)).toBe("TOO_FREQUENT");
		expect(tryAfter("rejected", 199)).toBe("none");
		expect(tryAfter("rejected", 200)).toBe("TOO_FREQUENT");
	});
});

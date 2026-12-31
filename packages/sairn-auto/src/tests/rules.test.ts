import type { SpotMetaInput } from "@sairn/hl-core/market-ids";
import { describe, expect, it } from "vitest";
import type { AccountFill, MarketSnapshot, TokenBalance } from "../exchange-port.ts";
import type { AttemptState, OrderAttempt } from "../journal/ledger.ts";
import { hardLimits } from "../limits.ts";
import { RefusedError } from "../refusal.ts";
import { readOrderRequest } from "../request.ts";
import { waitForNextSell, waitUntilSettled } from "../rules/expiry.ts";
import { findSpotMarket, type SpotMarket } from "../rules/market.ts";
import { readReferencePrices, resolveLimitPrice } from "../rules/price.ts";
import { planSpotOrder } from "../rules/spot-order.ts";
import { readUsage } from "../rules/usage.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;
const BTC: SpotMarket = {
	id: "spot:BTC/USDC",
	assetId: 11054,
	coin: "@1054",
	baseToken: 1129,
	quoteToken: 0,
	szDecimals: 5,
};

function refusedWith(run: () => unknown): { code: string; detail: Readonly<Record<string, string>> } {
	try {
		run();
	} catch (error) {
		if (error instanceof RefusedError) return error.refusal;
		throw error;
	}
	return { code: "none", detail: {} };
}

const refusalOf = (run: () => unknown) => refusedWith(run).code;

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
		[
			"a conflicting name for the same asset",
			{ ...META, universe: [...META.universe, { ...META.universe[0], name: "@7" }] },
		],
		["two base token records", { ...META, tokens: [{ ...META.tokens[1], szDecimals: 2 }, ...META.tokens] }],
		["two quote token records", { ...META, tokens: [...META.tokens, META.tokens[0]] }],
		["an extra token in a pair", pair({ tokens: [1129, 0, 5] })],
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
	const account = (free: string): TokenBalance[] => [
		{ token: 0, total: free, hold: "0" },
		{ token: 1129, total: "2", hold: "0.5" },
	];
	const references = readReferencePrices("buy", { time: NOW, mark: "100", bestBid: "100", bestAsk: "100" });
	const plan = (request: object, balance = account("5000")) => {
		if (!references) throw new Error("no references");
		return planSpotOrder({
			request: readOrderRequest({ requestId: "x", market: BTC.id, side: "buy", ...request }),
			market: BTC,
			references,
			balances: balance,
			orders: [],
			fills: [],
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
		expect(refusedWith(() => plan({ size: "1.000019" }))).toEqual({
			code: "SIZE_PRECISION",
			detail: { size: "1.000019", maxDecimals: "5", example: "1.00001" },
		});
		expect(refusedWith(() => plan({ size: "0.000001" })).detail.example).toBe("0");
		expect(plan({ size: "1.00001" }).size).toBe("1.00001");
	});

	it("keeps to the minimums of 12 USDC for a buy and 10 for a sell", () => {
		expect(refusalOf(() => plan({ size: "0.11999", limitPrice: "100" }))).toBe("BELOW_MINIMUM");
		expect(plan({ size: "0.12", limitPrice: "100" }).notional).toBe("12");
		expect(refusalOf(() => plan({ side: "sell", size: "0.09999", limitPrice: "100" }))).toBe("BELOW_MINIMUM");
		expect(plan({ side: "sell", size: "0.1", limitPrice: "100" }).notional).toBe("10");
		expect(refusedWith(() => plan({ size: "0.11999", limitPrice: "100" })).detail).toEqual({
			notional: "11.999",
			minimum: "12",
			isRounded: "false",
		});
		expect(refusedWith(() => plan({ notional: "12", limitPrice: "99.99" })).detail).toEqual({
			notional: "11.9997999",
			minimum: "12",
			isRounded: "true",
		});
	});

	it("needs the worst cost to be free, and treats a missing token as zero", () => {
		expect(plan({ size: "1", limitPrice: "100" }, account("100")).size).toBe("1");
		expect(refusalOf(() => plan({ size: "1", limitPrice: "100" }, account("99.99")))).toBe("INSUFFICIENT_BALANCE");
		expect(refusalOf(() => plan({ side: "sell", size: "1" }, []))).toBe("INSUFFICIENT_BALANCE");
	});

	it("does not guess at balances that make no sense", () => {
		const [free] = account("5000");
		for (const usdc of [
			[{ token: 0, total: "?", hold: "0" }],
			[{ token: 0, total: "500", hold: "-1" }],
			[{ token: 0, total: "-500", hold: "0" }],
			[free, free],
		]) {
			expect(refusalOf(() => plan({ notional: "100" }, usdc))).toBe("DATA_UNAVAILABLE");
		}
	});
});

const attempt = (state: AttemptState, change: Partial<OrderAttempt> = {}): OrderAttempt => ({
	requestId: "x",
	digest: "",
	cloid: "",
	attempt: 1,
	market: BTC.id,
	assetId: BTC.assetId,
	coin: BTC.coin,
	sizeDecimals: BTC.szDecimals,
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

describe("an order that may still execute", () => {
	/** Fifteen seconds to live and five more to be sure. */
	const END = 20_001;
	const order = (ahead: number) => attempt("unknown", { recordedAt: NOW + ahead });

	it("is over when both clocks have passed its deadline", () => {
		expect(waitUntilSettled(order(0), NOW, NOW)).toBe(END);
		expect(waitUntilSettled(order(0), NOW + 30_000, NOW + 1_000)).toBe(END - 1_000);
		expect(waitUntilSettled(order(0), NOW + 1_000, NOW + 30_000)).toBe(END - 1_000);
		expect(waitUntilSettled(order(0), NOW + END, NOW + END)).toBe(0);
		expect(waitUntilSettled(order(0), NOW + HOUR, NOW + HOUR)).toBe(0);
	});

	it("is not over early when one of them was wrong as it was sent", () => {
		expect(waitUntilSettled(order(60_000), NOW + HOUR, NOW + 60_000)).toBe(END);
		expect(waitUntilSettled(order(-30_000), NOW + END - 1, NOW + END - 1)).toBe(1);
		expect(waitUntilSettled(order(-30_000), NOW + END, NOW - 30_000 + END)).toBe(30_000);
	});

	it("holds back the next sell by the time since then, but not because this computer's clock was set back", () => {
		expect(waitForNextSell(order(0), NOW + 30_000, NOW + 1_000)).toBe(END - 1_000);
		expect(waitForNextSell(order(0), NOW + 1_000, NOW + 30_000)).toBe(END - 1_000);
		expect(waitForNextSell(order(HOUR), NOW + HOUR, NOW + HOUR + 1_000)).toBe(END - 1_000);
		expect(waitForNextSell(order(-HOUR), NOW + END, NOW - HOUR + END)).toBe(0);
		expect(waitForNextSell(order(0), NOW + END - 1, NOW - DAY)).toBe(1);
		expect(waitForNextSell(order(0), NOW + END, NOW - DAY)).toBe(0);
	});
});

describe("usage of the last 24 hours", () => {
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
		expect(used(attempt("not-executed"))).toEqual(["202", 1, 1]);
		expect(used(attempt("not-sent"))).toEqual(["0", 0, 0]);
		expect(used(attempt("unknown", { side: "sell" }))).toEqual(["0", 0, 0]);
	});

	it("adds the buys under an ID like the executor's own that the journal counts nothing for", () => {
		const orders = [attempt("executed"), attempt("rejected", { cloid: `0x53410200${"b".repeat(24)}` })];
		const fill = { oid: 1, coin: "@1035", side: "buy", size: "2", price: "25", time: NOW } as const;
		const fills = orders.flatMap(({ cloid }) => [
			{ ...fill, cloid },
			{ ...fill, cloid },
		]);
		const { spentUsd, orders: count, sends } = readUsage(orders, NOW, NOW, fills);
		expect([spentUsd.toFixed(), count, sends]).toEqual(["302", 2, 3]);
	});

	it("keeps the five-second interval after a recovered buy even if the local order history was lost", () => {
		const cloid = `0x53410200${"d".repeat(24)}`;
		const fill: AccountFill = {
			oid: 77,
			cloid,
			coin: BTC.coin,
			side: "buy",
			size: "0.001",
			price: "95000",
			time: NOW - 49,
		};
		const older = { ...fill, time: NOW - 9000 };
		expect(readUsage([], NOW, NOW, [fill, older]).sinceLast).toBe(49);
		expect(readUsage([], NOW, NOW, [older, fill]).sinceLast).toBe(49);
		expect(readUsage([], NOW, NOW, [{ ...fill, side: "sell" }]).sinceLast).toBe(Number.POSITIVE_INFINITY);
	});

	it("does not offset unrelated fills against a manual settlement with no exchange order ID", () => {
		const cloid = `0x53410200${"a".repeat(24)}`;
		const order = attempt("executed", {
			cloid,
			sentAt: NOW - 60_000,
			recordedAt: NOW - 60_000,
			expiresAfter: NOW - 45_000,
		});
		const own: AccountFill = {
			oid: 9,
			cloid,
			coin: BTC.coin,
			side: "buy",
			size: "1",
			price: "100",
			time: order.sentAt,
		};
		const used = (...fills: AccountFill[]) => {
			const { spentUsd, orders, sends, sinceLast } = readUsage([order], NOW, NOW, fills);
			return [spentUsd.toFixed(), orders, sends, sinceLast];
		};
		expect(used(own, own)).toEqual(["202", 1, 1, 60_000]);
		expect(used({ ...own, time: NOW - 1 })).toEqual(["302", 2, 2, 1]);
		expect(used({ ...own, time: NOW - 90_000 }, own)).toEqual(["402", 2, 2, 60_000]);
		expect(used({ ...own, price: "102" })).toEqual(["304", 2, 2, 60_000]);
		expect(used(own, own, own)).toEqual(["502", 2, 2, 60_000]);
	});

	it("only offsets a matching buy once and never reduces its recorded cost", () => {
		const cloid = `0x53410200${"b".repeat(24)}`;
		const first = attempt("executed", { cloid, oid: 9, filledSize: "1", averagePrice: "100" });
		const fill = { oid: 9, cloid, coin: BTC.coin, side: "buy", size: "0.5", price: "100", time: NOW } as const;
		const second = { ...fill, oid: 10 };
		const totals = (order: OrderAttempt, fills: readonly AccountFill[]) => {
			const { spentUsd, orders, sends } = readUsage([order], NOW, NOW, fills);
			return [spentUsd.toFixed(), orders, sends];
		};
		expect(totals(first, [fill])).toEqual(["100", 1, 1]);
		expect(totals(first, [fill, fill])).toEqual(["100", 1, 1]);
		expect(totals(first, [fill, fill, fill])).toEqual(["150", 1, 1]);
		expect(totals(first, [second, second, fill])).toEqual(["200", 2, 2]);
		expect(totals(first, [{ ...fill, coin: "@1035" }])).toEqual(["150", 2, 2]);
		expect(totals({ ...first, side: "sell" }, [fill])).toEqual(["50", 1, 1]);
		expect(totals({ ...first, expiresAfter: NOW - DAY - 1 }, [fill])).toEqual(["50", 1, 1]);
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

		it.each([60_000, 2 * DAY])("later on this computer's clock when that was %i ms ahead", (ahead) => {
			const order = attempt("unknown", { recordedAt: NOW + ahead });
			expect(isCounted(order, NOW + END, NOW + ahead + END)).toBe(true);
			expect(isCounted(order, NOW + 2 * DAY, NOW + ahead + END)).toBe(true);
			expect(isCounted(order, NOW + END + 1, NOW + ahead + END + 1)).toBe(false);
		});

		it.each([60_000, 2 * DAY])("not earlier when it was %i ms behind: the other one may have been wrong", (behind) => {
			const order = attempt("unknown", { recordedAt: NOW - behind });
			expect(isCounted(order, NOW + 2 * DAY, NOW + END)).toBe(true);
			expect(isCounted(order, NOW + END + 1, NOW + END + 1)).toBe(false);
		});

		it("later when a clock was corrected or jumped meanwhile, never earlier", () => {
			expect(isCounted(attempt("unknown"), NOW + 2 * DAY, NOW + END)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW + END, NOW + 2 * DAY)).toBe(true);
			expect(isCounted(attempt("unknown"), NOW - 2 * DAY, NOW + 2 * DAY)).toBe(true);
		});
	});

	it("tells the time since the last buy by the clock that says less, unless it was set back", () => {
		const since = (...orders: Partial<OrderAttempt>[]) =>
			readUsage(
				orders.map((order) => attempt("rejected", order)),
				NOW,
				NOW,
			).sinceLast;
		expect(since()).toBe(Number.POSITIVE_INFINITY);
		expect(since({ sentAt: NOW - HOUR, recordedAt: NOW - 1 })).toBe(1);
		expect(since({ sentAt: NOW - 1, recordedAt: NOW - HOUR })).toBe(1);
		expect(since({ sentAt: NOW + DAY, recordedAt: NOW - 60_000 })).toBe(60_000);
		expect(since({ sentAt: NOW - 60_000, recordedAt: NOW + DAY })).toBe(60_000);
		expect(since({ sentAt: NOW - 9, recordedAt: NOW - 9 }, { sentAt: NOW - 7, recordedAt: NOW - 7 })).toBe(7);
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
					balances: [{ token: 0, total: "99", hold: "0" }],
					fills: [],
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

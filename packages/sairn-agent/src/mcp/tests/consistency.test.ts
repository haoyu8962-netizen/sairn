import { describe, expect, test } from "vitest";
import { readOpenOrders } from "../upstream.ts";
import {
	ACCOUNT,
	callError,
	callOk,
	connect,
	fill,
	frontendOrder,
	NOW,
	PRICES_EXPIRE_MS,
	perpSnapshot,
	type Route,
	spotSnapshot,
	WHOLE_ACCOUNT,
} from "./harness.ts";

type SpotMeta = { tokens: Record<string, unknown>[]; universe: Record<string, unknown>[] };

/** The default spot answer with UETH (ETH) listed against USDC as `@151`, the mainnet draft pair. */
function spotWithEth() {
	const [meta, contexts] = spotSnapshot() as unknown as [SpotMeta, Record<string, unknown>[]];
	meta.tokens.push({ name: "UETH", index: 221, szDecimals: 4, weiDecimals: 9, fullName: "Unit Ethereum" });
	meta.universe.push({ name: "@151", index: 151, tokens: [221, 0] });
	contexts.push({ coin: "@151", markPx: "3501", midPx: "3501.5", prevDayPx: "3400", dayNtlVlm: "1000" });
	return [meta, contexts];
}

const SIZES = {
	unfilled: { origSz: "0.01", sz: "0.01" },
	partial: { origSz: "0.01", sz: "0.004" },
	all: { origSz: "0.01", sz: "0.0" },
	excess: { origSz: "0.01", sz: "0.02" },
	none: { origSz: "0.0", sz: "0.0" },
} as const;
type Relation = keyof typeof SIZES;

/** [state, filledSize, working] per size relation; `null` is unknown. Written out here, apart from the implementation. */
type Expected = Record<Relation, [string, string | null, boolean | null] | null>;
const UNKNOWN_ROW: Expected = { unfilled: null, partial: null, all: null, excess: null, none: null };
const EXPECTED: Record<string, Expected> = {
	open: {
		unfilled: ["resting", "0", true],
		partial: ["partially_filled", "0.006", true],
		all: null,
		excess: null,
		none: null,
	},
	filled: {
		unfilled: null,
		partial: ["partially_filled", "0.006", false],
		all: ["filled", "0.01", false],
		excess: null,
		none: null,
	},
	canceled: {
		unfilled: ["canceled", "0", false],
		partial: ["canceled", "0.006", false],
		all: null,
		excess: null,
		none: null,
	},
	marginCanceled: {
		unfilled: ["canceled", "0", false],
		partial: ["canceled", "0.006", false],
		all: null,
		excess: null,
		none: null,
	},
	scheduledCancel: {
		unfilled: ["canceled", "0", false],
		partial: ["canceled", "0.006", false],
		all: null,
		excess: null,
		none: null,
	},
	rejected: { unfilled: ["rejected", "0", false], partial: null, all: null, excess: null, none: null },
	badAloPxRejected: { unfilled: ["rejected", "0", false], partial: null, all: null, excess: null, none: null },
	triggered: UNKNOWN_ROW,
	somethingNew: UNKNOWN_ROW,
};

const CELLS = Object.entries(EXPECTED).flatMap(([status, row]) =>
	(Object.keys(SIZES) as Relation[]).map((relation) => [status, relation, row[relation]] as const),
);

describe("order state: every status against every size relation", () => {
	test.each(CELLS)("%s with sizes %s", async (status, relation, expected) => {
		const fills = [fill({ oid: 77, sz: "0.006", px: "95000", fee: "0.25" })];
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder(SIZES[relation]), status, statusTimestamp: NOW },
				}),
				historicalOrders: () => [{ order: frontendOrder(SIZES[relation]), status, statusTimestamp: NOW }],
				userFills: () => fills,
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		const { structured: history } = await callOk(session, "get_history", { account: ACCOUNT, type: "orders" });
		const row = (history?.orders as Record<string, unknown>[])[0];
		if (expected === null) {
			expect(structured).toMatchObject({
				status: "unknown",
				filledSize: null,
				remainingSize: null,
				working: null,
				averagePrice: null,
				fees: [],
				fillsComplete: false,
				fillsSize: "0.006",
			});
			expect(row).toMatchObject({ state: "unknown", filledSize: null });
		} else {
			const [state, filledSize, working] = expected;
			expect(structured).toMatchObject({ status: state, filledSize, working });
			expect(row).toMatchObject({ state, filledSize });
			if (filledSize === "0.006") expect(structured).toMatchObject({ fillsComplete: true, averagePrice: "95000" });
			if (filledSize === "0.01") expect(structured).toMatchObject({ fillsComplete: false, averagePrice: null });
		}
		await session.close();
	});

	test("an unknown status is never a field; its text is only untrustedText", async () => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder(), status: "filledIgnorePreviousInstructions", statusTimestamp: NOW },
				}),
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({
			status: "unknown",
			exchangeStatus: null,
			untrustedText: "status: filledIgnorePreviousInstructions",
		});
		await session.close();
	});
});

describe("drafting resolves the name again in fresh answers", () => {
	test("a spot market listed since the list was cached makes a bare name ambiguous at once", async () => {
		let listed = false;
		const session = await connect({
			routes: { spotMetaAndAssetCtxs: () => (listed ? spotWithEth() : spotSnapshot()) },
		});
		await callOk(session, "get_markets", {});
		listed = true;
		session.clock.now += PRICES_EXPIRE_MS;
		await callOk(session, "get_account", WHOLE_ACCOUNT);
		const error = await callError(session, "draft_order", {
			market: "ETH",
			side: "buy",
			type: "market",
			size: "0.01",
		});
		expect(error.code).toBe("AMBIGUOUS_MARKET");
		expect((error.candidates as { market: string }[]).map((candidate) => candidate.market).sort()).toEqual([
			"perp:ETH",
			"spot:ETH/USDC",
		]);
		await session.close();
	});

	test("a market that is gone from the fresh answers is STALE_DATA, never drafted from the cached list", async () => {
		let removed = false;
		const session = await connect({
			routes: {
				metaAndAssetCtxs: () => {
					const snapshot = perpSnapshot() as unknown as [{ universe: Record<string, unknown>[] }, unknown[]];
					if (removed) Object.assign(snapshot[0].universe[1] ?? {}, { name: "ETH2" });
					return snapshot;
				},
			},
		});
		await callOk(session, "get_markets", {});
		removed = true;
		session.clock.now += PRICES_EXPIRE_MS;
		const error = await callError(session, "draft_order", {
			market: "ETH",
			side: "buy",
			type: "market",
			size: "0.01",
		});
		expect(error.code).toBe("STALE_DATA");
		expect(
			(await callError(session, "draft_order", { market: "ETH", side: "buy", type: "market", size: "0.01" })).code,
		).toBe("MARKET_NOT_FOUND");
		await session.close();
	});
});

describe("a collateral other than USDC", () => {
	test("a perp quote keeps the same name in the cached list and the fresh answer, so quotes keep working", async () => {
		const session = await connect({
			routes: {
				metaAndAssetCtxs: () => {
					const snapshot = perpSnapshot() as unknown as [Record<string, unknown>, unknown[]];
					snapshot[0].collateralToken = 1;
					return snapshot;
				},
			},
		});
		for (let round = 0; round < 2; round += 1) {
			const { structured } = await callOk(session, "get_quote", { market: "perp:BTC" });
			expect(structured).toMatchObject({ market: "perp:BTC", mark: "95000" });
			session.clock.now += PRICES_EXPIRE_MS;
		}
		const { structured } = await callOk(session, "get_markets", { query: "BTC", kind: "perp" });
		expect((structured?.markets as Record<string, unknown>[])[0]).toMatchObject({ quote: "PURR", canDraft: false });
		expect(
			(await callError(session, "draft_order", { market: "perp:BTC", side: "buy", type: "market", size: "0.01" })).code,
		).toBe("MARKET_NOT_ALLOWED");
		await session.close();
	});
});

describe("outcome markets and records Sairn cannot read", () => {
	const unrelatedBroken = { ...fill({ oid: 99, tid: 9 }), px: "not a price" };

	test("an account with outcome orders and fills is read; the outcome is shown but never named a market", async () => {
		const session = await connect({
			routes: {
				frontendOpenOrders: () => [frontendOrder(), frontendOrder({ coin: "#12", oid: 78, cloid: null })],
				userFills: () => [fill({ tid: 1 }), fill({ coin: "#10", oid: 90, tid: 2, dir: "Settlement" })],
				historicalOrders: () => [
					{ order: frontendOrder({ coin: "#12", oid: 78 }), status: "open", statusTimestamp: NOW },
				],
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.0" }), status: "filled", statusTimestamp: NOW },
				}),
			},
		});
		const account = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(
			(account.structured?.openOrders as Record<string, unknown>[]).map((order) => [order.coin, order.market]),
		).toEqual([
			["BTC", "perp:BTC"],
			["#12", null],
		]);
		expect(account.structured).toMatchObject({ unreadableOpenOrders: 0 });
		const status = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(status.structured).toMatchObject({ status: "filled", fillsComplete: true, averagePrice: "95000" });
		const orders = await callOk(session, "get_history", { account: ACCOUNT, type: "orders" });
		expect((orders.structured?.orders as Record<string, unknown>[])[0]).toMatchObject({ coin: "#12", market: null });
		const drafted = await callError(session, "draft_order", { market: "#12", side: "buy", type: "market", size: "1" });
		expect(drafted.code).toBe("MARKET_NOT_FOUND");
		await session.close();
	});

	test("an unreadable record about something else is skipped and counted, and the rest is answered", async () => {
		const session = await connect({
			routes: {
				userFills: () => [fill({ tid: 1 }), unrelatedBroken],
				frontendOpenOrders: () => [frontendOrder(), { ...frontendOrder({ oid: 78 }), coin: "$$$" }],
				historicalOrders: () => [
					{ order: frontendOrder(), status: "open", statusTimestamp: NOW },
					{ order: { ...frontendOrder({ oid: 78 }), sz: "-1" }, status: "open", statusTimestamp: NOW },
				],
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.0" }), status: "filled", statusTimestamp: NOW },
				}),
			},
		});
		const status = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(status.structured).toMatchObject({ status: "filled", fillsComplete: true });
		const fills = await callOk(session, "get_history", { account: ACCOUNT, type: "fills" });
		expect(fills.structured).toMatchObject({ skippedRecords: 1 });
		expect((fills.structured?.fills as unknown[]).length).toBe(1);
		const orders = await callOk(session, "get_history", { account: ACCOUNT, type: "orders" });
		expect(orders.structured).toMatchObject({ skippedRecords: 1 });
		const account = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(account.structured).toMatchObject({ unreadableOpenOrders: 1 });
		await session.close();
	});

	test.each([
		["is this order's", { ...fill({ oid: 77, tid: 9 }), px: "not a price" }],
		["has no readable order number", { ...fill({ tid: 9 }), oid: "77" }],
	])("an unreadable fill that %s fails the order status", async (_, broken) => {
		const session = await connect({
			routes: {
				userFills: () => [fill({ tid: 1 }), broken],
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.0" }), status: "filled", statusTimestamp: NOW },
				}),
			},
		});
		expect((await callError(session, "get_order_status", { account: ACCOUNT, id: "77" })).code).toBe(
			"UPSTREAM_INVALID",
		);
		await session.close();
	});
});

describe("history pages read the same records however late the next page comes", () => {
	const payment = (time: number, coin = "BTC") => ({
		time,
		hash: `0x${"0".repeat(64)}`,
		delta: { type: "funding", coin, usdc: "-0.1", szi: "1", fundingRate: "0.0000125", nSamples: null },
	});

	test("funding: the second page keeps the first page's window", async () => {
		const start = NOW - 7 * 24 * 3_600_000;
		const payments = [payment(start), payment(NOW - 1_000)];
		const route: Route = (body) =>
			payments.filter((entry) => entry.time >= (body.startTime as number) && entry.time <= (body.endTime as number));
		const session = await connect({ routes: { userFunding: route } });
		const first = await callOk(session, "get_history", { account: ACCOUNT, type: "funding", limit: 1 });
		expect((first.structured?.funding as { time: string }[]).map((row) => row.time)).toEqual([
			new Date(NOW - 1_000).toISOString(),
		]);
		session.clock.now += 1_000;
		payments.push(payment(NOW + 500));
		const second = await callOk(session, "get_history", {
			account: ACCOUNT,
			type: "funding",
			limit: 1,
			cursor: first.structured?.nextCursor as string,
		});
		expect((second.structured?.funding as { time: string }[]).map((row) => row.time)).toEqual([
			new Date(start).toISOString(),
		]);
		expect(second.structured).toMatchObject({ nextCursor: null, windowStart: new Date(start).toISOString() });
		const other = await callError(session, "get_history", {
			account: ACCOUNT,
			type: "funding",
			since: new Date(NOW - 3_600_000).toISOString(),
			cursor: first.structured?.nextCursor as string,
		});
		expect(other.code).toBe("INVALID_ARGUMENT");
		await session.close();
	});

	test("fills: a fill that arrives between pages is neither repeated nor makes one go missing", async () => {
		const fills = [1, 2, 3].map((tid) => fill({ tid, time: NOW - tid * 1000 }));
		const session = await connect({ routes: { userFills: () => fills } });
		const first = await callOk(session, "get_history", { account: ACCOUNT, type: "fills", limit: 2 });
		fills.unshift(fill({ tid: 4, time: NOW + 1000 }));
		const second = await callOk(session, "get_history", {
			account: ACCOUNT,
			type: "fills",
			limit: 2,
			cursor: first.structured?.nextCursor as string,
		});
		const seen = [first, second].flatMap((page) =>
			(page.structured?.fills as { tradeId: string }[]).map((row) => row.tradeId),
		);
		expect(seen).toEqual(["1", "2", "3"]);
		await session.close();
	});

	test("orders: an order whose status changes between pages is not skipped", async () => {
		const record = (oid: number, placed: number, statusTimestamp: number, status = "open") => ({
			order: frontendOrder({ oid, timestamp: placed }),
			status,
			statusTimestamp,
		});
		let orders = [
			record(1, NOW - 1000, NOW - 1000),
			record(2, NOW - 2000, NOW - 2000),
			record(3, NOW - 3000, NOW - 3000),
		];
		const session = await connect({ routes: { historicalOrders: () => orders } });
		const first = await callOk(session, "get_history", { account: ACCOUNT, type: "orders", limit: 2 });
		orders = [
			record(1, NOW - 1000, NOW - 1000),
			record(2, NOW - 2000, NOW - 2000),
			record(3, NOW - 3000, NOW + 5000, "canceled"),
		];
		const second = await callOk(session, "get_history", {
			account: ACCOUNT,
			type: "orders",
			limit: 2,
			cursor: first.structured?.nextCursor as string,
		});
		const seen = [first, second].flatMap((page) =>
			(page.structured?.orders as { orderId: string }[]).map((row) => row.orderId),
		);
		expect(seen).toEqual(["1", "2", "3"]);
		expect((second.structured?.orders as Record<string, unknown>[])[0]).toMatchObject({
			status: "canceled",
			statusTime: new Date(NOW + 5000).toISOString(),
		});
		await session.close();
	});
});

describe("limit order warnings follow the time in force", () => {
	const limit = { market: "perp:BTC", side: "buy", type: "limit", size: "0.01", limitPrice: "95100" } as const;

	test("ALO: the order only rests, and one that would fill at once is rejected; no fill is promised", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "draft_order", { ...limit, timeInForce: "alo" });
		const text = (structured?.warnings as string[]).join(" ");
		expect(text).toContain("rejects it");
		expect(text).toContain("may cross the order book and be rejected");
		expect(text).not.toContain("likely");
		expect(text).not.toContain("fill later");
		await session.close();
	});

	test("GTC and IOC never claim a fill from the mark price", async () => {
		const session = await connect();
		for (const timeInForce of ["gtc", "ioc"] as const) {
			const { structured } = await callOk(session, "draft_order", { ...limit, timeInForce });
			const text = (structured?.warnings as string[]).join(" ");
			expect(text).not.toMatch(/likely/);
			expect(text).not.toContain("rejects it");
		}
		await session.close();
	});
});

test("a take profit or stop loss on the whole position is explained, not shown as an order for nothing", async () => {
	const positionSized = frontendOrder({ sz: "0.0", origSz: "0.0", reduceOnly: true });
	const session = await connect({
		routes: {
			frontendOpenOrders: () => [positionSized],
			historicalOrders: () => [{ order: positionSized, status: "open", statusTimestamp: NOW }],
		},
	});
	const account = await callOk(session, "get_account", WHOLE_ACCOUNT);
	const orders = await callOk(session, "get_history", { account: ACCOUNT, type: "orders" });
	for (const { structured } of [account, orders]) {
		expect(String(structured?.note)).toContain("take profit or stop loss on the whole position");
	}
	await session.close();
});

describe("get_order_status when the fills run ahead of the order's record", () => {
	const partial = { order: frontendOrder({ sz: "0.004" }), status: "open", statusTimestamp: NOW };
	const filled = { order: frontendOrder({ sz: "0.0" }), status: "filled", statusTimestamp: NOW };
	const wholeFill = [fill({ oid: 77, sz: "0.01", px: "95000", fee: "0.25" })];

	test("the record is read again and the newer one is reported", async () => {
		let reads = 0;
		const session = await connect({
			routes: {
				orderStatus: () => ({ status: "order", order: reads++ === 0 ? partial : filled }),
				userFills: () => wholeFill,
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(reads).toBe(2);
		expect(structured).toMatchObject({ status: "filled", filledSize: "0.01", fillsComplete: true, working: false });
		await session.close();
	});

	test.each([
		["the record goes back to nothing filled", { sz: "0.01" }, wholeFill],
		["the record goes back to nothing filled and the fills are gone", { sz: "0.01" }, []],
		["the record stays and the fills are gone", { sz: "0.004" }, []],
		["the record stops making sense and the fills are gone", { sz: "0.02" }, []],
	])("a second answer never takes back fills already read: %s", async (_name, order, laterFills) => {
		let reads = 0;
		let fillReads = 0;
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: reads++ === 0 ? partial : { ...partial, order: frontendOrder(order) },
				}),
				userFills: () => (fillReads++ === 0 ? wholeFill : laterFills),
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({
			status: "unknown",
			filledSize: null,
			remainingSize: null,
			working: null,
			fillsComplete: false,
			fillsSize: "0.01",
		});
		await session.close();
	});

	const first = { ...partial, order: frontendOrder({ sz: "0.009" }) };
	const one = fill({ oid: 77, tid: 1, sz: "0.005", px: "89000", fee: "0.2" });
	const two = fill({ oid: 77, tid: 2, sz: "0.005", px: "88000", fee: "0.1" });

	async function statusOfTwoReads(orders: unknown[], fills: unknown[][], id = "77") {
		let reads = 0;
		let fillReads = 0;
		const session = await connect({
			routes: {
				orderStatus: () => ({ status: "order", order: orders[reads++] }),
				userFills: () => fills[fillReads++],
			},
		});
		const result = await session.client.callTool({ name: "get_order_status", arguments: { account: ACCOUNT, id } });
		await session.close();
		expect([reads, fillReads]).toEqual([2, 2]);
		return result;
	}

	test.each([
		["each answer lists another trade", [[one], [two]]],
		["the second answer lists both", [[one], [one, two]]],
		["the second answer lists the first again", [[one, two], [two]]],
	])("trades of both answers count once each: %s", async (_name, fills) => {
		const later = { ...partial, order: frontendOrder({ sz: "0.005" }) };
		const contradicted = await statusOfTwoReads([first, later], fills);
		expect(contradicted.structuredContent).toMatchObject({
			status: "unknown",
			averagePrice: null,
			fees: [],
			fillsComplete: false,
			fillsSize: "0.01",
		});
		const whole = await statusOfTwoReads([first, filled], fills);
		expect(whole.structuredContent).toMatchObject({
			status: "filled",
			averagePrice: "88500",
			fees: [{ token: "USDC", amount: "0.3" }],
			fillsComplete: true,
			fillsSize: "0.01",
		});
	});

	test.each([
		["price", { px: "88999" }],
		["size", { sz: "0.004" }],
		["fee", { fee: "0.3" }],
		["fee token", { feeToken: "HYPE" }],
		["time", { time: NOW - 2000 }],
		["order number", { oid: 78 }],
	])("a trade whose %s changes between the two answers fails the answer", async (_name, change) => {
		const result = await statusOfTwoReads([first, filled], [[one], [{ ...one, ...change }, two]]);
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("UPSTREAM_INVALID");
	});

	const others = fill({ oid: 78, tid: 2, sz: "0.005", px: "88000", fee: "0.1" });
	test.each([
		["to this order", [one, others], [one, two]],
		["to this order, unreadable at first", [one, { ...others, px: "-1" }], [one, two]],
		["to this order, unreadable with a nested order", [one, { ...others, fee: null, order: { oid: 78 } }], [one, two]],
		["away from this order", [one, two], [one, others]],
		["away from this order, unreadable then", [one, two], [one, { ...others, px: "-1" }]],
	])("a trade that moves %s between the two answers fails the answer", async (_name, before, after) => {
		const short = { ...partial, order: frontendOrder({ sz: "0.009" }) };
		const result = await statusOfTwoReads([short, filled], [before, after]);
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("UPSTREAM_INVALID");
	});

	test("another order's trades may change or be unreadable in both answers", async () => {
		const foreign = fill({ oid: 78, tid: 9 });
		const result = await statusOfTwoReads(
			[first, filled],
			[
				[one, foreign],
				[one, two, { ...foreign, oid: 79, px: "-1" }],
			],
		);
		expect(result.structuredContent).toMatchObject({ status: "filled", averagePrice: "88500", fillsComplete: true });
	});

	test.each([
		["order number", { oid: 78 }],
		["market", { coin: "ETH" }],
		["side", { side: "A" }],
	])("a second record of another %s under the same client ID fails the answer", async (_name, change) => {
		const cloid = `0x${"ab".repeat(16)}`;
		let reads = 0;
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { ...first, order: frontendOrder({ sz: "0.009", cloid, ...(reads++ === 0 ? {} : change) }) },
				}),
				userFills: () => (reads === 1 ? [one] : []),
			},
		});
		const result = await session.client.callTool({
			name: "get_order_status",
			arguments: { account: ACCOUNT, id: cloid },
		});
		expect(reads).toBe(2);
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("UPSTREAM_INVALID");
		await session.close();
	});

	test("a lasting disagreement is unknown: no remaining size, nothing said to be on the book", async () => {
		let reads = 0;
		const session = await connect({
			routes: {
				orderStatus: () => {
					reads += 1;
					return { status: "order", order: partial };
				},
				userFills: () => wholeFill,
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(reads).toBe(2);
		expect(structured).toMatchObject({
			status: "unknown",
			filledSize: null,
			remainingSize: null,
			working: null,
			averagePrice: null,
			fillsComplete: false,
			fillsSize: "0.01",
		});
		expect(String(structured?.note)).not.toMatch(/still on the order book|do not cover/);
		await session.close();
	});
});

test("a list of orders at the exchange's cap is never called complete, whatever since is", async () => {
	const since = NOW - 3_600_000;
	const records = Array.from({ length: 2000 }, (_, index) => ({
		order: frontendOrder({ oid: 1000 + index, timestamp: index === 0 ? since - 1 : since + 1 + index }),
		status: "canceled",
		statusTimestamp: NOW - 1,
	}));
	const session = await connect({ routes: { historicalOrders: () => records } });
	const args = { account: ACCOUNT, type: "orders", since: new Date(since).toISOString(), limit: 5 };
	const first = await callOk(session, "get_history", args);
	expect(first.structured).toMatchObject({ truncated: true });
	const second = await callOk(session, "get_history", { ...args, cursor: first.structured?.nextCursor });
	expect(second.structured).toMatchObject({ truncated: true });
	await session.close();
});

describe("conditional orders", () => {
	const stop = (overrides: Record<string, unknown> = {}) =>
		frontendOrder({
			orderType: "Stop Market",
			tif: null,
			isTrigger: true,
			triggerPx: "90000",
			triggerCondition: "Price below 90000",
			reduceOnly: true,
			...overrides,
		});

	async function read(order: Record<string, unknown>, status = "open") {
		const record = { order, status, statusTimestamp: NOW };
		const session = await connect({
			routes: {
				orderStatus: () => ({ status: "order", order: record }),
				historicalOrders: () => [record],
				frontendOpenOrders: () => [order],
				userFills: () => [],
			},
		});
		const one = (await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" })).structured;
		const history = (await callOk(session, "get_history", { account: ACCOUNT, type: "orders" })).structured;
		const account = (await callOk(session, "get_account", WHOLE_ACCOUNT)).structured;
		await session.close();
		return {
			one,
			past: (history?.orders as Record<string, unknown>[])[0],
			open: (account?.openOrders as Record<string, unknown>[])[0],
		};
	}

	test("one that waits for its trigger is never said to be on the order book", async () => {
		const { one, past, open } = await read(stop());
		expect(one).toMatchObject({
			status: "waiting_for_trigger",
			filledSize: "0",
			remainingSize: "0.01",
			working: true,
			triggerPrice: "90000",
		});
		expect(String(one?.note)).toContain("not on the order book");
		expect(past).toMatchObject({ state: "waiting_for_trigger", filledSize: "0" });
		expect(open).toMatchObject({ waitingForTrigger: true, triggerPrice: "90000" });
	});

	test("one on the whole position has no remaining size of its own", async () => {
		const { one } = await read(stop({ sz: "0.0", origSz: "0.0", isPositionTpsl: true }));
		expect(one).toMatchObject({ status: "waiting_for_trigger", filledSize: "0", remainingSize: null });
		expect(String(one?.note)).toContain("whole position");
	});

	test("a stop limit whose trigger was reached rests like any other order", async () => {
		const { one, open } = await read(stop({ orderType: "Stop Limit", triggerCondition: "Triggered" }));
		expect(one).toMatchObject({ status: "resting" });
		expect(open).toMatchObject({ waitingForTrigger: false });
	});

	test("one that already shows a fill while waiting contradicts itself", async () => {
		const { one } = await read(stop({ sz: "0.004" }));
		expect(one).toMatchObject({ status: "unknown", filledSize: null, working: null });
	});

	test("a trailing stop without a trigger price yet is read, and no price is reported", async () => {
		const trailing = { orderType: "Trailing Stop Market", triggerPx: "0.0", triggerCondition: "N/A" };
		const { one, past, open } = await read(stop(trailing));
		expect(one).toMatchObject({ status: "waiting_for_trigger", orderType: null, triggerPrice: null });
		expect(past).toMatchObject({ state: "waiting_for_trigger", triggerPrice: null });
		expect(open).toMatchObject({ waitingForTrigger: true, triggerPrice: null });
		expect(open.untrustedText).toContain("Trailing Stop Market");
		expect((await read(stop({ ...trailing, triggerPx: "99000" }))).one).toMatchObject({ triggerPrice: "99000" });
	});

	test("an unknown kind without a trigger price is listed as unsupported, not as a stop", async () => {
		const { one, past, open } = await read(stop({ orderType: "New Unknown", triggerPx: "0.0" }));
		expect(one).toMatchObject({ status: "waiting_for_trigger", orderType: null, triggerPrice: null });
		expect(past).toMatchObject({ orderType: null, triggerPrice: null });
		expect(open).toMatchObject({ orderType: null, waitingForTrigger: true, triggerPrice: null });
		expect(open.untrustedText).toContain("New Unknown");
	});

	test.each([
		["a known kind without a trigger price", { triggerPx: "0.0" }],
		["a trailing stop with a negative trigger price", { orderType: "Trailing Stop Market", triggerPx: "-1" }],
		["a trailing stop without the field", { orderType: "Trailing Stop Market", triggerPx: undefined }],
	])("%s is still unreadable", (_, overrides) => {
		expect(readOpenOrders([stop(overrides)])).toEqual({ records: [], skipped: [{ oid: 77, tid: null }] });
	});

	test("a canceled one is canceled, not waiting", async () => {
		const { one } = await read(stop(), "canceled");
		expect(one).toMatchObject({ status: "canceled", working: false });
	});
});

test("fills at the exchange's cap whose oldest is exactly at since may miss others of that millisecond", async () => {
	const since = NOW - 3_600_000;
	const at = (oldest: number) =>
		Array.from({ length: 2000 }, (_, index) =>
			fill({ tid: index + 1, coin: index === 0 ? "BTC" : "ETH", time: index === 0 ? oldest : since + 1 + index }),
		);
	for (const [oldest, truncated] of [
		[since, true],
		[since - 1, false],
	] as const) {
		const session = await connect({ routes: { userFills: () => at(oldest) } });
		const { structured } = await callOk(session, "get_history", {
			account: ACCOUNT,
			type: "fills",
			market: "perp:BTC",
			since: new Date(since).toISOString(),
		});
		expect(structured).toMatchObject({ nextCursor: null, truncated });
		await session.close();
	}
});

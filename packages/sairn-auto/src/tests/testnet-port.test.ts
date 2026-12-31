import { ExchangeClient } from "@nktkas/hyperliquid";
import type { OrderStatusResponse } from "@nktkas/hyperliquid/api/info";
import type { OrderStatus } from "@sairn/hl-core/order-status";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { SpotIocOrder } from "../exchange-port.ts";
import { NoAnswerError, type Post } from "../hyperliquid/http.ts";
import { TestnetPort } from "../hyperliquid/testnet-port.ts";
import { ManualClock } from "../testing/manual-clock.ts";
import { ACCOUNT, START } from "./harness.ts";

const WALLET = privateKeyToAccount(`0x${"1".repeat(64)}`);
const AGENT = WALLET.address.toLowerCase();
const CLOID = `0x53410200${"a".repeat(24)}`;
const ORDER: SpotIocOrder = {
	agent: AGENT,
	cloid: CLOID,
	assetId: 11_035,
	side: "buy",
	size: "1.5",
	limitPrice: "25.123",
	sentAt: START,
	expiresAfter: START + 15_000,
};
const signal = new AbortController().signal;

interface Asked {
	path: string;
	body: Record<string, unknown>;
}

/** A port whose questions are answered from a table, by their type; `exchange` answers the orders. */
function portWith(answers: Record<string, unknown>) {
	const asked: Asked[] = [];
	const clock = new ManualClock(START);
	const post: Post = async (path, body) => {
		const request = body as Record<string, unknown>;
		asked.push({ path, body: request });
		const answer = answers[path === "/info" ? String(request.type) : "exchange"];
		if (answer instanceof Error) throw answer;
		if (answer === undefined) throw new Error(`unexpected: ${JSON.stringify(request)}`);
		return answer;
	};
	const findWallet = (agent: string) => (agent === AGENT ? WALLET : null);
	return { port: new TestnetPort({ post, findWallet, clock }), asked, clock };
}

function placed(exchange: unknown, order = ORDER) {
	return portWith({ exchange }).port.placeSpotIoc(order, signal);
}

function answered(...statuses: unknown[]) {
	return { status: "ok", response: { type: "order", data: { statuses } } };
}

const FILLED = { totalSz: "1.5", avgPx: "25.1", oid: 77 };

describe("an order on testnet", () => {
	it("is signed and sent exactly as the SDK does it, for both sides", async () => {
		for (const side of ["buy", "sell"] as const) {
			const { port, asked } = portWith({ exchange: answered({ filled: FILLED }) });
			await port.placeSpotIoc({ ...ORDER, side }, signal);
			const sent: unknown[] = [];
			const transport = {
				isTestnet: true,
				async request(_: string, payload: unknown) {
					sent.push(payload);
					return answered({ filled: FILLED });
				},
			};
			const client = new ExchangeClient({ transport: transport as never, wallet: WALLET, nonceManager: () => START });
			const limit = { limit: { tif: "Ioc" } } as const;
			const order = {
				a: 11_035,
				b: side === "buy",
				p: "25.123",
				s: "1.5",
				r: false,
				t: limit,
				c: CLOID as `0x${string}`,
			};
			await client.order({ orders: [order], grouping: "na" }, { expiresAfter: ORDER.expiresAfter });
			expect(asked).toEqual([{ path: "/exchange", body: sent[0] }]);
		}
	});

	it("takes the time it was judged at as its nonce", async () => {
		const { port, asked } = portWith({ exchange: answered({ filled: FILLED }) });
		for (const sentAt of [START, START + 5_000]) await port.placeSpotIoc({ ...ORDER, sentAt }, signal);
		expect(asked.map(({ body }) => body.nonce)).toEqual([START, START + 5_000]);
	});

	it("is not sent without the key that the authorization names", async () => {
		const { port, asked } = portWith({ exchange: answered({ filled: FILLED }) });
		const answer = await port.placeSpotIoc({ ...ORDER, agent: ACCOUNT }, signal);
		expect(answer).toEqual({ kind: "not-sent", reason: "no signature" });
		expect(asked).toEqual([]);
		const findWallet = () => {
			throw new Error("the key file is damaged");
		};
		const broken = new TestnetPort({ post: async () => answered({ filled: FILLED }), findWallet });
		expect(await broken.placeSpotIoc(ORDER, signal)).toEqual({ kind: "not-sent", reason: "no signature" });
	});

	it("is filled only when the answer says so about this order alone", async () => {
		const fill = { kind: "filled", oid: 77, filledSize: "1.5", averagePrice: "25.1" };
		expect(await placed(answered({ filled: FILLED }))).toEqual(fill);
		expect(await placed(answered({ filled: { ...FILLED, cloid: CLOID } }))).toEqual(fill);
		const others = [
			answered({ filled: { ...FILLED, cloid: `0x53410200${"b".repeat(24)}` } }),
			answered({ filled: FILLED }, { filled: FILLED }),
			answered({ error: " " }),
			answered({ error: "" }),
			answered({ filled: FILLED, error: "both" }),
			answered({ error: "both", filled: FILLED }),
			answered({ resting: { oid: 77 } }),
			answered("waitingForFill"),
			answered(),
			{ status: "ok", response: { type: "default" } },
			{ status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } },
			{ status: "maybe", response: { type: "order", data: { statuses: [{ filled: FILLED }] } } },
			answered({ filled: { ...FILLED, totalSz: 1.5 } }),
			answered({ filled: { ...FILLED, avgPx: "much" } }),
			answered({ filled: { ...FILLED, oid: "77" } }),
			null,
			"ok",
			[],
			{},
		];
		for (const answer of others) expect(await placed(answer)).toMatchObject({ kind: "unknown" });
	});

	it("is rejected when its own status says so, or the whole request was turned down beforehand", async () => {
		const reason = "Order could not immediately match against any resting orders. asset=11035";
		expect(await placed(answered({ error: reason }))).toEqual({ kind: "rejected", reason });
		const refused = (response: unknown) => placed({ status: "err", response });
		expect(await refused(`User or API Wallet ${AGENT} does not exist.`)).toEqual({
			kind: "rejected",
			reason: "User or API Wallet 0x… does not exist.",
		});
		expect(await refused(`Must deposit before performing actions. User: ${ACCOUNT}`)).toMatchObject({
			kind: "rejected",
		});
		const unclear = ["Invalid nonce: duplicate nonce 1", "Something User or API Wallet does not exist.", "", 7, null];
		for (const text of unclear) expect(await refused(text)).toMatchObject({ kind: "unknown" });
	});

	it("may have been executed when the connection failed, unless none was made", async () => {
		expect(await placed(new NoAnswerError("ECONNRESET"))).toEqual({ kind: "unknown", reason: "ECONNRESET" });
		expect(await placed(new NoAnswerError("ENOTFOUND", true))).toEqual({ kind: "not-sent", reason: "ENOTFOUND" });
	});
});

describe("looking an order up", () => {
	const record = {
		coin: "@1035",
		side: "B",
		limitPx: "25.123",
		sz: "0.5",
		oid: 77,
		origSz: "1.5",
		tif: "Ioc",
		triggerCondition: "N/A",
		triggerPx: "0.0",
		isTrigger: false,
		isPositionTpsl: false,
		reduceOnly: false,
		children: [],
		orderType: "Limit",
		cloid: CLOID,
	};
	const lookUp = (order: unknown, status: unknown = "filled") => {
		const orderStatus = { status: "order", order: { order, status, statusTimestamp: START } };
		return portWith({ orderStatus }).port.findOrder(ACCOUNT, CLOID, signal);
	};

	it("asks for the order ID and reads what was filled from what is left", async () => {
		const { port, asked } = portWith({ orderStatus: { status: "unknownOid" } });
		expect(await port.findOrder(ACCOUNT, CLOID, signal)).toEqual({ kind: "absent" });
		expect(asked).toEqual([{ path: "/info", body: { type: "orderStatus", user: ACCOUNT, oid: CLOID } }]);
		expect(await lookUp(record)).toEqual({
			kind: "found",
			order: {
				oid: 77,
				coin: "@1035",
				side: "buy",
				limitPrice: "25.123",
				originalSize: "1.5",
				state: "filled",
				filledSize: "1",
				averagePrice: null,
			},
		});
		expect(await lookUp({ ...record, side: "A", sz: "2" })).toMatchObject({
			order: { side: "sell", filledSize: null },
		});
	});

	it("tells the final states apart and calls the ones it does not know `other`", async () => {
		type ProcessingStatus = Extract<OrderStatusResponse, { status: "order" }>["order"]["status"];
		expectTypeOf<OrderStatus>().toEqualTypeOf<ProcessingStatus>();
		const states = {
			filled: "filled",
			open: "open",
			canceled: "canceled",
			selfTradeCanceled: "canceled",
			scheduledCancel: "canceled",
			internalCancel: "canceled",
			rejected: "rejected",
			iocCancelRejected: "rejected",
			insufficientSpotBalanceRejected: "rejected",
			triggered: "other",
			somethingNew: "other",
			somethingNewRejected: "other",
			somethingNewCanceled: "other",
		};
		for (const [status, state] of Object.entries(states)) {
			expect(await lookUp(record, status)).toMatchObject({ order: { state } });
		}
	});

	it.each(["filled", "rejected", "canceled"])("does not close an impossible %s record", async (state) => {
		for (const change of [
			{ sz: "2" },
			{ sz: "-0.5" },
			{ tif: "Gtc" },
			{ tif: undefined },
			{ isTrigger: true },
			{ triggerCondition: "Price above 25" },
			{ triggerPx: "1" },
			{ triggerPx: undefined },
			{ reduceOnly: true },
			{ isPositionTpsl: true },
			{ children: [{}] },
			{ orderType: "Stop Market" },
		]) {
			expect(await lookUp({ ...record, ...change }, state)).toMatchObject({ order: { state: "other" } });
		}
	});

	it("fails on another order and on anything it cannot read", async () => {
		await expect(lookUp({ ...record, cloid: `0x53410200${"b".repeat(24)}` })).rejects.toThrow("another order");
		await expect(lookUp({ ...record, cloid: null })).rejects.toThrow("another order");
		await expect(lookUp({ ...record, side: "C" })).rejects.toThrow();
		await expect(lookUp({ ...record, sz: 1 })).rejects.toThrow();
		await expect(lookUp(record, null)).rejects.toThrow();
		const found = { order: record, status: "filled" };
		for (const orderStatus of [
			null,
			{},
			{ status: "order" },
			{ status: "found", order: found },
			{ status: "unknownOid", order: found },
		]) {
			await expect(portWith({ orderStatus }).port.findOrder(ACCOUNT, CLOID, signal)).rejects.toThrow();
		}
	});
});

describe("how much is asked", () => {
	it("is counted for every question, every order and every fill that comes back", async () => {
		const answers = {
			subAccounts: null,
			leadingVaults: [],
			userVaultEquities: [],
			delegatorSummary: { delegated: "0", undelegated: "0", totalPendingWithdrawal: "0" },
			borrowLendUserState: { tokenToState: [] },
			clearinghouseState: { assetPositions: [] },
			openOrders: [],
			userFillsByTime: Array.from({ length: 200 }, (_, tid) => ({
				oid: 1,
				tid,
				coin: "@1",
				side: "B",
				sz: "1",
				px: "1",
				time: 1,
			})),
			exchange: answered({ filled: FILLED }),
		};
		const { port } = portWith(answers);
		for (let index = 0; index < 5; index += 1) await port.readHoldings(ACCOUNT, signal);
		for (let index = 0; index < 80; index += 1) await port.placeSpotIoc(ORDER, signal);
		expect(port.waitForCapacity()).toBe(0);
		await port.placeSpotIoc(ORDER, signal);
		expect(port.waitForCapacity()).toBe(60_000);
		const other = portWith(answers).port;
		for (let index = 0; index < 11; index += 1) await other.readActivity(ACCOUNT, 0, signal);
		for (let index = 0; index < 40; index += 1) await other.placeSpotIoc(ORDER, signal);
		expect(other.waitForCapacity()).toBe(0);
		await other.placeSpotIoc(ORDER, signal);
		expect(other.waitForCapacity()).toBe(60_000);
	});
});

describe("reading the market and the account", () => {
	it("reads the exchange's time", async () => {
		expect(await portWith({ exchangeStatus: { time: 5, specialStatuses: null } }).port.readTime(signal)).toBe(5);
		await expect(portWith({ exchangeStatus: { time: "5" } }).port.readTime(signal)).rejects.toThrow();
	});

	it("keeps a cancelled market list out of the cache even when it still arrives", async () => {
		const answers = { spotMeta: { tokens: [], universe: [] } };
		const { port, asked } = portWith(answers);
		const old = new AbortController();
		const pending = port.readSpotMeta(old.signal);
		old.abort();
		await expect(pending).rejects.toThrow();
		answers.spotMeta = { tokens: [], universe: [] };
		expect(await port.readSpotMeta(signal)).toBe(answers.spotMeta);
		expect(asked).toHaveLength(2);
	});

	it("asks for the list of markets again only after ten minutes", async () => {
		const spotMeta = { tokens: [], universe: [] };
		const { port, asked, clock } = portWith({ spotMeta });
		await port.readSpotMeta(signal);
		clock.advance(10 * 60_000);
		expect(await port.readSpotMeta(signal)).toBe(spotMeta);
		expect(asked).toHaveLength(1);
		clock.advance(1);
		await port.readSpotMeta(signal);
		expect(asked).toHaveLength(2);
		await expect(portWith({ spotMeta: { tokens: [] } }).port.readSpotMeta(signal)).rejects.toThrow();
	});

	it("takes the best prices from the book and the mark from the market list", async () => {
		const spotMetaAndAssetCtxs = [
			{},
			[
				{ coin: "@1", markPx: "1" },
				{ coin: "@1035", markPx: "25" },
			],
		];
		const levels = [[{ px: "24.9", sz: "1", n: 1 }, { px: "24.8" }], []];
		const l2Book = { coin: "@1035", time: 9, levels };
		const { port, asked } = portWith({ spotMetaAndAssetCtxs, l2Book });
		expect(await port.readMarkets(["@1035"], signal)).toEqual([
			{ time: 9, mark: "25", bestBid: "24.9", bestAsk: null },
		]);
		expect(asked.map(({ body }) => body)).toEqual([
			{ type: "spotMetaAndAssetCtxs" },
			{ type: "l2Book", coin: "@1035" },
		]);
		const broken = [
			{ spotMetaAndAssetCtxs: [{}, []], l2Book },
			{ spotMetaAndAssetCtxs, l2Book: { ...l2Book, coin: "@1" } },
			{ spotMetaAndAssetCtxs, l2Book: { ...l2Book, levels: [[]] } },
			{ spotMetaAndAssetCtxs, l2Book: null },
			{ spotMetaAndAssetCtxs: [{}, [{ coin: "@1035", markPx: null }]], l2Book },
		];
		for (const answers of broken) {
			await expect(portWith(answers).port.readMarkets(["@1035"], signal)).rejects.toThrow();
		}
	});

	it("rejects ambiguous marks and invalid top levels before they can set the price band", async () => {
		const mark = { coin: "@1035", markPx: "25" };
		const best = { px: "24.9", sz: "1", n: 1 };
		const read = (marks: unknown[], bid: unknown, extra: unknown[] = []) => {
			const l2Book = { coin: mark.coin, time: 9, levels: [[bid], [], ...extra] };
			return portWith({ spotMetaAndAssetCtxs: [{}, marks], l2Book }).port.readMarkets([mark.coin], signal);
		};
		await expect(read([mark, { ...mark, markPx: "30" }], best)).rejects.toThrow();
		await expect(read([mark], best, [[]])).rejects.toThrow();
		for (const change of [{ sz: "0" }, { n: 0 }, { n: undefined }, { px: "-1" }]) {
			await expect(read([mark], { ...best, ...change })).rejects.toThrow();
		}
	});

	it("reads the balances of tokens and leaves out what is none", async () => {
		const usdc = { coin: "USDC", token: 0, total: "10.5", hold: "1", entryNtl: "0" };
		const outcomes = ["+1230", "o1230"].map((coin) => ({ coin, total: "3", hold: "0", entryNtl: "1" }));
		const read = (...balances: unknown[]) => {
			return portWith({ spotClearinghouseState: { balances } }).port.readBalances(ACCOUNT, signal);
		};
		expect(await read(usdc, ...outcomes)).toEqual([{ token: 0, total: "10.5", hold: "1" }]);
		for (const coin of ["USDC", "+", "o12x", "@107"])
			await expect(read({ ...usdc, coin, token: undefined })).rejects.toThrow();
	});

	const legalCheck = { acceptedTerms: true, userAllowed: true, restrictions: "o" };
	const standingOf = (change: object) => {
		const userRateLimit = { cumVlm: "0", nRequestsUsed: 30, nRequestsCap: 10_000, nRequestsSurplus: 0 };
		const answers = { userAbstraction: "disabled", userRateLimit, legalCheck: { ...legalCheck, ...change } };
		return portWith(answers).port.readStanding(ACCOUNT, signal);
	};

	it("reads the mode, how many requests are left and whether the terms allow what the terminal allows", async () => {
		const allowed = { mode: "disabled", requestBudget: 9_970, legalAllowed: true };
		for (const restrictions of ["n", "o", "u"]) expect(await standingOf({ restrictions })).toEqual(allowed);
		const denied = [{ restrictions: "a" }, { restrictions: "new" }, { acceptedTerms: false }, { userAllowed: false }];
		for (const change of denied) expect(await standingOf(change)).toEqual({ ...allowed, legalAllowed: false });
		await expect(standingOf({ userAllowed: "yes" })).rejects.toThrow();
	});

	const named = { address: WALLET.address, name: "sairn-ai", validUntil: 99 };
	const own = { role: "agent", data: { user: ACCOUNT.toUpperCase().replace("0X", "0x") } };
	const permitted = { extraAgents: [named], userRole: own };

	it("knows an agent's end only when the account lists it and it belongs to the account", async () => {
		const endOf = (change: object) => portWith({ ...permitted, ...change }).port.readAgentEnd(ACCOUNT, AGENT, signal);
		expect(await endOf({})).toBe(99);
		const others = [{ role: "missing" }, { role: "agent", data: { user: WALLET.address } }, { role: "user" }];
		for (const userRole of others) expect(await endOf({ userRole })).toBeNull();
		expect(await endOf({ extraAgents: [] })).toBeNull();
		await expect(endOf({ extraAgents: [{ ...named, validUntil: null }] })).rejects.toThrow();
	});

	it("never accepts conflicting expiry records for the same agent", async () => {
		const { port } = portWith({ ...permitted, extraAgents: [named, { ...named, address: AGENT, validUntil: 1 }] });
		await expect(port.readAgentEnd(ACCOUNT, AGENT, signal)).rejects.toThrow();
		await expect(port.readApproval(ACCOUNT, AGENT, signal)).rejects.toThrow();
	});

	it("verifies ownership on every buy and only checks the listed expiry for a sell", async () => {
		const { port, asked } = portWith(permitted);
		expect(await port.readAgentEnd(ACCOUNT, AGENT, signal, "verify")).toBe(99);
		expect(await port.readAgentEnd(ACCOUNT, AGENT, signal, "verify")).toBe(99);
		expect(await port.readAgentEnd(AGENT, AGENT, signal, "verify")).toBeNull();
		expect(await port.readAgentEnd(ACCOUNT, AGENT, signal, "expiry")).toBe(99);
		const types = asked.map(({ body }) => body.type);
		expect(types.filter((type) => type === "userRole")).toHaveLength(3);
		expect(types.filter((type) => type === "extraAgents")).toHaveLength(4);
	});

	it("tells whose agent it is, whether it is listed and which others are, for a person who authorizes it", async () => {
		const approvalOf = (change: object) => {
			return portWith({ ...permitted, ...change }).port.readApproval(ACCOUNT, AGENT, signal);
		};
		const approved = { owner: ACCOUNT, isListed: true, validUntil: 99, otherAgents: [] };
		expect(await approvalOf({})).toEqual(approved);
		const other = { address: `0x${"AB".repeat(20)}`, name: "bot", validUntil: 5 };
		const revoked = { ...other, address: `0x${"0".repeat(40)}` };
		expect(await approvalOf({ extraAgents: [other, named, revoked] })).toEqual({
			...approved,
			otherAgents: [{ name: "bot", address: `0x${"ab".repeat(20)}` }],
		});
		expect(await approvalOf({ extraAgents: [{ ...named, validUntil: null }] })).toEqual({
			...approved,
			validUntil: null,
		});
		const unlisted = { isListed: false, validUntil: null };
		expect(await approvalOf({ extraAgents: [] })).toEqual({ ...approved, ...unlisted });
		const userRole = { role: "missing" };
		expect(await approvalOf({ extraAgents: [], userRole })).toEqual({ ...approved, ...unlisted, owner: null });
		const elsewhere = { role: "agent", data: { user: other.address } };
		expect(await approvalOf({ extraAgents: [], userRole: elsewhere })).toMatchObject({ owner: `0x${"ab".repeat(20)}` });
	});

	it("reads open orders and fills, and leaves out what the exchange converted itself", async () => {
		const fill = { oid: 4, tid: 1, cloid: CLOID, coin: "@1035", side: "B", sz: "2", px: "25", time: 7, dir: "Buy" };
		const external = { ...fill, tid: 2, cloid: undefined, side: "A", dir: "Sell" };
		const dust = { ...external, dir: "Spot Dust Conversion" };
		const { port, asked } = portWith({ openOrders: [{}, {}], userFillsByTime: [fill, external, dust] });
		const known = { oid: 4, coin: "@1035", size: "2", price: "25", time: 7 };
		expect(await port.readActivity(ACCOUNT, 5, signal)).toEqual({
			openOrders: 2,
			fills: [
				{ ...known, tid: 1, cloid: CLOID, side: "buy" },
				{ ...known, tid: 2, cloid: null, side: "sell" },
			],
		});
		expect(asked[1].body).toEqual({ type: "userFillsByTime", user: ACCOUNT, startTime: 5 });
		const read = (fills: unknown[]) => {
			return portWith({ openOrders: [], userFillsByTime: fills }).port.readActivity(ACCOUNT, 5, signal);
		};
		expect((await read(Array.from({ length: 1_999 }, (_, tid) => ({ ...fill, tid })))).fills).toHaveLength(1_999);
		await expect(read(new Array(2_000).fill(fill))).rejects.toThrow("complete list");
		await expect(read([{ ...fill, side: "C" }])).rejects.toThrow();
	});

	it("does not admit contradictory or incomplete activity as credit against the daily limit", async () => {
		const fill = { oid: 11, tid: 20, cloid: CLOID, coin: "@1035", side: "B", sz: "2", px: "25", time: 7, dir: "Buy" };
		const read = (...fills: unknown[]) =>
			portWith({ openOrders: [], userFillsByTime: fills }).port.readActivity(ACCOUNT, 5, signal);
		const invalid = [
			{ sz: "-2" },
			{ px: "-25" },
			{ sz: "0" },
			{ px: "0" },
			{ time: 4 },
			{ oid: -1 },
			{ oid: undefined },
			{ tid: -1 },
			{ tid: undefined },
			{ cloid: "wrong" },
			{ coin: "" },
		];
		for (const change of invalid) await expect(read({ ...fill, ...change })).rejects.toThrow();
		await expect(read(fill, fill)).rejects.toThrow();
		expect((await read(fill, { ...fill, tid: 21 })).fills).toHaveLength(2);
	});

	it("reserves the longest list until it knows the length and only for the original minute", async () => {
		const { port, clock } = portWith({ openOrders: [], userFillsByTime: [] });
		// Twelve empty lists and their open orders cost 480. The next pair may cost another 140.
		for (let i = 0; i < 12; i++) await port.readActivity(ACCOUNT, 5, signal);
		expect(port.waitForCapacity()).toBe(0);
		const pending = port.readActivity(ACCOUNT, 5, signal);
		expect(port.waitForCapacity()).toBe(60_000);
		clock.advance(1_000);
		await pending;
		expect(port.waitForCapacity()).toBe(0);
	});

	it.each([new Error("response lost"), null])("keeps the full allowance for a missing list (%s)", async (answer) => {
		const { port, clock } = portWith({ openOrders: [], userFillsByTime: answer });
		for (let i = 0; i < 5; i++) await expect(port.readActivity(ACCOUNT, 5, signal)).rejects.toThrow();
		expect(port.waitForCapacity()).toBe(60_000);
		clock.advance(59_999);
		expect(port.waitForCapacity()).toBe(1);
		clock.advance(1);
		expect(port.waitForCapacity()).toBe(0);
	});

	it("counts a list of fills also when the question beside it fails", async () => {
		const fills = new Array(1_999).fill({});
		const { port } = portWith({ openOrders: "broken", userFillsByTime: fills });
		// Without the 100 for the fills it would take 15 of them, at 40 each, to come above 590.
		for (let count = 0; count < 5; count += 1) {
			expect(port.waitForCapacity()).toBe(0);
			await expect(port.readActivity(ACCOUNT, 5, signal)).rejects.toThrow();
		}
		expect(port.waitForCapacity()).toBeGreaterThan(0);
	});

	it("names everything the account has besides spot coins", async () => {
		const empty = {
			subAccounts: null,
			leadingVaults: [],
			userVaultEquities: [],
			delegatorSummary: { delegated: "0.0", undelegated: "0.0", totalPendingWithdrawal: "0.0", nPendingWithdrawals: 0 },
			borrowLendUserState: { tokenToState: [[0, { borrow: { value: "0.0" }, supply: { value: "0.0" } }]] },
			clearinghouseState: { assetPositions: [] },
		};
		const holdingsOf = (change: object) => portWith({ ...empty, ...change }).port.readHoldings(ACCOUNT, signal);
		expect(await holdingsOf({})).toEqual([]);
		expect(await holdingsOf({ subAccounts: [] })).toEqual([]);
		expect(await holdingsOf({ subAccounts: [{}] })).toEqual(["sub-accounts"]);
		expect(await holdingsOf({ leadingVaults: [{}] })).toEqual(["led-vaults"]);
		expect(await holdingsOf({ userVaultEquities: [{}] })).toEqual(["vault-deposits"]);
		expect(await holdingsOf({ clearinghouseState: { assetPositions: [{}] } })).toEqual(["perp-positions"]);
		for (const name of ["delegated", "undelegated", "totalPendingWithdrawal"]) {
			expect(await holdingsOf({ delegatorSummary: { ...empty.delegatorSummary, [name]: "0.1" } })).toEqual(["staking"]);
		}
		for (const side of ["borrow", "supply"]) {
			const state = { borrow: { value: "0" }, supply: { value: "0" }, [side]: { value: "3" } };
			expect(await holdingsOf({ borrowLendUserState: { tokenToState: [[0, state]] } })).toEqual(["borrow-lend"]);
		}
		await expect(holdingsOf({ subAccounts: undefined })).rejects.toThrow();
	});
});

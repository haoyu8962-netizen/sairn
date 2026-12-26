import { chmodSync, readdirSync, writeFileSync } from "node:fs";
import { createAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { describe, expect, it } from "vitest";
import { describeStatus } from "../cli/text.ts";
import { NETWORK_GATES } from "../network-gate.ts";
import { observeStatus } from "../observer.ts";
import type { ExecutorStatus } from "../status.ts";
import { type PlaceFault, TOKEN } from "../testing/fake-exchange.ts";
import { ACCOUNT, agent, Bench, DAY, HOUR, resultOf, startBench, writeAll } from "./harness.ts";

const SECOND = 1_000;

describe("an ordinary order", () => {
	it("is in the journal before it is sent and its outcome after it", async () => {
		const bench = await startBench();
		let atSend: string[] = [];
		bench.exchange.onPlace = () => {
			atSend = bench.entryTypes;
		};
		const answer = await bench.buy("100");
		expect(atSend).toEqual(["genesis", "authorized", "sending"]);
		expect(bench.entryTypes).toEqual(["genesis", "authorized", "sending", "executed"]);
		expect(answer).toMatchObject({
			kind: "order",
			isRepeat: false,
			isRecorded: true,
			order: { state: "executed", size: "0.00104", limitPrice: "95950", filledSize: "0.00104", averagePrice: "95000" },
		});
	});

	it("sends what the journal says, with an expiry 15 seconds after the exchange's time", async () => {
		const bench = await startBench();
		bench.exchange.timeOffset = 700;
		await bench.buy("100");
		const { agent: signer, ...request } = bench.exchange.orders[0].request;
		expect(signer).toBe(agent(1));
		const sending = bench.entries.find(({ type }) => type === "sending")?.data;
		expect(sending).toMatchObject({
			...request,
			assetId: 11054,
			coin: "@1054",
			sizeDecimals: 5,
			mark: "95000",
			book: "95000",
		});
		expect(request.expiresAfter).toBe(bench.exchange.now() + 15 * SECOND);
		expect(request.cloid).toMatch(/^0x53410200[0-9a-f]{24}$/);
	});

	it("sells what the account holds", async () => {
		const bench = await startBench();
		expect(await bench.sell("0.4")).toMatchObject({ order: { state: "executed", side: "sell", limitPrice: "92150" } });
		expect(bench.exchange.balanceOf(TOKEN.BTC)).toBe("0.6");
	});

	it("reports a rejection and a partial fill as what they are", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "rejected";
		expect(await bench.buy()).toMatchObject({ order: { state: "rejected", reason: "Order rejected." } });
		bench.exchange.liquidity = "0.0005";
		expect(await bench.buy()).toMatchObject({ order: { state: "executed", size: "0.00104", filledSize: "0.0005" } });
	});
});

describe("one request ID is one order", () => {
	it("returns the outcome of a repeated request and sends nothing", async () => {
		const bench = await startBench();
		await bench.buy("100", { requestId: "x" });
		const reads = bench.exchange.reads.length;
		const again = await bench.buy("100.00", { requestId: "x" });
		expect(again).toMatchObject({ isRepeat: true, order: { state: "executed", filledSize: "0.00104" } });
		expect(bench.exchange.orders).toHaveLength(1);
		expect(bench.exchange.reads).toHaveLength(reads);
	});

	it("still knows it after a restart, also when it was rejected or stopped meanwhile", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "rejected";
		await bench.buy("100", { requestId: "x" });
		await bench.open();
		bench.executor.stop("ai", "");
		expect(await bench.buy("100", { requestId: "x" })).toMatchObject({ isRepeat: true, order: { state: "rejected" } });
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("refuses another order under a used ID", async () => {
		const bench = await startBench();
		await bench.buy("100", { requestId: "x" });
		for (const change of [{ notional: "101" }, { market: "spot:ETH/USDC" }, { limitPrice: "95000" }]) {
			expect(resultOf(await bench.buy("100", { requestId: "x", ...change }))).toBe("REQUEST_ID_REUSED");
		}
		expect(resultOf(await bench.sell("0.001", { requestId: "x" }))).toBe("REQUEST_ID_REUSED");
	});

	it("does not bind an ID to a request that never reached the journal", async () => {
		const bench = await startBench();
		expect(resultOf(await bench.buy("1200", { requestId: "x" }))).toBe("ORDER_LIMIT");
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("executed");
	});

	it("tries an order again that certainly was not sent, with the same order ID", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "not-sent";
		expect(await bench.buy("100", { requestId: "x" })).toMatchObject({
			refusal: { code: "NOT_SENT", detail: { reason: "port: no connection" } },
		});
		expect(resultOf(await bench.buy("101", { requestId: "x" }))).toBe("REQUEST_ID_REUSED");
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("executed");
		const sent = bench.entries.filter(({ type }) => type === "sending").map(({ data }) => data as { cloid: string });
		expect(sent).toMatchObject([{ attempt: 1 }, { attempt: 2 }]);
		expect(sent[0].cloid).toBe(sent[1].cloid);
	});

	it.each(["buy", "sell"] as const)("asks before it tries a %s again: it may have arrived after all", async (side) => {
		const bench = await startBench();
		const send = bench.exchange.placeSpotIoc.bind(bench.exchange);
		bench.exchange.placeSpotIoc = async (order, signal) => {
			await send(order, signal);
			return { kind: "not-sent", reason: "no connection" };
		};
		const amount = side === "buy" ? { notional: "100" } : { size: "0.001" };
		const answers = [await bench.submit({ requestId: "x", side, ...amount })];
		answers.push(await bench.submit({ requestId: "x", side, ...amount }));
		expect(answers.map(resultOf)).toEqual(["NOT_SENT", "DUPLICATE_ORDER"]);
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it.each(["testnet", "mainnet"] as const)(
		"on %s has the ID that network, account and request make",
		async (network) => {
			const bench = new Bench();
			Object.assign(bench.exchange, { network });
			await bench.open();
			await bench.authorize();
			const asked: string[] = [];
			bench.exchange.findOrder = async (_, cloid) => {
				asked.push(cloid);
				return { kind: "absent" };
			};
			await bench.buy("100", { requestId: "x" });
			expect(asked).toEqual([createAutoOrderId({ network, account: ACCOUNT, requestId: "x", orderIndex: 0 })]);
		},
	);

	it("stops when the exchange already has the order but the journal does not", async () => {
		const bench = await startBench();
		await bench.buy("100", { requestId: "x" });
		const other = await startBench();
		other.exchange.orders.push(...bench.exchange.orders);
		expect(resultOf(await other.buy("100", { requestId: "x" }))).toBe("DUPLICATE_ORDER");
		expect(other.exchange.orders).toHaveLength(1);
		expect(other.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "executor" } });
		expect(resultOf(await other.sell())).toBe("executed");
	});

	it("stops for an order it does not know, also when nothing else can be read", async () => {
		const bench = await startBench();
		await bench.buy("100", { requestId: "x" });
		const other = await startBench();
		other.exchange.orders.push(...bench.exchange.orders);
		for (const name of ["time", "spotMeta", "market", "balances", "permissions"] as const) {
			other.exchange.readFaults.set(name, "fails");
		}
		expect(resultOf(await other.buy("100", { requestId: "x" }))).toBe("DUPLICATE_ORDER");
		expect(other.executor.status().buying).toBe("stopped");
	});

	it("does not send an order twice because the exchange denies it and describes its fill in one answer", async () => {
		const bench = await startBench();
		const { placeSpotIoc, findOrder } = bench.exchange;
		let fill = {};
		bench.exchange.placeSpotIoc = async (...input) => {
			fill = await placeSpotIoc.apply(bench.exchange, input);
			return { kind: "not-sent", reason: "no connection" };
		};
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("NOT_SENT");
		bench.exchange.placeSpotIoc = placeSpotIoc;
		for (const answer of [{ ...fill, kind: "absent" }, { kind: "absent", order: null }, { kind: "found" }]) {
			bench.exchange.findOrder = async () => answer as never;
			expect(await bench.buy("100", { requestId: "x" })).toMatchObject({
				refusal: { code: "DATA_UNAVAILABLE", detail: { source: "order" } },
			});
		}
		expect(bench.exchange.orders).toHaveLength(1);
		expect(bench.executor.status().buying).toBe("allowed");
		bench.exchange.findOrder = findOrder;
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("DUPLICATE_ORDER");
	});

	it("sends nothing on an answer that is not a clear no", async () => {
		const bench = await startBench();
		for (const answer of [{}, { kind: "unknown" }, { kind: "absent", order: {} }, null]) {
			bench.exchange.findOrder = async () => answer as never;
			expect(resultOf(await bench.buy())).toBe("DATA_UNAVAILABLE");
			expect(resultOf(await bench.sell())).toBe("DATA_UNAVAILABLE");
		}
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("handles one order at a time", async () => {
		const bench = await startBench();
		const first = bench.buy("100", { requestId: "x" });
		const answers = await Promise.all([
			bench.executor.submit({ requestId: "x", market: "spot:BTC/USDC", side: "buy", notional: "100" }),
			bench.executor.submit({ requestId: "y", market: "spot:BTC/USDC", side: "sell", size: "0.001" }),
			bench.executor.authorize({ account: ACCOUNT, agent: agent(2) }),
			bench.executor.settleByHand({ requestId: "z", verdict: "executed", reason: "" }),
		]);
		expect(answers.map((answer) => answer.kind === "refused" && answer.refusal.code)).toEqual([
			"IN_PROGRESS",
			"BUSY",
			"BUSY",
			"BUSY",
		]);
		expect(resultOf(await first)).toBe("executed");
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("is already handling one when that order's first question is asked", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", { requestId: "lost" });
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		const inner: Promise<unknown>[] = [];
		bench.exchange.findOrder = (...args) => {
			bench.exchange.findOrder = findOrder;
			inner.push(
				bench.executor.submit({ requestId: "y", market: "spot:BTC/USDC", side: "buy", notional: "100" }).then(resultOf),
				bench.executor.close().then(() => bench.entryTypes.at(-1)),
			);
			return findOrder(...args);
		};
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("CLOSED");
		expect(await Promise.all(inner)).toEqual(["BUSY", "executed"]);
		expect(bench.exchange.orders).toHaveLength(1);
	});
});

describe("limits", () => {
	it("allows an order of exactly the limit and refuses a cent more", async () => {
		const bench = await startBench();
		bench.exchange.setPrice("@1054", "100");
		expect(resultOf(await bench.buy("1", { notional: undefined, size: "10", limitPrice: "100" }))).toBe("executed");
		const more = { notional: undefined, size: "10.0001", limitPrice: "100" };
		expect(resultOf(await bench.buy("1", more))).toBe("ORDER_LIMIT");
	});

	it("adds up the real cost of 24 hours and refuses what would exceed 3,000 USDC", async () => {
		const bench = await startBench();
		bench.exchange.setPrice("@1054", "100");
		const thousand = { notional: undefined, size: "10", limitPrice: "100" };
		for (let index = 0; index < 3; index += 1) expect(resultOf(await bench.buy("1", thousand))).toBe("executed");
		expect(bench.executor.status().usage).toMatchObject({ spentUsd: "3000", remainingUsd: "0" });
		expect(resultOf(await bench.buy("20"))).toBe("DAILY_LIMIT");
		await bench.open();
		expect(resultOf(await bench.buy("20"))).toBe("DAILY_LIMIT");
		bench.clock.advance(DAY - 30 * SECOND);
		expect(resultOf(await bench.buy("20"))).toBe("DAILY_LIMIT");
		bench.clock.advance(30 * SECOND);
		expect(resultOf(await bench.buy("20"))).toBe("executed");
	});

	it("is not reset by a new authorization or by moving this computer's clock", async () => {
		const bench = await startBench();
		for (let index = 0; index < 3; index += 1) await bench.buy("999");
		await bench.authorize(2);
		expect(resultOf(await bench.buy("500"))).toBe("DAILY_LIMIT");
		bench.clock.shiftWall(2 * DAY);
		bench.exchange.timeOffset = -2 * DAY;
		expect(resultOf(await bench.buy("500"))).toBe("DAILY_LIMIT");
	});

	it("is not reset by an exchange whose clock is a day ahead", async () => {
		const bench = await startBench();
		for (let index = 0; index < 3; index += 1) await bench.buy("999");
		bench.exchange.timeOffset = DAY + HOUR;
		expect(resultOf(await bench.buy("500"))).toBe("DAILY_LIMIT");
		expect(bench.executor.status().usage.orders).toBe(3);
	});

	it.each([-HOUR, HOUR, -2 * DAY, 2 * DAY])("is not reset by an exchange whose clock was %i ms off", async (offset) => {
		const bench = new Bench();
		await bench.open();
		bench.exchange.timeOffset = offset;
		await bench.authorize();
		for (let index = 0; index < 3; index += 1) await bench.buy("999");
		bench.exchange.timeOffset = 0;
		bench.clock.advance(DAY - 30 * SECOND);
		expect(resultOf(await bench.buy("500"))).toBe("DAILY_LIMIT");
	});

	it("shows the usage it goes by, whatever this computer's clock says", async () => {
		const bench = await startBench();
		await bench.buy("100");
		bench.clock.shiftWall(2 * DAY);
		bench.exchange.timeOffset = -2 * DAY;
		await bench.sell();
		expect(bench.executor.status().usage).toMatchObject({ spentUsd: "98.8", orders: 1, isEstimate: false });
	});

	it("shows an estimate when it does not know the exchange's time", async () => {
		const bench = await startBench();
		await bench.buy("100");
		bench.exchange.timeOffset = 2 * DAY;
		await bench.sell();
		bench.clock.shiftWall(-10 * SECOND);
		expect(bench.executor.status().usage).toMatchObject({ spentUsd: "98.8", isEstimate: true });
		await bench.open();
		expect(bench.executor.status().usage).toMatchObject({ spentUsd: "98.8", isEstimate: true });
	});

	it("counts sells neither as spending nor as a refund", async () => {
		const bench = await startBench();
		for (let index = 0; index < 3; index += 1) await bench.buy("990");
		await bench.sell("0.5");
		expect(resultOf(await bench.buy("100"))).toBe("DAILY_LIMIT");
		expect(resultOf(await bench.sell("0.5"))).toBe("executed");
	});

	it("waits five seconds between buys and tells for how long", async () => {
		const bench = await startBench();
		await bench.buy();
		const early = { requestId: "early", market: "spot:BTC/USDC", side: "buy", notional: "100" };
		bench.clock.advance(4_999);
		expect(await bench.executor.submit(early)).toMatchObject({ refusal: { code: "TOO_FREQUENT", retryAfterMs: 1 } });
		bench.clock.advance(1);
		expect(resultOf(await bench.executor.submit(early))).toBe("executed");
	});

	it("only buys the four markets and only at a price near both references", async () => {
		const bench = await startBench();
		expect(resultOf(await bench.buy("50", { market: "spot:PURR/USDC" }))).toBe("MARKET_NOT_ALLOWED");
		expect(resultOf(await bench.buy("50", { market: "perp:BTC" }))).toBe("MARKET_NOT_ALLOWED");
		expect(resultOf(await bench.buy("50", { limitPrice: "95951" }))).toBe("PRICE_OUT_OF_RANGE");
		expect(resultOf(await bench.sell("0.001", { limitPrice: "92149" }))).toBe("PRICE_OUT_OF_RANGE");
		for (const market of ["spot:BTC/USDC", "spot:ETH/USDC", "spot:SOL/USDC", "spot:HYPE/USDC"]) {
			expect(resultOf(await bench.buy("50", { market }))).toBe("executed");
		}
	});

	it("lets a sell ask for any higher price", async () => {
		const bench = await startBench();
		expect(resultOf(await bench.sell("0.001", { limitPrice: "1e40" }))).toBe("rejected");
	});

	it("does not spend or sell more than is free", async () => {
		const bench = await startBench();
		bench.exchange.balances.set(TOKEN.USDC, { total: "500", hold: "401" });
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0.75" });
		expect(resultOf(await bench.buy("100"))).toBe("INSUFFICIENT_BALANCE");
		expect(resultOf(await bench.sell("0.26"))).toBe("INSUFFICIENT_BALANCE");
		expect(resultOf(await bench.sell("0.25"))).toBe("executed");
	});
});

describe("lower limits in config.json", () => {
	const configure = (bench: Bench, settings: string) => writeFileSync(bench.paths.config, settings, { mode: 0o600 });

	it.each([
		["ORDER_LIMIT", { maxOrderUsd: "99" }],
		["DAILY_LIMIT", { maxDailyBuyUsd: "198" }],
		["TOO_FREQUENT", { maxDailyBuyOrders: 1 }],
		["TOO_FREQUENT", { maxDailyBuySends: 1 }],
		["MARKET_NOT_ALLOWED", { markets: ["spot:ETH/USDC"] }],
	])("%s: %o holds from the next buy on, without a restart, and never for a sell", async (code, settings) => {
		const bench = await startBench();
		expect(resultOf(await bench.buy("100"))).toBe("executed");
		configure(bench, JSON.stringify(settings));
		expect(resultOf(await bench.buy("100"))).toBe(code);
		expect(bench.exchange.orders).toHaveLength(1);
		expect(bench.executor.status().limits).toMatchObject(settings);
		expect(resultOf(await bench.sell("0.05"))).toBe("executed");
		configure(bench, "{}");
		expect(resultOf(await bench.buy("100"))).toBe("executed");
	});

	it("are the ones in the file when the order is judged, not when it was asked for", async () => {
		const bench = await startBench();
		const readBalances = bench.exchange.readBalances.bind(bench.exchange);
		bench.exchange.readBalances = (account, signal) => {
			configure(bench, '{"maxOrderUsd":"20"}');
			return readBalances(account, signal);
		};
		expect(resultOf(await bench.buy("100"))).toBe("ORDER_LIMIT");
	});

	it("stop buys, not sells, when they cannot be read", async () => {
		const bench = await startBench();
		configure(bench, '{"maxOrderUSD":"5"}');
		expect(await bench.buy()).toMatchObject({
			refusal: { code: "LIMITS_UNREADABLE", detail: { reason: "unknown-key: maxOrderUSD" } },
		});
		expect(() => bench.executor.status()).toThrow("maxOrderUSD");
		configure(bench, "{}");
		chmodSync(bench.paths.config, 0o644);
		expect(await bench.buy()).toMatchObject({ refusal: { detail: { reason: "UNSAFE_PATH" } } });
		expect(resultOf(await bench.sell())).toBe("executed");
	});
});

describe("the status", () => {
	it("shows the lower limits, what they leave, every open question and the last five orders, to anyone who asks", async () => {
		const bench = await startBench();
		for (let order = 0; order < 5; order += 1) await bench.buy();
		bench.exchange.placeFault = "request-lost";
		await bench.buy("100", { requestId: "lost" });
		bench.exchange.hidesOrders = true;
		for (let order = 0; order < 5; order += 1) await bench.sell();
		writeFileSync(bench.paths.config, '{"maxDailyBuyUsd":"300"}', { mode: 0o600 });
		for (const status of [bench.executor.status(), observeStatus(bench.directory, bench.clock.wallNow())]) {
			expect(status).toMatchObject({
				buying: "waiting-for-outcome",
				limits: { maxDailyBuyUsd: "300" },
				usage: { spentUsd: "593.788", remainingUsd: "0", orders: 6 },
				unresolved: [{ requestId: "lost" }],
				counts: { executed: 10, unknown: 1 },
			});
			expect(status?.recent.map(({ side }) => side)).toEqual(["sell", "sell", "sell", "sell", "sell"]);
			const text = describeStatus(status as ExecutorStatus, "/d");
			expect(text).toContainEqual(expect.stringMatching(/^结果不明：lost 买入/));
		}
	});

	it("is a copy: changing it changes nothing", async () => {
		const bench = await startBench();
		await bench.buy("100", { requestId: "x" });
		const status = bench.executor.status();
		const before = structuredClone(status);
		Object.assign(status.limits, { maxOrderUsd: "1000000" });
		Object.assign(status.recent[0], { state: "not-sent", filledSize: "0" });
		Object.assign(status.authorization ?? {}, { validUntil: 0 });
		expect(bench.executor.status()).toEqual(before);
		expect(await bench.buy("100", { requestId: "x" })).toMatchObject({ isRepeat: true, order: { state: "executed" } });
	});
});

describe("what a buy needs and a sell does not", () => {
	it.each([
		[
			"LEGAL_NOT_ALLOWED",
			(bench: Bench) => {
				bench.exchange.permissions.legalAllowed = false;
			},
		],
		[
			"NOT_AUTHORIZED",
			(bench: Bench) => {
				bench.exchange.permissions.agentValidUntil = null;
			},
		],
		[
			"AUTH_EXPIRING",
			(bench: Bench) => {
				bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 6 * SECOND + DAY;
			},
		],
		[
			"ACCOUNT_MODE",
			(bench: Bench) => {
				bench.exchange.mode = "unifiedAccount";
			},
		],
		[
			"ACCOUNT_MODE",
			(bench: Bench) => {
				bench.exchange.mode = "default";
			},
		],
		[
			"REQUEST_BUDGET",
			(bench: Bench) => {
				bench.exchange.requestBudget = 999;
			},
		],
		["DATA_UNAVAILABLE", (bench: Bench) => bench.exchange.readFaults.set("permissions", "fails")],
	])("%s", async (code, change) => {
		const bench = await startBench();
		change(bench);
		expect(resultOf(await bench.buy())).toBe(code);
		expect(bench.exchange.orders).toHaveLength(0);
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("still buys with exactly 1,000 requests left", async () => {
		const bench = await startBench();
		bench.exchange.requestBudget = 1_000;
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("sells a market that the local list no longer lets it buy", async () => {
		const bench = await startBench();
		writeFileSync(bench.paths.config, JSON.stringify({ markets: ["spot:ETH/USDC"] }), { mode: 0o600 });
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("MARKET_NOT_ALLOWED");
		expect(resultOf(await bench.sell())).toBe("executed");
	});
});

describe("the authorization's end", () => {
	it("allows buying until 24 hours before it, selling until it, and nothing after", async () => {
		const bench = new Bench();
		await bench.open();
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0" });
		await bench.authorize(1, 2 * DAY);
		bench.clock.advance(DAY - 6 * SECOND - 1);
		expect(resultOf(await bench.buy())).toBe("executed");
		bench.clock.advance(1);
		expect(resultOf(await bench.buy())).toBe("AUTH_EXPIRING");
		bench.clock.advance(DAY - 30 * SECOND);
		expect(resultOf(await bench.sell())).toBe("executed");
		bench.clock.advance(HOUR);
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
		expect(resultOf(await bench.buy())).toBe("AUTH_EXPIRED");
		expect(bench.executor.status()).toMatchObject({ buying: "expired", shouldRevoke: true });
	});

	it("counts the last 24 hours from the end that was recorded, not from a later one", async () => {
		const bench = new Bench();
		await bench.open();
		await bench.authorize(1, DAY);
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		expect(resultOf(await bench.buy())).toBe("AUTH_EXPIRING");
	});

	it("comes forward for good when the exchange lists an earlier one, for sells too", async () => {
		const bench = await startBench();
		const validUntil = bench.exchange.now() + HOUR;
		bench.exchange.permissions.agentValidUntil = validUntil;
		expect(resultOf(await bench.buy())).toBe("AUTH_EXPIRING");
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "expiring", authorization: { validUntil } });
		expect(resultOf(await bench.buy())).toBe("AUTH_EXPIRING");
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.entryTypes.filter((type) => type === "shortened")).toHaveLength(1);
		bench.clock.advance(HOUR);
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
	});

	it("comes forward also when only a sell is told so, which goes on without an answer", async () => {
		const bench = await startBench();
		bench.exchange.readFaults.set("permissions", "fails");
		expect(resultOf(await bench.sell())).toBe("executed");
		bench.exchange.readFaults.clear();
		const validUntil = bench.exchange.now() + HOUR;
		bench.exchange.permissions.agentValidUntil = validUntil;
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.executor.status()).toMatchObject({ buying: "expiring", authorization: { validUntil } });
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() - 1;
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
		bench.exchange.permissions.agentValidUntil = null;
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
		expect(bench.exchange.orders).toHaveLength(2);
	});

	it("ends selling here when a sell is told of an earlier one that cannot be recorded", async () => {
		const bench = await startBench();
		await bench.open({ fileOperations: { write: () => 0, sync: () => undefined } });
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + HOUR;
		expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it.each([0, -10, 10])("is checked again before signing, by the earlier end, exchange %i s ahead", async (ahead) => {
		const bench = new Bench();
		bench.exchange.timeOffset = ahead * SECOND;
		let delay = 0;
		await bench.open({
			fileOperations: {
				write: writeAll,
				sync: () => bench.clock.advance(delay),
			},
		});
		await bench.authorize();
		const now = Math.max(bench.exchange.now(), bench.clock.wallNow());
		bench.exchange.permissions.agentValidUntil = now + 6 * SECOND + DAY + 800;
		delay = 500;
		expect(await bench.buy()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "expired" } } });
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it.each(["time", "spotMeta", "market", "balances", "standing", "activity"] as const)(
		"comes forward also when the buy that is told so fails for want of %s",
		async (name) => {
			const bench = await startBench();
			bench.exchange.permissions.agentValidUntil = bench.exchange.now() + HOUR;
			bench.exchange.readFaults.set(name, "fails");
			expect(resultOf(await bench.buy())).toBe("DATA_UNAVAILABLE");
			expect(bench.entryTypes).toEqual(["genesis", "authorized", "shortened"]);
			bench.exchange.readFaults.clear();
			bench.clock.advance(HOUR);
			expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
		},
	);

	it("sends nothing when an earlier one cannot be recorded, and the next executor asks for it again", async () => {
		const bench = await startBench();
		const refused: string[] = [];
		await bench.open({
			fileOperations: {
				write(descriptor, bytes) {
					const line = Buffer.from(bytes).toString();
					if (!line.includes('"type":"shortened"')) return writeAll(descriptor, bytes);
					refused.push(line);
					return 0;
				},
				sync: () => undefined,
			},
		});
		const validUntil = bench.exchange.now() + 10 * DAY;
		bench.exchange.permissions.agentValidUntil = validUntil;
		expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
		expect(refused).toHaveLength(1);
		expect(bench.exchange.orders).toHaveLength(0);
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", authorization: { validUntil } });
		bench.clock.advance(10 * DAY);
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
	});

	it("ends buying when an earlier one cannot be recorded, even if the exchange takes it back later", async () => {
		const bench = await startBench();
		await bench.open({ fileOperations: { write: () => 0, sync: () => undefined } });
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 10 * DAY;
		expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("stays what was recorded when the exchange does not answer an executor that opens", async () => {
		const bench = await startBench();
		const { authorization } = bench.executor.status();
		bench.exchange.readFaults.set("permissions", "fails");
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", authorization });
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("is waited for no longer than two seconds when an executor opens and when it sells", async () => {
		const bench = await startBench();
		bench.exchange.readFaults.set("permissions", "silent");
		const opening = bench.open();
		for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
		bench.clock.advance(2 * SECOND);
		await opening;
		const selling = bench.sell();
		for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
		bench.clock.advance(2 * SECOND);
		expect(resultOf(await selling)).toBe("executed");
	});

	it.each([Number.NaN, undefined, -1, 0, 1.5, "1"])("is not taken from an answer like %s", async (value) => {
		const bench = await startBench();
		Object.assign(bench.exchange.permissions, { agentValidUntil: value });
		expect(await bench.buy()).toMatchObject({
			refusal: { code: "DATA_UNAVAILABLE", detail: { source: "permissions" } },
		});
		expect(bench.entryTypes).toEqual(["genesis", "authorized"]);
	});

	it("counts the last 24 hours on the clock that is ahead", async () => {
		for (const [offset, code] of [
			[-10_000, "AUTH_EXPIRING"],
			[-5_000, "executed"],
		] as const) {
			const bench = new Bench();
			await bench.open();
			bench.exchange.timeOffset = offset;
			await bench.authorize(1, DAY + 15 * SECOND);
			expect(resultOf(await bench.buy())).toBe(code);
		}
	});

	it("never lets an action live longer than the authorization", async () => {
		const bench = new Bench();
		await bench.open();
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0" });
		await bench.authorize(1, HOUR);
		const validUntil = bench.exchange.now() + HOUR;
		bench.clock.advance(HOUR - 6 * SECOND - 10 * SECOND);
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.exchange.orders[0].request.expiresAfter).toBe(validUntil);
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "too-late" } } });
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("ends by whichever clock gets there first", async () => {
		const bench = await startBench();
		bench.clock.shiftWall(31 * DAY);
		bench.exchange.timeOffset = -31 * DAY;
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
		const other = await startBench();
		other.exchange.timeOffset = 31 * DAY;
		expect(resultOf(await other.sell())).toBe("AUTH_EXPIRED");
	});
});

describe("answers that cannot be relied on", () => {
	it.each(["time", "spotMeta", "market", "balances", "order"] as const)("refuses without %s", async (name) => {
		const bench = await startBench();
		bench.exchange.readFaults.set(name, "fails");
		expect(resultOf(await bench.sell())).toBe("DATA_UNAVAILABLE");
		expect(resultOf(await bench.buy())).toBe("DATA_UNAVAILABLE");
		expect(bench.entryTypes).toEqual(["genesis", "authorized"]);
	});

	const asOrder = { requestId: "lost", verdict: "executed", reason: "" } as const;
	it.each<[string, "order" | "permissions", PlaceFault | null, (bench: Bench) => Promise<unknown>]>([
		["an order's ID", "order", null, (bench) => bench.sell()],
		["the permissions of a buy", "permissions", null, (bench) => bench.buy()],
		["the end of a new authorization", "permissions", null, (bench) => bench.authorize(2)],
		["an order that a person settles", "order", "request-lost", (bench) => bench.executor.settleByHand(asOrder)],
	])("waits five seconds for %s and no longer", async (_, name, fault, ask) => {
		const bench = await startBench();
		bench.exchange.placeFault = fault;
		if (fault) await bench.buy("100", { requestId: "lost" });
		bench.exchange.readFaults.set(name, "silent");
		let answer: unknown = null;
		const asking = ask(bench).then((given) => {
			answer = given;
		});
		const turn = async () => {
			for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
		};
		await turn();
		bench.clock.advance(4_999);
		await turn();
		expect(answer).toBeNull();
		bench.clock.advance(1);
		await asking;
		expect(answer).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: name } } });
	});

	it("does not go on with an older time when the new one cannot be used", async () => {
		const bench = await startBench();
		const readTime = bench.exchange.readTime.bind(bench.exchange);
		bench.exchange.readTime = async () => Number.NaN;
		expect(await bench.sell()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: "time" } } });
		bench.exchange.readTime = (signal) => {
			bench.clock.advance(2_001);
			return readTime(signal);
		};
		expect(await bench.sell()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: "time" } } });
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it.each<[string, (exchange: Bench["exchange"]) => void]>([
		["no book", (exchange) => Object.assign(exchange, { readMarkets: async () => null })],
		["no account", (exchange) => Object.assign(exchange, { readBalances: async () => null })],
		[
			"an account without balances",
			(exchange) => Object.assign(exchange, { readBalances: async () => ({ mode: "disabled" }) }),
		],
	])("refuses %s instead of failing", async (_, change) => {
		const bench = await startBench();
		change(bench.exchange);
		expect(resultOf(await bench.sell())).toBe("DATA_UNAVAILABLE");
		expect(bench.entryTypes).toEqual(["genesis", "authorized"]);
	});

	it("does not take a market list without an allowed market for a rule", async () => {
		const bench = await startBench();
		bench.exchange.readSpotMeta = async () => ({ tokens: [], universe: [] });
		const answer = { refusal: { code: "DATA_UNAVAILABLE", detail: { source: "spot-meta" } } };
		expect(await bench.sell()).toMatchObject(answer);
		expect(await bench.buy()).toMatchObject(answer);
		expect(resultOf(await bench.sell("0.001", { market: "spot:PURR/USDC" }))).toBe("MARKET_NOT_ALLOWED");
	});

	it("learns of an earlier end also when another answer is broken", async () => {
		const bench = await startBench();
		const end = bench.exchange.now() + 2 * DAY;
		bench.exchange.permissions = { legalAllowed: "?" as never, agentValidUntil: end };
		expect(await bench.buy()).toMatchObject({ refusal: { detail: { source: "account" } } });
		expect(bench.executor.status().authorization?.validUntil).toBe(end);
	});

	it("takes nothing but a plain yes for the terms and a whole number for the requests left", async () => {
		const bench = await startBench();
		for (const legalAllowed of ["false", "true", 1, {}, null, undefined]) {
			Object.assign(bench.exchange.permissions, { legalAllowed });
			expect(await bench.buy()).toMatchObject({
				refusal: { code: "DATA_UNAVAILABLE", detail: { source: "account" } },
			});
		}
		bench.exchange.permissions.legalAllowed = true;
		for (const requestBudget of ["5000", [5_000], 5_000.5, Number.POSITIVE_INFINITY, undefined]) {
			Object.assign(bench.exchange, { requestBudget });
			expect(await bench.buy()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: "account" } } });
			expect(resultOf(await bench.sell())).toBe("executed");
		}
	});

	it("refuses when one reading fails at once and another later", async () => {
		const bench = await startBench();
		const late = new Promise<never>((_, reject) => setImmediate(() => reject(new Error("late"))));
		bench.exchange.readMarkets = () => late;
		bench.exchange.readBalances = () => {
			throw new Error("at once");
		};
		expect(await bench.sell()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: "account" } } });
		await expect(late).rejects.toThrow("late");
	});

	it("asks about its own account and its current agent only", async () => {
		const bench = await startBench();
		await bench.buy();
		await bench.authorize(2);
		await bench.buy();
		expect(bench.exchange.agentsAsked).toEqual([agent(1), agent(1), agent(2), agent(2)]);
	});

	it("gives up on reads after five seconds and is free for the next order", async () => {
		const bench = await startBench();
		bench.exchange.readFaults.set("market", "silent");
		const waiting = bench.sell();
		await new Promise((resolve) => setImmediate(resolve));
		bench.clock.advance(5_000);
		expect(resultOf(await waiting)).toBe("DATA_UNAVAILABLE");
		bench.exchange.readFaults.clear();
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("does not trade on a book that the exchange itself dates more than five seconds away", async () => {
		const bench = await startBench();
		bench.exchange.bookAge = 5_001;
		expect(resultOf(await bench.sell())).toBe("DATA_UNAVAILABLE");
		bench.exchange.bookAge = -5_001;
		expect(resultOf(await bench.sell())).toBe("DATA_UNAVAILABLE");
		bench.exchange.bookAge = 5_000;
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("repeats what it was given as one short line", async () => {
		const bench = await startBench();
		bench.exchange.mode = "m".repeat(400);
		const detailOf = async (request: Record<string, unknown>) => {
			const answer = await bench.buy("100", request);
			return answer.kind === "refused" ? Object.values(answer.refusal.detail)[0] : null;
		};
		expect(await detailOf({ market: "spot:\u001b[2J\nX" })).toBe("spot: [2J X");
		expect(await detailOf({ "bad\nkey": 1 })).toBe("bad key");
		expect(await detailOf({})).toBe(`${"m".repeat(300)}…`);
	});

	it("refuses requests it does not understand", async () => {
		const bench = await startBench();
		for (const request of [
			null,
			"buy",
			[],
			{ side: "buy" },
			{ requestId: "a", market: "spot:BTC/USDC", side: "hold" },
		]) {
			expect(resultOf(await bench.executor.submit(request))).toBe("INVALID_REQUEST");
		}
	});
});

describe("the real mainnet", () => {
	it("is closed in this build", async () => {
		expect(NETWORK_GATES).toEqual({ mainnet: false, testnet: true });
		const bench = new Bench();
		const live = Object.assign(Object.create(bench.exchange), { live: true, network: "mainnet" });
		await expect(bench.open({ port: live })).rejects.toThrow("switched off");
		expect(readdirSync(bench.directory)).toEqual([]);
	});
});

import { mkdirSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AccountFill, OtherHolding } from "../exchange-port.ts";
import { ACCOUNT, agent, Bench, DAY, HOUR, resultOf, startBench } from "./harness.ts";

/** A trade that did not go through the executor. */
function tradeOf(bench: Bench, change: Partial<AccountFill> = {}): AccountFill {
	return {
		oid: 9123,
		cloid: null,
		coin: "@1035",
		side: "buy",
		size: "2.0",
		price: "25",
		time: bench.exchange.now(),
		...change,
	};
}

describe("a trade that the journal does not know", () => {
	it("ends all buying until a person has seen it, and never a sell", async () => {
		const bench = await startBench();
		bench.clock.advance(1_000);
		bench.exchange.otherFills.push(tradeOf(bench, { side: "sell" }));
		bench.clock.advance(1_000);
		const last = tradeOf(bench);
		bench.exchange.otherFills.push(last);
		const refusal = { code: "OTHER_TRADES", detail: { count: "2" } };
		expect(await bench.buy()).toEqual({ kind: "refused", refusal });
		const found = { count: 2, coin: "@1035", side: "buy", size: "2", price: "25", time: last.time };
		expect(bench.entries.at(-1)).toMatchObject({ type: "other-trades", data: found });
		expect(bench.executor.status()).toMatchObject({ buying: "waiting-for-review", otherTrades: found });
		await bench.open();
		bench.exchange.reads.length = 0;
		expect(await bench.buy()).toEqual({ kind: "refused", refusal });
		expect(bench.exchange.reads).toEqual([]);
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(() => bench.executor.acceptOtherTrades(last.time - 1)).toThrow("nobody has found");
		bench.executor.acceptOtherTrades(last.time);
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", otherTrades: null });
		expect(resultOf(await bench.buy())).toBe("executed");
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("executed");
		bench.exchange.otherFills.push(tradeOf(bench));
		expect(await bench.buy()).toMatchObject({ refusal: { detail: { count: "1" } } });
	});

	it("does not matter when it is older than the authorization, which ends the wait too", async () => {
		const bench = new Bench();
		await bench.open();
		bench.exchange.otherFills.push(tradeOf(bench));
		await bench.authorize();
		expect(resultOf(await bench.buy())).toBe("executed");
		bench.exchange.otherFills.push(tradeOf(bench));
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
		await bench.authorize(2);
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it.each([-1, 0])("does not silently accept a late fill (%i ms) across review and restart", async (offset) => {
		const bench = await startBench();
		bench.clock.advance(2_000);
		const first = tradeOf(bench, { tid: 1 });
		bench.exchange.otherFills.push(first);
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
		expect(bench.executor.status().otherTrades).not.toHaveProperty("evidence");
		bench.executor.acceptOtherTrades(first.time);
		await bench.open();
		bench.exchange.otherFills.push({ ...first, tid: 2, time: first.time + offset });
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
		expect(bench.executor.status().otherTrades?.count).toBe(2);
		bench.executor.acceptOtherTrades(first.time);
		await bench.open();
		bench.exchange.otherFills.reverse();
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("does not explain two exchange IDs with one manually settled order", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		expect(resultOf(await bench.buy("100", { requestId: "missing" }))).toBe("unknown");
		const { found, request } = bench.exchange.orders[0];
		bench.exchange.hidesOrders = true;
		const fill = tradeOf(bench, {
			cloid: request.cloid,
			oid: found.oid,
			coin: found.coin,
			size: "0.0001",
			price: "95000",
		});
		bench.clock.advance(21_000);
		expect(
			await bench.executor.settleByHand({ requestId: "missing", verdict: "executed", reason: "checked" }),
		).toMatchObject({ order: { state: "executed", oid: null } });
		bench.exchange.otherFills.push(fill, { ...fill, oid: fill.oid + 1 });
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
	});

	it.each([
		[5000, "executed"],
		[5001, "OTHER_TRADES"],
	] as const)("checks a fill %i ms after the action expired", async (delay, result) => {
		const bench = await startBench();
		expect(resultOf(await bench.buy())).toBe("executed");
		const { found, request } = bench.exchange.orders[0];
		bench.exchange.hidesOrders = true;
		bench.clock.advance(21_000);
		bench.exchange.otherFills.push(
			tradeOf(bench, {
				cloid: request.cloid,
				oid: found.oid,
				coin: found.coin,
				size: "0.0001",
				price: "95000",
				time: request.expiresAfter + delay,
			}),
		);
		expect(resultOf(await bench.buy())).toBe(result);
	});

	it("is one also under an ID like the executor's own, and its buys then count for a day", async () => {
		const bench = await startBench();
		const cloid = `0x53410200${"c".repeat(24)}`;
		const buy = tradeOf(bench, { cloid, size: "56", time: bench.exchange.now() + 1 });
		const sell = { ...buy, side: "sell" } as const;
		const foreign = { ...buy, cloid: `0x53410100${"c".repeat(24)}` };
		bench.exchange.otherFills.push(buy, { ...buy, size: "60" }, sell, foreign);
		expect(await bench.buy()).toMatchObject({ refusal: { code: "OTHER_TRADES", detail: { count: "4" } } });
		bench.executor.acceptOtherTrades(buy.time);
		expect(await bench.buy("101")).toMatchObject({ refusal: { code: "DAILY_LIMIT", detail: { used: "2900" } } });
		expect(resultOf(await bench.buy("99"))).toBe("executed");
		bench.clock.advance(DAY);
		expect(resultOf(await bench.buy("1000"))).toBe("executed");
	});

	it("is one also when it belongs to an order that the exchange turned down, and it then counts", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "rejected";
		expect(resultOf(await bench.buy("1000"))).toBe("rejected");
		const { cloid } = bench.exchange.orders[0].request;
		bench.exchange.orders.length = 0;
		bench.exchange.otherFills.push(tradeOf(bench, { cloid, size: "100", coin: "x".repeat(100) }));
		expect(await bench.buy()).toMatchObject({ refusal: { code: "OTHER_TRADES", detail: { count: "1" } } });
		expect(bench.executor.status().otherTrades?.coin).toBe("x".repeat(64));
		bench.executor.acceptOtherTrades(bench.exchange.otherFills[0].time);
		expect(await bench.buy("501")).toMatchObject({ refusal: { code: "DAILY_LIMIT", detail: { used: "2500" } } });
	});

	it.each([{ coin: "@1035" }, { side: "sell" }, { oid: 789123 }, { size: "0.00105" }, { price: "96000" }] as const)(
		"does not let a known client ID explain a conflicting fill %o",
		async (change) => {
			const bench = await startBench();
			expect(resultOf(await bench.buy())).toBe("executed");
			const { found, request } = bench.exchange.orders[0];
			bench.exchange.hidesOrders = true;
			bench.exchange.otherFills.push(
				tradeOf(bench, {
					coin: found.coin,
					side: found.side,
					oid: found.oid,
					cloid: request.cloid,
					size: "0.00001",
					price: "95000",
					...change,
				}),
			);
			expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
			expect(bench.exchange.orders).toHaveLength(1);
			await bench.open();
			expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
			expect(resultOf(await bench.sell())).toBe("executed");
		},
	);

	it("does not attribute a fill from before this order's lifetime, even for an identical ID", async () => {
		const bench = await startBench();
		bench.clock.advance(30_000);
		expect(resultOf(await bench.buy())).toBe("executed");
		const { found, request } = bench.exchange.orders[0];
		bench.exchange.hidesOrders = true;
		bench.exchange.otherFills.push(
			tradeOf(bench, {
				coin: found.coin,
				oid: found.oid,
				cloid: request.cloid,
				size: "0.00001",
				price: "95000",
				time: request.sentAt - 25_000,
			}),
		);
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it.each([true, false])(
		"checks split fills together, including ones the person has seen (newest first: %s)",
		async (newestFirst) => {
			const bench = await startBench();
			expect(resultOf(await bench.buy())).toBe("executed");
			const { found, request } = bench.exchange.orders[0];
			bench.exchange.hidesOrders = true;
			const fill = tradeOf(bench, {
				oid: found.oid,
				cloid: request.cloid,
				coin: found.coin,
				size: "0.00052",
				price: "95000",
			});
			bench.exchange.otherFills.push(fill, fill);
			expect(resultOf(await bench.buy())).toBe("executed");
			const extra = { ...fill, size: "0.00001", time: bench.exchange.now() };
			bench.exchange.otherFills.push(extra);
			if (newestFirst) bench.exchange.otherFills.reverse();
			expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
			bench.executor.acceptOtherTrades(extra.time);
			const later = { ...extra, time: bench.exchange.now() };
			bench.exchange.otherFills.unshift(later);
			expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
			expect(bench.executor.status().otherTrades?.time).toBe(later.time);
		},
	);

	it("never advances the person's review past the exchange clock on a future fill", async () => {
		const bench = await startBench();
		bench.exchange.otherFills.push(tradeOf(bench, { time: bench.exchange.now() + DAY }));
		expect(resultOf(await bench.buy())).toBe("DATA_UNAVAILABLE");
		expect(bench.executor.status().otherTrades).toBeNull();
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("counts another exchange order even if it reused a buy's client ID after review", async () => {
		const bench = await startBench();
		expect(resultOf(await bench.buy())).toBe("executed");
		const { cloid } = bench.exchange.orders[0].request;
		const extra = tradeOf(bench, { cloid, oid: 789123, size: "115" });
		bench.exchange.otherFills.push(extra);
		expect(resultOf(await bench.buy())).toBe("OTHER_TRADES");
		bench.executor.acceptOtherTrades(extra.time);
		expect(await bench.buy("50")).toMatchObject({ refusal: { code: "DAILY_LIMIT", detail: { used: "2973.8" } } });
	});

	it("counts among the buys of a day as one order, however many fills it had", async () => {
		const bench = await startBench();
		for (let index = 0; index < 49; index += 1) {
			const cloid = `0x53410200${String(index).padStart(24, "0")}`;
			const fill = tradeOf(bench, { cloid, size: "0.1", time: bench.exchange.now() + 1 });
			bench.exchange.otherFills.push(fill, fill);
		}
		expect(await bench.buy("20")).toMatchObject({ refusal: { code: "OTHER_TRADES", detail: { count: "98" } } });
		bench.executor.acceptOtherTrades(bench.executor.status().otherTrades?.time ?? 0);
		expect(resultOf(await bench.buy("20"))).toBe("executed");
		expect(await bench.buy("20")).toMatchObject({ refusal: { code: "TOO_FREQUENT", detail: { rule: "orders" } } });
	});
});

describe("what else is in the account", () => {
	it("keeps the executor from buying next to open orders", async () => {
		const bench = await startBench();
		bench.exchange.openOrders = 2;
		expect(await bench.buy()).toEqual({ kind: "refused", refusal: { code: "OPEN_ORDERS", detail: { count: "2" } } });
		expect(resultOf(await bench.sell())).toBe("executed");
		bench.exchange.openOrders = 0;
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("is looked at once for an authorization and once in every process that buys", async () => {
		const holdings: OtherHolding[] = ["staking", "perp-positions"];
		const refused = { refusal: { code: "NOT_DEDICATED", detail: { holdings: "staking, perp-positions" } } };
		const bench = new Bench();
		await bench.open();
		bench.exchange.holdings = holdings;
		expect(await bench.authorize()).toMatchObject(refused);
		expect(bench.entryTypes).toEqual(["genesis"]);
		bench.exchange.holdings = [];
		expect(await bench.authorize()).toMatchObject({ kind: "authorized", buying: "allowed" });
		bench.exchange.holdings = holdings;
		expect(resultOf(await bench.buy())).toBe("executed");
		await bench.open();
		expect(await bench.buy()).toMatchObject(refused);
		bench.exchange.balances.set(1129, { total: "1", hold: "0" });
		expect(resultOf(await bench.sell())).toBe("executed");
		bench.exchange.holdings = [];
		bench.exchange.readFaults.set("holdings", "fails");
		expect(await bench.buy()).toMatchObject({ refusal: { detail: { source: "holdings" } } });
		bench.exchange.readFaults.clear();
		bench.exchange.reads.length = 0;
		await bench.buy();
		await bench.buy();
		expect(bench.exchange.reads.filter((name) => name === "holdings")).toHaveLength(1);
	});
});

describe("an account that is looked at before its key is made", () => {
	it("has the mode the limits are for and nothing else in it", async () => {
		const bench = new Bench();
		await bench.open();
		expect(await bench.executor.checkAccount("0x1")).toMatchObject({ code: "INVALID_REQUEST" });
		expect(bench.exchange.reads).toEqual([]);
		bench.exchange.mode = "unifiedAccount";
		expect(await bench.executor.checkAccount(ACCOUNT)).toMatchObject({ code: "ACCOUNT_MODE" });
		bench.exchange.mode = "disabled";
		bench.exchange.permissions.legalAllowed = false;
		bench.exchange.holdings = ["vault-deposits"];
		expect(await bench.executor.checkAccount(ACCOUNT)).toMatchObject({ code: "NOT_DEDICATED" });
		bench.exchange.holdings = [];
		expect(await bench.executor.checkAccount(ACCOUNT)).toBeNull();
		expect(bench.entryTypes).toEqual(["genesis"]);
	});

	it("is not taken for another one that was looked at before", async () => {
		const bench = await startBench();
		const other = `0x${"e".repeat(40)}`;
		bench.exchange.accounts.add(other);
		expect(await bench.executor.checkAccount(other)).toBeNull();
		bench.exchange.holdings = ["staking"];
		expect(await bench.buy()).toMatchObject({ refusal: { code: "NOT_DEDICATED" } });
	});
});

describe("a sell", () => {
	it("asks nothing that only a buy depends on, and still learns of an earlier end", async () => {
		const bench = await startBench();
		await bench.open();
		for (const name of ["standing", "activity", "holdings"] as const) bench.exchange.readFaults.set(name, "fails");
		const end = bench.exchange.now() + 2 * DAY;
		bench.exchange.permissions.agentValidUntil = end;
		bench.exchange.capacityWait = 1_000;
		bench.exchange.reads.length = 0;
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.exchange.reads).toEqual(["order", "permissions", "spotMeta", "time", "market", "balances"]);
		expect(bench.executor.status().authorization?.validUntil).toBe(end);
	});
});

describe("a key that the exchange does not list any more", () => {
	const buyingOf = (bench: Bench) => bench.executor.status().buying;

	it("is told by the status as soon as anything has asked for it, and not any more once it is listed again", async () => {
		const bench = await startBench();
		const { agentValidUntil } = bench.exchange.permissions;
		for (const ask of [() => bench.buy(), () => bench.sell(), () => bench.open()]) {
			bench.exchange.permissions.agentValidUntil = null;
			await ask();
			expect(buyingOf(bench)).toBe("approval-gone");
			bench.exchange.permissions.agentValidUntil = agentValidUntil;
			expect(resultOf(await bench.buy())).toBe("executed");
			expect(buyingOf(bench)).toBe("allowed");
		}
		expect(bench.entryTypes).not.toContain("stopped");
	});

	it("does not treat a sale's expiry check as evidence that the owner matches again", async () => {
		const bench = await startBench();
		const end = bench.exchange.permissions.agentValidUntil;
		bench.exchange.permissions.agentValidUntil = null;
		expect(resultOf(await bench.buy())).toBe("NOT_AUTHORIZED");
		bench.exchange.permissions.agentValidUntil = end;
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(buyingOf(bench)).toBe("approval-gone");
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(buyingOf(bench)).toBe("allowed");
	});

	it("is told also when only the answer to an order says so", async () => {
		const bench = await startBench();
		bench.exchange.readFaults.set("permissions", "fails");
		const placeSpotIoc = bench.exchange.placeSpotIoc.bind(bench.exchange);
		for (const [reason, buying] of [
			["Insufficient spot balance", "allowed"],
			["User or API Wallet 0x… does not exist.", "approval-gone"],
		] as const) {
			bench.exchange.placeSpotIoc = async () => ({ kind: "rejected", reason });
			expect(resultOf(await bench.sell())).toBe("rejected");
			expect(buyingOf(bench)).toBe(buying);
		}
		bench.exchange.placeSpotIoc = placeSpotIoc;
		bench.exchange.readFaults.clear();
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(buyingOf(bench)).toBe("allowed");
	});

	it("is told before what would leave selling open", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		await bench.buy();
		expect(buyingOf(bench)).toBe("waiting-for-outcome");
		bench.exchange.permissions.agentValidUntil = null;
		await bench.sell();
		expect(buyingOf(bench)).toBe("approval-gone");
		bench.clock.advance(29 * DAY + HOUR);
		expect(buyingOf(bench)).toBe("approval-gone");
		rmSync(bench.paths.permit);
		mkdirSync(bench.paths.permit);
		expect(buyingOf(bench)).toBe("approval-gone");
	});

	it("stays what is known when the exchange does not answer the next time", async () => {
		const bench = await startBench();
		bench.exchange.permissions.agentValidUntil = null;
		await bench.buy();
		bench.exchange.readFaults.set("permissions", "fails");
		expect(resultOf(await bench.buy())).toBe("DATA_UNAVAILABLE");
		expect(buyingOf(bench)).toBe("approval-gone");
	});

	it("gives way to a stop and to the end of the authorization, and is over with a new key", async () => {
		const bench = await startBench();
		bench.exchange.permissions.agentValidUntil = null;
		await bench.buy();
		bench.executor.stop("person", "");
		expect(buyingOf(bench)).toBe("stopped");
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized" });
		expect(buyingOf(bench)).toBe("allowed");
		bench.exchange.permissions.agentValidUntil = null;
		await bench.buy();
		expect(buyingOf(bench)).toBe("approval-gone");
		bench.clock.advance(31 * DAY);
		expect(buyingOf(bench)).toBe("expired");
	});
});

describe("the questions that one order asks", () => {
	it("keeps a five-second buy interval when both wall and exchange time move backwards", async () => {
		const bench = await startBench();
		expect(resultOf(await bench.buy())).toBe("executed");
		bench.clock.shiftWall(-8000);
		bench.clock.advance(1);
		const send = () =>
			bench.executor.submit({
				requestId: "second",
				side: "buy",
				market: "spot:BTC/USDC",
				notional: "100",
			});
		expect(await send()).toMatchObject({
			refusal: { code: "TOO_FREQUENT", detail: { rule: "interval" }, retryAfterMs: 4999 },
		});
		expect(bench.executor.status().usage.intervalRemainingMs).toBe(4999);
		expect(bench.exchange.orders).toHaveLength(1);
		bench.clock.advance(4999);
		expect(resultOf(await send())).toBe("executed");
	});

	it("are not begun for a buy while the exchange would stop answering", async () => {
		const bench = await startBench();
		bench.exchange.capacityWait = 7_000;
		bench.exchange.reads.length = 0;
		const refusal = { code: "TOO_FREQUENT", detail: { rule: "requests" }, retryAfterMs: 7_000 };
		expect(await bench.buy()).toEqual({ kind: "refused", refusal });
		expect(bench.exchange.reads).toEqual([]);
	});
});

describe("the time an order is signed with", () => {
	it("is later than that of every order before it, whatever the exchange's clock says", async () => {
		const bench = await startBench();
		const times: number[] = [];
		bench.exchange.onPlace = ({ sentAt }) => times.push(sentAt);
		await bench.sell();
		bench.exchange.timeOffset = -HOUR;
		await bench.sell();
		await bench.open();
		await bench.sell();
		bench.exchange.timeOffset = 0;
		await bench.sell();
		expect(times).toEqual([times[0], times[0] + 1, times[0] + 2, bench.exchange.now()]);
	});
});

describe("an approval that was made by mistake", () => {
	const other = `0x${"e".repeat(40)}`;
	it.each([
		["of another account", { owner: other, isListed: false }, { reason: "other-account", owner: other }],
		["without the name", { owner: ACCOUNT, isListed: false }, { reason: "agent-without-name" }],
		["that never came", { owner: null, isListed: false }, { reason: "agent-not-listed" }],
		["of an agent that is listed but belongs to nobody", { owner: null }, { reason: "agent-not-listed" }],
		[
			"next to others",
			{
				otherAgents: [
					{ name: "bot", address: other },
					{ name: "b\n", address: agent(9) },
				],
			},
			{ reason: "other-agents", agents: `bot ${other}, b  ${agent(9)}` },
		],
		["without an end", { validUntil: null }, { reason: "no-end" }],
	])("is not used: one %s", async (_, approval, detail) => {
		const bench = new Bench();
		await bench.open();
		bench.exchange.approval = approval;
		expect(await bench.authorize()).toEqual({ kind: "refused", refusal: { code: "NOT_AUTHORIZED", detail } });
		expect(bench.entryTypes).toEqual(["genesis"]);
	});
});

describe("asking what became of a request", () => {
	it("asks the exchange about one whose outcome is not known", async () => {
		const bench = await startBench();
		expect(await bench.executor.findOrder("x")).toBeNull();
		bench.exchange.placeFault = "answer-lost";
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("unknown");
		bench.exchange.readFaults.set("order", "fails");
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "unknown" });
		bench.exchange.readFaults.clear();
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "executed", filledSize: "0.00104" });
		bench.exchange.reads.length = 0;
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "executed" });
		expect(bench.exchange.reads).toEqual([]);
	});

	it("only refreshes the requested order when several results are unknown", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		expect(resultOf(await bench.sell("0.001", { requestId: "missing-a" }))).toBe("unknown");
		bench.clock.advance(21_000);
		bench.exchange.placeFault = "request-lost";
		expect(resultOf(await bench.sell("0.001", { requestId: "missing-b" }))).toBe("unknown");
		bench.exchange.reads.length = 0;
		expect(await bench.executor.findOrder("missing-a")).toMatchObject({ state: "unknown" });
		expect(bench.exchange.reads).toEqual(["order"]);
	});

	it("returns the unresolved journal entry without spending the sale reserve on polling", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("unknown");
		bench.exchange.capacityWait = 1_000;
		bench.exchange.reads.length = 0;
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "unknown" });
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("unknown");
		expect(bench.exchange.reads).toEqual([]);
		bench.exchange.capacityWait = 0;
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "executed" });
		expect(bench.exchange.reads).toEqual(["order"]);
	});

	it("tells what the journal knows once the executor is closed", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", { requestId: "x" });
		await bench.executor.close();
		bench.exchange.reads.length = 0;
		expect(await bench.executor.findOrder("x")).toMatchObject({ state: "unknown" });
		expect(bench.exchange.reads).toEqual([]);
	});

	it("does not get in the way of the order that is being sent", async () => {
		const bench = await startBench();
		let during: Promise<unknown> | null = null;
		bench.exchange.onPlace = () => {
			during = bench.executor.findOrder("x");
		};
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("executed");
		expect(await during).toMatchObject({ state: "sending" });
	});
});

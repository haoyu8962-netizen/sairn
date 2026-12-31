import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { OrderLookup } from "../exchange-port.ts";
import { readOrderLookup } from "../hyperliquid/order-answers.ts";
import type { FileOperations } from "../journal/journal-file.ts";
import { observeStatus } from "../observer.ts";
import type { PlaceFault } from "../testing/fake-exchange.ts";
import { TOKEN } from "../testing/fake-exchange.ts";
import { ACCOUNT, Bench, DAY, HOUR, resultOf, startBench, writeAll } from "./harness.ts";

const SECOND = 1_000;
const REQUEST = { requestId: "x", market: "spot:BTC/USDC", side: "buy", notional: "100" };

async function settle(): Promise<void> {
	for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

describe("an order whose outcome is unknown", () => {
	const faults: PlaceFault[] = ["answer-lost", "request-lost", "impossible-fill", "garbage", "throws"];
	it.each(faults)("%s: blocks buys, counts in full and is never sent again", async (fault) => {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		bench.exchange.placeFault = fault;
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("unknown");
		const received = bench.exchange.orders.length;
		expect(resultOf(await bench.buy())).toBe("PENDING_UNKNOWN");
		expect(await bench.buy("100", REQUEST)).toMatchObject({ isRepeat: true, order: { state: "unknown" } });
		await bench.open();
		bench.clock.advance(HOUR);
		expect(resultOf(await bench.buy())).toBe("PENDING_UNKNOWN");
		expect(await bench.buy("100", REQUEST)).toMatchObject({ isRepeat: true, order: { state: "unknown" } });
		expect(bench.exchange.orders).toHaveLength(received);
		expect(bench.executor.status()).toMatchObject({ buying: "waiting-for-outcome", usage: { spentUsd: "99.788" } });
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("counts as unknown after 20 seconds without an answer", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "silent";
		const waiting = bench.buy("100", REQUEST);
		await settle();
		bench.clock.advance(19_999);
		await settle();
		expect(bench.entryTypes.at(-1)).toBe("sending");
		bench.clock.advance(1);
		expect(resultOf(await waiting)).toBe("unknown");
	});

	it("is settled by the next request once the exchange knows it, with its real cost", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		expect(await bench.buy("100", REQUEST)).toMatchObject({
			isRepeat: true,
			order: { state: "executed", settledBy: "lookup", filledSize: "0.00104" },
		});
		expect(bench.executor.status().usage.spentUsd).toBe("98.8");
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(bench.exchange.orders).toHaveLength(2);
	});

	it("is settled when an executor opens", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", unresolved: [], counts: { executed: 1 } });
	});

	it.each(["open", "other"] as const)("stays unknown while the exchange calls it %s", async (state) => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		bench.exchange.orders[0].found.state = state;
		expect(resultOf(await bench.buy())).toBe("PENDING_UNKNOWN");
	});

	it("never clears the hold on a mixed, unfamiliar or contradictory exchange record, including after restart", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("unknown");
		const { found, request } = bench.exchange.orders[0];
		const { cloid } = request;
		const order = {
			cloid,
			oid: found.oid,
			coin: found.coin,
			side: "B",
			tif: "Ioc",
			isTrigger: false,
			isPositionTpsl: false,
			reduceOnly: false,
			children: [],
			orderType: "Limit",
			limitPx: found.limitPrice,
			origSz: found.originalSize,
			sz: found.originalSize,
		};
		const record = { status: "order", order: { order, status: "rejected" } };
		for (const answer of [
			{ ...record, status: "unknownOid" },
			{ ...record, order: { order, status: "futureRejected" } },
			{ ...record, order: { ...record.order, order: { ...order, sz: "1" } } },
			{ ...record, order: { ...record.order, order: { ...order, tif: "Gtc" } } },
		]) {
			bench.exchange.findOrder = async (_, id) => (id === cloid ? readOrderLookup(answer, cloid) : { kind: "absent" });
			await bench.open();
			expect(resultOf(await bench.buy())).toBe("PENDING_UNKNOWN");
			expect(bench.executor.status().usage.spentUsd).toBe("99.788");
		}
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("stays unknown on a lookup that makes no sense", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		for (const answer of [null, {}, { kind: "found" }, { kind: "found", order: {} }]) {
			bench.exchange.findOrder = async () => answer as never;
			expect(await bench.buy("100", REQUEST)).toMatchObject({ isRepeat: true, order: { state: "unknown" } });
		}
	});

	it("is recorded as unknown whatever the failure was made of", async () => {
		const bench = await startBench();
		bench.exchange.placeSpotIoc = () => Promise.reject(Object.create(null));
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("unknown");
		expect(bench.entryTypes.at(-1)).toBe("unknown");
	});

	it("is not settled by an answer that comes after the two seconds", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		let resolve: (lookup: OrderLookup) => void = () => undefined;
		bench.exchange.findOrder = () =>
			new Promise((settled) => {
				resolve = settled;
			});
		const repeating = bench.buy("100", REQUEST);
		await settle();
		bench.clock.advance(2 * SECOND);
		expect(await repeating).toMatchObject({ order: { state: "unknown" } });
		const { cloid } = bench.exchange.orders[0].request;
		resolve(await findOrder(ACCOUNT, cloid, new AbortController().signal));
		await settle();
		expect(bench.entryTypes.at(-1)).toBe("unknown");
	});

	it("does not hold up a sell when the lookup stays silent", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		const lookups = () => bench.exchange.reads.filter((name) => name === "order").length;
		const before = lookups();
		bench.exchange.readFaults.set("order", "silent");
		const selling = bench.sell();
		await settle();
		expect(lookups()).toBe(before + 1);
		bench.exchange.readFaults.clear();
		bench.clock.advance(2 * SECOND);
		expect(resultOf(await selling)).toBe("executed");
	});

	it("keeps a second sell of the same market waiting until the first can no longer execute", async () => {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		bench.exchange.placeFault = "request-lost";
		expect(resultOf(await bench.sell("0.6"))).toBe("unknown");
		expect(bench.executor.status().buying).toBe("waiting-for-outcome");
		expect(await bench.sell("0.6")).toMatchObject({
			refusal: { code: "PENDING_UNKNOWN", detail: { side: "sell", requestId: "r-1" }, retryAfterMs: 14 * SECOND + 1 },
		});
		bench.exchange.balances.set(TOKEN.ETH, { total: "1", hold: "0" });
		expect(resultOf(await bench.sell("0.1", { market: "spot:ETH/USDC" }))).toBe("executed");
		bench.clock.advance(2 * SECOND);
		expect(resultOf(await bench.sell("0.6"))).toBe("PENDING_UNKNOWN");
		bench.clock.advance(1);
		expect(resultOf(await bench.sell("0.6"))).toBe("executed");
		expect(await bench.buy()).toMatchObject({
			refusal: { code: "PENDING_UNKNOWN", detail: { side: "buy", requestId: "r-1" } },
		});
	});

	it("keeps a third sell waiting for the second one too, and asks about all of them", async () => {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		for (const requestId of ["first", "second"]) {
			bench.exchange.placeFault = "answer-lost";
			expect(resultOf(await bench.sell("0.2", { requestId }))).toBe("unknown");
			if (requestId === "first") bench.clock.advance(15 * SECOND);
		}
		expect(await bench.sell("0.2")).toMatchObject({
			refusal: { code: "PENDING_UNKNOWN", detail: { requestId: "second" }, retryAfterMs: 14 * SECOND + 1 },
		});
		expect(bench.exchange.orders).toHaveLength(2);
		bench.exchange.hidesOrders = false;
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(bench.executor.status()).toMatchObject({ unresolved: [], counts: { executed: 3 } });
	});

	it("does not let a wrong clock shorten that, or make a sell wait for longer", async () => {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		bench.exchange.placeFault = "request-lost";
		await bench.sell("0.6");
		bench.exchange.timeOffset = 30 * SECOND;
		expect(await bench.sell("0.6")).toMatchObject({
			refusal: { code: "PENDING_UNKNOWN", retryAfterMs: 14 * SECOND + 1 },
		});
		bench.exchange.timeOffset = DAY;
		bench.clock.shiftWall(-DAY);
		bench.clock.advance(14 * SECOND);
		expect(resultOf(await bench.sell("0.6"))).toBe("executed");
	});
});

describe("an answer that is not what the exchange may say", () => {
	it("does not make room for more than the daily limit", async () => {
		const bench = await startBench();
		const { placeSpotIoc } = bench.exchange;
		for (const kind of ["rejected", "not-sent"] as const) {
			bench.exchange.placeSpotIoc = async (...input) => {
				return { kind, reason: (await placeSpotIoc.apply(bench.exchange, input)) as never };
			};
			bench.exchange.hidesOrders = true;
			expect(await bench.buy("1000", { requestId: kind })).toMatchObject({
				order: { state: "unknown", reason: "unreadable-answer" },
			});
			expect(resultOf(await bench.buy("1000"))).toBe("PENDING_UNKNOWN");
			bench.exchange.hidesOrders = false;
			expect(resultOf(await bench.buy("1000", { requestId: kind }))).toBe("executed");
		}
		expect(bench.exchange.orders).toHaveLength(2);
		const paid = 5_000 - Number(bench.exchange.balanceOf(0));
		expect(Number(bench.executor.status().usage.spentUsd)).toBeCloseTo(paid, 6);
	});
});

describe("settling by hand", () => {
	async function withUnknown(fault: PlaceFault): Promise<Bench> {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		bench.exchange.placeFault = fault;
		await bench.buy("100", REQUEST);
		return bench;
	}
	const byHand = (bench: Bench, verdict: "executed" | "not-executed", requestId = "x") =>
		bench.executor.settleByHand({ requestId, verdict, reason: "checked" });

	it("lets buying go on when the order never executed, but only after it no longer can", async () => {
		const bench = await withUnknown("request-lost");
		bench.clock.advance(20 * SECOND);
		expect(await byHand(bench, "not-executed")).toMatchObject({
			refusal: { code: "CANNOT_SETTLE", detail: { reason: "too-early" }, retryAfterMs: 1 },
		});
		bench.clock.advance(1);
		expect(await byHand(bench, "not-executed")).toMatchObject({ order: { state: "not-executed" } });
		expect(bench.executor.status()).toMatchObject({ buying: "allowed" });
		expect(await bench.buy("100", REQUEST)).toMatchObject({ isRepeat: true, order: { state: "not-executed" } });
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("stops for the fill of an order that a person says never executed", async () => {
		const bench = await withUnknown("answer-lost");
		bench.clock.advance(HOUR);
		expect(await byHand(bench, "not-executed")).toMatchObject({ order: { state: "not-executed" } });
		bench.exchange.hidesOrders = false;
		expect(await bench.buy()).toMatchObject({ refusal: { code: "OTHER_TRADES", detail: { count: "1" } } });
		expect(bench.executor.status().usage.spentUsd).toBe("99.788");
	});

	it("keeps counting an order that a person says never executed: they may be wrong", async () => {
		const bench = await startBench();
		bench.exchange.hidesOrders = true;
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("1000", REQUEST);
		bench.clock.advance(HOUR);
		expect(await byHand(bench, "not-executed")).toMatchObject({ order: { state: "not-executed" } });
		const answers = [await bench.buy("1000"), await bench.buy("1000"), await bench.buy("1000")];
		expect(answers.map(resultOf)).toEqual(["executed", "executed", "DAILY_LIMIT"]);
		await bench.open();
		expect(resultOf(await bench.buy("1000"))).toBe("DAILY_LIMIT");
		bench.clock.advance(DAY);
		expect(resultOf(await bench.buy("1000"))).toBe("executed");
	});

	it.each<[string, (bench: Bench) => void]>([
		[
			"exchange's",
			(bench) => {
				bench.exchange.timeOffset = 30 * SECOND;
			},
		],
		[
			"computer's",
			(bench) => {
				bench.clock.shiftWall(30 * SECOND);
				bench.exchange.timeOffset = -30 * SECOND;
			},
		],
	])("is not possible early because the %s clock is suddenly ahead", async (_, change) => {
		const bench = await withUnknown("request-lost");
		bench.clock.advance(SECOND);
		change(bench);
		expect(await byHand(bench, "not-executed")).toMatchObject({
			refusal: { code: "CANNOT_SETTLE", detail: { reason: "too-early" }, retryAfterMs: 19 * SECOND + 1 },
		});
	});

	it("does not take a no from before the deadline for one from after it", async () => {
		const bench = await withUnknown("request-lost");
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		bench.exchange.findOrder = async (account, cloid, signal) => {
			const answer = await findOrder(account, cloid, signal);
			bench.clock.suspend(HOUR);
			return answer;
		};
		expect(await byHand(bench, "not-executed")).toMatchObject({
			refusal: { code: "CANNOT_SETTLE", detail: { reason: "too-early" } },
		});
		expect(await byHand(bench, "not-executed")).toMatchObject({ order: { state: "not-executed" } });
	});

	it("counts an execution nobody has numbers for in full", async () => {
		const bench = await withUnknown("answer-lost");
		expect(await byHand(bench, "executed")).toMatchObject({
			refusal: { code: "CANNOT_SETTLE", detail: { reason: "too-early" } },
		});
		bench.clock.advance(HOUR);
		expect(await byHand(bench, "executed")).toMatchObject({ order: { state: "executed", filledSize: null } });
		expect(bench.executor.status().usage.spentUsd).toBe("99.788");
	});

	it("takes no verdict but the two it knows", async () => {
		const bench = await withUnknown("request-lost");
		bench.clock.advance(HOUR);
		for (const verdict of ["not-excuted", "", undefined, true]) {
			expect(await byHand(bench, verdict as "executed")).toMatchObject({
				refusal: { code: "INVALID_REQUEST", detail: { field: "verdict" } },
			});
		}
		expect(bench.executor.status()).toMatchObject({ buying: "waiting-for-outcome" });
	});

	it("believes the exchange, not the person", async () => {
		const bench = await withUnknown("answer-lost");
		bench.exchange.hidesOrders = false;
		expect(await byHand(bench, "not-executed")).toMatchObject({
			order: { state: "executed", settledBy: "lookup", filledSize: "0.00104" },
		});
	});

	it("believes the exchange also when it had rejected what a person takes for executed", async () => {
		const bench = await withUnknown("answer-lost");
		bench.clock.advance(HOUR);
		bench.exchange.hidesOrders = false;
		Object.assign(bench.exchange.orders[0].found, { state: "rejected", filledSize: "0", averagePrice: null });
		expect(await byHand(bench, "executed")).toMatchObject({ order: { state: "rejected", settledBy: "lookup" } });
		expect(bench.executor.status().usage.spentUsd).toBe("0");
	});

	it("does not take an order for not executed that the exchange has or cannot be asked about", async () => {
		const bench = await withUnknown("answer-lost");
		bench.clock.advance(HOUR);
		bench.exchange.hidesOrders = false;
		bench.exchange.orders[0].found.state = "open";
		expect(await byHand(bench, "not-executed")).toMatchObject({ refusal: { detail: { reason: "no-clear-no" } } });
		bench.exchange.readFaults.set("order", "fails");
		expect(await byHand(bench, "not-executed")).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		for (const answer of [null, {}, { kind: "absent", filledSize: "0.001" }]) {
			bench.exchange.findOrder = async () => answer as never;
			expect(await byHand(bench, "not-executed")).toMatchObject({ refusal: { detail: { reason: "no-clear-no" } } });
		}
	});

	it("has nothing to say about settled or unknown requests", async () => {
		const bench = await startBench();
		await bench.buy("100", REQUEST);
		expect(await byHand(bench, "not-executed")).toMatchObject({ refusal: { code: "CANNOT_SETTLE" } });
		expect(await byHand(bench, "executed", "never")).toMatchObject({ refusal: { code: "CANNOT_SETTLE" } });
	});
});

/** Fails at the n-th write or sync: before the bytes, after half of them, or once they are on the disk. */
class BreakingDisk implements FileOperations {
	remaining: number;
	readonly #mode: "before" | "half" | "after" | "sync";
	#isWriting = Number.NaN;

	constructor(remaining: number, mode: "before" | "half" | "after" | "sync") {
		this.remaining = remaining;
		this.#mode = mode;
	}

	write(descriptor: number, bytes: Uint8Array): number {
		this.#isWriting = this.remaining;
		this.remaining -= 1;
		if (this.#isWriting !== 0) return writeAll(descriptor, bytes);
		if (this.#mode === "before") throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
		if (this.#mode === "half") return writeAll(descriptor, bytes.subarray(0, bytes.length >> 1));
		writeAll(descriptor, bytes);
		if (this.#mode === "after") throw new Error("EIO");
		return bytes.length;
	}

	sync(): void {
		if (this.#isWriting === 0 && this.#mode === "sync") throw new Error("EIO");
	}
}

describe("a disk that fails while an order is handled", () => {
	// Writes of a buy: 0 = the entry before sending, 1 = the outcome.
	const points = [0, 1].flatMap((write) =>
		(["before", "half", "after", "sync"] as const).map((mode) => [write, mode] as const),
	);

	it.each(points)("write %i, %s: nothing is sent twice and nothing is forgotten", async (write, mode) => {
		const bench = await startBench();
		const disk = new BreakingDisk(Number.POSITIVE_INFINITY, mode);
		await bench.open({ fileOperations: disk });
		disk.remaining = write;
		const answer = await bench.buy("100", REQUEST);
		if (write === 0) expect(resultOf(answer)).toBe("JOURNAL_UNAVAILABLE");
		else expect(answer).toMatchObject({ isRecorded: false, order: { state: "executed", filledSize: "0.00104" } });
		expect(bench.exchange.orders).toHaveLength(write);

		disk.remaining = Number.POSITIVE_INFINITY;
		expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("JOURNAL_UNAVAILABLE");
		expect(bench.exchange.orders).toHaveLength(write);

		await bench.open();
		const again = await bench.buy("100", REQUEST);
		const wasWritten = write === 0 && mode !== "before" && mode !== "half";
		expect(resultOf(again)).toBe(wasWritten ? "unknown" : "executed");
		expect(bench.exchange.orders).toHaveLength(wasWritten ? 0 : 1);
		expect(bench.executor.status().usage.spentUsd).toBe(wasWritten ? "99.788" : "98.8");
	});

	it.each([
		["before", "unknown"],
		["half", "unknown"],
		["after", "executed"],
		["sync", "executed"],
	] as const)("does not promise what an order that was not sent will be, failing %s", async (mode, next) => {
		const bench = await startBench();
		const disk = new BreakingDisk(Number.POSITIVE_INFINITY, mode);
		await bench.open({ fileOperations: disk });
		bench.exchange.placeFault = "not-sent";
		disk.remaining = 1;
		expect(await bench.buy("100", REQUEST)).toMatchObject({
			refusal: { code: "NOT_SENT", detail: { isRecorded: "false" } },
		});
		bench.exchange.placeFault = null;
		await bench.open();
		expect(bench.executor.status().recent[0].state).toBe(next === "unknown" ? "unknown" : "not-sent");
		expect(resultOf(await bench.buy("100", REQUEST))).toBe(next);
		expect(bench.exchange.orders).toHaveLength(next === "unknown" ? 0 : 1);
	});

	it("does not repeat an old answer when the new one could not be recorded", async () => {
		const bench = await startBench();
		const disk = new BreakingDisk(Number.POSITIVE_INFINITY, "sync");
		await bench.open({ fileOperations: disk });
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", REQUEST);
		disk.remaining = 0;
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("JOURNAL_UNAVAILABLE");
		await bench.open();
		expect(resultOf(await bench.buy("100", REQUEST))).toBe("executed");
	});

	it("removes an unfinished last line when it opens, and only then", async () => {
		const bench = await startBench();
		await bench.executor.close();
		const whole = readFileSync(bench.paths.journal);
		writeFileSync(bench.paths.journal, Buffer.concat([whole, Buffer.from('{"hash":"12')]));
		await bench.open();
		expect(bench.executor.repairedBytes).toBe(11);
		expect(readFileSync(bench.paths.journal)).toEqual(whole);
	});

	it("does not open a journal with damage anywhere else", async () => {
		const bench = await startBench();
		await bench.buy();
		await bench.executor.close();
		const text = readFileSync(bench.paths.journal, "utf8");
		writeFileSync(bench.paths.journal, text.replace('"notional":"99.788"', '"notional":"9.788"'));
		await expect(bench.open()).rejects.toThrow("Journal line 3");
		writeFileSync(bench.paths.journal, text);
		await bench.open();
	});
});

describe("time that passes while an order is prepared", () => {
	async function delayedAtJournal(change: (bench: Bench) => void): Promise<Bench> {
		const bench = new Bench();
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0" });
		let isArmed = false;
		await bench.open({
			fileOperations: {
				write: writeAll,
				sync: () => {
					if (!isArmed) return;
					isArmed = false;
					change(bench);
				},
			},
		});
		await bench.authorize();
		isArmed = true;
		return bench;
	}

	it.each([
		["stale", (bench: Bench) => bench.clock.advance(5_001)],
		["too-late", (bench: Bench) => bench.clock.advance(10_001)],
		["clock", (bench: Bench) => bench.clock.shiftWall(-2_000)],
	])("%s: does not send", async (reason, change) => {
		const bench = await delayedAtJournal(change);
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason } } });
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it.each([
		[20_000, "executed"],
		[20_001, "DATA_UNAVAILABLE"],
		[8 * HOUR, "DATA_UNAVAILABLE"],
	])("does not sell on a no about its ID from before it stood still for %i ms", async (pause, code) => {
		const bench = await startBench();
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		bench.exchange.findOrder = async (...input) => {
			const answer = await findOrder(...input);
			bench.clock.suspend(pause);
			return answer;
		};
		expect(resultOf(await bench.sell())).toBe(code);
		expect(bench.exchange.orders).toHaveLength(code === "executed" ? 1 : 0);
	});

	it.each<[string, (bench: Bench) => void]>([
		["this computer's time", (bench) => bench.clock.shiftWall(10 * 60 * SECOND)],
		[
			"the clock that nobody can set",
			(bench) => {
				bench.clock.suspend(10 * 60 * SECOND);
				bench.clock.shiftWall(-10 * 60 * SECOND);
			},
		],
	])("does not sell on a no about its ID that is old by %s alone", async (_, change) => {
		const bench = await startBench();
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		bench.exchange.findOrder = async (...input) => {
			const answer = await findOrder(...input);
			change(bench);
			return answer;
		};
		expect(await bench.sell()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE", detail: { source: "exchange" } } });
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it.each([
		[20_000, "executed"],
		[20_001, "DATA_UNAVAILABLE"],
		[8 * HOUR, "DATA_UNAVAILABLE"],
	])("does not buy on what it was told about the agent before it stood still for %i ms", async (pause, code) => {
		const bench = await startBench();
		const readAgentEnd = bench.exchange.readAgentEnd.bind(bench.exchange);
		const end = bench.exchange.now() + 10 * DAY;
		bench.exchange.permissions.agentValidUntil = end;
		bench.exchange.readAgentEnd = async (...input) => {
			const answer = await readAgentEnd(...input);
			bench.clock.suspend(pause);
			return answer;
		};
		const answer = await bench.buy();
		expect(resultOf(answer)).toBe(code);
		if (code !== "executed") expect(answer).toMatchObject({ refusal: { detail: { source: "exchange" } } });
		expect(bench.executor.status().authorization?.validUntil).toBe(end);
	});

	it.each([
		["buy", 4_999, "executed"],
		["sell", 4_999, "executed"],
		["buy", 5_000, "DATA_UNAVAILABLE"],
		["sell", 5_000, "DATA_UNAVAILABLE"],
	] as const)("adds up over every group of reads: %s, %i ms each", async (side, pause, result) => {
		const bench = await startBench();
		const { findOrder, readAgentEnd, readBalances } = bench.exchange;
		const late = async <Answer>(read: Promise<Answer>, wait: number = pause): Promise<Answer> => {
			const answer = await read;
			bench.clock.advance(wait);
			return answer;
		};
		bench.exchange.findOrder = (...input) => late(findOrder.apply(bench.exchange, input));
		// A sell waits for two seconds at most.
		const patience = side === "buy" ? pause : 1_999;
		bench.exchange.readAgentEnd = (...input) => late(readAgentEnd.apply(bench.exchange, input), patience);
		bench.exchange.readBalances = (...input) => late(readBalances.apply(bench.exchange, input));
		expect(resultOf(await bench[side]())).toBe(result);
		expect(bench.clock.pendingTimers).toBe(0);
	});

	it("does not send what a slow write has made too old", async () => {
		const bench = await startBench();
		let pause = 0;
		const sync = () => bench.clock.suspend(pause);
		await bench.open({ fileOperations: { write: writeAll, sync } });
		const { findOrder } = bench.exchange;
		bench.exchange.findOrder = (...input) => {
			bench.clock.suspend(17_000);
			return findOrder.apply(bench.exchange, input);
		};
		pause = 3_000;
		expect(resultOf(await bench.buy())).toBe("executed");
		pause = 3_001;
		expect(await bench.buy()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stale" } } });
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stale" } } });
	});

	it.each(["buy", "sell"] as const)(
		"does not send a %s that a sleep during the first lookup made old",
		async (side) => {
			const bench = await startBench();
			bench.exchange.placeFault = "answer-lost";
			await bench.buy("100", REQUEST);
			const { findOrder } = bench.exchange;
			bench.exchange.findOrder = async (...input) => {
				const answer = await findOrder.apply(bench.exchange, input);
				bench.exchange.findOrder = findOrder;
				bench.clock.suspend(10 * 60 * SECOND);
				return answer;
			};
			expect(await bench[side]()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
			expect(bench.exchange.orders).toHaveLength(1);
			expect(resultOf(await bench[side]())).toBe("executed");
		},
	);

	it("does not take a book that is dated ahead for fresher than it is", async () => {
		const bench = await delayedAtJournal((opened) => opened.clock.advance(5_001));
		bench.exchange.bookAge = -3_000;
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stale" } } });
	});

	it("counts the age of the readings from when they were asked for", async () => {
		const bench = await delayedAtJournal((opened) => opened.clock.advance(2_500));
		const readMarkets = bench.exchange.readMarkets.bind(bench.exchange);
		bench.exchange.readMarkets = (coins, signal) => {
			bench.clock.advance(2_501);
			return readMarkets(coins, signal);
		};
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stale" } } });
	});

	it.each([
		["a sell", 0],
		["a buy, a day earlier,", DAY],
	])("does not send %s once this computer's clock says that it is too late", async (_, margin) => {
		const bench = new Bench();
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0" });
		bench.exchange.timeOffset = -10 * SECOND;
		let delay = 0;
		await bench.open({ fileOperations: { write: writeAll, sync: () => bench.clock.advance(delay) } });
		await bench.authorize(1, margin + 16_500);
		delay = 500;
		const answer = margin === 0 ? await bench.sell() : await bench.buy();
		expect(answer).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "expired" } } });
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("still sends five seconds after the readings", async () => {
		const bench = await delayedAtJournal((opened) => opened.clock.advance(5_000));
		expect(resultOf(await bench.sell())).toBe("executed");
	});
});

describe("losing the directory", () => {
	it("sends nothing any more once the lock file is gone", async () => {
		const bench = await startBench();
		rmSync(bench.paths.lock);
		expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
		expect(bench.exchange.orders).toHaveLength(0);
		expect(bench.executor.status().buying).toBe("journal-unavailable");
	});

	it.skipIf(process.getuid?.() === 0)("does not tell the caller where the directory is", async () => {
		const bench = await startBench();
		chmodSync(bench.directory, 0o000);
		try {
			expect(await bench.sell()).toMatchObject({
				refusal: { code: "JOURNAL_UNAVAILABLE", detail: { reason: "EACCES" } },
			});
		} finally {
			chmodSync(bench.directory, 0o700);
		}
	});

	it("does not start again without its journal", async () => {
		const bench = await startBench();
		await bench.buy("100", REQUEST);
		await bench.executor.close();
		rmSync(bench.paths.journal);
		await expect(bench.open()).rejects.toThrow("its journal is missing");
		expect(() => observeStatus(bench.directory, 0)).toThrow("its journal is missing");
		expect(existsSync(bench.paths.journal)).toBe(false);
	});
});

describe("closing", () => {
	it.each(["buy", "sell"] as const)("sends no %s that is still being prepared", async (side) => {
		const steps = ["findOrder", "readTime", "readMarkets"] as const;
		for (const step of steps) {
			const bench = await startBench();
			const read = bench.exchange[step].bind(bench.exchange) as (...input: unknown[]) => Promise<never>;
			let closing: Promise<void> | null = null;
			Object.assign(bench.exchange, {
				[step]: (...input: unknown[]) => {
					closing ??= bench.executor.close();
					return read(...input);
				},
			});
			expect(["CLOSED", "NOT_SENT"]).toContain(resultOf(await bench[side]()));
			await closing;
			expect(bench.exchange.orders).toEqual([]);
			await bench.open();
			expect(resultOf(await bench[side]())).toBe("executed");
		}
	});

	it("says of an order that it did not send because it closes", async () => {
		const bench = await startBench();
		await bench.open({
			fileOperations: {
				write(descriptor, bytes) {
					void bench.executor.close();
					return writeAll(descriptor, bytes);
				},
				sync: () => undefined,
			},
		});
		expect(await bench.sell()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "closing" } } });
		expect(bench.exchange.orders).toEqual([]);
	});

	it("waits for the order that was handed to the exchange and records its outcome", async () => {
		const bench = await startBench();
		let closing: Promise<void> | null = null;
		bench.exchange.onPlace = () => {
			closing = bench.executor.close();
		};
		const buying = bench.buy();
		await vi.waitFor(() => expect(closing).not.toBeNull());
		expect(resultOf(await bench.executor.submit(REQUEST))).toBe("CLOSED");
		expect(resultOf(await buying)).toBe("executed");
		await closing;
		await bench.executor.close();
		expect(bench.entryTypes.at(-1)).toBe("executed");
	});

	it("is over for every caller at the same time", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "silent";
		const buying = bench.buy();
		await settle();
		void bench.executor.close();
		let isOver = false;
		const second = bench.executor.close().then(() => {
			isOver = true;
		});
		await settle();
		expect(isOver).toBe(false);
		bench.clock.advance(20 * SECOND);
		await second;
		expect(resultOf(await buying)).toBe("unknown");
		await bench.open();
	});

	it("gives the directory back when opening fails", async () => {
		const bench = new Bench();
		writeFileSync(bench.paths.config, "{", { mode: 0o600 });
		await expect(bench.open()).rejects.toThrow("not-json");
		writeFileSync(bench.paths.config, "{}", { mode: 0o600 });
		await bench.open();
	});
});

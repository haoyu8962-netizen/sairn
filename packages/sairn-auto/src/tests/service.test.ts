import { existsSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as views from "../account-view.ts";
import { foundOrderAnswer, stopAnswer } from "../answers.ts";
import { Service } from "../service.ts";
import { ANSWER_TIMEOUT_MS } from "../socket/protocol.ts";
import { TOKEN } from "../testing/fake-exchange.ts";
import { ACCOUNT, agent, Bench, DAY, startBench } from "./harness.ts";

const HYPE = "spot:HYPE/USDC";

/** The service on top of a bench, with what it prints and a way to ask it for orders. */
function serve(bench: Bench) {
	const lines: string[] = [];
	const { executor, exchange: port, clock, directory } = bench;
	const service = new Service({ executor, port, clock, directory, write: (line) => lines.push(line) });
	const place = (order: Record<string, unknown>, askedAt = clock.wallNow()) => {
		return service.answer({
			type: "place-order",
			order: { market: HYPE, side: "buy", notional: "100", ...order },
			askedAt,
		});
	};
	return { lines, place, ask: (request: unknown) => service.answer(request) };
}

describe("an order that the AI asks for", () => {
	it("is placed once and told without what only the executor needs", async () => {
		const bench = await startBench();
		const { place, lines } = serve(bench);
		const answer = await place({ requestId: "a" });
		expect(answer).toEqual({
			isError: false,
			text: "买入 3.96 HYPE，均价 25，共 99.00 USDC（手续费从买到的币里扣）。",
			data: {
				order: {
					requestId: "a",
					market: HYPE,
					side: "buy",
					size: "3.96",
					limitPrice: "25.25",
					state: "executed",
					filledSize: "3.96",
					averagePrice: "25",
					reason: null,
					sentAt: new Date(bench.clock.wallNow()).toISOString(),
				},
				isRepeat: false,
				isRecorded: true,
			},
		});
		const again = await place({ requestId: "a" });
		expect(again.data).toEqual({ ...answer.data, isRepeat: true });
		expect(again.text).toMatch(/^这是 2026-01-0\d \d\d:\d\d 的那一笔，这次没有下新单。买入 3\.96 HYPE/);
		expect(bench.exchange.orders).toHaveLength(1);
		expect(lines[0]).toMatch(
			/^\d\d:\d\d:\d\d 下单 a → 买入 3\.96 HYPE，均价 25，共 99\.00 USDC（手续费从买到的币里扣）。$/,
		);
	});

	it("is refused with a code, the facts and a sentence", async () => {
		const { place } = serve(await startBench());
		expect(await place({ requestId: "a", notional: "1200" })).toEqual({
			isError: true,
			text: "这次没有下单：金额 1,199.88 USDC 超过单笔上限 1,000.00 USDC。",
			data: { code: "ORDER_LIMIT", detail: { notional: "1199.88", limit: "1000" } },
		});
	});

	it.each([null, "x", { requestId: 1 }])("is refused when it is none: %j", async (order) => {
		const { ask } = serve(await startBench());
		const answer = await ask({ type: "place-order", order, askedAt: Date.UTC(2026, 0, 5, 2) });
		expect(answer).toMatchObject({ isError: true, data: { code: "INVALID_REQUEST" } });
	});

	it("tells to ask again under the same ID while its outcome is unknown", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		const { place, ask } = serve(bench);
		const answer = await place({ requestId: "a" });
		expect(answer).toMatchObject({ isError: false, data: { order: { state: "unknown" } } });
		expect(answer.text).toContain(
			"请稍后用同一个编号查询，不要换编号重新下单。过一分钟还是不明的话，请用户到执行器的窗口按 Ctrl-C，再重新运行 run",
		);
		const found = await ask({ type: "get-order", requestId: "a" });
		expect(found).toMatchObject({ isError: false, data: { order: { state: "executed", filledSize: "3.96" } } });
		expect(found.text).not.toContain("不要换编号");
	});

	it("says that its ID is used up once it was turned down, and only then", async () => {
		const bench = await startBench();
		const { place, ask } = serve(bench);
		expect((await place({ requestId: "done" })).text).not.toContain("新编号");
		bench.clock.advance(6_000);
		bench.exchange.placeFault = "rejected";
		const answer = await place({ requestId: "a" });
		expect(answer).toMatchObject({ isError: false, data: { order: { state: "rejected" } } });
		expect(answer.text).toMatch(/没有成交（.+）。要再下请用新编号。$/);
		expect((await ask({ type: "get-order", requestId: "a" })).text).toMatch(/要再下请用新编号。$/);
		const order = bench.executor.status().recent[0];
		for (const reason of [null, `User or API Wallet ${agent(1)} does not exist.`]) {
			const settled = foundOrderAnswer("a", { ...order, state: "not-executed", reason }, 0);
			expect(settled.text).toMatch(/要再下请用新编号。$/);
		}
	});

	it("does not say that nothing was ordered when another one is being handled", async () => {
		const bench = await startBench();
		const { place } = serve(bench);
		bench.exchange.placeFault = "silent";
		const first = place({ requestId: "a" });
		while (bench.exchange.orders.length === 0) await new Promise(setImmediate);
		const other = await place({ requestId: "b" });
		expect(other).toMatchObject({ isError: true, data: { code: "BUSY" } });
		expect(other.text).toMatch(/^正在处理另一笔请求，这次没有处理。/);
		const same = await place({ requestId: "a" });
		expect(same).toMatchObject({ isError: true, data: { code: "IN_PROGRESS" } });
		expect(same.text).toBe("这一笔正在处理，可能会成交。几秒后用同一个编号查询。");
		bench.clock.advance(20_000);
		await first;
	});

	it("says when its outcome could not be written down", async () => {
		const bench = await startBench();
		const { place } = serve(bench);
		bench.exchange.onPlace = () => writeFileSync(bench.paths.journal, "");
		const answer = await place({ requestId: "a" });
		expect(answer).toMatchObject({ isError: false, data: { order: { state: "executed" }, isRecorded: false } });
		expect(answer.text).toContain("这个结果没能记进账本");
	});

	it("is not placed when it has waited longer than anybody waits for the answer", async () => {
		const bench = await startBench();
		const { place } = serve(bench);
		const now = bench.clock.wallNow();
		for (const askedAt of [now - ANSWER_TIMEOUT_MS - 1, now + ANSWER_TIMEOUT_MS + 1, Number.NaN]) {
			const answer = await place({ requestId: "a" }, askedAt);
			expect(answer).toMatchObject({ isError: true, data: { code: "NOT_SENT", detail: { reason: "too-old" } } });
		}
		expect(bench.exchange.orders).toEqual([]);
		expect(await place({ requestId: "a" }, now - ANSWER_TIMEOUT_MS)).toMatchObject({ isError: false });
	});
});

describe("a question about an order", () => {
	it("tells an ID that was never used from one that is being handled", async () => {
		const bench = await startBench();
		const { place, ask } = serve(bench);
		const question = { type: "get-order", requestId: "a" };
		const unknown = await ask(question);
		expect(unknown).toMatchObject({ isError: false, data: { order: null } });
		expect(unknown.text).toBe(
			"这个账本里没有编号 a 的记录。如果换过账户或目录，以前的订单要到 https://testnet.sairn.ai 上查。",
		);
		bench.exchange.readFaults.set("order", "silent");
		const first = place({ requestId: "a" });
		expect(await ask(question)).toMatchObject({ isError: true, data: { code: "IN_PROGRESS" } });
		expect(await place({ requestId: "a" })).toMatchObject({ isError: true, data: { code: "IN_PROGRESS" } });
		expect(await ask(question)).toMatchObject({ isError: true, data: { code: "IN_PROGRESS" } });
		bench.clock.advance(5_000);
		expect(await first).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
		expect(await ask(question)).toMatchObject({ isError: false, data: { order: null } });
	});

	it.each([undefined, 1, "", "a b", "\u001b[2J"])("needs a usable ID: %j", async (requestId) => {
		const { ask, lines } = serve(await startBench());
		const answer = await ask({ type: "get-order", requestId });
		expect(answer).toMatchObject({ isError: true, data: { code: "INVALID_REQUEST", detail: { field: "requestId" } } });
		expect(lines.join()).not.toContain("\u001b");
	});
});

describe("a look at the account", () => {
	async function holdOverview({ exchange }: Bench, ask: ReturnType<typeof serve>["ask"], at: "spotMeta" | "balances") {
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const delay = async <T>(read: Promise<T>) => {
			const value = await read;
			await held;
			return value;
		};
		const meta = exchange.readSpotMeta.bind(exchange);
		const balances = exchange.readBalances.bind(exchange);
		if (at === "spotMeta") exchange.readSpotMeta = (signal) => delay(meta(signal));
		else exchange.readBalances = (user, signal) => delay(balances(user, signal));
		const old = ask({ type: "get-account" });
		await new Promise(setImmediate);
		exchange.readSpotMeta = meta;
		exchange.readBalances = balances;
		return { old, release };
	}

	it("shows balances, prices and what is held back", async () => {
		const bench = await startBench();
		bench.exchange.balances.set(TOKEN.HYPE, { total: "3.5", hold: "1" });
		bench.exchange.markets.set("@1035", { time: 0, mark: "105", bestBid: "99.998", bestAsk: null });
		const { ask, lines } = serve(bench);
		const answer = await ask({ type: "get-account" });
		expect(answer.isError).toBe(false);
		expect(answer.text.split("\n")).toEqual([
			"余额：5,000 USDC、1 BTC、3.5 HYPE（最多可卖 2.5）（只列能交易的币）",
			"BTC：标记价 95,000，买一 95,000，卖一 95,000",
			"ETH：标记价 3,200，买一 3,200，卖一 3,200",
			"SOL：标记价 140，买一 140，卖一 140",
			"HYPE：标记价 105，买一 99.998，卖一 没有",
		]);
		expect(answer.data).toMatchObject({ usdc: { total: "5000", available: "5000" }, problem: null });
		expect(answer.data.markets).toContainEqual({
			id: HYPE,
			mark: "105",
			bestBid: "99.998",
			bestAsk: null,
			total: "3.5",
			available: "2.5",
			sellable: "2.5",
		});
		expect(JSON.stringify(answer)).not.toContain(ACCOUNT);
		expect(lines).toEqual([expect.stringMatching(/ 查看账户$/)]);
	});

	it("tells how much of a coin can be sold after the fee was taken from it", async () => {
		const bench = await startBench();
		const { place, ask } = serve(bench);
		await place({ requestId: "a" });
		const answer = await ask({ type: "get-account" });
		expect(answer.data.markets).toContainEqual(
			expect.objectContaining({ id: HYPE, total: "3.957228", available: "3.957228", sellable: "3.95" }),
		);
		expect(answer.text).toContain("3.957228 HYPE（最多可卖 3.95）");
		bench.clock.advance(6_000);
		const sale = await place({ requestId: "b", side: "sell", notional: undefined, size: "3.95" });
		expect(sale).toMatchObject({ isError: false, data: { order: { state: "executed", filledSize: "3.95" } } });
	});

	it("is taken once for everybody who asks meanwhile, and anew after that", async () => {
		const bench = await startBench();
		const { ask } = serve(bench);
		const countOf = (type: string) => bench.exchange.reads.filter((read) => read === type).length;
		const before = countOf("balances");
		const answers = await Promise.all([1, 2, 3].map(() => ask({ type: "get-account" })));
		expect(answers.map(({ isError }) => isError)).toEqual([false, false, false]);
		expect(countOf("balances")).toBe(before + 1);
		bench.exchange.readFaults.set("market", "fails");
		const failed = await Promise.all([1, 2].map(() => ask({ type: "get-account" })));
		expect(failed.map(({ data }) => data.code)).toEqual(["DATA_UNAVAILABLE", "DATA_UNAVAILABLE"]);
		bench.exchange.readFaults.delete("market");
		expect(await ask({ type: "get-account" })).toMatchObject({ isError: false });
	});

	it.each(["spotMeta", "balances"] as const)(
		"drops an old overview held at %s even if the read ignores cancellation",
		async (at) => {
			const bench = await startBench();
			const { ask, place } = serve(bench);
			await place({ requestId: "a" });
			const { exchange } = bench;
			const { old, release } = await holdOverview(bench, ask, at);

			const refused = await place({ requestId: "a", notional: "101" });
			expect(refused.data.code).toBe("REQUEST_ID_REUSED");
			const shared = ask({ type: "get-account" });
			const sale = await place({ requestId: "b", side: "sell", notional: undefined, size: "3.95" });
			expect(sale.isError).toBe(false);

			// The old read ends while a fresh one is pending. It must neither spend more nor clear the new one.
			exchange.readFaults.set("spotMeta", "silent");
			const fresh = ask({ type: "get-account" });
			await new Promise(setImmediate);
			const asked = exchange.reads.length;
			release();
			expect(await old).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
			expect(await shared).toEqual(await old);
			const same = ask({ type: "get-account" });
			await new Promise(setImmediate);
			expect(exchange.reads).toHaveLength(asked);
			bench.clock.advance(5_000);
			expect(await same).toEqual(await fresh);
		},
	);

	it.each([0, 4])("never delivers a stale success after the sale (balance delayed by %i microtasks)", async (delay) => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		await place({ requestId: "a" });
		const { old, release } = await holdOverview(bench, ask, "balances");
		const events: string[] = [];
		const arrived = old.then((reply) => {
			if (reply.isError) expect(reply.data.code).toBe("DATA_UNAVAILABLE");
			else events.push("balance");
		});
		// Finish the read in the same turn as the sell, on either side of the last await in the service.
		function deliver(remaining: number) {
			if (remaining === 0) release();
			else queueMicrotask(() => deliver(remaining - 1));
		}
		bench.exchange.onPlace = () => deliver(delay);
		const sale = await place({ requestId: "b", side: "sell", notional: undefined, size: "3.95" });
		expect(sale.isError).toBe(false);
		events.push("sale");
		await arrived;
		expect(events.at(-1)).toBe("sale");
	});

	it("does not start another batch when the market list arrives after the read deadline", async () => {
		const bench = await startBench();
		const { ask } = serve(bench);
		const { old, release } = await holdOverview(bench, ask, "spotMeta");
		bench.clock.advance(5_000);
		expect(await old).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
		const asked = bench.exchange.reads.length;
		release();
		await new Promise(setImmediate);
		expect(bench.exchange.reads).toHaveLength(asked);
		expect(await ask({ type: "get-account" })).toMatchObject({ isError: false });
	});

	it.each(["lookup", "repeat", "another order"])("refreshes balances when %s settles a late fill", async (via) => {
		const bench = await startBench();
		const { exchange } = bench;
		const { ask, place } = serve(bench);
		const delayed: Parameters<typeof exchange.placeSpotIoc>[0][] = [];
		exchange.onPlace = (order) => delayed.push(order);
		exchange.placeFault = "request-lost";
		expect(await place({ requestId: "a" })).toMatchObject({ data: { order: { state: "unknown" } } });
		exchange.onPlace = null;
		const { old, release } = await holdOverview(bench, ask, "balances");

		// The original request reaches the fake venue after the overview read the balance.
		await exchange.placeSpotIoc(delayed[0], new AbortController().signal);
		if (via === "another order") {
			expect(await place({ requestId: "b", notional: "1200" })).toMatchObject({ data: { code: "ORDER_LIMIT" } });
		} else {
			const answer =
				via === "lookup" ? await ask({ type: "get-order", requestId: "a" }) : await place({ requestId: "a" });
			expect(answer.data.order).toMatchObject({ state: "executed" });
		}
		const fresh = ask({ type: "get-account" });
		release();
		expect((await fresh).data.markets).toContainEqual(expect.objectContaining({ id: HYPE, total: "3.957228" }));
		expect(await old).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
		expect(exchange.orders).toHaveLength(1);
	});

	it("is taken anew after an order, although one from before it is still under way", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		const countOf = () => bench.exchange.reads.filter((read) => read === "spotMeta").length;
		await place({ requestId: "a" });
		bench.exchange.readFaults.set("spotMeta", "silent");
		const old = ask({ type: "get-account" });
		await new Promise(setImmediate);
		bench.exchange.readFaults.clear();
		await place({ requestId: "b", side: "sell", notional: undefined, size: "3.95" });
		const fresh = await ask({ type: "get-account" });
		expect(fresh.data.markets).toContainEqual(expect.objectContaining({ id: HYPE, total: "0.007228" }));

		// The old deadline must not interrupt a later read or its sharing.
		bench.clock.advance(1_000);
		bench.exchange.readFaults.set("spotMeta", "silent");
		const next = ask({ type: "get-account" });
		await new Promise(setImmediate);
		const asked = countOf();
		bench.clock.advance(4_000);
		expect(await old).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
		const same = ask({ type: "get-account" });
		await new Promise(setImmediate);
		expect(countOf()).toBe(asked);
		bench.clock.advance(1_000);
		expect(await next).toEqual(await same);
	});

	it("drops an already computed balance if an order settles before the service receives it", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		const before = await views.readAccountView(bench.exchange, bench.clock, ACCOUNT);
		let deliver = () => {};
		const delayed = new Promise<views.AccountView>((resolve) => {
			deliver = () => resolve(before);
		});
		const read = vi.spyOn(views, "readAccountView").mockReturnValueOnce(delayed);
		const old = ask({ type: "get-account" });
		read.mockRestore();

		expect((await place({ requestId: "a" })).isError).toBe(false);
		deliver();
		expect(await old).toMatchObject({ isError: true, data: { code: "DATA_UNAVAILABLE" } });
	});

	it("keeps sharing a pending balance when the order never left the executor", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		const { old, release } = await holdOverview(bench, ask, "balances");
		bench.exchange.placeFault = "not-sent";
		expect(await place({ requestId: "a" })).toMatchObject({ data: { code: "NOT_SENT" } });

		const reads = bench.exchange.reads.length;
		const joined = ask({ type: "get-account" });
		release();
		expect(await old).toMatchObject({ isError: false });
		expect(await joined).toEqual(await old);
		expect(bench.exchange.reads).toHaveLength(reads);
	});

	it("shares a refresh started at invalidation, before the old waiters unwind", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		const { old, release } = await holdOverview(bench, ask, "spotMeta");
		const refreshes: ReturnType<typeof holdOverview>[] = [];
		bench.executor.untilOrderChange.addEventListener(
			"abort",
			() => {
				refreshes.push(holdOverview(bench, ask, "balances"));
			},
			{ once: true },
		);

		expect((await place({ requestId: "a" })).isError).toBe(false);
		expect(refreshes).toHaveLength(1);
		const refresh = await refreshes[0];
		release();
		expect(await old).toMatchObject({ data: { code: "DATA_UNAVAILABLE" } });
		const reads = bench.exchange.reads.length;
		const joined = ask({ type: "get-account" });
		refresh.release();
		const answer = await refresh.old;
		expect(answer.isError).toBe(false);
		expect(answer.data.markets).toContainEqual(expect.objectContaining({ id: HYPE, total: "3.957228" }));
		expect(await joined).toEqual(answer);
		expect(bench.exchange.reads).toHaveLength(reads);
	});

	it("is not taken anew for an order that was sent before", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		await place({ requestId: "a" });
		bench.exchange.readFaults.set("market", "silent");
		const first = ask({ type: "get-account" });
		await new Promise(setImmediate);
		const asked = bench.exchange.reads.length;
		expect(await place({ requestId: "a" })).toMatchObject({ data: { isRepeat: true } });
		const second = ask({ type: "get-account" });
		await new Promise(setImmediate);
		expect(bench.exchange.reads).toHaveLength(asked);
		bench.clock.advance(5_000);
		expect(await first).toEqual(await second);
	});

	it.each([
		["LEGAL_NOT_ALLOWED", (bench: Bench) => Object.assign(bench.exchange.permissions, { legalAllowed: false })],
		["ACCOUNT_MODE", (bench: Bench) => Object.assign(bench.exchange, { mode: "unifiedAccount" })],
		["REQUEST_BUDGET", (bench: Bench) => Object.assign(bench.exchange, { requestBudget: 999 })],
	])("tells what keeps the account from buying: %s", async (code, change) => {
		const bench = await startBench();
		change(bench);
		const answer = await serve(bench).ask({ type: "get-account" });
		expect(answer).toMatchObject({ isError: false, data: { problem: { code } } });
		expect(answer.text).toContain("现在不能买入：");
	});

	it.each([
		["no authorization", new Bench(), "NOT_AUTHORIZED"],
		["no answer about the market", null, "DATA_UNAVAILABLE"],
	])("is refused with %s", async (_, unauthorized, code) => {
		const bench = unauthorized ?? (await startBench());
		if (unauthorized) await bench.open();
		else bench.exchange.readFaults.set("market", "fails");
		expect(await serve(bench).ask({ type: "get-account" })).toMatchObject({ isError: true, data: { code } });
	});

	it("is left for later when a sell could need the questions", async () => {
		const bench = await startBench();
		bench.exchange.capacityWait = 7_000;
		const reads = bench.exchange.reads.length;
		const answer = await serve(bench).ask({ type: "get-account" });
		expect(answer).toMatchObject({ isError: true, data: { code: "TOO_FREQUENT", retryAfterMs: 7_000 } });
		expect(bench.exchange.reads).toHaveLength(reads);
	});

	it.each([
		["a missing market", (bench: Bench) => bench.exchange.readFaults.set("spotMeta", "fails"), "spot-meta"],
		[
			"a standing that is none",
			(bench: Bench) => Object.assign(bench.exchange, { requestBudget: Number.NaN }),
			"account",
		],
	])("names what was missing: %s", async (_, change, source) => {
		const bench = await startBench();
		change(bench);
		const answer = await serve(bench).ask({ type: "get-account" });
		expect(answer.data).toMatchObject({ code: "DATA_UNAVAILABLE", detail: { source } });
	});
});

describe("the status and the stop", () => {
	it("are told as facts and as text, without the key's address", async () => {
		const bench = await startBench();
		const { place, ask, lines } = serve(bench);
		await place({ requestId: "a" });
		const status = await ask({ type: "get-status" });
		expect(status).toMatchObject({
			isError: false,
			data: {
				network: "testnet",
				buying: "allowed",
				validUntil: new Date(bench.clock.wallNow() + 30 * DAY).toISOString(),
				usage: { spentUsd: "99", orders: 1 },
				recent: [{ requestId: "a" }],
				unresolved: [],
				otherTrades: null,
				shouldRevoke: false,
			},
		});
		expect(status.text).toContain("状态：本地允许尝试买入");
		expect(JSON.stringify(status)).not.toContain(agent(1));
		expect(lines.at(-1)).toMatch(/ 查看状态$/);

		const stop = await ask({ type: "stop-buying" });
		expect(stop).toEqual({
			isError: false,
			text: "已停止买入，要由人重新授权才能恢复。卖出不受影响。",
			data: { isDurable: true, mayOthersBuy: false, buyInFlight: null, seesOrders: true },
		});
		expect(existsSync(bench.paths.permit)).toBe(false);
		expect(bench.entries.at(-1)).toMatchObject({ type: "stopped", data: { by: "ai" } });
	});

	it("tell that the exchange does not know the key any more, to a buy, a sell and whoever asks", async () => {
		const bench = await startBench();
		const { place, ask } = serve(bench);
		const gone = "交易所上已经没有这把钥匙的授权，买卖都会被拒绝";
		bench.exchange.permissions.agentValidUntil = null;
		const buy = await place({ requestId: "a" });
		expect(buy).toMatchObject({ isError: true, data: { code: "NOT_AUTHORIZED", detail: { reason: "approval-gone" } } });
		expect(buy.text).toContain(`${gone}。要恢复买入，请用户先到执行器的窗口按 Ctrl-C，再运行 authorize 重新授权`);
		const status = await ask({ type: "get-status" });
		expect(status.data).toMatchObject({ buying: "approval-gone" });
		expect(status.text).toContain(`状态：${gone}`);
		expect(status.text).toMatch(
			/要恢复买入，用户先到执行器的窗口按 Ctrl-C（如果开着）.*\n {2}.* authorize --directory /,
		);
		bench.exchange.placeSpotIoc = async () => {
			return { kind: "rejected", reason: `User or API Wallet ${agent(1)} does not exist.` };
		};
		const sale = await place({ requestId: "b", side: "sell", notional: undefined, size: "1", market: "spot:BTC/USDC" });
		expect(sale).toMatchObject({ isError: false, data: { order: { state: "rejected" } } });
		expect(sale.text).toContain("没有成交（当时交易所上没有这把钥匙的授权）。请用户先到执行器的窗口按 Ctrl-C");
		expect(sale.text).toContain("在那之前换编号也没有用");
		expect(sale.text).not.toContain("要再下请用新编号");
	});

	it.each([
		`User or API Wallet ${agent(1)} does not exist.`,
		`Must deposit before performing actions. User: ${agent(1)}`,
	])("ask for a new key after %s, until there is one", async (reason) => {
		const bench = await startBench();
		const placeSpotIoc = bench.exchange.placeSpotIoc.bind(bench.exchange);
		bench.exchange.placeSpotIoc = async () => ({ kind: "rejected", reason });
		const sale = { side: "sell", notional: undefined, size: "0.1", market: "spot:BTC/USDC" };
		const askAgain = async (service = serve(bench)) => {
			const repeated = await service.place({ requestId: "a", ...sale });
			const found = await service.ask({ type: "get-order", requestId: "a" });
			return [repeated.text, found.text];
		};
		expect((await serve(bench).place({ requestId: "a", ...sale })).text).toContain("在那之前换编号也没有用");
		for (const text of await askAgain()) expect(text).toContain("在那之前换编号也没有用");

		await bench.open();
		bench.clock.advance(60_000);
		await bench.authorize(2);
		await bench.open();
		bench.exchange.placeSpotIoc = placeSpotIoc;
		for (const text of await askAgain()) {
			expect(text).toMatch(/没有成交（当时.+）。要再下请用新编号。$/);
		}
		const status = await serve(bench).ask({ type: "get-status" });
		expect(status.text).toContain("状态：本地允许尝试买入");
		expect(status.text).not.toContain("买卖都会被拒绝");
		const anew = await serve(bench).place({ requestId: "b", ...sale });
		expect(anew).toMatchObject({ data: { order: { state: "executed" } } });
	});

	it("name a buy that is on its way", async () => {
		const bench = await startBench();
		const { place, ask } = serve(bench);
		bench.exchange.placeFault = "silent";
		const buy = place({ requestId: "a" });
		while (bench.exchange.orders.length === 0) await new Promise(setImmediate);
		const stop = await ask({ type: "stop-buying" });
		expect(stop).toMatchObject({ isError: false, data: { buyInFlight: "a" } });
		expect(stop.text).toContain("编号 a 的买入已经发给交易所，撤不回来");
		bench.clock.advance(20_000);
		await buy;
	});

	it.each([
		[{ isDurable: false }, true, "买入已经停止，但不能确认已经写进磁盘"],
		[{ isDurable: false, mayOthersBuy: true }, true, "不能确认买入已经停止，别的执行器可能还在买入"],
		[{ seesOrders: false }, false, "已停止买入，要由人重新授权才能恢复。卖出不受影响。这个目录已经不归这个执行器"],
	])("tell what is not certain about a stop: %j", (more, isError, text) => {
		const answer = stopAnswer({ isDurable: true, mayOthersBuy: false, buyInFlight: null, seesOrders: true, ...more });
		expect(answer.isError).toBe(isError);
		expect(answer.text.startsWith(text)).toBe(true);
	});

	it("explain a config.json that cannot be used", async () => {
		const bench = await startBench();
		writeFileSync(bench.paths.config, "{", { mode: 0o600 });
		expect(await serve(bench).ask({ type: "get-status" })).toEqual({
			isError: true,
			text: "config.json 里的限额设置有误：not-json",
			data: { code: "STATUS_UNREADABLE" },
		});
	});
});

describe("whatever else comes in", () => {
	it.each([null, 1, "stop", [], {}, { type: "authorize" }, { type: "settle" }, { type: "constructor" }])(
		"is refused: %j",
		async (request) => {
			const bench = await startBench();
			const before = bench.entries;
			const answer = await serve(bench).ask(request);
			expect(answer).toMatchObject({ isError: true, data: { code: "INVALID_REQUEST", detail: { field: "type" } } });
			expect(bench.entries).toEqual(before);
		},
	);

	it("shows a bug on the terminal and gives no answer", async () => {
		const bench = await startBench();
		const { ask, lines } = serve(bench);
		bench.executor.findOrder = () => Promise.reject(new TypeError("broken"));
		await expect(ask({ type: "get-order", requestId: "a" })).rejects.toThrow("broken");
		expect(lines.join("\n")).toContain("查订单 a → 程序内部错误：TypeError: broken");
		bench.executor.status = () => {
			throw new TypeError("also broken");
		};
		await expect(ask({ type: "get-status" })).rejects.toThrow("also broken");
	});
});

describe("guidance before an order", () => {
	it.each([
		[{ maxOrderUsd: "11.99" }, "order-limit", "单笔上限"],
		[{ maxDailyBuyUsd: "10" }, "daily-limit", "可用额度"],
		[{ maxDailyBuyOrders: 0 }, "order-count-limit", "笔数上限"],
		[{ maxDailyBuySends: 0 }, "send-count-limit", "发送次数上限"],
		[{ markets: [] }, "no-markets", "没有开放"],
	] as const)(
		"tells when a setting rules out every buy, even before the first one: %j",
		async (limits, buying, reason) => {
			const bench = await startBench();
			const { ask } = serve(bench);
			writeFileSync(bench.paths.config, JSON.stringify(limits), { mode: 0o600 });
			const reads = bench.exchange.reads.length;
			const status = await ask({ type: "get-status" });
			expect(status.data.buying).toBe(buying);
			expect(status.text).toContain(reason);
			expect(status.text).not.toContain("状态：本地允许尝试买入");
			expect(status.text).not.toContain("可以买入");
			expect(bench.exchange.reads).toHaveLength(reads);
			expect((await bench.sell()).kind).toBe("order");
			await ask({ type: "stop-buying" });
			expect(bench.executor.status().buying).toBe("stopped");
		},
	);

	it("does not promise that a 12.20 USDC budget fits a whole size step", async () => {
		const bench = await startBench();
		writeFileSync(bench.paths.config, '{"maxDailyBuyUsd":"12.2","markets":["spot:BTC/USDC"]}', { mode: 0o600 });
		const { ask } = serve(bench);
		bench.exchange.reads.length = 0;
		const answer = await ask({ type: "get-status" });
		expect(answer.data.buying).toBe("allowed");
		expect(answer.text).toContain("取整后仍须满足最低金额和上限");
		expect(bench.exchange.reads).toHaveLength(0);
		for (const [size, code] of [
			["0.00012", "BELOW_MINIMUM"],
			["0.00013", "DAILY_LIMIT"],
		]) {
			const result = await bench.submit({ side: "buy", size, limitPrice: "95000" });
			expect(result).toMatchObject({ refusal: { code } });
		}
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("recognizes the exact buy minimum, a reduced budget and its rolling recovery", async () => {
		const bench = await startBench();
		const { ask, place } = serve(bench);
		writeFileSync(bench.paths.config, '{"maxDailyBuyUsd":"111"}', { mode: 0o600 });
		await place({ requestId: "a" });
		const status = await ask({ type: "get-status" });
		expect(status.data).toMatchObject({ buying: "allowed", usage: { remainingUsd: "12", intervalRemainingMs: 5_000 } });
		expect(status.text).toContain("再等 5 秒");
		bench.clock.advance(5_000);
		writeFileSync(bench.paths.config, '{"maxDailyBuyUsd":"110.99"}');
		expect((await ask({ type: "get-status" })).data).toMatchObject({
			buying: "daily-limit",
			usage: { remainingUsd: "11.99", intervalRemainingMs: 0 },
		});
		await bench.open();
		expect(bench.executor.status().buying).toBe("daily-limit");
		bench.clock.advance(DAY + 20_000);
		expect(bench.executor.status().buying).toBe("allowed");
	});

	it("does not suggest selling a partial fill that falls under the minimum at the protected price", async () => {
		const bench = new Bench();
		await bench.open();
		await bench.authorize();
		const { ask } = serve(bench);
		bench.exchange.setPrice("@1054", "50000");
		bench.exchange.liquidity = "0.0001";
		expect(await bench.buy("15")).toMatchObject({ order: { filledSize: "0.0001" } });
		bench.exchange.reads.length = 0;
		const account = await ask({ type: "get-account" });
		expect(account.data.markets).toContainEqual(
			expect.objectContaining({
				id: "spot:BTC/USDC",
				available: "0.00009993",
				sellable: "0",
				sellIssue: { code: "BELOW_MINIMUM", notional: "4.365", minimum: "10" },
			}),
		);
		expect(account.text).toContain("低于最低卖出金额 10 USDC");
		expect(account.text).not.toContain("最多可卖 0.00009");
		expect(bench.exchange.reads.slice().sort()).toEqual(["balances", "market", "spotMeta", "standing"]);
		expect(await bench.sell("0.00009")).toMatchObject({
			refusal: { code: "BELOW_MINIMUM", detail: { notional: "4.365" } },
		});
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("prices only the free part of a held balance and treats the exact minimum as sellable", async () => {
		const bench = await startBench();
		const { ask } = serve(bench);
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0.9998" });
		bench.exchange.setPrice("@1054", "50000");
		const below = await ask({ type: "get-account" });
		expect(below.text).toContain("1 BTC（可用 0.0002）");
		expect(below.data.markets).toContainEqual(
			expect.objectContaining({
				id: "spot:BTC/USDC",
				sellable: "0",
				available: "0.0002",
				sellIssue: { code: "BELOW_MINIMUM", notional: "9.7", minimum: "10", sizeAtBid: "0.0002" },
			}),
		);
		// The protected price rounds up to 50000, so the value at that price is exactly 10.
		bench.exchange.setPrice("@1054", "51546");
		expect((await ask({ type: "get-account" })).data.markets).toContainEqual(
			expect.objectContaining({
				id: "spot:BTC/USDC",
				sellable: "0.0002",
				available: "0.0002",
			}),
		);
	});

	it.each([-6_000, 6_000, 60_000])(
		"estimates a sale with %i ms of clock skew and rechecks at submission",
		async (offset) => {
			const bench = await startBench();
			bench.exchange.timeOffset = offset;
			const { ask } = serve(bench);
			bench.exchange.reads.length = 0;
			const answer = await ask({ type: "get-account" });
			expect(bench.exchange.reads.slice().sort()).toEqual(["balances", "market", "spotMeta", "standing"]);
			const sold = await bench.sell();
			expect(sold).toMatchObject({ order: { state: "executed" } });
			expect(answer.data.markets).toContainEqual(
				expect.objectContaining({ id: "spot:BTC/USDC", sellable: "1", quoteTimeMismatch: true }),
			);
			expect(answer.text).toContain("盘口时间与本机时间不一致");
			expect(answer.text).toContain("交易所时间");
		},
	);

	it("distinguishes a user limit at the bid from the default sale below the minimum", async () => {
		const bench = await startBench();
		const { ask } = serve(bench);
		bench.exchange.setPrice("@1054", "51000");
		bench.exchange.balances.set(TOKEN.BTC, { total: "0.000209", hold: "0" });
		const answer = await ask({ type: "get-account" });
		expect(answer.data.markets).toContainEqual(
			expect.objectContaining({
				id: "spot:BTC/USDC",
				sellable: "0",
				sellIssue: { code: "BELOW_MINIMUM", notional: "9.894", minimum: "10", sizeAtBid: "0.0002" },
			}),
		);
		expect(answer.text).toContain("由用户决定是否指定更高的卖出限价");
		expect(await bench.sell("0.0002")).toMatchObject({ refusal: { code: "BELOW_MINIMUM" } });
		expect(await bench.sell("0.0002", { limitPrice: "51000" })).toMatchObject({ order: { state: "executed" } });
		expect(bench.exchange.orders).toHaveLength(1);
	});

	it("distinguishes dust, unavailable quotes and a tradable balance without hiding the holding", async () => {
		const bench = await startBench();
		const { ask } = serve(bench);
		const btc = async () => (await ask({ type: "get-account" })).data.markets;
		bench.exchange.balances.set(TOKEN.BTC, { total: "0.000009", hold: "0" });
		expect(await btc()).toContainEqual(
			expect.objectContaining({ sellable: "0", sellIssue: { code: "BELOW_SIZE_STEP" } }),
		);
		bench.exchange.balances.set(TOKEN.BTC, { total: "1", hold: "0" });
		for (const age of [5_001, -5_001]) {
			bench.exchange.bookAge = age;
			expect(await btc()).toContainEqual(
				expect.objectContaining({ total: "1", sellable: "1", quoteTimeMismatch: true }),
			);
			expect(await bench.sell()).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
			expect(bench.exchange.orders).toHaveLength(0);
		}
		bench.exchange.bookAge = 0;
		bench.exchange.markets.set("@1054", { time: 0, mark: "10", bestBid: null, bestAsk: "10" });
		expect(await btc()).toContainEqual(expect.objectContaining({ sellIssue: { code: "PRICE_UNAVAILABLE" } }));
		bench.exchange.setPrice("@1054", "10");
		expect(await btc()).toContainEqual(
			expect.objectContaining({ sellIssue: { code: "BELOW_MINIMUM", notional: "9.7", minimum: "10", sizeAtBid: "1" } }),
		);
		bench.exchange.setPrice("@1054", "11");
		expect(await btc()).toContainEqual(expect.objectContaining({ id: "spot:BTC/USDC", sellable: "1" }));
	});
});

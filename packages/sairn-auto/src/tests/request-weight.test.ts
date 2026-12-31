import { describe, expect, it } from "vitest";
import { readAccountView } from "../account-view.ts";
import { Executor } from "../executor.ts";
import { createPost } from "../hyperliquid/http.ts";
import { RequestWeight, weightOf } from "../hyperliquid/request-weight.ts";
import { TestnetPort } from "../hyperliquid/testnet-port.ts";
import { createAgentKey, readAgentKey } from "../keys/agent-key.ts";
import { FakeExchange } from "../testing/fake-exchange.ts";
import { ManualClock } from "../testing/manual-clock.ts";
import { FakeHyperliquid } from "./fake-hyperliquid.ts";
import { ACCOUNT, DAY, START, temporaryDirectory } from "./harness.ts";

describe("what was asked in the last minute", () => {
	it("counts each question as the exchange does", () => {
		const weights = { l2Book: 2, orderStatus: 2, exchangeStatus: 2, userRole: 60, legalCheck: 20, spotMeta: 20 };
		for (const [type, weight] of Object.entries(weights)) expect(weightOf(type)).toBe(weight);
		for (const type of ["clearinghouseState", "spotClearinghouseState"]) expect(weightOf(type)).toBe(2);
	});

	it("leaves room below 590 and says when there is room again", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		expect(weight.waitForCapacity()).toBe(0);
		weight.add(240);
		clock.advance(10_000);
		weight.add(350);
		expect(weight.waitForCapacity()).toBe(0);
		clock.advance(5_000);
		weight.addFills(1);
		expect(weight.waitForCapacity()).toBe(45_000);
		clock.advance(44_999);
		expect(weight.waitForCapacity()).toBe(1);
		clock.advance(1);
		expect(weight.waitForCapacity()).toBe(0);
	});

	it("adjusts only the answering list and expires each charge with the original request", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		weight.add(589);
		const first = weight.addFills(2_000);
		clock.advance(10_000);
		const second = weight.addFills(2_000);
		second(0);
		first(21);
		expect(weight.waitForCapacity()).toBe(50_000);
		clock.advance(50_000);
		weight.add(590);
		expect(weight.waitForCapacity()).toBe(0);
	});

	it("does not lose the reserve for a sale when the wall clock jumps ahead and back", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		weight.add(600);
		clock.advance(1);
		clock.shiftWall(60_000);
		expect(weight.waitForCapacity()).toBe(59_999);
		weight.add(1);
		clock.shiftWall(-60_000);
		expect(weight.waitForCapacity()).toBe(59_999);
		clock.advance(59_999);
		expect(weight.waitForCapacity()).toBe(0);
	});

	it("waits for as many of them as it takes", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		for (let index = 0; index < 5; index += 1) {
			weight.add(300);
			clock.advance(1_000);
		}
		expect(weight.waitForCapacity()).toBe(58_000);
		weight.addFills(6_000);
		expect(weight.waitForCapacity()).toBe(59_000);
	});
});

describe("what the executor asks", () => {
	it("leaves enough of a minute's 1,200 for a sell after a look and a first buy", async () => {
		const clock = new ManualClock(START);
		const hyperliquid = new FakeHyperliquid(new FakeExchange(clock), ACCOUNT);
		const post = createPost(await hyperliquid.start());
		const directory = temporaryDirectory();
		const portOf = () => new TestnetPort({ post, clock, findWallet: (agent) => readAgentKey(directory, agent) });
		/** What the exchange counts for everything that `ask` leads to. */
		const weigh = async (ask: () => Promise<unknown>) => {
			const [asked, sent] = [hyperliquid.questions.length, hyperliquid.orders.length];
			const answer = await ask();
			const questions = hyperliquid.questions.slice(asked).map(({ type }) => weightOf(String(type)));
			const orders = hyperliquid.orders.length - sent;
			return { answer, weight: questions.reduce((sum, weight) => sum + weight, orders) };
		};
		try {
			const agent = createAgentKey(directory);
			hyperliquid.agents.set(agent, clock.wallNow() + 30 * DAY);
			const first = await Executor.open({ directory, port: portOf(), clock });
			expect(await first.authorize({ account: ACCOUNT, agent })).toMatchObject({ kind: "authorized" });
			await first.close();

			// Nothing that was asked when it opened is of use to the first buy.
			hyperliquid.answers.set("extraAgents", null).set("userRole", null);
			const port = portOf();
			const executor = await Executor.open({ directory, port, clock });
			hyperliquid.answers.clear();
			const look = await weigh(() => readAccountView(portOf(), clock, ACCOUNT));
			const market = "spot:HYPE/USDC";
			const buy = await weigh(() => executor.submit({ requestId: "a", market, side: "buy", notional: "100" }));
			// Long enough for the list of markets to be asked for again.
			clock.advance(11 * 60_000);
			const sell = await weigh(() => executor.submit({ requestId: "b", market, side: "sell", size: "1" }));
			await executor.close();
			for (const { answer } of [buy, sell]) expect(answer).toMatchObject({ order: { state: "executed" } });
			// The longest list of fills that the exchange gives, 2,000, counts 100 more.
			expect([look.weight, buy.weight + 100, sell.weight]).toEqual([110, 431, 69]);
			expect(590 + 110 + 431 + 69).toBe(1_200);
		} finally {
			await hyperliquid.stop();
		}
	});
});

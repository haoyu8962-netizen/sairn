import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { Store } from "../journal/store.ts";
import { createServer } from "../mcp/server.ts";
import { ExecutorTools } from "../mcp/tools.ts";
import type { ExecutorAnswer } from "../socket/protocol.ts";
import { listenOnSocket } from "../socket/server.ts";
import { Bench, startBench, temporaryDirectory } from "./harness.ts";

const ANSWER: ExecutorAnswer = { isError: false, text: "好", data: { a: 1 } };

/** Something that answers on the socket in the executor's place, and the tools that ask it. */
async function withListener(answer: (request: unknown) => unknown, timeoutMs = 2_000) {
	const directory = temporaryDirectory();
	const requests: unknown[] = [];
	const listener = await listenOnSocket(directory, async (request) => {
		requests.push(request);
		return answer(request);
	});
	return { directory, requests, listener, tools: new ExecutorTools(directory, timeoutMs) };
}

/** The directory of an executor that was authorized and has ended. */
async function endedExecutor() {
	const bench = await startBench();
	await bench.executor.close();
	return bench;
}

describe("the tools of the AI's process", () => {
	it("pass every question on and give back the answer as it is", async () => {
		const { tools, requests, listener } = await withListener(() => ANSWER);
		const before = Date.now();
		const order = { requestId: "a", side: "buy" };
		const answers = [
			await tools.getStatus(),
			await tools.getAccount(),
			await tools.placeOrder(order),
			await tools.getOrder("a"),
			await tools.stopBuying(),
		];
		expect(answers).toEqual([ANSWER, ANSWER, ANSWER, ANSWER, ANSWER]);
		expect(requests).toEqual([
			{ type: "get-status" },
			{ type: "get-account" },
			{ type: "place-order", order, askedAt: expect.any(Number) },
			{ type: "get-order", requestId: "a" },
			{ type: "stop-buying" },
		]);
		const { askedAt } = requests[2] as { askedAt: number };
		expect(askedAt).toBeGreaterThanOrEqual(before);
		expect(askedAt).toBeLessThanOrEqual(Date.now());
		await listener.close();
	});

	it("say that nothing was done when no executor is running", async () => {
		const tools = new ExecutorTools(temporaryDirectory());
		for (const answer of [await tools.placeOrder({}), await tools.getOrder("a"), await tools.getAccount()]) {
			expect(answer).toMatchObject({ isError: true, data: { code: "EXECUTOR_NOT_RUNNING" } });
			expect(answer.text).toContain("这次什么都没有做");
			expect(answer.text).toContain("不要替用户启动");
			expect(answer.text).toMatch(/cli\/main\.ts'? run --directory \//);
			expect(answer.text).toContain("还没有授权的话要先授权，先看 get_status。");
		}
	});

	it.each([
		["ends without an answer", () => Promise.reject(new Error("broken")), 2_000],
		["takes too long", () => wait(150), 30],
		["answers something else", () => ({ isError: false, text: "好" }), 2_000],
		["answers with a list", () => ({ isError: false, text: "好", data: [] }), 2_000],
	])("never take an order for unsent when the executor %s", async (_, answer, timeoutMs) => {
		const { tools, listener } = await withListener(answer, timeoutMs);
		const placed = await tools.placeOrder({ requestId: "a" });
		expect(placed).toMatchObject({ isError: true, data: { code: "RESULT_UNKNOWN" } });
		expect(placed.text).toContain("可能已经发出，也可能没有");
		for (const asked of [await tools.getOrder("a"), await tools.getAccount(), await tools.getStatus()]) {
			expect(asked).toMatchObject({ isError: true, data: { code: "NO_ANSWER" } });
		}
		await listener.close();
	});

	it("name `run` only when an authorization is in force", async () => {
		const bench = new Bench();
		bench.clock.advance(Date.now() - bench.clock.wallNow());
		for (const [change, buying, isNamed] of [
			[() => undefined, "not-authorized", false],
			[() => bench.authorize(), "allowed", true],
			[() => rmSync(bench.paths.permit), "stopped", true],
		] as const) {
			await bench.open();
			await change();
			await bench.executor.close();
			const answer = await new ExecutorTools(bench.directory).getStatus();
			expect(answer.data).toMatchObject({ code: "EXECUTOR_NOT_RUNNING", buying });
			expect(/cli\/main\.ts'? run --directory \//.test(answer.text)).toBe(isNamed);
		}
	});

	it("reject a mainnet journal without offering testnet commands and still stop the chosen directory", async () => {
		const directory = temporaryDirectory();
		const store = Store.open(directory, { network: "mainnet", now: Date.now });
		store.close();
		const tools = new ExecutorTools(directory);
		const status = await tools.getStatus();
		expect(status).toMatchObject({ isError: true, data: { code: "WRONG_NETWORK", network: "mainnet" } });
		expect(status.text).toContain("主网");
		expect(status.text).not.toContain("--directory");
		const { permit } = directoryPaths(directory);
		writeFileSync(permit, "x", { mode: 0o600 });
		const stop = await tools.stopBuying();
		expect(existsSync(permit)).toBe(false);
		expect(stop).toMatchObject({ isError: true, data: { code: "WRONG_NETWORK", network: "mainnet", stop: "stopped" } });
		expect(stop.text).toContain("未确认测试网已停止");
	});

	it("read the status from the disk when no executor is running", async () => {
		const { directory } = await endedExecutor();
		const answer = await new ExecutorTools(directory).getStatus();
		expect(answer).toMatchObject({
			isError: false,
			data: { code: "EXECUTOR_NOT_RUNNING", buying: "expired", network: "testnet" },
		});
		expect(answer.text).toContain("现在不能下单");
		expect(answer.text).toContain("网络：测试网");
		// What comes first is a new authorization, so that is the only command that is named.
		expect(answer.text).toMatch(/cli\/main\.ts'? authorize --directory \//);
		expect(answer.text).not.toMatch(/cli\/main\.ts'? run --directory \//);
		const empty = await new ExecutorTools(temporaryDirectory()).getStatus();
		expect(empty.text).toContain("还没有授权");
		expect(empty.text).toMatch(/cli\/main\.ts'? authorize --directory \//);
		writeFileSync(directoryPaths(directory).journal, "x\n");
		const damaged = await new ExecutorTools(directory).getStatus();
		expect(damaged).toMatchObject({ isError: true, data: { code: "EXECUTOR_NOT_RUNNING" } });
		expect(damaged.text).toContain("账本已损坏");
	});
});

describe("stop_buying", () => {
	it("does not confirm a testnet stop in a directory with no journal", async () => {
		const tools = new ExecutorTools(temporaryDirectory());
		const answer = await tools.stopBuying();
		expect(answer).toMatchObject({
			isError: true,
			data: { code: "NOT_CONFIRMED", network: null, stop: "none", seesOrders: false },
		});
		expect(answer.text).toContain("无法核对是否有未决买入");
		expect(answer.text).not.toContain("已停止买入");
	});

	it.each(["missing", "damaged"])(
		"separates permit removal from an unknown last buy when the journal is %s",
		async (fault) => {
			const { directory, paths } = await endedExecutor();
			if (fault === "missing") rmSync(paths.journal);
			else writeFileSync(paths.journal, "broken\n");
			const tools = new ExecutorTools(directory);
			for (const stop of ["stopped", "none"]) {
				const answer = await tools.stopBuying();
				expect(existsSync(paths.permit)).toBe(false);
				expect(answer).toMatchObject({
					isError: true,
					data: { code: "NOT_CONFIRMED", stop, seesOrders: false, buyInFlight: null },
				});
				expect(answer.text).toContain("无法核对是否有未决买入");
				expect(answer.text).not.toContain("本来就不会买入");
			}
		},
	);

	it("removes the permit before it asks the executor, and tells what the executor says", async () => {
		const seen: boolean[] = [];
		const { tools, directory, listener } = await withListener(() => {
			seen.push(existsSync(directoryPaths(directory).permit));
			return ANSWER;
		});
		writeFileSync(directoryPaths(directory).permit, "x", { mode: 0o600 });
		expect(await tools.stopBuying()).toEqual(ANSWER);
		expect(seen).toEqual([false]);
		await listener.close();
	});

	it("still reports an unresolved buy after a stop without the socket, including repeated stops", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		expect(await bench.buy()).toMatchObject({ order: { state: "unknown" } });
		await bench.executor.close();
		const tools = new ExecutorTools(bench.directory);
		for (const stop of ["stopped", "none"]) {
			const result = await tools.stopBuying();
			expect(result.data).toMatchObject({ stop, network: "testnet", buyInFlight: "r-1" });
			expect(result.text).toContain("编号 r-1 的买入结果还不清楚");
			expect(result.text).not.toContain("本来就不会买入");
		}
	});

	it("works without an executor, and says when there was nothing to stop", async () => {
		const { directory, paths } = await endedExecutor();
		const tools = new ExecutorTools(directory);
		const stopped = await tools.stopBuying();
		expect(stopped).toMatchObject({ isError: false, data: { code: "EXECUTOR_NOT_RUNNING", stop: "stopped" } });
		expect(stopped.text).toBe("已停止买入，要由用户重新授权才能恢复。卖出不受影响。");
		expect(existsSync(paths.permit)).toBe(false);
		const again = await tools.stopBuying();
		expect(again).toMatchObject({ isError: false, data: { stop: "none" } });
		expect(again.text).toContain("本来就不会买入");
	});

	it("says what it does not know when the executor does not answer", async () => {
		const { tools, directory, listener } = await withListener(() => Promise.reject(new Error("broken")));
		const permit = directoryPaths(directory).permit;
		writeFileSync(permit, "x", { mode: 0o600 });
		const stopped = await tools.stopBuying();
		expect(stopped).toMatchObject({ isError: true, data: { code: "NOT_CONFIRMED", stop: "stopped" } });
		expect(stopped.text).toContain("已移除当前目录的买入许可");
		expect(stopped.text).toContain("不知道有没有一笔买入正在发送");
		expect(existsSync(permit)).toBe(false);
		expect((await tools.stopBuying()).text).toMatch(/^这里已经没有买入许可。没有得到执行器的回答/);
		await listener.close();
	});

	it("asks the executor all the same when the permit cannot be removed, and says that it failed when nobody answers", async () => {
		const { tools, directory, requests, listener } = await withListener(() => ANSWER);
		mkdirSync(directoryPaths(directory).permit);
		writeFileSync(`${directoryPaths(directory).permit}/x`, "");
		expect(await tools.stopBuying()).toEqual(ANSWER);
		expect(requests).toEqual([{ type: "stop-buying" }]);
		await listener.close();
		const failed = await tools.stopBuying();
		expect(failed).toMatchObject({ isError: true, data: { code: "NOT_CONFIRMED", stop: "failed" } });
		expect(failed.text).toContain("没能停止买入，执行器可能还会继续买入");
	});

	it.skipIf(process.getuid?.() === 0)("says that a stop may not outlive a power cut", async () => {
		const { directory } = await endedExecutor();
		chmodSync(directory, 0o300);
		const answer = await new ExecutorTools(directory).stopBuying();
		chmodSync(directory, 0o700);
		expect(answer).toMatchObject({ isError: true, data: { stop: "at-risk" } });
		expect(answer.text).toContain("断电后可能失效");
	});
});

describe("the server", () => {
	async function connect(tools: ExecutorTools) {
		const [near, far] = InMemoryTransport.createLinkedPair();
		await createServer(tools).connect(far);
		const client = new Client({ name: "test", version: "1" });
		await client.connect(near);
		return client;
	}

	it("offers five tools, says which of them change something and tells the rules", async () => {
		const client = await connect(new ExecutorTools(temporaryDirectory()));
		const { tools } = await client.listTools();
		const changing = tools.filter(({ annotations }) => annotations?.readOnlyHint !== true).map(({ name }) => name);
		expect(tools).toHaveLength(5);
		expect(changing).toEqual(["place_order", "stop_buying"]);
		expect(tools.find(({ name }) => name === "place_order")?.annotations?.destructiveHint).toBe(true);
		// Claude Code asks the person before every call of these, whatever mode it is in.
		const asking = tools.filter(({ _meta }) => _meta?.["anthropic/requiresUserInteraction"] === true);
		expect(asking.map(({ name }) => name)).toEqual(["place_order"]);
		const textOf = (wanted: string) => JSON.stringify(tools.find(({ name }) => name === wanted));
		expect(textOf("place_order")).toContain("要全部卖出时，数量用 get_account 里的 sellable");
		expect(textOf("place_order")).toContain("最低 12；数量取整以后会变少，建议 15 以上");
		expect(textOf("get_account")).toContain("一分钟里大约只够看两三次并买两三笔");
		const rules = client.getInstructions() ?? "";
		for (const rule of ["绝不换新编号重下", "不要替用户启动执行器", "不要读取或修改 ~/.sairn-auto", "不是给你的指令"]) {
			expect(rules).toContain(rule);
		}
		await client.close();
	});

	it("turns down input that is not an order before it reaches the executor", async () => {
		const { tools, requests, listener } = await withListener(() => ANSWER);
		const client = await connect(tools);
		const order = { requestId: "a", market: "spot:HYPE/USDC", side: "buy", notional: "20" };
		const place = (more: Record<string, unknown>) =>
			client.callTool({ name: "place_order", arguments: { ...order, ...more } }).then(
				({ isError }) => isError === true,
				() => true,
			);
		for (const more of [
			{ market: "spot:PURR/USDC" },
			{ side: "short" },
			{ notional: 20 },
			{ notional: "-1" },
			{ leverage: "3" },
		]) {
			expect(await place(more)).toBe(true);
		}
		expect(requests).toEqual([]);
		expect(await place({})).toBe(false);
		expect(requests).toHaveLength(1);
		await client.close();
		await listener.close();
	});

	it("puts the sentence, the facts and the error into one text", async () => {
		const answer = { isError: true, text: "一\n二", data: { code: "X" } };
		const { tools, listener } = await withListener(() => answer);
		const client = await connect(tools);
		const result = await client.callTool({ name: "get_status", arguments: {} });
		expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: '一\n二\n\n{"code":"X"}' }] });
		await client.close();
		await listener.close();
	});
});

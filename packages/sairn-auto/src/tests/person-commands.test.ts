import { execFile } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { programOf, shellLine } from "../cli/command.ts";
import { describeConnections } from "../cli/connect.ts";
import { Executor } from "../executor.ts";
import { defaultDirectory, directoryPaths } from "../journal/directory.ts";
import { listAgents } from "../keys/agent-key.ts";
import { askExecutor } from "../socket/client.ts";
import { FakeExchange, TOKEN } from "../testing/fake-exchange.ts";
import { ManualClock } from "../testing/manual-clock.ts";
import { ACCOUNT, DAY, HOUR } from "./harness.ts";
import {
	ACCOUNT_QUESTION,
	APPROVED,
	agentIn,
	authorize,
	CONFIRM,
	createWorld,
	startExecutor,
	type Terminal,
	type World,
} from "./world.ts";

const OTHER = `0x${"e".repeat(40)}`;

/** Up to the point where the person has to approve the key; returns the key's address. */
async function untilApproval({ start }: World): Promise<{ terminal: Terminal; agent: string }> {
	const terminal = start("authorize");
	await terminal.answer(CONFIRM, "同意");
	await terminal.answer(ACCOUNT_QUESTION, ACCOUNT);
	const steps = await terminal.waitFor(APPROVED);
	return { terminal, agent: agentIn(steps) };
}

describe("authorize and run", () => {
	it.each(["authorize", "run"])("%s does nothing without a terminal", async (command) => {
		const { directory, start, hyperliquid } = await createWorld();
		const terminal = start(command, "none");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("AI 不要替用户运行它");
		expect(existsSync(directory)).toBe(false);
		expect(hyperliquid.questions).toEqual([]);
	});
});

describe("authorize", () => {
	it("does nothing without the person's consent", async () => {
		const { directory, start, hyperliquid } = await createWorld();
		const terminal = start("authorize");
		await terminal.answer(CONFIRM, "y");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("什么都没有做");
		expect(existsSync(directory)).toBe(false);
		expect(hyperliquid.questions).toEqual([]);
	});

	it.each([
		["what is no address", "0x12", {}, "这不是一个地址"],
		["an account of another type", ACCOUNT, { userAbstraction: "unifiedAccount" }, "账户类型是 unifiedAccount"],
		["an account with other uses", ACCOUNT, { userVaultEquities: [{ vaultAddress: OTHER, equity: "1" }] }, "金库存款"],
	])("makes no key for %s", async (_, account, answers, text) => {
		const { directory, start, hyperliquid } = await createWorld();
		for (const [type, answer] of Object.entries(answers)) hyperliquid.answers.set(type, answer);
		const terminal = start("authorize");
		await terminal.answer(CONFIRM, "同意");
		await terminal.answer(ACCOUNT_QUESTION, account);
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain(text);
		expect(terminal.output).toContain("没有生成钥匙");
		expect(listAgents(directory)).toEqual([]);
	});

	it("explains an approval that is not there yet or has no name, and takes it once it is right", async () => {
		const world = await createWorld();
		const { hyperliquid, exchange, directory } = world;
		exchange.balances.set(TOKEN.USDC, { total: "11.99", hold: "0" });
		exchange.permissions.legalAllowed = false;
		const { terminal, agent } = await untilApproval(world);
		await terminal.answer("", "");
		const missing = await terminal.waitFor(APPROVED);
		expect(missing).toContain("交易所上没有这把钥匙的授权");
		expect(missing).toContain("如果是在主网页面批准的，请马上在那里删除它");
		hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		hyperliquid.answers.set("extraAgents", []);
		await terminal.answer("", "");
		expect(await terminal.waitFor(APPROVED)).toContain("重新授权一次，名字填 sairn-ai");
		hyperliquid.answers.set("extraAgents", [
			{ name: "bot", address: OTHER, validUntil: Date.now() + DAY },
			{ name: "sairn-ai", address: agent, validUntil: Date.now() + DAY },
		]);
		await terminal.answer("", "");
		expect(await terminal.waitFor(APPROVED)).toContain(`账户里还有别的钥匙，请先在 API 页面删除：bot ${OTHER}`);
		expect(listAgents(directory)).toEqual([agent]);
		hyperliquid.answers.delete("extraAgents");
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(0);
		expect(terminal.output).toContain("授权成功");
		expect(terminal.output).toContain("现在不能买入：交易所条款状态不允许买入");
		expect(terminal.output).toContain("买入至少要 12 USDC");
	});

	it("counts also when buying is not possible yet and the balance cannot be read", async () => {
		const world = await createWorld();
		const { terminal, agent } = await untilApproval(world);
		world.hyperliquid.agents.set(agent, Date.now() + HOUR);
		world.hyperliquid.answers.set("spotMetaAndAssetCtxs", null);
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(0);
		expect(terminal.output).toContain("授权成功");
		expect(terminal.output).toContain("注意：授权只剩 24 小时以内");
		expect(terminal.output).toContain("没有读到账户余额");
		expect(listAgents(world.directory)).toEqual([agent]);
	});

	it("ends with a key that somebody else has approved, and deletes it", async () => {
		const world = await createWorld();
		const { terminal } = await untilApproval(world);
		world.hyperliquid.answers.set("userRole", { role: "agent", data: { user: OTHER } });
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain(`这把钥匙是另一个账户 ${OTHER} 批准的`);
		expect(terminal.output).toContain("新钥匙已经从这台电脑上删除");
		expect(listAgents(world.directory)).toEqual([]);
	});

	it("leaves no key behind when the person gives up, but keeps the one in use", async () => {
		const world = await createWorld();
		const { agent } = await authorize(world);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		const steps = await terminal.waitFor(APPROVED);
		expect(steps).toContain(`账户 B：${ACCOUNT}（和以前一样`);
		expect(listAgents(world.directory)).toHaveLength(2);
		terminal.closeInput();
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("新钥匙已经从这台电脑上删除，没有授权。");
		expect(listAgents(world.directory)).toEqual([agent]);
	});

	it("does not start next to a running executor", async () => {
		const world = await createWorld();
		await authorize(world);
		await startExecutor(world);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("已经有一个执行器在使用这个目录");
	});
});

describe("run", () => {
	it("says what is missing before it starts", async () => {
		const world = await createWorld();
		const early = world.start("run");
		expect(await early.exitCode).toBe(1);
		expect(early.output).toMatch(/还没有授权。请先运行：\n {2}.*main\.ts'? authorize --directory /);
		const { agent } = await authorize(world);
		const path = join(world.directory, `agent-${agent}.key`);
		writeFileSync(path, "x");
		const wrong = world.start("run");
		expect(await wrong.exitCode).toBe(1);
		expect(wrong.output).toContain("钥匙文件的内容不对");
		rmSync(path);
		const missing = world.start("run");
		expect(await missing.exitCode).toBe(1);
		expect(missing.output).toContain("这台电脑上没有这次授权的钥匙文件");
		expect(existsSync(directoryPaths(world.directory).socket)).toBe(false);
	});

	it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("waits on %s for the order that is on its way", async (signal) => {
		const world = await createWorld();
		await authorize(world);
		const executor = await startExecutor(world);
		const { socket } = directoryPaths(world.directory);
		let arrived = () => {};
		const isOnItsWay = new Promise<void>((resolve) => {
			arrived = resolve;
		});
		world.hyperliquid.beforeOrder = async () => {
			arrived();
			await new Promise((resolve) => setTimeout(resolve, 300));
		};
		const order = { requestId: "a", market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		const asked = askExecutor(socket, { type: "place-order", order, askedAt: Date.now() }, 10_000);
		await isOnItsWay;
		expect(await executor.end(signal)).toBe(0);
		expect(await asked).toMatchObject({ isError: false, data: { order: { state: "executed" } } });
		expect(executor.output).toContain("执行器已停止。");
		expect(existsSync(socket)).toBe(false);
	});

	it("sends nothing any more once it was told to end, and ends at once when it is told twice", async () => {
		const world = await createWorld();
		await authorize(world);
		const { hyperliquid } = world;
		const { socket } = directoryPaths(world.directory);
		const order = { requestId: "a", market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		const buy = () => askExecutor(socket, { type: "place-order", order, askedAt: Date.now() }, 10_000);
		const executor = await startExecutor(world);
		hyperliquid.beforeAnswer = async (type) => {
			if (type !== "openOrders") return;
			executor.end("SIGINT");
			await executor.waitFor("正在停止");
		};
		expect(await buy()).toMatchObject({ isError: true, text: expect.stringContaining("这次没有下单") });
		expect(await executor.exitCode).toBe(0);
		expect(hyperliquid.orders).toEqual([]);

		hyperliquid.beforeAnswer = null;
		hyperliquid.orderFault = "silent";
		const hasty = await startExecutor(world);
		hyperliquid.beforeOrder = async () => {
			hasty.end("SIGINT");
			await hasty.waitFor("正在停止");
			hasty.end("SIGINT");
		};
		await expect(buy()).rejects.toThrow("closed before");
		expect(await hasty.exitCode).toBeNull();
		expect(await world.start("status").exitCode).toBe(0);
	});

	const QUESTION = "1 有成交；2 没有成交；直接回车以后再说：";

	/** Leaves an order in the journal that never arrived and whose outcome is unknown. */
	async function loseOrder(world: World, age = 0): Promise<void> {
		const { agent } = await authorize(world);
		const { directory } = world;
		const clock = new ManualClock(Date.now() - age);
		const exchange = new FakeExchange(clock);
		exchange.permissions.agentValidUntil = Date.now() + 30 * DAY;
		const executor = await Executor.open({ directory, port: exchange, clock });
		exchange.placeFault = "request-lost";
		const request = { requestId: "old", market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		expect(await executor.submit(request)).toMatchObject({ order: { state: "unknown" } });
		await executor.close();
		expect(listAgents(directory)).toEqual([agent]);
	}

	it("asks about an order whose outcome is unknown, and leaves it open when it is not settled", async () => {
		const world = await createWorld();
		await loseOrder(world);
		const terminal = world.start("run");
		expect(await terminal.answer(QUESTION, "")).toMatch(/结果不明：.* old 买入 3\.96 HYPE：结果不明/);
		await terminal.waitFor("执行器在运行");
		expect(terminal.output).toContain("状态：暂停买入：有订单结果不明");
		expect(terminal.output).not.toContain("登记");
		await terminal.end("SIGINT");
		const early = world.start("run");
		await early.answer(QUESTION, "2");
		expect(await early.waitFor("执行器在运行")).toMatch(/没有登记：还不能确认这笔订单不会再成交.*秒后可以再试/);
	});

	it.each([
		["1", "买入 HYPE：已成交，成交数量未知（按最高金额计入限额）"],
		["2", "买入 3.96 HYPE：经人工核对，没有成交（24 小时内仍按最高金额计入限额）"],
	])("records what the person found out: %s", async (answer, text) => {
		const world = await createWorld();
		await loseOrder(world, 60_000);
		const terminal = world.start("run");
		await terminal.answer(QUESTION, answer);
		const output = await terminal.waitFor("执行器在运行");
		expect(output).toContain(`已登记：${text}`);
		expect(output).toContain("状态：可以买入");
		expect(output).toContain("已用 99.99 USDC");
	});

	it("asks about trades that are not its own, and buys again only after a yes", async () => {
		const world = await createWorld();
		await authorize(world);
		const trade = { cloid: null, coin: "@1035", side: "buy", size: "2", price: "25", time: Date.now() + 1 } as const;
		world.exchange.otherFills.push(trade);
		const executor = await startExecutor(world);
		const { socket } = directoryPaths(world.directory);
		const order = { market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		const buy = (requestId: string) =>
			askExecutor(socket, { type: "place-order", order: { ...order, requestId }, askedAt: Date.now() }, 10_000);
		expect(await buy("a")).toMatchObject({ isError: true, data: { code: "OTHER_TRADES" } });
		await executor.end("SIGINT");
		const question = "都是我自己做的，恢复买入，请输入“是”；直接回车以后再说：";
		const unsure = world.start("run");
		expect(await unsure.answer(question, "")).toMatch(/1 笔，最近一笔是 .* 买入 2 HYPE，价格 25/);
		await unsure.waitFor("执行器在运行");
		expect(unsure.output).toContain("状态：暂停买入：账户里有不是执行器下的成交");
		expect(await buy("a")).toMatchObject({ isError: true, data: { code: "OTHER_TRADES" } });
		await unsure.end("SIGINT");
		const sure = world.start("run");
		await sure.answer(question, "是");
		await sure.waitFor("执行器在运行");
		expect(await buy("a")).toMatchObject({ isError: false, data: { order: { state: "executed" } } });
	});

	it("does not start when the input is closed while it asks", async () => {
		const world = await createWorld();
		await loseOrder(world);
		const terminal = world.start("run");
		await terminal.waitFor("直接回车以后再说：");
		terminal.closeInput();
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("已退出，执行器没有启动。");
	});

	it("says how to buy again after a stop", async () => {
		const world = await createWorld();
		await authorize(world);
		rmSync(directoryPaths(world.directory).permit);
		const terminal = await startExecutor(world);
		expect(terminal.output).toContain("状态：已停止买入");
		expect(terminal.output).toMatch(/要恢复买入，先停下执行器，再运行：\n {2}.* authorize --directory /);
		expect(readdirSync(world.directory)).toContain("executor.sock");
	});
});

describe("connect", () => {
	it("prints commands and settings that start the same program", async () => {
		const directory = "/tmp/a b/it's";
		const words = programOf("mcp", [], directory);
		expect(words.slice(-2)).toEqual(["--directory", directory]);
		expect(programOf("mcp", [], defaultDirectory("testnet")).at(-1)).toMatch(/\/src\/mcp\/main\.ts$/);
		const { stdout } = await promisify(execFile)("sh", ["-c", `printf '%s\\n' ${shellLine(words)}`]);
		expect(stdout.trimEnd().split("\n")).toEqual(words);
		const text = describeConnections(directory);
		expect(text).toContain(`claude mcp add --scope user sairn-auto -- ${shellLine(words)}\n`);
		expect(text).toContain(`codex mcp add sairn-auto -- ${shellLine(words)}\n`);
		const settings = JSON.parse(text.slice(text.indexOf("{"), text.indexOf("\n}") + 2));
		expect(settings).toEqual({ mcpServers: { "sairn-auto": { command: words[0], args: words.slice(1) } } });
		expect(text).toContain(`{"permissions":{"deny":["Read(//tmp/a b/it's/**)"]}}`);
		expect(describeConnections(defaultDirectory("testnet"))).toContain("Read(~/.sairn-auto/**)");
	});
});

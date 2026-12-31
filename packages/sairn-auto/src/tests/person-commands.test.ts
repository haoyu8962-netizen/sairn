import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { readExecutorPairing } from "@sairn/hl-core/executor-pairing";
import { describe, expect, it } from "vitest";
import { programOf, shellLine } from "../cli/command.ts";
import { describeConnections } from "../cli/connect.ts";
import { Executor } from "../executor.ts";
import { defaultDirectory, directoryPaths } from "../journal/directory.ts";
import { createAgentKey, listAgents } from "../keys/agent-key.ts";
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
	it("prints one matching Sairn request and separate copy check for this account, without a link payload", async () => {
		const world = await createWorld();
		const { agent, output } = await authorize(world);
		const request = /^sairn-ai:1:testnet:.*$/m.exec(output)?.[0] ?? "";
		const check = /校验码\n([0-9a-f]{8})\n/.exec(output)?.[1] ?? "";
		expect(readExecutorPairing({ request, check }, "testnet", ACCOUNT, Date.now())?.address).toBe(agent);
		expect(readExecutorPairing({ request, check }, "mainnet", ACCOUNT, Date.now())).toBeNull();
		expect(output).toContain("https://testnet.sairn.ai/api-wallet");
		expect(output).toContain(`账户 B\n${ACCOUNT}`);
		expect(output).toContain("有效期为 30 天");
		expect(output).toContain("没有这个入口就先停止");
		expect(output).toContain("两台设备都要校准时间");
		expect(output).toContain("https://testnet.sairn.ai/portfolio 选择「发送」给 B");
		expect(output).toContain("移除 sairn-ai 也不会撤销它们");
		expect(output).not.toMatch(/app\.hyperliquid|app\.sairn\.ai|api-wallet[?#]|\/drip/);
	});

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
		["an account that never got anything", ACCOUNT, { userAbstraction: "default" }, "请先给它转入测试 USDC"],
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
		expect(terminal.output).not.toContain("请检查这台电脑能不能连上");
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
		expect(await terminal.waitFor(APPROVED)).toContain("名单里没有对应的 sairn-ai 时，不要继续交易");
		hyperliquid.answers.set("extraAgents", [
			{ name: "bot", address: OTHER, validUntil: Date.now() + DAY },
			{ name: "sairn-ai", address: agent, validUntil: Date.now() + DAY },
		]);
		await terminal.answer("", "");
		expect(await terminal.waitFor(APPROVED)).toContain(
			`账户里还有别的钥匙，请先到 https://testnet.sairn.ai/api-wallet 删除：bot ${OTHER}`,
		);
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

	it("says that a key of the same name may be gone when the person gives up a second approval", async () => {
		const mayBeGone = "同名的钥匙可能已经失效，那就要重新授权一次";
		const world = await createWorld();
		const { terminal } = await untilApproval(world);
		terminal.closeInput();
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).not.toContain(mayBeGone);
		await authorize(world);
		const second = world.start("authorize");
		await second.answer(CONFIRM, "同意");
		await second.waitFor(APPROVED);
		expect(await second.end("SIGINT")).toBe(1);
		expect(second.output).toContain(`如果已经批准过新钥匙，以前那把${mayBeGone}`);
	});

	it("tells where to delete the approval even when the key's file cannot be deleted", async () => {
		const world = await createWorld();
		const { directory } = world;
		const { terminal, agent } = await untilApproval(world);
		renameSync(directory, `${directory}-moved`);
		expect(await terminal.end("SIGINT")).toBe(1);
		expect(terminal.output).toContain("没有授权。新钥匙没能从这台电脑上删除，文件可能还在。");
		expect(terminal.output).toContain(
			`如果已经批准过它，请到批准它的页面（https://testnet.sairn.ai/api-wallet）删除：${agent}\n`,
		);
		expect(terminal.output).not.toContain("新钥匙已经从这台电脑上删除");
		expect(listAgents(`${directory}-moved`)).toEqual([agent]);
	});

	it("counts although the old key's file cannot be deleted, and says so", async () => {
		const world = await createWorld();
		const { directory } = world;
		const { agent: old } = await authorize(world);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		const agent = agentIn(await terminal.waitFor(APPROVED));
		world.hyperliquid.agents.clear();
		world.hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		const path = join(directory, `agent-${old}.key`);
		rmSync(path);
		mkdirSync(path);
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(0);
		expect(terminal.output).toContain("授权成功");
		expect(terminal.output).toContain(`旧钥匙 ${old} 没能从这台电脑上删除。读写文件失败：`);
		expect(terminal.output).toContain("若怀疑有陌生授权，请立即停用 B，不再转入资金");
		expect(terminal.output).toContain("确认没有陌生授权后，再启动执行器");
	});

	it("shows trades that are not the executor's before it stops waiting for a look at them", async () => {
		const world = await createWorld();
		await authorize(world);
		world.exchange.otherFills.push({
			oid: 750,
			cloid: null,
			coin: "@1035",
			side: "sell",
			size: "2",
			price: "25",
			time: Date.now() + 1,
		});
		const executor = await startExecutor(world);
		const order = { requestId: "a", market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		const { socket } = directoryPaths(world.directory);
		const answer = await askExecutor(socket, { type: "place-order", order, askedAt: Date.now() }, 10_000);
		expect(answer).toMatchObject({ data: { code: "OTHER_TRADES" } });
		await executor.end("SIGINT");
		const { output } = await authorize(world, false);
		const shown = output.indexOf("1 笔，最近一笔是");
		expect(shown).toBeGreaterThan(-1);
		expect(shown).toBeLessThan(output.indexOf("账户 B："));
		expect(output).toContain("说明有别人在用这个账户：请马上到 https://testnet.sairn.ai/api-wallet 删除钥匙。");
		expect(output).toContain("重新授权以后，不会再为它停止买入。");
		expect((await startExecutor(world)).output).toContain("状态：本地允许尝试买入");
	});

	it("says what to look at when the exchange does not answer", async () => {
		const world = await createWorld();
		world.hyperliquid.answers.set("userAbstraction", null);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		await terminal.answer(ACCOUNT_QUESTION, ACCOUNT);
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("可能是网络不通或者交易所暂时没有回答，请稍后再试。没有生成钥匙");
		expect(terminal.output).toContain("可能是测试网自己出了故障，过几分钟再试");
		expect(terminal.output).toContain("请检查这台电脑能不能连上 https://api.hyperliquid-testnet.xyz");
	});

	it("does not start next to a running executor", async () => {
		const world = await createWorld();
		await authorize(world);
		await startExecutor(world);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("另一个窗口里的执行器（或授权）正在使用这个目录");
	});

	it("tells before anything else that the directory's path is too long for the socket", async () => {
		const world = await createWorld("x".repeat(100));
		for (const command of ["authorize", "run"]) {
			const terminal = world.start(command);
			expect(await terminal.exitCode).toBe(1);
			expect(terminal.output).toBe(`目录的路径太长，请换一个短一点的目录：${world.directory}\n`);
		}
		expect(existsSync(world.directory)).toBe(false);
		expect(world.hyperliquid.questions).toEqual([]);
	});

	it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("leaves no key behind on %s", async (signal) => {
		const world = await createWorld();
		const { terminal, agent } = await untilApproval(world);
		expect(listAgents(world.directory)).toEqual([agent]);
		expect(await terminal.end(signal)).toBe(1);
		expect(terminal.output).toContain(`删除：${agent}\n`);
		expect(terminal.output).toContain("已退出。");
		expect(listAgents(world.directory)).toEqual([]);
	});

	it("makes no key any more once it was told to end while it was looking at the account", async () => {
		const world = await createWorld();
		const { hyperliquid } = world;
		const terminal = world.start("authorize");
		hyperliquid.beforeAnswer = async () => {
			hyperliquid.beforeAnswer = null;
			terminal.end("SIGINT");
			await wait(200);
		};
		await terminal.answer(CONFIRM, "同意");
		await terminal.answer(ACCOUNT_QUESTION, ACCOUNT);
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("已退出。");
		expect(terminal.output).not.toContain("新钥匙");
		expect(listAgents(world.directory)).toEqual([]);
	});

	it("does not authorize any more once it was told to end while it was checking the approval", async () => {
		const world = await createWorld();
		const { hyperliquid, directory } = world;
		const { terminal, agent } = await untilApproval(world);
		hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		hyperliquid.beforeAnswer = async (type) => {
			if (type !== "userRole") return;
			hyperliquid.beforeAnswer = null;
			terminal.end("SIGINT");
			await terminal.waitFor("新钥匙已经从这台电脑上删除，没有授权");
		};
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).not.toContain("授权成功");
		expect(listAgents(directory)).toEqual([]);
		const status = world.start("status");
		expect(await status.exitCode).toBe(0);
		expect(status.output).toContain("状态：还没有授权");
	});

	it("is ended by a stop from another window, also between two looks, and deletes its key", async () => {
		const world = await createWorld();
		const { hyperliquid, directory } = world;
		const { terminal, agent } = await untilApproval(world);
		const stop = world.start("stop");
		expect(await stop.exitCode).toBe(0);
		expect(stop.output).toContain("已停止买入");
		hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("还没有生效：授权期间有人停止了买入，这次授权作废。");
		expect(terminal.output).toContain(`删除：${agent}`);
		expect(terminal.output).not.toContain("授权成功");
		expect(listAgents(directory)).toEqual([]);
	});

	it("makes no key any more after a stop while it asked for the account", async () => {
		const world = await createWorld();
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		await terminal.waitFor(ACCOUNT_QUESTION);
		expect(await world.start("stop").exitCode).toBe(0);
		await terminal.answer("", ACCOUNT);
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("授权期间有人停止了买入，这次授权作废。没有生成钥匙");
		expect(listAgents(world.directory)).toEqual([]);
	});

	it("honors a repeated stop while reopening a previously stopped account for renewal", async () => {
		const world = await createWorld();
		const { agent: first } = await authorize(world);
		expect(await world.start("stop").exitCode).toBe(0);
		let repeatedStop: number | null | undefined;
		world.hyperliquid.beforeAnswer = async () => {
			world.hyperliquid.beforeAnswer = null;
			repeatedStop = await world.start("stop").exitCode;
		};
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		// If the stopped window still offers a key, the fake exchange lists it as approved.
		const steps = await terminal.waitFor(APPROVED).catch(() => null);
		if (steps) {
			world.hyperliquid.agents.clear();
			world.hyperliquid.agents.set(agentIn(steps), Date.now() + 30 * DAY);
			await terminal.answer("", "");
		}
		expect(repeatedStop).toBe(0);
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("这次授权作废");
		expect(steps).toBeNull();
		expect(listAgents(world.directory)).toEqual([first]);
	});

	it("invalidates a pending renewal when another window stops the existing authorization", async () => {
		const world = await createWorld();
		const { agent: first } = await authorize(world);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		const agent = agentIn(await terminal.waitFor(APPROVED));
		const stop = world.start("stop");
		expect(await stop.exitCode).toBe(0);
		expect(stop.output).toContain("已停止买入");
		world.hyperliquid.agents.clear();
		world.hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		await terminal.answer("", "");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain("这次授权作废");
		expect(listAgents(world.directory)).toEqual([first]);
		const status = world.start("status");
		expect(await status.exitCode).toBe(0);
		expect(status.output).toContain("状态：已停止买入");
	});

	it("ends at once when it is told again a while later, with the key already deleted", async () => {
		const world = await createWorld();
		const { hyperliquid, directory } = world;
		const { terminal, agent } = await untilApproval(world);
		hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
		hyperliquid.beforeAnswer = (type) => (type === "userRole" ? new Promise(() => {}) : Promise.resolve());
		await terminal.answer("", "");
		while (!hyperliquid.questions.some(({ type, user }) => type === "userRole" && user === agent)) await wait(10);
		terminal.end("SIGINT");
		await terminal.waitFor("新钥匙已经从这台电脑上删除，没有授权");
		await wait(1_100);
		expect(await terminal.end("SIGINT")).toBe(130);
		expect(listAgents(directory)).toEqual([]);
	});

	it("shows keys that nothing uses, deletes them the next time and says where to delete their approvals", async () => {
		const world = await createWorld();
		const { directory } = world;
		const { agent } = await authorize(world);
		const left = createAgentKey(directory);
		const status = world.start("status");
		expect(await status.exitCode).toBe(0);
		const mayBeWaiting = "如果授权窗口还开着，这就是正在等批准的那一把，先不要删除。";
		const place = "如果批准过它，请到 https://testnet.sairn.ai/api-wallet 删除。";
		expect(status.output).toContain(
			`有一把没有在用的钥匙，还在这台电脑上，重新授权时会删除：${left}。${place}${mayBeWaiting}\n`,
		);
		expect(status.output).not.toContain(agent);
		const terminal = world.start("authorize");
		await terminal.answer(CONFIRM, "同意");
		expect(await terminal.waitFor(APPROVED)).toContain(
			`有一把没有在用的钥匙，已经从这台电脑上删除：${left}。${place}\n`,
		);
		expect(listAgents(directory)).not.toContain(left);
		terminal.closeInput();
		await terminal.exitCode;
		expect(listAgents(directory)).toEqual([agent]);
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

	it("sends nothing any more once it was told to end, and ends at once when it is told again a while later", async () => {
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
			await wait(1_100);
			hasty.end("SIGINT");
		};
		await expect(buy()).rejects.toThrow("closed before");
		expect(await hasty.exitCode).toBe(130);
		expect(await world.start("status").exitCode).toBe(0);
	});

	it("takes two signals in a row for one, as a package manager passes them on", async () => {
		const world = await createWorld();
		await authorize(world);
		const executor = await startExecutor(world);
		world.hyperliquid.beforeOrder = async () => {
			executor.end("SIGINT");
			await executor.waitFor("正在停止");
			executor.end("SIGINT");
			executor.end("SIGTERM");
			await wait(200);
		};
		const order = { requestId: "a", market: "spot:HYPE/USDC", side: "buy", notional: "100" };
		const { socket } = directoryPaths(world.directory);
		const answer = await askExecutor(socket, { type: "place-order", order, askedAt: Date.now() }, 10_000);
		expect(answer).toMatchObject({ isError: false, data: { order: { state: "executed" } } });
		expect(await executor.exitCode).toBe(0);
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
		expect(terminal.output).not.toMatch(/已登记|没有登记/);
		await terminal.end("SIGINT");
		const early = world.start("run");
		await early.answer(QUESTION, "2");
		expect(await early.answer(QUESTION, "")).toMatch(/没有登记：还不能确认这笔订单不会再成交.*秒后可以再试/);
		await early.waitFor("执行器在运行");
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
		expect(output).toContain("状态：本地允许尝试买入");
		expect(output).toContain("已用 99.99 USDC");
	});

	it("asks about trades that are not its own, and buys again only after a yes", async () => {
		const world = await createWorld();
		await authorize(world);
		const trade = {
			oid: 750,
			cloid: null,
			coin: "@1035",
			side: "buy",
			size: "2",
			price: "25",
			time: Date.now() + 1,
		} as const;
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
		expect(unsure.output).toContain("删除钥匙。删除以后按 Ctrl-C，再运行 authorize 重新授权。\n");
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

	it.each([
		["recorded", 60_000, "已登记："],
		["turned down", 0, "没有登记："],
	])("does not start when it was told to end while the last answer was being %s", async (_, age, text) => {
		const world = await createWorld();
		await loseOrder(world, age);
		const terminal = world.start("run");
		await terminal.waitFor(QUESTION);
		world.hyperliquid.beforeAnswer = async (type) => {
			if (type !== "orderStatus") return;
			terminal.closeInput();
			await wait(200);
		};
		await terminal.answer("", "2");
		expect(await terminal.exitCode).toBe(1);
		expect(terminal.output).toContain(text);
		expect(terminal.output).toContain("已退出，执行器没有启动。");
		expect(terminal.output).not.toContain("执行器在运行");
	});

	it("says how to buy again after a stop", async () => {
		const world = await createWorld();
		await authorize(world);
		rmSync(directoryPaths(world.directory).permit);
		const terminal = await startExecutor(world);
		expect(terminal.output).toContain("状态：已停止买入");
		expect(terminal.output).toMatch(
			/要恢复买入，用户先到执行器的窗口按 Ctrl-C（如果开着），再自己在终端窗口里运行：\n {2}.* authorize --directory /,
		);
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
		expect(text).toContain(`\n  [mcp_servers.sairn-auto.tools.place_order]\n  approval_mode = "prompt"\n`);
		const settings = JSON.parse(text.slice(text.indexOf("{"), text.indexOf("\n}") + 2));
		expect(settings).toEqual({ mcpServers: { "sairn-auto": { command: words[0], args: words.slice(1) } } });
		expect(text).toContain(`claude mcp remove --scope user sairn-auto`);
		expect(text).toContain("Claude Code 每次下单前都会先问你，跳过确认的模式也一样");
		expect(text).toContain("只关窗口不会生效");
		expect(text).toContain(`{"permissions":{"deny":["Read(//tmp/a b/it's/**)"]}}`);
		expect(describeConnections(defaultDirectory("testnet"))).toContain("Read(~/.sairn-auto/**)");
	});
});

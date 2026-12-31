import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, describe, expect, it } from "vitest";
import { programOf } from "../cli/command.ts";
import { directoryPaths } from "../journal/directory.ts";
import { listAgents } from "../keys/agent-key.ts";
import { authorize, createWorld, startExecutor } from "./world.ts";

const clients: Client[] = [];
afterEach(async () => {
	for (const client of clients.splice(0)) await client.close();
});

/** An AI client that starts the tools exactly as `connect` says, from the root directory and without a PATH. */
async function connectClient(directory: string) {
	const [command, ...args] = programOf("mcp", [], directory);
	const client = new Client({ name: "test", version: "1" });
	await client.connect(new StdioClientTransport({ command, args, cwd: "/", env: { PATH: "/usr/bin" } }));
	clients.push(client);
	/** Everything that the AI was told, exactly as it got it. */
	const answers: string[] = [];
	const call = async (name: string, input: Record<string, unknown> = {}) => {
		const result = await client.callTool({ name, arguments: input });
		answers.push(JSON.stringify(result));
		const [first] = result.content;
		if (first.type !== "text") throw new Error("not a text");
		const [message, data] = first.text.split(/\n\n(?=\{.*\}$)/s);
		return { isError: result.isError === true, message, data: JSON.parse(data) as Record<string, unknown> };
	};
	return { client, call, answers };
}

const HYPE = "spot:HYPE/USDC";
const BUY = { requestId: "20261224-1530-buy-hype-1", market: HYPE, side: "buy", notional: "100" };

describe("the programs together", () => {
	it("trade from the first authorization to the stop, for an AI that has no key", async () => {
		const world = await createWorld();
		const { directory, exchange, hyperliquid } = world;
		const { agent, output } = await authorize(world);
		expect(listAgents(directory)).toEqual([agent]);
		const keyPath = join(directory, `agent-${agent}.key`);
		expect(statSync(keyPath).mode & 0o777).toBe(0o600);
		const key = readFileSync(keyPath, "utf8").trim().slice(2);
		expect(output).toContain("授权成功，到期时间");
		expect(output).toContain("余额：5,000 USDC");

		const executor = await startExecutor(world);
		const { client, call, answers } = await connectClient(directory);
		const { tools } = await client.listTools();
		expect(tools.map(({ name }) => name)).toEqual([
			"get_status",
			"get_account",
			"place_order",
			"get_order",
			"stop_buying",
		]);
		expect(await call("get_status")).toMatchObject({ isError: false, data: { buying: "allowed", network: "testnet" } });
		const account = await call("get_account");
		expect(account.message).toContain("HYPE：标记价 25，买一 25，卖一 25");
		expect(account.data).toMatchObject({ usdc: { total: "5000", available: "5000" }, problem: null });

		const bought = await call("place_order", BUY);
		expect(bought).toMatchObject({
			isError: false,
			data: { isRepeat: false, order: { state: "executed", side: "buy" } },
		});
		expect(exchange.orders.map(({ request }) => request.agent)).toEqual([agent]);
		const again = await call("place_order", BUY);
		expect(again).toMatchObject({ isError: false, data: { isRepeat: true, order: { state: "executed" } } });
		expect(again.message).toContain("这次没有下新单");
		expect(await call("get_order", { requestId: BUY.requestId })).toMatchObject({
			data: { order: { state: "executed", requestId: BUY.requestId } },
		});
		expect(hyperliquid.orders).toHaveLength(1);

		expect(await call("stop_buying")).toMatchObject({ isError: false, data: { isDurable: true } });
		expect(existsSync(directoryPaths(directory).permit)).toBe(false);
		expect(await call("place_order", { ...BUY, requestId: "n-2" })).toMatchObject({
			isError: true,
			data: { code: "STOPPED" },
		});
		const sold = await call("place_order", { requestId: "n-3", market: HYPE, side: "sell", size: "1" });
		expect(sold.data).toMatchObject({ order: { state: "executed", side: "sell" } });
		const { markets } = (await call("get_account")).data as { markets: { id: string; sellable: string }[] };
		const { sellable } = markets.find(({ id }) => id === HYPE) ?? { sellable: "" };
		// 3.96 were bought, 0.07% of them went to the fee and one was sold.
		expect(sellable).toBe("2.95");
		const rest = await call("place_order", { requestId: "n-5", market: HYPE, side: "sell", size: sellable });
		expect(rest.data).toMatchObject({ order: { state: "executed", filledSize: "2.95" } });

		expect(await executor.end("SIGINT")).toBe(0);
		expect(executor.output).toContain("执行器已停止。");
		expect(executor.output).toContain(`下单 ${BUY.requestId} → 买入`);
		expect(existsSync(directoryPaths(directory).socket)).toBe(false);
		const idle = await call("place_order", { ...BUY, requestId: "n-4" });
		expect(idle).toMatchObject({ isError: true, data: { code: "EXECUTOR_NOT_RUNNING" } });
		expect(idle.message).toContain("不要替用户启动");
		expect(await call("get_status")).toMatchObject({ data: { code: "EXECUTOR_NOT_RUNNING", buying: "stopped" } });
		expect(answers.length).toBeGreaterThan(10);
		for (const text of [output, executor.output, readFileSync(directoryPaths(directory).journal, "utf8"), ...answers]) {
			expect(text.toLowerCase()).not.toContain(key);
		}
		for (const text of answers) expect(text.toLowerCase()).not.toContain(agent.slice(2));
	});

	it("reconcile both fees and the unsellable remainder after restarting with buys stopped", async () => {
		const world = await createWorld();
		await authorize(world);
		const first = await startExecutor(world);
		const { call } = await connectClient(world.directory);
		const buy = { ...BUY, notional: "15" };
		expect(await call("place_order", buy)).toMatchObject({
			isError: false,
			data: { isRepeat: false, order: { state: "executed", filledSize: "0.59", averagePrice: "25" } },
		});
		expect(await call("stop_buying")).toMatchObject({ isError: false, data: { isDurable: true } });
		expect(await first.end("SIGINT")).toBe(0);

		const second = await startExecutor(world);
		expect(await call("get_status")).toMatchObject({
			data: { network: "testnet", buying: "stopped", unresolved: [], usage: { orders: 1, sends: 1 } },
		});
		expect(await call("get_order", { requestId: buy.requestId })).toMatchObject({
			data: { order: { state: "executed", requestId: buy.requestId, filledSize: "0.59" } },
		});
		expect(await call("place_order", buy)).toMatchObject({ data: { isRepeat: true, order: { state: "executed" } } });
		expect(await call("place_order", { ...buy, requestId: "new-buy" })).toMatchObject({
			isError: true,
			data: { code: "STOPPED" },
		});
		// The fixture charges 0.07% in the received asset. Only two decimals can be sold.
		const account = await call("get_account");
		expect(account.data.usdc).toMatchObject({ available: "4985.25" });
		const markets = account.data.markets as { id: string; sellable: string }[];
		const hype = markets.find(({ id }) => id === HYPE);
		expect(hype).toMatchObject({ available: "0.589587", sellable: "0.58" });
		const sale = { requestId: "exit", market: HYPE, side: "sell", size: hype?.sellable };
		expect(await call("place_order", sale)).toMatchObject({
			isError: false,
			data: { isRepeat: false, order: { state: "executed", filledSize: "0.58", averagePrice: "25" } },
		});
		expect(await call("place_order", sale)).toMatchObject({ data: { isRepeat: true, order: { state: "executed" } } });
		const after = await call("get_account");
		expect(after.data.usdc).toMatchObject({ available: "4999.73985" });
		expect(after.data.markets).toContainEqual(
			expect.objectContaining({
				id: HYPE,
				available: "0.009587",
				sellable: "0",
				sellIssue: { code: "BELOW_SIZE_STEP" },
			}),
		);
		expect(await call("get_status")).toMatchObject({ data: { buying: "stopped", unresolved: [] } });
		expect(world.hyperliquid.orders).toHaveLength(2);
		expect(await second.end("SIGINT")).toBe(0);
	});

	it("keeps an earlier listed expiry across an inconsistent owner answer and a restart", async () => {
		const world = await createWorld();
		await authorize(world);
		const first = await startExecutor(world);
		const { call } = await connectClient(world.directory);
		const { answers, agents, orders } = world.hyperliquid;
		const earlier = Date.now() - 1;
		answers.set(
			"extraAgents",
			[...agents.keys()].map((address) => ({ address, name: "sairn-ai", validUntil: earlier })),
		);
		answers.set("userRole", { role: "missing" });
		expect(await call("place_order", BUY)).toMatchObject({ isError: true, data: { code: "NOT_AUTHORIZED" } });
		expect(await first.end("SIGINT")).toBe(0);
		answers.delete("userRole");
		answers.delete("extraAgents");
		const restarted = await startExecutor(world);
		expect(await call("get_status")).toMatchObject({ data: { buying: "expired" } });
		expect(await call("place_order", BUY)).toMatchObject({ isError: true, data: { code: "AUTH_EXPIRED" } });
		expect(orders).toHaveLength(0);
		expect(await restarted.end("SIGINT")).toBe(0);
	});

	it("rechecks the owner before buying even when the account still lists the agent", async () => {
		const world = await createWorld();
		await authorize(world);
		const executor = await startExecutor(world);
		const { call } = await connectClient(world.directory);
		expect(await call("get_status")).toMatchObject({ data: { buying: "allowed" } });
		world.hyperliquid.answers.set("userRole", { role: "agent", data: { user: `0x${"f".repeat(40)}` } });
		expect(await call("place_order", BUY)).toMatchObject({ isError: true, data: { code: "NOT_AUTHORIZED" } });
		expect(world.hyperliquid.orders).toHaveLength(0);
		world.hyperliquid.answers.delete("userRole");
		expect(await call("place_order", BUY)).toMatchObject({ data: { order: { state: "executed" } } });
		const roles = world.hyperliquid.questions.filter(({ type }) => type === "userRole").length;
		expect(await call("place_order", BUY)).toMatchObject({ data: { isRepeat: true } });
		expect(world.hyperliquid.questions.filter(({ type }) => type === "userRole")).toHaveLength(roles);
		expect(world.hyperliquid.orders).toHaveLength(1);
		expect(await executor.end("SIGINT")).toBe(0);
	});

	it("refuse a new buy after the exchange drops the approval, even with the local permit intact", async () => {
		const world = await createWorld();
		await authorize(world);
		world.hyperliquid.agents.clear();
		const executor = await startExecutor(world);
		const { call } = await connectClient(world.directory);
		expect(existsSync(directoryPaths(world.directory).permit)).toBe(true);
		expect(await call("get_status")).toMatchObject({ data: { buying: "approval-gone" } });
		expect(await call("place_order", BUY)).toMatchObject({
			isError: true,
			data: { code: "NOT_AUTHORIZED", detail: { reason: "approval-gone" } },
		});
		expect(world.hyperliquid.orders).toHaveLength(0);
		expect(await executor.end("SIGINT")).toBe(0);
	});

	it("leave an order open that the exchange turned down as a whole, and say how a person settles it", async () => {
		const world = await createWorld();
		const { directory, hyperliquid } = world;
		const { agent } = await authorize(world);
		const key = readFileSync(join(directory, `agent-${agent}.key`), "utf8")
			.trim()
			.slice(2);
		const executor = await startExecutor(world);
		const { call, answers } = await connectClient(directory);
		// The order arrives after its `expiresAfter`: the exchange says so for the whole action.
		hyperliquid.beforeOrder = async () => {
			hyperliquid.beforeOrder = null;
			world.exchange.timeOffset = 60_000;
		};
		const late = await call("place_order", BUY);
		world.exchange.timeOffset = 0;
		expect(late).toMatchObject({
			isError: false,
			data: { order: { state: "unknown", reason: expect.stringContaining("Action already expired") } },
		});
		expect(late.message).toContain("按提示登记这一笔有没有成交");
		expect(await call("get_order", { requestId: BUY.requestId })).toMatchObject({
			data: { order: { state: "unknown" } },
		});
		expect(await call("place_order", { ...BUY, requestId: "n-2" })).toMatchObject({
			isError: true,
			data: { code: "PENDING_UNKNOWN" },
		});
		expect((await call("get_status")).message).toContain("按提示登记这一笔有没有成交");
		for (const text of [executor.output, ...answers]) expect(text.toLowerCase()).not.toContain(key);
	});

	it("find out what became of an order whose executor was killed before the answer came", async () => {
		const world = await createWorld();
		const { directory, hyperliquid } = world;
		await authorize(world);
		const executor = await startExecutor(world);
		const { call } = await connectClient(directory);
		hyperliquid.orderFault = "silent";
		const asked = call("place_order", BUY);
		while (hyperliquid.orders.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
		await executor.end("SIGKILL");
		const lost = await asked;
		expect(lost).toMatchObject({ isError: true, data: { code: "RESULT_UNKNOWN" } });
		expect(lost.message).toContain("原来的编号");
		expect(await call("place_order", BUY)).toMatchObject({ data: { code: "EXECUTOR_NOT_RUNNING" } });
		await startExecutor(world);
		expect(await call("place_order", BUY)).toMatchObject({
			isError: false,
			data: { isRepeat: true, order: { state: "executed" } },
		});
		expect(hyperliquid.orders).toHaveLength(1);
	});

	it("do not take a directory that depends on where they are started", async () => {
		const [command, ...args] = programOf("mcp", [], "here");
		await expect(promisify(execFile)(command, args)).rejects.toThrow("--directory needs an absolute path.");
	});

	it("authorize a second key after a stop and forget the first", async () => {
		const world = await createWorld();
		const { directory } = world;
		const first = await authorize(world);
		const { call } = await connectClient(directory);
		expect(await call("stop_buying")).toMatchObject({ isError: false, data: { stop: "stopped" } });
		const second = await authorize(world, false);
		expect(second.output).not.toContain("没能从这台电脑上删除");
		expect(second.agent).not.toBe(first.agent);
		expect(readdirSync(directory).filter((name) => name.endsWith(".key"))).toEqual([`agent-${second.agent}.key`]);
		const executor = await startExecutor(world);
		expect(executor.output).toContain("状态：本地允许尝试买入");
	});
});

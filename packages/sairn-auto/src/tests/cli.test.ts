import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeOrder, describeRefusal, formatDuration, formatNumber, formatUsd } from "../cli/text.ts";
import type { RefusalCode } from "../refusal.ts";
import { Bench, DAY, startBench, temporaryDirectory } from "./harness.ts";

const PACKAGE = join(import.meta.dirname, "../..");
const { scripts } = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as { scripts: { cli: string } };

/** Runs exactly the command that `pnpm cli` runs, with this Node. */
function cli(...args: string[]): Promise<{ code: number; output: string; errors: string }> {
	const [node, ...script] = scripts.cli.split(" ");
	expect(node).toBe("node");
	return new Promise((resolve) => {
		execFile(process.execPath, [...script, ...args], { cwd: PACKAGE }, (error, output, errors) => {
			resolve({ code: error ? Number(error.code) : 0, output, errors });
		});
	});
}

function leftovers(): string[] {
	return readdirSync(tmpdir()).filter((name) => name.startsWith("sairn-auto-demo-"));
}

describe("the command line", () => {
	it("plays the demo exactly as it is documented and cleans up", async () => {
		const before = leftovers();
		const expected = readFileSync(join(import.meta.dirname, "fixtures/demo.txt"), "utf8");
		expect(await cli("demo")).toEqual({ code: 0, output: expected, errors: "" });
		expect(leftovers()).toEqual(before);
	});

	it("shows and stops nothing where nothing is, and creates nothing", async () => {
		const directory = join(temporaryDirectory(), "none");
		expect(await cli("status", "--directory", directory)).toMatchObject({
			code: 0,
			output: "还没有授权，也没有任何记录。\n",
		});
		expect(await cli("stop", "--directory", directory)).toMatchObject({
			code: 1,
			output: `没有停止任何东西：${directory} 里没有授权。请检查目录和网络。\n`,
		});
		expect(existsSync(directory)).toBe(false);
	});

	it("shows the state and stops while an executor is running", async () => {
		const bench = await startBench();
		bench.exchange.permissions.agentValidUntil = Date.now() + 30 * DAY;
		bench.clock.advance(Date.now() - bench.clock.wallNow());
		await bench.authorize(2);
		await bench.buy("100", { requestId: "first" });
		const before = await cli("status", "--directory", bench.directory);
		expect(before).toMatchObject({ code: 0, errors: "" });
		expect(before.output).toContain("状态：可以买入");
		expect(before.output).toContain("已用 98.80 USDC，还可用 2,901.20 USDC（1 笔）");
		expect(before.output).toContain("first 买入 0.00104 BTC，均价 95,000，共 98.80 USDC");
		expect(before.output).not.toContain("0x");
		const entries = bench.entries.length;

		const stopped = await cli("stop", "--directory", bench.directory);
		expect(stopped).toMatchObject({ code: 0, errors: "" });
		expect(stopped.output).toContain("已停止买入。正在发送的那一笔（如果有）无法撤回。");
		expect(stopped.output).toContain("请到 Hyperliquid 网页的 API 页面删除它");
		expect(bench.entries).toHaveLength(entries);
		expect(await bench.buy()).toMatchObject({ refusal: { code: "STOPPED" } });
		const again = await cli("stop", "--directory", bench.directory);
		expect(again).toMatchObject({ code: 0, errors: "" });
		expect(again.output).toContain("状态：已停止买入");
	});

	it("says what to do about a damaged journal, after having stopped", async () => {
		const bench = new Bench();
		await bench.open();
		await bench.authorize();
		await bench.executor.close();
		writeFileSync(bench.paths.journal, "x\n");
		const answer = await cli("stop", "--directory", bench.directory);
		expect(answer).toMatchObject({ code: 1, errors: "" });
		expect(answer.output).toContain(`${bench.paths.journal} 第 1 行`);
		expect(answer.output).toContain("已停止买入");
		expect(answer.output).toContain("删除这把 API 钥匙");
		expect(existsSync(bench.paths.permit)).toBe(false);
	});

	it.each([
		[[]],
		[["trade"]],
		[["status", "stop"]],
		[["status", "--network", "devnet"]],
		[["stop", "--force"]],
		[["status", "--directory"]],
	])("explains itself for %j", async (args) => {
		const answer = await cli(...args);
		expect(answer).toMatchObject({ code: 2, errors: "" });
		expect(answer.output).toContain("用法：");
	});
});

describe("the texts", () => {
	it("write numbers in full", () => {
		expect(formatUsd("1234567.899")).toBe("1,234,567.90");
		expect(formatUsd("0.004")).toBe("0.00");
		expect(formatNumber("1234.56789")).toBe("1,234.56789");
		expect(formatNumber("0.00000001")).toBe("0.00000001");
		expect([1, 59_999, 60_000, 3_600_000, 47 * 3_600_000, 48 * 3_600_000].map(formatDuration)).toEqual([
			"1 秒",
			"60 秒",
			"1 分钟",
			"1 小时",
			"47 小时",
			"2 天",
		]);
	});

	it("name every outcome of an order", async () => {
		const bench = await startBench();
		const answer = await bench.buy();
		if (answer.kind !== "order") throw new Error("refused");
		const text = (change: object) => describeOrder({ ...answer.order, ...change });
		expect(text({ filledSize: "0.0005" })).toContain("要求 0.00104，只成交了一部分");
		expect(text({ filledSize: null, averagePrice: null })).toContain("成交数量未知");
		expect(text({ averagePrice: null })).toContain("成交均价未知，共 99.79 USDC");
		expect(text({ state: "rejected", reason: "no" })).toContain("没有成交（no）");
		expect(text({ state: "not-sent", reason: "stopped" })).toContain("没有发出（准备过程中收到了停止）");
		expect(text({ state: "not-executed" })).toContain("经人工核对，没有成交");
		expect(text({ state: "unknown" })).toContain("结果不明");
	});

	it("say when to try again", () => {
		const text = describeRefusal({
			code: "TOO_FREQUENT" as RefusalCode,
			detail: { rule: "interval" },
			retryAfterMs: 4_100,
		});
		expect(text).toBe("两次买入之间至少隔 5 秒（5 秒后可以再试）");
	});
});

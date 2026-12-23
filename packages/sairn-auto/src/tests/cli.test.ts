import { execFile } from "node:child_process";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { describe, expect, it } from "vitest";
import {
	describeError,
	describeFailure,
	describeOrder,
	describeRefusal,
	describeStatus,
	formatDuration,
	formatNumber,
	formatUsd,
} from "../cli/text.ts";
import { directoryPaths, UnsafePathError } from "../journal/directory.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { JournalDamagedError, JournalMissingError } from "../journal/journal-file.ts";
import { JournalNewerError } from "../journal/ledger.ts";
import type { StoppedBy } from "../journal/records.ts";
import { Store } from "../journal/store.ts";
import { LimitSettingsError } from "../limits.ts";
import { stopFromOutside } from "../observer.ts";
import type { RefusalCode } from "../refusal.ts";
import type { BuyingState, ExecutorStatus } from "../status.ts";
import { ACCOUNT, agent, Bench, DAY, PERMIT, startBench, temporaryDirectory } from "./harness.ts";

const PACKAGE = join(import.meta.dirname, "../..");
const { scripts } = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as { scripts: { cli: string } };

interface CliResult {
	code: number;
	output: string;
	errors: string;
}

/** Runs exactly the command that `pnpm cli` runs, with this Node. */
function cliWith(env: Record<string, string>, ...args: string[]): Promise<CliResult> {
	const [node, ...script] = scripts.cli.split(" ");
	expect(node).toBe("node");
	const options = { cwd: PACKAGE, env: { ...process.env, ...env } };
	return new Promise((resolve) => {
		execFile(process.execPath, [...script, ...args], options, (error, output, errors) => {
			resolve({ code: error ? Number(error.code) : 0, output, errors });
		});
	});
}

const cli = (...args: string[]) => cliWith({}, ...args);

/** A directory as an executor of that network leaves it, with buying allowed. */
function authorizedDirectory(home: string, network: DraftNetwork): string {
	const directory = join(home, ".sairn-auto", network);
	const store = Store.open(directory, { network, now: Date.now });
	store.record("authorized", { account: ACCOUNT, agent: agent(1), validUntil: Date.now() + 30 * DAY, permit: PERMIT });
	writeFileSync(store.paths.permit, PERMIT, { mode: 0o600 });
	store.close();
	return directory;
}

describe("the command line", () => {
	it("plays the demo exactly as it is documented and cleans up", async () => {
		const TMPDIR = temporaryDirectory();
		const expected = readFileSync(join(import.meta.dirname, "fixtures/demo.txt"), "utf8");
		expect(await cliWith({ TMPDIR }, "demo")).toEqual({ code: 0, output: expected, errors: "" });
		expect(readdirSync(TMPDIR)).toEqual([]);
	});

	it("stops both networks when it is not told which, and shows the testnet one", async () => {
		const HOME = temporaryDirectory();
		const directories = [authorizedDirectory(HOME, "testnet"), authorizedDirectory(HOME, "mainnet")];
		expect((await cliWith({ HOME }, "status")).output).toContain("网络：测试网\n状态：可以买入");
		expect((await cliWith({ HOME }, "status", "--network", "mainnet")).output).toContain("网络：主网\n状态：可以买入");
		const answer = await cliWith({ HOME }, "stop");
		expect(answer).toMatchObject({ code: 0, errors: "" });
		expect(answer.output).toContain("网络：测试网\n状态：已停止买入");
		expect(answer.output).toContain("网络：主网\n状态：已停止买入");
		expect(directories.map((directory) => existsSync(directoryPaths(directory).permit))).toEqual([false, false]);
	});

	it("stops only the network it is told", async () => {
		const HOME = temporaryDirectory();
		const directories = [authorizedDirectory(HOME, "testnet"), authorizedDirectory(HOME, "mainnet")];
		expect(await cliWith({ HOME }, "stop", "--network", "mainnet")).toMatchObject({ code: 0 });
		expect(directories.map((directory) => existsSync(directoryPaths(directory).permit))).toEqual([true, false]);
	});

	it("stops the second network although the first is damaged, and says that it failed", async () => {
		const HOME = temporaryDirectory();
		const [damaged, sound] = [authorizedDirectory(HOME, "testnet"), authorizedDirectory(HOME, "mainnet")];
		writeFileSync(directoryPaths(damaged).journal, "x\n");
		const answer = await cliWith({ HOME }, "stop");
		expect(answer).toMatchObject({ code: 1, errors: "" });
		expect(answer.output).toContain("账本已损坏");
		expect(answer.output).toContain("网络：主网\n状态：已停止买入");
		expect(existsSync(directoryPaths(sound).permit)).toBe(false);
	});

	it.skipIf(process.getuid?.() === 0).each([
		[0o500, "没能停止买入，执行器可能还会继续买入", true],
		[0o300, "已停止买入，但断电后可能失效", false],
	])(
		"says what became of the stop when the disk refuses, and still stops the other: %o",
		async (mode, text, isThere) => {
			const HOME = temporaryDirectory();
			const [failing, sound] = [authorizedDirectory(HOME, "testnet"), authorizedDirectory(HOME, "mainnet")];
			chmodSync(failing, mode);
			const answer = await cliWith({ HOME }, "stop");
			chmodSync(failing, 0o700);
			expect(answer).toMatchObject({ code: 1, errors: "" });
			expect(answer.output).toContain(`${text}，请到 Hyperliquid 网页的 API 页面删除这把钥匙。读写文件失败：EACCES`);
			expect(answer.output).toContain("网络：主网\n状态：已停止买入");
			expect(existsSync(directoryPaths(failing).permit)).toBe(isThere);
			expect(existsSync(directoryPaths(sound).permit)).toBe(false);
		},
	);

	it("says that a journal is missing", async () => {
		const directory = authorizedDirectory(temporaryDirectory(), "testnet");
		rmSync(directoryPaths(directory).journal);
		const answer = await cli("status", "--directory", directory);
		expect(answer).toMatchObject({ code: 1, errors: "" });
		expect(answer.output).toContain("账本不见了");
	});

	it("shows and stops nothing where nothing is, and creates nothing", async () => {
		const directory = join(temporaryDirectory(), "none");
		expect(await cli("status", "--directory", directory)).toMatchObject({
			code: 0,
			output: `${directory} 里还没有授权，也没有任何记录。\n`,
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
		expect(before.output).toContain(
			"已用 98.80 USDC，还可用 2,901.20 USDC（1 笔；按本机时间估算，买入前会用交易所时间再核对）",
		);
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
		[["stop", "--network", "testnet", "--directory", "/x"]],
		[["stop", "--network", "mainnet", "--network", "testnet"]],
		[["stop", "--directory", "/x", "--directory", "/y"]],
		[["stop", "--directory", ""]],
		[["status", "--directory", "x"]],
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
		expect([formatUsd("0.001", 3), formatUsd("0.009", 0)]).toEqual(["0.01", "0.00"]);
		expect(formatNumber("1234.56789")).toBe("1,234.56789");
		expect(formatNumber("0.00000001")).toBe("0.00000001");
		const HOUR = 3_600_000;
		const lengths = [1, 59_999, 60_000, 60_001, HOUR, 110 * 60_000, 47 * HOUR, 48 * HOUR, 48 * HOUR + 1];
		expect(lengths.map(formatDuration)).toEqual([
			"1 秒",
			"60 秒",
			"1 分钟",
			"2 分钟",
			"1 小时",
			"2 小时",
			"47 小时",
			"2 天",
			"3 天",
		]);
	});

	it("name every outcome of an order", async () => {
		const bench = await startBench();
		const answer = await bench.buy();
		if (answer.kind !== "order") throw new Error("refused");
		const text = (change: object) => describeOrder({ ...answer.order, ...change });
		expect(text({ filledSize: "0.0005" })).toContain("要求 0.00104，只成交了一部分");
		expect(text({ filledSize: null, averagePrice: null })).toContain("成交数量未知（按最高金额计入限额）");
		expect(text({ filledSize: null, averagePrice: null, side: "sell" })).toMatch(/成交数量未知$/);
		expect(text({ averagePrice: null })).toContain("成交均价未知，最多 99.788 USDC");
		expect(text({ averagePrice: null, side: "sell" })).toContain("成交均价未知，至少 99.788 USDC");
		expect(text({ state: "not-sent", reason: "constructor" })).toContain("没有发出（constructor）");
		expect(text({ state: "rejected", reason: "no" })).toContain("没有成交（no）");
		expect(text({ state: "not-sent", reason: "stopped" })).toContain("没有发出（准备过程中收到了停止）");
		expect(text({ state: "not-executed" })).toContain("经人工核对，没有成交（24 小时内仍按最高金额计入限额）");
		expect(text({ state: "not-executed", side: "sell" })).toMatch(/经人工核对，没有成交$/);
		expect(text({ state: "unknown" })).toContain("结果不明");
	});

	it("do not name anyone for a stop that nobody signed", async () => {
		const bench = await startBench();
		stopFromOutside(bench.directory);
		await bench.buy();
		expect(describeStatus(bench.executor.status()).join("\n")).toContain(
			"买入许可文件不见了，或者不是给这次授权的；谁停的没有记录",
		);
	});

	it("do not contradict themselves by rounding, and tell what waits for an unknown outcome", () => {
		const text = (code: RefusalCode, detail: Record<string, string>) => describeRefusal({ code, detail });
		expect(text("ORDER_LIMIT", { notional: "1000.004", limit: "1000" })).toContain("1,000.004 USDC 超过单笔上限");
		expect(text("BELOW_MINIMUM", { notional: "11.999", minimum: "12" })).toContain("11.999 USDC 低于最低 12");
		expect(text("DAILY_LIMIT", { used: "2999.996", limit: "3000" })).toContain("已用 2,999.996 USDC");
		expect(text("PENDING_UNKNOWN", { side: "buy", requestId: "x" })).toContain("不再买入");
		expect(text("PENDING_UNKNOWN", { side: "sell", requestId: "x" })).toContain("这个市场上一笔卖出 x");
	});

	it("say what could not be written down", () => {
		const text = (code: RefusalCode, detail: Record<string, string>) => describeRefusal({ code, detail });
		expect(text("NOT_SENT", { reason: "permit", isRecorded: "true" })).toBe(
			"没有发出：读不到买入许可文件，没法确认有没有人停止过",
		);
		expect(text("NOT_SENT", { reason: "stale", isRecorded: "false" })).toMatch(
			/没法确认这一点已经记进账本；重启后先看状态，这一笔可能显示为结果不明$/,
		);
		expect(text("DUPLICATE_ORDER", { requestId: "x" })).toMatch(/已停止买入$/);
		expect(text("JOURNAL_UNAVAILABLE", { reason: "EIO" })).toMatch(/要重启后看状态（EIO）$/);
	});

	it("add to any refusal that a restart could undo the stop, once", () => {
		const warning = "。买入已经停止，但没能写进磁盘，重启后可能失效，请到 Hyperliquid 网页的 API 页面删除这把钥匙";
		for (const [code, detail] of [
			["DUPLICATE_ORDER", { requestId: "x" }],
			["JOURNAL_UNAVAILABLE", { reason: "EIO" }],
			["STOPPED", {}],
			["TOO_FREQUENT", { rule: "interval" }],
		] as [RefusalCode, Record<string, string>][]) {
			const plain = describeRefusal({ code, detail, retryAfterMs: 1_000 });
			const atRisk = { code, detail: { ...detail, isStopDurable: "false" }, retryAfterMs: 1_000 };
			expect(plain).not.toContain("重启后可能失效");
			expect(describeRefusal(atRisk)).toBe(`${plain}${warning}`);
		}
	});

	it("name a reason of the exchange's port as such, even one that reads like an own reason", () => {
		const text = (reason: string) => describeRefusal({ code: "NOT_SENT", detail: { reason, isRecorded: "true" } });
		expect(text("expired")).toBe("没有发出：授权已到期，或剩余不到 24 小时不能再买入");
		expect(text("port: expired")).toBe("没有发出：交易所接口给的原因是 expired");
		expect(text("too-late")).toBe("没有发出：订单剩余的有效时间不足 5 秒（准备太久，或者授权马上到期）");
	});

	it("say what each state means, who stopped and what only the files say", async () => {
		const bench = await startBench();
		const status = bench.executor.status();
		const linesOf = (change: Partial<ExecutorStatus>) => describeStatus({ ...status, ...change });
		const states: Record<BuyingState, string> = {
			allowed: "可以买入",
			"not-authorized": "还没有授权",
			"waiting-for-outcome": "暂停买入：有订单结果不明",
			stopped: "已停止买入",
			"permit-unreadable": "读不到买入许可文件，现在不能买入",
			expiring: "授权剩余不到 24 小时，只能卖出",
			expired: "授权已到期，什么都不会发出",
			"journal-unavailable": "账本写不进去，什么都不会发出",
		};
		for (const [buying, text] of Object.entries(states)) {
			expect(linesOf({ buying: buying as BuyingState })[1]).toBe(`状态：${text}`);
		}
		const stoppedBy: Record<StoppedBy, string> = {
			ai: "由 AI 停止",
			person: "由你停止",
			executor: "执行器自己停止",
			outside: "买入许可文件不见了，或者不是给这次授权的；谁停的没有记录",
		};
		for (const [by, text] of Object.entries(stoppedBy)) {
			const stop = { by: by as StoppedBy, reason: "", at: status.authorization?.validUntil ?? 0 };
			expect(linesOf({ stop })[2]).toMatch(new RegExp(`^停止：\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d ${text}$`));
		}
		const atRisk = "注意：买入已经停止，但没能写进磁盘，重启后可能失效";
		const filesOnly = "以上只是磁盘上的内容";
		for (const [isStopDurable, own, other] of [
			[true, false, false],
			[false, true, false],
			[null, false, true],
		] as const) {
			const text = linesOf({ isStopDurable }).join("\n");
			expect([text.includes(atRisk), text.includes(filesOnly)]).toEqual([own, other]);
		}
	});

	it("say what a person can do about each failure, and call every other one a bug", () => {
		const failure = (error: unknown) => describeFailure(error, "/d");
		expect(failure(new AlreadyRunningError())).toBe("已经有一个执行器在使用这个目录。");
		expect(failure(new JournalDamagedError(3, "x"))).toMatch(
			/^账本已损坏：\/d\/journal\.jsonl 第 3 行。.*删除这把 API 钥匙/,
		);
		expect(failure(new JournalMissingError())).toMatch(/^账本不见了：\/d .*删除这把 API 钥匙/);
		expect(failure(new JournalNewerError(2))).toBe("账本来自更新的版本，请先升级本程序。");
		expect(failure(new LimitSettingsError("unknown-key", "a"))).toBe("config.json 里的限额设置有误：unknown-key: a");
		expect(failure(Object.assign(new Error("EIO: x"), { code: "EIO" }))).toBe("读写文件失败：EIO: x");
		expect(failure(new TypeError("x"))).toBeNull();
		expect(describeError(new TypeError("x"), "/d")).toMatch(/^程序内部错误：TypeError: x/);
	});

	it("give the reason that applies", () => {
		const text = (code: RefusalCode, reason: string) => describeRefusal({ code, detail: { reason } });
		expect(text("NOT_AUTHORIZED", "never-authorized")).toBe("还没有授权");
		expect(text("NOT_AUTHORIZED", "agent-not-listed")).toBe("交易所上没有这把钥匙的授权");
		expect(text("NOT_AUTHORIZED", "approval-ended")).toBe("这把钥匙的授权已经到期，没有启用");
		expect(text("NOT_AUTHORIZED", "no-permit")).toBe("买入许可文件写不进去，没有启用");
		expect(text("CANNOT_SETTLE", "no-open-question")).toBe("这个编号没有等待人工核对的订单");
		expect(text("CANNOT_SETTLE", "too-early")).toBe("还不能确认这笔订单不会再成交，现在不能人工登记");
		expect(text("CANNOT_SETTLE", "no-clear-no")).toContain("没有明确回答“没有这笔订单”");
		expect(text("LIMITS_UNREADABLE", "unknown-key: a")).toContain("（unknown-key: a）");
		expect(text("LIMITS_UNREADABLE", "UNSAFE_PATH")).toContain("chmod 600");
		expect(describeFailure(new UnsafePathError("/d/config.json", "a link"), "/d")).toMatch(
			/config\.json: a link。.*chmod 600/,
		);
	});

	it("round what is left down and what is used up", async () => {
		const bench = await startBench();
		await bench.buy("100", { limitPrice: "95950.1" });
		const status = bench.executor.status();
		const usage = { ...status.usage, spentUsd: "98.001", remainingUsd: "2901.999" };
		const text = describeStatus({ ...status, usage }).join("\n");
		expect(text).toContain("已用 98.01 USDC，还可用 2,901.99 USDC");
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

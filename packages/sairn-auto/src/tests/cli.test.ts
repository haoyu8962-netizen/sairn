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
	describeStopFailure,
	formatDuration,
	formatNumber,
	formatUsd,
} from "../cli/text.ts";
import { defaultDirectory, directoryPaths, UnsafePathError } from "../journal/directory.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { JournalDamagedError, JournalMissingError } from "../journal/journal-file.ts";
import { JournalNewerError } from "../journal/ledger.ts";
import type { StoppedBy } from "../journal/records.ts";
import { Store } from "../journal/store.ts";
import { LimitSettingsError } from "../limits.ts";
import { stopFromOutside } from "../observer.ts";
import type { RefusalCode } from "../refusal.ts";
import { LongPathError } from "../socket/path.ts";
import type { BuyingState, ExecutorStatus } from "../status.ts";
import { ACCOUNT, agent, Bench, DAY, PERMIT, startBench, temporaryDirectory } from "./harness.ts";

const DELETE_THE_KEY = "请到 Sairn 测试网的 API 钱包页 https://testnet.sairn.ai/api-wallet 删除这把钥匙";
const AUTHORIZE_AGAIN = "要恢复买入，请用户先到执行器的窗口按 Ctrl-C，再运行 authorize 重新授权";
const SETTLE_BY_HAND =
	"过一分钟还是不明的话，请用户到执行器的窗口按 Ctrl-C，再重新运行 run，按提示登记这一笔有没有成交";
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
	const authorizedAt = Date.now();
	const validUntil = authorizedAt + 30 * DAY;
	store.record("authorized", { account: ACCOUNT, agent: agent(1), validUntil, authorizedAt, permit: PERMIT });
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
		expect((await cliWith({ HOME }, "status")).output).toContain("网络：测试网\n状态：本地允许尝试买入");
		expect((await cliWith({ HOME }, "status", "--network", "mainnet")).output).toContain(
			"网络：主网\n状态：本地允许尝试买入",
		);
		const answer = await cliWith({ HOME }, "stop");
		expect(answer).toMatchObject({ code: 0, errors: "" });
		expect(answer.output).toContain("网络：测试网\n状态：已停止买入");
		expect(answer.output).toContain("网络：主网\n状态：已停止买入");
		expect(directories.map((directory) => existsSync(directoryPaths(directory).permit))).toEqual([false, false]);
	});

	it("does not advise a testnet restart or testnet revocation for a mainnet stop", async () => {
		const HOME = temporaryDirectory();
		authorizedDirectory(HOME, "mainnet");
		const answer = await cliWith({ HOME }, "stop", "--network", "mainnet");
		expect(answer.code).toBe(0);
		expect(answer.output).toContain("本版本不能在主网交易");
		expect(answer.output).toContain("https://app.sairn.ai/api-wallet");
		expect(answer.output).not.toContain("testnet.sairn.ai");
		expect(answer.output).not.toContain("authorize --directory");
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
			expect(answer.output).toContain(`${text}，${DELETE_THE_KEY}。读写文件失败：EACCES`);
			expect(answer.output).toContain("网络：主网\n状态：已停止买入");
			expect(existsSync(directoryPaths(failing).permit)).toBe(isThere);
			expect(existsSync(directoryPaths(sound).permit)).toBe(false);
		},
	);

	it.each(["testnet", "mainnet"] as const)(
		"cannot confirm a %s stop from a permit without a journal",
		async (network) => {
			const home = temporaryDirectory();
			const paths = directoryPaths(authorizedDirectory(home, network));
			rmSync(paths.journal);
			rmSync(paths.created);
			const answer = await cliWith({ HOME: home }, "stop", "--network", network);
			expect(existsSync(paths.permit)).toBe(false);
			expect(answer).toMatchObject({ code: 1, errors: "" });
			expect(answer.output).toContain("已移除当前目录的买入许可");
			expect(answer.output).toContain("无法核对是否有未决买入");
			expect(answer.output).not.toContain("已停止买入。");
			expect(answer.output).not.toContain("还没有授权");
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
		expect(before.output).toContain("状态：本地允许尝试买入");
		expect(before.output).toContain(
			"已用 98.80 USDC，还可用 2,901.20 USDC（1 笔；按本机时间估算，买入前会用交易所时间再核对）",
		);
		expect(before.output).toContain("first 买入 0.00104 BTC，均价 95,000，共 98.80 USDC");
		expect(before.output).not.toContain("0x");
		const entries = bench.entries.length;

		const stopped = await cli("stop", "--directory", bench.directory);
		expect(stopped).toMatchObject({ code: 0, errors: "" });
		expect(stopped.output).toContain("已停止买入。正在发送的那一笔（如果有）无法撤回。");
		expect(stopped.output).toContain("请到 https://testnet.sairn.ai/api-wallet 删除它");
		expect(bench.entries).toHaveLength(entries);
		expect(await bench.buy()).toMatchObject({ refusal: { code: "STOPPED" } });
		const again = await cli("stop", "--directory", bench.directory);
		expect(again).toMatchObject({ code: 0, errors: "" });
		expect(again.output).toContain("状态：已停止买入");
	});

	it("reports the mainnet journal when the limit file permissions are wrong", async () => {
		const home = temporaryDirectory();
		const paths = directoryPaths(authorizedDirectory(home, "mainnet"));
		writeFileSync(paths.config, "{}", { mode: 0o600 });
		chmodSync(paths.config, 0o644);
		const answer = await cliWith({ HOME: home }, "stop", "--network", "mainnet");
		expect(answer).toMatchObject({ code: 1, errors: "" });
		expect(existsSync(paths.permit)).toBe(false);
		expect(answer.output).toContain("网络：主网");
		expect(answer.output).toContain("已移除当前目录的买入许可");
		expect(answer.output).toContain("文件不安全");
		expect(answer.output).toContain("本机停买不会撤销交易所授权");
		expect(answer.output).toContain("https://app.sairn.ai/api-wallet");
		expect(answer.output).not.toContain("testnet.sairn.ai");
		expect(answer.output).not.toContain("无法确认停买的网络");
	});

	it("keeps the journal's network and an unresolved buy visible when limits are invalid", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		expect(await bench.buy()).toMatchObject({ order: { state: "unknown" } });
		await bench.executor.close();
		writeFileSync(bench.paths.config, "{", { mode: 0o600 });
		for (const removed of [true, false]) {
			const answer = await cli("stop", "--directory", bench.directory);
			expect(answer).toMatchObject({ code: 1, errors: "" });
			expect(existsSync(bench.paths.permit)).toBe(false);
			expect(answer.output).toContain("网络：测试网");
			expect(answer.output).toContain(removed ? "已移除当前目录的买入许可" : "当前目录没有买入许可");
			expect(answer.output).toContain("编号 r-1 的买入结果还不清楚");
			expect(answer.output).toContain("本机停买不会撤销交易所授权");
			expect(answer.output).toContain("https://testnet.sairn.ai/api-wallet");
			expect(answer.output).toContain("config.json 里的限额设置有误");
			expect(answer.output).not.toContain("无法确认停买的网络");
		}
	});

	it.each(["failed", "at-risk"] as const)("points a %s mainnet permit removal at the mainnet API page", (kind) => {
		const error = Object.assign(new Error("EACCES"), { code: "EACCES" });
		const text = describeStopFailure({ kind, error }, defaultDirectory("mainnet"));
		expect(text).toContain(kind === "failed" ? "没能停止买入" : "断电后可能失效");
		expect(text).toContain("https://app.sairn.ai/api-wallet");
		expect(text).not.toContain("testnet.sairn.ai");
	});

	it.each(["missing", "damaged"])("gives only mainnet revocation advice for a %s mainnet journal", async (kind) => {
		const HOME = temporaryDirectory();
		const paths = directoryPaths(authorizedDirectory(HOME, "mainnet"));
		if (kind === "missing") rmSync(paths.journal);
		else writeFileSync(paths.journal, "x\n");
		const answer = await cliWith({ HOME }, "stop", "--network", "mainnet");
		expect(answer).toMatchObject({ code: 1, errors: "" });
		expect(existsSync(paths.permit)).toBe(false);
		expect(answer.output).toContain("无法确认停买的网络");
		expect(answer.output).toContain("本版本不能在主网交易");
		expect(answer.output).not.toContain("重新授权");
		expect(answer.output).toContain("https://app.sairn.ai/api-wallet");
		expect(answer.output).not.toContain("testnet.sairn.ai");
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
		expect(answer.output).toContain("已移除当前目录的买入许可");
		expect(answer.output).toContain("无法核对是否有未决买入");
		expect(answer.output).not.toContain("已停止买入。");
		expect(answer.output).toContain(
			"先到 https://testnet.sairn.ai/api-wallet（主网钥匙请到 https://app.sairn.ai/api-wallet） 删除这把钥匙",
		);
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
		[["authorize", "--network", "mainnet"]],
		[["run", "--network", "mainnet"]],
		[["connect", "--network", "mainnet"]],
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

	it("explain in words the refusals that a person will meet, and leave the others as they are", async () => {
		const bench = await startBench();
		const answer = await bench.buy();
		if (answer.kind !== "order") throw new Error("refused");
		const text = (change: object) => describeOrder({ ...answer.order, state: "rejected", ...change });
		const reason = "Order could not immediately match against any resting orders. asset=11035";
		expect(text({ reason, limitPrice: "1234.5" })).toBe(
			"买入 0.00104 BTC：没有成交（没有人在 1,234.5 或更低的价格卖）",
		);
		expect(text({ reason, limitPrice: "1234.5", side: "sell" })).toBe(
			"卖出 0.00104 BTC：没有成交（没有人在 1,234.5 或更高的价格买）",
		);
		expect(text({ reason: "Insufficient spot balance asset=11035" })).toContain(
			"（Insufficient spot balance asset=11035）",
		);
		expect(text({ reason: undefined })).toContain("没有成交（被拒绝）");
		for (const [said, meaning] of [
			[`User or API Wallet ${agent(1)} does not exist.`, "当时交易所上没有这把钥匙的授权"],
			[`Must deposit before performing actions. User: ${agent(1)}`, "当时账户没有入过金，或者这把钥匙刚刚被删除"],
			["rejected", "交易所记录为被拒绝"],
			["canceled", "交易所记录为已取消"],
		]) {
			expect(text({ reason: said })).toBe(`买入 0.00104 BTC：没有成交（${meaning}）`);
		}
	});

	it("say what was bought or sold, for how much, and where the fee comes from", async () => {
		const bench = await startBench();
		const answer = await bench.buy();
		if (answer.kind !== "order") throw new Error("refused");
		expect(describeOrder(answer.order)).toBe("买入 0.00104 BTC，均价 95,000，共 98.80 USDC（手续费从买到的币里扣）");
		expect(describeOrder({ ...answer.order, side: "sell" })).toBe(
			"卖出 0.00104 BTC，均价 95,000，共 98.80 USDC（还没减去手续费）",
		);
	});

	it("name the command that lets buying go on, and only when there is one", async () => {
		const bench = await startBench();
		const status = bench.executor.status();
		const textOf = (change: Partial<ExecutorStatus>) => describeStatus({ ...status, ...change }, "/d e").join("\n");
		const command = /^ {2}\S*node .*authorize --directory '\/d e'$/m;
		expect(textOf({ buying: "not-authorized" })).toMatch(/要先由用户自己在终端窗口里授权：\n {2}/);
		for (const buying of ["not-authorized", "stopped", "approval-gone", "expiring", "expired"] as const) {
			expect(textOf({ buying })).toMatch(command);
			if (buying !== "not-authorized") {
				expect(textOf({ buying })).toContain("要恢复买入，用户先到执行器的窗口按 Ctrl-C（如果开着）");
			}
		}
		for (const buying of ["allowed", "waiting-for-outcome", "waiting-for-review", "permit-unreadable"] as const) {
			expect(textOf({ buying })).not.toContain("authorize");
		}
		expect(textOf({ buying: "stopped", network: "mainnet" })).not.toContain("authorize");
	});

	it("say after an unclear outcome what a person can do about it", async () => {
		const bench = await startBench();
		const answer = await bench.buy();
		if (answer.kind !== "order") throw new Error("refused");
		const status = bench.executor.status();
		const lines = describeStatus({ ...status, unresolved: [{ ...answer.order, state: "unknown" }] }, "/d");
		const at = lines.findIndex((line) => line.startsWith("结果不明："));
		expect(lines[at + 1]).toBe(`${SETTLE_BY_HAND}。`);
		expect(describeStatus(status, "/d").join("\n")).not.toContain(SETTLE_BY_HAND);
	});

	it("say what a person can do about trades that are not the executor's", async () => {
		const status = (await startBench()).executor.status();
		const otherTrades = { count: 2, coin: "@1035", side: "buy", size: "2", price: "25", time: 0 } as const;
		const lines = describeStatus({ ...status, otherTrades }, "/d");
		const at = lines.findIndex((line) => line.startsWith("不是执行器下的成交：2 笔"));
		expect(lines[at + 1]).toMatch(/^如果是用户自己做的，.*重新运行 run 并确认；如果不是，.*删除钥匙，.*重新授权。$/);
		expect(describeStatus(status, "/d").join("\n")).not.toContain("如果是用户自己做的");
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
		expect(describeStatus(bench.executor.status(), bench.directory).join("\n")).toContain(
			"买入许可文件不见了，或者不是给这次授权的；谁停的没有记录",
		);
	});

	it("add to any refusal that a restart could undo the stop, once", () => {
		const warning = `。买入已经停止，但不能确认已经写进磁盘，重启后可能失效，${DELETE_THE_KEY}`;
		const others = `。不能确认买入已经停止，别的执行器可能还在买入，${DELETE_THE_KEY}`;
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
			const uncertain = { ...atRisk, detail: { ...atRisk.detail, mayOthersBuy: "true" } };
			expect(describeRefusal(uncertain)).toBe(`${plain}${others}`);
		}
	});

	it("say what each state means, who stopped and what only the files say", async () => {
		const bench = await startBench();
		const status = bench.executor.status();
		const linesOf = (change: Partial<ExecutorStatus>) => describeStatus({ ...status, ...change }, "/d");
		const states: Record<BuyingState, string> = {
			allowed: "本地允许尝试买入（取整后仍须满足最低金额和上限）",
			"no-markets": "没有开放可买入的市场",
			"order-limit": "单笔上限低于最低买入金额 12 USDC",
			"daily-limit": "24 小时可用额度低于最低买入金额 12 USDC",
			"order-count-limit": "已达到 24 小时买入笔数上限",
			"send-count-limit": "已达到 24 小时买入发送次数上限",
			"not-authorized": "还没有授权",
			"waiting-for-outcome": "暂停买入：有订单结果不明",
			"waiting-for-review": "暂停买入：账户里有不是执行器下的成交",
			stopped: "已停止买入",
			"approval-gone": "交易所上已经没有这把钥匙的授权，买卖都会被拒绝",
			"permit-unreadable": "读不到买入许可文件，现在不能买入",
			expiring: "授权只剩 24 小时以内，只能卖出",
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
		const atRisk = "注意：买入已经停止，但不能确认已经写进磁盘，重启后可能失效";
		const others = "注意：不能确认买入已经停止，别的执行器可能还在买入";
		const filesOnly =
			"以上只是磁盘上的内容：正在运行的执行器如果写不进磁盘，它知道的停止、故障或订单结果这里看不到。钥匙在交易所上还有没有效，这里也看不到，启动执行器时会核对。";
		for (const [isStopDurable, mayOthersBuy, expected] of [
			[true, false, []],
			[false, false, [atRisk]],
			[false, true, [others]],
			[null, null, [filesOnly]],
		] as const) {
			const text = linesOf({ isStopDurable, mayOthersBuy }).join("\n");
			expect([atRisk, others, filesOnly].filter((line) => text.includes(line))).toEqual(expected);
		}
	});

	it("say what a person can do about each failure, and call every other one a bug", () => {
		const failure = (error: unknown) => describeFailure(error, "/d");
		const wayOut =
			"为了安全，执行器不会自己修复它。处理方法：先到 https://testnet.sairn.ai/api-wallet（主网钥匙请到 https://app.sairn.ai/api-wallet） 删除这把钥匙，再把整个目录改名留存，然后重新授权一把新钥匙。新的账本不记得以前的订单；24 小时额度会在下单时按交易所的成交记录补算，状态里看不到。";
		expect(failure(new AlreadyRunningError())).toBe(
			"另一个窗口里的执行器（或授权）正在使用这个目录。请先到那个窗口按 Ctrl-C 停下，再运行这个命令。",
		);
		expect(failure(new LongPathError("/d/executor.sock"))).toBe("目录的路径太长，请换一个短一点的目录：/d");
		expect(failure(new JournalDamagedError(3, "x"))).toBe(`账本已损坏：/d/journal.jsonl 第 3 行。${wayOut}`);
		expect(failure(new JournalMissingError())).toBe(`账本不见了：/d 以前用过，但里面没有 journal.jsonl。${wayOut}`);
		expect(failure(new JournalNewerError(2))).toBe("账本来自更新的版本，请先升级本程序。");
		expect(failure(new LimitSettingsError("unknown-key", "a"))).toBe("config.json 里的限额设置有误：unknown-key: a");
		expect(failure(Object.assign(new Error("EIO: x"), { code: "EIO" }))).toBe("读写文件失败：EIO: x");
		expect(failure(new TypeError("x"))).toBeNull();
		expect(describeError(new TypeError("x"), "/d")).toMatch(/^程序内部错误：TypeError: x/);
	});

	it("say for every refusal exactly this", () => {
		const texts: Record<RefusalCode, [Record<string, string>, string][]> = {
			INVALID_REQUEST: [
				[{ field: "side" }, "请求内容有误（side）"],
				[{ field: "size", reason: "no-amount" }, "请求内容有误（没有给数量：买入给 notional 或 size，卖出给 size）"],
				[{ field: "size", reason: "two-amounts" }, "请求内容有误（size 和 notional 只能给一个）"],
				[
					{ field: "notional", reason: "sell-by-notional" },
					"请求内容有误（卖出要用 size 给币的数量，不能用 notional）",
				],
			],
			REQUEST_ID_REUSED: [[{ requestId: "x" }, "编号 x 已经用于另一笔不同的订单，先查原来那一笔的结果"]],
			CLOSED: [[{}, "执行器正在关闭"]],
			BUSY: [[{}, "正在处理另一笔请求，这次没有处理。几秒后用同一个编号再试；这个编号以前下过的话，结果不变"]],
			IN_PROGRESS: [[{}, "这一笔正在处理，可能会成交。几秒后用同一个编号查询"]],
			JOURNAL_UNAVAILABLE: [
				[{ reason: "EIO" }, "账本写不进去，什么都不会再发出；刚才这一步有没有记下，要重启后看状态（EIO）"],
			],
			LIMITS_UNREADABLE: [
				[{ reason: "not-json" }, "config.json 里的限额设置有误或读不出来，不能买入（not-json）"],
				[
					{ reason: "UNSAFE_PATH" },
					"config.json 里的限额设置有误或读不出来，不能买入（必须是你自己的、别人不能读写的普通文件或目录：文件 chmod 600，目录 chmod 700）",
				],
			],
			NOT_AUTHORIZED: [
				[{ reason: "never-authorized" }, "还没有授权"],
				[{ reason: "agent-not-listed" }, "交易所上没有这把钥匙的授权"],
				[{ reason: "approval-gone" }, `交易所上已经没有这把钥匙的授权，买卖都会被拒绝。${AUTHORIZE_AGAIN}`],
				[{ reason: "approval-ended" }, "这把钥匙的授权已经到期，没有启用"],
				[{ reason: "no-permit" }, "买入许可文件写不进去，没有启用"],
				[{ reason: "no-end" }, "交易所没有给出这把钥匙的到期时间，没有启用"],
				[
					{ reason: "other-account", owner: "0x1" },
					"这把钥匙是另一个账户 0x1 批准的，没有启用；请用那个账户登录 https://testnet.sairn.ai/api-wallet 删除它",
				],
				[
					{ reason: "other-agents", agents: "bot 0x2" },
					"账户里还有别的钥匙，请先到 https://testnet.sairn.ai/api-wallet 删除：bot 0x2",
				],
				[{ reason: "agent-without-name" }, "这把钥匙属于账户 B，但未出现在命名授权列表里。请停止使用并核对授权"],
				[{ reason: "given-up" }, "核对途中已经退出，没有启用"],
			],
			AUTH_EXPIRED: [[{}, `授权已经到期，不再发出任何订单。${AUTHORIZE_AGAIN}`]],
			AUTH_EXPIRING: [[{}, `授权只剩 24 小时以内，只能卖出，不能买入。${AUTHORIZE_AGAIN}`]],
			STOPPED: [[{}, `已经停止买入。${AUTHORIZE_AGAIN}`]],
			PERMIT_UNREADABLE: [[{}, "读不到买入许可文件，现在不能买入，也没法确认有没有人停止过"]],
			PENDING_UNKNOWN: [
				[{ side: "buy", requestId: "x" }, `订单 x 的结果还不清楚，弄清之前不再买入。${SETTLE_BY_HAND}`],
				[{ side: "sell", requestId: "x" }, "这个市场上一笔卖出 x 的结果还不清楚，先等它不可能再成交"],
			],
			DATA_UNAVAILABLE: [
				[{ source: "time" }, "没有及时读到可靠的交易所时间，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "spot-meta" }, "没有及时读到可靠的市场列表，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "order" }, "没有及时读到可靠的历史订单，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "permissions" }, "没有及时读到可靠的授权状态，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "market" }, "没有及时读到可靠的行情，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "account" }, "没有及时读到可靠的账户信息，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[{ source: "activity" }, "没有及时读到可靠的挂单和成交记录，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
				[
					{ source: "holdings" },
					"没有及时读到可靠的账户里的其他资产，可能是网络不通或者交易所暂时没有回答，请稍后再试",
				],
				[{ source: "exchange" }, "没有及时读到可靠的交易所数据，可能是网络不通或者交易所暂时没有回答，请稍后再试"],
			],
			LEGAL_NOT_ALLOWED: [
				[{}, "交易所条款状态不允许买入（没有接受条款，或者受到限制），请用这个账户登录 https://testnet.sairn.ai 查看"],
			],
			ACCOUNT_MODE: [
				[
					{ mode: "x" },
					"账户类型是 x，只支持手动（Manual，disabled）。请到 https://testnet.sairn.ai/portfolio 的账户模式里选择手动（Manual）",
				],
				[
					{ mode: "default" },
					"账户还没有选过类型。请先给它转入测试 USDC（没有入过金就改不了），再到 https://testnet.sairn.ai/portfolio 的账户模式里选择手动（Manual）",
				],
			],
			NOT_DEDICATED: [
				[
					{ holdings: "sub-accounts, led-vaults, vault-deposits, staking, borrow-lend, perp-positions" },
					"账户里还有现货以外的东西（子账户、自己开的金库、金库存款、质押、借贷、永续仓位），请换一个专门给 AI 用的账户，或者先清空",
				],
			],
			OPEN_ORDERS: [[{ count: "2" }, "账户里有 2 笔挂单，不是执行器下的，撤掉之后才能买入"]],
			OTHER_TRADES: [
				[
					{ count: "2" },
					"账户里有 2 笔成交不是执行器下的，要由人处理以后才能买入。如果是用户自己做的，请用户到执行器的窗口按 Ctrl-C，再重新运行 run 并确认；如果不是，请用户马上到 https://testnet.sairn.ai/api-wallet 删除钥匙，再运行 authorize 重新授权",
				],
			],
			REQUEST_BUDGET: [[{ left: "9" }, "交易所剩余请求次数只有 9，留给卖出用"]],
			MARKET_NOT_ALLOWED: [[{ market: "x" }, "x 不在允许的市场里"]],
			PRICE_OFF_TICK: [[{ price: "1.23", example: "1.2" }, "价格 1.23 不符合最小变动单位，可以用 1.2"]],
			PRICE_OUT_OF_RANGE: [
				[{ price: "2000", worst: "1000" }, "价格 2,000 偏离行情太多，最差只接受 1,000"],
				[{}, "行情价格异常"],
			],
			SIZE_PRECISION: [
				[{ size: "0.123", maxDecimals: "2", example: "0.12" }, "数量 0.123 的小数太多，最多 2 位，可以用 0.12"],
				[{ size: "0.001", maxDecimals: "2", example: "0" }, "数量 0.001 的小数太多，最多 2 位，这么少不能交易"],
			],
			BELOW_MINIMUM: [
				[{ notional: "11.999", minimum: "12", isRounded: "false" }, "金额 11.999 USDC 低于最低 12 USDC"],
				[
					{ notional: "11.999", minimum: "12", isRounded: "true" },
					"数量取整以后只有 11.999 USDC，低于最低 12 USDC，请多给一点",
				],
			],
			ORDER_LIMIT: [[{ notional: "1000.004", limit: "1000" }, "金额 1,000.004 USDC 超过单笔上限 1,000.00 USDC"]],
			DAILY_LIMIT: [
				[{ used: "2999.996", limit: "3000" }, "24 小时内已用 2,999.996 USDC，这一笔会超过上限 3,000.00 USDC"],
			],
			TOO_FREQUENT: [
				[{ rule: "interval" }, "两次买入之间至少隔 5 秒"],
				[{ rule: "requests" }, "一分钟内向交易所问得太多，剩下的留给卖出"],
				[{ rule: "orders", limit: "50" }, "24 小时内的买入次数已到上限 50 次"],
			],
			INSUFFICIENT_BALANCE: [[{ needed: "1000", available: "9" }, "余额不够：需要 1,000，可用 9"]],
			DUPLICATE_ORDER: [
				[{ requestId: "x" }, "交易所上已经有编号 x 的订单，但账本里没有它发出过的记录；账本不完整，已停止买入"],
			],
			NOT_SENT: [
				[{ reason: "stopped" }, "没有发出：准备过程中收到了停止"],
				[{ reason: "permit" }, "没有发出：读不到买入许可文件，没法确认有没有人停止过"],
				[{ reason: "journal" }, "没有发出：账本或锁文件读不到，或者刚被移走、替换或改动"],
				[{ reason: "clock" }, "没有发出：时间校准失效"],
				[{ reason: "too-late" }, "没有发出：订单剩余的有效时间不足 5 秒（准备太久，或者授权马上到期）"],
				[{ reason: "stale" }, "没有发出：向交易所问到的内容已经过时"],
				[{ reason: "expired" }, "没有发出：授权已到期，或只剩 24 小时以内，不能再买入"],
				[{ reason: "closing" }, "没有发出：执行器正在关闭"],
				[{ reason: "port: expired" }, "没有发出：交易所接口给的原因是 expired"],
				[
					{ reason: "clock", isRecorded: "false" },
					"没有发出：时间校准失效。没法确认这一点已经记进账本；重启后先看状态，这一笔可能显示为结果不明",
				],
			],
			CANNOT_SETTLE: [
				[{ reason: "no-open-question" }, "这个编号没有等待人工核对的订单"],
				[{ reason: "too-early" }, "还不能确认这笔订单不会再成交，现在不能人工登记"],
				[{ reason: "no-clear-no" }, "交易所没有明确回答“没有这笔订单”，不能登记为没有成交"],
			],
			AGENT_REUSED: [[{}, "这把钥匙以前用过，请换一把新的"]],
			ACCOUNT_MISMATCH: [[{}, "账户和之前授权的不是同一个，要换账户请换一个目录"]],
		};
		for (const [code, cases] of Object.entries(texts)) {
			for (const [detail, text] of cases) {
				const refusal = { code: code as RefusalCode, detail: { isRecorded: "true", ...detail } };
				expect(describeRefusal(refusal)).toBe(text);
			}
		}
	});

	it("tell of an unsafe file which one it is and what to do", () => {
		expect(describeFailure(new UnsafePathError("/d/config.json", "a link"), "/d")).toBe(
			"文件不安全：/d/config.json: a link。必须是你自己的、别人不能读写的普通文件或目录：文件 chmod 600，目录 chmod 700。",
		);
	});

	it("round what is left down and what is used up", async () => {
		const bench = await startBench();
		await bench.buy("100", { limitPrice: "95950.1" });
		const status = bench.executor.status();
		const usage = { ...status.usage, spentUsd: "98.001", remainingUsd: "2901.999" };
		const text = describeStatus({ ...status, usage }, bench.directory).join("\n");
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

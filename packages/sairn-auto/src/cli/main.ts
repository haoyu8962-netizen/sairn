import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { defaultDirectory, directoryPaths } from "../journal/directory.ts";
import { findUnusedKeys } from "../keys/agent-key.ts";
import { LimitSettingsError } from "../limits.ts";
import { journalOnDisk, observeStatus, stopFromOutside } from "../observer.ts";
import { socketPath } from "../socket/path.ts";
import type { ExecutorStatus } from "../status.ts";
import { authorize } from "./authorize.ts";
import { describeConnections } from "./connect.ts";
import { runDemo } from "./demo.ts";
import { isPersonPresent } from "./prompt.ts";
import { run } from "./run.ts";
import {
	describeError,
	describeStatus,
	describeStopFailure,
	describeUnusedKey,
	MAYBE_BEING_APPROVED,
	revocationPage,
} from "./text.ts";

const USAGE = `用法：
  authorize  授权一把新的交易钥匙（只有测试网；由你自己在终端窗口里运行）
  run        启动执行器，AI 才能下单；关掉窗口就停（只有测试网；由你自己在终端窗口里运行）
  connect    显示怎样把 AI 客户端接到执行器
  status     查看磁盘上的账本和停止状态（只读）
  stop       停止买入；之后只有人重新授权才能恢复
  demo       用模拟交易所演示一遍（不联网，不用钥匙，不动你的文件）

选项（只能给一个）：
  --network testnet|mainnet   默认 testnet；stop 默认两个网络都停；主网还没有开放，只能 status 和 stop
  --directory <绝对路径>       默认 ~/.sairn-auto/<网络>`;

function write(line: string): void {
	process.stdout.write(`${line}\n`);
}

const NETWORKS: readonly DraftNetwork[] = ["testnet", "mainnet"];

function showStatus(status: ExecutorStatus | null, directory: string): number {
	if (!status) {
		write(`${directory} 里还没有授权，也没有任何记录。`);
		return 0;
	}
	for (const line of describeStatus(status, directory)) write(line);
	for (const agent of findUnusedKeys(directory, status.authorization)) {
		write(`${describeUnusedKey(agent, "还在这台电脑上，重新授权时会删除", status.network)}${MAYBE_BEING_APPROVED}`);
	}
	return 0;
}

const UNCONFIRMED_STOP =
	"已移除当前目录的买入许可。无法确认停买的网络，也无法核对是否有未决买入。请核实交易所订单和撤权状态。";

/** Null when there is nothing to stop. */
function stopOne(directory: string): number | null {
	const stop = stopFromOutside(directory);
	if (stop.kind === "at-risk" || stop.kind === "failed") {
		write(describeStopFailure(stop, directory));
		return 1;
	}
	const isStoppedNow = stop.kind === "stopped";
	let status: ExecutorStatus | null;
	try {
		status = observeStatus(directory, Date.now());
	} catch (error) {
		// Invalid limits prevent a full status, but the journal still identifies the network and any pending buy.
		const badConfig =
			error instanceof LimitSettingsError ||
			(error as NodeJS.ErrnoException)?.path === directoryPaths(directory).config;
		const journal = badConfig ? journalOnDisk(directory) : null;
		if (journal) {
			write(`网络：${journal.network === "mainnet" ? "主网" : "测试网"}`);
			write(isStoppedNow ? "已移除当前目录的买入许可。" : "当前目录没有买入许可。");
			if (journal.openBuy) write(`编号 ${journal.openBuy} 的买入结果还不清楚，请按原编号核对，不要重新下单。`);
			write(`本机停买不会撤销交易所授权。如需撤权，请到 ${revocationPage(journal.network)} 删除这把钥匙。`);
		} else if (isStoppedNow) write(UNCONFIRMED_STOP);
		throw error;
	}
	if (!status) {
		if (!isStoppedNow) return null;
		write(UNCONFIRMED_STOP);
		return 1;
	}
	if (isStoppedNow) write("已停止买入。正在发送的那一笔（如果有）无法撤回。");
	return isStoppedNow || status.authorization ? showStatus(status, directory) : null;
}

/** Runs a command on one directory and explains what went wrong there. */
function guarded<Result>(directory: string, run: (directory: string) => Result): Result | 1 {
	try {
		return run(directory);
	} catch (error) {
		return fail(error, directory);
	}
}

function fail(error: unknown, directory: string): 1 {
	write(describeError(error, directory));
	return 1;
}

/** Only a person may authorize a key or start an executor, and only for the testnet. */
async function runForPerson(command: typeof authorize, directory: string): Promise<number> {
	if (!isPersonPresent()) {
		write("这个命令要由用户自己在终端窗口里运行。AI 不要替用户运行它，也不要想办法绕过。");
		return 1;
	}
	try {
		// Asked for here already: `run` needs it, and by then a key would have been approved for nothing.
		socketPath(directory);
		return await command(directory, write);
	} catch (error) {
		return fail(error, directory);
	}
}

/** Every directory gets its turn, whatever happened with the one before it. */
function stop(directories: readonly string[]): number {
	const codes = directories.map((directory) => guarded(directory, stopOne)).filter((code) => code !== null);
	if (codes.length > 0) return Math.max(...codes);
	write(`没有停止任何东西：${directories.join("、")} 里没有授权。请检查目录和网络。`);
	return 1;
}

const NAMES = ["authorize", "run", "connect", "status", "stop", "demo"];
const TESTNET_ONLY = ["authorize", "run", "connect"];

interface Command {
	name: string;
	/** The ones it was told, or every default one. */
	directories: readonly string[];
}

/** Null when the arguments are not exactly one known command with known options. */
function readCommand(args: string[]): Command | null {
	try {
		const option = { type: "string", multiple: true, default: [] as string[] } as const;
		const options = { network: option, directory: option };
		const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
		const { network, directory } = values;
		if (network.length + directory.length > 1 || !directory.every(isAbsolute)) return null;
		const [name] = positionals;
		if (positionals.length !== 1 || !NAMES.includes(name)) return null;
		const networks = NETWORKS.filter((entry) => network.length === 0 || network.includes(entry));
		if (networks.length === 0 || (TESTNET_ONLY.includes(name) && networks[0] !== "testnet")) return null;
		return { name, directories: directory.length > 0 ? directory : networks.map(defaultDirectory) };
	} catch {
		return null;
	}
}

async function main(args: string[]): Promise<number> {
	const command = readCommand(args);
	if (!command) {
		write(USAGE);
		return 2;
	}
	const { name, directories } = command;
	const [directory] = directories;
	switch (name) {
		case "authorize":
			return runForPerson(authorize, directory);
		case "run":
			return runForPerson(run, directory);
		case "connect":
			write(describeConnections(directory));
			return 0;
		case "stop":
			return stop(directories);
		case "status":
			return guarded(directory, () => showStatus(observeStatus(directory, Date.now()), directory));
		default:
			await runDemo(write);
			return 0;
	}
}

// A terminal window that was closed takes no more output; what is still being done goes on without it.
process.stdout.on("error", () => undefined);
process.exitCode = await main(process.argv.slice(2));

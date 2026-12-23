import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { defaultDirectory } from "../journal/directory.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import type { ExecutorStatus } from "../status.ts";
import { runDemo } from "./demo.ts";
import { describeError, describeStatus, describeStopFailure } from "./text.ts";

const USAGE = `用法：
  demo     用模拟交易所演示一遍（不联网，不用钥匙，不动你的文件）
  status   查看磁盘上的账本和停止状态（只读）
  stop     停止买入；之后只有人重新授权才能恢复

选项（只能给一个）：
  --network testnet|mainnet   status 默认 testnet；stop 默认两个网络都停
  --directory <绝对路径>       默认 ~/.sairn-auto/<网络>`;

function write(line: string): void {
	process.stdout.write(`${line}\n`);
}

const NETWORKS: readonly DraftNetwork[] = ["testnet", "mainnet"];

function showStatus(status: ExecutorStatus | null, directory: string): number {
	const lines = status ? describeStatus(status) : [`${directory} 里还没有授权，也没有任何记录。`];
	for (const line of lines) write(line);
	return 0;
}

/** Null when there is nothing to stop. */
function stopOne(directory: string): number | null {
	const stop = stopFromOutside(directory);
	if (stop.kind === "at-risk" || stop.kind === "failed") {
		write(describeStopFailure(stop, directory));
		return 1;
	}
	const isStoppedNow = stop.kind === "stopped";
	if (isStoppedNow) write("已停止买入。正在发送的那一笔（如果有）无法撤回。");
	const status = observeStatus(directory, Date.now());
	return isStoppedNow || status?.authorization ? showStatus(status, directory) : null;
}

/** Runs a command on one directory and explains what went wrong there. */
function guarded<Result>(directory: string, run: (directory: string) => Result): Result | 1 {
	try {
		return run(directory);
	} catch (error) {
		write(describeError(error, directory));
		return 1;
	}
}

/** Every directory gets its turn, whatever happened with the one before it. */
function stop(directories: readonly string[]): number {
	const codes = directories.map((directory) => guarded(directory, stopOne)).filter((code) => code !== null);
	if (codes.length > 0) return Math.max(...codes);
	write(`没有停止任何东西：${directories.join("、")} 里没有授权。请检查目录和网络。`);
	return 1;
}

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
		if (positionals.length !== 1 || !["demo", "status", "stop"].includes(name)) return null;
		const networks = NETWORKS.filter((entry) => network.length === 0 || network.includes(entry));
		if (networks.length === 0) return null;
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
	if (name === "stop") return stop(directories);
	if (name === "status")
		return guarded(directories[0], (directory) => showStatus(observeStatus(directory, Date.now()), directory));
	await runDemo(write);
	return 0;
}

process.exitCode = await main(process.argv.slice(2));

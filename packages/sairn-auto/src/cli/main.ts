import { parseArgs } from "node:util";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { defaultDirectory } from "../journal/directory.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import type { ExecutorStatus } from "../status.ts";
import { runDemo } from "./demo.ts";
import { describeFailure, describeStatus } from "./text.ts";

const USAGE = `用法：
  demo     用模拟交易所演示一遍（不联网，不用钥匙，不动你的文件）
  status   查看账本和停止状态（只读）
  stop     停止买入；之后只有人重新授权才能恢复

选项（只能给一个）：
  --network testnet|mainnet   status 默认 testnet；stop 默认两个网络都停
  --directory <路径>           默认 ~/.sairn-auto/<网络>`;

function write(line: string): void {
	process.stdout.write(`${line}\n`);
}

const NETWORKS: readonly DraftNetwork[] = ["testnet", "mainnet"];

function showStatus(status: ExecutorStatus | null): number {
	const lines = status ? describeStatus(status) : ["还没有授权，也没有任何记录。"];
	for (const line of lines) write(line);
	return 0;
}

/** Null when there is nothing to stop. */
function stopOne(directory: string): number | null {
	const isStoppedNow = stopFromOutside(directory);
	if (isStoppedNow) write("已停止买入。正在发送的那一笔（如果有）无法撤回。");
	const status = observeStatus(directory, Date.now());
	return isStoppedNow || status?.authorization ? showStatus(status) : null;
}

/** Runs a command on one directory and explains what went wrong there. */
function guarded<Result>(directory: string, run: (directory: string) => Result): Result | 1 {
	try {
		return run(directory);
	} catch (error) {
		write(describeFailure(error, directory) ?? `程序内部错误：${(error as Error).stack}`);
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
		const options = { network: { type: "string" }, directory: { type: "string" } } as const;
		const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
		const { network, directory } = values;
		const [name] = positionals;
		if (positionals.length !== 1 || !["demo", "status", "stop"].includes(name)) return null;
		if (network !== undefined && directory !== undefined) return null;
		const networks = NETWORKS.filter((entry) => network === undefined || network === entry);
		if (networks.length === 0) return null;
		return { name, directories: directory === undefined ? networks.map(defaultDirectory) : [directory] };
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
		return guarded(directories[0], (directory) => showStatus(observeStatus(directory, Date.now())));
	await runDemo(write);
	return 0;
}

process.exitCode = await main(process.argv.slice(2));

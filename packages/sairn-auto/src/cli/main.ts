import { parseArgs } from "node:util";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { defaultDirectory } from "../journal/directory.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import { runDemo } from "./demo.ts";
import { describeFailure, describeStatus } from "./text.ts";

const USAGE = `用法：
  demo     用模拟交易所演示一遍（不联网，不用钥匙，不动你的文件）
  status   查看账本和停止状态（只读）
  stop     停止买入；之后只有人重新授权才能恢复

选项：
  --network testnet|mainnet   默认 testnet
  --directory <路径>           默认 ~/.sairn-auto/<网络>`;

function write(line: string): void {
	process.stdout.write(`${line}\n`);
}

function readNetwork(value: string | undefined): DraftNetwork | null {
	if (value === undefined || value === "testnet") return "testnet";
	return value === "mainnet" ? "mainnet" : null;
}

function showStatus(directory: string): number {
	const status = observeStatus(directory, Date.now());
	const lines = status ? describeStatus(status) : ["还没有授权，也没有任何记录。"];
	for (const line of lines) write(line);
	return 0;
}

function stop(directory: string): number {
	if (stopFromOutside(directory)) {
		write("已停止买入。正在发送的那一笔（如果有）无法撤回。");
		return showStatus(directory);
	}
	if (observeStatus(directory, Date.now())?.authorization) return showStatus(directory);
	write(`没有停止任何东西：${directory} 里没有授权。请检查目录和网络。`);
	return 1;
}

interface Command {
	name: string;
	directory: string;
}

/** Null when the arguments are not exactly one known command with known options. */
function readCommand(args: string[]): Command | null {
	try {
		const options = { network: { type: "string" }, directory: { type: "string" } } as const;
		const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
		const network = readNetwork(values.network);
		const [name] = positionals;
		if (!network || positionals.length !== 1 || !["demo", "status", "stop"].includes(name)) return null;
		return { name, directory: values.directory ?? defaultDirectory(network) };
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
	const { name, directory } = command;
	try {
		if (name === "stop") return stop(directory);
		if (name === "status") return showStatus(directory);
		await runDemo(write);
		return 0;
	} catch (error) {
		const text = describeFailure(error, directory);
		if (text === null) throw error;
		write(text);
		return 1;
	}
}

process.exitCode = await main(process.argv.slice(2));

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { afterEach, expect } from "vitest";
import { FakeExchange } from "../testing/fake-exchange.ts";
import { FakeHyperliquid } from "./fake-hyperliquid.ts";
import { ACCOUNT, DAY, temporaryDirectory } from "./harness.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The command line in a process of its own, with a person's answers typed into it. */
export class Terminal {
	output = "";
	readonly #child: ChildProcess;
	readonly #ended: Promise<number | null>;
	#read = 0;

	constructor(origin: string, args: string[], terminal = "terminal") {
		const script = join(import.meta.dirname, "children/cli-on-this-computer.ts");
		const flags = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];
		this.#child = spawn(process.execPath, [...flags, script, origin, terminal, ...args]);
		for (const stream of [this.#child.stdout, this.#child.stderr]) {
			stream?.setEncoding("utf8").on("data", (text: string) => {
				this.output += text;
			});
		}
		this.#ended = once(this.#child, "close").then(([code]) => code as number | null);
		cleanups.push(() => this.#child.kill("SIGKILL"));
	}

	/** What was printed since the last look, once `text` is in it. */
	async waitFor(text: string): Promise<string> {
		const until = Date.now() + 20_000;
		while (!this.output.includes(text, this.#read)) {
			if (Date.now() > until || this.#child.exitCode !== null) throw new Error(`no "${text}" in:\n${this.output}`);
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
		const end = this.output.indexOf(text, this.#read) + text.length;
		const seen = this.output.slice(this.#read, end);
		this.#read = end;
		return seen;
	}

	async answer(question: string, text: string): Promise<string> {
		const seen = await this.waitFor(question);
		this.#child.stdin?.write(`${text}\n`);
		return seen;
	}

	closeInput(): void {
		this.#child.stdin?.end();
	}

	end(signal: NodeJS.Signals): Promise<number | null> {
		this.#child.kill(signal);
		return this.#ended;
	}

	get exitCode(): Promise<number | null> {
		return this.#ended;
	}
}

export interface World {
	directory: string;
	hyperliquid: FakeHyperliquid;
	exchange: FakeExchange;
	start: (command: string, terminal?: string) => Terminal;
}

export async function createWorld(name = "data"): Promise<World> {
	const directory = join(temporaryDirectory(), name);
	const exchange = new FakeExchange({ wallNow: Date.now });
	const hyperliquid = new FakeHyperliquid(exchange, ACCOUNT);
	const origin = await hyperliquid.start();
	cleanups.push(() => hyperliquid.stop());
	const start = (command: string, terminal?: string) =>
		new Terminal(origin, [command, "--directory", directory], terminal);
	return { directory, hyperliquid, exchange, start };
}

export const CONFIRM = "请输入“同意”：";
export const ACCOUNT_QUESTION = "账户 B 的地址：";
export const APPROVED = "批准之后按回车核对（不做了按 Ctrl-C）：";

/** The address that the person is asked to approve. */
export function agentIn(steps: string): string {
	return /0x[0-9a-f]{40}(?=\n)/.exec(steps.slice(steps.indexOf("地址填")))?.[0] ?? "";
}

/** Goes through the authorization the way a person does and returns the new agent. */
export async function authorize(
	{ start, hyperliquid }: World,
	isFirst = true,
): Promise<{ agent: string; output: string }> {
	const terminal = start("authorize");
	await terminal.answer(CONFIRM, "同意");
	if (isFirst) await terminal.answer(ACCOUNT_QUESTION, ACCOUNT);
	const steps = await terminal.waitFor(APPROVED);
	const agent = agentIn(steps);
	hyperliquid.agents.clear();
	hyperliquid.agents.set(agent, Date.now() + 30 * DAY);
	await terminal.answer("", "");
	expect(await terminal.exitCode).toBe(0);
	return { agent, output: terminal.output };
}

export async function startExecutor({ start }: World): Promise<Terminal> {
	const terminal = start("run");
	await terminal.waitFor("执行器在运行");
	return terminal;
}

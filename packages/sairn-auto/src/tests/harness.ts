import { mkdtempSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { Executor, type ExecutorOptions, type OrderAnswer } from "../executor.ts";
import { directoryPaths } from "../journal/directory.ts";
import type { JournalEntry } from "../journal/journal-file.ts";
import { FAKE_ACCOUNT, FakeExchange } from "../testing/fake-exchange.ts";
import { ManualClock } from "../testing/manual-clock.ts";

export const HOUR = 60 * 60 * 1_000;
export const DAY = 24 * HOUR;
export const START = Date.UTC(2026, 0, 5, 2);
export const ACCOUNT = FAKE_ACCOUNT;

/** What the permit of an authorization that a test writes down itself has to say. */
export const PERMIT = "00000000-0000-4000-8000-000000000001";

export function agent(number: number): string {
	return `0x${String(number).padStart(40, "0")}`;
}

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

export function temporaryDirectory(): string {
	const directory = mkdtempSync(join(tmpdir(), "sairn-auto-test-"));
	cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
	return directory;
}

export function readEntries(directory: string): JournalEntry[] {
	return readFileSync(directoryPaths(directory).journal, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => (JSON.parse(line) as { entry: JournalEntry }).entry);
}

/** One directory, one exchange and one clock; the executor on top of them can be closed and opened again. */
export class Bench {
	readonly directory = temporaryDirectory();
	readonly clock = new ManualClock(START);
	readonly exchange = new FakeExchange(this.clock);
	#executor: Executor | null = null;
	#requests = 0;

	get executor(): Executor {
		if (!this.#executor) throw new Error("not open");
		return this.#executor;
	}

	get paths() {
		return directoryPaths(this.directory);
	}

	get entries(): JournalEntry[] {
		return readEntries(this.directory);
	}

	get entryTypes(): string[] {
		return this.entries.map(({ type }) => type);
	}

	/** What someone does who undoes a stop by hand. */
	putPermitBack(number = 1): void {
		const authorized = this.entries.find(({ type, data }) => {
			return type === "authorized" && (data as { agent: string }).agent === agent(number);
		});
		const { permit = "" } = (authorized?.data ?? {}) as { permit?: string };
		writeFileSync(this.paths.permit, permit, { mode: 0o600 });
	}

	async open(options: Partial<ExecutorOptions> = {}, purpose: "run" | "authorize" = "run"): Promise<Executor> {
		await this.#executor?.close();
		this.#executor = await Executor.open(
			{
				directory: this.directory,
				port: this.exchange,
				clock: this.clock,
				...options,
			},
			purpose,
		);
		const opened = this.#executor;
		cleanups.push(() => opened.close());
		return opened;
	}

	async authorize(number = 1, validFor = 30 * DAY) {
		this.exchange.permissions.agentValidUntil = this.exchange.now() + validFor;
		return this.executor.authorize({ account: ACCOUNT, agent: agent(number) });
	}

	/** Sends an order six seconds after the last one. */
	async submit(request: Record<string, unknown>): Promise<OrderAnswer> {
		this.clock.advance(6_000);
		this.#requests += 1;
		return this.executor.submit({ requestId: `r-${this.#requests}`, market: "spot:BTC/USDC", ...request });
	}

	buy(notional = "100", more: Record<string, unknown> = {}): Promise<OrderAnswer> {
		return this.submit({ side: "buy", notional, ...more });
	}

	sell(size = "0.001", more: Record<string, unknown> = {}): Promise<OrderAnswer> {
		return this.submit({ side: "sell", size, ...more });
	}
}

/** An open, authorized executor whose account also holds one BTC. */
export async function startBench(options: Partial<ExecutorOptions> = {}): Promise<Bench> {
	const bench = new Bench();
	bench.exchange.balances.set(1129, { total: "1", hold: "0" });
	await bench.open(options);
	await bench.authorize();
	return bench;
}

/** The refusal's code, or the order's state. */
export function resultOf(answer: OrderAnswer): string {
	return answer.kind === "refused" ? answer.refusal.code : answer.order.state;
}

export function writeAll(descriptor: number, bytes: Uint8Array): number {
	return writeSync(descriptor, bytes);
}

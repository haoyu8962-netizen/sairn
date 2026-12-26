import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import type { SpotIocOrder } from "../exchange-port.ts";
import { acquireInstanceLock } from "../journal/instance-lock.ts";
import { decodeJournal } from "../journal/journal-file.ts";
import type { SendingRecord } from "../journal/records.ts";
import { temporaryDirectory } from "./harness.ts";

const children: ChildProcess[] = [];
afterEach(() => {
	for (const child of children.splice(0)) child.kill("SIGKILL");
});

function start(script: string, args: string[], options: string[] = []): ChildProcess {
	const flags = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", ...options];
	const path = join(import.meta.dirname, "children", script);
	const child = spawn(process.execPath, [...flags, path, ...args], { stdio: ["ignore", "pipe", "inherit"] });
	children.push(child);
	return child;
}

async function firstLine(child: ChildProcess): Promise<string> {
	if (!child.stdout) throw new Error("no output");
	const [text] = await once(createInterface(child.stdout), "line");
	return String(text);
}

async function kill(child: ChildProcess, signal: NodeJS.Signals = "SIGKILL"): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	child.kill(signal);
	await once(child, "exit");
}

describe("two processes on one directory", () => {
	it("cannot both hold the lock, also after garbage collections, while suspended and until the first is dead", async () => {
		const path = join(temporaryDirectory(), "lock.sqlite");
		const holder = start("hold-lock.ts", [path, "pressure"], ["--expose-gc", "--max-old-space-size=64"]);
		expect(await firstLine(holder)).toBe("held");
		expect(statSync(path).mode & 0o777).toBe(0o600);
		expect(await firstLine(start("hold-lock.ts", [path]))).toBe("AlreadyRunningError");
		holder.kill("SIGSTOP");
		expect(await firstLine(start("hold-lock.ts", [path]))).toBe("AlreadyRunningError");
		await kill(holder);
		expect(await firstLine(start("hold-lock.ts", [path]))).toBe("held");
	});

	it("notice when the lock file was taken away from under them", () => {
		const path = join(temporaryDirectory(), "lock.sqlite");
		const lock = acquireInstanceLock(path);
		expect(lock.isHeld()).toBe(true);
		expect(() => acquireInstanceLock(path)).toThrow("already using");
		expect(lock.isHeld()).toBe(true);
		rmSync(path);
		expect(lock.isHeld()).toBe(false);
		lock.release();
		const next = acquireInstanceLock(path);
		expect(next.isHeld()).toBe(true);
		next.release();
		expect(next.isHeld()).toBe(false);
	});
});

describe("a process that is killed while it trades", () => {
	it("never sends an order twice and never sends one that is not in the journal", async () => {
		const directory = join(temporaryDirectory(), "data");
		const exchangeLog = join(temporaryDirectory(), "received");
		const received = () => {
			const text = existsSync(exchangeLog) ? readFileSync(exchangeLog, "utf8") : "";
			return text
				.split("\n")
				.filter(Boolean)
				.map((line) => (JSON.parse(line) as SpotIocOrder).cloid);
		};
		let before = 0;
		for (let run = 0; run < 10; run += 1) {
			const child = start("trade-until-killed.ts", [directory, exchangeLog, String(run)]);
			expect(await firstLine(child)).toBe("trading");
			await wait(60 + run * 17);
			await kill(child);
			expect(child.signalCode).toBe("SIGKILL");
			const cloids = received();
			expect(new Set(cloids).size).toBe(cloids.length);
			const { entries } = decodeJournal(readFileSync(join(directory, "journal.jsonl")));
			const written = entries.filter(({ type }) => type === "sending").map(({ data }) => (data as SendingRecord).cloid);
			expect(cloids.filter((cloid) => !written.includes(cloid))).toEqual([]);
			expect(written.length - cloids.length).toBeLessThanOrEqual(run + 1);
			before = Math.max(before, cloids.length);
		}
		expect(before).toBeGreaterThan(10);
	});
});

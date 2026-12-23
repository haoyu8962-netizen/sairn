import * as fs from "node:fs";
import { basename, dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeRefusal, describeStatus } from "../cli/text.ts";
import type { OrderAnswer } from "../executor.ts";
import { directoryPaths } from "../journal/directory.ts";
import { acquireInstanceLock } from "../journal/instance-lock.ts";
import { PermitDraft, withdrawBuying } from "../journal/permit.ts";
import { Store } from "../journal/store.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import { ACCOUNT, agent, Bench, DAY, PERMIT, resultOf, startBench, temporaryDirectory } from "./harness.ts";

// The real file system, with every call that matters here written down and open to being made to fail.
const { calls, hooks } = vi.hoisted(() => ({
	calls: [] as string[],
	hooks: {
		stat: null as ((path: string, stats?: fs.Stats) => void) | null,
		lstat: null as ((path: string) => void) | null,
		/** Before the file is looked at, so that it also fails for one that is not there. */
		beforeLstat: null as ((path: string) => void) | null,
		beforeOpen: null as ((path: string) => void) | null,
		close: null as ((name: string | undefined) => void) | null,
		/** Fails a write or a flush, or says how much of the text is written. */
		change: null as
			| ((step: "write" | "sync" | "unlink" | "truncate", name: string | undefined) => number | undefined)
			| null,
	},
}));

vi.mock("node:fs", async (importOriginal) => {
	const real = await importOriginal<typeof fs>();
	const opened = new Map<number, string>();
	const name = (path: fs.PathLike) => String(path).split("/").at(-1);
	return {
		...real,
		openSync: (path: fs.PathLike, ...rest: [fs.OpenMode, fs.Mode?]) => {
			hooks.beforeOpen?.(String(path));
			const descriptor = real.openSync(path, ...rest);
			opened.set(descriptor, String(name(path)));
			return descriptor;
		},
		fsyncSync: (descriptor: number) => {
			calls.push(`sync ${opened.get(descriptor)}`);
			hooks.change?.("sync", opened.get(descriptor));
			real.fsyncSync(descriptor);
		},
		ftruncateSync: (descriptor: number, length: number) => {
			hooks.change?.("truncate", opened.get(descriptor));
			real.ftruncateSync(descriptor, length);
		},
		unlinkSync: (path: fs.PathLike) => {
			calls.push(`unlink ${name(path)}`);
			hooks.change?.("unlink", name(path));
			real.unlinkSync(path);
		},
		writeSync: (descriptor: number, content: string | Uint8Array, ...rest: []) => {
			const most = hooks.change?.("write", opened.get(descriptor)) ?? content.length;
			return real.writeSync(descriptor, content.slice(0, most) as string, ...rest);
		},
		linkSync: (from: fs.PathLike, to: fs.PathLike) => {
			calls.push(`link ${name(from)} ${name(to)}`);
			real.linkSync(from, to);
		},
		statSync: (path: fs.PathLike, options?: fs.StatSyncOptions) => {
			const stats = real.statSync(path, options);
			hooks.stat?.(String(path), stats as fs.Stats | undefined);
			return stats;
		},
		lstatSync: (path: fs.PathLike, options?: fs.StatSyncOptions) => {
			hooks.beforeLstat?.(String(path));
			const stats = real.lstatSync(path, options);
			hooks.lstat?.(String(path));
			return stats;
		},
		closeSync: (descriptor: number) => {
			real.closeSync(descriptor);
			hooks.close?.(opened.get(descriptor));
		},
	};
});

// Not after a test: its executors are closed only then, which can add calls.
beforeEach(() => {
	calls.length = 0;
});

afterEach(() => {
	hooks.stat = null;
	hooks.lstat = null;
	hooks.beforeLstat = null;
	hooks.beforeOpen = null;
	hooks.close = null;
	hooks.change = null;
});

const open = (root: string) => Store.open(root, { network: "testnet", now: () => 5 });

function fail(): never {
	throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
}

function failOnce(): never {
	hooks.stat = null;
	hooks.close = null;
	hooks.change = null;
	return fail();
}

describe("what has to survive a power cut", () => {
	it("includes the names of the directories above, before the mark says that all is there", () => {
		const root = temporaryDirectory();
		open(`${root}/a/b/c`).close();
		const start = calls.indexOf("sync b");
		expect(calls.slice(start, start + 3)).toEqual(["sync b", "sync a", `sync ${basename(root)}`]);
		expect(calls.slice(-2)).toEqual(["sync journal-created", "sync c"]);
		calls.length = 0;
		open(`${root}/a/b/c`).close();
		expect(calls).toEqual(["sync journal.jsonl", "sync c"]);
	});

	it("is flushed by the next start when the first one ended early, wherever that was", () => {
		const parent = temporaryDirectory();
		open(`${parent}/whole/net`).close();
		const steps = calls.filter((call) => call.startsWith("sync")).length;
		expect(steps).toBeGreaterThan(7);
		for (let failing = 1; failing <= steps; failing += 1) {
			const root = `${parent}/${failing}/net`;
			calls.length = 0;
			let seen = 0;
			hooks.change = (step) => {
				if (step === "sync") seen += 1;
				if (seen !== failing) return undefined;
				calls.pop();
				return failOnce();
			};
			expect(() => open(root)).toThrow("EIO");
			const before = calls.length;
			open(root).close();
			const above = [`sync ${failing}`, `sync ${basename(parent)}`];
			expect([failing, calls]).toEqual([failing, expect.arrayContaining(["sync journal.jsonl", ...above])]);
			expect(calls.slice(before)).toContain("sync net");
		}
	});

	it("ends where another disk begins", () => {
		const root = temporaryDirectory();
		hooks.stat = (path, stats) => {
			if (stats && path === root) stats.dev += 1;
		};
		open(`${root}/a/b/c`).close();
		expect(calls).toEqual(expect.arrayContaining(["sync b", "sync a"]));
		expect(calls).not.toContain(`sync ${basename(root)}`);
	});

	it("does not need directories above that this user may not read, but every other failure counts", () => {
		const root = temporaryDirectory();
		const failWith = (code: string) => (path: string) => {
			if (path === dirname(root)) throw Object.assign(new Error(code), { code });
		};
		hooks.beforeOpen = failWith("EIO");
		expect(() => open(root)).toThrow("EIO");
		for (const code of ["EACCES", "EPERM"]) {
			hooks.beforeOpen = failWith(code);
			fs.rmSync(directoryPaths(root).created, { force: true });
			open(root).close();
			expect(fs.existsSync(directoryPaths(root).created)).toBe(true);
		}
	});

	it("is not taken for flushed because an executor before wrote it", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "sync" ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false });
		expect(observeStatus(bench.directory, bench.clock.wallNow())).toMatchObject({
			buying: "stopped",
			stop: { by: "person" },
			isStopDurable: null,
			shouldRevoke: true,
		});
		await expect(bench.open()).rejects.toThrow("EIO");
		hooks.change = null;
		calls.length = 0;
		await bench.open();
		expect(calls).toEqual(["sync journal.jsonl", `sync ${basename(bench.directory)}`]);
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", isStopDurable: true });
	});

	it("is synced with its directory: the permit's creation and removal, and the new journal", () => {
		const root = temporaryDirectory();
		const { permit } = directoryPaths(root);
		const draft = new PermitDraft(permit, false);
		draft.complete(PERMIT);
		draft.close();
		expect(calls).toEqual(["sync buying-allowed", `sync ${basename(root)}`]);
		calls.length = 0;
		withdrawBuying(permit);
		expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(root)}`]);
		calls.length = 0;
		open(root).close();
		expect(calls.slice(0, 6)).toEqual([
			"sync journal.jsonl.new",
			"link journal.jsonl.new journal.jsonl",
			"unlink journal.jsonl.new",
			`sync ${basename(root)}`,
			"sync journal.jsonl",
			`sync ${basename(root)}`,
		]);
		expect(calls.slice(-2)).toEqual(["sync journal-created", `sync ${basename(root)}`]);
	});
});

describe("a file system that fails for a moment", () => {
	it("does not leave the directory locked when the lock file cannot be looked at", () => {
		const root = temporaryDirectory();
		open(root).close();
		for (const failing of [1, 2]) {
			let looks = 0;
			hooks.stat = (path) => {
				if (path.endsWith("lock.sqlite")) looks += 1;
				if (looks === failing) failOnce();
			};
			expect(() => open(root)).toThrow("EIO");
			open(root).close();
		}
	});

	it("does not leave the directory locked when the journal cannot be closed", () => {
		const root = temporaryDirectory();
		const store = open(root);
		hooks.close = failOnce;
		expect(() => store.close()).toThrow("EIO");
		open(root).close();
	});
});

describe("a stop on a disk that fails for a moment", () => {
	it("still ends buying, also for a buy that is being prepared", async () => {
		const bench = await startBench();
		const buying = bench.buy();
		hooks.stat = (path) => {
			if (path === bench.directory) failOnce();
		};
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
		expect(resultOf(await buying)).toBe("STOPPED");
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "person" } });
	});
});

describe("a stop while another directory takes the place of this one", () => {
	it("is not called durable when it was carried out there", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.executor.close();
		const aside = `${bench.directory}.moved`;
		hooks.change = (step) => {
			if (step !== "unlink") return undefined;
			hooks.change = null;
			fs.renameSync(bench.directory, aside);
			fs.renameSync(other.directory, bench.directory);
			return undefined;
		};
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: false,
			mayOthersBuy: true,
			buyInFlight: null,
			seesOrders: false,
		});
		expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		fs.renameSync(bench.directory, other.directory);
		fs.renameSync(aside, bench.directory);
	});
});

describe("a stop on a disk that takes nothing for a while", () => {
	/** An executor that was told of an earlier end, stopped for it and could write down neither. */
	async function stopInVain() {
		const bench = await startBench();
		const { authorization } = bench.executor.status();
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 10 * DAY;
		hooks.change = fail;
		const answer = await bench.buy();
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		return { bench, answer, authorization };
	}

	it("is told as one that a restart could undo, until the disk takes it", async () => {
		const { bench, answer, authorization } = await stopInVain();
		const refusal = { code: "JOURNAL_UNAVAILABLE", detail: { isStopDurable: "false" } };
		expect(answer).toMatchObject({ refusal });
		expect(await bench.sell()).toMatchObject({ refusal });
		expect(await bench.authorize(2)).toMatchObject({ refusal });
		const status = { buying: "journal-unavailable", stop: null, isStopDurable: false, shouldRevoke: true };
		// The earlier end holds here, although only this executor knows it.
		const validUntil = authorization && authorization.validUntil - 20 * DAY;
		expect(bench.executor.status()).toMatchObject({ ...status, authorization: { ...authorization, validUntil } });
		expect(describeStatus(bench.executor.status(), bench.directory).join("\n")).toContain("重启后可能失效");
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: false,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
		hooks.change = null;
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true });
		expect(describeStatus(bench.executor.status(), bench.directory).join("\n")).not.toContain("重启后可能失效");
		const selling = await bench.sell();
		expect(selling).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE" } });
		expect(selling).not.toHaveProperty("refusal.detail.isStopDurable");
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it.each<[string, (bench: Bench) => unknown]>([
		["an order", (bench) => bench.sell()],
		["an order that makes no sense", (bench) => bench.submit({ side: "hold" })],
		["an authorization", (bench) => bench.authorize(2)],
		["a verdict", (bench) => bench.executor.settleByHand({ requestId: "x", verdict: "executed", reason: "" })],
		["closing", (bench) => bench.executor.close()],
	])("is tried again with the next call: %s", async (_, call) => {
		const { bench } = await stopInVain();
		hooks.change = null;
		await call(bench);
		expect(fs.existsSync(bench.paths.permit)).toBe(false);
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("is tried again also with a call for which there is no time, and not told with it any more", async () => {
		const bench = await startBench();
		let answer: unknown;
		bench.exchange.onPlace = async () => {
			hooks.change = fail;
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false });
			hooks.change = null;
			answer = bench.sell();
		};
		await bench.buy();
		expect(await answer).toEqual({ kind: "refused", refusal: { code: "BUSY", detail: {} } });
		expect(fs.existsSync(bench.paths.permit)).toBe(false);
	});

	it("is not certain the second time either, when the permit is gone and only the flush fails", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		for (let round = 0; round < 2; round += 1) {
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false });
			expect(fs.existsSync(bench.paths.permit)).toBe(false);
		}
		hooks.change = null;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
	});

	it("reminds of the key also when only the journal is dead, after a stop or the end", async () => {
		const [stopped, ended] = [await startBench(), await startBench()];
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		for (const bench of [stopped, ended]) {
			await bench.sell();
			const status = { buying: "journal-unavailable", isStopDurable: true, shouldRevoke: false };
			expect(bench.executor.status()).toMatchObject(status);
		}
		expect(stopped.executor.stop("person", "")).toMatchObject({ isDurable: true });
		ended.clock.advance(31 * DAY);
		for (const { executor } of [stopped, ended]) {
			expect(executor.status()).toMatchObject({
				buying: "journal-unavailable",
				isStopDurable: true,
				shouldRevoke: true,
			});
		}
		hooks.change = null;
	});

	it("is told by the very look at the status that finds it", async () => {
		const bench = await startBench();
		fs.unlinkSync(bench.paths.permit);
		hooks.change = fail;
		expect(bench.executor.status()).toMatchObject({ isStopDurable: false, shouldRevoke: true });
		hooks.change = null;
	});

	it.each([false, true])(
		"is told, and tried again, also when another process made it and this one's journal is dead, stopped before: %s",
		async (wasStopped) => {
			const bench = await startBench();
			if (wasStopped) {
				expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
				expect(await bench.authorize(2)).toMatchObject({ buying: "allowed" });
			}
			hooks.change = (step) => (step === "unlink" ? undefined : fail());
			expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
			expect(bench.executor.status()).toMatchObject({ isStopDurable: true, shouldRevoke: false });
			expect(stopFromOutside(bench.directory)).toMatchObject({ kind: "at-risk" });
			const status = { buying: "journal-unavailable", isStopDurable: false, shouldRevoke: true };
			expect(bench.executor.status()).toMatchObject(status);
			expect(await bench.sell()).toMatchObject({ refusal: { detail: { isStopDurable: "false" } } });
			hooks.change = null;
			calls.length = 0;
			expect(bench.executor.status()).toMatchObject({ ...status, isStopDurable: true });
			expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(bench.directory)}`]);
			// Once it is certain, no later failure makes it uncertain again.
			hooks.change = fail;
			expect(bench.executor.status()).toMatchObject({ ...status, isStopDurable: true });
			hooks.change = null;
		},
	);

	it.each<[string, (bench: Bench) => Promise<unknown>]>([
		["a buy", (bench) => bench.buy()],
		["a sell", (bench) => bench.sell()],
		["an order that makes no sense", (bench) => bench.submit({ side: "hold" })],
		["an authorization", (bench) => bench.authorize(2)],
		["a verdict", (bench) => bench.executor.settleByHand({ requestId: "x", verdict: "executed", reason: "" })],
	])("is found, told and tried again by a call when another process made it, journal dead: %s", async (_, call) => {
		const bench = await startBench();
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		expect(resultOf(await bench.sell())).toBe("JOURNAL_UNAVAILABLE");
		expect(stopFromOutside(bench.directory)).toMatchObject({ kind: "at-risk" });
		expect(await call(bench)).toMatchObject({ refusal: { detail: { isStopDurable: "false" } } });
		hooks.change = null;
		calls.length = 0;
		expect(await call(bench)).not.toHaveProperty("refusal.detail.isStopDurable");
		expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(bench.directory)}`]);
	});

	it("is flushed at the latest when the executor closes, when another process made it, journal dead", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		await bench.sell();
		expect(stopFromOutside(bench.directory)).toMatchObject({ kind: "at-risk" });
		hooks.change = null;
		calls.length = 0;
		await bench.executor.close();
		expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(bench.directory)}`]);
	});

	it("is not called certain when another process made it in a directory that is not this one's any more", async () => {
		const bench = await startBench();
		fs.unlinkSync(bench.paths.lock);
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true, shouldRevoke: false });
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		expect(stopFromOutside(bench.directory)).toMatchObject({ kind: "at-risk" });
		const status = { isStopDurable: false, mayOthersBuy: false, shouldRevoke: true };
		expect(bench.executor.status()).toMatchObject(status);
		expect(await bench.sell()).toMatchObject({
			refusal: { code: "JOURNAL_UNAVAILABLE", detail: { isStopDurable: "false" } },
		});
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: false });
		expect(bench.executor.status()).toMatchObject(status);
		hooks.beforeLstat = (path) => (path === bench.paths.permit ? fail() : undefined);
		expect(bench.executor.status()).toMatchObject({ ...status, mayOthersBuy: true });
		hooks.beforeLstat = null;
		hooks.stat = (path) => (path === bench.directory ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: true });
		hooks.stat = null;
		hooks.change = null;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
	});

	it("stays certain when only its repetition fails, unless somebody has put the permit back", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		hooks.change = fail;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true });
		bench.putPermitBack();
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: false });
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false });
		hooks.change = null;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		fs.unlinkSync(bench.paths.lock);
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true });
		// By now it could be another executor's permit whose removal was not flushed.
		hooks.change = fail;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: false });
		expect(bench.executor.status()).toMatchObject({ isStopDurable: false });
		hooks.change = null;
	});

	it("is completed also in a directory that is not this one's any more, when it never was certain", async () => {
		const bench = await startBench();
		fs.unlinkSync(bench.paths.lock);
		hooks.change = fail;
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: true });
		hooks.change = null;
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true, mayOthersBuy: false });
		expect(fs.existsSync(bench.paths.permit)).toBe(false);
	});

	it("counts the directory as another one's while the lock file cannot be looked at", async () => {
		const bench = await startBench();
		hooks.change = fail;
		hooks.stat = (path) => (path === bench.paths.lock ? fail() : undefined);
		const answer = { isDurable: false, mayOthersBuy: true, buyInFlight: null, seesOrders: false };
		expect(bench.executor.stop("person", "")).toEqual(answer);
		expect(bench.executor.status()).toMatchObject({ isStopDurable: false, mayOthersBuy: true });
		hooks.stat = null;
		expect(bench.executor.status()).toMatchObject({ isStopDurable: false, mayOthersBuy: false });
		hooks.change = null;
	});

	it("is no longer certain when the record that kept it is gone and the removal was never flushed", async () => {
		const bench = await startBench();
		hooks.change = (step, name) => (step === "sync" && name === basename(bench.directory) ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		fs.truncateSync(bench.paths.journal, 100);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: false });
		hooks.change = null;
	});

	it("is removed for certain at the next look when another process made it and the journal was changed", async () => {
		const bench = await startBench();
		fs.truncateSync(bench.paths.journal, 100);
		hooks.change = (step) => (step === "unlink" ? undefined : fail());
		expect(stopFromOutside(bench.directory)).toMatchObject({ kind: "at-risk" });
		expect(bench.executor.status()).toMatchObject({ isStopDurable: false, mayOthersBuy: false });
		hooks.change = null;
		calls.length = 0;
		expect(bench.executor.status()).toMatchObject({ isStopDurable: true, shouldRevoke: true });
		expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(bench.directory)}`]);
	});

	it("is not made up for a directory that is not this one's any more when there was none, or a recorded one", async () => {
		const [never, stopped] = [new Bench(), await startBench()];
		await never.open();
		stopped.executor.stop("person", "");
		await stopped.open();
		for (const { executor, paths } of [never, stopped]) {
			fs.unlinkSync(paths.lock);
			expect(executor.status()).toMatchObject({ buying: "journal-unavailable", isStopDurable: true });
		}
	});

	it.each([1, 2])("is recorded and told by whichever look at the status finds it, look %i", async (look) => {
		for (const isDead of [false, true]) {
			const bench = await startBench();
			fs.writeFileSync(bench.paths.config, isDead ? "{}" : "{", { mode: 0o600 });
			let looks = 0;
			hooks.lstat = (path) => {
				if (path === bench.paths.permit) looks += 1;
				if (looks !== look) return;
				hooks.lstat = null;
				fs.unlinkSync(path);
				if (isDead) hooks.change = fail;
			};
			if (isDead) expect(bench.executor.status()).toMatchObject({ isStopDurable: false });
			else expect(() => bench.executor.status()).toThrow("not-json");
			hooks.change = null;
			expect(bench.entryTypes.includes("stopped")).toBe(!isDead);
		}
	});

	it("is not left behind in a directory that this executor has given back", async () => {
		const { bench } = await stopInVain();
		const closed = bench.executor;
		await closed.close();
		hooks.change = null;
		await bench.open();
		await bench.authorize(2);
		closed.status();
		expect(resultOf(await closed.submit({ side: "hold" }))).toBe("INVALID_REQUEST");
		expect(await closed.authorize({ account: ACCOUNT, agent: agent(3) })).toMatchObject({
			refusal: { code: "CLOSED" },
		});
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("also ends an executor that only opens, and is lost with it: the next one asks the exchange anew", async () => {
		const { bench, authorization } = await stopInVain();
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 10 * DAY;
		await bench.open().catch(() => undefined);
		expect(bench.executor.status()).toMatchObject({ buying: "journal-unavailable", isStopDurable: false });
		await bench.executor.close();
		hooks.change = null;
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", authorization });
	});

	it("is told with every refusal, whatever else was wrong", async () => {
		const { bench } = await stopInVain();
		const isAtRisk = { isStopDurable: "false" };
		expect(await bench.submit({ side: "hold" })).toMatchObject({
			refusal: { code: "INVALID_REQUEST", detail: { field: "side", ...isAtRisk } },
		});
		await bench.executor.close();
		// Given back with the permit in it: whoever opens the directory next buys.
		const answer = await bench.sell();
		expect(answer).toMatchObject({ refusal: { code: "CLOSED", detail: { ...isAtRisk, mayOthersBuy: "true" } } });
		if (answer.kind === "refused") expect(describeRefusal(answer.refusal)).toContain("不能确认买入已经停止");
		hooks.change = null;
	});

	it.each<[string, string, (bench: Bench, change: () => void) => void]>([
		[
			"JOURNAL_UNAVAILABLE",
			"another process stopped before the order",
			(bench, change) => {
				fs.unlinkSync(bench.paths.permit);
				change();
			},
		],
		[
			"STOPPED",
			"another process stopped when the order had just begun",
			(bench, change) => {
				let looks = 0;
				hooks.lstat = (path) => {
					if (path === bench.paths.permit) looks += 1;
					if (looks !== 2) return;
					hooks.lstat = null;
					fs.unlinkSync(path);
					change();
				};
			},
		],
		[
			"NOT_SENT",
			"another process stopped while it was prepared",
			(bench, change) => {
				const readMarkets = bench.exchange.readMarkets.bind(bench.exchange);
				bench.exchange.readMarkets = (...input) => {
					hooks.change = (step, name) => {
						if (step !== "sync" || name !== "journal.jsonl") return undefined;
						fs.unlinkSync(bench.paths.permit);
						change();
						return undefined;
					};
					return readMarkets(...input);
				};
			},
		],
	])("is told with %s when %s", async (code, _, prepare) => {
		const bench = await startBench();
		prepare(bench, () => {
			hooks.change = fail;
		});
		expect(await bench.buy()).toMatchObject({ refusal: { code, detail: { isStopDurable: "false" } } });
		hooks.change = null;
	});

	it("is told with a sell for which an earlier end could not be written down, before anything else about it", async () => {
		const bench = await startBench();
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 10 * DAY;
		hooks.change = fail;
		expect(await bench.sell("1000")).toMatchObject({
			refusal: { code: "JOURNAL_UNAVAILABLE", detail: { reason: "EIO", isStopDurable: "false" } },
		});
		hooks.change = null;
	});

	it.each(["write", "sync"])(
		"stays certain once it was, whatever fails from a %s on, while the journal is there",
		async (first) => {
			const bench = await startBench();
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
			hooks.change = (step) => {
				if (step !== first) return undefined;
				hooks.change = fail;
				return fail();
			};
			await bench.sell();
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
			expect(bench.executor.status()).toMatchObject({ buying: "journal-unavailable", isStopDurable: true });
			bench.putPermitBack();
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
			fs.truncateSync(bench.paths.journal, 100);
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false });
			hooks.change = null;
		},
	);

	it("is none when nothing was authorized", async () => {
		const bench = new Bench();
		await bench.open();
		bench.executor.status();
		expect(calls).not.toContain("unlink buying-allowed");
		hooks.change = fail;
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
		expect(bench.executor.status()).toMatchObject({ buying: "not-authorized", isStopDurable: true });
		hooks.change = null;
	});
});

describe("what keeps a stop, when another program changes it afterwards", () => {
	const isAtRisk = { isStopDurable: false, mayOthersBuy: false, shouldRevoke: true };
	const isCertain = { isStopDurable: true, mayOthersBuy: false, shouldRevoke: true };

	/** What someone does who copies the files of an earlier moment back over the ones that are there. */
	function backUp(bench: Bench): () => void {
		const { journal, permit } = bench.paths;
		const files = [journal, permit].map((path) => [path, fs.readFileSync(path)] as const);
		return () => {
			for (const [path, content] of files) fs.writeFileSync(path, content, { mode: 0o600 });
		};
	}

	it.each<[string, (bench: Bench) => Promise<unknown>]>([
		["a look at the status", async (bench) => bench.executor.status()],
		["a sell", (bench) => bench.sell()],
		["closing", (bench) => bench.executor.close()],
	])("a permit that is put back is removed again while only that kept it: %s", async (_, look) => {
		const bench = await startBench();
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		bench.putPermitBack();
		await look(bench);
		expect(fs.existsSync(bench.paths.permit)).toBe(false);
		expect(bench.executor.status()).toMatchObject({ stop: null, ...isCertain });
		hooks.change = null;
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("a permit that is put back and cannot be removed again is told", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		bench.executor.stop("person", "");
		expect(bench.executor.status()).toMatchObject(isCertain);
		hooks.change = fail;
		bench.putPermitBack();
		expect(bench.executor.status()).toMatchObject(isAtRisk);
		expect(describeStatus(bench.executor.status(), bench.directory).join("\n")).toContain("重启后可能失效");
		const detail = { reason: "EIO", isStopDurable: "false" };
		expect(await bench.sell()).toEqual({ kind: "refused", refusal: { code: "JOURNAL_UNAVAILABLE", detail } });
		hooks.change = null;
		expect(bench.executor.status()).toMatchObject(isCertain);
	});

	it.each([false, true])(
		"a journal and a permit that are put back are seen, and the permit is removed, opened since: %s",
		async (isReopened) => {
			const bench = await startBench();
			const putBack = backUp(bench);
			bench.executor.stop("person", "enough");
			if (isReopened) await bench.open();
			hooks.change = fail;
			expect(bench.executor.status()).toMatchObject(isCertain);
			hooks.change = null;
			putBack();
			hooks.change = fail;
			expect(bench.executor.status()).toMatchObject({ ...isAtRisk, stop: { by: "person" } });
			const detail = { reason: "another program changed the journal", isStopDurable: "false" };
			expect(await bench.sell()).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE", detail } });
			hooks.change = null;
			expect(bench.executor.status()).toMatchObject(isCertain);
			await bench.open();
			expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
		},
	);

	it("a journal that is put back alone changes nothing as long as the permit was removed", async () => {
		const bench = await startBench();
		const putBack = backUp(bench);
		bench.executor.stop("person", "");
		putBack();
		fs.unlinkSync(bench.paths.permit);
		hooks.change = fail;
		expect(bench.executor.status()).toMatchObject(isCertain);
		hooks.change = null;
	});

	it("an executor that only read of it in the journal does not vouch for the permit's removal", async () => {
		const bench = await startBench();
		const putBack = backUp(bench);
		bench.executor.stop("person", "");
		await bench.open();
		putBack();
		fs.unlinkSync(bench.paths.permit);
		hooks.change = fail;
		expect(bench.executor.status()).toMatchObject(isAtRisk);
		hooks.change = null;
		expect(bench.executor.status()).toMatchObject(isCertain);
	});

	it("only the journal keeps it when the permit could not be removed, as long as it is there", async () => {
		const bench = await startBench();
		const { journal } = bench.paths;
		hooks.change = (step) => (step === "unlink" ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		expect(bench.executor.status()).toMatchObject(isCertain);
		fs.renameSync(journal, `${journal}.aside`);
		expect(bench.executor.status()).toMatchObject(isAtRisk);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: false });
		fs.renameSync(`${journal}.aside`, journal);
		expect(bench.executor.status()).toMatchObject(isCertain);
		hooks.change = null;
	});

	it.each<[string, "unlink" | "write"]>([
		["the journal", "unlink"],
		["the permit's removal", "write"],
	])("whatever another executor writes later is left alone and told, when only %s kept it", async (_, broken) => {
		const bench = await startBench();
		hooks.change = (step) => (step === broken ? fail() : undefined);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		hooks.change = null;
		const { lock, journal, permit } = bench.paths;
		for (const path of [lock, journal]) fs.rmSync(path);
		for (const path of [journal, permit]) fs.writeFileSync(path, "another", { mode: 0o600 });
		expect(bench.executor.status()).toMatchObject({ ...isAtRisk, mayOthersBuy: true });
		await bench.executor.close();
		expect(fs.readFileSync(permit, "utf8")).toBe("another");
	});

	it("read from the journal, it is kept by that alone, and a later executor's permit is left alone", async () => {
		const bench = await startBench();
		bench.executor.stop("person", "");
		await bench.open();
		const { lock, permit } = bench.paths;
		fs.rmSync(lock);
		fs.writeFileSync(permit, "another", { mode: 0o600 });
		expect(bench.executor.status()).toMatchObject(isCertain);
		await bench.executor.close();
		expect(fs.readFileSync(permit, "utf8")).toBe("another");
	});

	it("the journal keeps it again once it is back, also when it was made again meanwhile", async () => {
		const bench = await startBench();
		const { lock, journal, permit } = bench.paths;
		bench.executor.stop("person", "");
		fs.renameSync(journal, `${journal}.aside`);
		expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: true });
		fs.renameSync(`${journal}.aside`, journal);
		fs.rmSync(lock);
		fs.writeFileSync(permit, "another", { mode: 0o600 });
		expect(bench.executor.status()).toMatchObject(isCertain);
	});

	it.each([
		["the same file", false],
		["a new file", true],
	])("a permit that another executor writes while this one authorizes is left alone: %s", async (_, isNew) => {
		const bench = await startBench();
		bench.executor.stop("person", "");
		const { lock, permit } = bench.paths;
		const readApproval = bench.exchange.readApproval.bind(bench.exchange);
		bench.exchange.readApproval = (...input) => {
			fs.rmSync(lock);
			if (isNew) fs.renameSync(permit, `${permit}.old`);
			fs.writeFileSync(permit, "another", { mode: 0o600 });
			return readApproval(...input);
		};
		const detail = { reason: "the lock file was removed or replaced" };
		expect(await bench.authorize(2)).toEqual({ kind: "refused", refusal: { code: "JOURNAL_UNAVAILABLE", detail } });
		expect(fs.readFileSync(permit, "utf8")).toBe("another");
	});

	it("that comes while this one authorizes is told as a stop, also when the journal fails with it", async () => {
		const bench = await startBench();
		const readApproval = bench.exchange.readApproval.bind(bench.exchange);
		bench.exchange.readApproval = (...input) => {
			hooks.change = (step) => (step === "write" ? fail() : undefined);
			bench.executor.stop("person", "");
			return readApproval(...input);
		};
		expect(await bench.authorize(2)).toEqual({ kind: "refused", refusal: { code: "STOPPED", detail: {} } });
		hooks.change = null;
	});

	it("a look at the status does not get in the way of the next authorization", async () => {
		const bench = await startBench();
		bench.executor.stop("person", "");
		const readApproval = bench.exchange.readApproval.bind(bench.exchange);
		bench.exchange.readApproval = (...input) => {
			expect(bench.executor.status()).toMatchObject(isCertain);
			return readApproval(...input);
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "allowed" });
	});

	it("a directory that takes this one's place is left alone, and told once a permit is in it", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.executor.close();
		bench.executor.stop("person", "");
		const aside = `${bench.directory}.moved`;
		fs.renameSync(bench.directory, aside);
		expect(bench.executor.status()).toMatchObject(isCertain);
		fs.renameSync(other.directory, bench.directory);
		const told = "不能确认买入已经停止，别的执行器可能还在买入";
		expect(bench.executor.status()).toMatchObject({ ...isAtRisk, mayOthersBuy: true });
		expect(describeStatus(bench.executor.status(), bench.directory).join("\n")).toContain(told);
		expect(await bench.sell()).toMatchObject({
			refusal: { code: "JOURNAL_UNAVAILABLE", detail: { isStopDurable: "false", mayOthersBuy: "true" } },
		});
		await bench.executor.close();
		expect(fs.existsSync(bench.paths.permit)).toBe(true);
		fs.renameSync(bench.directory, other.directory);
		fs.renameSync(aside, bench.directory);
	});

	it("new files in the same directory are left alone, and told: they may be a later authorization's", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.executor.close();
		bench.executor.stop("person", "");
		for (const name of fs.readdirSync(bench.directory)) fs.rmSync(`${bench.directory}/${name}`);
		for (const name of fs.readdirSync(other.directory)) {
			fs.renameSync(`${other.directory}/${name}`, `${bench.directory}/${name}`);
		}
		expect(bench.executor.status()).toMatchObject({ ...isAtRisk, mayOthersBuy: true });
		await bench.executor.close();
		expect(fs.existsSync(bench.paths.permit)).toBe(true);
	});

	it.each([false, true])(
		"a directory that is only moved takes the stop along, opened since: %s",
		async (isReopened) => {
			const bench = await startBench();
			bench.executor.stop("person", "");
			if (isReopened) await bench.open();
			const aside = `${bench.directory}.moved`;
			fs.renameSync(bench.directory, aside);
			const status = bench.executor.status();
			expect(status).toMatchObject({ buying: "journal-unavailable", ...isCertain });
			expect(describeStatus(status, bench.directory).join("\n")).not.toContain("注意");
			const detail = { reason: "the lock file was removed or replaced" };
			expect(await bench.sell()).toEqual({ kind: "refused", refusal: { code: "JOURNAL_UNAVAILABLE", detail } });
			if (isReopened) {
				hooks.beforeLstat = (path) => (path === bench.paths.root ? fail() : undefined);
				expect(bench.executor.status()).toMatchObject({ ...isAtRisk, mayOthersBuy: true });
				hooks.beforeLstat = null;
			}
			// Asked for again, a stop has to hold for whoever may use the moved directory by now.
			expect(bench.executor.stop("person", "")).toMatchObject({ isDurable: false, mayOthersBuy: true });
			fs.renameSync(aside, bench.directory);
		},
	);

	it("a directory that is only moved has no permit in it either, when only its removal kept the stop", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		bench.executor.stop("person", "");
		hooks.change = null;
		const aside = `${bench.directory}.moved`;
		fs.renameSync(bench.directory, aside);
		expect(bench.executor.status()).toMatchObject({ stop: null, ...isCertain });
		fs.renameSync(aside, bench.directory);
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("a directory that is only moved is no stop when nobody made one", async () => {
		const bench = await startBench();
		const aside = `${bench.directory}.moved`;
		fs.renameSync(bench.directory, aside);
		const status = bench.executor.status();
		expect(status).toMatchObject({ buying: "journal-unavailable", isStopDurable: true, mayOthersBuy: false });
		expect(describeStatus(status, bench.directory).join("\n")).not.toContain("注意");
		const reason = "the lock file was removed or replaced";
		expect(await bench.sell()).toEqual({
			kind: "refused",
			refusal: { code: "JOURNAL_UNAVAILABLE", detail: { reason } },
		});
		fs.renameSync(aside, bench.directory);
	});

	it("is not doubted by a closed executor when the next one is authorized anew", async () => {
		const bench = await startBench();
		const closed = bench.executor;
		hooks.change = (step) => (step === "unlink" ? fail() : undefined);
		closed.stop("person", "");
		await closed.close();
		expect(closed.status()).toMatchObject(isCertain);
		hooks.change = null;
		await bench.open();
		expect(closed.status()).toMatchObject(isCertain);
		await bench.authorize(2);
		expect(closed.status()).toMatchObject(isCertain);
		expect(resultOf(await bench.buy())).toBe("executed");
	});
});

describe("an outcome that the disk does not take", () => {
	it.each([
		["not-sent", { kind: "refused", refusal: { detail: { isRecorded: "false" } } }, "0", null],
		["rejected", { kind: "order", isRecorded: false, order: { state: "rejected" } }, "0", null],
		[null, { kind: "order", isRecorded: false, order: { state: "executed" } }, "98.8", null],
		["answer-lost", { kind: "order", isRecorded: false, order: { state: "unknown" } }, "99.788", "x"],
	] as const)("is what this executor says from then on: %s", async (placeFault, expected, spentUsd, buyInFlight) => {
		const bench = await startBench();
		bench.exchange.placeFault = placeFault;
		bench.exchange.onPlace = () => {
			hooks.change = (step) => (step === "write" ? fail() : undefined);
		};
		expect(await bench.buy("100", { requestId: "x" })).toMatchObject(expected);
		const state = expected.kind === "order" ? expected.order.state : "not-sent";
		const status = bench.executor.status();
		expect(status).toMatchObject({ buying: "journal-unavailable", usage: { spentUsd }, counts: { [state]: 1 } });
		expect(status.unresolved.map(({ requestId }) => requestId)).toEqual(buyInFlight ? [buyInFlight] : []);
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight,
			seesOrders: true,
		});
		// The files know nothing of it, and the next executor has only them.
		expect(observeStatus(bench.directory, bench.clock.wallNow())?.counts).toMatchObject({ sending: 1 });
		hooks.change = null;
		bench.exchange.readFaults.set("order", "fails");
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ usage: { spentUsd: "99.788" }, counts: { unknown: 1 } });
	});
});

describe("what a lookup finds out and the disk does not take", () => {
	it.each<[string, (bench: Bench) => Promise<OrderAnswer>]>([
		["the next order", (bench) => bench.sell()],
		["a person's verdict", (bench) => bench.executor.settleByHand({ requestId: "x", verdict: "executed", reason: "" })],
	])("is what this executor says from then on, found by %s", async (_, ask) => {
		const bench = await startBench();
		bench.exchange.placeFault = "answer-lost";
		expect(resultOf(await bench.buy("100", { requestId: "x" }))).toBe("unknown");
		hooks.change = (step) => (step === "write" ? fail() : undefined);
		expect(resultOf(await ask(bench))).toBe("JOURNAL_UNAVAILABLE");
		expect(bench.executor.status()).toMatchObject({
			unresolved: [],
			usage: { spentUsd: "98.8" },
			counts: { executed: 1, unknown: 0 },
		});
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
		expect(observeStatus(bench.directory, bench.clock.wallNow())?.counts).toMatchObject({ executed: 0, unknown: 1 });
		hooks.change = null;
	});
});

describe("a stop from another process that comes at any look at the permit", () => {
	it.each([1, 2, 3, 4])("is in the journal whenever a buy was refused for it, look %i", async (look) => {
		const bench = await startBench();
		let looks = 0;
		hooks.lstat = (path) => {
			if (path !== bench.paths.permit) return;
			looks += 1;
			if (looks === look) fs.unlinkSync(path);
		};
		const answer = await bench.buy();
		hooks.lstat = null;
		expect(resultOf(answer)).toBe(["STOPPED", "STOPPED", "NOT_SENT", "executed"][look - 1]);
		expect(bench.exchange.orders).toHaveLength(look === 4 ? 1 : 0);
		if (look === 4) return;
		bench.putPermitBack();
		expect(bench.entryTypes).toContain("stopped");
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});
});

describe("a stop for an order that the journal does not know", () => {
	it.each([false, true])("says whether it outlives this process, disk dead: %s", async (isDead) => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.buy("100", { requestId: "x" });
		bench.exchange.orders.push(...other.exchange.orders);
		if (isDead) hooks.change = fail;
		expect(await bench.buy("100", { requestId: "x" })).toEqual({
			kind: "refused",
			refusal: {
				code: "DUPLICATE_ORDER",
				detail: isDead ? { requestId: "x", isStopDurable: "false" } : { requestId: "x" },
			},
		});
		hooks.change = null;
	});
});

describe("an authorization on a disk that fails at the permit", () => {
	const FILE = "buying-allowed";

	it.each([
		["takes only a part of it", 35, false],
		["takes only a part of it and then nothing more", 35, true],
		["does not take it", null, false],
		["does not take it or anything after it", null, true],
	])(
		"allows selling but not buying, says so, and stays so after a restart, when it %s",
		async (_, most, isDeadThen) => {
			const bench = await startBench();
			let isDead = false;
			hooks.change = (step, name) => {
				if (isDead) fail();
				if (step !== "write" || name !== FILE) return undefined;
				isDead = isDeadThen;
				if (isDead) hooks.lstat = (path) => (path === bench.paths.permit ? fail() : undefined);
				return most ?? fail();
			};
			const buying = isDeadThen ? "journal-unavailable" : "stopped";
			expect(await bench.authorize(2)).toMatchObject({
				kind: "authorized",
				authorization: { agent: agent(2) },
				buying,
			});
			if (isDead) expect(fs.readFileSync(bench.paths.permit, "utf8")).toHaveLength(most ?? 0);
			else expect(bench.executor.status().stop?.reason).toMatch("permit-not-written: ");
			hooks.change = null;
			hooks.lstat = null;
			if (!isDead) expect(resultOf(await bench.buy())).toBe("STOPPED");
			await bench.open();
			expect(resultOf(await bench.buy())).toBe("STOPPED");
			expect(resultOf(await bench.sell())).toBe("executed");
		},
	);

	it("answers what happened also when the permit's file cannot be closed", async () => {
		const bench = await startBench();
		hooks.close = (name) => {
			if (name === FILE) failOnce();
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "allowed" });
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("does not call buying stopped because the new permit cannot be read for a moment", async () => {
		const bench = await startBench();
		hooks.change = (step, name) => {
			if (step !== "write" || name !== FILE) return undefined;
			hooks.lstat = (path) => {
				if (path === bench.paths.permit) fail();
			};
			return undefined;
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "permit-unreadable" });
		expect(resultOf(await bench.buy())).toBe("PERMIT_UNREADABLE");
		hooks.lstat = null;
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("does not call buying allowed when it was stopped at once and the permit cannot be read", async () => {
		const bench = await startBench();
		hooks.change = (step, name) => {
			if (step !== "sync" || name !== FILE) return undefined;
			hooks.change = null;
			fs.unlinkSync(bench.paths.permit);
			hooks.beforeLstat = (path) => (path === bench.paths.permit ? fail() : undefined);
			return undefined;
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "permit-unreadable" });
		expect(resultOf(await bench.buy())).toBe("PERMIT_UNREADABLE");
		hooks.beforeLstat = null;
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("does not begin when it cannot be told whether the permit's file is still there", async () => {
		const bench = await startBench();
		hooks.stat = (path) => {
			if (path === bench.paths.permit) failOnce();
		};
		expect(await bench.authorize(2)).toMatchObject({ refusal: { detail: { reason: "no-permit", cause: "EIO" } } });
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("changes nothing when the old permit cannot be ended", async () => {
		const bench = await startBench();
		hooks.change = (step) => (step === "truncate" ? failOnce() : undefined);
		expect(await bench.authorize(2)).toMatchObject({
			refusal: { code: "NOT_AUTHORIZED", detail: { reason: "no-permit", cause: "EIO" } },
		});
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", authorization: { agent: agent(1) } });
		expect(await bench.authorize(2)).toMatchObject({ buying: "allowed" });
	});

	it("counts, now and after a restart, once it is written, even if nothing can be flushed or changed any more", async () => {
		const bench = await startBench();
		let isDead = false;
		hooks.change = (step, name) => {
			isDead ||= step === "sync" && name === FILE;
			return isDead ? fail() : undefined;
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "allowed" });
		expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		hooks.change = null;
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("executed");
	});
});

describe("a stop from another process that comes just before the permit's file is opened", () => {
	it("is recorded, and the authorization is refused for it", async () => {
		const bench = await startBench();
		hooks.beforeOpen = (path) => {
			if (path !== bench.paths.permit) return;
			hooks.beforeOpen = null;
			fs.unlinkSync(path);
		};
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
		bench.putPermitBack();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status()).toMatchObject({ stop: { by: "outside" }, authorization: { agent: agent(1) } });
	});
});

describe("a first start while another process asks for the status", () => {
	it("is not taken for a lost journal", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		hooks.beforeLstat = (path) => {
			if (path !== directoryPaths(root).created && path !== journal) return;
			hooks.lstat = () => {
				hooks.lstat = null;
				hooks.beforeLstat = null;
				open(root).close();
			};
		};
		expect(observeStatus(root, 5)).toMatchObject({ buying: "not-authorized" });
	});
});

describe("a journal that vanishes while it is being opened", () => {
	it("is not replaced by an empty one", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		open(root).close();
		hooks.lstat = (path) => {
			if (path === journal) fs.renameSync(journal, `${journal}.moved`);
		};
		expect(() => open(root)).toThrow("ENOENT");
		expect(fs.existsSync(journal)).toBe(false);
	});
});

describe("a file on another disk that has the same number", () => {
	it.each(["journal", "lock"] as const)("is not taken for the %s", (name) => {
		const root = temporaryDirectory();
		const store = open(root);
		expect(store.isUsable).toBe(true);
		hooks.stat = (path, stats) => {
			if (stats && path === directoryPaths(root)[name]) stats.dev += 1;
		};
		expect(() => store.check()).toThrow("replaced");
		hooks.stat = null;
		store.close();
	});
});

describe("a directory that is replaced while it is being opened", () => {
	it("is not opened, nor is its journal repaired, whatever has been opened by then", () => {
		const root = temporaryDirectory();
		const { journal, lock, created } = directoryPaths(root);
		open(root).close();
		fs.appendFileSync(journal, '{"hash');
		const replaced = "the directory was moved or replaced";
		for (const [moment, message, isBeforeLock] of [
			[lock, replaced, true],
			[lock, "already using", false],
			[created, replaced, false],
			[journal, replaced, false],
		] as const) {
			const aside = `${root}.moved`;
			const replace = (path: string) => {
				if (path !== moment) return;
				hooks.beforeOpen = null;
				hooks.stat = null;
				hooks.lstat = null;
				fs.renameSync(root, aside);
				fs.cpSync(aside, root, { recursive: true });
			};
			if (isBeforeLock) hooks.beforeOpen = replace;
			else {
				hooks.stat = replace;
				hooks.lstat = replace;
			}
			expect(() => open(root)).toThrow(message);
			for (const path of [journal, directoryPaths(aside).journal]) {
				expect(fs.readFileSync(path, "utf8").endsWith('{"hash')).toBe(true);
			}
			fs.rmSync(root, { recursive: true });
			fs.renameSync(aside, root);
		}
	});
});

describe("a journal that appears while a first one is being created", () => {
	it("is not written over, and nothing else is left behind", () => {
		const [root, other] = [temporaryDirectory(), temporaryDirectory()];
		open(other).close();
		const { journal } = directoryPaths(root);
		const text = fs.readFileSync(directoryPaths(other).journal, "utf8");
		hooks.change = (step, name) => {
			if (step !== "sync" || name !== "journal.jsonl.new") return undefined;
			hooks.change = null;
			fs.writeFileSync(journal, `${text}more`, { mode: 0o600 });
			return undefined;
		};
		expect(() => open(root)).toThrow("EEXIST");
		expect(fs.readFileSync(journal, "utf8")).toBe(`${text}more`);
		expect(fs.existsSync(`${journal}.new`)).toBe(false);
	});

	it("does not reuse a file that an interrupted start left, which may be another name of a journal", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		fs.writeFileSync(`${root}/kept`, "kept", { mode: 0o600 });
		fs.linkSync(`${root}/kept`, `${journal}.new`);
		open(root).close();
		expect(fs.readFileSync(`${root}/kept`, "utf8")).toBe("kept");
	});
});

describe("a lock file that is replaced while it is being locked", () => {
	it("is not taken for the lock that was asked for", () => {
		const { lock } = directoryPaths(temporaryDirectory());
		hooks.stat = (path) => {
			hooks.stat = null;
			fs.renameSync(path, `${path}.old`);
			fs.writeFileSync(path, "");
		};
		expect(() => acquireInstanceLock(lock)).toThrow("already using");
		acquireInstanceLock(lock).release();
	});
});

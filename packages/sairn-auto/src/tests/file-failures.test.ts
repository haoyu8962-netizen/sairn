import * as fs from "node:fs";
import { basename } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { acquireInstanceLock } from "../journal/instance-lock.ts";
import { PermitDraft, withdrawBuying } from "../journal/permit.ts";
import { Store } from "../journal/store.ts";
import { agent, resultOf, startBench, temporaryDirectory } from "./harness.ts";

// The real file system, with every call that matters here written down and open to being made to fail.
const { calls, hooks } = vi.hoisted(() => ({
	calls: [] as string[],
	hooks: {
		stat: null as ((path: string, stats?: fs.Stats) => void) | null,
		lstat: null as ((path: string) => void) | null,
		close: null as (() => void) | null,
		/** Fails a write or a flush, or says how much of the text is written. */
		change: null as ((step: "write" | "sync" | "unlink", name: string | undefined) => number | undefined) | null,
	},
}));

vi.mock("node:fs", async (importOriginal) => {
	const real = await importOriginal<typeof fs>();
	const opened = new Map<number, string>();
	const name = (path: fs.PathLike) => String(path).split("/").at(-1);
	return {
		...real,
		openSync: (path: fs.PathLike, ...rest: [fs.OpenMode, fs.Mode?]) => {
			const descriptor = real.openSync(path, ...rest);
			opened.set(descriptor, String(name(path)));
			return descriptor;
		},
		fsyncSync: (descriptor: number) => {
			calls.push(`sync ${opened.get(descriptor)}`);
			hooks.change?.("sync", opened.get(descriptor));
			real.fsyncSync(descriptor);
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
		renameSync: (from: fs.PathLike, to: fs.PathLike) => {
			calls.push(`rename ${name(from)} ${name(to)}`);
			real.renameSync(from, to);
		},
		statSync: (path: fs.PathLike, options?: fs.StatSyncOptions) => {
			const stats = real.statSync(path, options);
			hooks.stat?.(String(path), stats as fs.Stats | undefined);
			return stats;
		},
		lstatSync: (path: fs.PathLike, options?: fs.StatSyncOptions) => {
			const stats = real.lstatSync(path, options);
			hooks.lstat?.(String(path));
			return stats;
		},
		closeSync: (descriptor: number) => {
			real.closeSync(descriptor);
			hooks.close?.();
		},
	};
});

afterEach(() => {
	calls.length = 0;
	hooks.stat = null;
	hooks.lstat = null;
	hooks.close = null;
	hooks.change = null;
});

const open = (root: string) => Store.open(root, { network: "testnet", now: () => 5 });

function failOnce(): never {
	hooks.stat = null;
	hooks.close = null;
	hooks.change = null;
	throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
}

describe("what has to survive a power cut", () => {
	it("is synced with its directory: the permit's creation and removal, and the new journal", () => {
		const root = temporaryDirectory();
		const { permit } = directoryPaths(root);
		const draft = new PermitDraft(permit, false);
		draft.complete(agent(1));
		draft.close();
		expect(calls).toEqual(["sync buying-allowed", `sync ${basename(root)}`]);
		calls.length = 0;
		withdrawBuying(permit);
		expect(calls).toEqual(["unlink buying-allowed", `sync ${basename(root)}`]);
		calls.length = 0;
		open(root).close();
		expect(calls).toEqual([
			"sync journal.jsonl.new",
			"rename journal.jsonl.new journal.jsonl",
			`sync ${basename(root)}`,
			"sync journal-created",
			`sync ${basename(root)}`,
		]);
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

describe("an authorization on a disk that fails at the permit", () => {
	const PERMIT = "buying-allowed";

	it.each([
		["takes only a part of it", () => 20],
		["does not take it", failOnce],
	])("does not count, now or after a restart, when it %s", async (_, change) => {
		const bench = await startBench();
		hooks.change = (step, name) => (step === "write" && name === PERMIT ? change() : undefined);
		expect(await bench.authorize(2)).toMatchObject({
			refusal: { code: "NOT_AUTHORIZED", detail: { reason: "no-permit" } },
		});
		hooks.change = null;
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("counts, now and after a restart, once it is written, even if nothing can be flushed or changed any more", async () => {
		const bench = await startBench();
		let isDead = false;
		hooks.change = (step, name) => {
			isDead ||= step === "sync" && name === PERMIT;
			if (isDead) throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
			return undefined;
		};
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized" });
		expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		hooks.change = null;
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("executed");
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
		fs.appendFileSync(journal, "torn");
		for (const moment of [lock, created, journal]) {
			const aside = `${root}.moved`;
			const replace = (path: string) => {
				if (path !== moment) return;
				hooks.stat = null;
				hooks.lstat = null;
				fs.renameSync(root, aside);
				fs.cpSync(aside, root, { recursive: true });
			};
			hooks.stat = replace;
			hooks.lstat = replace;
			expect(() => open(root)).toThrow(moment === lock ? "already using" : "moved or replaced");
			for (const path of [journal, directoryPaths(aside).journal]) {
				expect(fs.readFileSync(path, "utf8").endsWith("torn")).toBe(true);
			}
			fs.rmSync(root, { recursive: true });
			fs.renameSync(aside, root);
		}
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

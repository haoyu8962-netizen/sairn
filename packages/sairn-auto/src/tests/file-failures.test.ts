import * as fs from "node:fs";
import { basename } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { acquireInstanceLock } from "../journal/instance-lock.ts";
import { grantBuying, withdrawBuying } from "../journal/permit.ts";
import { Store } from "../journal/store.ts";
import { temporaryDirectory } from "./harness.ts";

// The real file system, with every call that matters here written down and open to being made to fail.
const { calls, hooks } = vi.hoisted(() => ({
	calls: [] as string[],
	hooks: {
		stat: null as ((path: string) => void) | null,
		lstat: null as ((path: string) => void) | null,
		close: null as (() => void) | null,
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
			real.fsyncSync(descriptor);
		},
		unlinkSync: (path: fs.PathLike) => {
			calls.push(`unlink ${name(path)}`);
			real.unlinkSync(path);
		},
		renameSync: (from: fs.PathLike, to: fs.PathLike) => {
			calls.push(`rename ${name(from)} ${name(to)}`);
			real.renameSync(from, to);
		},
		statSync: (path: fs.PathLike, options?: fs.StatSyncOptions) => {
			const stats = real.statSync(path, options);
			hooks.stat?.(String(path));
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
});

const open = (root: string) => Store.open(root, { network: "testnet", now: () => 5 });

function failOnce(): never {
	hooks.stat = null;
	hooks.close = null;
	throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
}

describe("what has to survive a power cut", () => {
	it("is synced with its directory: the permit's creation and removal, and the new journal", () => {
		const root = temporaryDirectory();
		const { permit } = directoryPaths(root);
		grantBuying(permit);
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

describe("a journal that vanishes while it is being opened", () => {
	it.each([1, 2])("is not replaced by an empty one (after look %i)", (last) => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		open(root).close();
		let looks = 0;
		hooks.lstat = (path) => {
			if (path !== journal) return;
			looks += 1;
			if (looks === last) fs.renameSync(journal, `${journal}.moved`);
		};
		expect(() => open(root)).toThrow("ENOENT");
		expect(fs.existsSync(journal)).toBe(false);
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

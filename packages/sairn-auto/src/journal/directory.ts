import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, type Stats, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";

export interface DirectoryPaths {
	root: string;
	journal: string;
	lock: string;
	/** Exists only while buying is allowed. */
	permit: string;
	config: string;
}

/** Absolute, so that they name the same files after the process has changed its working directory. */
export function directoryPaths(directory: string): DirectoryPaths {
	const root = resolve(directory);
	return {
		root,
		journal: join(root, "journal.jsonl"),
		lock: join(root, "lock.sqlite"),
		permit: join(root, "buying-allowed"),
		config: join(root, "config.json"),
	};
}

export function defaultDirectory(network: DraftNetwork): string {
	return join(homedir(), ".sairn-auto", network);
}

export class UnsafePathError extends Error {
	readonly code = "UNSAFE_PATH";
	readonly path: string;

	constructor(path: string, reason: string) {
		super(`${path}: ${reason}`);
		this.name = "UnsafePathError";
		this.path = path;
	}
}

function checkPrivate(path: string, kind: "directory" | "file"): void {
	const stats = lstatSync(path);
	const isExpected = kind === "directory" ? stats.isDirectory() : stats.isFile();
	if (!isExpected) throw new UnsafePathError(path, `not a plain ${kind}`);
	if (process.getuid && stats.uid !== process.getuid()) throw new UnsafePathError(path, "owned by another user");
	if ((stats.mode & 0o077) !== 0) throw new UnsafePathError(path, "readable or writable by other users");
}

/** Refuses a file that is a link, belongs to someone else or is open to other users; a missing file is fine. */
export function checkPrivateFile(path: string): boolean {
	if (lstatSync(path, { throwIfNoEntry: false }) === undefined) return false;
	checkPrivate(path, "file");
	return true;
}

/** Creates the directory for its owner only, or refuses one that is not. */
export function prepareDirectory(directory: string): DirectoryPaths {
	const paths = directoryPaths(directory);
	mkdirSync(paths.root, { recursive: true, mode: 0o700 });
	checkPrivate(paths.root, "directory");
	return paths;
}

/** Whether the path still names the file or directory that `known` describes. */
export function isSameFile(path: string, known: Stats): boolean {
	const current = statSync(path, { throwIfNoEntry: false });
	return current?.dev === known.dev && current.ino === known.ino;
}

/** Makes a created, renamed or removed file name survive a power cut. */
export function syncDirectory(root: string): void {
	const descriptor = openSync(root, "r");
	try {
		fsyncSync(descriptor);
	} finally {
		closeSync(descriptor);
	}
}

/** Why a file could not be used, without the path that a system error's message contains. */
export function failureReason(error: unknown): string {
	const { code, message } = error as NodeJS.ErrnoException;
	return code ?? message;
}

export function readTextIfPresent(path: string): string | null {
	return checkPrivateFile(path) ? readFileSync(path, "utf8") : null;
}

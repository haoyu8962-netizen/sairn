import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, type Stats, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";

export interface DirectoryPaths {
	root: string;
	journal: string;
	/** Exists once a journal was created: without it, a missing journal was never there. */
	created: string;
	lock: string;
	/** Buying needs it, with the text of the authorization in it. It can be there without allowing anything. */
	permit: string;
	config: string;
	/** Where a running executor answers. */
	socket: string;
}

/** Absolute, so that they name the same files after the process has changed its working directory. */
export function directoryPaths(directory: string): DirectoryPaths {
	const root = resolve(directory);
	return {
		root,
		journal: join(root, "journal.jsonl"),
		created: join(root, "journal-created"),
		lock: join(root, "lock.sqlite"),
		permit: join(root, "buying-allowed"),
		config: join(root, "config.json"),
		socket: join(root, "executor.sock"),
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

/** Refuses one that is a link, belongs to someone else or is open to other users; a missing one is fine, and false. */
function checkPrivate(path: string, kind: "directory" | "file"): boolean {
	const stats = lstatSync(path, { throwIfNoEntry: false });
	if (!stats) return false;
	const isExpected = kind === "directory" ? stats.isDirectory() : stats.isFile();
	if (!isExpected) throw new UnsafePathError(path, `not a plain ${kind}`);
	if (process.getuid && stats.uid !== process.getuid()) throw new UnsafePathError(path, "owned by another user");
	if ((stats.mode & 0o077) !== 0) throw new UnsafePathError(path, "readable or writable by other users");
	return true;
}

export function checkPrivateFile(path: string): boolean {
	return checkPrivate(path, "file");
}

export function checkPrivateDirectory(path: string): boolean {
	return checkPrivate(path, "directory");
}

/** Creates the directory for its owner only, or refuses one that is not. */
export function prepareDirectory(directory: string): DirectoryPaths {
	const paths = directoryPaths(directory);
	mkdirSync(paths.root, { recursive: true, mode: 0o700 });
	checkPrivateDirectory(paths.root);
	return paths;
}

/** Whether nothing lies under the path for certain. */
export function isGone(path: string): boolean {
	try {
		return lstatSync(path, { throwIfNoEntry: false }) === undefined;
	} catch {
		return false;
	}
}

/** Whether the path still names the file or directory that `known` describes. */
export function isSameFile(path: string, known: Stats): boolean {
	const current = statSync(path, { throwIfNoEntry: false });
	return current?.dev === known.dev && current.ino === known.ino;
}

/** Creates an empty file, or empties the one that is there, so that it survives a power cut. */
export function createMark(path: string): void {
	const descriptor = openSync(path, "w", 0o600);
	try {
		fsyncSync(descriptor);
	} finally {
		closeSync(descriptor);
	}
	syncDirectory(dirname(path));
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

/**
 * Makes the names of a directory and of everything above it survive a power cut. Which of them are new is not known: an
 * earlier start may have created them and ended before this. Creating directories never leaves a disk, and one that this
 * user may not read was not created here.
 */
export function syncParents(root: string): void {
	const { dev } = statSync(root);
	let path = root;
	while (dirname(path) !== path && statSync(dirname(path)).dev === dev) {
		path = dirname(path);
		try {
			syncDirectory(path);
		} catch (error) {
			if (!["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
		}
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

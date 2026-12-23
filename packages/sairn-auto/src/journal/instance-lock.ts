import { closeSync, openSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isSameFile } from "./directory.ts";

const WAIT_MS = 1_500;
const SQLITE_BUSY = 5;

/**
 * The locks this process holds, by directory. A second attempt is refused before the file is touched, because closing
 * any descriptor of a file drops every POSIX lock the process has on it. The map also keeps each database referenced: a
 * collected one would close and release its lock.
 */
const heldHere = new Map<string, DatabaseSync>();

export class AlreadyRunningError extends Error {
	constructor() {
		super("Another executor is already using this directory.");
		this.name = "AlreadyRunningError";
	}
}

export interface InstanceLock {
	/** False once the lock file was deleted or replaced: another process could then lock the new one. */
	isHeld(): boolean;
	release(): void;
}

/** Left to SQLite, a new file would be readable by others. */
function createIfMissing(path: string): void {
	try {
		closeSync(openSync(path, "wx", 0o600));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
	}
}

/**
 * Makes this process the only executor of a directory. SQLite is used for nothing but its exclusive file lock: the
 * operating system releases it when the process ends, however it ends, and keeps it while the process is suspended,
 * so there is no abandoned lock to detect and no moment at which two processes both take one over.
 */
export function acquireInstanceLock(path: string): InstanceLock {
	const key = join(realpathSync(dirname(path)), "lock");
	if (heldHere.has(key)) throw new AlreadyRunningError();
	createIfMissing(path);
	const file = statSync(path);
	const database = new DatabaseSync(path);
	try {
		database.exec(`PRAGMA busy_timeout = ${WAIT_MS}`);
		database.exec("BEGIN EXCLUSIVE");
		if (!isSameFile(path, file)) throw new AlreadyRunningError();
	} catch (error) {
		database.close();
		if ((error as { errcode?: number }).errcode === SQLITE_BUSY) throw new AlreadyRunningError();
		throw error;
	}
	heldHere.set(key, database);
	let released = false;
	return {
		isHeld: () => !released && isSameFile(path, file),
		release() {
			if (released) return;
			released = true;
			try {
				database.close();
			} finally {
				heldHere.delete(key);
			}
		},
	};
}

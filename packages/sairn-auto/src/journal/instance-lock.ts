import { closeSync, openSync, realpathSync, type Stats, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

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
	/** Whether the lock file was created just now, which means that the directory was never used before. */
	readonly isNew: boolean;
	/** False once the lock file was deleted or replaced: another process could then lock the new one. */
	isHeld(): boolean;
	release(): void;
}

function createIfMissing(path: string): boolean {
	try {
		closeSync(openSync(path, "wx", 0o600));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		return false;
	}
}

/** Whether the path still names the file that `known` describes. */
function isSameFile(path: string, known: Stats): boolean {
	const current = statSync(path, { throwIfNoEntry: false });
	return current?.dev === known.dev && current.ino === known.ino;
}

/**
 * Makes this process the only executor of a directory. SQLite is used for nothing but its exclusive file lock: the
 * operating system releases it when the process ends, however it ends, and keeps it while the process is suspended,
 * so there is no abandoned lock to detect and no moment at which two processes both take one over.
 */
export function acquireInstanceLock(path: string): InstanceLock {
	const key = join(realpathSync(dirname(path)), "lock");
	if (heldHere.has(key)) throw new AlreadyRunningError();
	const isNew = createIfMissing(path);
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
		isNew,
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

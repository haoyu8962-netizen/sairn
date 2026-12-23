import { closeSync, fsyncSync, lstatSync, openSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { syncDirectory } from "./directory.ts";

/**
 * Buying needs a file that only a new authorization creates. Stopping removes it, which any process can do without the
 * journal's lock and which works on a full disk; a file that is gone for any other reason also means stopped.
 */

export type PermitState =
	| "present"
	| "missing"
	/** It could not be told: no buying, but no reason to record a stop either. */
	| "unreadable";

export function readPermit(path: string): PermitState {
	try {
		return lstatSync(path).isFile() ? "present" : "unreadable";
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
	}
}

export function grantBuying(path: string): void {
	const descriptor = openSync(path, "w", 0o600);
	try {
		fsyncSync(descriptor);
	} finally {
		closeSync(descriptor);
	}
	syncDirectory(dirname(path));
}

/** Removes the permit for good; false when there was none. */
export function withdrawBuying(path: string): boolean {
	let isRemoved = true;
	try {
		unlinkSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		isRemoved = false;
	}
	syncDirectory(dirname(path));
	return isRemoved;
}

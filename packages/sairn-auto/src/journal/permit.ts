import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { isSameFile, syncDirectory } from "./directory.ts";
import type { Authorization } from "./ledger.ts";

/**
 * Buying needs a file that names the authorized agent, which only a new authorization writes. Stopping removes it, which
 * any process can do without the journal's lock and which works on a full disk; a file that is gone for any other
 * reason, or names another agent, also means stopped.
 */

export type PermitState =
	| "present"
	| "missing"
	/** It could not be told: no buying, but no reason to record a stop either. */
	| "unreadable";

/** Whether the permit is there for this authorization. */
export function readPermit(path: string, authorization: Authorization | null): PermitState {
	try {
		if (!lstatSync(path).isFile()) return "unreadable";
		return readFileSync(path, "utf8") === authorization?.agent ? "present" : "missing";
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
	}
}

/**
 * The permit's file while an authorization is prepared. Whoever stops buying meanwhile removes the file and wins, because
 * the agent is then written into a file that no longer has a name.
 */
export class PermitDraft {
	readonly #path: string;
	readonly #descriptor: number;

	/** A permit that is in force stays as it is until `complete`; any other starts empty, which allows nothing. */
	constructor(path: string, isInForce: boolean) {
		this.#path = path;
		this.#descriptor = openSync(path, isInForce ? "r+" : "w", 0o600);
	}

	isInPlace(): boolean {
		return isSameFile(this.#path, fstatSync(this.#descriptor));
	}

	/**
	 * Every agent's address has the same length, so nothing of an earlier one is left, and a part of one names nobody.
	 * Once it is written, it is in force.
	 */
	complete(agent: string): void {
		if (writeSync(this.#descriptor, agent, 0) !== agent.length) throw new Error("only a part was written");
		try {
			fsyncSync(this.#descriptor);
			syncDirectory(dirname(this.#path));
		} catch {
			// A power cut may then take the permit away again, which stops buying. Calling it a failure would be worse: the
			// next executor could still find it.
		}
	}

	close(): void {
		closeSync(this.#descriptor);
	}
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

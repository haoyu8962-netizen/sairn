import {
	closeSync,
	fstatSync,
	fsyncSync,
	ftruncateSync,
	lstatSync,
	openSync,
	readFileSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { isSameFile, syncDirectory } from "./directory.ts";

/**
 * Buying needs a file that holds the authorization's own random text, which only that authorization writes. Stopping
 * removes it, which any process can do without the journal's lock and which works on a full disk; a file that is gone
 * for any other reason, or belongs to another authorization, here or in another directory, also means stopped.
 */

export type PermitState =
	| "present"
	| "missing"
	/** It could not be told, nor whether somebody stopped: no buying, and no stop is recorded either. */
	| "unreadable";

/** Whether no file is there for certain, no matter whose permit it would be. */
export function isPermitGone(path: string): boolean {
	try {
		return lstatSync(path, { throwIfNoEntry: false }) === undefined;
	} catch {
		return false;
	}
}

/** Whether the permit that the journal asks for is there. */
export function readPermit(path: string, expected: string | null): PermitState {
	try {
		if (!lstatSync(path).isFile()) return "unreadable";
		return readFileSync(path, "utf8") === expected ? "present" : "missing";
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
	}
}

/**
 * The permit's file while an authorization is prepared. Whoever stops buying meanwhile removes the file and wins, because
 * the permit is then written into a file that no longer has a name.
 */
export class PermitDraft {
	readonly #path: string;
	readonly #descriptor: number;

	/** A permit that is in force stays as it is until `clear`; any other starts empty, which allows nothing. */
	constructor(path: string, isInForce: boolean) {
		this.#path = path;
		this.#descriptor = openSync(path, isInForce ? "r+" : "w", 0o600);
	}

	isInPlace(): boolean {
		return isSameFile(this.#path, fstatSync(this.#descriptor));
	}

	/** Ends the permit of the authorization before, so that a part of the next one cannot be completed by its rest. */
	clear(): void {
		ftruncateSync(this.#descriptor, 0);
	}

	/** Once it is written, it is in force. */
	complete(permit: string): void {
		if (writeSync(this.#descriptor, permit, 0) !== permit.length) throw new Error("only a part was written");
		try {
			fsyncSync(this.#descriptor);
			syncDirectory(dirname(this.#path));
		} catch {
			// A power cut may then take the permit away again, which stops buying. Calling it a failure would be worse: the
			// next executor could still find it.
		}
	}

	/** Nothing depends on it any more, so a failure here must not take the place of the answer. */
	close(): void {
		try {
			closeSync(this.#descriptor);
		} catch {}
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

import { lstatSync, statSync } from "node:fs";
import { checkPrivateDirectory, checkPrivateFile, directoryPaths, readTextIfPresent } from "./journal/directory.ts";
import { JournalMissingError, readJournal } from "./journal/journal-file.ts";
import { Ledger } from "./journal/ledger.ts";
import { readPermit, withdrawBuying } from "./journal/permit.ts";
import { readLimits } from "./limits.ts";
import { describeStatus, type ExecutorStatus } from "./status.ts";

/**
 * What another process may do with an executor's directory: read it, and stop buying. It never writes the journal. It
 * knows only what the files say: not whether the executor can still write, nor what it could not write down.
 */

/** Null when nothing was ever recorded there. Another process knows only this computer's time. */
export function observeStatus(directory: string, wallNow: number): ExecutorStatus | null {
	const paths = directoryPaths(directory);
	if (!checkPrivateDirectory(paths.root)) return null;
	// Looked at first: a first start makes it after the journal.
	const isCreated = checkPrivateFile(paths.created);
	const journal = readJournal(paths.journal);
	if (!journal) {
		if (isCreated) throw new JournalMissingError();
		return null;
	}
	const ledger = Ledger.replay(journal.entries);
	const limits = readLimits(ledger.network, readTextIfPresent(paths.config));
	return describeStatus({
		ledger,
		permit: readPermit(paths.permit, ledger.permit),
		isJournalUsable: true,
		isStopDurable: null,
		limits,
		now: null,
		wallNow,
	});
}

export type OutsideStop =
	/** No permit was found, or not even a directory. */
	| { kind: "none" }
	| { kind: "stopped" }
	/** The permit is gone, but a power cut could bring it back. */
	| { kind: "at-risk"; error: unknown }
	/** The permit is still there, or that cannot be told: an executor may go on buying. */
	| { kind: "failed"; error: unknown };

function isGone(path: string): boolean {
	try {
		return lstatSync(path, { throwIfNoEntry: false }) === undefined;
	} catch {
		return false;
	}
}

/** Withdraws the permit without looking at anything else first, so that a damaged journal cannot keep buying alive. */
export function stopFromOutside(directory: string): OutsideStop {
	const { root, permit } = directoryPaths(directory);
	try {
		if (!statSync(root, { throwIfNoEntry: false })) return { kind: "none" };
		return { kind: withdrawBuying(permit) ? "stopped" : "none" };
	} catch (error) {
		return { kind: isGone(permit) ? "at-risk" : "failed", error };
	}
}

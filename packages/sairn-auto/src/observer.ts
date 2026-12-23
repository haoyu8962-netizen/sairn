import { lstatSync } from "node:fs";
import { checkPrivateFile, directoryPaths, readTextIfPresent } from "./journal/directory.ts";
import { JournalMissingError, readJournal } from "./journal/journal-file.ts";
import { Ledger } from "./journal/ledger.ts";
import { readPermit, withdrawBuying } from "./journal/permit.ts";
import { readLimits } from "./limits.ts";
import { describeStatus, type ExecutorStatus } from "./status.ts";

/** What another process may do with an executor's directory: read it, and stop buying. It never writes the journal. */

/** Null when nothing was ever recorded there. Another process knows only this computer's time. */
export function observeStatus(directory: string, wallNow: number): ExecutorStatus | null {
	const paths = directoryPaths(directory);
	const journal = readJournal(paths.journal);
	if (!journal) {
		if (checkPrivateFile(paths.lock)) throw new JournalMissingError();
		return null;
	}
	const ledger = Ledger.replay(journal.entries);
	const limits = readLimits(ledger.network, readTextIfPresent(paths.config));
	return describeStatus({
		ledger,
		permit: readPermit(paths.permit),
		isJournalUsable: true,
		limits,
		now: null,
		wallNow,
	});
}

/**
 * Withdraws the permit without looking at anything else first, so that a damaged journal cannot keep buying alive.
 * False when there was no permit to withdraw.
 */
export function stopFromOutside(directory: string): boolean {
	if (!lstatSync(directory, { throwIfNoEntry: false })) return false;
	return withdrawBuying(directoryPaths(directory).permit);
}

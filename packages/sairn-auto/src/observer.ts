import { statSync } from "node:fs";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import {
	checkPrivateDirectory,
	checkPrivateFile,
	directoryPaths,
	isGone,
	readTextIfPresent,
} from "./journal/directory.ts";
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
		isApprovalGone: false,
		isStopDurable: null,
		mayOthersBuy: null,
		limits,
		now: null,
		wallNow,
	});
}

export interface JournalOnDisk {
	network: DraftNetwork;
	/** A buy that was about to be sent, or was sent, and whose outcome the journal does not hold. */
	openBuy: string | null;
}

/** What a stop has to tell of the journal that lies there now; null when there is none or it cannot be read. */
export function journalOnDisk(directory: string): JournalOnDisk | null {
	try {
		const journal = readJournal(directoryPaths(directory).journal);
		if (!journal) return null;
		const { network, unresolved } = Ledger.replay(journal.entries);
		return { network, openBuy: unresolved.find(({ side }) => side === "buy")?.requestId ?? null };
	} catch {
		return null;
	}
}

export type OutsideStop =
	/** No permit was found, or not even a directory. */
	| { kind: "none" }
	| { kind: "stopped" }
	/** The permit is gone, but a power cut could bring it back. */
	| { kind: "at-risk"; error: unknown }
	/** The permit is still there, or that cannot be told: an executor may go on buying. */
	| { kind: "failed"; error: unknown };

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

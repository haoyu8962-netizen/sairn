import { type Stats, statSync } from "node:fs";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import {
	checkPrivateFile,
	createMark,
	type DirectoryPaths,
	isSameFile,
	prepareDirectory,
	syncParents,
} from "./directory.ts";
import { acquireInstanceLock, type InstanceLock } from "./instance-lock.ts";
import { type FileOperations, JournalUnavailableError, JournalWriter } from "./journal-file.ts";
import { Ledger, type OutcomeRecord } from "./ledger.ts";
import { JOURNAL_FORMAT, type JournalRecords, type RecordType } from "./records.ts";

export interface StoreOptions {
	network: DraftNetwork;
	/** This computer's time, for the entries' `at`. */
	now: () => number;
	operations?: FileOperations;
}

/** The journal on disk and what it says, owned by one process at a time. */
export class Store {
	readonly paths: DirectoryPaths;
	readonly ledger: Ledger;
	/** Bytes behind the last complete line that opening removed. */
	readonly repairedBytes: number;
	readonly #directory: Stats;
	readonly #lock: InstanceLock;
	readonly #writer: JournalWriter;

	private constructor(
		paths: DirectoryPaths,
		directory: Stats,
		lock: InstanceLock,
		writer: JournalWriter,
		ledger: Ledger,
	) {
		this.paths = paths;
		this.#directory = directory;
		this.ledger = ledger;
		this.repairedBytes = writer.content.tornBytes;
		this.#lock = lock;
		this.#writer = writer;
	}

	static open(root: string, options: StoreOptions): Store {
		const { network, now, operations } = options;
		const paths = prepareDirectory(root);
		const directory = statSync(paths.root);
		const lock = acquireInstanceLock(paths.lock);
		let writer: JournalWriter | null = null;
		try {
			const genesis: JournalRecords["genesis"] = { format: JOURNAL_FORMAT, network };
			const isCreated = checkPrivateFile(paths.created);
			writer = JournalWriter.open(paths.journal, {
				first: isCreated ? null : { type: "genesis", data: genesis },
				now,
				isOwner: () => lock.isHeld(),
				...(operations ? { operations } : null),
			});
			const ledger = Ledger.replay(writer.content.entries);
			if (ledger.network !== network) {
				throw new JournalUnavailableError(`the journal belongs to ${ledger.network}, not to ${network}`);
			}
			// The lock could otherwise lie in one directory and the journal in another that took its place.
			if (!isSameFile(paths.root, directory)) {
				throw new JournalUnavailableError("the directory was moved or replaced");
			}
			writer.settle();
			if (!isCreated) {
				syncParents(paths.root);
				createMark(paths.created);
			}
			return new Store(paths, directory, lock, writer, ledger);
		} catch (error) {
			try {
				writer?.close();
			} finally {
				lock.release();
			}
			throw error;
		}
	}

	/** Fails when nothing can be recorded any more: the journal has failed before, or is not the one under its path. */
	check(): void {
		this.#writer.check();
	}

	get isUsable(): boolean {
		try {
			this.check();
			return true;
		} catch {
			return false;
		}
	}

	/** Whether what was recorded lies where the next executor looks, also when nothing more can be recorded. */
	get isKept(): boolean {
		return this.#writer.isKept;
	}

	/** False once the directory was moved or replaced: what happens under its path is then not about this journal. */
	isInPlace(): boolean {
		return isSameFile(this.paths.root, this.#directory);
	}

	/** Checks the record, writes it to disk and only then lets it count. Returns the time it was written with. */
	record<Type extends RecordType>(type: Type, data: JournalRecords[Type]): number {
		const apply = this.ledger.prepare({ seq: this.#writer.nextSeq, type, data });
		const entry = this.#writer.append(type, data);
		apply(entry.at);
		return entry.at;
	}

	/**
	 * Lets an outcome count that the journal did not take, for what this process answers from now on. Only once the
	 * journal has failed for good: a line behind the missing one would contradict what the next executor reads.
	 */
	remember({ type, data }: OutcomeRecord): void {
		const at = 0; // An outcome keeps no time.
		this.ledger.prepare({ seq: this.#writer.nextSeq, type, data })(at);
	}

	close(): void {
		try {
			this.#writer.close();
		} finally {
			this.#lock.release();
		}
	}
}

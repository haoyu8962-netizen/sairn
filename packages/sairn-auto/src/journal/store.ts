import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { checkPrivateFile, type DirectoryPaths, prepareDirectory } from "./directory.ts";
import { acquireInstanceLock, type InstanceLock } from "./instance-lock.ts";
import { type FileOperations, JournalMissingError, JournalUnavailableError, JournalWriter } from "./journal-file.ts";
import { Ledger } from "./ledger.ts";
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
	/** Bytes of an unfinished last line that opening removed. */
	readonly repairedBytes: number;
	readonly #lock: InstanceLock;
	readonly #writer: JournalWriter;

	private constructor(paths: DirectoryPaths, lock: InstanceLock, writer: JournalWriter, ledger: Ledger) {
		this.paths = paths;
		this.ledger = ledger;
		this.repairedBytes = writer.content.tornBytes;
		this.#lock = lock;
		this.#writer = writer;
	}

	static open(root: string, options: StoreOptions): Store {
		const { network, now, operations } = options;
		const paths = prepareDirectory(root);
		const lock = acquireInstanceLock(paths.lock);
		let writer: JournalWriter | null = null;
		try {
			if (!lock.isNew && !checkPrivateFile(paths.journal)) throw new JournalMissingError();
			const genesis: JournalRecords["genesis"] = { format: JOURNAL_FORMAT, network };
			writer = JournalWriter.open(paths.journal, {
				first: { type: "genesis", data: genesis },
				now,
				isOwner: () => lock.isHeld(),
				...(operations ? { operations } : null),
			});
			const ledger = Ledger.replay(writer.content.entries);
			if (ledger.network !== network) {
				throw new JournalUnavailableError(`the journal belongs to ${ledger.network}, not to ${network}`);
			}
			writer.repair();
			return new Store(paths, lock, writer, ledger);
		} catch (error) {
			try {
				writer?.close();
			} finally {
				lock.release();
			}
			throw error;
		}
	}

	/** Why nothing can be recorded any more, or null while the journal works. */
	get failure(): JournalUnavailableError | null {
		return this.#writer.failure;
	}

	/** Checks the record, writes it to disk and only then lets it count. */
	record<Type extends RecordType>(type: Type, data: JournalRecords[Type]): void {
		const apply = this.ledger.prepare({ seq: this.#writer.nextSeq, type, data });
		const entry = this.#writer.append(type, data);
		apply(entry.at);
	}

	close(): void {
		try {
			this.#writer.close();
		} finally {
			this.#lock.release();
		}
	}
}

import { type Stats, statSync } from "node:fs";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { type DirectoryPaths, isSameFile, prepareDirectory } from "./directory.ts";
import { acquireInstanceLock, type InstanceLock } from "./instance-lock.ts";
import { type FileOperations, JournalUnavailableError, JournalWriter } from "./journal-file.ts";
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
	readonly #directory: Stats;
	readonly #lock: InstanceLock;
	readonly #writer: JournalWriter;

	private constructor(paths: DirectoryPaths, lock: InstanceLock, writer: JournalWriter, ledger: Ledger) {
		this.paths = paths;
		this.#directory = statSync(paths.root);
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
			const genesis: JournalRecords["genesis"] = { format: JOURNAL_FORMAT, network };
			writer = JournalWriter.open(paths.journal, {
				first: lock.isNew ? { type: "genesis", data: genesis } : null,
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

	close(): void {
		try {
			this.#writer.close();
		} finally {
			this.#lock.release();
		}
	}
}

import { createHash } from "node:crypto";
import {
	closeSync,
	constants,
	fstatSync,
	fsyncSync,
	ftruncateSync,
	linkSync,
	openSync,
	readFileSync,
	rmSync,
	statSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { checkPrivateFile, failureReason, syncDirectory } from "./directory.ts";

export interface JournalEntry {
	/** 1 for the first line; a missing, repeated or moved line breaks the count. */
	seq: number;
	/** This computer's time when it was written. */
	at: number;
	type: string;
	data: unknown;
}

/** The journal cannot be used by this process any more: nothing may be signed until it is opened again. */
export class JournalUnavailableError extends Error {
	constructor(reason: string, options?: ErrorOptions) {
		super(reason, options);
		this.name = "JournalUnavailableError";
	}
}

/** The journal's content contradicts itself. It is never repaired automatically. */
export class JournalDamagedError extends Error {
	readonly line: number;

	constructor(line: number, reason: string) {
		super(`Journal line ${line}: ${reason}`);
		this.name = "JournalDamagedError";
		this.line = line;
	}
}

/** The directory was in use before, but its journal is gone. A new one would forget what was sent and what it cost. */
export class JournalMissingError extends Error {
	constructor() {
		super("The directory was used before, but its journal is missing.");
		this.name = "JournalMissingError";
	}
}

/** The two calls whose failures decide what may be signed; tests make them fail. */
export interface FileOperations {
	write(descriptor: number, bytes: Uint8Array): number;
	sync(descriptor: number): void;
}

const NODE_FILE_OPERATIONS: FileOperations = {
	write: (descriptor, bytes) => writeSync(descriptor, bytes),
	sync: (descriptor) => fsyncSync(descriptor),
};

const NEWLINE = 0x0a;
const LINE_PATTERN = /^\{"hash":"([0-9a-f]{64})","entry":(\{.*\})\}$/s;

function hashOf(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}

function encodeLine(entry: JournalEntry): Uint8Array {
	const text = JSON.stringify(entry);
	return Buffer.from(`{"hash":"${hashOf(text)}","entry":${text}}\n`);
}

export interface JournalContent {
	entries: readonly JournalEntry[];
	/** Bytes up to the end of the last complete line. */
	length: number;
	/** Bytes after it: a write that was cut off and therefore never confirmed to anyone. */
	tornBytes: number;
}

function decodeEntry(line: string, number: number): JournalEntry {
	const match = LINE_PATTERN.exec(line);
	if (!match) throw new JournalDamagedError(number, "not a journal line");
	const [, hash, text] = match;
	if (hashOf(text) !== hash) throw new JournalDamagedError(number, "its hash does not match its content");
	const entry = JSON.parse(text) as JournalEntry;
	if (entry.seq !== number) throw new JournalDamagedError(number, "it does not follow the line before it");
	if (!Number.isSafeInteger(entry.at)) throw new JournalDamagedError(number, "it has no time");
	return entry;
}

/**
 * Where the complete lines end. A power cut can keep the end of the last line and lose its beginning, which then reads
 * as zeros: a line that was synced has none, and no text of this program has.
 */
function lengthOfLines(bytes: Uint8Array): number {
	const length = bytes.lastIndexOf(NEWLINE) + 1;
	const start = length < 2 ? 0 : bytes.lastIndexOf(NEWLINE, length - 2) + 1;
	return bytes.subarray(start, length).includes(0) ? start : length;
}

/** Reads every complete line and checks its hash and its place. */
export function decodeJournal(bytes: Uint8Array): JournalContent {
	const length = lengthOfLines(bytes);
	const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes.subarray(0, length));
	const entries = text
		.split("\n")
		.slice(0, -1)
		.map((line, index) => decodeEntry(line, index + 1));
	if (entries.length === 0) throw new JournalDamagedError(1, "the journal is empty");
	return { entries, length, tornBytes: bytes.length - length };
}

/** Reads the journal without changing it, also while an executor is writing. */
export function readJournal(path: string): JournalContent | null {
	return checkPrivateFile(path) ? decodeJournal(readFileSync(path)) : null;
}

/** A short write is an ordinary return value in Node, not an exception, so the count has to be checked. */
function writeAll(operations: FileOperations, descriptor: number, bytes: Uint8Array): void {
	if (operations.write(descriptor, bytes) !== bytes.length) throw new Error("the disk took only part of the write");
	operations.sync(descriptor);
}

/**
 * Creates the journal with its first entry under a temporary name, so that it exists either whole or not at all. Giving
 * it its own name fails when that name is taken: another journal is never written over.
 */
function createJournal(path: string, type: string, data: unknown, at: number, operations: FileOperations): void {
	const temporary = `${path}.new`;
	rmSync(temporary, { force: true });
	const descriptor = openSync(temporary, "wx", 0o600);
	try {
		writeAll(operations, descriptor, encodeLine({ seq: 1, at, type, data }));
	} finally {
		closeSync(descriptor);
	}
	try {
		linkSync(temporary, path);
	} finally {
		unlinkSync(temporary);
	}
	syncDirectory(dirname(path));
}

export interface OpenJournalOptions {
	/** The first entry of a journal that does not exist yet; null when it has to exist. */
	first: { type: string; data: unknown } | null;
	now: () => number;
	/** Whether this process still is the directory's only writer; asked before every append. */
	isOwner: () => boolean;
	operations?: FileOperations;
}

/**
 * The single writer of a journal. An entry counts only once its line was written and synced; the first write, sync or
 * identity check that fails ends this writer for good, because after a failed sync nobody knows what the disk holds.
 */
export class JournalWriter {
	readonly content: JournalContent;
	readonly #path: string;
	readonly #descriptor: number;
	readonly #operations: FileOperations;
	readonly #now: () => number;
	readonly #isOwner: () => boolean;
	#seq: number;
	#length: number;
	#failure: JournalUnavailableError | null = null;

	private constructor(path: string, descriptor: number, content: JournalContent, options: OpenJournalOptions) {
		this.content = content;
		this.#path = path;
		this.#descriptor = descriptor;
		this.#operations = options.operations ?? NODE_FILE_OPERATIONS;
		this.#now = options.now;
		this.#isOwner = options.isOwner;
		this.#seq = content.entries.length;
		this.#length = content.length;
	}

	/** Opens the journal, or creates it when it may be new; an existing one is not changed. The caller holds the lock. */
	static open(path: string, options: OpenJournalOptions): JournalWriter {
		const { first, now, operations = NODE_FILE_OPERATIONS } = options;
		if (!checkPrivateFile(path)) {
			if (!first) throw new JournalMissingError();
			createJournal(path, first.type, first.data, now(), operations);
		}
		const descriptor = openSync(path, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
		try {
			return new JournalWriter(path, descriptor, decodeJournal(readFileSync(descriptor)), options);
		} catch (error) {
			closeSync(descriptor);
			throw error;
		}
	}

	get nextSeq(): number {
		return this.#seq + 1;
	}

	/** Removes a cut-off last line. Until then nothing can be appended; the caller first makes sure it may write here. */
	repair(): void {
		if (this.content.tornBytes === 0) return;
		ftruncateSync(this.#descriptor, this.#length);
		this.#operations.sync(this.#descriptor);
	}

	/** Fails, and from then on always, when this process no longer writes to the journal that lies under its path. */
	check(): void {
		if (this.#failure) throw this.#failure;
		try {
			this.#checkIdentity();
		} catch (error) {
			throw this.#fail(error);
		}
	}

	append(type: string, data: unknown): JournalEntry {
		this.check();
		const entry: JournalEntry = { seq: this.nextSeq, at: this.#now(), type, data };
		const bytes = encodeLine(entry);
		try {
			writeAll(this.#operations, this.#descriptor, bytes);
		} catch (error) {
			throw this.#fail(error);
		}
		this.#seq = entry.seq;
		this.#length += bytes.length;
		return entry;
	}

	close(): void {
		this.#failure ??= new JournalUnavailableError("the journal was closed");
		closeSync(this.#descriptor);
	}

	#fail(error: unknown): JournalUnavailableError {
		this.#failure = new JournalUnavailableError(failureReason(error), { cause: error });
		return this.#failure;
	}

	/** The path must still name the file this writer opened, and nobody else may have changed its length. */
	#checkIdentity(): void {
		if (!this.#isOwner()) throw new Error("the lock file was removed or replaced");
		const own = fstatSync(this.#descriptor);
		const named = statSync(this.#path, { throwIfNoEntry: false });
		if (named?.ino !== own.ino || named.dev !== own.dev) throw new Error("the journal file was removed or replaced");
		if (own.size !== this.#length) throw new Error("another program changed the journal");
	}
}

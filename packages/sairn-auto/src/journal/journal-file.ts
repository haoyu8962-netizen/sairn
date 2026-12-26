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
	type Stats,
	statSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { checkPrivateFile, failureReason, syncDirectory } from "./directory.ts";
import { MAX_LINE_BYTES, readRest } from "./rest.ts";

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

/** The number comes last: a line that lost its beginning then still tells which one it was. */
function encodeLine({ at, type, data, seq }: JournalEntry): Uint8Array {
	const text = JSON.stringify({ at, type, data, seq });
	const line = Buffer.from(`{"hash":"${hashOf(text)}","entry":${text}}\n`);
	if (line.length > MAX_LINE_BYTES) throw new Error("the entry is too long");
	return line;
}

export interface JournalContent {
	entries: readonly JournalEntry[];
	/** Bytes of the complete lines, the last one's newline included. */
	length: number;
	/** Bytes behind the last complete line, which opening removes: a write that was cut off. */
	tornBytes: number;
	/** The last of the complete lines has no newline yet. */
	lacksNewline: boolean;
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

/** Where the part begins that needs a closer look: behind the last newline, or the last line when zeros are in it. */
function startOfRest(bytes: Buffer): number {
	const length = bytes.lastIndexOf(NEWLINE) + 1;
	if (length < bytes.length) return length;
	const start = bytes.subarray(0, length - 1).lastIndexOf(NEWLINE) + 1;
	return bytes.subarray(start).includes(0) ? start : length;
}

function textOf(bytes: Uint8Array): string {
	return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

/** Reads every complete line and checks its hash and its place. */
function decodeLines(bytes: Uint8Array): JournalEntry[] {
	const lines = textOf(bytes).split("\n").slice(0, -1);
	return lines.map((line, index) => decodeEntry(line, index + 1));
}

/** The entry when the bytes are exactly the line with that number, without its newline. */
function findEntry(bytes: Uint8Array, number: number): JournalEntry | null {
	try {
		return decodeEntry(textOf(bytes), number);
	} catch {
		return null;
	}
}

export function decodeJournal(bytes: Buffer): JournalContent {
	const start = startOfRest(bytes);
	const entries = decodeLines(bytes.subarray(0, start));
	const next = entries.length + 1;
	if (start < bytes.length) {
		const rest = readRest(bytes.subarray(start), start, `,"seq":${next}}}`, (line) => findEntry(line, next));
		if (rest.kind === "damaged") throw new JournalDamagedError(next, "neither a complete line nor an unfinished one");
		if (rest.kind === "unterminated") {
			const end = start + rest.length;
			entries.push(rest.entry);
			return { entries, length: end + 1, tornBytes: bytes.length - end, lacksNewline: true };
		}
	}
	if (entries.length === 0) throw new JournalDamagedError(1, "the journal is empty");
	return { entries, length: start, tornBytes: bytes.length - start, lacksNewline: false };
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
	readonly #file: Stats;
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
		this.#file = fstatSync(descriptor);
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

	/**
	 * Removes a cut-off last line, or gives a complete one the newline it lacks, and syncs the journal in any case: a line
	 * that was read may never have reached the disk, because the process that wrote it was ended or its sync failed.
	 * Until then nothing may be appended or relied on. Fails when the journal no longer has the length it was read with:
	 * another executor, for which the lock file was deleted meanwhile, may have repaired it already and added to it.
	 */
	settle(): void {
		const { length, tornBytes, lacksNewline } = this.content;
		const end = lacksNewline ? length - 1 : length;
		this.#requireSize(end + tornBytes);
		if (tornBytes > 0) ftruncateSync(this.#descriptor, end);
		if (lacksNewline) writeAll(this.#operations, this.#descriptor, Uint8Array.of(NEWLINE));
		else this.#operations.sync(this.#descriptor);
		syncDirectory(dirname(this.#path));
	}

	/** Fails, and from then on always, when this process no longer writes to the journal that lies under its path. */
	check(): void {
		this.#requireSize(this.#length);
	}

	/**
	 * Whether the next writer will find what this one has recorded. That stays true when nothing can be added any more,
	 * and when another writer has taken over and added to it.
	 */
	get isKept(): boolean {
		try {
			return this.#size() >= this.#length;
		} catch {
			return false;
		}
	}

	append(type: string, data: unknown): JournalEntry {
		this.check();
		const entry: JournalEntry = { seq: this.nextSeq, at: this.#now(), type, data };
		try {
			const bytes = encodeLine(entry);
			writeAll(this.#operations, this.#descriptor, bytes);
			this.#length += bytes.length;
		} catch (error) {
			throw this.#fail(error);
		}
		this.#seq = entry.seq;
		return entry;
	}

	close(): void {
		this.#failure ??= new JournalUnavailableError("the journal was closed");
		closeSync(this.#descriptor);
	}

	#requireSize(size: number): void {
		if (this.#failure) throw this.#failure;
		try {
			if (!this.#isOwner()) throw new Error("the lock file was removed or replaced");
			if (this.#size() !== size) throw new Error("another program changed the journal");
		} catch (error) {
			throw this.#fail(error);
		}
	}

	#fail(error: unknown): JournalUnavailableError {
		this.#failure = new JournalUnavailableError(failureReason(error), { cause: error });
		return this.#failure;
	}

	/** The length of the file this writer opened. Fails when the path no longer names it. */
	#size(): number {
		const named = statSync(this.#path, { throwIfNoEntry: false });
		if (named?.ino !== this.#file.ino || named.dev !== this.#file.dev) {
			throw new Error("the journal file was removed or replaced");
		}
		return named.size;
	}
}

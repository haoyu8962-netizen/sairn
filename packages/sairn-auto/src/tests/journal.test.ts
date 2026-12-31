import { createHash } from "node:crypto";
import {
	appendFileSync,
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { directoryPaths, prepareDirectory, readTextIfPresent } from "../journal/directory.ts";
import {
	decodeJournal,
	JournalMissingError,
	JournalUnavailableError,
	JournalWriter,
	type OpenJournalOptions,
	readJournal,
} from "../journal/journal-file.ts";
import { Ledger } from "../journal/ledger.ts";
import { type JournalRecords, type RecordType, readRecord, type SendingRecord } from "../journal/records.ts";
import { Store } from "../journal/store.ts";
import { PORT_REASON } from "../settlement.ts";
import { shortLine } from "../short-line.ts";
import { ACCOUNT, agent, PERMIT, temporaryDirectory, writeAll } from "./harness.ts";

const FIRST = { type: "genesis", data: { format: 1, network: "testnet" } };

function openWriter(change: Partial<OpenJournalOptions> = {}) {
	const { journal } = directoryPaths(temporaryDirectory());
	const writer = JournalWriter.open(journal, { first: FIRST, now: () => 5, isOwner: () => true, ...change });
	return { journal, writer };
}

function line({ seq, ...rest }: { seq: number; [field: string]: unknown }): string {
	const text = JSON.stringify({ ...rest, seq });
	return `{"hash":"${createHash("sha256").update(text).digest("hex")}","entry":${text}}\n`;
}

describe("the journal file", () => {
	it("keeps what was appended, any text included", () => {
		const { journal, writer } = openWriter();
		const reason = 'line\nbreak \u2028\u2029 "quote" \\ 中文 \ud83d\ude80 \ufeff';
		writer.append("stopped", { by: "ai", reason });
		writer.close();
		const content = readJournal(journal);
		expect(content?.entries).toEqual([
			{ seq: 1, at: 5, ...FIRST },
			{ seq: 2, at: 5, type: "stopped", data: { by: "ai", reason } },
		]);
		expect(statSync(journal).mode & 0o777).toBe(0o600);
	});

	it("is null when there is none, and is never created by reading", () => {
		const { journal } = directoryPaths(temporaryDirectory());
		expect(readJournal(journal)).toBeNull();
		expect(readJournal(journal)).toBeNull();
	});

	it("accepts a cut-off last line and refuses everything else that is wrong", () => {
		const good = line({ seq: 1, at: 5, ...FIRST }) + line({ seq: 2, at: 6, type: "x", data: {} });
		const decode = (text: string) => decodeJournal(Buffer.from(text));
		expect(decode(good)).toMatchObject({ tornBytes: 0, length: Buffer.byteLength(good) });
		expect(decode(good.slice(0, -2))).toMatchObject({ entries: [{ seq: 1 }] });
		expect(decode(`${good}{"ha`)).toMatchObject({ tornBytes: 4, entries: [{ seq: 1 }, { seq: 2 }] });
		const [first, second] = good.split("\n");
		expect(() => decode("")).toThrow("line 1");
		expect(() => decode("{}")).toThrow("line 1");
		expect(() => decode('{"ha')).toThrow("line 1: the journal is empty");
		expect(() => decode(`${good}torn`)).toThrow("line 3: neither");
		expect(() => decode(`${good}{"hash":"xyz`)).toThrow("line 3: neither");
		expect(() => decode(`${second}\n`)).toThrow("line 1: it does not follow");
		expect(() => decode(`${first}\n${first}\n`)).toThrow("line 2: it does not follow");
		expect(() => decode(`${first}\n\n${second}\n`)).toThrow("line 2: not a journal line");
		expect(() => decode(good.replace('"at":6', '"at":7'))).toThrow("line 2: its hash");
		expect(() => decode(`${good}{"ha\n`)).toThrow("line 3");
		expect(() => decode(line({ seq: 1, at: "5", ...FIRST }))).toThrow("line 1: it has no time");
	});

	it("is cut off after its last whole line, wherever a write ended; only the newline can be missing", () => {
		const lines = [
			line({ seq: 1, at: 5, ...FIRST }),
			line({ seq: 2, at: 6, type: "x", data: { text: "中文 \ud83d\ude80" } }),
			line({ seq: 3, at: 7, type: "y", data: {} }),
		].map((text) => Buffer.from(text));
		const bytes = Buffer.concat(lines);
		for (let length = 0; length <= bytes.length; length += 1) {
			const whole = [1, 2, 3].filter((count) => Buffer.concat(lines.slice(0, count)).length <= length + 1).length;
			const cut = bytes.subarray(0, length);
			if (whole === 0) expect(() => decodeJournal(cut)).toThrow("line 1");
			else {
				const kept = Buffer.concat(lines.slice(0, whole)).length;
				const lacksNewline = kept === length + 1;
				const tornBytes = lacksNewline ? 0 : length - kept;
				expect(decodeJournal(cut)).toMatchObject({ length: kept, tornBytes, lacksNewline });
				expect(decodeJournal(cut).entries).toHaveLength(whole);
			}
		}
	});

	/** A journal of two entries whose third line begins at `offset`, and that line. */
	function journalWithLastLineAt(offset: number, size = 700): { before: Buffer; last: Buffer } {
		const first = line({ seq: 1, at: 5, ...FIRST });
		const pad = (text: string) => line({ seq: 2, at: 6, type: "x", data: { text } });
		const before = Buffer.from(first + pad("p".repeat(offset - first.length - pad("").length)));
		const last = Buffer.from(line({ seq: 3, at: 7, type: "y", data: { text: "q".repeat(size) } }));
		expect(before).toHaveLength(offset);
		return { before, last };
	}

	it("loses no complete line to one changed byte, whichever it is", () => {
		// The last line begins with the last byte of a sector, or ends with the first one of a sector.
		const { last } = journalWithLastLineAt(1_000);
		for (const offset of [900, 1_023, 2_049 - last.length]) {
			const { before } = journalWithLastLineAt(offset);
			const bytes = Buffer.concat([before, last]);
			for (let index = 0; index < bytes.length; index += 1) {
				for (const value of [0, 10, 120, bytes[index] ^ 1]) {
					if (value === bytes[index]) continue;
					const changed = Buffer.from(bytes);
					changed[index] = value;
					let kept: number | null = null;
					try {
						kept = decodeJournal(changed).entries.length;
					} catch {
						// Refusing to start loses nothing.
					}
					// Only the last newline can be missing: the line before it is kept.
					const lostNewline = [offset, bytes.length - 1, 0, 3];
					if (kept !== null) expect([offset, index, value, kept]).toEqual(lostNewline);
				}
			}
		}
	});

	/** What a reader makes of a journal: the number of its entries and whether the last one lacks its newline. */
	function outcomeOf(bytes: Buffer): string {
		try {
			const { entries, lacksNewline } = decodeJournal(bytes);
			return `${entries.length}${lacksNewline ? " without a newline" : ""}`;
		} catch {
			return "damaged";
		}
	}

	it("takes a last line for one that was cut off when whole sectors of it never reached the disk", () => {
		// The line begins at every place that a sector has.
		for (let offset = 600; offset < 600 + 512; offset += 1) {
			const { before, last } = journalWithLastLineAt(offset, 1_100);
			const bytes = Buffer.concat([before, last]);
			const own: [number, number][] = [];
			for (let start = offset; start < bytes.length; ) {
				const end = Math.min(start + 512 - (start % 512), bytes.length);
				own.push([start, end]);
				start = end;
			}
			for (let lost = 1; lost < 2 ** own.length; lost += 1) {
				const isLost = (index: number) => (lost & (2 ** index)) !== 0;
				const torn = Buffer.from(bytes);
				own.forEach(([start, end], index) => {
					if (isLost(index)) torn.fill(0, start, end);
				});
				// One zero alone cannot be told from one changed byte, except where the last byte should be.
				const isOneByte = ([start, end]: [number, number]) => end - start === 1;
				const isFirstByte = isOneByte(own[0]) && isLost(0) && !isLost(1);
				const isOnlyNewline = isOneByte(own[own.length - 1]) && lost === 2 ** (own.length - 1);
				const expected = isOnlyNewline ? "3 without a newline" : isFirstByte ? "damaged" : "2";
				if (outcomeOf(torn) !== expected) expect([offset, lost, outcomeOf(torn)]).toEqual([offset, lost, expected]);
			}
		}
	});

	it("takes a line that was cut off for one, also when sectors before the cut were lost", () => {
		const { before, last } = journalWithLastLineAt(700, 1_100);
		const torn = Buffer.concat([before, last]).fill(0, 1_024, 1_536);
		for (const length of [1_536, 1_600, torn.length - 1]) {
			const content = { length: 700, tornBytes: length - 700, lacksNewline: false };
			expect(decodeJournal(torn.subarray(0, length))).toMatchObject(content);
		}
	});

	it("takes a line that was cut off for one, also when nothing but the last byte before the cut was lost", () => {
		for (const offset of [700, 1_023, 1_024]) {
			const { before, last } = journalWithLastLineAt(offset, 1_100);
			const bytes = Buffer.concat([before, last]);
			for (const length of [offset + 1, 1_537]) {
				const torn = Buffer.from(bytes.subarray(0, length)).fill(0, length - 1);
				expect(decodeJournal(torn)).toMatchObject({ length: offset, tornBytes: length - offset, lacksNewline: false });
			}
		}
	});

	it("keeps a complete line when only its newline was lost, wherever it was", () => {
		const { last } = journalWithLastLineAt(1_000);
		for (const offset of [2_049 - last.length, 1_000]) {
			const { before } = journalWithLastLineAt(offset);
			const line = Buffer.concat([before, last]).subarray(0, -1);
			const torn = Buffer.concat([line, Buffer.alloc(1)]);
			expect(decodeJournal(torn)).toMatchObject({ length: torn.length, tornBytes: 1, lacksNewline: true });
			expect(decodeJournal(torn).entries).toHaveLength(3);
			// One write leaves no more than one byte behind the line's end.
			for (const more of [2, 9]) expect(outcomeOf(Buffer.concat([line, Buffer.alloc(more)]))).toBe("damaged");
		}
	});

	it("takes zeros for damage when an unfinished line cannot explain them", () => {
		const { before, last } = journalWithLastLineAt(1_000);
		const bytes = Buffer.concat([before, last]);
		const zeroed = (from: number, to: number, source = bytes) => Buffer.from(source).fill(0, from, to);
		// Not from or to the edge of a sector.
		expect(() => decodeJournal(zeroed(1_001, 1_024))).toThrow("line 3: neither");
		expect(() => decodeJournal(zeroed(1_000, 1_023))).toThrow("line 3: neither");
		expect(() => decodeJournal(zeroed(1_100, 1_110))).toThrow("line 3: neither");
		expect(() => decodeJournal(zeroed(1_600, bytes.length))).toThrow("line 3: neither");
		expect(() => decodeJournal(zeroed(1_100, 1_110, zeroed(1_000, 1_024)))).toThrow("line 3: neither");
		// What is there before a lost sector has to be the beginning of a line, up to its last byte.
		expect(decodeJournal(zeroed(1_536, bytes.length))).toMatchObject({ length: 1_000 });
		for (const changed of [1_020, 1_535]) {
			const other = Buffer.from(bytes);
			other[changed] = 0x01;
			expect(() => decodeJournal(zeroed(1_536, bytes.length, other))).toThrow("line 3: neither");
		}
		// A lost sector that holds the end of one line and the beginning of the next: both of them were complete.
		const { before: short, last: next } = journalWithLastLineAt(700);
		expect(() => decodeJournal(zeroed(512, 1_024, Buffer.concat([short, next])))).toThrow("line 2: neither");
		// In a line that has others behind it.
		expect(() => decodeJournal(zeroed(0, 512))).toThrow("line 1");
		// More than one line can be.
		const long = Buffer.concat([before, Buffer.alloc(2_201)]);
		expect(() => decodeJournal(long)).toThrow("line 3: neither");
		expect(decodeJournal(long.subarray(0, -1))).toMatchObject({ length: 1_000, tornBytes: 2_200 });
	});

	it("tells a line that was cut off from several that belong together", () => {
		const { before, last } = journalWithLastLineAt(1_000);
		const next = Buffer.from(line({ seq: 4, at: 8, type: "z", data: {} }));
		const joined = (glue: Uint8Array, end = next) => Buffer.concat([before, last.subarray(0, -1), glue, end]);
		for (const glue of [[], [0], [120], [0, 0]]) {
			expect(() => decodeJournal(joined(Uint8Array.from(glue)))).toThrow("line 3: ");
			expect(() => decodeJournal(joined(Uint8Array.from(glue), next.subarray(0, -1)))).toThrow("line 3: ");
			expect(() => decodeJournal(joined(Uint8Array.from(glue), next.subarray(0, 60)))).toThrow("line 3: ");
		}
		const cut = Buffer.concat([before, last.subarray(0, 300), next.subarray(0, 60)]);
		expect(() => decodeJournal(cut)).toThrow("line 3: neither");
		// The next line begins where a lost sector ends, in which the end of the line before it was.
		const { last: full } = journalWithLastLineAt(1_000, 700 + 1_048 - last.length);
		const lost = Buffer.concat([before, full, next.subarray(0, 60)]).fill(0, 1_536, 2_048);
		expect(lost.subarray(2_048, 2_057).toString()).toBe('{"hash":"');
		expect(() => decodeJournal(lost)).toThrow("line 3: neither");
		expect(decodeJournal(lost.subarray(0, 2_048))).toMatchObject({ length: 1_000 });
		// Sectors are missing in front of the end, which names a later line or is followed by something else.
		const holed = Buffer.from(last).fill(0, 24, 536);
		const kept = (end: string) => Buffer.concat([before, holed.subarray(0, -1), Buffer.from(end)]);
		expect(decodeJournal(kept("\n"))).toMatchObject({ length: 1_000 });
		expect(decodeJournal(kept(""))).toMatchObject({ length: 1_000 });
		expect(() => decodeJournal(kept("x"))).toThrow("line 3: neither");
		expect(() => decodeJournal(kept("x\n"))).toThrow("line 3: neither");
		expect(() => decodeJournal(kept("\0\0"))).toThrow("line 3: neither");
		expect(() => decodeJournal(kept('{"hash":"'))).toThrow("line 3: neither");
		const other = Buffer.from(kept("\n").toString("latin1").replace('"seq":3}}', '"seq":4}}'), "latin1");
		expect(() => decodeJournal(other)).toThrow("line 3: neither");
	});

	it("does not take a changed line that lacks its newline for one that was cut off", () => {
		const { before, last } = journalWithLastLineAt(1_000);
		const changed = Buffer.from(last.subarray(0, -1));
		changed[200] ^= 1;
		expect(() => decodeJournal(Buffer.concat([before, changed]))).toThrow("line 3: neither");
	});

	it("does not take a line whose end was changed for one that was cut off", () => {
		const { before, last } = journalWithLastLineAt(1_000);
		const end = ',"seq":3}}\n';
		const ending = (text: string) =>
			outcomeOf(Buffer.concat([before, last.subarray(0, -end.length), Buffer.from(text)]));
		for (let kept = 0; kept < end.length - 1; kept += 1) {
			expect([kept, ending(end.slice(0, kept))]).toEqual([kept, "2"]);
			expect([kept, ending(`${end.slice(0, kept)}#`)]).toEqual([kept, "damaged"]);
			expect([kept, ending(`${end.slice(0, kept)}#${end.slice(kept + 1, -1)}`)]).toEqual([kept, "damaged"]);
		}
		expect(ending(',"seq":4')).toBe("damaged");
		expect(ending(',"seq":3}xx')).toBe("damaged");
	});

	it("does not take a line for one that was cut off when it goes on as no line can", () => {
		const first = line({ seq: 1, at: 5, ...FIRST });
		const text = 'a\\"\n\u0001é}';
		const data = { by: "person", oid: null, attempt: 12, reason: text };
		const last = line({ seq: 2, at: 6, type: "not-executed", data });
		const texts = ["person", text].map((value) => {
			const written = JSON.stringify(value).slice(1, -1);
			return { start: last.indexOf(`"${written}"`) + 1, written };
		});
		/** Only an open text can go on with anything, and not in the middle of an escape. */
		const isInText = (index: number) =>
			texts.some(({ start, written }) => {
				if (index < start || index > start + written.length) return false;
				return !/\\(?:u[0-9a-f]{0,3})?$/.test(written.slice(0, index - start).replaceAll("\\\\", ""));
			});
		let inText = 0;
		for (let index = 1; index < last.length - 1; index += 1) {
			for (const more of ["#", "####################"]) {
				const changed = Buffer.from(first + last.slice(0, index) + more);
				expect([index, more, outcomeOf(changed)]).toEqual([index, more, isInText(index) ? "1" : "damaged"]);
			}
			if (isInText(index)) inText += 1;
			expect(outcomeOf(Buffer.from(first + last.slice(0, index)))).toBe("1");
		}
		expect(inText).toBe(15);
	});

	it("does not take a line for one that was cut off when its data cannot begin like that", () => {
		const first = line({ seq: 1, at: 5, ...FIRST });
		const withData = (data: string) =>
			outcomeOf(Buffer.from(`${first}{"hash":"${"0".repeat(64)}","entry":{"at":6,"type":"x","data":${data}`));
		for (const data of ["{", '{"a":nul', '{"a":"x","b', '{"a":1,"b":2},"se', '{"a":"\\t']) {
			expect([data, withData(data)]).toEqual([data, "1"]);
		}
		const impossible = ['{"a":"x""', '{"a":1"b', '{"a":1"b":2},"se', '{"a":"\t', '{"a":[', '{"a":{', '{"a":true', "{,"];
		for (const data of impossible) expect([data, withData(data)]).toEqual([data, "damaged"]);
	});

	it.each<[string, (path: string) => void]>([
		["was replaced", (path) => copyAside(path)],
		["was removed", (path) => rmSync(path)],
		["was changed by another program", (path) => appendFileSync(path, "x")],
	])("is not written to once it %s", (_, change) => {
		const { journal, writer } = openWriter();
		change(journal);
		expect(() => writer.append("x", {})).toThrow();
		expect(() => writer.check()).toThrow(JournalUnavailableError);
	});

	function copyAside(path: string): void {
		copyFileSync(path, `${path}.copy`);
		renameSync(`${path}.copy`, path);
	}

	it("takes nothing after a cut-off line before that line is removed", () => {
		const { journal, writer } = openWriter();
		writer.close();
		appendFileSync(journal, '{"hash');
		const options = { first: FIRST, now: () => 5, isOwner: () => true };
		const reopened = JournalWriter.open(journal, options);
		expect(() => reopened.append("x", {})).toThrow("changed the journal");
		reopened.close();
		const syncs: number[] = [];
		const operations = { write: writeAll, sync: (descriptor: number) => syncs.push(descriptor) };
		const repaired = JournalWriter.open(journal, { ...options, operations });
		repaired.settle();
		expect(syncs).toHaveLength(1);
		repaired.append("x", {});
		expect(readJournal(journal)).toMatchObject({ entries: [{ seq: 1 }, { seq: 2, type: "x" }], tornBytes: 0 });
	});

	it.each<[string, (line: Buffer) => Buffer]>([
		["was not written", (line) => line],
		["was lost", (line) => Buffer.concat([line, Buffer.alloc(1)])],
	])("gives a complete last line the newline that %s before anything follows", (_, change) => {
		const { journal, writer } = openWriter();
		// The newline is the first byte of a sector.
		const others = statSync(journal).size + line({ seq: 2, at: 5, type: "x", data: { text: "" } }).length;
		writer.append("x", { text: "x".repeat(1_025 - others) });
		writer.close();
		const bytes = readFileSync(journal);
		writeFileSync(journal, change(bytes.subarray(0, -1)));
		const syncs: number[] = [];
		const operations = { write: writeAll, sync: (descriptor: number) => syncs.push(descriptor) };
		const reopened = JournalWriter.open(journal, { first: FIRST, now: () => 5, isOwner: () => true, operations });
		reopened.settle();
		expect(syncs).toHaveLength(1);
		expect(readFileSync(journal)).toEqual(bytes);
		reopened.append("y", {});
		expect(readJournal(journal)).toMatchObject({ entries: [{ seq: 1 }, { seq: 2 }, { seq: 3, type: "y" }] });
	});

	it("takes no entry that is longer than a line may be", () => {
		const { journal, writer } = openWriter();
		const before = readFileSync(journal);
		const most = 2_200 - Buffer.byteLength(line({ seq: 2, at: 5, type: "x", data: { text: "" } }));
		expect(() => writer.append("x", { text: "x".repeat(most + 1) })).toThrow("too long");
		expect(readFileSync(journal)).toEqual(before);
		const { journal: other, writer: another } = openWriter();
		another.append("x", { text: "x".repeat(most) });
		expect(readFileSync(other)).toHaveLength(before.length + 2_200);
	});

	it("relies on nothing it has read before that was flushed, whoever wrote it", () => {
		const { journal, writer } = openWriter();
		writer.close();
		const options = { first: FIRST, now: () => 5, isOwner: () => true };
		const syncs: number[] = [];
		const operations = { write: writeAll, sync: (descriptor: number) => syncs.push(descriptor) };
		JournalWriter.open(journal, { ...options, operations }).settle();
		expect(syncs).toHaveLength(1);
		const failing = { write: writeAll, sync: () => expect.fail("EIO") };
		expect(() => JournalWriter.open(journal, { ...options, operations: failing }).settle()).toThrow("EIO");
	});

	it("is not repaired once it is not as it was read any more, or the lock is lost", () => {
		const { journal, writer } = openWriter();
		writer.append("x", {});
		writer.close();
		const whole = readFileSync(journal);
		for (const ending of [Buffer.concat([whole, Buffer.from('{"hash')]), whole.subarray(0, -1), whole]) {
			let isOwner = true;
			const read = () => JournalWriter.open(journal, { first: null, now: () => 5, isOwner: () => isOwner });
			writeFileSync(journal, ending);
			const [late, robbed, next] = [read(), read(), read()];
			isOwner = false;
			expect(() => robbed.settle()).toThrow("lock file");
			expect(readFileSync(journal)).toEqual(ending);
			isOwner = true;
			next.settle();
			next.append("y", {});
			const after = readFileSync(journal);
			expect(() => late.settle()).toThrow("another program changed the journal");
			expect(() => late.check()).toThrow(JournalUnavailableError);
			expect(readFileSync(journal)).toEqual(after);
			for (const opened of [late, robbed, next]) opened.close();
		}
	});

	it("is not written to by a process that lost the lock", () => {
		let isOwner = true;
		const { journal, writer } = openWriter({ isOwner: () => isOwner });
		isOwner = false;
		expect(() => writer.append("x", {})).toThrow("lock file");
		expect(readJournal(journal)?.entries).toHaveLength(1);
	});

	it("is closed for good by the first failure, whatever happens later", () => {
		let written = 0;
		const { journal, writer } = openWriter({
			operations: {
				write: (descriptor, bytes) => {
					written += 1;
					return written === 2 ? writeAll(descriptor, bytes.subarray(0, 10)) : writeAll(descriptor, bytes);
				},
				sync: () => undefined,
			},
		});
		expect(() => writer.append("x", {})).toThrow("part of the write");
		expect(() => writer.append("y", {})).toThrow("part of the write");
		expect(written).toBe(2);
		expect(readJournal(journal)).toMatchObject({ tornBytes: 10 });
	});

	it("does not exist when creating it failed", () => {
		const { journal } = directoryPaths(temporaryDirectory());
		const operations = { write: () => 3, sync: () => undefined };
		const options = { first: FIRST, now: () => 5, isOwner: () => true };
		expect(() => JournalWriter.open(journal, { ...options, operations })).toThrow();
		expect(readJournal(journal)).toBeNull();
		JournalWriter.open(journal, options).close();
		expect(readJournal(journal)?.entries).toHaveLength(1);
	});
});

describe("the directory", () => {
	it("is created for its owner only", () => {
		const root = `${temporaryDirectory()}/a/b`;
		prepareDirectory(root);
		expect(statSync(root).mode & 0o777).toBe(0o700);
	});

	it("refuses to use one that others can open, a link or a file", () => {
		const root = temporaryDirectory();
		chmodSync(root, 0o755);
		expect(() => prepareDirectory(root)).toThrow("other users");
		chmodSync(root, 0o700);
		symlinkSync(root, `${root}/link`);
		expect(() => prepareDirectory(`${root}/link`)).toThrow("not a plain directory");
	});

	it("refuses one that belongs to someone else", () => {
		const root = temporaryDirectory();
		const own = process.getuid?.() ?? 0;
		const getuid = vi.spyOn(process, "getuid").mockReturnValue(own + 1);
		expect(() => prepareDirectory(root)).toThrow("owned by another user");
		getuid.mockRestore();
		prepareDirectory(root);
	});

	it("refuses to read files that others can open or that are links", () => {
		const root = temporaryDirectory();
		writeFileSync(`${root}/open`, "x", { mode: 0o644 });
		writeFileSync(`${root}/own`, "x", { mode: 0o600 });
		symlinkSync(`${root}/own`, `${root}/link`);
		mkdirSync(`${root}/folder`, { mode: 0o700 });
		expect(readTextIfPresent(`${root}/own`)).toBe("x");
		expect(readTextIfPresent(`${root}/none`)).toBeNull();
		expect(() => readTextIfPresent(`${root}/open`)).toThrow("other users");
		expect(() => readTextIfPresent(`${root}/link`)).toThrow("not a plain file");
		expect(() => readTextIfPresent(`${root}/folder`)).toThrow("not a plain file");
	});
});

describe("the store", () => {
	it("belongs to one network", () => {
		const root = temporaryDirectory();
		Store.open(root, { network: "testnet", now: () => 5 }).close();
		expect(() => Store.open(root, { network: "mainnet", now: () => 5 })).toThrow("belongs to testnet");
		Store.open(root, { network: "testnet", now: () => 5 }).close();
	});

	it("opens and reads only a journal that is private", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		Store.open(root, { network: "testnet", now: () => 5 }).close();
		chmodSync(journal, 0o644);
		expect(() => Store.open(root, { network: "testnet", now: () => 5 })).toThrow("other users");
		expect(() => readJournal(journal)).toThrow("other users");
	});

	it("starts anew only in a directory that was never used", () => {
		const root = temporaryDirectory();
		const { journal, created, lock } = directoryPaths(root);
		const open = () => Store.open(root, { network: "testnet", now: () => 5 }).close();
		// Another process that starts at the same moment, or one that was cut off right after its start.
		writeFileSync(lock, "", { mode: 0o600 });
		open();
		rmSync(journal);
		expect(open).toThrow(JournalMissingError);
		expect(open).toThrow(JournalMissingError);
		expect(readJournal(journal)).toBeNull();
		rmSync(created);
		open();
		rmSync(created);
		open();
		expect(existsSync(created)).toBe(true);
	});

	it("does not touch a journal of a newer version", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		const text = `${line({ seq: 1, at: 5, type: "genesis", data: { format: 2, network: "testnet" } })}{"hash`;
		writeFileSync(journal, text, { mode: 0o600 });
		expect(() => Store.open(root, { network: "testnet", now: () => 5 })).toThrow("newer");
		expect(readFileSync(journal, "utf8")).toBe(text);
	});

	it("keeps no file open after a start that was refused", () => {
		const root = temporaryDirectory();
		const { journal } = directoryPaths(root);
		const options = { network: "testnet", now: () => 5 } as const;
		const operations = {
			write: writeAll,
			sync: () => {
				throw new Error("full");
			},
		};
		Store.open(root, options).close();
		const whole = readFileSync(journal);
		const before = readdirSync("/dev/fd").length;
		for (let round = 0; round < 20; round += 1) {
			expect(() => Store.open(root, { ...options, network: "mainnet" })).toThrow("belongs to testnet");
			expect(() => Store.open(root, { ...options, operations })).toThrow("full");
			writeFileSync(journal, "x\n");
			expect(() => Store.open(root, options)).toThrow("line 1");
			writeFileSync(journal, whole);
		}
		expect(readdirSync("/dev/fd").length - before).toBeLessThan(10);
	});

	it("never writes an entry that its own ledger would refuse", () => {
		const root = temporaryDirectory();
		const store = Store.open(root, { network: "testnet", now: () => 5 });
		expect(() => store.record("stopped", { by: "ai", reason: "" })).toThrow("without an authorization");
		store.close();
		expect(readJournal(directoryPaths(root).journal)?.entries).toHaveLength(1);
	});
});

const SENDING: SendingRecord = {
	requestId: "x",
	digest: "0".repeat(64),
	cloid: `0x53410200${"0".repeat(24)}`,
	attempt: 1,
	market: "spot:BTC/USDC",
	assetId: 11054,
	coin: "@1054",
	sizeDecimals: 5,
	side: "buy",
	size: "0.001",
	limitPrice: "95950",
	notional: "95.95",
	mark: "95000",
	book: "95000",
	sentAt: 1,
	expiresAfter: 2,
};
const OTHER: SendingRecord = { ...SENDING, requestId: "y", cloid: `0x53410200${"1".repeat(24)}` };
const KEY = { cloid: SENDING.cloid, attempt: 1 };
const FILL = { oid: 1, filledSize: "0.001", averagePrice: "95000" };

type Step = { [Type in RecordType]: [Type, JournalRecords[Type]] }[RecordType];

const GENESIS: Step = ["genesis", { format: 1, network: "testnet" }];
const AUTHORIZED: Step = [
	"authorized",
	{ account: ACCOUNT, agent: agent(1), validUntil: 9, authorizedAt: 1, permit: PERMIT },
];
const START: Step[] = [GENESIS, AUTHORIZED];

function replay(...steps: Step[]): Ledger {
	return Ledger.replay(steps.map(([type, data], index) => ({ seq: index + 1, at: index, type, data })));
}

/** Text that takes the most room there is: every character becomes six. */
const LONG_TEXT = shortLine("\ud800".repeat(1_000));
const LONG_AMOUNT = `${"9".repeat(41)}.${"9".repeat(63)}`;
const LONG_KEY = { cloid: SENDING.cloid, attempt: Number.MAX_SAFE_INTEGER };

const LONGEST: { [Type in RecordType]: JournalRecords[Type] } = {
	genesis: { format: Number.MAX_SAFE_INTEGER, network: "testnet" },
	authorized: {
		account: ACCOUNT,
		agent: agent(1),
		validUntil: Number.MAX_SAFE_INTEGER,
		authorizedAt: Number.MAX_SAFE_INTEGER,
		permit: PERMIT,
	},
	shortened: { validUntil: Number.MAX_SAFE_INTEGER },
	stopped: { by: "executor", reason: LONG_TEXT },
	"other-trades": {
		evidence: "1".repeat(64),
		count: Number.MAX_SAFE_INTEGER,
		coin: "x".repeat(64),
		side: "sell",
		size: LONG_AMOUNT,
		price: LONG_AMOUNT,
		time: Number.MAX_SAFE_INTEGER,
	},
	"trades-accepted": { through: Number.MAX_SAFE_INTEGER },
	sending: {
		...SENDING,
		...LONG_KEY,
		requestId: "x".repeat(64),
		market: "x".repeat(64),
		coin: "x".repeat(64),
		size: LONG_AMOUNT,
		limitPrice: LONG_AMOUNT,
		notional: LONG_AMOUNT,
		mark: LONG_AMOUNT,
		book: LONG_AMOUNT,
		sentAt: Number.MAX_SAFE_INTEGER,
		expiresAfter: Number.MAX_SAFE_INTEGER,
	},
	"not-sent": { ...LONG_KEY, reason: `${PORT_REASON}${LONG_TEXT}` },
	executed: {
		...LONG_KEY,
		by: "response",
		oid: Number.MAX_SAFE_INTEGER,
		filledSize: LONG_AMOUNT,
		averagePrice: LONG_AMOUNT,
	},
	rejected: { ...LONG_KEY, by: "response", reason: LONG_TEXT },
	unknown: { ...LONG_KEY, reason: LONG_TEXT },
	"not-executed": { ...LONG_KEY, by: "person", reason: LONG_TEXT },
};

describe("a record of every type", () => {
	const at = Number.MAX_SAFE_INTEGER;
	const first = Buffer.from(line({ seq: 1, at: 5, ...FIRST }));

	it.each(Object.entries(LONGEST))("fits into a line at its longest: %s", (type, data) => {
		expect(readRecord(type, data)).not.toBeNull();
		const { journal, writer } = openWriter({ now: () => at });
		writer.append(type, data);
		expect(readJournal(journal)?.entries).toHaveLength(2);
	});

	it.each(Object.entries(LONGEST))("is taken for unfinished wherever it was cut off: %s", (type, long) => {
		const texts = { requestId: '"}\\', market: "}}", coin: '{"', reason: '\\"},"seq":2}}中' };
		const data = Object.fromEntries(
			Object.entries(long).map(([name, value]) => [name, name in texts ? texts[name as keyof typeof texts] : value]),
		);
		expect(readRecord(type, data)).not.toBeNull();
		const last = Buffer.from(line({ seq: 2, at, type, data }));
		for (let length = 1; length < last.length - 1; length += 1) {
			const cut = Buffer.concat([first, last.subarray(0, length)]);
			expect(decodeJournal(cut)).toMatchObject({ length: first.length, tornBytes: length });
		}
	});
});

describe("replaying the journal", () => {
	it("reads old reviews, requires a distinct snapshot for a repeated timestamp and rejects malformed evidence", () => {
		const row = { ...LONGEST["other-trades"], time: 4 };
		const old = { count: row.count, coin: row.coin, side: row.side, size: row.size, price: row.price, time: row.time };
		const first: Step[] = [...START, ["other-trades", old], ["trades-accepted", { through: old.time }]];
		expect(replay(...first).otherTrades).toBeNull();
		expect(() => replay(...first, ["other-trades", old])).toThrow();
		expect(readRecord("other-trades", { ...old, evidence: "broken" })).toBeNull();
		expect(readRecord("other-trades", { ...old, extra: 1 })).toBeNull();
		const known: Step[] = [...first, ["other-trades", row], ["trades-accepted", { through: row.time }]];
		expect(replay(...known).otherTrades).toBeNull();
		expect(() => replay(...known, ["other-trades", row])).toThrow();
		expect(replay(...known, ["other-trades", { ...row, evidence: "0".repeat(64) }]).otherTrades).toEqual(old);
	});

	it("allows exactly the outcomes that can follow each other", () => {
		const outcomes: Step[] = [
			["not-sent", { ...KEY, reason: "" }],
			["executed", { ...KEY, by: "response", ...FILL }],
			["rejected", { ...KEY, by: "response", reason: "" }],
			["unknown", { ...KEY, reason: "" }],
			["not-executed", { ...KEY, by: "person", reason: "" }],
		];
		const allowed = (...before: Step[]) =>
			outcomes
				.filter((outcome) => {
					try {
						replay(...START, ["sending", SENDING], ...before, outcome);
						return true;
					} catch {
						return false;
					}
				})
				.map(([type]) => type);
		expect(allowed()).toEqual(["not-sent", "executed", "rejected", "unknown"]);
		expect(allowed(["unknown", { ...KEY, reason: "" }])).toEqual(["executed", "rejected", "not-executed"]);
		for (const final of outcomes.filter(([type]) => type !== "unknown" && type !== "not-executed")) {
			expect(allowed(final)).toEqual([]);
		}
	});

	it.each<[string, Step[]]>([
		["no genesis", [AUTHORIZED]],
		["a second genesis", [GENESIS, GENESIS]],
		["an order before an authorization", [GENESIS, ["sending", SENDING]]],
		["a stop before an authorization", [GENESIS, ["stopped", { by: "ai", reason: "" }]]],
		["an agent used twice", [...START, AUTHORIZED]],
		[
			"another account",
			[
				...START,
				["authorized", { account: agent(5), agent: agent(2), validUntil: 9, authorizedAt: 1, permit: PERMIT }],
			],
		],
		["an order sent twice", [...START, ["sending", SENDING], ["sending", { ...SENDING, attempt: 2 }]]],
		["an attempt out of order", [...START, ["sending", { ...SENDING, attempt: 2 }]]],
		[
			"one order ID for two requests",
			[...START, ["sending", SENDING], ["sending", { ...OTHER, cloid: SENDING.cloid }]],
		],
		[
			"an outcome of another order",
			[...START, ["sending", SENDING], ["unknown", { ...KEY, cloid: OTHER.cloid, reason: "" }]],
		],
		[
			"an outcome of another attempt",
			[...START, ["sending", SENDING], ["unknown", { ...KEY, attempt: 2, reason: "" }]],
		],
		[
			"a changed request after an attempt that was not sent",
			[
				...START,
				["sending", SENDING],
				["not-sent", { ...KEY, reason: "" }],
				["sending", { ...SENDING, attempt: 2, digest: "1".repeat(64) }],
			],
		],
	])("refuses %s", (_, steps) => {
		expect(() => replay(...steps)).toThrow("Journal line");
	});

	it.each<[string, object]>([
		["an unknown field", { ...SENDING, extra: 1 }],
		["a missing field", { ...SENDING, mark: undefined }],
		["another side", { ...SENDING, side: "long" }],
		["an amount that is not positive", { ...SENDING, size: "0" }],
		["an amount with a sign", { ...SENDING, size: "+1" }],
		["an amount with an exponent", { ...SENDING, size: "1e3" }],
		["an amount with a space", { ...SENDING, size: "1 " }],
		["an amount with a needless zero", { ...SENDING, size: "1.50" }],
		["an amount with a leading zero", { ...SENDING, size: "01" }],
		["an order ID of another tool", { ...SENDING, cloid: `0x53410100${"0".repeat(24)}` }],
		["a time that is not whole", { ...SENDING, sentAt: 1.5 }],
	])("refuses an order with %s", (_, data) => {
		expect(() => replay(...START, ["sending", data as SendingRecord])).toThrow("malformed record");
	});

	it("keeps the time an order was written down", () => {
		const { orders } = replay(...START, ["sending", SENDING]);
		expect(orders).toMatchObject([{ sentAt: 1, recordedAt: 2 }]);
	});

	it("takes an earlier end of the authorization, never a later one", () => {
		const shortened = (validUntil: number): Step => ["shortened", { validUntil }];
		expect(replay(...START, shortened(8), shortened(7)).authorization).toEqual({
			account: ACCOUNT,
			agent: agent(1),
			validUntil: 7,
			authorizedAt: 1,
		});
		expect(() => replay(...START, shortened(9))).toThrow("line 3: an end that is not earlier");
		expect(() => replay(...START, shortened(8), shortened(9))).toThrow("line 4: an end that is not earlier");
		expect(() => replay(GENESIS, shortened(8))).toThrow("without an authorization");
		const renewed: Step = [
			"authorized",
			{ account: ACCOUNT, agent: agent(2), validUntil: 20, authorizedAt: 1, permit: PERMIT },
		];
		expect(replay(...START, shortened(8), renewed).authorization?.validUntil).toBe(20);
	});

	it("refuses a type it does not know", () => {
		for (const type of ["paused", "toString", "constructor"]) {
			expect(() => replay(...START, [type, {}] as unknown as Step)).toThrow("malformed record");
		}
	});
});

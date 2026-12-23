import { createHash } from "node:crypto";
import {
	appendFileSync,
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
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
import type { JournalRecords, RecordType, SendingRecord } from "../journal/records.ts";
import { Store } from "../journal/store.ts";
import { ACCOUNT, agent, PERMIT, temporaryDirectory, writeAll } from "./harness.ts";

const FIRST = { type: "genesis", data: { format: 1, network: "testnet" } };

function openWriter(change: Partial<OpenJournalOptions> = {}) {
	const { journal } = directoryPaths(temporaryDirectory());
	const writer = JournalWriter.open(journal, { first: FIRST, now: () => 5, isOwner: () => true, ...change });
	return { journal, writer };
}

function line(entry: object): string {
	const text = JSON.stringify(entry);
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
		expect(decode(good.slice(0, -1))).toMatchObject({ entries: [{ seq: 1 }] });
		expect(decode(`${good}{"ha`)).toMatchObject({ tornBytes: 4, entries: [{ seq: 1 }, { seq: 2 }] });
		const [first, second] = good.split("\n");
		expect(() => decode("")).toThrow("line 1");
		expect(() => decode("{}")).toThrow("line 1");
		expect(() => decode(`${second}\n`)).toThrow("line 1: it does not follow");
		expect(() => decode(`${first}\n${first}\n`)).toThrow("line 2: it does not follow");
		expect(() => decode(`${first}\n\n${second}\n`)).toThrow("line 2: not a journal line");
		expect(() => decode(good.replace('"at":6', '"at":7'))).toThrow("line 2: its hash");
		expect(() => decode(`${good}{"ha\n`)).toThrow("line 3");
		expect(() => decode(line({ seq: 1, at: "5", ...FIRST }))).toThrow("line 1: it has no time");
	});

	it("is either whole or cut off after a whole line, wherever a write ended", () => {
		const lines = [
			line({ seq: 1, at: 5, ...FIRST }),
			line({ seq: 2, at: 6, type: "x", data: { text: "中文 \ud83d\ude80" } }),
			line({ seq: 3, at: 7, type: "y", data: {} }),
		].map((text) => Buffer.from(text));
		const bytes = Buffer.concat(lines);
		for (let length = 0; length <= bytes.length; length += 1) {
			const whole = [1, 2, 3].filter((count) => Buffer.concat(lines.slice(0, count)).length <= length).length;
			const cut = bytes.subarray(0, length);
			if (whole === 0) expect(() => decodeJournal(cut)).toThrow("line 1");
			else {
				const kept = Buffer.concat(lines.slice(0, whole)).length;
				expect(decodeJournal(cut)).toMatchObject({ length: kept, tornBytes: length - kept });
				expect(decodeJournal(cut).entries).toHaveLength(whole);
			}
		}
	});

	it("takes a last line whose beginning never reached the disk for one that was cut off", () => {
		const { journal, writer } = openWriter();
		writer.append("x", {});
		writer.close();
		const bytes = readFileSync(journal);
		const kept = bytes.indexOf(10) + 1;
		for (const hole of [1, 40, bytes.length - kept - 1]) {
			const torn = Buffer.from(bytes);
			torn.fill(0, kept, kept + hole);
			expect(decodeJournal(torn)).toMatchObject({
				length: kept,
				tornBytes: bytes.length - kept,
				entries: [{ seq: 1 }],
			});
		}
		const zeros = Buffer.concat([bytes, Buffer.alloc(9)]);
		expect(decodeJournal(zeros)).toMatchObject({
			length: bytes.length,
			tornBytes: 9,
			entries: [{ seq: 1 }, { seq: 2 }],
		});
		const damaged = Buffer.from(bytes);
		damaged.fill(0, 0, 40);
		expect(() => decodeJournal(damaged)).toThrow("line 1");
		expect(() => decodeJournal(damaged.subarray(0, kept))).toThrow("the journal is empty");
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
		const repaired = JournalWriter.open(journal, options);
		repaired.repair();
		repaired.append("x", {});
		expect(readJournal(journal)).toMatchObject({ entries: [{ seq: 1 }, { seq: 2, type: "x" }], tornBytes: 0 });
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
		const text = `${line({ seq: 1, at: 5, type: "genesis", data: { format: 2, network: "testnet" } })}{"cut`;
		writeFileSync(journal, text, { mode: 0o600 });
		expect(() => Store.open(root, { network: "testnet", now: () => 5 })).toThrow("newer");
		expect(readFileSync(journal, "utf8")).toBe(text);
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
const AUTHORIZED: Step = ["authorized", { account: ACCOUNT, agent: agent(1), validUntil: 9, permit: PERMIT }];
const START: Step[] = [GENESIS, AUTHORIZED];

function replay(...steps: Step[]): Ledger {
	return Ledger.replay(steps.map(([type, data], index) => ({ seq: index + 1, at: index, type, data })));
}

describe("replaying the journal", () => {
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
			[...START, ["authorized", { account: agent(5), agent: agent(2), validUntil: 9, permit: PERMIT }]],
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
		});
		expect(() => replay(...START, shortened(9))).toThrow("line 3: an end that is not earlier");
		expect(() => replay(...START, shortened(8), shortened(9))).toThrow("line 4: an end that is not earlier");
		expect(() => replay(GENESIS, shortened(8))).toThrow("without an authorization");
		const renewed: Step = ["authorized", { account: ACCOUNT, agent: agent(2), validUntil: 20, permit: PERMIT }];
		expect(replay(...START, shortened(8), renewed).authorization?.validUntil).toBe(20);
	});

	it("refuses a type it does not know", () => {
		for (const type of ["paused", "toString", "constructor"]) {
			expect(() => replay(...START, [type, {}] as unknown as Step)).toThrow("malformed record");
		}
	});
});

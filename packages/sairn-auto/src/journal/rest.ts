/**
 * Tells what lies behind a journal's last complete line. A line counts once it was synced, so what one interrupted write
 * can leave behind is an unfinished line that never counted; everything else is damage. A last line that another program
 * cut short, or changed from inside a text, a number or a name on so that the rest still reads like that, looks the same
 * as an interrupted write and cannot be told from one. Behind a lost sector only the line's end is checked.
 */

/** No line is longer, so a longer rest holds more than one. The longest record there is takes about 2,030. */
export const MAX_LINE_BYTES = 2_200;

/** A disk writes at least this much at once: a power cut loses whole pieces of this size, which then read as zeros. */
const SECTOR_BYTES = 512;
const NEWLINE = 0x0a;
const LINE_START = '{"hash":"';

/** The patterns of one part of a line: of the whole part, and of what is there of it when it is not whole. */
interface Part {
	whole: string;
	start: string;
}

function fixed(text: string): Part {
	const characters = Array.from(text, (character) => character.replace(/[{}]/, "\\$&"));
	return {
		whole: characters.join(""),
		start: characters.reduceRight((rest, character) => `(?:${character}${rest})?`, ""),
	};
}

function sequence(...parts: Part[]): Part {
	return {
		whole: parts.map(({ whole }) => whole).join(""),
		start: parts.reduceRight((rest, { whole, start }) => `(?:${whole}${rest}|${start})`, ""),
	};
}

const HASH: Part = { whole: "[0-9a-f]{64}", start: "[0-9a-f]{0,63}" };
const NUMBER: Part = { whole: "\\d+", start: "" };
const TYPE: Part = { whole: "[a-z-]+", start: "" };
const FIELD: Part = { whole: "[a-zA-Z]+", start: "" };
const CHARACTERS = String.raw`(?:[^"\\\x00-\x1f]|\\(?:["\\bfnrt]|u[0-9a-f]{4}))*`;
const TEXT: Part = {
	whole: `"${CHARACTERS}"`,
	start: String.raw`(?:"${CHARACTERS}(?:\\(?:u[0-9a-f]{0,3})?)?)?`,
};
const NULL = fixed("null");
/** What the records hold: no objects, no lists and no other values. */
const VALUE: Part = {
	whole: `(?:${TEXT.whole}|${NUMBER.whole}|${NULL.whole})`,
	start: `(?:${TEXT.start}|${NULL.start})`,
};
const MEMBER = sequence(fixed('"'), FIELD, fixed('":'), VALUE);
const MEMBERS: Part = {
	whole: `(?:${MEMBER.whole}(?:,${MEMBER.whole})*)?`,
	start: `(?:${MEMBER.whole},)*${MEMBER.start}`,
};
const LINE_UP_TO_NUMBER = sequence(
	fixed(LINE_START),
	HASH,
	fixed('","entry":{"at":'),
	NUMBER,
	fixed(',"type":"'),
	TYPE,
	fixed('","data":{'),
	MEMBERS,
	fixed("}"),
);
const LINE_UP_TO_NUMBER_PATTERN = new RegExp(`^${LINE_UP_TO_NUMBER.whole}`);
const LINE_UP_TO_NUMBER_START_PATTERN = new RegExp(`^${LINE_UP_TO_NUMBER.start}$`);

export type Rest<Entry> =
	/** One line that was not written completely; nobody was told that it counts. */
	| { kind: "unfinished" }
	/** A complete line of this many bytes that lacks only its newline. */
	| { kind: "unterminated"; entry: Entry; length: number }
	| { kind: "damaged" };

/** Whether a line can begin like this. What follows its data is known: the number that belongs there. */
function isLineStart(text: string, lineEnd: string): boolean {
	const upToNumber = LINE_UP_TO_NUMBER_PATTERN.exec(text)?.[0];
	if (upToNumber === undefined) return LINE_UP_TO_NUMBER_START_PATTERN.test(text);
	return lineEnd.startsWith(text.slice(upToNumber.length));
}

/**
 * Whether every zero can come from a sector that was never written. A single one with something behind it looks like a
 * changed byte.
 */
function hasOnlyLostSectors(line: Uint8Array, offset: number): boolean {
	const isBoundary = (index: number) => (offset + index) % SECTOR_BYTES === 0;
	let start = line.indexOf(0);
	while (start !== -1) {
		let end = start;
		while (line[end] === 0) end += 1;
		const isLast = end === line.length;
		const isWhole = (start === 0 || isBoundary(start)) && (isLast || isBoundary(end));
		if (!isWhole || (end - start === 1 && !isLast)) return false;
		start = line.indexOf(0, end);
	}
	return true;
}

/** Whether it is one line of which something is missing. A line whose end is there and that lacks nothing was changed. */
function isUnfinished(line: Buffer, offset: number, lineEnd: string): boolean {
	const zero = line.indexOf(0);
	const start = line.subarray(0, zero === -1 ? line.length : zero).toString("latin1");
	if (line.length > MAX_LINE_BYTES || line.indexOf(LINE_START, 1) !== -1 || !isLineStart(start, lineEnd)) return false;
	const end = line.indexOf(lineEnd);
	if (zero === -1) return end === -1;
	if (!hasOnlyLostSectors(line, offset)) return false;
	const last = line.subarray(line.lastIndexOf(0) + 1).toString("latin1");
	if (line.at(-1) === NEWLINE) return last.endsWith(`${lineEnd}\n`) || `${lineEnd}\n`.endsWith(last);
	return end === -1 || line.length === end + lineEnd.length;
}

/**
 * Reads what lies behind the last complete line; a newline can only be its last byte, and only when zeros are in it.
 * `offset` is where it begins in the file and `lineEnd` how the line that belongs there ends, up to its newline. A line
 * names its number last, so that its end alone tells it from a later one.
 */
export function readRest<Entry>(
	rest: Buffer,
	offset: number,
	lineEnd: string,
	readLine: (line: Uint8Array) => Entry | null,
): Rest<Entry> {
	const end = rest.indexOf(lineEnd);
	const length = end + lineEnd.length;
	const isNewlineLost = end !== -1 && rest.length === length + 1 && rest[length] === 0;
	const line = isNewlineLost ? rest.subarray(0, length) : rest;
	const entry = end === -1 ? null : readLine(rest.subarray(0, length));
	if (!entry) return { kind: isUnfinished(line, offset, lineEnd) ? "unfinished" : "damaged" };
	return line.length === length ? { kind: "unterminated", entry, length } : { kind: "damaged" };
}

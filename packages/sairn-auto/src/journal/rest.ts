/**
 * Tells what lies behind a journal's last complete line. A line counts once it was synced, so nothing is given up that
 * could have counted: only what one interrupted write can leave behind is an unfinished line, the rest is damage.
 */

/** No line is longer, so a longer rest holds more than one. */
export const MAX_LINE_BYTES = 4_096;

/** A disk writes at least this much at once: a power cut loses whole pieces of this size, which then read as zeros. */
const SECTOR_BYTES = 512;
const NEWLINE = 0x0a;
const LINE_START = '{"hash":"';
const LINE_START_PATTERN = /^\{"hash":"[0-9a-f]{64}","entry":\{/;
const LINE_START_EXAMPLE = `${LINE_START}${"0".repeat(64)}","entry":{`;

export type Rest<Entry> =
	/** One line that was not written completely; nobody was told that it counts. */
	| { kind: "unfinished" }
	/** A complete line of this many bytes that lacks only its newline. */
	| { kind: "unterminated"; entry: Entry; length: number }
	| { kind: "damaged" };

/** Whether every zero can come from a sector that was never written. A single one looks like a changed byte. */
function hasOnlyLostSectors(rest: Uint8Array, offset: number): boolean {
	const isBoundary = (index: number) => (offset + index) % SECTOR_BYTES === 0;
	let start = rest.indexOf(0);
	while (start !== -1) {
		let end = start;
		while (rest[end] === 0) end += 1;
		const isWhole = (start === 0 || isBoundary(start)) && (end === rest.length || isBoundary(end));
		if (!isWhole || end - start === 1) return false;
		start = rest.indexOf(0, end);
	}
	return true;
}

/** Whether it is one line of which something is missing. A line whose end is there and that lacks nothing was changed. */
function isUnfinished(rest: Buffer, offset: number, lineEnd: string, end: number): boolean {
	const zero = rest.indexOf(0);
	const start = rest.subarray(0, zero === -1 ? rest.length : zero).toString("latin1");
	if (rest.length > MAX_LINE_BYTES || rest.indexOf(LINE_START, 1) !== -1) return false;
	if (!LINE_START_PATTERN.test(start + LINE_START_EXAMPLE.slice(start.length))) return false;
	if (zero === -1) return end === -1;
	if (!hasOnlyLostSectors(rest, offset)) return false;
	const last = rest.subarray(rest.lastIndexOf(0) + 1).toString("latin1");
	if (rest.at(-1) === NEWLINE) return last.endsWith(`${lineEnd}\n`) || `${lineEnd}\n`.endsWith(last);
	return end === -1 || rest.length === end + lineEnd.length;
}

/**
 * Reads what lies behind the last complete line; a newline can only be its last byte, and only when zeros are in it.
 * `offset` is where it begins in the file and `lineEnd` how the line that belongs there ends, up to its newline. A line names its number last, so that its
 * end alone tells it from a later one.
 */
export function readRest<Entry>(
	rest: Buffer,
	offset: number,
	lineEnd: string,
	readLine: (line: Uint8Array) => Entry | null,
): Rest<Entry> {
	const end = rest.indexOf(lineEnd);
	const length = end + lineEnd.length;
	const entry = end === -1 ? null : readLine(rest.subarray(0, length));
	if (!entry) return { kind: isUnfinished(rest, offset, lineEnd, end) ? "unfinished" : "damaged" };
	const isNewlineLost = rest.length === length + 1 && rest[length] === 0 && (offset + length) % SECTOR_BYTES === 0;
	return rest.length === length || isNewlineLost ? { kind: "unterminated", entry, length } : { kind: "damaged" };
}

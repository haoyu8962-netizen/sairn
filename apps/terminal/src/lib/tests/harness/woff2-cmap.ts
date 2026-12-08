import { brotliDecompressSync } from "node:zlib";

/**
 * Reads the character map of a WOFF2 font file, enough to answer which glyph a code point maps to.
 * It checks the header lengths, the table directory (UIntBase128 values, transform versions) and
 * the cmap subtable it uses (format 4 or 12, its declared length, and glyph IDs against
 * `maxp.numGlyphs`). Anything it does not support or that does not add up throws instead of guessing.
 */
const KNOWN_TAGS = [
	"cmap",
	"head",
	"hhea",
	"hmtx",
	"maxp",
	"name",
	"OS/2",
	"post",
	"cvt ",
	"fpgm",
	"glyf",
	"loca",
	"prep",
	"CFF ",
	"VORG",
	"EBDT",
	"EBLC",
	"gasp",
	"hdmx",
	"kern",
	"LTSH",
	"PCLT",
	"VDMX",
	"vhea",
	"vmtx",
	"BASE",
	"GDEF",
	"GPOS",
	"GSUB",
	"EBSC",
	"JSTF",
	"MATH",
	"CBDT",
	"CBLC",
	"COLR",
	"CPAL",
	"SVG ",
	"sbix",
	"acnt",
	"avar",
	"bdat",
	"bloc",
	"bsln",
	"cvar",
	"fdsc",
	"feat",
	"fmtx",
	"fvar",
	"gvar",
	"hsty",
	"just",
	"lcar",
	"mort",
	"morx",
	"opbd",
	"prop",
	"trak",
	"Zapf",
	"Silf",
	"Glat",
	"Gloc",
	"Feat",
	"Sill",
];

const MAX_UINT32 = 0xffffffff;

export interface Woff2TableEntry {
	tag: string;
	/** Byte offset of the entry's flags byte in the file. */
	flagsOffset: number;
	transformVersion: number;
	streamOffset: number;
	length: number;
}

export function readBase128(bytes: Uint8Array, start: number): { value: number; next: number } {
	let value = 0;
	for (let index = 0; index < 5; index += 1) {
		const byte = bytes[start + index];
		if (byte === undefined) throw new Error("WOFF2 directory ends inside a UIntBase128");
		if (index === 0 && byte === 0x80) throw new Error("WOFF2 UIntBase128 has a leading zero");
		value = value * 128 + (byte & 0x7f);
		if (value > MAX_UINT32) throw new Error("WOFF2 UIntBase128 overflows 32 bits");
		if ((byte & 0x80) === 0) return { value, next: start + index + 1 };
	}
	throw new Error("WOFF2 UIntBase128 is longer than five bytes");
}

/** Reads the WOFF2 header and table directory and returns the decompressed table stream. */
export function readWoff2Tables(file: Uint8Array): {
	tables: Woff2TableEntry[];
	stream: Uint8Array;
	directoryEnd: number;
} {
	if (file.byteLength < 48) throw new Error("WOFF2 file is shorter than its header");
	const header = new DataView(file.buffer, file.byteOffset, file.byteLength);
	if (header.getUint32(0) !== 0x774f4632) throw new Error("not a WOFF2 file");
	if (header.getUint32(4) === 0x74746366) throw new Error("WOFF2 font collections are not supported");
	if (header.getUint32(8) !== file.byteLength) throw new Error("WOFF2 header length does not match the file");
	const numTables = header.getUint16(12);
	if (numTables === 0) throw new Error("WOFF2 file has no tables");
	const compressedLength = header.getUint32(20);
	let cursor = 48;
	let streamOffset = 0;
	const tables: Woff2TableEntry[] = [];
	for (let table = 0; table < numTables; table += 1) {
		const flagsOffset = cursor;
		const flags = file[cursor];
		if (flags === undefined) throw new Error("WOFF2 directory is truncated");
		cursor += 1;
		let tag = KNOWN_TAGS[flags & 0x3f];
		if ((flags & 0x3f) === 0x3f) {
			if (cursor + 4 > file.byteLength) throw new Error("WOFF2 directory is truncated");
			tag = String.fromCharCode(...file.subarray(cursor, cursor + 4));
			cursor += 4;
		}
		if (tag === undefined) throw new Error(`WOFF2 table index ${flags & 0x3f} is unknown`);
		const transformVersion = flags >> 6;
		const isGlyphTable = tag === "glyf" || tag === "loca";
		if (isGlyphTable && transformVersion !== 0 && transformVersion !== 3) {
			throw new Error(`WOFF2 ${tag} uses reserved transform version ${transformVersion}`);
		}
		if (!isGlyphTable && transformVersion > 1) {
			throw new Error(`WOFF2 ${tag} uses reserved transform version ${transformVersion}`);
		}
		if (tag !== "hmtx" && !isGlyphTable && transformVersion === 1) {
			throw new Error(`WOFF2 ${tag} has no defined transform`);
		}
		const original = readBase128(file, cursor);
		cursor = original.next;
		const transformed = isGlyphTable ? transformVersion === 0 : transformVersion === 1;
		let length = original.value;
		if (transformed) {
			const transformLength = readBase128(file, cursor);
			cursor = transformLength.next;
			length = transformLength.value;
		}
		tables.push({ tag, flagsOffset, transformVersion, streamOffset, length });
		streamOffset += length;
	}
	if (cursor + compressedLength > file.byteLength) throw new Error("WOFF2 compressed data runs past the file");
	const stream = new Uint8Array(brotliDecompressSync(file.subarray(cursor, cursor + compressedLength)));
	if (stream.byteLength !== streamOffset) throw new Error("WOFF2 table data does not match its directory");
	return { tables, stream, directoryEnd: cursor };
}

function tableView(stream: Uint8Array, tables: Woff2TableEntry[], tag: string): DataView {
	const entry = tables.find((table) => table.tag === tag);
	if (!entry) throw new Error(`the font has no ${tag} table`);
	if (tag === "cmap" && entry.transformVersion !== 0) throw new Error("a transformed cmap is not valid WOFF2");
	return new DataView(stream.buffer, stream.byteOffset + entry.streamOffset, entry.length);
}

function format4Lookup(view: DataView, start: number, numGlyphs: number): (codePoint: number) => number {
	if (start + 14 > view.byteLength) throw new Error("cmap format 4 header runs past the table");
	const length = view.getUint16(start + 2);
	const segments = view.getUint16(start + 6) / 2;
	if (!Number.isInteger(segments) || segments === 0) throw new Error("cmap format 4 has an odd segment count");
	if (length < 16 + segments * 8) throw new Error("cmap format 4 is shorter than its segment arrays");
	if (start + length > view.byteLength) throw new Error("cmap format 4 runs past the table");
	const ends = start + 14;
	const starts = ends + segments * 2 + 2;
	const deltas = starts + segments * 2;
	const rangeOffsets = deltas + segments * 2;
	const checked = (glyph: number) => {
		if (glyph >= numGlyphs) throw new Error(`cmap format 4 maps to glyph ${glyph} of ${numGlyphs}`);
		return glyph;
	};
	return (codePoint) => {
		if (codePoint > 0xffff) return 0;
		for (let segment = 0; segment < segments; segment += 1) {
			if (codePoint > view.getUint16(ends + segment * 2)) continue;
			const first = view.getUint16(starts + segment * 2);
			if (codePoint < first) return 0;
			const delta = view.getInt16(deltas + segment * 2);
			const rangeOffsetAt = rangeOffsets + segment * 2;
			const rangeOffset = view.getUint16(rangeOffsetAt);
			if (rangeOffset === 0) return checked((codePoint + delta) & 0xffff);
			const glyphAt = rangeOffsetAt + rangeOffset + (codePoint - first) * 2;
			if (glyphAt + 2 > start + length) throw new Error("cmap format 4 glyph index runs past the subtable");
			const glyph = view.getUint16(glyphAt);
			return glyph === 0 ? 0 : checked((glyph + delta) & 0xffff);
		}
		return 0;
	};
}

function format12Lookup(view: DataView, start: number, numGlyphs: number): (codePoint: number) => number {
	if (start + 16 > view.byteLength) throw new Error("cmap format 12 header runs past the table");
	const length = view.getUint32(start + 4);
	const groups = view.getUint32(start + 12);
	if (length < 16 + groups * 12 || start + length > view.byteLength) {
		throw new Error("cmap format 12 length does not hold its groups");
	}
	for (let group = 0; group < groups; group += 1) {
		const at = start + 16 + group * 12;
		const first = view.getUint32(at);
		const last = view.getUint32(at + 4);
		if (first > last || last > 0x10ffff) throw new Error("cmap format 12 has an invalid group");
		if (view.getUint32(at + 8) + (last - first) >= numGlyphs) {
			throw new Error(`cmap format 12 maps past glyph ${numGlyphs - 1}`);
		}
	}
	return (codePoint) => {
		for (let group = 0; group < groups; group += 1) {
			const at = start + 16 + group * 12;
			const first = view.getUint32(at);
			const last = view.getUint32(at + 4);
			if (codePoint >= first && codePoint <= last) return view.getUint32(at + 8) + codePoint - first;
		}
		return 0;
	};
}

/** Returns the glyph lookup of a raw cmap table, given the font's glyph count. */
export function readCmapTable(view: DataView, numGlyphs: number): (codePoint: number) => number {
	if (view.byteLength < 4 || view.getUint16(0) !== 0) throw new Error("unsupported cmap version");
	const records = view.getUint16(2);
	if (4 + records * 8 > view.byteLength) throw new Error("cmap encoding records run past the table");
	const subtables = new Map<string, number>();
	for (let record = 0; record < records; record += 1) {
		const at = 4 + record * 8;
		subtables.set(`${view.getUint16(at)}/${view.getUint16(at + 2)}`, view.getUint32(at + 4));
	}
	for (const key of ["3/10", "0/4", "3/1", "0/3"]) {
		const offset = subtables.get(key);
		if (offset === undefined) continue;
		if (offset + 2 > view.byteLength) throw new Error("cmap subtable offset runs past the table");
		const format = view.getUint16(offset);
		if (format === 12) return format12Lookup(view, offset, numGlyphs);
		if (format === 4) return format4Lookup(view, offset, numGlyphs);
		throw new Error(`unsupported cmap subtable format ${format}`);
	}
	throw new Error("the cmap has no Unicode subtable of format 4 or 12");
}

/** Returns the glyph ID a WOFF2 font maps each code point to; 0 means .notdef (no glyph). */
export function readWoff2GlyphIds(file: Uint8Array): (codePoint: number) => number {
	const { tables, stream } = readWoff2Tables(file);
	const maxp = tableView(stream, tables, "maxp");
	if (maxp.byteLength < 6) throw new Error("maxp table is too short");
	return readCmapTable(tableView(stream, tables, "cmap"), maxp.getUint16(4));
}

/** Returns a predicate that is true when the font maps the code point to a glyph other than .notdef. */
export function readWoff2GlyphCoverage(file: Uint8Array): (codePoint: number) => boolean {
	const glyphIds = readWoff2GlyphIds(file);
	return (codePoint) => glyphIds(codePoint) !== 0;
}

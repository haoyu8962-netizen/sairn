import { brotliDecompressSync } from "node:zlib";

/**
 * Reads the character map of a WOFF2 font file, enough to answer which code points have a glyph.
 * It follows the WOFF2 table directory and the cmap subtables of format 4 and 12; anything else
 * (another signature, a font collection, a missing or unknown cmap) throws instead of guessing.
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

function readBase128(bytes: Uint8Array, start: number): { value: number; next: number } {
	let value = 0;
	for (let index = 0; index < 5; index += 1) {
		const byte = bytes[start + index];
		if (byte === undefined) throw new Error("WOFF2 directory ends inside a UIntBase128");
		if (index === 0 && byte === 0x80) throw new Error("WOFF2 UIntBase128 has a leading zero");
		value = value * 128 + (byte & 0x7f);
		if ((byte & 0x80) === 0) return { value, next: start + index + 1 };
	}
	throw new Error("WOFF2 UIntBase128 is longer than five bytes");
}

function findCmap(file: Uint8Array): DataView {
	const header = new DataView(file.buffer, file.byteOffset, file.byteLength);
	if (header.getUint32(0) !== 0x774f4632) throw new Error("not a WOFF2 file");
	if (header.getUint32(4) === 0x74746366) throw new Error("WOFF2 font collections are not supported");
	const numTables = header.getUint16(12);
	const compressedLength = header.getUint32(20);
	let cursor = 48;
	let streamOffset = 0;
	let cmap: { offset: number; length: number } | null = null;
	for (let table = 0; table < numTables; table += 1) {
		const flags = file[cursor];
		if (flags === undefined) throw new Error("WOFF2 directory is truncated");
		cursor += 1;
		let tag = KNOWN_TAGS[flags & 0x3f];
		if ((flags & 0x3f) === 0x3f) {
			tag = String.fromCharCode(...file.subarray(cursor, cursor + 4));
			cursor += 4;
		}
		if (tag === undefined) throw new Error(`WOFF2 table index ${flags & 0x3f} is unknown`);
		const version = flags >> 6;
		const original = readBase128(file, cursor);
		cursor = original.next;
		const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
		let length = original.value;
		if (transformed) {
			const transformLength = readBase128(file, cursor);
			cursor = transformLength.next;
			length = transformLength.value;
		}
		if (tag === "cmap") {
			if (transformed) throw new Error("a transformed cmap is not valid WOFF2");
			cmap = { offset: streamOffset, length };
		}
		streamOffset += length;
	}
	if (!cmap) throw new Error("the font has no cmap table");
	const stream = brotliDecompressSync(file.subarray(cursor, cursor + compressedLength));
	if (stream.byteLength < streamOffset) throw new Error("WOFF2 table data is shorter than its directory");
	return new DataView(stream.buffer, stream.byteOffset + cmap.offset, cmap.length);
}

function format4Lookup(view: DataView, start: number): (codePoint: number) => number {
	const segments = view.getUint16(start + 6) / 2;
	const ends = start + 14;
	const starts = ends + segments * 2 + 2;
	const deltas = starts + segments * 2;
	const rangeOffsets = deltas + segments * 2;
	return (codePoint) => {
		if (codePoint > 0xffff) return 0;
		for (let segment = 0; segment < segments; segment += 1) {
			if (codePoint > view.getUint16(ends + segment * 2)) continue;
			const first = view.getUint16(starts + segment * 2);
			if (codePoint < first) return 0;
			const delta = view.getInt16(deltas + segment * 2);
			const rangeOffsetAt = rangeOffsets + segment * 2;
			const rangeOffset = view.getUint16(rangeOffsetAt);
			if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
			const glyph = view.getUint16(rangeOffsetAt + rangeOffset + (codePoint - first) * 2);
			return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
		}
		return 0;
	};
}

function format12Lookup(view: DataView, start: number): (codePoint: number) => number {
	const groups = view.getUint32(start + 12);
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

/** Returns a predicate that is true when the font maps the code point to a glyph other than .notdef. */
export function readWoff2GlyphCoverage(file: Uint8Array): (codePoint: number) => boolean {
	const view = findCmap(file);
	const records = view.getUint16(2);
	const subtables = new Map<string, number>();
	for (let record = 0; record < records; record += 1) {
		const at = 4 + record * 8;
		subtables.set(`${view.getUint16(at)}/${view.getUint16(at + 2)}`, view.getUint32(at + 4));
	}
	for (const key of ["3/10", "0/4", "3/1", "0/3"]) {
		const offset = subtables.get(key);
		if (offset === undefined) continue;
		const format = view.getUint16(offset);
		if (format === 12) {
			const lookup = format12Lookup(view, offset);
			return (codePoint) => lookup(codePoint) !== 0;
		}
		if (format === 4) {
			const lookup = format4Lookup(view, offset);
			return (codePoint) => lookup(codePoint) !== 0;
		}
	}
	throw new Error("the cmap has no Unicode subtable of format 4 or 12");
}

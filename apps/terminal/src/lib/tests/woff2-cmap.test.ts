import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
	readCmapTable,
	readWoff2GlyphCoverage,
	readWoff2GlyphIds,
	readWoff2Tables,
} from "@/lib/tests/harness/woff2-cmap";

const requireFromTerminal = createRequire(resolve(__dirname, "../../../package.json"));
const LATIN = new Uint8Array(
	readFileSync(
		requireFromTerminal.resolve("@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2"),
	),
);

/** Glyph IDs of the Latin subset, read independently with fontkitten on 2026-12-07 (270 glyphs). */
const KNOWN_GLYPHS: Record<number, number> = {
	32: 262,
	33: 89,
	44: 74,
	46: 71,
	48: 55,
	49: 56,
	50: 57,
	51: 58,
	52: 59,
	53: 60,
	54: 61,
	55: 62,
	56: 63,
	57: 64,
	160: 263,
	161: 88,
};
const MISSING = [0x2007, 0x200e, 0x202f, 0x2030, 0x2066, 0x2069];

function patched(edit: (bytes: Uint8Array, view: DataView) => void): Uint8Array {
	const copy = new Uint8Array(LATIN);
	edit(copy, new DataView(copy.buffer));
	return copy;
}

function format4(
	segments: { start: number; end: number; delta: number; rangeOffset?: number }[],
	declaredLength?: number,
): DataView {
	const all = [...segments, { start: 0xffff, end: 0xffff, delta: 1 }];
	const subtableLength = 16 + all.length * 8;
	const view = new DataView(new ArrayBuffer(12 + subtableLength));
	view.setUint16(2, 1);
	view.setUint16(4, 3);
	view.setUint16(6, 1);
	view.setUint32(8, 12);
	const base = 12;
	view.setUint16(base, 4);
	view.setUint16(base + 2, declaredLength ?? subtableLength);
	view.setUint16(base + 6, all.length * 2);
	for (const [index, segment] of all.entries()) {
		view.setUint16(base + 14 + index * 2, segment.end);
		view.setUint16(base + 16 + all.length * 2 + index * 2, segment.start);
		view.setInt16(base + 16 + all.length * 4 + index * 2, segment.delta);
		view.setUint16(base + 16 + all.length * 6 + index * 2, "rangeOffset" in segment ? (segment.rangeOffset ?? 0) : 0);
	}
	return view;
}

function format12(groups: { start: number; end: number; glyph: number }[]): DataView {
	const view = new DataView(new ArrayBuffer(12 + 16 + groups.length * 12));
	view.setUint16(2, 1);
	view.setUint16(4, 3);
	view.setUint16(6, 10);
	view.setUint32(8, 12);
	view.setUint16(12, 12);
	view.setUint32(16, 16 + groups.length * 12);
	view.setUint32(24, groups.length);
	for (const [index, group] of groups.entries()) {
		view.setUint32(28 + index * 12, group.start);
		view.setUint32(32 + index * 12, group.end);
		view.setUint32(36 + index * 12, group.glyph);
	}
	return view;
}

describe("WOFF2 cmap reader", () => {
	it("maps the Latin subset's separators and digits to their known glyphs and leaves the missing ones unmapped", () => {
		const glyphIds = readWoff2GlyphIds(LATIN);
		for (const [codePoint, glyph] of Object.entries(KNOWN_GLYPHS)) {
			expect(glyphIds(Number(codePoint)), `U+${Number(codePoint).toString(16)}`).toBe(glyph);
		}
		const covered = readWoff2GlyphCoverage(LATIN);
		for (const codePoint of MISSING) expect(covered(codePoint), `U+${codePoint.toString(16)}`).toBe(false);
	});

	/**
	 * A WOFF2 file of exactly one table: header, one directory entry and a Brotli stream of the declared length.
	 * Its parsing reaches no other table, so an error can only come from this entry.
	 */
	function singleTableWoff2(flags: number, tableLength: number): Uint8Array {
		const directory = [flags, tableLength];
		const stream = new Uint8Array(brotliCompressSync(new Uint8Array(tableLength)));
		const file = new Uint8Array(48 + directory.length + stream.byteLength);
		const view = new DataView(file.buffer);
		view.setUint32(0, 0x774f4632);
		view.setUint32(4, 0x00010000);
		view.setUint32(8, file.byteLength);
		view.setUint16(12, 1);
		view.setUint32(20, stream.byteLength);
		file.set(directory, 48);
		file.set(stream, 48 + directory.length);
		return file;
	}

	it("reads a well-formed single-table file, so the single-table samples below fail only on their entry", () => {
		const { tables, stream } = readWoff2Tables(singleTableWoff2(1, 4));
		expect(tables.map((table) => [table.tag, table.transformVersion, table.length])).toEqual([["head", 0, 4]]);
		expect(stream.byteLength).toBe(4);
	});

	it("refuses a header length that is not the file length", () => {
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(8, LATIN.byteLength + 1)))).toThrow(
			/^WOFF2 header length does not match the file$/u,
		);
	});

	it("refuses compressed data that runs past the file", () => {
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(20, LATIN.byteLength)))).toThrow(
			/^WOFF2 compressed data runs past the file$/u,
		);
	});

	it("refuses another signature", () => {
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(0, 0x774f4646)))).toThrow(/^not a WOFF2 file$/u);
	});

	it("refuses a file shorter than its header", () => {
		expect(() => readWoff2Tables(LATIN.subarray(0, 40))).toThrow(/^WOFF2 file is shorter than its header$/u);
	});

	it("refuses a UIntBase128 that overflows 32 bits", () => {
		expect(() => readWoff2Tables(patched((bytes) => bytes.set([0x90, 0x80, 0x80, 0x80, 0x00], 49)))).toThrow(
			/^WOFF2 UIntBase128 overflows 32 bits$/u,
		);
	});

	it("refuses the reserved glyf transform versions 1 and 2", () => {
		for (const version of [1, 2]) {
			expect(() => readWoff2Tables(singleTableWoff2((version << 6) | 10, 4)), `glyf ${version}`).toThrow(
				new RegExp(`^WOFF2 glyf uses reserved transform version ${version}$`, "u"),
			);
		}
	});

	it("refuses the reserved loca transform version 2 in a file whose only table is loca", () => {
		expect(() => readWoff2Tables(singleTableWoff2((2 << 6) | 11, 4))).toThrow(
			/^WOFF2 loca uses reserved transform version 2$/u,
		);
	});

	it("refuses a reserved version on a table that is not glyf or loca", () => {
		expect(() => readWoff2Tables(singleTableWoff2((2 << 6) | 1, 4))).toThrow(
			/^WOFF2 head uses reserved transform version 2$/u,
		);
	});

	it("refuses transform version 1 on a table that has no defined transform", () => {
		expect(() => readWoff2Tables(singleTableWoff2((1 << 6) | 1, 4))).toThrow(/^WOFF2 head has no defined transform$/u);
	});

	it("refuses a decompressed stream one byte shorter than its directory", () => {
		const header = new DataView(LATIN.buffer, LATIN.byteOffset, LATIN.byteLength);
		const { directoryEnd } = readWoff2Tables(LATIN);
		const compressed = LATIN.subarray(directoryEnd, directoryEnd + header.getUint32(20));
		const stream = new Uint8Array(brotliDecompressSync(compressed));
		const shortStream = new Uint8Array(brotliCompressSync(stream.subarray(0, stream.byteLength - 1)));
		const rebuilt = new Uint8Array(directoryEnd + shortStream.byteLength);
		rebuilt.set(LATIN.subarray(0, directoryEnd));
		rebuilt.set(shortStream, directoryEnd);
		const rebuiltHeader = new DataView(rebuilt.buffer);
		rebuiltHeader.setUint32(8, rebuilt.byteLength);
		rebuiltHeader.setUint32(20, shortStream.byteLength);
		expect(() => readWoff2Tables(rebuilt)).toThrow(/^WOFF2 table data does not match its directory$/u);
		const declaredLonger = singleTableWoff2(1, 4);
		declaredLonger[49] = 5;
		expect(() => readWoff2Tables(declaredLonger)).toThrow(/^WOFF2 table data does not match its directory$/u);
	});

	it("reads format 4 and 12 subtables", () => {
		const lookup4 = readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }]), 100);
		expect(lookup4(0x30)).toBe(0x30 + 25);
		expect(lookup4(0x2f)).toBe(0);
		const lookup12 = readCmapTable(format12([{ start: 0x1f600, end: 0x1f602, glyph: 7 }]), 10);
		expect(lookup12(0x1f601)).toBe(8);
		expect(lookup12(0x1f603)).toBe(0);
	});

	it("refuses a format 4 subtable shorter than its segment arrays", () => {
		expect(() => readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }], 20), 100)).toThrow(
			/^cmap format 4 is shorter than its segment arrays$/u,
		);
	});

	it("refuses a format 4 glyph past maxp", () => {
		expect(() => readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }]), 60)(0x39)).toThrow(
			/^cmap format 4 maps to glyph 82 of 60$/u,
		);
	});

	it("refuses a format 4 glyph index that runs past the subtable", () => {
		const beyondSubtable = format4([{ start: 0x30, end: 0x39, delta: 0, rangeOffset: 400 }]);
		expect(() => readCmapTable(beyondSubtable, 100)(0x31)).toThrow(
			/^cmap format 4 glyph index runs past the subtable$/u,
		);
	});

	it("refuses a format 12 group past maxp", () => {
		expect(() => readCmapTable(format12([{ start: 0x41, end: 0x5a, glyph: 5 }]), 20)).toThrow(
			/^cmap format 12 maps past glyph 19$/u,
		);
	});

	it("refuses a reversed format 12 group and one beyond 10FFFF", () => {
		expect(() => readCmapTable(format12([{ start: 0x5a, end: 0x41, glyph: 1 }]), 200)).toThrow(
			/^cmap format 12 has an invalid group$/u,
		);
		expect(() => readCmapTable(format12([{ start: 0x10fffe, end: 0x110000, glyph: 1 }]), 10)).toThrow(
			/^cmap format 12 has an invalid group$/u,
		);
	});

	it("refuses a format 12 length that does not hold its groups", () => {
		const shortFormat12 = format12([{ start: 0x41, end: 0x42, glyph: 1 }]);
		shortFormat12.setUint32(16, 20);
		expect(() => readCmapTable(shortFormat12, 10)).toThrow(/^cmap format 12 length does not hold its groups$/u);
	});
});

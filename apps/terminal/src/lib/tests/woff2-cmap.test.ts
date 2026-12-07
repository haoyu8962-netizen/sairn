import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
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

	it("refuses a file whose header length, compressed length or directory does not add up", () => {
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(8, LATIN.byteLength + 1)))).toThrow(
			/header length/u,
		);
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(20, LATIN.byteLength)))).toThrow(/past the file/u);
		expect(() => readWoff2Tables(patched((_, view) => view.setUint32(0, 0x774f4646)))).toThrow(/not a WOFF2/u);
		expect(() => readWoff2Tables(LATIN.subarray(0, 40))).toThrow(/shorter than its header/u);
	});

	it("refuses an overflowing UIntBase128 and reserved transform versions", () => {
		expect(() => readWoff2Tables(patched((bytes) => bytes.set([0x90, 0x80, 0x80, 0x80, 0x00], 49)))).toThrow(
			/overflows/u,
		);
		const { tables } = readWoff2Tables(LATIN);
		const glyf = tables.find((table) => table.tag === "glyf");
		const head = tables.find((table) => table.tag === "head");
		if (!glyf || !head) throw new Error("the Latin subset has no glyf or head table");
		for (const version of [1, 2]) {
			const file = patched((bytes) => {
				bytes[glyf.flagsOffset] = (version << 6) | 10;
			});
			expect(() => readWoff2Tables(file), `glyf version ${version}`).toThrow(/reserved transform/u);
		}
		expect(() =>
			readWoff2Tables(
				patched((bytes) => {
					bytes[head.flagsOffset] = (1 << 6) | 1;
				}),
			),
		).toThrow(/no defined transform/u);
	});

	it("reads format 4 and 12 subtables and refuses short lengths and glyph IDs past maxp", () => {
		const lookup4 = readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }]), 100);
		expect(lookup4(0x30)).toBe(0x30 + 25);
		expect(lookup4(0x2f)).toBe(0);
		expect(() => readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }], 20), 100)).toThrow(/shorter/u);
		expect(() => readCmapTable(format4([{ start: 0x30, end: 0x39, delta: 25 }]), 60)(0x39)).toThrow(/glyph/u);
		const lookup12 = readCmapTable(format12([{ start: 0x1f600, end: 0x1f602, glyph: 7 }]), 10);
		expect(lookup12(0x1f601)).toBe(8);
		expect(lookup12(0x1f603)).toBe(0);
		expect(() => readCmapTable(format12([{ start: 0x41, end: 0x5a, glyph: 5 }]), 20)).toThrow(/past glyph/u);
		expect(() => readCmapTable(format12([{ start: 0x5a, end: 0x41, glyph: 1 }]), 200)).toThrow(/invalid group/u);
	});

	it("refuses a table stream that does not match its directory and subtables that run past their bounds", async () => {
		const { brotliCompressSync, brotliDecompressSync } = await import("node:zlib");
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
		expect(() => readWoff2Tables(rebuilt)).toThrow(/does not match its directory/u);

		const { tables } = readWoff2Tables(LATIN);
		const loca = tables.find((table) => table.tag === "loca");
		const head = tables.find((table) => table.tag === "head");
		if (!loca || !head) throw new Error("the Latin subset has no loca or head table");
		expect(() =>
			readWoff2Tables(
				patched((bytes) => {
					bytes[loca.flagsOffset] = (2 << 6) | 11;
				}),
			),
		).toThrow(/reserved transform/u);
		expect(() =>
			readWoff2Tables(
				patched((bytes) => {
					bytes[head.flagsOffset] = (2 << 6) | 1;
				}),
			),
		).toThrow(/reserved transform/u);

		const beyondSubtable = format4([{ start: 0x30, end: 0x39, delta: 0, rangeOffset: 400 }]);
		expect(() => readCmapTable(beyondSubtable, 100)(0x31)).toThrow(/past the subtable/u);
		const shortFormat12 = format12([{ start: 0x41, end: 0x42, glyph: 1 }]);
		shortFormat12.setUint32(16, 20);
		expect(() => readCmapTable(shortFormat12, 10)).toThrow(/length does not hold/u);
		expect(() => readCmapTable(format12([{ start: 0x10fffe, end: 0x110000, glyph: 1 }]), 10)).toThrow(/invalid group/u);
	});
});

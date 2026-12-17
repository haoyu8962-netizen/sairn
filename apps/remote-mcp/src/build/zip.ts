import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipEntry {
	name: string;
	bytes: Uint8Array;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
/** 1980-01-01 00:00, so the same files always give the same archive. */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const DOS_TIME = 0;
const UTF8_FLAG = 0x0800;

/** A deterministic, deflated archive of the given files, in the given order. */
export function writeZip(entries: readonly ZipEntry[]): Uint8Array {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = Buffer.from(entry.name, "utf8");
		const data = deflateRawSync(entry.bytes, { level: 9 });
		const checksum = crc32(entry.bytes);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(LOCAL_HEADER, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(UTF8_FLAG, 6);
		local.writeUInt16LE(8, 8);
		local.writeUInt16LE(DOS_TIME, 10);
		local.writeUInt16LE(DOS_DATE, 12);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(data.byteLength, 18);
		local.writeUInt32LE(entry.bytes.byteLength, 22);
		local.writeUInt16LE(name.byteLength, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, name, data);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(CENTRAL_HEADER, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(UTF8_FLAG, 8);
		central.writeUInt16LE(8, 10);
		central.writeUInt16LE(DOS_TIME, 12);
		central.writeUInt16LE(DOS_DATE, 14);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(data.byteLength, 20);
		central.writeUInt32LE(entry.bytes.byteLength, 24);
		central.writeUInt16LE(name.byteLength, 28);
		central.writeUInt32LE(0o100644 * 0x10000, 38);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, name);
		offset += local.byteLength + name.byteLength + data.byteLength;
	}
	const directory = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(directory.byteLength, 12);
	end.writeUInt32LE(offset, 16);
	return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

export class ZipFormatError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ZipFormatError";
	}
}

/**
 * Reads an archive back strictly: one end record without a comment, a central directory that ends where the end
 * record starts, local entries that follow each other from the first byte with nothing in between, and for every
 * entry a local header that repeats the central one field for field (version needed, flags, method, time, date,
 * checksum, sizes, name) with no extra field and no comment on either side, flags that set nothing but UTF-8 names,
 * stored or deflated data only, and data whose size and checksum match. A name may appear only once. Anything else is
 * an error, so no file can sit in the archive without being listed and scanned, and an archive a standard tool would
 * call damaged is refused here too.
 */
export function readZip(archive: Uint8Array): ZipEntry[] {
	const bytes = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
	if (bytes.byteLength < 22) throw new ZipFormatError("The archive is too short.");
	const endOffset = bytes.byteLength - 22;
	if (bytes.readUInt32LE(endOffset) !== END_OF_CENTRAL_DIRECTORY) {
		throw new ZipFormatError("The archive has a comment or trailing data after its end record.");
	}
	if (bytes.readUInt16LE(endOffset + 4) !== 0 || bytes.readUInt16LE(endOffset + 6) !== 0) {
		throw new ZipFormatError("The archive spans several disks.");
	}
	const count = bytes.readUInt16LE(endOffset + 10);
	if (bytes.readUInt16LE(endOffset + 8) !== count) throw new ZipFormatError("The entry counts disagree.");
	const directorySize = bytes.readUInt32LE(endOffset + 12);
	const directoryOffset = bytes.readUInt32LE(endOffset + 16);
	if (directoryOffset + directorySize !== endOffset) {
		throw new ZipFormatError("The central directory does not end at the end record.");
	}
	const entries: ZipEntry[] = [];
	const names = new Set<string>();
	let cursor = directoryOffset;
	let expectedLocal = 0;
	for (let index = 0; index < count; index += 1) {
		if (cursor + 46 > endOffset || bytes.readUInt32LE(cursor) !== CENTRAL_HEADER) {
			throw new ZipFormatError("A central directory record is malformed.");
		}
		const versionNeeded = bytes.readUInt16LE(cursor + 6);
		const flags = bytes.readUInt16LE(cursor + 8);
		const method = bytes.readUInt16LE(cursor + 10);
		const time = bytes.readUInt16LE(cursor + 12);
		const date = bytes.readUInt16LE(cursor + 14);
		const checksum = bytes.readUInt32LE(cursor + 16);
		const compressedSize = bytes.readUInt32LE(cursor + 20);
		const size = bytes.readUInt32LE(cursor + 24);
		const nameLength = bytes.readUInt16LE(cursor + 28);
		const extraLength = bytes.readUInt16LE(cursor + 30);
		const commentLength = bytes.readUInt16LE(cursor + 32);
		const localOffset = bytes.readUInt32LE(cursor + 42);
		if (cursor + 46 + nameLength > endOffset) throw new ZipFormatError("A central directory record is malformed.");
		const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
		cursor += 46 + nameLength + extraLength + commentLength;
		if (extraLength !== 0 || commentLength !== 0) throw new ZipFormatError(`${name} has an extra field or a comment.`);
		if ((flags & 0x0001) !== 0) throw new ZipFormatError(`${name} is encrypted.`);
		if ((flags & 0x0008) !== 0) throw new ZipFormatError(`${name} uses a data descriptor.`);
		if ((flags & ~UTF8_FLAG) !== 0) throw new ZipFormatError(`${name} sets unsupported flags.`);
		if (method !== 0 && method !== 8) throw new ZipFormatError(`${name} uses compression method ${method}.`);
		if (names.has(name)) throw new ZipFormatError(`${name} appears more than once.`);
		names.add(name);
		if (localOffset !== expectedLocal) throw new ZipFormatError(`${name} does not follow the previous entry.`);
		if (localOffset + 30 > directoryOffset || bytes.readUInt32LE(localOffset) !== LOCAL_HEADER) {
			throw new ZipFormatError(`${name} has no local header.`);
		}
		const localNameLength = bytes.readUInt16LE(localOffset + 26);
		const localExtraLength = bytes.readUInt16LE(localOffset + 28);
		const localName = bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString("utf8");
		if (
			localName !== name ||
			localNameLength !== nameLength ||
			localExtraLength !== 0 ||
			bytes.readUInt16LE(localOffset + 4) !== versionNeeded ||
			bytes.readUInt16LE(localOffset + 6) !== flags ||
			bytes.readUInt16LE(localOffset + 8) !== method ||
			bytes.readUInt16LE(localOffset + 10) !== time ||
			bytes.readUInt16LE(localOffset + 12) !== date ||
			bytes.readUInt32LE(localOffset + 14) !== checksum ||
			bytes.readUInt32LE(localOffset + 18) !== compressedSize ||
			bytes.readUInt32LE(localOffset + 22) !== size
		) {
			throw new ZipFormatError(`${name}: the local and central headers disagree.`);
		}
		const dataStart = localOffset + 30 + localNameLength;
		const dataEnd = dataStart + compressedSize;
		if (dataEnd > directoryOffset) throw new ZipFormatError(`${name} runs into the central directory.`);
		const data = bytes.subarray(dataStart, dataEnd);
		let content: Buffer;
		try {
			content = method === 0 ? Buffer.from(data) : inflateRawSync(data, { maxOutputLength: size + 1 });
		} catch {
			throw new ZipFormatError(`${name}: the compressed data is damaged.`);
		}
		if (content.byteLength !== size || crc32(content) !== checksum) {
			throw new ZipFormatError(`${name}: the size or checksum does not match.`);
		}
		entries.push({ name, bytes: new Uint8Array(content) });
		expectedLocal = dataEnd;
	}
	if (cursor !== endOffset) throw new ZipFormatError("The central directory has unlisted bytes.");
	if (expectedLocal !== directoryOffset) throw new ZipFormatError("Data sits between the entries and the directory.");
	return entries;
}

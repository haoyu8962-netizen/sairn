/**
 * Client order IDs of orders an AI prepared (plan §21.4): `0x5341` ("SA"), one source byte, a reserved `00`
 * byte and twelve bytes that tell the orders apart. Anyone can write such an ID, so it only labels where an
 * order came from; it never grants anything.
 */
export type OrderSource = "draft" | "auto" | "strategy";

const ORDER_ID_PREFIX = "0x5341";
const RESERVED_BYTE = "00";
const RANDOM_BYTE_LENGTH = 12;
const SOURCE_BYTES: Readonly<Record<OrderSource, string>> = { draft: "01", auto: "02", strategy: "03" };
const SOURCES_BY_BYTE: ReadonlyMap<string, OrderSource> = new Map(
	Object.entries(SOURCE_BYTES).map(([source, byte]) => [byte, source as OrderSource]),
);
const DRAFT_ID_PATTERN = /^0x53410100[0-9a-f]{24}$/;
const ORDER_ID_PATTERN = /^0x5341(0[1-3])00[0-9a-f]{24}$/i;

function defaultRandomBytes(length: number): Uint8Array {
	return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

function toHex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createDraftId(randomBytes: (length: number) => Uint8Array = defaultRandomBytes): `0x${string}` {
	const bytes = randomBytes(RANDOM_BYTE_LENGTH);
	if (bytes.length !== RANDOM_BYTE_LENGTH) throw new RangeError(`Expected ${RANDOM_BYTE_LENGTH} random bytes`);
	return `${ORDER_ID_PREFIX}${SOURCE_BYTES.draft}${RESERVED_BYTE}${toHex(bytes)}`;
}

/** A draft ID exactly as a confirmation link carries it: lowercase, source byte `01`. */
export function isDraftId(value: unknown): value is `0x${string}` {
	return typeof value === "string" && DRAFT_ID_PATTERN.test(value);
}

/** The source of an order ID in this layout, read case-insensitively as the exchange may echo it; null otherwise. */
export function readOrderSource(cloid: string): OrderSource | null {
	const match = ORDER_ID_PATTERN.exec(cloid);
	return match ? (SOURCES_BY_BYTE.get(match[1]) ?? null) : null;
}

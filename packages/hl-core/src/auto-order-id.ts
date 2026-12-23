import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { DraftNetwork } from "./market-ids.ts";

/** The layout of `cloid.ts` with the source byte of automatic orders, followed by twelve bytes of a hash. */
const AUTO_ORDER_ID_PREFIX = "0x53410200";
const HASH_BYTE_LENGTH = 12;
const AUTO_ORDER_ID_PATTERN = /^0x53410200[0-9a-f]{24}$/i;
const ACCOUNT_PATTERN = /^0x[0-9a-f]{40}$/i;

/** What an automatic order's ID is derived from; `orderIndex` tells the orders of one request apart. */
export interface AutoOrderIdInput {
	network: DraftNetwork;
	/** The trading account, not its API wallet: a renewed key must still map a request to the same ID. */
	account: string;
	requestId: string;
	orderIndex: number;
}

/**
 * The client order ID of an order the local executor sends for `requestId`. The same request on the same account and
 * network always gets the same ID, so an order whose answer or local record was lost can still be looked up. The
 * order's parameters are deliberately not part of it.
 */
export function createAutoOrderId(input: AutoOrderIdInput): `0x${string}` {
	if (!ACCOUNT_PATTERN.test(input.account)) throw new RangeError("Expected a 20-byte account address");
	if (input.requestId === "") throw new RangeError("Expected a request ID");
	if (!Number.isSafeInteger(input.orderIndex) || input.orderIndex < 0) throw new RangeError("Expected an order index");
	const account = input.account.toLowerCase();
	const text = JSON.stringify(["intent", input.network, account, input.requestId, input.orderIndex]);
	return `${AUTO_ORDER_ID_PREFIX}${bytesToHex(sha256(utf8ToBytes(text)).subarray(0, HASH_BYTE_LENGTH))}`;
}

/** Whether a client order ID has the layout of the local executor's. Anyone can write such an ID, so it proves nothing. */
export function isAutoOrderId(cloid: string): boolean {
	return AUTO_ORDER_ID_PATTERN.test(cloid);
}

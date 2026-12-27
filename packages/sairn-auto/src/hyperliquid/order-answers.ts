import Big from "big.js";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "../exchange-port.ts";
import { readDecimal, readInteger, readList, readObject, readText } from "./fields.ts";

const ADDRESS = /0x[0-9a-f]{40}/gi;

/**
 * What the exchange says about a whole request when it turns it down before any order in it is looked at. Both were seen
 * on testnet (2026-12-23): it knows no such key, and the account behind the key has no money. Any other text may or may
 * not mean that nothing was executed.
 */
const REFUSED_BEFOREHAND = [
	/^(L1 error: )?User or API Wallet 0x[0-9a-f]{40} does not exist\.?$/i,
	/^(L1 error: )?Must deposit before performing actions\. User: 0x[0-9a-f]{40}\.?$/i,
];

export function refusedBeforehand(text: string): boolean {
	return REFUSED_BEFOREHAND.some((pattern) => pattern.test(text));
}

/** The exchange's own words without the account's address, which would otherwise end up in the journal and in chats. */
function withoutAddresses(text: string): string {
	return text.replace(ADDRESS, "0x…");
}

function readFilled(value: unknown, cloid: string): PlaceAnswer {
	const filled = readObject(value);
	if (filled.cloid !== undefined && filled.cloid !== cloid)
		return { kind: "unknown", reason: "another order's answer" };
	const [filledSize, averagePrice] = [readDecimal(filled.totalSz), readDecimal(filled.avgPx)];
	return { kind: "filled", oid: readInteger(filled.oid), filledSize, averagePrice };
}

/** Reads the answer to one order. Only a clear fill or a clear refusal is one; everything else may have executed. */
export function readPlaceAnswer(value: unknown, cloid: string): PlaceAnswer {
	const { status, response } = readObject(value);
	if (status === "err") {
		const text = readText(response);
		const kind = refusedBeforehand(text) ? "rejected" : "unknown";
		return { kind, reason: withoutAddresses(text) };
	}
	const { type, data } = readObject(response);
	const statuses = status === "ok" && type === "order" ? readList(readObject(data).statuses) : [];
	if (statuses.length !== 1) return { kind: "unknown", reason: "an answer to something else" };
	if (typeof statuses[0] === "string") return { kind: "unknown", reason: withoutAddresses(statuses[0]) };
	const entry = readObject(statuses[0]);
	const [name, ...others] = Object.keys(entry);
	if (others.length === 0 && name === "filled") return readFilled(entry.filled, cloid);
	if (others.length === 0 && name === "error") {
		return { kind: "rejected", reason: withoutAddresses(readText(entry.error)) };
	}
	return { kind: "unknown", reason: `an unexpected status: ${name}` };
}

function readState(status: string): FoundOrder["state"] {
	if (status === "filled" || status === "open" || status === "canceled" || status === "rejected") return status;
	if (status.endsWith("Rejected")) return "rejected";
	if (status.endsWith("Canceled") || status === "scheduledCancel" || status === "internalCancel") return "canceled";
	return "other";
}

/** Null when more is left than was ordered, which cannot be. */
function readFilledSize(originalSize: string, remainingSize: string): string | null {
	const filled = Big(originalSize).minus(remainingSize);
	return filled.lt(0) ? null : filled.toFixed();
}

/**
 * Reads what the exchange knows about an order ID. The record does not say at what price it filled, so that stays
 * unknown.
 */
export function readOrderLookup(value: unknown, cloid: string): OrderLookup {
	const answer = readObject(value);
	if (answer.status === "unknownOid") return { kind: "absent" };
	const record = readObject(answer.order);
	const order = readObject(record.order);
	if (answer.status !== "order" || order.cloid !== cloid) throw new Error("the answer is about another order");
	const side = ({ B: "buy", A: "sell" } as const)[readText(order.side)];
	if (!side) throw new Error("the order has no side");
	const originalSize = readDecimal(order.origSz);
	return {
		kind: "found",
		order: {
			oid: readInteger(order.oid),
			coin: readText(order.coin),
			side,
			limitPrice: readDecimal(order.limitPx),
			originalSize,
			state: readState(readText(record.status)),
			filledSize: readFilledSize(originalSize, readDecimal(order.sz)),
			averagePrice: null,
		},
	};
}

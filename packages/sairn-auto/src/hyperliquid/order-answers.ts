import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import { isUnknownOrderResponse, orderStatusGroup } from "@sairn/hl-core/order-status";
import Big from "big.js";
import type { OrderLookup, PlaceAnswer } from "../exchange-port.ts";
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
		const error = readText(entry.error);
		if (error.trim() !== "") return { kind: "rejected", reason: withoutAddresses(error) };
	}
	return { kind: "unknown", reason: `an unexpected status: ${name}` };
}

/** An impossible remainder is a contradiction, never an unknown size on a confirmed fill. */
function readFilledSize(originalSize: string, remainingSize: string): string | null {
	const filled = Big(originalSize).minus(remainingSize);
	return filled.lt(0) || filled.gt(originalSize) ? null : filled.toFixed();
}

/**
 * Reads what the exchange knows about an order ID. The record does not say at what price it filled, so that stays
 * unknown.
 */
export function readOrderLookup(value: unknown, cloid: string): OrderLookup {
	const answer = readObject(value);
	if (isUnknownOrderResponse(answer)) return { kind: "absent" };
	const record = readObject(answer.order);
	const order = readObject(record.order);
	if (answer.status !== "order" || order.cloid !== cloid) throw new Error("the answer is about another order");
	const { side } = order;
	if (side !== "B" && side !== "A") throw new Error("the order has no side");
	const originalSize = readDecimal(order.origSz);
	const filledSize = readFilledSize(originalSize, readDecimal(order.sz));
	const isSpotIoc =
		order.tif === "Ioc" &&
		(order.orderType === "Limit" || order.orderType === "Market") &&
		order.isTrigger === false &&
		order.triggerCondition === "N/A" &&
		typeof order.triggerPx === "string" &&
		readBoundedDecimal(order.triggerPx)?.eq(0) === true &&
		order.isPositionTpsl === false &&
		order.reduceOnly === false &&
		Array.isArray(order.children) &&
		order.children.length === 0;
	return {
		kind: "found",
		order: {
			oid: readInteger(order.oid),
			coin: readText(order.coin),
			side: side === "B" ? "buy" : "sell",
			limitPrice: readDecimal(order.limitPx),
			originalSize,
			state: isSpotIoc && filledSize !== null ? orderStatusGroup(readText(record.status)) : "other",
			filledSize,
			averagePrice: null,
		},
	};
}

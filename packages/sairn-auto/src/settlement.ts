import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "./exchange-port.ts";
import type { OutcomeRecord } from "./journal/ledger.ts";
import type { OutcomeSource, SendingRecord } from "./journal/records.ts";

const MAX_REASON_LENGTH = 300;

export function shortReason(value: string): string {
	const reason = String(value);
	return reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH)}…` : reason;
}

/** A fill that this order can have had: not more than its size, and at no worse a price than its limit. */
function isPossibleFill(order: SendingRecord, filledSize: string, averagePrice: string | null): boolean {
	const filled = readBoundedDecimal(filledSize);
	if (!filled?.gt(0) || filled.gt(order.size)) return false;
	if (averagePrice === null) return true;
	const price = readBoundedDecimal(averagePrice);
	if (!price?.gt(0)) return false;
	return order.side === "buy" ? price.lte(order.limitPrice) : price.gte(order.limitPrice);
}

function isSameDecimal(left: string, right: string): boolean {
	return readBoundedDecimal(left)?.eq(right) === true;
}

/** Reads the answer to the send itself. Anything that cannot be true of this order is an unknown outcome. */
export function judgeAnswer(order: SendingRecord, answer: PlaceAnswer): OutcomeRecord {
	const { cloid, attempt } = order;
	switch (answer.kind) {
		case "filled": {
			const { oid, filledSize, averagePrice } = answer;
			if (!Number.isSafeInteger(oid) || oid < 0 || !isPossibleFill(order, filledSize, averagePrice)) {
				return { type: "unknown", data: { cloid, attempt, reason: "impossible-fill" } };
			}
			return { type: "executed", data: { cloid, attempt, by: "response", oid, filledSize, averagePrice } };
		}
		case "rejected":
			return { type: "rejected", data: { cloid, attempt, by: "response", reason: shortReason(answer.reason) } };
		case "not-sent":
			return { type: "not-sent", data: { cloid, attempt, reason: shortReason(answer.reason) } };
		case "unknown":
			return { type: "unknown", data: { cloid, attempt, reason: shortReason(answer.reason) } };
		default:
			return { type: "unknown", data: { cloid, attempt, reason: "unrecognized-answer" } };
	}
}

/** Why an order stays unresolved after it was looked up. */
export type StillUnknown = "absent" | "not-final" | "contradiction";

function judgeFound(order: SendingRecord, found: FoundOrder): OutcomeRecord | StillUnknown {
	const { cloid, attempt } = order;
	const by: OutcomeSource = "lookup";
	const isSameOrder =
		found.coin === order.coin &&
		found.side === order.side &&
		isSameDecimal(found.limitPrice, order.limitPrice) &&
		isSameDecimal(found.originalSize, order.size);
	if (!isSameOrder || !Number.isSafeInteger(found.oid) || found.oid < 0) return "contradiction";
	const { oid, state, filledSize, averagePrice } = found;
	if (state !== "filled" && state !== "canceled" && state !== "rejected") return "not-final";
	const hasNoFill = filledSize !== null && isSameDecimal(filledSize, "0");
	if (state === "rejected") {
		if (filledSize !== null && !hasNoFill) return "contradiction";
		return { type: "rejected", data: { cloid, attempt, by, reason: "rejected" } };
	}
	if (state === "canceled" && hasNoFill) {
		return { type: "rejected", data: { cloid, attempt, by, reason: "canceled" } };
	}
	if (filledSize === null) {
		return { type: "executed", data: { cloid, attempt, by, oid, filledSize: null, averagePrice: null } };
	}
	if (!isPossibleFill(order, filledSize, averagePrice)) return "contradiction";
	return { type: "executed", data: { cloid, attempt, by, oid, filledSize, averagePrice } };
}

/**
 * Reads a later lookup of an order whose outcome is unknown. Only a final state of exactly this order settles it: an
 * order the exchange does not know (`unknownOid`) is not proof that it never executed.
 */
export function judgeLookup(order: SendingRecord, lookup: OrderLookup): OutcomeRecord | StillUnknown {
	return lookup.kind === "absent" ? "absent" : judgeFound(order, lookup.order);
}

import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "./exchange-port.ts";
import type { OutcomeRecord } from "./journal/ledger.ts";
import type { OutcomeSource, SendingRecord } from "./journal/records.ts";

const MAX_REASON_LENGTH = 300;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** Text from outside as one short line, so that it can neither fill a screen nor redraw it. */
export function shortReason(value: string): string {
	if (typeof value !== "string") return "unspecified";
	const reason = value.replace(CONTROL_CHARACTERS, " ");
	return reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH)}…` : reason;
}

/**
 * The fill in plain notation when this order can have had it: not more than its size and at no worse a price than its
 * limit. Null otherwise. A fill of less than the size is possible in every final state: the exchange also calls an
 * immediate-or-cancel order `filled` when only a part of it was.
 */
function readFill(
	order: SendingRecord,
	filledSize: string,
	averagePrice: string | null,
): { filledSize: string; averagePrice: string | null } | null {
	const filled = readBoundedDecimal(filledSize);
	if (!filled?.gt(0) || filled.gt(order.size)) return null;
	if (averagePrice === null) return { filledSize: filled.toFixed(), averagePrice };
	const price = readBoundedDecimal(averagePrice);
	if (!price?.gt(0)) return null;
	const isWithinLimit = order.side === "buy" ? price.lte(order.limitPrice) : price.gte(order.limitPrice);
	return isWithinLimit ? { filledSize: filled.toFixed(), averagePrice: price.toFixed() } : null;
}

function isSameDecimal(left: string, right: string): boolean {
	return readBoundedDecimal(left)?.eq(right) === true;
}

/** Reads the answer to the send itself. Anything that cannot be true of this order is an unknown outcome. */
export function judgeAnswer(order: SendingRecord, answer: PlaceAnswer): OutcomeRecord {
	const { cloid, attempt } = order;
	switch (answer.kind) {
		case "filled": {
			const { oid } = answer;
			const fill = readFill(order, answer.filledSize, answer.averagePrice);
			if (!Number.isSafeInteger(oid) || oid < 0 || !fill) {
				return { type: "unknown", data: { cloid, attempt, reason: "impossible-fill" } };
			}
			return { type: "executed", data: { cloid, attempt, by: "response", oid, ...fill } };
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

/** Why an order stays unresolved after it was looked up: `inconclusive` is any answer that does not tell its end. */
export type StillUnknown = "absent" | "inconclusive";

function judgeFound(order: SendingRecord, found: FoundOrder): OutcomeRecord | StillUnknown {
	const { cloid, attempt } = order;
	const by: OutcomeSource = "lookup";
	const isSameOrder =
		found.coin === order.coin &&
		found.side === order.side &&
		isSameDecimal(found.limitPrice, order.limitPrice) &&
		isSameDecimal(found.originalSize, order.size);
	if (!isSameOrder || !Number.isSafeInteger(found.oid) || found.oid < 0) return "inconclusive";
	const { oid, state, filledSize, averagePrice } = found;
	const rejected: OutcomeRecord = { type: "rejected", data: { cloid, attempt, by, reason: state } };
	const isEmpty = averagePrice === null && filledSize !== null && isSameDecimal(filledSize, "0");
	if (state === "rejected") {
		return isEmpty || (filledSize === null && averagePrice === null) ? rejected : "inconclusive";
	}
	if (state === "canceled" && isEmpty) return rejected;
	if (state === "filled" && filledSize === null) {
		return { type: "executed", data: { cloid, attempt, by, oid, filledSize: null, averagePrice: null } };
	}
	if ((state !== "filled" && state !== "canceled") || filledSize === null) return "inconclusive";
	const fill = readFill(order, filledSize, averagePrice);
	return fill ? { type: "executed", data: { cloid, attempt, by, oid, ...fill } } : "inconclusive";
}

/**
 * Reads a later lookup of an order whose outcome is unknown. Only a final state of exactly this order settles it: an
 * order the exchange does not know (`unknownOid`) is not proof that it never executed.
 */
export function judgeLookup(order: SendingRecord, lookup: OrderLookup): OutcomeRecord | StillUnknown {
	if (lookup.kind === "found") return judgeFound(order, lookup.order);
	return lookup.kind === "absent" ? "absent" : "inconclusive";
}

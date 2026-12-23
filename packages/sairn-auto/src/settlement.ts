import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "./exchange-port.ts";
import type { OutcomeRecord } from "./journal/ledger.ts";
import type { OutcomeSource, SendingRecord } from "./journal/records.ts";
import { shortLine } from "./short-line.ts";

/** An average price in plain notation when it is no worse than the order's limit; null otherwise. */
function readFillPrice({ side, limitPrice }: SendingRecord, value: string): string | null {
	const price = readBoundedDecimal(value);
	if (!price?.gt(0)) return null;
	const isWithinLimit = side === "buy" ? price.lte(limitPrice) : price.gte(limitPrice);
	return isWithinLimit ? price.toFixed() : null;
}

interface Fill {
	filledSize: string | null;
	averagePrice: string | null;
}

/**
 * The fill in plain notation when this order can have had it: a size the market can trade, not more than was ordered, and
 * at no worse a price than the limit; what is not known stays null. Null for an impossible one. A fill of less than the
 * size is possible in every final state: the exchange also calls an immediate-or-cancel order `filled` when only a part
 * of it was.
 */
function readFill(order: SendingRecord, { filledSize, averagePrice }: Fill): Fill | null {
	const price = averagePrice === null ? null : readFillPrice(order, averagePrice);
	if (averagePrice !== null && price === null) return null;
	if (filledSize === null) return { filledSize, averagePrice: price };
	const filled = readBoundedDecimal(filledSize);
	if (!filled?.gt(0) || filled.gt(order.size) || !filled.round(order.sizeDecimals).eq(filled)) return null;
	return { filledSize: filled.toFixed(), averagePrice: price };
}

function isSameDecimal(left: string, right: string): boolean {
	return readBoundedDecimal(left)?.eq(right) === true;
}

/** What each kind of answer may say. More than that contradicts it: a fill that comes with a rejection, for example. */
const ANSWER_FIELDS: Readonly<Record<PlaceAnswer["kind"], readonly string[]>> = {
	filled: ["kind", "oid", "filledSize", "averagePrice"],
	rejected: ["kind", "reason"],
	"not-sent": ["kind", "reason"],
	unknown: ["kind", "reason"],
};

function isContradictory(answer: PlaceAnswer): boolean {
	const known = Object.hasOwn(ANSWER_FIELDS, answer.kind) ? ANSWER_FIELDS[answer.kind] : [];
	return Object.entries(answer).some(([field, value]) => !known.includes(field) && (value ?? null) !== null);
}

/** Whether the exchange said clearly that it has no such order, and nothing else. */
export function isAbsent(lookup: OrderLookup): boolean {
	return lookup.kind === "absent" && ((lookup as { order?: unknown }).order ?? null) === null;
}

/** Reads the answer to the send itself. Anything that cannot be true of this order is an unknown outcome. */
export function judgeAnswer(order: SendingRecord, answer: PlaceAnswer): OutcomeRecord {
	const { cloid, attempt } = order;
	if (isContradictory(answer)) return { type: "unknown", data: { cloid, attempt, reason: "contradictory-answer" } };
	switch (answer.kind) {
		case "filled": {
			const { oid } = answer;
			const fill = readFill(order, answer);
			if (!Number.isSafeInteger(oid) || oid < 0 || !fill?.filledSize) {
				return { type: "unknown", data: { cloid, attempt, reason: "impossible-fill" } };
			}
			return { type: "executed", data: { cloid, attempt, by: "response", oid, ...fill } };
		}
		case "rejected":
			return { type: "rejected", data: { cloid, attempt, by: "response", reason: shortLine(answer.reason) } };
		case "not-sent":
			return { type: "not-sent", data: { cloid, attempt, reason: shortLine(answer.reason) } };
		case "unknown":
			return { type: "unknown", data: { cloid, attempt, reason: shortLine(answer.reason) } };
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
	const isExecuted = state === "filled" || (state === "canceled" && filledSize !== null);
	const fill = isExecuted ? readFill(order, found) : null;
	return fill ? { type: "executed", data: { cloid, attempt, by, oid, ...fill } } : "inconclusive";
}

/**
 * Reads a later lookup of an order whose outcome is unknown. Only a final state of exactly this order settles it: an
 * order the exchange does not know (`unknownOid`) is not proof that it never executed.
 */
export function judgeLookup(order: SendingRecord, lookup: OrderLookup): OutcomeRecord | StillUnknown {
	if (lookup.kind === "found") return judgeFound(order, lookup.order);
	return isAbsent(lookup) ? "absent" : "inconclusive";
}

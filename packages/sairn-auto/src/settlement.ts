import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "./exchange-port.ts";
import type { OutcomeRecord } from "./journal/ledger.ts";
import type { OutcomeSource, SendingRecord } from "./journal/records.ts";
import { hasShape, isCount, isText, oneOf, orNull, type Shape } from "./shape.ts";
import { shortLine } from "./short-line.ts";

type ShapesByKind<Answer extends { kind: string }> = {
	readonly [Kind in Answer["kind"]]: Shape<Extract<Answer, { kind: Kind }>>;
};

const PLACE_ANSWERS: ShapesByKind<PlaceAnswer> = {
	filled: { kind: isText, oid: isCount, filledSize: isText, averagePrice: isText },
	rejected: { kind: isText, reason: isText },
	"not-sent": { kind: isText, reason: isText },
	unknown: { kind: isText, reason: isText },
};

const FOUND_ORDER: Shape<FoundOrder> = {
	oid: isCount,
	coin: isText,
	side: oneOf("buy", "sell"),
	limitPrice: isText,
	originalSize: isText,
	state: oneOf("filled", "rejected", "canceled", "open", "other"),
	filledSize: orNull(isText),
	averagePrice: orNull(isText),
};

const LOOKUPS: ShapesByKind<OrderLookup> = {
	absent: { kind: isText },
	found: { kind: isText, order: (value) => hasShape(value, FOUND_ORDER) },
};

/**
 * The answer when it is exactly one of those the port may give. A field more, less or of another type makes it null: a
 * rejection that comes with a fill contradicts itself, and half an answer proves nothing.
 */
function readAnswer<Answer extends { kind: string }>(value: unknown, shapes: ShapesByKind<Answer>): Answer | null {
	const kind = (value as { kind?: unknown } | null)?.kind;
	if (typeof kind !== "string" || !Object.hasOwn(shapes, kind)) return null;
	return hasShape(value, shapes[kind as Answer["kind"]]) ? (value as Answer) : null;
}

/** What the exchange said about an order ID; null when that is not clear. */
export function readLookup(value: unknown): OrderLookup | null {
	return readAnswer(value, LOOKUPS);
}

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

/** Whether these are the exchange's words for turning an order down because it does not know the key that signed it. */
export function isKeyUnknown(reason: string | null): boolean {
	return /user or api wallet .* does not exist/i.test(reason ?? "");
}

/**
 * Whether these are its words for an account that never got anything. Right after a key was deleted, testnet said the
 * same about that key's orders (2026-12-23), and an account that could be authorized did get something.
 */
export function isDepositMissing(reason: string | null): boolean {
	return /must deposit before performing actions/i.test(reason ?? "");
}

/** Marks a reason of the port's for not having sent an order, which could read like one of the executor's own. */
export const PORT_REASON = "port: ";

/** Reads the answer to the send itself. Anything that cannot be true of this order is an unknown outcome. */
export function judgeAnswer(order: SendingRecord, value: unknown): OutcomeRecord {
	const { cloid, attempt } = order;
	const answer = readAnswer(value, PLACE_ANSWERS);
	if (!answer) return { type: "unknown", data: { cloid, attempt, reason: "unreadable-answer" } };
	if (answer.kind === "filled") {
		const fill = readFill(order, answer);
		if (!fill) return { type: "unknown", data: { cloid, attempt, reason: "impossible-fill" } };
		return { type: "executed", data: { cloid, attempt, by: "response", oid: answer.oid, ...fill } };
	}
	const reason = shortLine(answer.reason);
	if (answer.kind === "rejected") return { type: "rejected", data: { cloid, attempt, by: "response", reason } };
	if (answer.kind === "unknown") return { type: "unknown", data: { cloid, attempt, reason } };
	return { type: "not-sent", data: { cloid, attempt, reason: `${PORT_REASON}${reason}` } };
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
	if (!isSameOrder) return "inconclusive";
	const { oid, state, filledSize, averagePrice } = found;
	const rejected: OutcomeRecord = { type: "rejected", data: { cloid, attempt, by, reason: state } };
	const isEmpty = averagePrice === null && filledSize !== null && isSameDecimal(filledSize, "0");
	if (state === "rejected") {
		return isEmpty || (filledSize === null && averagePrice === null) ? rejected : "inconclusive";
	}
	if (state === "canceled" && isEmpty) return rejected;
	if (state === "canceled" && filledSize !== null && isSameDecimal(filledSize, order.size)) return "inconclusive";
	const isExecuted = state === "filled" || (state === "canceled" && filledSize !== null);
	const fill = isExecuted ? readFill(order, found) : null;
	return fill ? { type: "executed", data: { cloid, attempt, by, oid, ...fill } } : "inconclusive";
}

/**
 * Reads a later lookup of an order whose outcome is unknown. Only a final state of exactly this order settles it: an
 * order the exchange does not know (`unknownOid`) is not proof that it never executed.
 */
export function judgeLookup(order: SendingRecord, value: unknown): OutcomeRecord | StillUnknown {
	const lookup = readLookup(value);
	if (lookup?.kind === "found") return judgeFound(order, lookup.order);
	return lookup ? "absent" : "inconclusive";
}

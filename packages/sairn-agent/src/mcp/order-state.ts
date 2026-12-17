import Big from "big.js";
import type { HistoricalOrder, OrderStatus } from "./upstream.ts";

export const ORDER_STATES = [
	"not_submitted",
	"waiting_for_trigger",
	"resting",
	"partially_filled",
	"filled",
	"canceled",
	"rejected",
	"unknown",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];

export interface OrderProgress {
	state: Exclude<OrderState, "not_submitted">;
	/** `origSz − sz`; null whenever the state is unknown. */
	filledSize: string | null;
	/**
	 * `sz`: still on the book while resting, left unfilled once the order ended; null when the state is unknown or the
	 * size follows the position.
	 */
	remainingSize: string | null;
	/** Whether the order can still fill; null when unknown. */
	working: boolean | null;
	note: string;
}

const FILLS_DECIDE = "Use the account's fills (get_history type fills) for what actually filled.";

/** For lists that show `origSz` as it is: a size of 0 is not an empty order. */
export const POSITION_SIZED_NOTE =
	"An order whose original size is 0 is a take profit or stop loss on the whole position: it closes whatever the position is when it triggers. Never describe it as an order for nothing.";

type StatusGroup = "open" | "filled" | "canceled" | "rejected" | "other";

/**
 * How the sizes relate, with `origSz` the size the order was placed with and `sz` the size not yet filled (while it is
 * open, what still rests; once it ended, what never filled; `docs/trading-toolbar-redesign.md`):
 * `none` origSz = 0 (a TP/SL sized by its position), `unfilled` sz = origSz, `partial` 0 < sz < origSz,
 * `all` sz = 0 < origSz, `excess` sz > origSz.
 */
type SizeRelation = "none" | "unfilled" | "partial" | "all" | "excess";

type Cell = {
	state: "resting" | "partially_filled" | "filled" | "canceled" | "rejected";
	working: boolean;
	note: string;
};
type Unknown = { unknown: string };

const CONTRADICTION: Unknown = {
	unknown: "The exchange's record of this order has a status and sizes that contradict each other.",
};
const UNKNOWN_STATUS: Unknown = {
	unknown: "Sairn does not know what this exchange status means for the order's fills.",
};
const POSITION_SIZED: Unknown = {
	unknown: "This order's size follows the position it protects, so its record does not show a filled size.",
};

/**
 * The whole table: every status group against every size relation, each cell a definite answer or unknown. Only the
 * cells whose meaning is known give a state and sizes; a contradiction (filled with nothing filled, open with nothing
 * left, a rejection that shows a fill) is unknown and never reports a filled size. A `filled` record with size left
 * is an order the exchange ended after a partial fill (an IOC or market order that ran out of liquidity), which the
 * terminal and the official one label Partially Filled (`isPartiallyFilledHistoricalOrder`).
 */
export const ORDER_STATE_TABLE: Readonly<Record<StatusGroup, Readonly<Record<SizeRelation, Cell | Unknown>>>> = {
	open: {
		none: POSITION_SIZED,
		unfilled: { state: "resting", working: true, note: "The order is on the order book; nothing has filled yet." },
		partial: {
			state: "partially_filled",
			working: true,
			note: "Part of the order has filled; the rest is still on the order book.",
		},
		all: CONTRADICTION,
		excess: CONTRADICTION,
	},
	filled: {
		none: POSITION_SIZED,
		unfilled: CONTRADICTION,
		partial: {
			state: "partially_filled",
			working: false,
			note: "The exchange ended this order after part of it filled; remainingSize will not fill.",
		},
		all: { state: "filled", working: false, note: "The whole order has filled." },
		excess: CONTRADICTION,
	},
	canceled: {
		none: POSITION_SIZED,
		unfilled: { state: "canceled", working: false, note: "The order was canceled before anything filled." },
		partial: {
			state: "canceled",
			working: false,
			note: "The order was canceled after part of it filled; remainingSize will not fill.",
		},
		all: CONTRADICTION,
		excess: CONTRADICTION,
	},
	rejected: {
		none: POSITION_SIZED,
		unfilled: { state: "rejected", working: false, note: "The exchange rejected the order; nothing filled." },
		partial: CONTRADICTION,
		all: CONTRADICTION,
		excess: CONTRADICTION,
	},
	other: {
		none: UNKNOWN_STATUS,
		unfilled: UNKNOWN_STATUS,
		partial: UNKNOWN_STATUS,
		all: UNKNOWN_STATUS,
		excess: UNKNOWN_STATUS,
	},
};

function statusGroup(status: OrderStatus | null): StatusGroup {
	if (status === "open" || status === "filled" || status === "rejected") return status;
	if (status === null || status === "triggered") return "other";
	if (
		status === "canceled" ||
		status.endsWith("Canceled") ||
		status === "scheduledCancel" ||
		status === "internalCancel"
	)
		return "canceled";
	return status.endsWith("Rejected") ? "rejected" : "other";
}

function sizeRelation(origSz: string, sz: string): SizeRelation {
	const original = Big(origSz);
	const remaining = Big(sz);
	if (original.eq(0)) return "none";
	if (remaining.gt(original)) return "excess";
	if (remaining.eq(original)) return "unfilled";
	return remaining.eq(0) ? "all" : "partial";
}

const WAITING_NOTE =
	"A conditional order waiting for its trigger price: it is not on the order book and nothing has filled.";

const FILLS_DISAGREE: Unknown = {
	unknown:
		"This order's recent fills add up to more than its record shows as filled, so the record is out of date or incomplete.",
};

function unknownProgress(reason: Unknown): OrderProgress {
	return {
		state: "unknown",
		filledSize: null,
		remainingSize: null,
		working: null,
		note: `${reason.unknown} ${FILLS_DECIDE}`,
	};
}

/** The record says less has filled than the order's own fills add up to: nothing certain is left to say about it. */
export function contradictedByFills(): OrderProgress {
	return unknownProgress(FILLS_DISAGREE);
}

export function orderProgress(record: HistoricalOrder): OrderProgress {
	const { order } = record;
	const cell = ORDER_STATE_TABLE[statusGroup(record.status.value)][sizeRelation(order.origSz, order.sz)];
	if (record.status.value === "open" && order.waitingForTrigger) {
		const relation = sizeRelation(order.origSz, order.sz);
		if (relation === "none" || relation === "unfilled") {
			return {
				state: "waiting_for_trigger",
				filledSize: "0",
				remainingSize: relation === "none" ? null : order.sz,
				working: true,
				note: relation === "none" ? `${WAITING_NOTE} ${POSITION_SIZED_NOTE}` : WAITING_NOTE,
			};
		}
		return unknownProgress(CONTRADICTION);
	}
	if ("unknown" in cell) {
		return unknownProgress(cell);
	}
	return {
		state: cell.state,
		filledSize: Big(order.origSz).minus(order.sz).toFixed(),
		remainingSize: order.sz,
		working: cell.working,
		note: cell.note,
	};
}

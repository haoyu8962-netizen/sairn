import Big from "big.js";
import { isUnresolved, type OrderAttempt } from "../journal/ledger.ts";
import { USAGE_WINDOW_MS } from "../limits.ts";

/** What the buys of the last 24 hours have used up. */
export interface Usage {
	spentUsd: Big;
	/** Buys that got a fill or still may. */
	orders: number;
	/** Buys that were sent, filled or not. */
	sends: number;
	lastSentAt: number | null;
}

/**
 * A buy may execute until its expiry, so its 24 hours start there. Each clock is compared with what it said when the
 * order was judged, and the one on which less time has passed decides: a clock that is wrong, corrected or jumps frees
 * nothing early.
 */
export function isInUsageWindow(order: OrderAttempt, now: number, wallNow: number): boolean {
	const elapsed = Math.min(now - order.sentAt, wallNow - order.recordedAt);
	return elapsed <= order.expiresAfter - order.sentAt + USAGE_WINDOW_MS;
}

/** What a buy cost: its fill when that is known, the most it can have cost when it is not, nothing when it did not execute. */
export function costOf(order: OrderAttempt): Big {
	if (order.state === "executed" && order.filledSize !== null) {
		return Big(order.filledSize).times(order.averagePrice ?? order.limitPrice);
	}
	return order.state === "executed" || isUnresolved(order) ? Big(order.notional) : Big(0);
}

export function readUsage(orders: readonly OrderAttempt[], now: number, wallNow: number): Usage {
	const usage: Usage = { spentUsd: Big(0), orders: 0, sends: 0, lastSentAt: null };
	for (const order of orders) {
		if (order.side !== "buy" || order.state === "not-sent" || !isInUsageWindow(order, now, wallNow)) continue;
		usage.sends += 1;
		usage.lastSentAt = Math.max(order.sentAt, usage.lastSentAt ?? 0);
		const cost = costOf(order);
		if (cost.lte(0)) continue;
		usage.orders += 1;
		usage.spentUsd = usage.spentUsd.plus(cost);
	}
	return usage;
}

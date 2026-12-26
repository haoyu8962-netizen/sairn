import Big from "big.js";
import type { OrderAttempt } from "../journal/ledger.ts";
import { USAGE_WINDOW_MS } from "../limits.ts";
import { timeUntilOver } from "./expiry.ts";

/** What the buys of the last 24 hours have used up. */
export interface Usage {
	spentUsd: Big;
	/** Buys that got a fill or may have. */
	orders: number;
	/** Buys that were sent, filled or not. */
	sends: number;
	/** Time since the last of them on the clock that says less, leaving out one that reads earlier than it was then. */
	sinceLast: number;
}

/** A buy may execute until its deadline, so its 24 hours start there. */
export function isInUsageWindow(order: OrderAttempt, now: number, wallNow: number): boolean {
	return timeUntilOver(order, USAGE_WINDOW_MS, now, wallNow) >= 0;
}

/**
 * What a buy cost: its fill when that is known, nothing when the exchange or this executor turned it down, and otherwise
 * the most it can have cost. That a person found no execution is not proof enough to spend the same money again.
 */
export function costOf(order: OrderAttempt): Big {
	if (order.state === "rejected" || order.state === "not-sent") return Big(0);
	return order.filledSize === null
		? Big(order.notional)
		: Big(order.filledSize).times(order.averagePrice ?? order.limitPrice);
}

function timeSince(order: OrderAttempt, now: number, wallNow: number): number {
	return Math.min(...[now - order.sentAt, wallNow - order.recordedAt].filter((elapsed) => elapsed >= 0));
}

export function readUsage(orders: readonly OrderAttempt[], now: number, wallNow: number): Usage {
	const usage: Usage = { spentUsd: Big(0), orders: 0, sends: 0, sinceLast: Number.POSITIVE_INFINITY };
	for (const order of orders) {
		if (order.side !== "buy" || order.state === "not-sent" || !isInUsageWindow(order, now, wallNow)) continue;
		usage.sends += 1;
		usage.sinceLast = timeSince(order, now, wallNow);
		const cost = costOf(order);
		if (cost.lte(0)) continue;
		usage.orders += 1;
		usage.spentUsd = usage.spentUsd.plus(cost);
	}
	return usage;
}

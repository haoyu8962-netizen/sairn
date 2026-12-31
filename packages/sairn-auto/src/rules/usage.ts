import { isAutoOrderId } from "@sairn/hl-core/auto-order-id";
import Big from "big.js";
import type { AccountFill } from "../exchange-port.ts";
import type { OrderAttempt } from "../journal/ledger.ts";
import { USAGE_WINDOW_MS } from "../limits.ts";
import { couldFill } from "./activity.ts";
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

interface BuyFills {
	cost: Big;
	last: number;
	rows: AccountFill[];
}

/** A single exchange ID is not enough when the person settling the order could not identify that ID. */
function fitsReservation(order: OrderAttempt, fills: BuyFills): boolean {
	if (order.oid !== null) return true;
	let size = Big(0);
	for (const fill of fills.rows) {
		if (!couldFill(order, fill)) return false;
		size = size.plus(fill.size);
	}
	return size.lte(order.filledSize ?? order.size);
}

/** Sum partial fills by exchange order. A repeated client ID alone cannot consume a journal reservation. */
function buyCosts(fills: readonly AccountFill[]): Map<string, Map<number, BuyFills>> {
	const buys = new Map<string, Map<number, BuyFills>>();
	for (const fill of fills) {
		const { cloid, coin, side, oid, size, price, time } = fill;
		if (side !== "buy" || cloid === null || !isAutoOrderId(cloid)) continue;
		const key = `${cloid}:${coin}`;
		const group = buys.get(key) ?? new Map<number, BuyFills>();
		const buy: BuyFills = group.get(oid) ?? { cost: Big(0), last: 0, rows: [] };
		buy.cost = buy.cost.plus(Big(size).times(price));
		buy.last = Math.max(time, buy.last);
		buy.rows.push(fill);
		group.set(oid, buy);
		buys.set(key, group);
	}
	return buys;
}

export function readUsage(
	orders: readonly OrderAttempt[],
	now: number,
	wallNow: number,
	fills: readonly AccountFill[] = [],
): Usage {
	const buys = buyCosts(fills);
	const usage: Usage = { spentUsd: Big(0), orders: 0, sends: 0, sinceLast: Number.POSITIVE_INFINITY };
	for (const order of orders) {
		if (order.side !== "buy" || order.state === "not-sent" || !isInUsageWindow(order, now, wallNow)) continue;
		usage.sends += 1;
		usage.sinceLast = timeSince(order, now, wallNow);
		const cost = costOf(order);
		if (cost.lte(0)) continue;
		usage.orders += 1;
		const group = buys.get(`${order.cloid}:${order.coin}`);
		// A manual resolution may have no exchange ID. Only a single candidate can share its reservation.
		const oid = order.oid ?? (group?.size === 1 ? group.keys().next().value : undefined);
		const actual = oid === undefined ? undefined : group?.get(oid);
		if (oid !== undefined && actual && fitsReservation(order, actual)) {
			group?.delete(oid);
			usage.spentUsd = usage.spentUsd.plus(actual.cost.gt(cost) ? actual.cost : cost);
		} else {
			usage.spentUsd = usage.spentUsd.plus(cost);
		}
	}
	// A lost journal or a different order using the same client ID still consumes the daily limits after review.
	for (const group of buys.values()) {
		usage.orders += group.size;
		usage.sends += group.size;
		for (const { cost, last } of group.values()) {
			usage.spentUsd = usage.spentUsd.plus(cost);
			// With the send time lost, count from the last fill to keep the five-second gap.
			usage.sinceLast = Math.min(usage.sinceLast, Math.max(0, now - last));
		}
	}
	return usage;
}

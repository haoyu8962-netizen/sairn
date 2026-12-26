import { isAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { AccountFill } from "../exchange-port.ts";
import type { AttemptState, Ledger, OrderAttempt } from "../journal/ledger.ts";
import type { OtherTrades } from "../journal/records.ts";
import { shortLine } from "../short-line.ts";
import { costOf, type Usage } from "./usage.ts";

/** A fill of an order in one of these states contradicts the journal. */
const WITHOUT_FILL: readonly AttemptState[] = ["rejected", "not-sent", "not-executed"];

const MAX_COIN_LENGTH = 64;

function plain(value: string): string {
	return readBoundedDecimal(value)?.toFixed() ?? value;
}

/**
 * The fills since the last look that no order in the journal explains. An ID like the executor's own proves nothing:
 * whoever has the key can write one, and a journal that was put back from a copy does not know its later orders.
 */
export function findOtherTrades(fills: readonly AccountFill[], ledger: Ledger): OtherTrades | null {
	const isExplained = ({ cloid }: AccountFill) =>
		ledger.orders.some((order) => order.cloid === cloid && !WITHOUT_FILL.includes(order.state));
	const others = fills.filter((fill) => !(fill.time <= ledger.reviewedUntil) && !isExplained(fill));
	if (others.length === 0) return null;
	const { coin, side, size, price, time } = others.reduce((last, fill) => (fill.time > last.time ? fill : last));
	return {
		count: others.length,
		coin: shortLine(coin).slice(0, MAX_COIN_LENGTH),
		side,
		size: plain(size),
		price: plain(price),
		time,
	};
}

/**
 * Adds the buys under an executor's order ID that the journal counts nothing for: another journal was lost or left
 * behind, and the money that was spent within the last 24 hours still counts.
 */
export function addUncountedBuys(usage: Usage, fills: readonly AccountFill[], orders: readonly OrderAttempt[]): Usage {
	const counted = new Set(orders.filter((order) => costOf(order).gt(0)).map(({ cloid }) => cloid));
	const found = new Set<string>();
	let { spentUsd } = usage;
	for (const { cloid, side, size, price } of fills) {
		if (side !== "buy" || cloid === null || !isAutoOrderId(cloid) || counted.has(cloid)) continue;
		found.add(cloid);
		spentUsd = spentUsd.plus(readBoundedDecimal(size)?.times(price) ?? 0);
	}
	return { ...usage, spentUsd, orders: usage.orders + found.size, sends: usage.sends + found.size };
}

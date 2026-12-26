import type { OrderAttempt } from "../journal/ledger.ts";
import { ACTION_SETTLE_MARGIN_MS } from "../limits.ts";

/**
 * How long until an order's deadline is `margin` ago on both clocks. The exchange keeps the deadline by its own time.
 * This computer's clock has to pass it as well, and later by as much as it was ahead when the order was written down:
 * so one clock that is wrong, then or now, never ends the wait early.
 */
export function timeUntilOver(order: OrderAttempt, margin: number, now: number, wallNow: number): number {
	const wasAhead = Math.max(0, order.recordedAt - order.sentAt);
	return Math.max(order.expiresAfter - now, order.expiresAfter + wasAhead - wallNow) + margin;
}

/** From then on the order can no longer execute; 0 once that is so. */
export function waitUntilSettled(order: OrderAttempt, now: number, wallNow: number): number {
	return Math.max(0, timeUntilOver(order, ACTION_SETTLE_MARGIN_MS + 1, now, wallNow));
}

/**
 * The same for the next sell on that market, which has to read a balance that includes this one. Here this computer's
 * clock counts only the time since the order, and nothing while it reads earlier than the order was written down: a wrong
 * one must not keep anyone from selling. A clock that is set back can make the wait begin again, but never longer than the
 * 20 seconds that it takes at most.
 */
export function waitForNextSell(order: OrderAttempt, now: number, wallNow: number): number {
	const elapsed = wallNow - order.recordedAt;
	const onExchange = order.expiresAfter - now;
	const onComputer = order.expiresAfter - order.sentAt - elapsed;
	const remaining = elapsed < 0 ? onExchange : Math.max(onExchange, onComputer);
	return Math.max(0, remaining + ACTION_SETTLE_MARGIN_MS + 1);
}

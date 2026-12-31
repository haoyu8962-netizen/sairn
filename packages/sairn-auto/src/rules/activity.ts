import { createHash } from "node:crypto";
import Big from "big.js";
import type { AccountFill } from "../exchange-port.ts";
import type { AttemptState, Ledger, OrderAttempt } from "../journal/ledger.ts";
import type { JournalRecords } from "../journal/records.ts";
import { ACTION_LIFETIME_MS, ACTION_SETTLE_MARGIN_MS } from "../limits.ts";
import { shortLine } from "../short-line.ts";

/** A fill of an order in one of these states contradicts the journal. */
const WITHOUT_FILL: readonly AttemptState[] = ["rejected", "not-sent", "not-executed"];
const MAX_COIN_LENGTH = 64;

/** Check what this IOC could have traded independently of the outcome entered by a person. */
export function couldFill(order: OrderAttempt, fill: AccountFill): boolean {
	if (fill.coin !== order.coin || fill.side !== order.side) return false;
	if (order.oid !== null && order.oid !== fill.oid) return false;
	// sentAt is also a monotonic nonce. The exchange clock can move back independently of that nonce.
	const earliest = order.expiresAfter - ACTION_LIFETIME_MS - ACTION_SETTLE_MARGIN_MS;
	if (fill.time < earliest || fill.time > order.expiresAfter + ACTION_SETTLE_MARGIN_MS) return false;
	const price = Big(fill.price);
	return fill.side === "buy" ? price.lte(order.limitPrice) : price.gte(order.limitPrice);
}

/** Order-independent, with multiplicity. A late row can have the very same timestamp as one already accepted. */
function evidenceOf(fills: readonly AccountFill[]): string {
	const rows = fills.map(({ time, oid, tid, cloid, coin, side, size, price }) =>
		JSON.stringify([time, oid, tid, cloid, coin, side, Big(size).toFixed(), Big(price).toFixed()]),
	);
	return createHash("sha256").update(JSON.stringify(rows.sort())).digest("hex");
}

/** Include reviewed rows in each total. Only an unexplained set needs a fingerprint. */
export function findOtherTrades(fills: readonly AccountFill[], ledger: Ledger): JournalRecords["other-trades"] | null {
	const totals = new Map<OrderAttempt, { size: Big; rows: AccountFill[] }>();
	const since = ledger.authorization?.authorizedAt ?? 0;
	const others: AccountFill[] = [];
	for (const fill of fills) {
		const order = fill.cloid === null ? null : ledger.attemptForCloid(fill.cloid);
		if (!order || WITHOUT_FILL.includes(order.state) || !couldFill(order, fill)) {
			if (fill.time > since) others.push(fill);
			continue;
		}
		const total = totals.get(order);
		if (!total) {
			totals.set(order, { size: Big(fill.size), rows: [fill] });
			continue;
		}
		total.size = total.size.plus(fill.size);
		total.rows.push(fill);
	}
	for (const [order, { size, rows }] of totals) {
		if (size.gt(order.filledSize ?? order.size) || rows.some((row) => row.oid !== rows[0].oid)) {
			for (const row of rows) if (row.time > since) others.push(row);
		}
	}
	if (others.length === 0) return null;
	const prior = others.filter((row) => row.time <= ledger.reviewedUntil);
	const unchanged = ledger.reviewedEvidence !== null && evidenceOf(prior) === ledger.reviewedEvidence;
	if (unchanged && prior.length === others.length) return null;
	// A changed history (including a partial roll-off) needs another look at the whole visible set.
	const pending = unchanged ? others.filter((row) => row.time > ledger.reviewedUntil) : others;
	const { coin, side, size, price, time } = pending.reduce((last, fill) => (fill.time > last.time ? fill : last));
	return {
		evidence: evidenceOf(others),
		count: pending.length,
		coin: shortLine(coin).slice(0, MAX_COIN_LENGTH),
		side,
		size: Big(size).toFixed(),
		price: Big(price).toFixed(),
		time,
	};
}

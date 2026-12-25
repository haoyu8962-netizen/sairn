import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import { remainingUntil } from "./admission.ts";
import type { AttemptState, Authorization, Ledger, OrderAttempt, Stop } from "./journal/ledger.ts";
import type { PermitState } from "./journal/permit.ts";
import type { OtherTrades } from "./journal/records.ts";
import { type Limits, MIN_BUY_INTERVAL_MS, MIN_BUY_USD, NO_BUY_BEFORE_EXPIRY_MS } from "./limits.ts";
import { readUsage, type Usage } from "./rules/usage.ts";

export type BuyingState =
	| "allowed"
	| "no-markets"
	| "order-limit"
	| "daily-limit"
	| "order-count-limit"
	| "send-count-limit"
	| "not-authorized"
	/** An order whose outcome nobody knows holds back every buy. */
	| "waiting-for-outcome"
	/** Somebody has to say whether trades that the journal does not know were their own. */
	| "waiting-for-review"
	| "stopped"
	/** The exchange has said that it does not list the key any more, so it takes no order at all, sells included. */
	| "approval-gone"
	/** Whether the permit is there cannot be told right now, and so not whether somebody stopped either. */
	| "permit-unreadable"
	| "expiring"
	| "expired"
	/** The journal cannot be written, so not even a sell is sent. */
	| "journal-unavailable";

export interface ExecutorStatus {
	network: DraftNetwork;
	buying: BuyingState;
	authorization: Authorization | null;
	/**
	 * Null also when only the permit is missing and no executor has recorded it yet, or when this executor stopped and
	 * could not write it down.
	 */
	stop: Stop | null;
	/**
	 * False when a stop that this executor knows of is not on the disk for certain, or not any more: a restart could undo
	 * it. Null when another process asks, which sees only the files: the executor may have stopped without being able to
	 * write it down.
	 */
	isStopDurable: boolean | null;
	/** As in the answer to `stop`, about the last stop and judged now. Null when another process asks. */
	mayOthersBuy: boolean | null;
	/** `isEstimate`: counted on this computer's clock alone, because the exchange's time is not known right now. */
	usage: {
		spentUsd: string;
		remainingUsd: string;
		orders: number;
		sends: number;
		intervalRemainingMs: number;
		isEstimate: boolean;
	};
	limits: Limits;
	unresolved: readonly OrderAttempt[];
	otherTrades: OtherTrades | null;
	recent: readonly OrderAttempt[];
	counts: Readonly<Record<AttemptState, number>>;
	/** The key itself stays valid at the exchange until it is revoked on the web page. */
	shouldRevoke: boolean;
}

export interface BuyingFacts {
	ledger: Ledger;
	permit: PermitState;
	isJournalUsable: boolean;
	/** What the exchange said last when it was asked for the key; false while it has not been, as in another process. */
	isApprovalGone: boolean;
	/** Exchange time; null while it is not known. */
	now: number | null;
	/** This computer's time. */
	wallNow: number;
}

export interface StatusInput extends BuyingFacts {
	isStopDurable: boolean | null;
	mayOthersBuy: boolean | null;
	limits: Limits;
}

const RECENT_ORDERS = 5;

function countByState(orders: readonly OrderAttempt[]): Record<AttemptState, number> {
	const counts = { sending: 0, unknown: 0, executed: 0, rejected: 0, "not-sent": 0, "not-executed": 0 };
	for (const { state } of orders) counts[state] += 1;
	return counts;
}

/** What the authorization, the permit and unknown outcomes allow, as long as the journal can be written. */
function allowedState(
	{ ledger, permit, isApprovalGone, now, wallNow }: BuyingFacts,
	unresolved: readonly OrderAttempt[],
): BuyingState {
	const { authorization, stop } = ledger;
	if (!authorization) return "not-authorized";
	const remaining = remainingUntil(authorization.validUntil, now ?? wallNow, wallNow);
	if (remaining <= 0) return "expired";
	if (stop || permit === "missing") return "stopped";
	if (isApprovalGone) return "approval-gone";
	if (permit === "unreadable") return "permit-unreadable";
	if (remaining <= NO_BUY_BEFORE_EXPIRY_MS) return "expiring";
	if (unresolved.length > 0) return "waiting-for-outcome";
	return ledger.otherTrades ? "waiting-for-review" : "allowed";
}

/** Ledger.unresolved filters all orders. Reuse that result for the decision, the revocation reminder and the list. */
function readPermission(facts: BuyingFacts) {
	const unresolved = facts.ledger.unresolved;
	const state = allowedState(facts, unresolved);
	const permission: BuyingState = facts.isJournalUsable ? state : "journal-unavailable";
	return { permission, unresolved, isOver: state === "stopped" || state === "expired" };
}

/** Permission only. The status also checks whether any buy fits the local limits. */
export function buyingState(facts: BuyingFacts): BuyingState {
	return readPermission(facts).permission;
}

/** The local budget can rule out every order. Only admission can check the actual size, fills and balance. */
function budgetState(limits: Limits, usage: Usage, remaining: Big): BuyingState {
	if (limits.markets.length === 0) return "no-markets";
	if (Big(limits.maxOrderUsd).lt(MIN_BUY_USD)) return "order-limit";
	if (remaining.lt(MIN_BUY_USD)) return "daily-limit";
	if (usage.orders >= limits.maxDailyBuyOrders) return "order-count-limit";
	if (usage.sends >= limits.maxDailyBuySends) return "send-count-limit";
	return "allowed";
}

/** What the journal and the permit say now; it reads and writes nothing, so any process may ask. */
export function describeStatus(input: StatusInput): ExecutorStatus {
	const { ledger, limits, wallNow, isStopDurable, mayOthersBuy } = input;
	const now = input.now ?? wallNow;
	const { permission, unresolved, isOver } = readPermission(input);
	const usage = readUsage(ledger.orders, now, wallNow);
	const remaining = Big(limits.maxDailyBuyUsd).minus(usage.spentUsd);
	return {
		network: ledger.network,
		buying: permission === "allowed" ? budgetState(limits, usage, remaining) : permission,
		authorization: ledger.authorization,
		stop: ledger.stop,
		isStopDurable,
		mayOthersBuy,
		usage: {
			spentUsd: usage.spentUsd.toFixed(),
			remainingUsd: remaining.gt(0) ? remaining.toFixed() : "0",
			orders: usage.orders,
			sends: usage.sends,
			intervalRemainingMs: Math.max(0, MIN_BUY_INTERVAL_MS - usage.sinceLast),
			isEstimate: input.now === null,
		},
		limits,
		unresolved,
		otherTrades: ledger.otherTrades,
		recent: ledger.orders.slice(-RECENT_ORDERS),
		counts: countByState(ledger.orders),
		shouldRevoke: isOver || isStopDurable === false,
	};
}

import type { StandingSnapshot } from "./exchange-port.ts";
import { type Authorization, isUnresolved, type OrderAttempt } from "./journal/ledger.ts";
import { type Limits, MIN_REQUEST_BUDGET, NO_BUY_BEFORE_EXPIRY_MS } from "./limits.ts";
import type { Readings } from "./readings.ts";
import { refuse } from "./refusal.ts";
import type { OrderRequest } from "./request.ts";
import { waitForNextSell } from "./rules/expiry.ts";
import { readReferencePrices } from "./rules/price.ts";
import { type PlannedOrder, planSpotOrder } from "./rules/spot-order.ts";

/** The only account mode the limits were designed and measured for (Standard on the exchange's page). */
const REQUIRED_MODE = "disabled";

export interface AdmissionInput {
	request: OrderRequest;
	readings: Readings;
	/** Its end already is the earliest one the exchange has listed. */
	authorization: Authorization;
	/** Every order in the journal. */
	orders: readonly OrderAttempt[];
	limits: Limits;
	/** Exchange time. */
	now: number;
	/** This computer's time. */
	wallNow: number;
}

export interface AdmittedOrder extends PlannedOrder {
	mark: string;
	book: string;
}

/** What is left of an authorization on the clock that is ahead: the exchange does not enforce the date itself. */
export function remainingUntil(validUntil: number, now: number, wallNow: number): number {
	return validUntil - Math.max(now, wallNow);
}

export function checkMode({ mode }: Pick<StandingSnapshot, "mode">): void {
	if (mode !== REQUIRED_MODE) refuse("ACCOUNT_MODE", { mode, required: REQUIRED_MODE });
}

/** What the exchange says about the account has to allow buying. */
export function checkStanding({ mode, requestBudget, legalAllowed }: StandingSnapshot): void {
	if (typeof legalAllowed !== "boolean" || !Number.isSafeInteger(requestBudget)) {
		refuse("DATA_UNAVAILABLE", { source: "account" });
	}
	if (!legalAllowed) refuse("LEGAL_NOT_ALLOWED");
	checkMode({ mode });
	if (requestBudget < MIN_REQUEST_BUDGET) {
		refuse("REQUEST_BUDGET", { left: String(requestBudget), required: String(MIN_REQUEST_BUDGET) });
	}
}

function checkBuy({ request, readings, authorization, orders, limits, now, wallNow }: AdmissionInput): void {
	if (!limits.markets.includes(request.market)) {
		refuse("MARKET_NOT_ALLOWED", { market: request.market, allowed: limits.markets.join(", ") });
	}
	const unresolved = orders.find(isUnresolved);
	if (unresolved) refuse("PENDING_UNKNOWN", { side: "buy", requestId: unresolved.requestId });
	const { validUntil } = authorization;
	if (!(remainingUntil(validUntil, now, wallNow) > NO_BUY_BEFORE_EXPIRY_MS)) {
		refuse("AUTH_EXPIRING", { validUntil: String(validUntil) });
	}
	const { standing, activity } = readings.buyer ?? refuse("DATA_UNAVAILABLE", { source: "account" });
	checkStanding(standing);
	// The executor's own orders never rest, so any open one was placed by somebody else.
	if (activity.openOrders !== 0) refuse("OPEN_ORDERS", { count: String(activity.openOrders) });
}

/** A second sell of the same coins could be meant for a position that the first one has just closed. */
function checkSell({ request, orders, now, wallNow }: AdmissionInput): void {
	for (const order of orders) {
		if (!isUnresolved(order) || order.side !== "sell" || order.market !== request.market) continue;
		const wait = waitForNextSell(order, now, wallNow);
		if (wait > 0) refuse("PENDING_UNKNOWN", { side: "sell", requestId: order.requestId }, wait);
	}
}

/** Judges every rule once, on one set of readings and at one moment, and returns the order to send. */
export function admitOrder(input: AdmissionInput): AdmittedOrder {
	const { request, readings, authorization, orders, limits, now, wallNow } = input;
	const { market, snapshot, balances } = readings;
	if (remainingUntil(authorization.validUntil, now, wallNow) <= 0) {
		refuse("AUTH_EXPIRED", { validUntil: String(authorization.validUntil) });
	}
	if (request.side === "buy") checkBuy(input);
	else checkSell(input);
	const references = readReferencePrices(request.side, snapshot);
	if (!references) return refuse("DATA_UNAVAILABLE", { source: "market" });
	const fills = readings.buyer?.activity.fills ?? [];
	const planned = planSpotOrder({ request, market, references, balances, orders, fills, limits, now, wallNow });
	return { ...planned, mark: references.mark.toFixed(), book: references.book.toFixed() };
}

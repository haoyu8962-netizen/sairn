import type { AccountSnapshot, PermissionSnapshot } from "./exchange-port.ts";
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
	/** Null for a sell: nobody needs a permission to reduce risk. */
	permissions: PermissionSnapshot | null;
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

function checkPermissions(permissions: PermissionSnapshot, { authorization, now, wallNow }: AdmissionInput): void {
	if (typeof permissions.legalAllowed !== "boolean") refuse("DATA_UNAVAILABLE", { source: "permissions" });
	if (permissions.agentValidUntil === null) refuse("NOT_AUTHORIZED", { reason: "agent-not-listed" });
	const { validUntil } = authorization;
	if (!(remainingUntil(validUntil, now, wallNow) > NO_BUY_BEFORE_EXPIRY_MS)) {
		refuse("AUTH_EXPIRING", { validUntil: String(validUntil) });
	}
	if (!permissions.legalAllowed) refuse("LEGAL_NOT_ALLOWED");
}

function checkAccount({ mode, requestBudget }: AccountSnapshot): void {
	if (!Number.isSafeInteger(requestBudget)) refuse("DATA_UNAVAILABLE", { source: "account" });
	if (mode !== REQUIRED_MODE) refuse("ACCOUNT_MODE", { mode, required: REQUIRED_MODE });
	if (requestBudget < MIN_REQUEST_BUDGET) {
		refuse("REQUEST_BUDGET", { left: String(requestBudget), required: String(MIN_REQUEST_BUDGET) });
	}
}

function checkBuy(input: AdmissionInput): void {
	const { request, readings, permissions, orders, limits } = input;
	if (!limits.markets.includes(request.market)) {
		refuse("MARKET_NOT_ALLOWED", { market: request.market, allowed: limits.markets.join(", ") });
	}
	const unresolved = orders.find(isUnresolved);
	if (unresolved) refuse("PENDING_UNKNOWN", { side: "buy", requestId: unresolved.requestId });
	checkPermissions(permissions ?? refuse("DATA_UNAVAILABLE", { source: "permissions" }), input);
	checkAccount(readings.account);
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
	const { market, snapshot, account } = readings;
	if (remainingUntil(authorization.validUntil, now, wallNow) <= 0) {
		refuse("AUTH_EXPIRED", { validUntil: String(authorization.validUntil) });
	}
	if (request.side === "buy") checkBuy(input);
	else checkSell(input);
	const references = readReferencePrices(request.side, snapshot);
	if (!references) return refuse("DATA_UNAVAILABLE", { source: "market" });
	const planned = planSpotOrder({ request, market, references, account, orders, limits, now, wallNow });
	return { ...planned, mark: references.mark.toFixed(), book: references.book.toFixed() };
}

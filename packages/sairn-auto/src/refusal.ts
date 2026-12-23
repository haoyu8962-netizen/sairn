/**
 * Why a request was turned down. A refusal means that this call sent nothing, not that the request was never sent: after
 * `IN_PROGRESS`, `JOURNAL_UNAVAILABLE` or `DUPLICATE_ORDER` an earlier call may have. The same request must then be
 * asked again under its own ID, never under a new one.
 */
export type RefusalCode =
	| "INVALID_REQUEST"
	| "REQUEST_ID_REUSED"
	| "CLOSED"
	| "BUSY"
	| "IN_PROGRESS"
	| "JOURNAL_UNAVAILABLE"
	| "LIMITS_UNREADABLE"
	| "NOT_AUTHORIZED"
	| "AUTH_EXPIRED"
	| "AUTH_EXPIRING"
	| "STOPPED"
	| "PENDING_UNKNOWN"
	| "DATA_UNAVAILABLE"
	| "LEGAL_NOT_ALLOWED"
	| "ACCOUNT_MODE"
	| "REQUEST_BUDGET"
	| "MARKET_NOT_ALLOWED"
	| "PRICE_OFF_TICK"
	| "PRICE_OUT_OF_RANGE"
	| "SIZE_PRECISION"
	| "BELOW_MINIMUM"
	| "ORDER_LIMIT"
	| "DAILY_LIMIT"
	| "TOO_FREQUENT"
	| "INSUFFICIENT_BALANCE"
	| "DUPLICATE_ORDER"
	| "NOT_SENT"
	| "CANNOT_SETTLE"
	| "AGENT_REUSED"
	| "ACCOUNT_MISMATCH";

export interface Refusal {
	code: RefusalCode;
	/** Machine-readable facts for the message: limits, amounts, field names. Never a sentence. */
	detail: Readonly<Record<string, string>>;
	/** When the same request may succeed without any change, if that is known. */
	retryAfterMs?: number;
}

export function refusal(
	code: RefusalCode,
	detail: Readonly<Record<string, string>> = {},
	retryAfterMs?: number,
): Refusal {
	return retryAfterMs === undefined ? { code, detail } : { code, detail, retryAfterMs: Math.max(0, retryAfterMs) };
}

/** Carries a refusal out of nested steps; the pipeline turns it back into an answer. */
export class RefusedError extends Error {
	readonly refusal: Refusal;

	constructor(reason: Refusal) {
		super(reason.code);
		this.name = "RefusedError";
		this.refusal = reason;
	}
}

export function refuse(code: RefusalCode, detail?: Readonly<Record<string, string>>, retryAfterMs?: number): never {
	throw new RefusedError(refusal(code, detail, retryAfterMs));
}

import type { ExplicitApprovalDelivery } from "@/hooks/wallet/explicit-approval-delivery";
import { isExchangeRequestStoppedBeforeSending, isWalletRejectionError } from "@/lib/errors/action-error";
import { TradingRegionBlockedError } from "@/lib/geo/trading-region";

const MAX_WALLET_ERROR_DEPTH = 6;

/**
 * Raised before the approval reached the exchange:
 * - `LegalActionNotAllowedError`: the legal check refused the owner or could not verify it (terms not accepted,
 *   blocked, timeout, rate limit, offline), before signing or in `beforeSubmit` after it;
 * - `WalletAccountMismatchError`: the address recovered from the signature is not the owner, so the signature is
 *   discarded (`assertTypedDataSignedBy`);
 * - `ValidationError`: the SDK rejected the parameters before signing (`parse` in `approveAgent`).
 */
const NOT_SENT_ERROR_NAMES = new Set(["LegalActionNotAllowedError", "ValidationError", "WalletAccountMismatchError"]);

export type ApiWalletApprovalFailure =
	| { kind: "not-sent"; reason: unknown }
	| { kind: "wallet-rejected" }
	| { kind: "exchange-rejected" }
	| { kind: "maybe-sent" };

/**
 * What a failed approval means for the action. Hyperliquid's own answer (`ApiRequestError`) is an exchange
 * rejection whatever else is known. Next, `delivery`, what the approval hook recorded about its transport
 * (`explicit-approval-delivery.ts`), decides: a request the transport was asked to send may have been executed, so
 * it is reconciled even when its error text reads like a wallet rejection, and nothing the transport was never asked
 * to send can have reached Hyperliquid. Without a record the error itself decides: a known not-sent error
 * (`findApiWalletApprovalNotSentError`) or a wallet rejection; anything else may have been sent.
 */
export function classifyApiWalletApprovalFailure(
	error: unknown,
	delivery: ExplicitApprovalDelivery | undefined,
): ApiWalletApprovalFailure {
	if (isApiWalletExchangeRejection(error)) return { kind: "exchange-rejected" };
	if (delivery === "maybe-sent") return { kind: "maybe-sent" };
	const notSentError = findApiWalletApprovalNotSentError(error);
	if (notSentError) return { kind: "not-sent", reason: notSentError };
	if (isWalletRejectionError(error)) return { kind: "wallet-rejected" };
	if (delivery === "not-sent") return { kind: "not-sent", reason: error };
	return { kind: "maybe-sent" };
}

/**
 * The error that proves an API wallet approval stopped before it was sent, or undefined when it may have been sent.
 * Besides the names above it accepts the regional refusal and everything `isExchangeRequestStoppedBeforeSending`
 * accepts (the start deadline of ADR 0053, an invalidated request). The SDK wraps whatever a signer throws in an
 * `AbstractWalletError` and keeps it as `cause`; the search follows that wrapper and nothing else, up to six levels,
 * so an ambiguous transport or response error is never read as not sent because of its cause.
 */
export function findApiWalletApprovalNotSentError(error: unknown): object | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < MAX_WALLET_ERROR_DEPTH && isRecord(current); depth += 1) {
		if (current instanceof TradingRegionBlockedError) return current;
		if (typeof current.name === "string" && NOT_SENT_ERROR_NAMES.has(current.name)) return current;
		if (isExchangeRequestStoppedBeforeSending(current)) return current;
		if (current.name !== "AbstractWalletError") return undefined;
		current = current.cause;
	}
	return undefined;
}

/** Hyperliquid answered the signed approval with an error, so it was received and refused. */
export function isApiWalletExchangeRejection(error: unknown): boolean {
	return error instanceof Error && error.name === "ApiRequestError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

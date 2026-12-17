/**
 * Business errors a tool returns (plan §14.1 and §14.7): `isError: true` with `{ code, message, next }` as JSON text
 * and no `structuredContent`, because the payload does not follow the tool's `outputSchema`.
 *
 * The plan's table covers what the AI should do with each code. The upstream codes (`UPSTREAM_*`),
 * `RESULT_TOO_LARGE` and `INTERNAL_ERROR` are this package's additions for the ways the public `/info` interface or
 * the server itself can fail; none of them ever carries a made-up value.
 */
export const TOOL_ERROR_CODES = [
	"INVALID_ARGUMENT",
	"AMBIGUOUS_MARKET",
	"MARKET_NOT_FOUND",
	"MARKET_NOT_ALLOWED",
	"MIN_NOTIONAL",
	"PRICE_DEVIATION",
	"STALE_DATA",
	"ACCOUNT_NOT_SET",
	"RATE_LIMITED",
	"UPSTREAM_TIMEOUT",
	"UPSTREAM_ERROR",
	"UPSTREAM_INVALID",
	"RESULT_TOO_LARGE",
	"INTERNAL_ERROR",
] as const;

export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number];

export type ToolErrorDetails = Record<string, unknown>;

export interface ToolErrorPayload extends ToolErrorDetails {
	code: ToolErrorCode;
	message: string;
	next: string;
}

export class ToolError extends Error {
	readonly code: ToolErrorCode;
	readonly next: string;
	readonly details: ToolErrorDetails;

	constructor(code: ToolErrorCode, message: string, next: string, details: ToolErrorDetails = {}) {
		super(message);
		this.name = "ToolError";
		this.code = code;
		this.next = next;
		this.details = details;
	}

	toPayload(): ToolErrorPayload {
		return { ...this.details, code: this.code, message: this.message, next: this.next };
	}
}

export function invalidArgument(message: string, details: ToolErrorDetails = {}): ToolError {
	return new ToolError("INVALID_ARGUMENT", message, "Fix the arguments as described and call the tool again.", details);
}

/** Anything that is not a ToolError becomes INTERNAL_ERROR: its message may hold internal details and is never shown. */
export function toToolError(error: unknown): ToolError {
	if (error instanceof ToolError) return error;
	return new ToolError(
		"INTERNAL_ERROR",
		"Sairn could not complete this request.",
		"Try again once. If it fails again, tell the user to check the data in Sairn directly.",
	);
}

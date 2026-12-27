import { reportClientError } from "@/lib/error-reporting/client";

let compactChannelsDisabled = false;
let fallbackReported = false;

// The two texts with which the pinned SDK rejects a request that never got an answer.
const LOST_REQUEST = /^(?:WebSocket connection closed|Request timed out)/;

/**
 * Whether an error of `pac`/`sac` says that the channel itself does not work. A request lost with its connection or
 * left without an answer does not: the store subscribes again by itself. Every other error, any answer of the server
 * included, moves the page to the plain channels.
 */
export function isCompactMarketCtxsFailure(error: unknown): boolean {
	if (error === null || error === undefined) return false;
	return !(error instanceof Error && error.name === "WebSocketRequestError" && LOST_REQUEST.test(error.message));
}

/**
 * Once a compact `pac`/`sac` stream fails, the plain all-market channels serve the rest of the page
 * session: the decision outlives `MarketsInfoProvider`, which remounts on document-route navigation.
 * The failure is reported once so the receiver shows how often browsers take the fallback.
 */
export function isCompactMarketCtxsDisabled(): boolean {
	return compactChannelsDisabled;
}

export function disableCompactMarketCtxs(error: unknown): void {
	compactChannelsDisabled = true;
	if (fallbackReported) return;
	fallbackReported = true;
	reportClientError(error, { kind: "market_ctxs_compact_fallback" });
}

let fastFallbackReported = false;

/**
 * Reports, once per page, that `fastAssetCtxs` was locked on its connection and the market rows took
 * their prices from the context channels instead.
 */
export function reportFastMarketPricesFallback(error: unknown): void {
	if (fastFallbackReported) return;
	fastFallbackReported = true;
	reportClientError(error, { kind: "market_ctxs_fast_fallback" });
}

import { WebSocketRequestError } from "@nktkas/hyperliquid";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reportClientError = vi.fn();
vi.mock("@/lib/error-reporting/client", () => ({ reportClientError }));

describe("compact market context fallback", () => {
	beforeEach(() => {
		vi.resetModules();
		reportClientError.mockReset();
	});

	it("stays disabled for the page session and reports the first failure only", async () => {
		const module = await import("@/lib/hyperliquid/markets/market-ctxs-fallback");
		expect(module.isCompactMarketCtxsDisabled()).toBe(false);
		const first = new Error("first");
		module.disableCompactMarketCtxs(first);
		module.disableCompactMarketCtxs(new Error("second"));
		expect(module.isCompactMarketCtxsDisabled()).toBe(true);
		expect(reportClientError).toHaveBeenCalledTimes(1);
		expect(reportClientError).toHaveBeenCalledWith(first, { kind: "market_ctxs_compact_fallback" });
	});

	it("reports the first locked fast price stream of the page only", async () => {
		const module = await import("@/lib/hyperliquid/markets/market-ctxs-fallback");
		const first = new Error("first");
		module.reportFastMarketPricesFallback(first);
		module.reportFastMarketPricesFallback(new Error("second"));
		expect(reportClientError).toHaveBeenCalledExactlyOnceWith(first, { kind: "market_ctxs_fast_fallback" });
	});

	it.each([
		["a lost connection", new WebSocketRequestError("WebSocket connection closed"), false],
		["a request without an answer", new WebSocketRequestError("Request timed out after 10000 ms"), false],
		[
			"a connection that closed before the request left",
			new WebSocketRequestError("WebSocket connection closed before the request was sent"),
			false,
		],
		["no error", undefined, false],
		[
			"a channel the server does not know",
			new WebSocketRequestError('Error parsing JSON into valid websocket request: {"method":"subscribe"}'),
			true,
		],
		[
			"a subscription the server still holds after a late answer",
			new WebSocketRequestError('Already subscribed: {"type":"pac"}'),
			true,
		],
		["a refusal in other words", new WebSocketRequestError("Unknown channel: {}"), true],
		["a frame that does not decode", new Error("Invalid compact frame"), true],
		["the store's cooldown", new Error("Reconnect cooldown active"), true],
	])("decides for %s whether the channel itself failed", async (_case, error, failed) => {
		const module = await import("@/lib/hyperliquid/markets/market-ctxs-fallback");
		expect(module.isCompactMarketCtxsFailure(error)).toBe(failed);
	});
});

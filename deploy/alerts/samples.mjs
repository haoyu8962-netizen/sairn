// Log lines as the functions write them, and the filters of `config.mjs` that must match each. The tests check that the
// real code still writes lines of this shape; `operate.mjs check-filters` has AWS match them.
import { CRASH_KINDS, GEO_OUTAGES, MCP_LOG_GROUP, RELAY_LOG_GROUP, WEB_LOG_GROUP } from "./config.mjs";

export function mcpRequest({ errorCodes = [null], ...fields } = {}) {
	return JSON.stringify({
		event: "mcp_request",
		route: "mainnet",
		method: "POST",
		status: 200,
		outcome: "ok",
		durationMs: 412,
		toolCalls: errorCodes.map((errorCode) => ({ tool: "get_account", durationMs: 398, errorCode })),
		upstreamRequests: 0,
		...fields,
	});
}

/** What `console.warn` and `console.error` become in a function whose log format is text, Lambda's default. */
export function throughConsole(level, line) {
	return `2026-12-24T01:23:45.678Z\t11111111-2222-4333-8444-555555555555\t${level}\t${line}`;
}

export const geoFailure = (reason, route = "geo") => throughConsole("WARN", JSON.stringify({ event: "geo_lookup_failure", route, reason, cacheHit: false, upstreamStatus: null, clientPrefix: null }));
export const browserReport = (kind) => throughConsole("ERROR", JSON.stringify({ event: "client_runtime_error", receivedAt: "2026-12-24T01:23:45.678Z", release: "r", build: "b", kind }));

const sample = (line, ...matches) => ({ line, matches });

export const SAMPLES = Object.freeze({
	[MCP_LOG_GROUP]: [
		sample('{"event":"mcp_start","config":"ok"}'),
		sample('{"event":"mcp_start","config":"info-source-invalid"}', "McpInternal:start"),
		sample(mcpRequest(), "McpRequests"),
		sample(mcpRequest({ upstreamRequests: 5 }), "McpRequests", "McpUpstreamRequests"),
		sample(mcpRequest({ route: "testnet", upstreamRequests: 5 }), "McpRequests"),
		sample(mcpRequest({ route: "healthz", method: "GET", errorCodes: [], durationMs: 0 }), "McpHealthChecks"),
		sample(mcpRequest({ errorCodes: ["RATE_LIMITED"], upstreamRequests: 3 }), "McpRequests", "McpRateLimited", "McpUpstreamRequests"),
		sample(mcpRequest({ errorCodes: [null, "RATE_LIMITED"] }), "McpRequests", "McpRateLimited"),
		sample(mcpRequest({ errorCodes: [null, null, "INTERNAL_ERROR"] }), "McpRequests", "McpInternal:tool"),
		sample(mcpRequest({ errorCodes: ["UPSTREAM_ERROR"] }), "McpRequests", "McpUpstreamFailed:error"),
		sample(mcpRequest({ errorCodes: ["UPSTREAM_TIMEOUT"] }), "McpRequests", "McpUpstreamFailed:timeout"),
		sample(mcpRequest({ errorCodes: ["UPSTREAM_INVALID"] }), "McpRequests", "McpUpstreamFailed:invalid"),
		sample(mcpRequest({ errorCodes: ["STALE_DATA"] }), "McpRequests", "McpUpstreamFailed:stale"),
		sample(mcpRequest({ errorCodes: ["INVALID_ARGUMENT"] }), "McpRequests"),
		sample(mcpRequest({ status: 504, outcome: "timeout", errorCodes: [], durationMs: 20_000 }), "McpRequests", "McpUpstreamFailed:late", "McpSlow"),
		sample(mcpRequest({ status: 502, outcome: "handler-error", errorCodes: [] }), "McpRequests", "McpInternal:outcome"),
		sample(mcpRequest({ status: 500, outcome: "internal-error", errorCodes: [] }), "McpRequests", "McpInternal:outcome"),
		sample(mcpRequest({ route: "unknown", status: 503, outcome: "config-invalid", errorCodes: [], durationMs: 0 }), "McpInternal:outcome"),
		sample(mcpRequest({ route: "unknown", status: 403, outcome: "forbidden-edge", errorCodes: [], durationMs: 0 })),
		sample(mcpRequest({ durationMs: 10_001 }), "McpRequests", "McpSlow"),
		sample(mcpRequest({ durationMs: 10_000 }), "McpRequests"),
	],
	[WEB_LOG_GROUP]: [
		...GEO_OUTAGES.map((reason) => sample(geoFailure(reason), `GeoOutages:${reason}`)),
		sample(geoFailure("budget_exhausted"), "GeoBudget"),
		...CRASH_KINDS.map((kind) => sample(browserReport(kind), `BrowserCrashes:${kind}`)),
		...["react_recoverable", "orderbook_l2_fallback", "legal_status_check", "deposit_submission"].map((kind) => sample(browserReport(kind))),
		sample(throughConsole("ERROR", '{"event":"api_handler_failure","path":"/api/geo","message":"Error"}'), "WebFailures"),
		sample("REPORT RequestId: 11111111-2222-4333-8444-555555555555\tDuration: 3.52 ms\tBilled Duration: 4 ms"),
	],
	[RELAY_LOG_GROUP]: [sample('{"event":"geo_probe","ok":true}', "GeoProbeAnswers"), sample('{"event":"geo_probe","ok":false}', "GeoProbeFailures")],
});

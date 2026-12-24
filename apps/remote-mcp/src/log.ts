/**
 * The function's only log lines: one per instance when it starts, one per request. Each is built from a fixed set of
 * fields whose values are either enumerations or numbers, so a request body, a header value, a query string, an account address, a tool argument or a result can
 * never reach it, whatever the request or the error carried.
 */

import type { ConfigProblem } from "./config.ts";

export type RouteName = "healthz" | "mainnet" | "testnet" | "unknown";

export type RequestOutcome =
	| "ok"
	| "config-invalid"
	| "forbidden-edge"
	| "forbidden-origin"
	| "not-found"
	| "method-not-allowed"
	| "unsupported-encoding"
	| "bad-request"
	| "payload-too-large"
	| "timeout"
	| "handler-error"
	| "internal-error";

export interface ToolCallRecord {
	tool: string;
	durationMs: number | null;
	errorCode: string | null;
}

export interface RequestLogRecord {
	route: RouteName;
	method: "GET" | "POST" | "other";
	status: number;
	outcome: RequestOutcome;
	durationMs: number;
	toolCalls: readonly ToolCallRecord[];
	/** How often Hyperliquid, or the source in its place, was asked: what a paid source counts. */
	upstreamRequests: number;
}

/**
 * The seven stage-1 tools and the error codes they report (`TOOLS` and `TOOL_ERROR_CODES` of `@sairn/agent`). The log
 * keeps only these exact values, so a field can never carry text a user or an upstream answer supplied, however it
 * is shaped. `official-client.test.ts` fails when the package is present and its lists differ from these.
 */
export const TOOL_NAMES = [
	"get_markets",
	"get_quote",
	"get_candles",
	"get_account",
	"get_history",
	"draft_order",
	"get_order_status",
] as const;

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

const KNOWN_TOOLS: ReadonlySet<string> = new Set(TOOL_NAMES);
const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set(TOOL_ERROR_CODES);

function readNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

/** Keeps a tool name and an error code only when they are one of the listed values; anything else is replaced. */
export function sanitizeToolCall(event: unknown): ToolCallRecord {
	const record = typeof event === "object" && event !== null ? (event as Record<string, unknown>) : {};
	const tool = typeof record.tool === "string" && KNOWN_TOOLS.has(record.tool) ? record.tool : "other";
	let errorCode: string | null = null;
	if (record.errorCode !== undefined) {
		errorCode =
			typeof record.errorCode === "string" && KNOWN_ERROR_CODES.has(record.errorCode) ? record.errorCode : "OTHER";
	}
	return { tool, durationMs: readNumber(record.durationMs), errorCode };
}

export function logMethod(method: string): RequestLogRecord["method"] {
	return method === "GET" || method === "POST" ? method : "other";
}

export function formatRequestLog(record: RequestLogRecord): string {
	return JSON.stringify({
		event: "mcp_request",
		route: record.route,
		method: record.method,
		status: record.status,
		outcome: record.outcome,
		durationMs: Math.round(record.durationMs),
		toolCalls: record.toolCalls.map((call) => ({
			tool: call.tool,
			durationMs: call.durationMs,
			errorCode: call.errorCode,
		})),
		upstreamRequests: record.upstreamRequests,
	});
}

export type LogSink = (line: string) => void;

export const stdoutSink: LogSink = (line) => {
	process.stdout.write(`${line}\n`);
};

/**
 * The instance's start line: whether the configuration was usable and, when not, which setting was wrong (a fixed
 * name, never a value). It goes through the sink, not `console`, so silencing the console does not hide it.
 */
export function formatStartLog(config: "ok" | ConfigProblem): string {
	return JSON.stringify({ event: "mcp_start", config });
}

/**
 * Turns every function of the console into a no-op for the life of the instance (`log`, `error`, `dir`, `table`,
 * `trace`, `group`, `time`, ... whatever this Node version defines). The function's own lines go through
 * `stdoutSink`; this keeps a dependency that logs a request, an argument or an error message through `console` out
 * of the logs. `silence-console.ts` calls it before any other module of the bundle is evaluated.
 */
export function silenceConsole(target: object = console): void {
	const record = target as Record<string, unknown>;
	for (const name of Object.keys(record)) {
		if (typeof record[name] === "function") record[name] = () => {};
	}
}

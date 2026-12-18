import { AsyncLocalStorage } from "node:async_hooks";
import { sanitizeToolCall, type ToolCallRecord } from "./log.ts";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** What belongs to one HTTP request: its deadline and the tool calls it made. Nothing here outlives the request. */
export interface RequestScope {
	readonly signal: AbortSignal;
	readonly toolCalls: ToolCallRecord[];
	/** Reads the monotonic clock and aborts `signal` when the request's deadline has passed, even if no timer fired. */
	readonly checkDeadline?: () => void;
}

/** Tool calls recorded per request; a request that makes more is cut short in the log line, never in the answer. */
export const MAX_LOGGED_TOOL_CALLS = 20;

const storage = new AsyncLocalStorage<RequestScope>();

export function runInRequestScope<T>(scope: RequestScope, run: () => Promise<T>): Promise<T> {
	return storage.run(scope, run);
}

export class OutsideRequestScopeError extends Error {
	constructor() {
		super("Upstream requests are only made while an HTTP request is being answered.");
		this.name = "OutsideRequestScopeError";
	}
}

/**
 * The upstream `fetch` the MCP handler receives. The handler is built once per instance and shared by every request,
 * so the request it serves is read from the async context: each upstream request is aborted when that request's
 * deadline passes, and a request started outside any HTTP request (after the answer was sent) is refused.
 */
export function createScopedFetch(base: FetchLike): FetchLike {
	return (input, init) => {
		const scope = storage.getStore();
		if (!scope) return Promise.reject(new OutsideRequestScopeError());
		scope.checkDeadline?.();
		if (scope.signal.aborted) return Promise.reject(scope.signal.reason);
		const signal = init.signal ? AbortSignal.any([init.signal, scope.signal]) : scope.signal;
		return base(input, { ...init, signal });
	};
}

/** The `onToolCall` observer the MCP handler receives; it files the event under the request being answered. */
export function recordToolCall(event: unknown): void {
	const scope = storage.getStore();
	if (!scope || scope.toolCalls.length >= MAX_LOGGED_TOOL_CALLS) return;
	scope.toolCalls.push(sanitizeToolCall(event));
}

import { createHash, timingSafeEqual } from "node:crypto";
import { EDGE_SECRET_HEADER, type InfoSourceConfig, type Network, type RemoteMcpConfig } from "./config.ts";
import { formatRequestLog, type LogSink, logMethod, type RequestOutcome, type RouteName, stdoutSink } from "./log.ts";
import {
	createScopedFetch,
	type FetchLike,
	type RequestWork,
	recordToolCall,
	runInRequestScope,
} from "./request-scope.ts";

/** Largest request body accepted; every MCP message of the seven tools fits in a few hundred bytes. */
export const MAX_REQUEST_BODY_BYTES = 64 * 1024;
/** Total time for one HTTP request, from the first byte read to the answer (plan §14.1). */
export const REQUEST_TIME_LIMIT_MS = 20_000;
/** Kept free before the Lambda's own timeout so the function always answers and logs before it is stopped. */
export const LAMBDA_DEADLINE_MARGIN_MS = 1_000;
/** A function URL answer is limited to 6 MB; the tools keep every result under 40,000 characters. */
export const MAX_RESPONSE_BODY_BYTES = 4 * 1024 * 1024;

/** The headers the MCP handler sees. Everything else (the edge secret, cookies, forwarding headers) stays here. */
export const FORWARDED_HEADERS = ["accept", "content-type", "mcp-protocol-version", "mcp-method", "mcp-name"] as const;

const INTERNAL_ORIGIN = "https://remote-mcp.internal";

export interface McpHandlerOptions {
	network: Network;
	appOrigin: string;
	infoSource?: InfoSourceConfig;
	fetch: FetchLike;
	onToolCall: (event: unknown) => void;
}

export type McpHandler = (request: Request) => Promise<Response>;
export type CreateMcpHandler = (options: McpHandlerOptions) => McpHandler;

export interface RemoteMcpEntryOptions {
	config: RemoteMcpConfig;
	/** `createMcpRequestHandler` from `@sairn/agent/mcp`; tests pass a local fake. Called once per network. */
	createHandler: CreateMcpHandler;
	/** The upstream fetch the handler's requests go through; defaults to the global `fetch`. */
	fetch?: FetchLike;
	log?: LogSink;
	timeoutMs?: number;
	maxBodyBytes?: number;
	/** Monotonic milliseconds for durations; defaults to `performance.now`. */
	monotonicNow?: () => number;
}

export interface RequestContext {
	/** Milliseconds the platform still allows this invocation (Lambda's `getRemainingTimeInMillis`), read just before the call. */
	remainingTimeMs?: number;
	/**
	 * The request target's path exactly as the client sent it (Lambda's `rawPath`), before any URL normalisation. Routes
	 * are matched against it character for character; without it the path of `request.url` is used.
	 */
	rawPath?: string;
}

export type RemoteMcpEntry = (request: Request, context?: RequestContext) => Promise<Response>;

/** A refusal decided from the request line and headers alone, before any body is read. */
export interface Refusal {
	outcome: RequestOutcome;
	status: number;
	code: string;
	message: string;
	headers?: Record<string, string>;
}

interface Answer {
	outcome: RequestOutcome;
	response: Response;
}

class RequestTimeoutError extends Error {
	constructor() {
		super("The request took longer than its time limit.");
		this.name = "RequestTimeoutError";
	}
}

class RequestEndedError extends Error {
	constructor() {
		super("The request has been answered.");
		this.name = "RequestEndedError";
	}
}

export const BASE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { ...BASE_HEADERS, "content-type": "application/json", ...headers },
	});
}

function refusal(
	outcome: RequestOutcome,
	status: number,
	code: string,
	message: string,
	headers?: Record<string, string>,
): Refusal {
	return { outcome, status, code, message, headers };
}

export const REFUSALS = {
	forbiddenEdge: refusal("forbidden-edge", 403, "forbidden", "Forbidden."),
	malformedHeader: refusal("bad-request", 400, "bad_request", "A request header is malformed."),
	malformedBody: refusal("bad-request", 400, "bad_request", "The request body is malformed."),
	payloadTooLarge: refusal("payload-too-large", 413, "payload_too_large", "The request body is too large."),
	timeout: refusal("timeout", 504, "timeout", "The request took too long. Try again."),
} as const;

function answerOf(value: Refusal): Answer {
	return {
		outcome: value.outcome,
		response: jsonResponse(value.status, { error: { code: value.code, message: value.message } }, value.headers),
	};
}

function errorAnswer(
	outcome: RequestOutcome,
	status: number,
	code: string,
	message: string,
	headers?: Record<string, string>,
): Answer {
	return answerOf(refusal(outcome, status, code, message, headers));
}

/** The only paths the function answers, compared with the raw request path character for character. */
const ROUTES: ReadonlyMap<string, Exclude<RouteName, "unknown">> = new Map([
	["/healthz", "healthz"],
	["/v1/mainnet", "mainnet"],
	["/v1/testnet", "testnet"],
]);

/** The path a route is served at; the only path the handler and the internal request ever see. */
export function pathOf(route: Exclude<RouteName, "unknown">): string {
	return route === "healthz" ? "/healthz" : `/v1/${route}`;
}

export function routeOf(rawPath: string): RouteName {
	return ROUTES.get(rawPath) ?? "unknown";
}

function digest(value: string): Buffer {
	return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Compares the presented value with the configured secret through fixed-length digests, so neither the length nor the
 * content of a guess changes how long the comparison takes.
 */
export function edgeSecretMatches(presented: string | null, secret: string): boolean {
	const equal = timingSafeEqual(digest(presented ?? ""), digest(secret));
	return presented !== null && equal;
}

/** The request line and the headers the checks read, each a single value or null when absent. */
export interface RequestLine {
	rawPath: string;
	method: string;
	origin: string | null;
	contentEncoding: string | null;
	contentLength: string | null;
}

export type LineCheck = { ok: true; route: Exclude<RouteName, "unknown"> } | { ok: false; refusal: Refusal };

/**
 * The checks that follow the edge secret, in their fixed order: `Origin` (on every path, `/healthz` included), the
 * route, the method, then, on the MCP paths, the content encoding and the declared length. The Lambda adapter runs
 * the same function on the raw event before it decodes a body, and the entry runs it again on the request.
 */
export function checkRequestLine(config: RemoteMcpConfig, line: RequestLine, maxBodyBytes: number): LineCheck {
	if (line.origin !== null && !config.allowedOrigins.has(line.origin)) {
		return { ok: false, refusal: refusal("forbidden-origin", 403, "forbidden_origin", "This origin is not allowed.") };
	}
	const route = routeOf(line.rawPath);
	if (route === "unknown") return { ok: false, refusal: refusal("not-found", 404, "not_found", "Not found.") };
	if (route === "healthz") {
		if (line.method !== "GET") {
			return {
				ok: false,
				refusal: refusal("method-not-allowed", 405, "method_not_allowed", "Use GET.", { allow: "GET" }),
			};
		}
		return { ok: true, route };
	}
	if (line.method !== "POST") {
		return {
			ok: false,
			refusal: refusal("method-not-allowed", 405, "method_not_allowed", "Use POST.", { allow: "POST" }),
		};
	}
	if (line.contentEncoding !== null && line.contentEncoding.trim().toLowerCase() !== "identity") {
		return {
			ok: false,
			refusal: refusal("unsupported-encoding", 415, "unsupported_encoding", "Send the body without content encoding."),
		};
	}
	if (line.contentLength !== null) {
		if (!/^\d{1,15}$/.test(line.contentLength.trim())) {
			return {
				ok: false,
				refusal: refusal("bad-request", 400, "bad_request", "The Content-Length header is not a number."),
			};
		}
		if (Number(line.contentLength.trim()) > maxBodyBytes) return { ok: false, refusal: REFUSALS.payloadTooLarge };
	}
	return { ok: true, route };
}

/** The time this request may take: the entry's limit, or the Lambda's remaining time less the margin when shorter. */
export function budgetOf(timeLimitMs: number, remainingTimeMs: number | undefined): number {
	if (remainingTimeMs === undefined || !Number.isFinite(remainingTimeMs)) return timeLimitMs;
	return Math.min(timeLimitMs, remainingTimeMs - LAMBDA_DEADLINE_MARGIN_MS);
}

type BodyResult = { ok: true; bytes: Uint8Array } | { ok: false };

/**
 * Reads at most `limit` bytes whatever the request says about its length (none, chunked, or a wrong one). When
 * `signal` aborts, the reader is cancelled at once (a pending read ends) and the read throws the signal's reason, so a
 * body that is still arriving after the deadline can never be handed on.
 */
async function readLimitedBody(
	stream: ReadableStream<Uint8Array> | null,
	limit: number,
	signal: AbortSignal,
): Promise<BodyResult> {
	signal.throwIfAborted();
	if (stream === null) return { ok: true, bytes: new Uint8Array(0) };
	const reader = stream.getReader();
	const cancel = () => {
		reader.cancel(signal.reason).catch(() => {});
	};
	signal.addEventListener("abort", cancel, { once: true });
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			total += value.byteLength;
			if (total > limit) {
				await reader.cancel().catch(() => {});
				return { ok: false };
			}
			chunks.push(value);
		}
	} finally {
		signal.removeEventListener("abort", cancel);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { ok: true, bytes };
}

type ResponseText = { ok: true; text: string } | { ok: false };

async function readLimitedText(response: Response, limit: number, signal: AbortSignal): Promise<ResponseText> {
	const result = await readLimitedBody(response.body, limit, signal);
	if (!result.ok) return result;
	return { ok: true, text: new TextDecoder("utf-8", { fatal: false }).decode(result.bytes) };
}

function forwardedHeaders(request: Request): Headers {
	const headers = new Headers();
	for (const name of FORWARDED_HEADERS) {
		const value = request.headers.get(name);
		if (value !== null) headers.set(name, value);
	}
	return headers;
}

function whenAborted(signal: AbortSignal): Promise<never> {
	return new Promise((_, reject) => {
		if (signal.aborted) return reject(signal.reason);
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
}

export function createRemoteMcpEntry(options: RemoteMcpEntryOptions): RemoteMcpEntry {
	const { config } = options;
	const log = options.log ?? stdoutSink;
	const timeLimit = options.timeoutMs ?? REQUEST_TIME_LIMIT_MS;
	const maxBodyBytes = options.maxBodyBytes ?? MAX_REQUEST_BODY_BYTES;
	const monotonicNow = options.monotonicNow ?? (() => performance.now());
	const upstream = createScopedFetch(options.fetch ?? ((input, init) => fetch(input, init)));
	const handlers = new Map<Network, McpHandler>();

	function handlerFor(network: Network): McpHandler {
		let handler = handlers.get(network);
		if (!handler) {
			handler = options.createHandler({
				network,
				appOrigin: config.appOrigins[network],
				...(network === "mainnet" && config.infoSource ? { infoSource: config.infoSource } : null),
				fetch: upstream,
				onToolCall: recordToolCall,
			});
			handlers.set(network, handler);
		}
		return handler;
	}

	/**
	 * Answers one MCP request against a single absolute deadline on the monotonic clock. A timer aborts the request's
	 * signal when it passes, and the clock is read again after every asynchronous step (and before the handler starts),
	 * so a deadline that passed while the event loop was blocked is still enforced before the next step begins.
	 */
	async function answerMcp(request: Request, network: Network, made: RequestWork, deadline: number): Promise<Answer> {
		const controller = new AbortController();
		const expire = () => {
			if (!controller.signal.aborted) controller.abort(new RequestTimeoutError());
		};
		const expireIfLate = () => {
			if (monotonicNow() >= deadline) expire();
		};
		const checkDeadline = () => {
			expireIfLate();
			controller.signal.throwIfAborted();
		};
		const timer = setTimeout(expire, Math.max(0, deadline - monotonicNow()));
		const scope = { signal: controller.signal, made, checkDeadline: expireIfLate };
		const work = runInRequestScope(scope, async (): Promise<Answer> => {
			checkDeadline();
			const body = await readLimitedBody(request.body, maxBodyBytes, controller.signal);
			checkDeadline();
			if (!body.ok) return answerOf(REFUSALS.payloadTooLarge);
			const inner = new Request(`${INTERNAL_ORIGIN}${pathOf(network)}`, {
				method: "POST",
				headers: forwardedHeaders(request),
				body: body.bytes,
				signal: controller.signal,
			});
			const response = await handlerFor(network)(inner);
			checkDeadline();
			if (response.status >= 500) {
				await response.body?.cancel().catch(() => {});
				return errorAnswer("handler-error", 502, "internal_error", "The server could not answer this request.");
			}
			const text = await readLimitedText(response, MAX_RESPONSE_BODY_BYTES, controller.signal);
			checkDeadline();
			if (!text.ok) {
				return errorAnswer("handler-error", 502, "internal_error", "The server could not answer this request.");
			}
			const headers: Record<string, string> = { ...BASE_HEADERS };
			const contentType = response.headers.get("content-type");
			if (contentType !== null) headers["content-type"] = contentType;
			const empty = response.status === 204 || response.status === 304;
			return {
				outcome: "ok",
				response: new Response(empty ? null : text.text, { status: response.status, headers }),
			};
		});
		work.catch(() => {});
		try {
			const answer = await Promise.race([work, whenAborted(controller.signal)]);
			checkDeadline();
			return answer;
		} catch {
			if (controller.signal.aborted && controller.signal.reason instanceof RequestTimeoutError) {
				return answerOf(REFUSALS.timeout);
			}
			return errorAnswer("internal-error", 500, "internal_error", "The server could not answer this request.");
		} finally {
			clearTimeout(timer);
			if (!controller.signal.aborted) controller.abort(new RequestEndedError());
		}
	}

	async function answer(
		request: Request,
		rawPath: string,
		made: RequestWork,
		context: RequestContext,
		startedAt: number,
	): Promise<Answer> {
		if (!edgeSecretMatches(request.headers.get(EDGE_SECRET_HEADER), config.edgeSecret)) {
			return answerOf(REFUSALS.forbiddenEdge);
		}
		const line = checkRequestLine(
			config,
			{
				rawPath,
				method: request.method,
				origin: request.headers.get("origin"),
				contentEncoding: request.headers.get("content-encoding"),
				contentLength: request.headers.get("content-length"),
			},
			maxBodyBytes,
		);
		if (!line.ok) return answerOf(line.refusal);
		if (line.route === "healthz") return { outcome: "ok", response: jsonResponse(200, { status: "ok" }) };
		const budget = budgetOf(timeLimit, context.remainingTimeMs);
		if (budget <= 0) return answerOf(REFUSALS.timeout);
		return answerMcp(request, line.route, made, startedAt + budget);
	}

	return async function handle(request, context = {}) {
		const startedAt = monotonicNow();
		const made: RequestWork = { toolCalls: [], upstreamRequests: 0 };
		let route: RouteName = "unknown";
		let result: Answer;
		try {
			const rawPath = context.rawPath ?? new URL(request.url).pathname;
			route = routeOf(rawPath);
			result = await answer(request, rawPath, made, context, startedAt);
		} catch {
			result = errorAnswer("internal-error", 500, "internal_error", "The server could not answer this request.");
		}
		try {
			log(
				formatRequestLog({
					route: result.outcome === "forbidden-edge" ? "unknown" : route,
					method: logMethod(request.method),
					status: result.response.status,
					outcome: result.outcome,
					durationMs: monotonicNow() - startedAt,
					...made,
				}),
			);
		} catch {
			// Losing a log line must not change the answer.
		}
		return result.response;
	};
}

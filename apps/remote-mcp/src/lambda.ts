import { type ConfigResult, EDGE_SECRET_HEADER, readRemoteMcpConfig } from "./config.ts";
import {
	BASE_HEADERS,
	type CreateMcpHandler,
	checkRequestLine,
	createRemoteMcpEntry,
	edgeSecretMatches,
	MAX_REQUEST_BODY_BYTES,
	pathOf,
	REFUSALS,
	type Refusal,
	type RemoteMcpEntry,
	routeOf,
} from "./entry.ts";
import { formatRequestLog, formatStartLog, type LogSink, logMethod, type RouteName, stdoutSink } from "./log.ts";

/** The parts of a Lambda function URL event (payload format 2.0) this adapter reads. Everything is checked, not trusted. */
export interface FunctionUrlEvent {
	rawPath?: unknown;
	rawQueryString?: unknown;
	headers?: unknown;
	body?: unknown;
	isBase64Encoded?: unknown;
	requestContext?: { http?: { method?: unknown } };
}

export interface FunctionUrlResult {
	statusCode: number;
	headers: Record<string, string>;
	body: string;
	isBase64Encoded: false;
}

export interface LambdaContext {
	getRemainingTimeInMillis?: () => number;
}

export type LambdaHandler = (event: FunctionUrlEvent, context?: LambdaContext) => Promise<FunctionUrlResult>;

const EVENT_ORIGIN = "https://function-url.internal";

/**
 * The only headers the function reads: the edge secret, the ones the checks read and the ones the MCP handler is
 * given. Every other header of the event is ignored and never reaches a `Request`.
 */
export const READ_HEADERS: readonly string[] = [
	EDGE_SECRET_HEADER,
	"origin",
	"content-length",
	"content-encoding",
	"content-type",
	"accept",
	"mcp-protocol-version",
	"mcp-method",
	"mcp-name",
];

const READ_HEADER_SET: ReadonlySet<string> = new Set(READ_HEADERS);
/** Visible ASCII, space and tab: no control character, no byte a client could use to smuggle a second value. */
const HEADER_VALUE = /^[\t\x20-\x7e]*$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export interface EventHeaders {
	/** One value per read header that was present exactly once, as a string, with no control character. */
	values: ReadonlyMap<string, string>;
	/** Read headers that were repeated under names differing only in case, not strings, or not clean. */
	malformed: ReadonlySet<string>;
	/** True when the headers are not an object at all; nothing can be read from them. */
	unreadable: boolean;
}

/**
 * Collects the read headers by lower-cased name before anything turns them into Fetch `Headers`, which would merge
 * or drop values silently. A name that appears twice (`Origin` and `origin`), a value that is not a string (an array,
 * a number) or one with a control character is recorded as malformed rather than chosen between.
 */
export function readEventHeaders(raw: unknown): EventHeaders {
	const values = new Map<string, string>();
	const malformed = new Set<string>();
	if (raw === undefined || raw === null) return { values, malformed, unreadable: false };
	if (typeof raw !== "object" || Array.isArray(raw)) return { values, malformed, unreadable: true };
	const seen = new Set<string>();
	for (const [name, value] of Object.entries(raw)) {
		const lower = name.toLowerCase();
		if (!READ_HEADER_SET.has(lower)) continue;
		if (seen.has(lower)) {
			malformed.add(lower);
			values.delete(lower);
			continue;
		}
		seen.add(lower);
		if (value === undefined) continue;
		if (typeof value !== "string" || !HEADER_VALUE.test(value)) {
			malformed.add(lower);
			continue;
		}
		values.set(lower, value);
	}
	return { values, malformed, unreadable: false };
}

type BodyCheck = { ok: true; bytes: Uint8Array | undefined } | { ok: false; refusal: Refusal };

/**
 * Checks the event body's size before decoding it, then decodes it and checks the decoded size again. A UTF-8 body is
 * never shorter in bytes than in UTF-16 code units, and a base64 body's decoded size follows from its length, so an
 * oversized body is refused without allocating it.
 */
export function readEventBody(event: FunctionUrlEvent, maxBodyBytes: number): BodyCheck {
	if (event.body === undefined || event.body === null) return { ok: true, bytes: undefined };
	if (typeof event.body !== "string") return { ok: false, refusal: REFUSALS.malformedBody };
	const body = event.body;
	if (event.isBase64Encoded === true) {
		let padding = 0;
		if (body.endsWith("==")) padding = 2;
		else if (body.endsWith("=")) padding = 1;
		if ((body.length / 4) * 3 - padding > maxBodyBytes) return { ok: false, refusal: REFUSALS.payloadTooLarge };
		if (body.length % 4 !== 0 || !BASE64.test(body)) return { ok: false, refusal: REFUSALS.malformedBody };
		const bytes = Buffer.from(body, "base64");
		if (bytes.byteLength > maxBodyBytes) return { ok: false, refusal: REFUSALS.payloadTooLarge };
		return { ok: true, bytes: new Uint8Array(bytes) };
	}
	if (event.isBase64Encoded !== undefined && event.isBase64Encoded !== false) {
		return { ok: false, refusal: REFUSALS.malformedBody };
	}
	if (body.length > maxBodyBytes || Buffer.byteLength(body, "utf8") > maxBodyBytes) {
		return { ok: false, refusal: REFUSALS.payloadTooLarge };
	}
	const bytes = Buffer.from(body, "utf8");
	if (bytes.byteLength > maxBodyBytes) return { ok: false, refusal: REFUSALS.payloadTooLarge };
	return { ok: true, bytes: new Uint8Array(bytes) };
}

/**
 * Builds the web request the entry answers once every check has passed. Its URL is the matched route's own path on
 * an internal origin, never the client's path, and it carries only the read headers; the query string and cookies,
 * which a function URL passes separately, are never read.
 */
export function eventToRequest(
	route: Exclude<RouteName, "unknown">,
	method: string,
	headers: ReadonlyMap<string, string>,
	body: Uint8Array | undefined,
): Request {
	return new Request(`${EVENT_ORIGIN}${pathOf(route)}`, {
		method,
		headers: [...headers],
		body: method === "GET" || method === "HEAD" ? undefined : body,
	});
}

export async function responseToResult(response: Response): Promise<FunctionUrlResult> {
	const headers: Record<string, string> = {};
	response.headers.forEach((value, name) => {
		headers[name] = value;
	});
	return { statusCode: response.status, headers, body: await response.text(), isBase64Encoded: false };
}

function refuse(log: LogSink, route: RouteName, method: string, value: Refusal): FunctionUrlResult {
	try {
		log(
			formatRequestLog({
				route,
				method: logMethod(method),
				status: value.status,
				outcome: value.outcome,
				durationMs: 0,
				toolCalls: [],
				upstreamRequests: 0,
			}),
		);
	} catch {
		// Losing a log line must not change the answer.
	}
	return {
		statusCode: value.status,
		headers: { ...BASE_HEADERS, "content-type": "application/json", ...value.headers },
		body: JSON.stringify({ error: { code: value.code, message: value.message } }),
		isBase64Encoded: false,
	};
}

export interface LambdaHandlerOptions {
	env: Readonly<Record<string, string | undefined>>;
	createHandler: CreateMcpHandler;
	log?: LogSink;
}

const CONFIG_INVALID: Refusal = {
	outcome: "config-invalid",
	status: 503,
	code: "unavailable",
	message: "The server is not configured.",
};

/**
 * The function's handler. The configuration is read once per instance and the result is written as one start line;
 * when it is missing or invalid every request is refused with 503 and no line names a value. Each request then goes
 * through the checks in a fixed order, all on the raw event and before any body is decoded: the edge secret, the
 * shape of the read headers, `Origin`, the exact raw path, the method, the encoding and declared length, the body's
 * size. Only a request that passed all of them becomes a `Request` for the entry, which checks it again.
 */
export function createLambdaHandler(options: LambdaHandlerOptions): LambdaHandler {
	const log = options.log ?? stdoutSink;
	const config: ConfigResult = readRemoteMcpConfig(options.env);
	try {
		log(formatStartLog(config.ok ? "ok" : config.problem));
	} catch {
		// Losing a log line must not change the answer.
	}
	let entry: RemoteMcpEntry | undefined;
	if (config.ok) entry = createRemoteMcpEntry({ config: config.config, createHandler: options.createHandler, log });
	return async (received, context) => {
		const event: FunctionUrlEvent = typeof received === "object" && received !== null ? received : {};
		const requested = event.requestContext?.http?.method;
		const method = typeof requested === "string" ? requested : "";
		if (!config.ok || !entry) return refuse(log, "unknown", method, CONFIG_INVALID);
		const headers = readEventHeaders(event.headers);
		const secretUsable = !headers.unreadable && !headers.malformed.has(EDGE_SECRET_HEADER);
		const secret = secretUsable ? (headers.values.get(EDGE_SECRET_HEADER) ?? null) : null;
		if (!edgeSecretMatches(secret, config.config.edgeSecret) || !secretUsable) {
			return refuse(log, "unknown", method, REFUSALS.forbiddenEdge);
		}
		const rawPath = typeof event.rawPath === "string" ? event.rawPath : "";
		const route = routeOf(rawPath);
		if (headers.malformed.size > 0) return refuse(log, route, method, REFUSALS.malformedHeader);
		const line = checkRequestLine(
			config.config,
			{
				rawPath,
				method,
				origin: headers.values.get("origin") ?? null,
				contentEncoding: headers.values.get("content-encoding") ?? null,
				contentLength: headers.values.get("content-length") ?? null,
			},
			MAX_REQUEST_BODY_BYTES,
		);
		if (!line.ok) return refuse(log, route, method, line.refusal);
		let body: Uint8Array | undefined;
		if (line.route !== "healthz") {
			const checked = readEventBody(event, MAX_REQUEST_BODY_BYTES);
			if (!checked.ok) return refuse(log, route, method, checked.refusal);
			body = checked.bytes;
		}
		const request = eventToRequest(line.route, method, headers.values, body);
		const remainingTimeMs = context?.getRemainingTimeInMillis?.();
		return responseToResult(await entry(request, { remainingTimeMs, rawPath }));
	};
}

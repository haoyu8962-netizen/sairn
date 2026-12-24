import type { RemoteMcpConfig } from "../config.ts";
import { APP_ORIGINS } from "../config.ts";
import type { CreateMcpHandler, McpHandlerOptions } from "../entry.ts";
import type { FetchLike } from "../request-scope.ts";

/** Synthetic values that belong to nobody. */
export const SECRET = "test-edge-secret-0123456789abcdefghijklmnopqrstuv";
export const ACCOUNT_A = `0x${"a1".repeat(20)}`;
export const ACCOUNT_B = `0x${"b2".repeat(20)}`;
export const INFO_URL = "https://upstream.invalid/info";

export function testConfig(overrides: Partial<RemoteMcpConfig> = {}): RemoteMcpConfig {
	return {
		edgeSecret: SECRET,
		allowedOrigins: new Set(["https://allowed.example"]),
		appOrigins: APP_ORIGINS,
		infoSource: null,
		...overrides,
	};
}

export interface FakeHandlerLog {
	created: McpHandlerOptions[];
	seenHeaders: Record<string, string>[];
	seenUrls: string[];
}

export type ToolBehaviour = (args: Record<string, unknown>, options: McpHandlerOptions) => Promise<unknown>;

/**
 * A stand-in for `createMcpRequestHandler`: it reads one JSON-RPC message and, for `tools/call`, runs the named
 * behaviour, reports the call through `onToolCall` and answers with its result. It keeps no state between requests.
 */
export function fakeHandlerFactory(tools: Record<string, ToolBehaviour> = {}): {
	createHandler: CreateMcpHandler;
	log: FakeHandlerLog;
} {
	const log: FakeHandlerLog = { created: [], seenHeaders: [], seenUrls: [] };
	const createHandler: CreateMcpHandler = (options) => {
		log.created.push(options);
		return async (request) => {
			const headers: Record<string, string> = {};
			request.headers.forEach((value, name) => {
				headers[name] = value;
			});
			log.seenHeaders.push(headers);
			log.seenUrls.push(request.url);
			const message = (await request.json()) as {
				id?: number;
				method: string;
				params?: { name?: string; arguments?: Record<string, unknown> };
			};
			if (message.method !== "tools/call") {
				return Response.json({ jsonrpc: "2.0", id: message.id ?? null, result: { network: options.network } });
			}
			const name = message.params?.name ?? "";
			const behaviour = tools[name];
			const startedAt = performance.now();
			try {
				const result = behaviour ? await behaviour(message.params?.arguments ?? {}, options) : null;
				options.onToolCall({ tool: name, durationMs: performance.now() - startedAt });
				return Response.json({ jsonrpc: "2.0", id: message.id ?? null, result });
			} catch {
				options.onToolCall({ tool: name, durationMs: performance.now() - startedAt, errorCode: "UPSTREAM_ERROR" });
				return Response.json({ jsonrpc: "2.0", id: message.id ?? null, result: { isError: true } });
			}
		};
	};
	return { createHandler, log };
}

/** A tool that reads the account's state upstream and returns it, like `get_account`. */
export const readAccount: ToolBehaviour = async (args, options) => {
	const response = await options.fetch(INFO_URL, {
		method: "POST",
		body: JSON.stringify({ type: "clearinghouseState", user: args.account }),
	});
	return { account: args.account, upstream: await response.json() };
};

export function toolCall(name: string, args: Record<string, unknown>, id = 1): string {
	return JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
}

export function mcpRequest(
	path: string,
	init: { method?: string; headers?: Record<string, string>; body?: BodyInit | null; secret?: string | null } = {},
): Request {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		...init.headers,
	});
	const secret = init.secret === undefined ? SECRET : init.secret;
	if (secret !== null) headers.set("x-sairn-edge-secret", secret);
	const method = init.method ?? "POST";
	return new Request(`https://function-url.internal${path}`, {
		method,
		headers,
		body: method === "GET" || method === "HEAD" ? undefined : (init.body ?? toolCall("get_markets", {})),
		duplex: "half",
	} as RequestInit);
}

/** An upstream that answers each request with the account it was asked about, after `delayMs`, and records aborts. */
export function echoUpstream(delayMs: (body: Record<string, unknown>) => number = () => 0) {
	const aborted: string[] = [];
	const requests: Record<string, unknown>[] = [];
	const fetch: FetchLike = (_input, init) => {
		const body = JSON.parse(String(init.body)) as Record<string, unknown>;
		requests.push(body);
		return new Promise((resolve, reject) => {
			function onAbort() {
				clearTimeout(timer);
				aborted.push(String(body.user));
				reject(init.signal?.reason);
			}
			const timer = setTimeout(() => {
				init.signal?.removeEventListener("abort", onAbort);
				resolve(Response.json({ user: body.user }));
			}, delayMs(body));
			init.signal?.addEventListener("abort", onAbort, { once: true });
		});
	};
	return { fetch, aborted, requests };
}

export function collectLog() {
	const lines: string[] = [];
	return { lines, sink: (line: string) => lines.push(line), parsed: () => lines.map((line) => JSON.parse(line)) };
}

export function chunkedBody(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
	let index = 0;
	return new ReadableStream({
		pull(controller) {
			if (index < chunks.length) controller.enqueue(chunks[index++]);
			else controller.close();
		},
	});
}

import {
	createMcpHandler,
	fromJsonSchema,
	type jsonSchemaValidator,
	type McpRequestContext,
	McpServer,
} from "@modelcontextprotocol/server";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { readArguments } from "./arguments.ts";
import { ToolError, type ToolErrorCode, toToolError } from "./errors.ts";
import { type FetchLike, InfoClient, type InfoSource, TOOL_TIME_LIMIT_MS } from "./info-client.ts";
import { INSTRUCTIONS } from "./instructions.ts";
import { MarketData } from "./market-data.ts";
import { RESULT_CHARACTER_BUDGET, toCallToolResult } from "./result.ts";
import type { ToolContext, ToolDefinition } from "./tool.ts";
import { draftOrder } from "./tools/draft-order.ts";
import { getAccount } from "./tools/get-account.ts";
import { getCandles } from "./tools/get-candles.ts";
import { getHistory } from "./tools/get-history.ts";
import { getMarkets } from "./tools/get-markets.ts";
import { getOrderStatus } from "./tools/get-order-status.ts";
import { getQuote } from "./tools/get-quote.ts";

/** The seven stage-1 tools, in the order `tools/list` shows them. All of them only read or draft. */
export const TOOLS: readonly ToolDefinition[] = [
	getMarkets,
	getQuote,
	getCandles,
	getAccount,
	getHistory,
	draftOrder,
	getOrderStatus,
];

export const SERVER_INFO = { name: "sairn", title: "Sairn", version: "0.1.0" } as const;

/** Largest JSON-RPC body the handler reads; every tool call fits in a few hundred bytes. */
export const MAX_REQUEST_BODY_BYTES = 64 * 1024;

export interface ToolCallEvent {
	tool: string;
	durationMs: number;
	errorCode?: ToolErrorCode;
}

export interface McpRequestHandlerOptions {
	network: DraftNetwork;
	/** Origin of the Sairn web app confirmation links open: `https://…`, or `http://localhost` / `http://127.0.0.1` with a port. */
	appOrigin: string;
	/** Defaults to the global `fetch`; tests pass a local fake. Only `/info` of the network, or `infoSource`, is ever requested. */
	fetch?: FetchLike;
	/** Answers this network's `/info` requests in place of the official interface (ADR 0071); an `https://` address. */
	infoSource?: InfoSource;
	/** Milliseconds since the epoch; defaults to `Date.now`. */
	now?: () => number;
	/** Source of the twelve random bytes of each draft ID; defaults to `crypto.getRandomValues`. */
	randomBytes?: (length: number) => Uint8Array;
	/** Called once per tool call with its name, duration and error code. Never receives arguments or results. */
	onToolCall?: (event: ToolCallEvent) => void;
	/** Time limit of one tool call, retries included; defaults to 20 seconds. Tests shorten it. */
	timeoutMs?: number;
}

/**
 * The SDK validates tool arguments against the published schema and answers a failure with plain text that carries
 * no error code. Each tool checks its own arguments (`readArguments`) against the same strict schema, so the SDK is
 * given a validator that accepts everything.
 */
const ACCEPT_ANY: jsonSchemaValidator = {
	getValidator: () => (input) => ({ valid: true, data: input as never, errorMessage: undefined }),
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function readAppOrigin(appOrigin: string): string {
	let url: URL;
	try {
		url = new URL(appOrigin);
	} catch {
		throw new TypeError("appOrigin must be an absolute URL origin");
	}
	const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
	if (!secure || url.origin !== appOrigin || url.username !== "" || url.password !== "") {
		throw new TypeError("appOrigin must be an https origin (or http on localhost) without a path");
	}
	return url.origin;
}

/** The message never repeats the address or the token. */
function readInfoSource(source: InfoSource): InfoSource {
	if (!URL.canParse(source.url) || new URL(source.url).protocol !== "https:") {
		throw new TypeError("infoSource must have an https address");
	}
	return source;
}

/** An error result; one whose details would not fit is sent with its code, message and next step only. */
function errorResult(error: ToolError) {
	const result = { isError: true, content: [{ type: "text" as const, text: JSON.stringify(error.toPayload()) }] };
	if (JSON.stringify(result).length <= RESULT_CHARACTER_BUDGET) return result;
	const bare = new ToolError(error.code, error.message.slice(0, 500), error.next.slice(0, 500));
	return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(bare.toPayload()) }] };
}

/**
 * A web-standard handler for the MCP protocol alone, built on the official SDK's stateless handler: it answers the
 * 2025-era `initialize` sequence and the 2026-07-28 envelope alike, with one fresh server per request and a cache
 * shared across requests of this instance.
 *
 * Boundaries this handler does NOT enforce, because they belong to the entry point that calls it (the remote
 * function of task 1-5, or a later local entry): the URL path, the HTTP method (POST only), the `Origin` header, the
 * shared secret between the edge and the function, request logging, and `/healthz`. The handler never signs and never
 * reaches any Hyperliquid path other than the public, read-only `/info`.
 */
export function createMcpRequestHandler(options: McpRequestHandlerOptions): (request: Request) => Promise<Response> {
	const appOrigin = readAppOrigin(options.appOrigin);
	const now = options.now ?? Date.now;
	const timeoutMs = options.timeoutMs ?? TOOL_TIME_LIMIT_MS;
	const info = new InfoClient({
		network: options.network,
		fetch: options.fetch ?? ((input, init) => fetch(input, init)),
		now,
		loadTimeoutMs: timeoutMs,
		source: options.infoSource && readInfoSource(options.infoSource),
	});
	const markets = new MarketData(info);

	async function callTool(tool: ToolDefinition, parameters: unknown, requestSignal: AbortSignal | undefined) {
		const startedAt = performance.now();
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		let errorCode: ToolErrorCode | undefined;
		try {
			const args = readArguments(tool.inputSchema, parameters);
			const context: ToolContext = {
				network: options.network,
				appOrigin,
				info,
				markets,
				scope: { signal: requestSignal ? AbortSignal.any([controller.signal, requestSignal]) : controller.signal },
				now,
				randomBytes: options.randomBytes,
			};
			return toCallToolResult(await tool.run(args, context));
		} catch (error) {
			const toolError = toToolError(error);
			errorCode = toolError.code;
			return errorResult(toolError);
		} finally {
			clearTimeout(timer);
			controller.abort();
			try {
				options.onToolCall?.({
					tool: tool.name,
					durationMs: Math.round(performance.now() - startedAt),
					...(errorCode === undefined ? null : { errorCode }),
				});
			} catch {
				// A failing observer must not change the answer.
			}
		}
	}

	function createServer({ requestInfo }: McpRequestContext) {
		const server = new McpServer(SERVER_INFO, {
			instructions: INSTRUCTIONS,
			capabilities: { tools: { listChanged: false } },
		});
		for (const tool of TOOLS) {
			server.registerTool(
				tool.name,
				{
					title: tool.title,
					description: tool.description,
					annotations: { title: tool.title, readOnlyHint: true, openWorldHint: true },
					inputSchema: fromJsonSchema(tool.inputSchema as never, ACCEPT_ANY),
					outputSchema: fromJsonSchema(tool.outputSchema as never),
				},
				(parameters: unknown) => callTool(tool, parameters, requestInfo?.signal) as never,
			);
		}
		return server;
	}

	const handler = createMcpHandler(createServer, {
		legacy: "stateless",
		responseMode: "json",
		maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
		maxSubscriptions: 0,
		logger: { debug: () => {}, warn: () => {} } as never,
	});
	return (request: Request) => handler.fetch(request);
}

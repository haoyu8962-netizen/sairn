import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type CreateMcpHandler, createRemoteMcpEntry, type RemoteMcpEntry } from "../entry.ts";
import { TOOL_ERROR_CODES, TOOL_NAMES } from "../log.ts";
import { collectLog, SECRET, testConfig } from "./harness.ts";

/**
 * The official MCP client, over real HTTP on the loopback interface, through this entry and the real
 * `createMcpRequestHandler` of `@sairn/agent`, in both protocol eras. The package lands in another branch: until it
 * is in this repository the suite is skipped and says so, and the guard test below fails as soon as the package is
 * present but this package has not been switched over to it (README, "After @sairn/agent is merged").
 * `REMOTE_MCP_AGENT_PACKAGE_DIR` points the suite at a package directory elsewhere for a one-off local run.
 */
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const IN_REPOSITORY = join(REPOSITORY_ROOT, "packages/sairn-agent");
const AGENT_DIR = process.env.REMOTE_MCP_AGENT_PACKAGE_DIR ?? IN_REPOSITORY;
const AGENT_AVAILABLE = existsSync(join(AGENT_DIR, "package.json"));

const ACCOUNT_A = `0x${"a1".repeat(20)}`;
const ACCOUNT_B = `0x${"b2".repeat(20)}`;

const MODERN_ERA = "2026-07-28";
/** The newest 2025-era revision of the official client and server (`@modelcontextprotocol/*` 2.5.0). */
const LEGACY_ERA = "2025-11-25";
/** An older revision both sides also support, used to show that the legacy assertion pins the version. */
const OLDER_LEGACY_ERA = "2025-06-18";

/** Reads `tsconfig.json` (comments allowed) and returns its `exclude` list. */
function tsconfigExclude(): string[] {
	const text = readFileSync(join(REPOSITORY_ROOT, "apps/remote-mcp/tsconfig.json"), "utf8").replace(
		/^\s*\/\/.*$/gm,
		"",
	);
	return (JSON.parse(text) as { exclude?: string[] }).exclude ?? [];
}

/** The workflow steps that build and scan the deployable archive from the real entry. */
function bundleSteps(): string[] {
	const workflow = readFileSync(join(REPOSITORY_ROOT, ".github/workflows/terminal-tests.yml"), "utf8");
	return workflow.split("\n").filter((line) => /^\s*run:\s*pnpm --filter @sairn\/remote-mcp bundle\s*$/.test(line));
}

test("the official-client suite cannot stay skipped once @sairn/agent is in the repository", () => {
	if (!existsSync(join(IN_REPOSITORY, "package.json"))) return;
	const manifest = JSON.parse(readFileSync(join(REPOSITORY_ROOT, "apps/remote-mcp/package.json"), "utf8")) as {
		dependencies?: Record<string, string>;
	};
	expect(manifest.dependencies?.["@sairn/agent"]).toBe("workspace:*");
	expect(tsconfigExclude()).not.toContain("src/index.ts");
	expect(AGENT_AVAILABLE).toBe(true);
});

test("once @sairn/agent is in the repository, CI builds and scans the real archive", () => {
	if (!existsSync(join(IN_REPOSITORY, "package.json"))) return;
	expect(bundleSteps(), "add `run: pnpm --filter @sairn/remote-mcp bundle` to terminal-tests.yml").toHaveLength(1);
});

interface ClientModule {
	Client: new (
		info: { name: string; version: string },
		options: { versionNegotiation: { mode: "legacy" | "auto" } },
	) => {
		connect(transport: unknown): Promise<void>;
		listTools(): Promise<{ tools: { name: string }[] }>;
		callTool(request: { name: string; arguments: Record<string, unknown> }): Promise<{
			isError?: boolean;
			structuredContent?: Record<string, unknown>;
			content: { type: string; text: string }[];
		}>;
		getServerVersion(): { name: string } | undefined;
		close(): Promise<void>;
	};
	StreamableHTTPClientTransport: new (url: URL, options: { requestInit: RequestInit }) => unknown;
}

async function importPackageEntry<T>(packageDir: string, name: string): Promise<T> {
	const directory = join(packageDir, "node_modules", name);
	const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as {
		exports: Record<string, { import: { default: string } }>;
	};
	return (await import(pathToFileURL(join(directory, manifest.exports["."]?.import.default ?? "")).href)) as T;
}

interface Exchange {
	/** JSON-RPC methods in the request body, in order. */
	methods: string[];
	protocolVersionHeader: string | null;
	methodHeader: string | null;
	/** The protocol version a 2026-07-28 request carries in its `_meta` envelope. */
	envelopeVersion: string | null;
	/** The `protocolVersion` an `initialize` request asks for. */
	requestedVersion: string | null;
	/** The `protocolVersion` the answer to an `initialize` request settles on. */
	negotiatedVersion: string | null;
}

async function readBody(message: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of message) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks);
}

function recordOf(message: IncomingMessage, body: Buffer): Exchange {
	const header = (name: string) => {
		const value = message.headers[name];
		return typeof value === "string" ? value : null;
	};
	let parsed: unknown = null;
	try {
		parsed = body.byteLength > 0 ? JSON.parse(body.toString("utf8")) : null;
	} catch {
		parsed = null;
	}
	const messages = (Array.isArray(parsed) ? parsed : [parsed]) as {
		method?: string;
		params?: { _meta?: Record<string, unknown>; protocolVersion?: unknown };
	}[];
	const requested = messages.find((item) => item?.method === "initialize")?.params?.protocolVersion;
	const envelope = messages.find((item) => item?.params?._meta)?.params?._meta?.[
		"io.modelcontextprotocol/protocolVersion"
	];
	return {
		methods: messages.flatMap((item) => (typeof item?.method === "string" ? [item.method] : [])),
		protocolVersionHeader: header("mcp-protocol-version"),
		methodHeader: header("mcp-method"),
		envelopeVersion: typeof envelope === "string" ? envelope : null,
		requestedVersion: typeof requested === "string" ? requested : null,
		negotiatedVersion: null,
	};
}

/** The `protocolVersion` in the answer to `initialize`, read from a JSON or an event-stream body. */
function negotiatedVersionOf(text: string): string | null {
	const versions = [...text.matchAll(/"protocolVersion"\s*:\s*"([^"]*)"/g)].map((match) => match[1] ?? "");
	return versions.length === 1 ? (versions[0] ?? null) : null;
}

/** Rewrites the entry's answer before the client sees it (a stand-in for a server that negotiates differently). */
type AnswerRewrite = (record: Exchange, text: string) => string;

type Interceptor = (record: Exchange, body: Buffer) => { status: number; body: string } | null;

/**
 * A loopback HTTP server in front of the entry. It records the JSON-RPC methods and protocol headers of every
 * request, and passes the request target's raw path to the entry, as the Lambda adapter does.
 */
function listen(
	entry: RemoteMcpEntry,
	exchanges: Exchange[] = [],
	intercept?: Interceptor,
	rewrite?: AnswerRewrite,
): Promise<Server> {
	const server = createServer((message, reply) => {
		readBody(message)
			.then(async (body) => {
				const record = recordOf(message, body);
				exchanges.push(record);
				const intercepted = intercept?.(record, body);
				if (intercepted) {
					reply.writeHead(intercepted.status, { "content-type": "application/json" });
					reply.end(intercepted.body);
					return;
				}
				const headers = new Headers();
				for (const [name, value] of Object.entries(message.headers)) {
					if (typeof value === "string") headers.set(name, value);
					else if (Array.isArray(value)) headers.set(name, value.join(", "));
				}
				const method = message.method ?? "GET";
				const target = message.url ?? "/";
				const request = new Request(`http://127.0.0.1${target}`, {
					method,
					headers,
					body: method === "GET" || method === "HEAD" ? undefined : body,
				});
				const response = await entry(request, { rawPath: target.split("?")[0] });
				let text = await response.text();
				if (rewrite) text = rewrite(record, text);
				if (record.methods.includes("initialize")) record.negotiatedVersion = negotiatedVersionOf(text);
				const answerHeaders = Object.fromEntries(response.headers);
				delete answerHeaders["content-length"];
				reply.writeHead(response.status, answerHeaders);
				reply.end(text);
			})
			.catch(() => {
				reply.writeHead(500);
				reply.end();
			});
	});
	return new Promise((resolvePromise) => server.listen(0, "127.0.0.1", () => resolvePromise(server)));
}

/** The 2026-07-28 era: discovery instead of `initialize`, and every call carrying that version in header and envelope. */
function expectModernHandshake(exchanges: readonly Exchange[]) {
	const methods = exchanges.flatMap((exchange) => exchange.methods);
	expect(methods).not.toContain("initialize");
	expect(methods[0]).toBe("server/discover");
	const call = exchanges.find((exchange) => exchange.methods.includes("tools/call"));
	expect(call?.protocolVersionHeader).toBe(MODERN_ERA);
	expect(call?.methodHeader).toBe("tools/call");
	expect(call?.envelopeVersion).toBe(MODERN_ERA);
}

/**
 * The 2025 era: `initialize` asks for and settles on `version`, and every request after it, the
 * `notifications/initialized` notification and the tool calls included, carries exactly that version in its
 * `MCP-Protocol-Version` header and no 2026-07-28 envelope.
 */
function expectLegacyHandshake(exchanges: readonly Exchange[], version = LEGACY_ERA) {
	const methods = exchanges.flatMap((exchange) => exchange.methods);
	expect(methods[0]).toBe("initialize");
	expect(methods).not.toContain("server/discover");
	const [initialize, ...later] = exchanges;
	expect(initialize?.methods).toEqual(["initialize"]);
	expect(initialize?.requestedVersion).toBe(version);
	expect(initialize?.negotiatedVersion).toBe(version);
	expect(initialize?.envelopeVersion).toBeNull();
	const laterMethods = later.flatMap((exchange) => exchange.methods);
	for (const required of ["notifications/initialized", "tools/list", "tools/call"]) {
		expect(laterMethods).toContain(required);
	}
	for (const exchange of later) {
		expect([exchange.methods, exchange.protocolVersionHeader]).toEqual([exchange.methods, version]);
		expect(exchange.envelopeVersion).toBeNull();
	}
}

function exchange(methods: string[], header: string | null, versions: Partial<Exchange> = {}): Exchange {
	return {
		methods,
		protocolVersionHeader: header,
		methodHeader: null,
		envelopeVersion: null,
		requestedVersion: null,
		negotiatedVersion: null,
		...versions,
	};
}

describe("the legacy-era assertion itself", () => {
	const initialize = exchange(["initialize"], null, { requestedVersion: LEGACY_ERA, negotiatedVersion: LEGACY_ERA });
	const valid = [
		initialize,
		exchange(["notifications/initialized"], LEGACY_ERA),
		exchange(["tools/list"], LEGACY_ERA),
		exchange(["tools/call"], LEGACY_ERA),
	];

	test("accepts the recorded shape of a 2025-11-25 session", () => {
		expect(() => expectLegacyHandshake(valid)).not.toThrow();
	});

	test.each([
		["the version header is missing on a later call", 3, exchange(["tools/call"], null)],
		["the version header names another revision", 3, exchange(["tools/call"], OLDER_LEGACY_ERA)],
		["the version header is any other string", 1, exchange(["notifications/initialized"], "x")],
		["initialize asks for another revision", 0, { ...initialize, requestedVersion: OLDER_LEGACY_ERA }],
		["the answer settles on another revision", 0, { ...initialize, negotiatedVersion: OLDER_LEGACY_ERA }],
		["the answer settles on nothing", 0, { ...initialize, negotiatedVersion: null }],
		[
			"a call carries the 2026-07-28 envelope",
			2,
			{ ...exchange(["tools/list"], LEGACY_ERA), envelopeVersion: MODERN_ERA },
		],
	])("fails when %s", (_label, index, replacement) => {
		const changed = valid.map((item, at) => (at === index ? replacement : item));
		expect(() => expectLegacyHandshake(changed)).toThrow();
	});

	test("fails when initialized or a call is missing", () => {
		expect(() => expectLegacyHandshake([initialize, ...valid.slice(2)])).toThrow();
		expect(() => expectLegacyHandshake(valid.slice(0, 3))).toThrow();
	});
});

describe.skipIf(!AGENT_AVAILABLE)("the official client through the remote entry over local HTTP (@sairn/agent)", () => {
	let server: Server;
	let base: string;
	let client: ClientModule;
	let createHandler: CreateMcpHandler;
	let entry: RemoteMcpEntry;
	let agentToolNames: string[];
	let agentErrorCodes: readonly string[];
	const extraServers: Server[] = [];
	const log = collectLog();

	beforeAll(async () => {
		const handlerModule = (await import(pathToFileURL(join(AGENT_DIR, "src/mcp/handler.ts")).href)) as {
			createMcpRequestHandler: CreateMcpHandler;
			TOOLS: readonly { name: string }[];
		};
		const errorsModule = (await import(pathToFileURL(join(AGENT_DIR, "src/mcp/errors.ts")).href)) as {
			TOOL_ERROR_CODES: readonly string[];
		};
		agentToolNames = handlerModule.TOOLS.map((tool) => tool.name);
		agentErrorCodes = errorsModule.TOOL_ERROR_CODES;
		const harness = (await import(pathToFileURL(join(AGENT_DIR, "src/mcp/tests/harness.ts")).href)) as {
			fakeInfo: (routes: Record<string, (body: Record<string, unknown>) => unknown>) => {
				fetch: (input: string, init: RequestInit) => Promise<Response>;
			};
			clearinghouseState: (overrides: Record<string, unknown>) => unknown;
			spotClearinghouseState: (overrides: Record<string, unknown>) => unknown;
		};
		createHandler = (options) => handlerModule.createMcpRequestHandler(options);
		client = await importPackageEntry<ClientModule>(AGENT_DIR, "@modelcontextprotocol/client");
		const accountRoutes = {
			clearinghouseState: () => harness.clearinghouseState({ time: Date.now() }),
			spotClearinghouseState: (body: Record<string, unknown>) =>
				harness.spotClearinghouseState({
					balances: [
						{
							coin: "USDC",
							token: 0,
							total: body.user === ACCOUNT_A ? "1111" : "2222",
							hold: "0",
							entryNtl: "0",
						},
					],
				}),
		};
		const info = harness.fakeInfo(accountRoutes);
		// Testnet's BTC has a different protocol name, token and pair index. A cross-network cache would select the wrong asset.
		const testnetInfo = harness.fakeInfo({
			...accountRoutes,
			spotMetaAndAssetCtxs: () => [
				{
					tokens: [
						{ name: "USDC", index: 0, szDecimals: 8, weiDecimals: 8, fullName: null },
						{ name: "UNIT", index: 1129, szDecimals: 5, weiDecimals: 10, fullName: null },
					],
					universe: [{ name: "@1054", index: 1054, tokens: [1129, 0] }],
				},
				[
					{
						coin: "@1054",
						markPx: "95100",
						midPx: "95101",
						prevDayPx: "94000",
						dayNtlVlm: "80000",
						circulatingSupply: "1",
					},
				],
			],
		});
		entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler,
			fetch: (url, init) => (url === "https://api.hyperliquid-testnet.xyz/info" ? testnetInfo : info).fetch(url, init),
			log: log.sink,
		});
		server = await listen(entry);
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		for (const extra of [server, ...extraServers]) {
			await new Promise((resolvePromise) => extra?.close(resolvePromise));
		}
	});

	async function connect(
		mode: "legacy" | "auto",
		secret = SECRET,
		at = base,
		network: "testnet" | "mainnet" = "mainnet",
	) {
		const session = new client.Client({ name: "remote-mcp-test", version: "1.0.0" }, { versionNegotiation: { mode } });
		const transport = new client.StreamableHTTPClientTransport(new URL(`${at}/v1/${network}`), {
			requestInit: { headers: { "x-sairn-edge-secret": secret } },
		});
		await session.connect(transport);
		return session;
	}

	/** A second server on the same entry, recording only its own exchanges. */
	async function recordedServer(intercept?: Interceptor, rewrite?: AnswerRewrite) {
		const recorded: Exchange[] = [];
		const extra = await listen(entry, recorded, intercept, rewrite);
		extraServers.push(extra);
		return { recorded, base: `http://127.0.0.1:${(extra.address() as AddressInfo).port}` };
	}

	async function listAndCall(mode: "legacy" | "auto", at: string) {
		const session = await connect(mode, SECRET, at);
		expect(session.getServerVersion()?.name).toBe("sairn");
		const { tools } = await session.listTools();
		expect(tools).toHaveLength(7);
		const result = await session.callTool({ name: "get_markets", arguments: { query: "btc" } });
		expect(result.isError).not.toBe(true);
		await session.close();
	}

	// Simulate a strict client that listed the tools before the account coverage, price bases and candle note were added.
	// Both JSON replies and single-line event-stream data carry the same schema objects.
	test.each(["legacy", "auto"] as const)("refreshes cached output schemas in an existing %s session", async (mode) => {
		const added = new Set(["equityCoverage", "conversionPrice", "conversionPriceBasis", "averagePriceBasis"]);
		let beforeUpgrade = true;
		const { base: at } = await recordedServer(undefined, (record, text) => {
			if (!beforeUpgrade || !record.methods.includes("tools/list")) return text;
			return text.replace(/\{.*\}/g, (body) => {
				const answer = JSON.parse(body, (key, value) => {
					if (key === "required" && Array.isArray(value)) return value.filter((name) => !added.has(name));
					return added.has(key) ? undefined : value;
				});
				const schema = answer.result.tools.find((tool: { name: string }) => tool.name === "get_candles").outputSchema;
				delete schema.properties.note;
				schema.required = schema.required.filter((name: string) => name !== "note");
				return JSON.stringify(answer);
			});
		});
		const session = await connect(mode, SECRET, at);
		try {
			await session.listTools();
			beforeUpgrade = false;
			const account = { name: "get_account", arguments: { account: ACCOUNT_A } };
			const draft = {
				name: "draft_order",
				arguments: { market: "spot:BTC/USDC", side: "buy", type: "market", notional: "100" },
			};
			const candles = { name: "get_candles", arguments: { market: "perp:BTC", interval: "1h", limit: 1 } };
			for (const call of [account, draft, candles])
				await expect(session.callTool(call)).rejects.toThrow(/additional properties/);

			await session.listTools();
			expect((await session.callTool(account)).structuredContent).toMatchObject({
				summary: { equityCoverage: "complete_in_scope" },
			});
			expect((await session.callTool(draft)).structuredContent).toMatchObject({
				status: "not_submitted",
				estimate: { conversionPriceBasis: "mark", averagePriceBasis: "mid" },
			});
			expect((await session.callTool(candles)).structuredContent).toMatchObject({ note: null });
		} finally {
			await session.close();
		}
	});

	test("connects in legacy mode through initialize, lists the seven tools and calls one", async () => {
		const { recorded, base: at } = await recordedServer();
		await listAndCall("legacy", at);
		expectLegacyHandshake(recorded);
	});

	test(`the legacy assertion fails when the server settles on ${OLDER_LEGACY_ERA} instead`, async () => {
		const { recorded, base: at } = await recordedServer(undefined, (record, text) =>
			record.methods.includes("initialize")
				? text.replace(`"protocolVersion":"${LEGACY_ERA}"`, `"protocolVersion":"${OLDER_LEGACY_ERA}"`)
				: text,
		);
		await listAndCall("legacy", at);
		expect(recorded[0]?.negotiatedVersion).toBe(OLDER_LEGACY_ERA);
		expect(recorded.at(-1)?.protocolVersionHeader).toBe(OLDER_LEGACY_ERA);
		expect(() => expectLegacyHandshake(recorded)).toThrow();
		expect(() => expectLegacyHandshake(recorded, OLDER_LEGACY_ERA)).toThrow();
	});

	test(`connects in auto mode through the ${MODERN_ERA} discovery, lists the seven tools and calls one`, async () => {
		const { recorded, base: at } = await recordedServer();
		await listAndCall("auto", at);
		expectModernHandshake(recorded);
	});

	test(`the modern-era assertion fails when the ${MODERN_ERA} revision is turned off and the client falls back`, async () => {
		const { recorded, base: at } = await recordedServer((record, body) => {
			if (!record.methods.includes("server/discover")) return null;
			const id = (JSON.parse(body.toString("utf8")) as { id?: unknown }).id ?? null;
			return {
				status: 200,
				body: JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }),
			};
		});
		await listAndCall("auto", at);
		expect(recorded.flatMap((exchange) => exchange.methods)).toContain("initialize");
		expect(() => expectModernHandshake(recorded)).toThrow();
	});

	test("the log's tool names and error codes are exactly those of @sairn/agent", () => {
		expect([...TOOL_NAMES]).toEqual(agentToolNames);
		expect([...TOOL_ERROR_CODES]).toEqual([...agentErrorCodes]);
	});

	test.each([
		["legacy", "mainnet"],
		["legacy", "testnet"],
		["auto", "mainnet"],
		["auto", "testnet"],
	] as const)("%s clients receive coverage, errors and four draft shapes on %s over HTTP", async (mode, network) => {
		const session = await connect(mode, SECRET, base, network);
		try {
			await session.listTools();
			const account = await session.callTool({ name: "get_account", arguments: { account: ACCOUNT_A } });
			expect(account.structuredContent).toMatchObject({ summary: { equityCoverage: "complete_in_scope" } });
			const invalid = await session.callTool({
				name: "get_history",
				arguments: { account: ACCOUNT_A, type: "fills", since: "2026-02-30T10:00:00Z" },
			});
			expect(invalid.isError).toBe(true);
			expect(JSON.parse(invalid.content[0]?.text ?? "")).toMatchObject({ code: "INVALID_ARGUMENT" });

			const drafts = [
				{ market: "spot:BTC/USDC", side: "buy", type: "market", notional: "100" },
				{ market: "spot:BTC/USDC", side: "buy", type: "limit", limitPrice: "94000", size: "0.001" },
				{
					market: "perp:BTC",
					side: "buy",
					type: "limit",
					limitPrice: "94000",
					notional: "100",
					takeProfitPrice: "99000",
					stopLossPrice: "90000",
				},
				{ market: "perp:BTC", side: "sell", type: "market", size: "0.001", reduceOnly: true },
			];
			for (const args of drafts) {
				const reply = await session.callTool({ name: "draft_order", arguments: args });
				expect(reply.isError).not.toBe(true);
				const data = JSON.parse(reply.content[0]?.text ?? "");
				expect(reply.structuredContent).toEqual(data);
				expect(data).toMatchObject({
					...args,
					status: "not_submitted",
					estimate: {
						conversionPriceBasis: args.notional ? (args.type === "limit" ? "limit" : "mark") : null,
						averagePriceBasis: args.type === "limit" ? "limit" : "mid",
					},
				});
				const link = new URL(data.confirmUrl);
				expect(link.origin).toBe(testConfig().appOrigins[network]);
				expect(link.pathname).toBe("/agents/order");
				expect(link.search).toBe("");
				const fragment = new URLSearchParams(link.hash.slice(1));
				expect(fragment.get("net")).toBe(network);
				expect(fragment.get("id")).toBe(data.draftId);
				expect(fragment.get("a")).toBe(args.market === "perp:BTC" ? "0" : network === "mainnet" ? "10142" : "11054");
				expect(fragment.get("side")).toBe(args.side);
				expect(fragment.get("type")).toBe(args.type);
				expect(fragment.get("mkt")).toBe(args.market);
				expect(fragment.get("ntl")).toBe(args.notional ?? null);
				expect(fragment.get("sz")).toBe(args.size ?? null);
				expect(fragment.get("px")).toBe(args.limitPrice ?? null);
				expect(fragment.get("tp")).toBe(args.takeProfitPrice ?? null);
				expect(fragment.get("sl")).toBe(args.stopLossPrice ?? null);
				expect(fragment.get("ro")).toBe(args.reduceOnly ? "1" : null);
			}
		} finally {
			await session.close();
		}
	});

	test("concurrent sessions for two accounts each see only their own balances", async () => {
		const [first, second] = await Promise.all([connect("auto"), connect("legacy")]);
		const [resultA, resultB] = await Promise.all([
			first.callTool({ name: "get_account", arguments: { account: ACCOUNT_A } }),
			second.callTool({ name: "get_account", arguments: { account: ACCOUNT_B } }),
		]);
		const textA = resultA.content[0]?.text ?? "";
		const textB = resultB.content[0]?.text ?? "";
		expect(textA).toContain("1111");
		expect(textA).not.toContain("2222");
		expect(textB).toContain("2222");
		expect(textB).not.toContain("1111");
		await Promise.all([first.close(), second.close()]);
	});

	test("at the entry's deadline the real handler's upstream request is aborted", async () => {
		const aborted: string[] = [];
		const slowEntry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler,
			fetch: (_input, init) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener("abort", () => {
						aborted.push(String(JSON.parse(String(init.body)).type));
						reject(init.signal?.reason);
					});
				}),
			log: () => {},
			timeoutMs: 300,
		});
		const slowServer = await listen(slowEntry);
		try {
			const port = (slowServer.address() as AddressInfo).port;
			const session = new client.Client(
				{ name: "remote-mcp-test", version: "1.0.0" },
				{ versionNegotiation: { mode: "auto" } },
			);
			await session.connect(
				new client.StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/v1/mainnet`), {
					requestInit: { headers: { "x-sairn-edge-secret": SECRET } },
				}),
			);
			await expect(session.callTool({ name: "get_markets", arguments: {} })).rejects.toBeDefined();
			expect(aborted.length).toBeGreaterThan(0);
			await session.close();
		} finally {
			await new Promise((resolvePromise) => slowServer.close(resolvePromise));
		}
	});

	test("refuses a client without the edge secret", async () => {
		await expect(connect("auto", "x".repeat(40))).rejects.toBeDefined();
	});

	test("logs tool names and nothing the clients sent or received", () => {
		const text = log.lines.join("\n");
		expect(text).toContain('"tool":"get_account"');
		for (const value of [ACCOUNT_A, ACCOUNT_A.slice(2, 12), ACCOUNT_B, "btc", SECRET]) {
			expect(text).not.toContain(value);
		}
	});
});

import { describe, expect, test, vi } from "vitest";
import { createRemoteMcpEntry, edgeSecretMatches, MAX_REQUEST_BODY_BYTES, type McpHandlerOptions } from "../entry.ts";
import {
	ACCOUNT_A,
	chunkedBody,
	collectLog,
	echoUpstream,
	fakeHandlerFactory,
	mcpRequest,
	readAccount,
	SECRET,
	testConfig,
	toolCall,
} from "./harness.ts";

function setup(options: { timeoutMs?: number; tools?: Parameters<typeof fakeHandlerFactory>[0] } = {}) {
	const fake = fakeHandlerFactory(options.tools ?? { get_account: readAccount });
	const upstream = echoUpstream();
	const log = collectLog();
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: upstream.fetch,
		log: log.sink,
		timeoutMs: options.timeoutMs,
	});
	return { entry, fake, upstream, log };
}

async function expectNoStore(response: Response) {
	expect(response.headers.get("cache-control")).toBe("no-store");
}

describe("routing", () => {
	test("answers /healthz to GET only", async () => {
		const { entry } = setup();
		const ok = await entry(mcpRequest("/healthz", { method: "GET" }));
		expect(ok.status).toBe(200);
		expect(await ok.json()).toEqual({ status: "ok" });
		await expectNoStore(ok);
		const post = await entry(mcpRequest("/healthz"));
		expect(post.status).toBe(405);
		expect(post.headers.get("allow")).toBe("GET");
	});

	test.each(["GET", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"])(
		"refuses %s on the MCP paths with 405",
		async (method) => {
			const { entry, fake } = setup();
			for (const path of ["/v1/mainnet", "/v1/testnet"]) {
				const response = await entry(mcpRequest(path, { method }));
				expect(response.status).toBe(405);
				expect(response.headers.get("allow")).toBe("POST");
				await expectNoStore(response);
			}
			expect(fake.log.seenUrls).toEqual([]);
		},
	);

	test.each([
		"/",
		"/v1",
		"/v1/",
		"/v1/mainnet/",
		"/v1//mainnet",
		"/v1/MAINNET",
		"/v1/%6dainnet",
		"/v1/devnet",
		"/healthz/",
		"/api/geo",
	])("answers %s with 404", async (path) => {
		const { entry, fake } = setup();
		const response = await entry(mcpRequest(path));
		expect(response.status).toBe(404);
		await expectNoStore(response);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test.each(["//foo/v1/mainnet", "/v1/testnet/../mainnet", "/v1/./mainnet", "/v1/mainnet/"])(
		"routes on the raw path %s given by the caller, not on the normalised URL",
		async (rawPath) => {
			const { entry, fake } = setup();
			const response = await entry(mcpRequest("/v1/mainnet"), { rawPath });
			expect(response.status).toBe(404);
			expect(fake.log.seenUrls).toEqual([]);
		},
	);

	test("passes each network's handler its own network and app origin, created once per instance", async () => {
		const { entry, fake } = setup();
		for (const path of ["/v1/mainnet", "/v1/testnet", "/v1/mainnet"]) {
			expect((await entry(mcpRequest(path))).status).toBe(200);
		}
		expect(fake.log.created.map((options) => [options.network, options.appOrigin])).toEqual([
			["mainnet", testConfig().appOrigins.mainnet],
			["testnet", testConfig().appOrigins.testnet],
		]);
	});

	test("hands the handler only the protocol headers, at an internal URL without the query", async () => {
		const { entry, fake } = setup();
		await entry(
			mcpRequest("/v1/mainnet?account=0xabc&token=t", {
				headers: {
					"mcp-protocol-version": "2026-07-28",
					"mcp-method": "tools/call",
					"mcp-name": "get_markets",
					cookie: "session=abc",
					"x-forwarded-for": "198.51.100.7",
					authorization: "Bearer abc",
					origin: "https://allowed.example",
				},
			}),
		);
		expect(fake.log.seenUrls).toEqual(["https://remote-mcp.internal/v1/mainnet"]);
		expect(Object.keys(fake.log.seenHeaders[0] ?? {}).sort()).toEqual([
			"accept",
			"content-type",
			"mcp-method",
			"mcp-name",
			"mcp-protocol-version",
		]);
	});
});

describe("edge secret", () => {
	test.each([
		["missing", null],
		["empty", ""],
		["wrong", `${SECRET.slice(0, -1)}x`],
		["a prefix", SECRET.slice(0, 10)],
		["longer", `${SECRET}x`],
		["sent twice", `${SECRET}, ${SECRET}`],
	])("refuses a %s secret with 403 on every path, before anything else", async (_label, secret) => {
		const { entry, fake } = setup();
		for (const [path, method] of [
			["/healthz", "GET"],
			["/v1/mainnet", "POST"],
			["/v1/testnet", "GET"],
			["/nowhere", "POST"],
		] as const) {
			const response = await entry(
				mcpRequest(path, { method, secret, headers: { origin: "https://evil.example", "content-length": "999999" } }),
			);
			expect(response.status).toBe(403);
			await expectNoStore(response);
			expect(await response.text()).not.toContain(SECRET);
		}
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("compares through equal-length digests whatever the length of the guess", () => {
		expect(edgeSecretMatches("a", SECRET)).toBe(false);
		expect(edgeSecretMatches("a".repeat(10_000), SECRET)).toBe(false);
		expect(edgeSecretMatches(SECRET, SECRET)).toBe(true);
		expect(edgeSecretMatches(null, SECRET)).toBe(false);
		expect(edgeSecretMatches(`${SECRET}x`, SECRET)).toBe(false);
	});
});

describe("Origin", () => {
	test("lets requests without an Origin header through", async () => {
		const { entry } = setup();
		expect((await entry(mcpRequest("/v1/mainnet"))).status).toBe(200);
	});

	test("checks Origin on /healthz too, before the route and the method", async () => {
		const { entry } = setup();
		const evil = { origin: "https://evil.example" };
		expect((await entry(mcpRequest("/healthz", { method: "GET", headers: evil }))).status).toBe(403);
		expect((await entry(mcpRequest("/nowhere", { headers: evil }))).status).toBe(403);
		expect((await entry(mcpRequest("/v1/mainnet", { method: "GET", headers: evil }))).status).toBe(403);
		const allowed = { origin: "https://allowed.example" };
		expect((await entry(mcpRequest("/healthz", { method: "GET", headers: allowed }))).status).toBe(200);
	});

	test("lets an allowed origin through", async () => {
		const { entry } = setup();
		expect((await entry(mcpRequest("/v1/mainnet", { headers: { origin: "https://allowed.example" } }))).status).toBe(
			200,
		);
	});

	test.each([
		"https://evil.example",
		"null",
		"",
		"https://allowed.example.evil.example",
		"https://allowed.example/",
		"HTTPS://ALLOWED.EXAMPLE",
		"http://allowed.example",
		"https://allowed.example, https://allowed.example",
	])("refuses Origin %j with 403 before the handler runs", async (origin) => {
		const { entry, fake } = setup();
		const response = await entry(mcpRequest("/v1/mainnet", { headers: { origin } }));
		expect(response.status).toBe(403);
		await expectNoStore(response);
		expect(fake.log.seenUrls).toEqual([]);
	});
});

describe("request body limit", () => {
	test("accepts a body of exactly the limit", async () => {
		const { entry, fake } = setup();
		const message = toolCall("get_markets", {});
		const padded = message.replace(/}$/, `${" ".repeat(MAX_REQUEST_BODY_BYTES - message.length)}}`);
		expect(new TextEncoder().encode(padded).byteLength).toBe(MAX_REQUEST_BODY_BYTES);
		expect((await entry(mcpRequest("/v1/mainnet", { body: padded }))).status).toBe(200);
		expect(fake.log.seenUrls).toHaveLength(1);
	});

	test("refuses a declared length over the limit before reading the body", async () => {
		const { entry, fake } = setup();
		const request = mcpRequest("/v1/mainnet", {
			body: chunkedBody([new Uint8Array(8)]),
			headers: { "content-length": String(MAX_REQUEST_BODY_BYTES + 1) },
		});
		const response = await entry(request);
		expect(response.status).toBe(413);
		await expectNoStore(response);
		expect(request.bodyUsed).toBe(false);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("counts a chunked body without Content-Length and stops reading once it passes the limit", async () => {
		const { entry, fake } = setup();
		const chunk = new Uint8Array(16 * 1024).fill(0x20);
		let pulled = 0;
		let cancelled = false;
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled += 1;
				controller.enqueue(chunk);
			},
			cancel() {
				cancelled = true;
			},
		});
		const response = await entry(mcpRequest("/v1/mainnet", { body }));
		expect(response.status).toBe(413);
		expect(pulled).toBeLessThanOrEqual(6);
		expect(cancelled).toBe(true);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("does not trust a Content-Length smaller than the body", async () => {
		const { entry, fake } = setup();
		const big = new Uint8Array(MAX_REQUEST_BODY_BYTES + 10).fill(0x20);
		const response = await entry(
			mcpRequest("/v1/mainnet", { body: chunkedBody([big]), headers: { "content-length": "10" } }),
		);
		expect(response.status).toBe(413);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test.each(["abc", "-1", "1e3", "12 34"])("refuses Content-Length %j with 400", async (value) => {
		const { entry } = setup();
		const response = await entry(
			mcpRequest("/v1/mainnet", { body: chunkedBody([]), headers: { "content-length": value } }),
		);
		expect(response.status).toBe(400);
	});

	test.each(["gzip", "br", "deflate", "gzip, identity"])("refuses Content-Encoding %s with 415", async (encoding) => {
		const { entry, fake } = setup();
		const response = await entry(mcpRequest("/v1/mainnet", { headers: { "content-encoding": encoding } }));
		expect(response.status).toBe(415);
		expect(fake.log.seenUrls).toEqual([]);
	});
});

// The entry also reads the clock between steps, so on the real clock a stalled machine can end a request before it
// reaches the step a test is about. These tests hold the clock still and let the timer alone end the request.
const STOPPED_CLOCK = () => 0;

describe("time limit", () => {
	test("answers 504 at the deadline and aborts the upstream request still in flight", async () => {
		const fake = fakeHandlerFactory({ get_account: readAccount });
		const upstream = echoUpstream(() => 60_000);
		const log = collectLog();
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: fake.createHandler,
			fetch: upstream.fetch,
			log: log.sink,
			timeoutMs: 50,
			monotonicNow: STOPPED_CLOCK,
		});
		const startedAt = performance.now();
		const response = await entry(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_A }) }));
		expect(response.status).toBe(504);
		await expectNoStore(response);
		expect(performance.now() - startedAt).toBeLessThan(2_000);
		await vi.waitFor(() => expect(upstream.aborted).toEqual([ACCOUNT_A]));
		expect(log.parsed()[0]).toMatchObject({ outcome: "timeout", status: 504 });
	});

	test("a handler that ignores the abort cannot reach upstream after the deadline", async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const fake = fakeHandlerFactory({
			get_account: async (args, options) => {
				await gate;
				return options.fetch("https://upstream.invalid/info", {
					method: "POST",
					body: JSON.stringify({ user: args.account }),
				});
			},
		});
		const upstream = echoUpstream();
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: fake.createHandler,
			fetch: upstream.fetch,
			log: () => {},
			timeoutMs: 20,
		});
		const response = await entry(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_A }) }));
		expect(response.status).toBe(504);
		release();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(upstream.requests).toEqual([]);
	});

	test("uses less than the Lambda's remaining time when that is shorter", async () => {
		const fake = fakeHandlerFactory({ get_account: readAccount });
		const upstream = echoUpstream(() => 60_000);
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: fake.createHandler,
			fetch: upstream.fetch,
			log: () => {},
		});
		const startedAt = performance.now();
		const response = await entry(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_A }) }), {
			remainingTimeMs: 1_100,
		});
		expect(response.status).toBe(504);
		expect(performance.now() - startedAt).toBeLessThan(1_000);
	});

	test("a zero budget answers 504 without starting the handler or reading the body", async () => {
		let calls = 0;
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () => {
				calls += 1;
				return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
			},
			log: () => {},
		});
		const request = mcpRequest("/v1/mainnet", { body: chunkedBody([new Uint8Array(8)]) });
		expect((await entry(request, { remainingTimeMs: 1_000 })).status).toBe(504);
		expect((await entry(mcpRequest("/v1/mainnet"), { remainingTimeMs: 500 })).status).toBe(504);
		expect(request.bodyUsed).toBe(false);
		expect(calls).toBe(0);
	});

	test("a deadline that passes while the event loop is blocked is enforced before the next step", async () => {
		let clock = 0;
		const upstream = echoUpstream();
		const calls: string[] = [];
		function entryWith(run: (fetch: McpHandlerOptions["fetch"]) => Promise<void>) {
			return createRemoteMcpEntry({
				config: testConfig(),
				createHandler: (options) => async () => {
					calls.push("handler");
					await run(options.fetch);
					return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
				},
				fetch: upstream.fetch,
				log: () => {},
				timeoutMs: 900,
				monotonicNow: () => clock,
			});
		}
		const upstreamCall = (fetch: McpHandlerOptions["fetch"]) =>
			fetch("https://upstream.invalid/info", { method: "POST", body: JSON.stringify({ user: ACCOUNT_A }) });
		expect((await entryWith(async (fetch) => void (await upstreamCall(fetch)))(mcpRequest("/v1/mainnet"))).status).toBe(
			200,
		);
		expect(upstream.requests).toHaveLength(1);
		calls.length = 0;
		const blockedBody = new ReadableStream<Uint8Array>({
			pull(controller) {
				clock += 1_000;
				controller.enqueue(new TextEncoder().encode(toolCall("get_markets", {})));
				controller.close();
			},
		});
		const fast = entryWith(async () => {});
		expect((await fast(mcpRequest("/v1/mainnet", { body: blockedBody }))).status).toBe(504);
		expect(calls).toEqual([]);
		let upstreamError: unknown;
		const blockingHandler = entryWith(async (fetch) => {
			clock += 1_000;
			upstreamError = await upstreamCall(fetch).catch((error: unknown) => error);
		});
		expect((await blockingHandler(mcpRequest("/v1/mainnet"))).status).toBe(504);
		expect(upstreamError).toBeInstanceOf(Error);
		expect(upstream.requests).toHaveLength(1);
		const lateAnswer = entryWith(async () => {
			clock += 1_000;
		});
		expect((await lateAnswer(mcpRequest("/v1/mainnet"))).status).toBe(504);
	});

	test("a body still arriving at the deadline is cancelled and the handler never starts", async () => {
		let calls = 0;
		let cancelled = false;
		let deliver: () => void = () => {};
		const arrival = new Promise<void>((resolve) => {
			deliver = resolve;
		});
		const body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				await arrival;
				controller.enqueue(new TextEncoder().encode(toolCall("get_markets", {})));
				controller.close();
			},
			cancel() {
				cancelled = true;
			},
		});
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () => {
				calls += 1;
				return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
			},
			log: () => {},
			timeoutMs: 10,
			monotonicNow: STOPPED_CLOCK,
		});
		expect((await entry(mcpRequest("/v1/mainnet", { body }))).status).toBe(504);
		expect(cancelled).toBe(true);
		deliver();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toBe(0);
	});

	test("a response body still arriving at the deadline is cancelled", async () => {
		let cancelled = false;
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						pull: () => new Promise(() => {}),
						cancel() {
							cancelled = true;
						},
					}),
					{ status: 200 },
				),
			log: () => {},
			timeoutMs: 20,
			monotonicNow: STOPPED_CLOCK,
		});
		expect((await entry(mcpRequest("/v1/mainnet"))).status).toBe(504);
		await vi.waitFor(() => expect(cancelled).toBe(true));
	});

	test("a rejection after the deadline does not become an unhandled rejection", async () => {
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		try {
			const entry = createRemoteMcpEntry({
				config: testConfig(),
				createHandler: () => async () => {
					await new Promise((resolve) => setTimeout(resolve, 40));
					throw new Error(`late failure for ${ACCOUNT_A}`);
				},
				log: () => {},
				timeoutMs: 10,
			});
			expect((await entry(mcpRequest("/v1/mainnet"))).status).toBe(504);
			await new Promise((resolve) => setTimeout(resolve, 80));
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off("unhandledRejection", unhandled);
		}
	});
});

describe("errors", () => {
	test("a handler that throws gets a generic 500 that does not repeat its message", async () => {
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () => {
				throw new Error(`database at /var/secret failed for ${ACCOUNT_A}`);
			},
			log: () => {},
		});
		const response = await entry(mcpRequest("/v1/mainnet"));
		expect(response.status).toBe(500);
		await expectNoStore(response);
		const text = await response.text();
		expect(text).not.toContain("/var/secret");
		expect(text).not.toContain(ACCOUNT_A);
	});

	test("a 5xx answer from the handler is replaced by a generic 502", async () => {
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () =>
				new Response(`stack trace with ${ACCOUNT_A}`, { status: 500, headers: { "x-internal": "1" } }),
			log: () => {},
		});
		const response = await entry(mcpRequest("/v1/mainnet"));
		expect(response.status).toBe(502);
		expect(response.headers.get("x-internal")).toBeNull();
		expect(await response.text()).not.toContain(ACCOUNT_A);
	});

	test("a 4xx protocol answer and its content type pass through, without the handler's other headers", async () => {
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () =>
				new Response('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}', {
					status: 400,
					headers: { "content-type": "application/json", "set-cookie": "a=b", "cache-control": "max-age=60" },
				}),
			log: () => {},
		});
		const response = await entry(mcpRequest("/v1/mainnet"));
		expect(response.status).toBe(400);
		expect(response.headers.get("content-type")).toBe("application/json");
		expect(response.headers.get("set-cookie")).toBeNull();
		await expectNoStore(response);
	});

	test("a 202 answer to a notification keeps its status and no-store", async () => {
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: () => async () => new Response(null, { status: 202 }),
			log: () => {},
		});
		const response = await entry(mcpRequest("/v1/mainnet"));
		expect(response.status).toBe(202);
		await expectNoStore(response);
	});
});

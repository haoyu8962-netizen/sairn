import { describe, expect, test, vi } from "vitest";
import { APP_ORIGINS, readRemoteMcpConfig } from "../config.ts";
import { createLambdaHandler, eventToRequest, type FunctionUrlEvent, readEventHeaders } from "../lambda.ts";
import { collectLog, fakeHandlerFactory, SECRET, toolCall } from "./harness.ts";

const ENV = { SAIRN_MCP_EDGE_SECRET: SECRET };

function event(overrides: Partial<FunctionUrlEvent> = {}): FunctionUrlEvent {
	return {
		rawPath: "/v1/mainnet",
		rawQueryString: "",
		headers: { "x-sairn-edge-secret": SECRET, "content-type": "application/json", accept: "application/json" },
		body: toolCall("get_markets", {}),
		isBase64Encoded: false,
		requestContext: { http: { method: "POST" } },
		...overrides,
	};
}

describe("configuration", () => {
	test.each([
		[{}, "edge-secret-missing"],
		[{ SAIRN_MCP_EDGE_SECRET: "" }, "edge-secret-missing"],
		[{ SAIRN_MCP_EDGE_SECRET: "a".repeat(31) }, "edge-secret-too-short"],
		[{ SAIRN_MCP_EDGE_SECRET: `${"a".repeat(40)} b` }, "edge-secret-invalid"],
		[{ SAIRN_MCP_EDGE_SECRET: `${"a".repeat(40)}é` }, "edge-secret-invalid"],
		[{ ...ENV, SAIRN_MCP_ALLOWED_ORIGINS: "http://insecure.example" }, "allowed-origin-invalid"],
		[{ ...ENV, SAIRN_MCP_ALLOWED_ORIGINS: "https://a.example/path" }, "allowed-origin-invalid"],
		[{ ...ENV, SAIRN_MCP_ALLOWED_ORIGINS: "*" }, "allowed-origin-invalid"],
		[{ ...ENV, SAIRN_MCP_INFO_URL: "http://node.example/info" }, "info-source-invalid"],
		[{ ...ENV, SAIRN_MCP_INFO_URL: "node.example/info" }, "info-source-invalid"],
		[{ ...ENV, SAIRN_MCP_INFO_URL: "https://user:pass@node.example/info" }, "info-source-invalid"],
		[{ ...ENV, SAIRN_MCP_INFO_URL: "https://node.example/info#part" }, "info-source-invalid"],
		[{ ...ENV, SAIRN_MCP_INFO_TOKEN: "token-without-address" }, "info-source-invalid"],
		[
			{ ...ENV, SAIRN_MCP_INFO_URL: "https://node.example/info", SAIRN_MCP_INFO_TOKEN: "two words" },
			"info-source-invalid",
		],
	])("refuses %j with %s", (env, problem) => {
		expect(readRemoteMcpConfig(env)).toEqual({ ok: false, problem });
	});

	test("reads the secret and the allowed origins", () => {
		const result = readRemoteMcpConfig({
			...ENV,
			SAIRN_MCP_ALLOWED_ORIGINS: " https://a.example , https://b.example ",
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.config.edgeSecret).toBe(SECRET);
		expect([...result.config.allowedOrigins]).toEqual(["https://a.example", "https://b.example"]);
	});

	test("reads the source for mainnet, and none when it is not set", () => {
		const read = (env: Record<string, string>) => {
			const result = readRemoteMcpConfig({ ...ENV, ...env });
			return result.ok ? result.config.infoSource : result.problem;
		};
		const url = "https://node.example/secret/info?key=1";
		expect(read({})).toBeNull();
		expect(read({ SAIRN_MCP_INFO_URL: "", SAIRN_MCP_INFO_TOKEN: "" })).toBeNull();
		expect(read({ SAIRN_MCP_INFO_URL: url })).toEqual({ url });
		expect(read({ SAIRN_MCP_INFO_URL: url, SAIRN_MCP_INFO_TOKEN: "token" })).toEqual({ url, token: "token" });
	});

	test("takes the app origins from brand.json, one per network", () => {
		expect(APP_ORIGINS.mainnet).toMatch(/^https:\/\/[a-z0-9.-]+$/);
		expect(APP_ORIGINS.testnet).toMatch(/^https:\/\/[a-z0-9.-]+$/);
		expect(APP_ORIGINS.mainnet).not.toBe(APP_ORIGINS.testnet);
	});

	test("without a valid secret the function refuses every request, healthz included, and never builds a handler", async () => {
		for (const env of [{}, { SAIRN_MCP_EDGE_SECRET: "too-short" }]) {
			const fake = fakeHandlerFactory();
			const handler = createLambdaHandler({ env, createHandler: fake.createHandler, log: () => {} });
			for (const request of [
				event(),
				event({ rawPath: "/healthz", body: undefined, requestContext: { http: { method: "GET" } } }),
				event({ headers: {} }),
			]) {
				const result = await handler(request);
				expect(result.statusCode).toBe(503);
				expect(result.headers["cache-control"]).toBe("no-store");
			}
			expect(fake.log.created).toEqual([]);
		}
	});
});

describe("function URL adapter", () => {
	function setup(tools: Parameters<typeof fakeHandlerFactory>[0] = {}) {
		const fake = fakeHandlerFactory(tools);
		const log = collectLog();
		const handler = createLambdaHandler({ env: ENV, createHandler: fake.createHandler, log: log.sink });
		const requests = () => log.parsed().filter((line) => line.event === "mcp_request");
		return { fake, log, handler, requests };
	}

	test("hands the handler the route's own path, without the query string, and only the read headers", async () => {
		const { fake, handler } = setup();
		const result = await handler(
			event({
				rawQueryString: "account=0xabc",
				headers: {
					"x-sairn-edge-secret": SECRET,
					"content-type": "application/json",
					accept: "application/json",
					cookie: "session=abc",
					"x-forwarded-for": "198.51.100.7",
				},
			}),
		);
		expect(result.statusCode).toBe(200);
		expect(fake.log.seenUrls).toEqual(["https://remote-mcp.internal/v1/mainnet"]);
		expect(Object.keys(fake.log.seenHeaders[0] ?? {}).sort()).toEqual(["accept", "content-type"]);
	});

	test("eventToRequest builds the request at the route's path on an internal origin", async () => {
		const request = eventToRequest("testnet", "POST", new Map([["content-type", "application/json"]]), undefined);
		expect(request.url).toBe("https://function-url.internal/v1/testnet");
		expect(request.headers.get("content-type")).toBe("application/json");
	});

	test("decodes a base64 body", async () => {
		const { fake, handler } = setup();
		const body = toolCall("get_quote", { market: "perp:BTC" });
		await handler(event({ body: Buffer.from(body).toString("base64"), isBase64Encoded: true }));
		expect(fake.log.seenUrls).toHaveLength(1);
	});

	test("answers through the entry with no-store and a string body", async () => {
		const { handler } = setup();
		const result = await handler(event({ body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
		expect(result).toMatchObject({ statusCode: 200, isBase64Encoded: false });
		expect(result.headers["cache-control"]).toBe("no-store");
		expect(JSON.parse(result.body)).toMatchObject({ result: { network: "mainnet" } });
		const health = await handler(
			event({ rawPath: "/healthz", body: undefined, requestContext: { http: { method: "GET" } } }),
		);
		expect(health.statusCode).toBe(200);
	});

	test("writes one start line per instance, naming the configuration problem and never a value", () => {
		const log = collectLog();
		createLambdaHandler({ env: ENV, createHandler: fakeHandlerFactory().createHandler, log: log.sink });
		createLambdaHandler({
			env: { SAIRN_MCP_EDGE_SECRET: "short-but-secret" },
			createHandler: fakeHandlerFactory().createHandler,
			log: log.sink,
		});
		expect(log.parsed()).toEqual([
			{ event: "mcp_start", config: "ok" },
			{ event: "mcp_start", config: "edge-secret-too-short" },
		]);
	});
});

describe("raw path", () => {
	test.each([
		"//foo/v1/mainnet",
		"/v1/testnet/../mainnet",
		"/v1/./mainnet",
		"/./v1/mainnet",
		"/v1//mainnet",
		"/v1/mainnet/",
		"/v1/mainnet/.",
		"/v1/%6dainnet",
		"/v1%2Fmainnet",
		"\\v1\\mainnet",
		"/v1\\mainnet",
		"v1/mainnet",
		"/V1/mainnet",
		"/v1/mainnet;x",
		"/v1/mainnet?x=1",
		"/v1/mainnet#x",
		"/healthz/",
		"//healthz",
		"",
	])("matches %j against the route list exactly and answers 404", async (rawPath) => {
		const fake = fakeHandlerFactory();
		const handler = createLambdaHandler({ env: ENV, createHandler: fake.createHandler, log: () => {} });
		for (const method of ["POST", "GET"]) {
			const result = await handler(event({ rawPath, requestContext: { http: { method } } }));
			expect(result.statusCode).toBe(404);
		}
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("a raw path that is not a string is no route", async () => {
		const fake = fakeHandlerFactory();
		const handler = createLambdaHandler({ env: ENV, createHandler: fake.createHandler, log: () => {} });
		for (const rawPath of [undefined, null, ["/v1/mainnet"], 1]) {
			expect((await handler(event({ rawPath }))).statusCode).toBe(404);
		}
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("each exact path reaches its own network only", async () => {
		const fake = fakeHandlerFactory();
		const handler = createLambdaHandler({ env: ENV, createHandler: fake.createHandler, log: () => {} });
		const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
		const testnet = await handler(event({ rawPath: "/v1/testnet", body }));
		const mainnet = await handler(event({ rawPath: "/v1/mainnet", body }));
		expect(JSON.parse(testnet.body).result.network).toBe("testnet");
		expect(JSON.parse(mainnet.body).result.network).toBe("mainnet");
	});
});

describe("headers on the raw event", () => {
	const ALLOWED = { SAIRN_MCP_EDGE_SECRET: SECRET, SAIRN_MCP_ALLOWED_ORIGINS: "https://allowed.example" };

	function handlerWith(env: Record<string, string> = ALLOWED) {
		const fake = fakeHandlerFactory();
		const log = collectLog();
		const handler = createLambdaHandler({ env, createHandler: fake.createHandler, log: log.sink });
		const outcomes = () =>
			log
				.parsed()
				.filter((line) => line.event === "mcp_request")
				.map((line) => [line.status, line.outcome]);
		return { fake, handler, outcomes };
	}

	test.each([
		["an array", { "x-sairn-edge-secret": [SECRET] }],
		["a number", { "x-sairn-edge-secret": 1 }],
		[
			"a wrong value followed by the right one in another case",
			{ "x-sairn-edge-secret": "x".repeat(40), "X-Sairn-Edge-Secret": SECRET },
		],
		["the right value twice in two cases", { "x-sairn-edge-secret": SECRET, "X-SAIRN-EDGE-SECRET": SECRET }],
		["a control character", { "x-sairn-edge-secret": `${SECRET}\u0000` }],
		["a non-ASCII character", { "x-sairn-edge-secret": `${SECRET}\u2603` }],
	])("refuses a secret given as %s with 403", async (_label, headers) => {
		const { fake, handler, outcomes } = handlerWith();
		expect((await handler(event({ headers: headers as Record<string, unknown> }))).statusCode).toBe(403);
		expect(outcomes()).toEqual([[403, "forbidden-edge"]]);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("refuses headers that are not an object with 403", async () => {
		const { handler } = handlerWith();
		for (const headers of [[["x-sairn-edge-secret", SECRET]], "x-sairn-edge-secret: x", 1]) {
			expect((await handler(event({ headers }))).statusCode).toBe(403);
		}
	});

	test.each([
		["a control character in Origin", { origin: "https://allowed.example\u0007" }],
		["a newline in Origin", { origin: "https://allowed.example\r\nx: y" }],
		["Origin as an array", { origin: ["https://allowed.example"] }],
		["a refused Origin and an allowed origin", { Origin: "https://evil.example", origin: "https://allowed.example" }],
		["an allowed Origin twice", { Origin: "https://allowed.example", origin: "https://allowed.example" }],
		["Content-Length twice", { "Content-Length": "10", "content-length": "10" }],
		["Content-Encoding as a number", { "content-encoding": 0 }],
		["Content-Type with a control character", { "content-type": "application/json\u0000" }],
		["Mcp-Method twice", { "mcp-method": "tools/call", "Mcp-Method": "tools/list" }],
	])("refuses %s with 400 before Origin, route or body", async (_label, extra) => {
		const { fake, handler, outcomes } = handlerWith();
		const result = await handler(
			event({
				rawPath: "/nowhere",
				headers: { "x-sairn-edge-secret": SECRET, ...(extra as Record<string, unknown>) },
			}),
		);
		expect(result.statusCode).toBe(400);
		expect(outcomes()).toEqual([[400, "bad-request"]]);
		expect(fake.log.seenUrls).toEqual([]);
	});

	test("a header the function does not read is ignored, whatever it holds", async () => {
		const { handler } = handlerWith();
		const result = await handler(
			event({
				headers: {
					"x-sairn-edge-secret": SECRET,
					"bad header": "x",
					"user-agent": "agent \u2603",
					"User-Agent": ["a"],
					cookie: "a=b",
				},
			}),
		);
		expect(result.statusCode).toBe(200);
	});

	test("checks Origin on /healthz too", async () => {
		const { handler } = handlerWith();
		const health = (origin?: string) =>
			handler(
				event({
					rawPath: "/healthz",
					body: undefined,
					requestContext: { http: { method: "GET" } },
					headers: { "x-sairn-edge-secret": SECRET, ...(origin === undefined ? {} : { origin }) },
				}),
			);
		expect((await health()).statusCode).toBe(200);
		expect((await health("https://allowed.example")).statusCode).toBe(200);
		expect((await health("https://evil.example")).statusCode).toBe(403);
	});

	test("checks in a fixed order: secret, header shape, Origin, route, method, encoding and length", async () => {
		const { handler, outcomes } = handlerWith();
		const at = (overrides: Partial<FunctionUrlEvent>, headers: Record<string, unknown>) =>
			handler(event({ ...overrides, headers: { "x-sairn-edge-secret": SECRET, ...headers } }));
		await handler(event({ rawPath: "/nowhere", headers: { origin: "https://evil.example", Origin: "x" } }));
		await at({ rawPath: "/nowhere" }, { origin: "https://evil.example", Origin: "x" });
		await at({ rawPath: "/nowhere", requestContext: { http: { method: "GET" } } }, { origin: "https://evil.example" });
		await at({ rawPath: "/nowhere", requestContext: { http: { method: "GET" } } }, { "content-encoding": "gzip" });
		await at({ requestContext: { http: { method: "GET" } } }, { "content-encoding": "gzip" });
		await at({}, { "content-encoding": "gzip", "content-length": "999999" });
		await at({}, { "content-length": "999999" });
		expect(outcomes()).toEqual([
			[403, "forbidden-edge"],
			[400, "bad-request"],
			[403, "forbidden-origin"],
			[404, "not-found"],
			[405, "method-not-allowed"],
			[415, "unsupported-encoding"],
			[413, "payload-too-large"],
		]);
	});

	test("readEventHeaders keeps one clean value per read header and records the rest as malformed", () => {
		const read = readEventHeaders({
			"X-Sairn-Edge-Secret": SECRET,
			Origin: "https://a.example",
			origin: "https://b.example",
			accept: ["a"],
			"user-agent": "ignored",
		});
		expect([...read.values]).toEqual([["x-sairn-edge-secret", SECRET]]);
		expect([...read.malformed].sort()).toEqual(["accept", "origin"]);
		expect(read.unreadable).toBe(false);
		expect(readEventHeaders([]).unreadable).toBe(true);
	});
});

describe("event body", () => {
	const LIMIT = 64 * 1024;

	function bodyEvent(body: unknown, isBase64Encoded: unknown, headers: Record<string, unknown> = {}) {
		return event({ body, isBase64Encoded, headers: { "x-sairn-edge-secret": SECRET, ...headers } });
	}

	test("a request refused before its body never reads or decodes the body", async () => {
		const { handler } = createHandlerWithBodySpy();
		let read = 0;
		const refused = {
			...event({ headers: {} }),
			get body() {
				read += 1;
				return Buffer.alloc(LIMIT * 4).toString("base64");
			},
		};
		expect((await handler.handle(refused)).statusCode).toBe(403);
		const notPost = {
			...event({ requestContext: { http: { method: "GET" } } }),
			get body() {
				read += 1;
				return "x";
			},
		};
		expect((await handler.handle(notPost)).statusCode).toBe(405);
		expect(read).toBe(0);
	});

	test("an oversized base64 body is refused from its length, before it is decoded", async () => {
		const { handler, decodes } = createHandlerWithBodySpy();
		const big = Buffer.alloc(LIMIT + 1, 0x20).toString("base64");
		const spy = vi.spyOn(Buffer, "from");
		try {
			const result = await handler.handle(bodyEvent(big, true, { "content-length": "10" }));
			expect(result.statusCode).toBe(413);
			expect(spy.mock.calls.filter((call) => (call as unknown[])[1] === "base64")).toEqual([]);
		} finally {
			spy.mockRestore();
		}
		expect(decodes()).toEqual([]);
	});

	test("a base64 body of exactly the limit passes and one byte more is refused", async () => {
		const { handler, decodes } = createHandlerWithBodySpy();
		const message = toolCall("get_markets", {});
		const exact = message.replace(/}$/, `${" ".repeat(LIMIT - message.length)}}`);
		expect((await handler.handle(bodyEvent(Buffer.from(exact).toString("base64"), true))).statusCode).toBe(200);
		const over = `${exact} `;
		expect((await handler.handle(bodyEvent(Buffer.from(over).toString("base64"), true))).statusCode).toBe(413);
		expect(decodes()).toHaveLength(1);
	});

	test.each([
		["not base64", "@@@@"],
		["a length that is not a multiple of four", "YWJjZA="],
		["padding in the middle", "YQ==YQ=="],
	])("refuses a base64 body with %s with 400", async (_label, body) => {
		const { handler } = createHandlerWithBodySpy();
		expect((await handler.handle(bodyEvent(body, true))).statusCode).toBe(400);
	});

	test("refuses a body that is not a string, and isBase64Encoded that is not a boolean, with 400", async () => {
		const { handler } = createHandlerWithBodySpy();
		expect((await handler.handle(bodyEvent({ a: 1 }, false))).statusCode).toBe(400);
		expect((await handler.handle(bodyEvent("{}", "true"))).statusCode).toBe(400);
	});

	test("an oversized UTF-8 body is refused by its byte length, multi-byte characters included", async () => {
		const { handler, decodes } = createHandlerWithBodySpy();
		expect((await handler.handle(bodyEvent("x".repeat(LIMIT + 1), false))).statusCode).toBe(413);
		expect((await handler.handle(bodyEvent("\u00e9".repeat(LIMIT / 2 + 1), false))).statusCode).toBe(413);
		expect(decodes()).toEqual([]);
	});
});

describe("deadline", () => {
	test("passes the Lambda's remaining time to the entry", async () => {
		const handler = createLambdaHandler({
			env: ENV,
			createHandler: () => () => new Promise(() => {}),
			log: () => {},
		});
		const startedAt = performance.now();
		const result = await handler(event(), { getRemainingTimeInMillis: () => 1_050 });
		expect(result.statusCode).toBe(504);
		expect(performance.now() - startedAt).toBeLessThan(1_000);
	});

	test.each([500, 1_000, 0, -5])(
		"with %i ms left (none after the margin) answers 504 without starting the handler",
		async (remaining) => {
			let calls = 0;
			const handler = createLambdaHandler({
				env: ENV,
				createHandler: () => async () => {
					calls += 1;
					return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
				},
				log: () => {},
			});
			const result = await handler(event(), { getRemainingTimeInMillis: () => remaining });
			expect(result.statusCode).toBe(504);
			expect(calls).toBe(0);
		},
	);
});

function createHandlerWithBodySpy() {
	const seen: string[] = [];
	const handler = createLambdaHandler({
		env: ENV,
		createHandler: () => async (request) => {
			seen.push(await request.text());
			return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
		},
		log: () => {},
	});
	return {
		handler: { handle: (value: FunctionUrlEvent) => handler(value) },
		decodes: () => seen,
	};
}

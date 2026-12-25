import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import ts from "typescript";
import { expect, test } from "vitest";
import { createRemoteMcpEntry } from "../entry.ts";
import { createLambdaHandler } from "../lambda.ts";
import { sanitizeToolCall, silenceConsole, TOOL_ERROR_CODES, TOOL_NAMES } from "../log.ts";
import {
	ACCOUNT_A,
	collectLog,
	echoUpstream,
	fakeHandlerFactory,
	mcpRequest,
	readAccount,
	SECRET,
	testConfig,
	toolCall,
} from "./harness.ts";

const INFO_SOURCE = { url: "https://node.example/secret-path/info", token: "secret-info-token" };

const PRIVATE_VALUES = [
	INFO_SOURCE.url,
	"node.example",
	"secret-path",
	INFO_SOURCE.token,
	ACCOUNT_A,
	ACCOUNT_A.slice(2),
	ACCOUNT_A.slice(0, 10),
	SECRET,
	"perp:BTC",
	"secret-argument-value",
	"upstream-result-value",
	"198.51.100.7",
	"session=abc",
	"Bearer abc",
	"evil.example",
	"query-value",
	"/var/secret",
];

const LOG_KEYS = ["durationMs", "event", "method", "outcome", "route", "status", "toolCalls", "upstreamRequests"];

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function expectClean(lines: string[]) {
	expect(lines.length).toBeGreaterThan(0);
	for (const line of lines) {
		for (const value of PRIVATE_VALUES) expect(line).not.toContain(value);
		const record = JSON.parse(line) as Record<string, unknown>;
		if (record.event === "mcp_start") {
			expect(Object.keys(record).sort()).toEqual(["config", "event"]);
			continue;
		}
		expect(Object.keys(record).sort()).toEqual(LOG_KEYS);
		for (const call of record.toolCalls as Record<string, unknown>[]) {
			expect(Object.keys(call).sort()).toEqual(["durationMs", "errorCode", "tool"]);
		}
	}
}

const HEADERS = {
	"x-forwarded-for": "198.51.100.7",
	cookie: "session=abc",
	authorization: "Bearer abc",
	"mcp-name": "get_account",
	"user-agent": `agent ${ACCOUNT_A}`,
};

const BODY = toolCall("get_account", { account: ACCOUNT_A, market: "perp:BTC", note: "secret-argument-value" });

test("a successful tool call logs its name, duration and status, and nothing it was given or returned", async () => {
	const fake = fakeHandlerFactory({
		get_account: async (args, options) => ({
			...((await readAccount(args, options)) as object),
			extra: "upstream-result-value",
		}),
	});
	const log = collectLog();
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: echoUpstream().fetch,
		log: log.sink,
	});
	const response = await entry(mcpRequest("/v1/mainnet?q=query-value", { headers: HEADERS, body: BODY }));
	expect(await response.text()).toContain("upstream-result-value");
	expectClean(log.lines);
	expect(log.parsed()).toEqual([
		{
			event: "mcp_request",
			route: "mainnet",
			method: "POST",
			status: 200,
			outcome: "ok",
			durationMs: expect.any(Number),
			toolCalls: [{ tool: "get_account", durationMs: expect.any(Number), errorCode: null }],
			upstreamRequests: 1,
		},
	]);
});

test("every refusal and failure path logs only enumerated fields", async () => {
	const log = collectLog();
	const throwing = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: () => async () => {
			throw new Error(`failed for ${ACCOUNT_A} at /var/secret with secret-argument-value`);
		},
		log: log.sink,
	});
	const slow = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fakeHandlerFactory({ get_account: readAccount }).createHandler,
		fetch: echoUpstream(() => 10_000).fetch,
		log: log.sink,
		timeoutMs: 10,
	});
	const failingTool = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: (options) => async () => {
			options.onToolCall({ tool: ACCOUNT_A, durationMs: Number.NaN, errorCode: `bad ${ACCOUNT_A}` });
			options.onToolCall({ tool: "get_account", durationMs: 3, errorCode: "UPSTREAM_ERROR", account: ACCOUNT_A });
			return new Response(`{"error":"${ACCOUNT_A}"}`, { status: 500 });
		},
		log: log.sink,
	});
	await throwing(mcpRequest("/v1/mainnet", { headers: HEADERS, body: BODY }));
	await slow(mcpRequest("/v1/testnet", { headers: HEADERS, body: BODY }));
	await failingTool(mcpRequest("/v1/mainnet", { headers: HEADERS, body: BODY }));
	await throwing(mcpRequest(`/v1/${ACCOUNT_A}`, { headers: HEADERS, body: BODY }));
	await throwing(mcpRequest("/v1/mainnet", { headers: { ...HEADERS, origin: "https://evil.example" }, body: BODY }));
	await throwing(mcpRequest("/v1/mainnet", { headers: HEADERS, body: "x".repeat(70_000) }));
	await throwing(mcpRequest("/v1/mainnet", { headers: HEADERS, body: BODY, secret: `${SECRET}-wrong` }));
	await throwing(mcpRequest("/healthz", { method: "DELETE", headers: HEADERS, body: BODY }));
	expectClean(log.lines);
	expect(log.parsed().map((line) => [line.route, line.status, line.outcome])).toEqual([
		["mainnet", 500, "internal-error"],
		["testnet", 504, "timeout"],
		["mainnet", 502, "handler-error"],
		["unknown", 404, "not-found"],
		["mainnet", 403, "forbidden-origin"],
		["mainnet", 413, "payload-too-large"],
		["unknown", 403, "forbidden-edge"],
		["healthz", 405, "method-not-allowed"],
	]);
	expect(log.parsed()[2]?.toolCalls).toEqual([
		{ tool: "other", durationMs: null, errorCode: "OTHER" },
		{ tool: "get_account", durationMs: 3, errorCode: "UPSTREAM_ERROR" },
	]);
});

test("the tool call record keeps only a listed tool name and a listed error code", () => {
	expect(sanitizeToolCall({ tool: "get_quote", durationMs: 12.4 })).toEqual({
		tool: "get_quote",
		durationMs: 12,
		errorCode: null,
	});
	expect(sanitizeToolCall({ tool: "draft_order", durationMs: 1, errorCode: "MIN_NOTIONAL" }).errorCode).toBe(
		"MIN_NOTIONAL",
	);
	expect(sanitizeToolCall({ tool: "Get Quote", durationMs: -1, errorCode: "rate limited" })).toEqual({
		tool: "other",
		durationMs: null,
		errorCode: "OTHER",
	});
	for (const shaped of ["get_secret_abc", "a1b2c3d4e5f6", "btc", "get_quote_"]) {
		expect(sanitizeToolCall({ tool: shaped }).tool).toBe("other");
	}
	for (const shaped of ["A1B2C3D4E5F6", "UPSTREAM_ERRORX", "SECRET_ARGUMENT_VALUE"]) {
		expect(sanitizeToolCall({ tool: "get_quote", errorCode: shaped }).errorCode).toBe("OTHER");
	}
	expect(sanitizeToolCall(null)).toEqual({ tool: "other", durationMs: null, errorCode: null });
	for (const tool of TOOL_NAMES) expect(sanitizeToolCall({ tool }).tool).toBe(tool);
	for (const code of TOOL_ERROR_CODES)
		expect(sanitizeToolCall({ tool: "get_quote", errorCode: code }).errorCode).toBe(code);
});

test("an invalid configuration is logged without the value that was wrong", async () => {
	const log = collectLog();
	const handler = createLambdaHandler({
		env: { SAIRN_MCP_EDGE_SECRET: "short-but-secret" },
		createHandler: fakeHandlerFactory().createHandler,
		log: log.sink,
	});
	const result = await handler({
		rawPath: "/v1/mainnet",
		requestContext: { http: { method: "POST" } },
		headers: { "x-sairn-edge-secret": "short-but-secret" },
		body: BODY,
	});
	expect(result.statusCode).toBe(503);
	expect(result.body).not.toContain("short");
	expect(log.lines.join("\n")).not.toContain("short-but-secret");
	expectClean(log.lines);
});

test("silenceConsole turns every function of the console into a no-op, dir and table included", () => {
	const written: unknown[] = [];
	const target: Record<string, unknown> = { label: "kept" };
	for (const name of Object.keys(console)) {
		if (typeof (console as unknown as Record<string, unknown>)[name] === "function") {
			target[name] = (...args: unknown[]) => written.push([name, ...args]);
		}
	}
	expect(Object.keys(target)).toEqual(expect.arrayContaining(["dir", "table", "group", "assert", "count", "time"]));
	silenceConsole(target);
	for (const [name, value] of Object.entries(target)) {
		if (typeof value === "function") (value as (...args: unknown[]) => void)(ACCOUNT_A);
		else expect(name).toBe("label");
	}
	expect(written).toEqual([]);
	expect(target.label).toBe("kept");
});

test("index.ts imports the console silencer before anything else", () => {
	const source = ts.createSourceFile(
		"index.ts",
		readFileSync(join(SOURCE, "index.ts"), "utf8"),
		ts.ScriptTarget.Latest,
	);
	const imports = source.statements.filter(ts.isImportDeclaration);
	expect(source.statements[0]).toBe(imports[0]);
	expect((imports[0]?.moduleSpecifier as ts.StringLiteral).text).toBe("./silence-console.ts");
	expect(imports[0]?.importClause).toBeUndefined();
});

test("in the bundle, a dependency that prints while it initialises prints nothing", async () => {
	const directory = mkdtempSync(join(tmpdir(), "remote-mcp-silence-"));
	try {
		writeFileSync(
			join(directory, "noisy.ts"),
			`console.log("${ACCOUNT_A}"); console.error("e"); console.warn("w"); console.info("i"); console.debug("d"); console.dir({ a: 1 }); console.table([1]); console.trace("t"); console.group("g"); console.assert(false, "a"); console.count("c"); console.time("x"); console.timeEnd("x");\nexport const ready = true;\n`,
		);
		async function run(silenced: boolean) {
			const silencer = JSON.stringify(join(SOURCE, "silence-console.ts"));
			writeFileSync(
				join(directory, "entry.ts"),
				`${silenced ? `import ${silencer};\n` : ""}import { ready } from "./noisy.ts";\nexport const handler = ready;\n`,
			);
			await build({
				entryPoints: [join(directory, "entry.ts")],
				outfile: join(directory, "out.mjs"),
				bundle: true,
				platform: "node",
				format: "esm",
				logLevel: "silent",
			});
			const result = spawnSync(process.execPath, [join(directory, "out.mjs")], { encoding: "utf8" });
			expect(result.status).toBe(0);
			return `${result.stdout}${result.stderr}`;
		}
		expect(await run(false)).toContain(ACCOUNT_A);
		expect(await run(true)).toBe("");
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test("the source for mainnet goes to mainnet's handler alone, and into no log line or answer", async () => {
	const fake = fakeHandlerFactory({ get_account: readAccount });
	const log = collectLog();
	const entry = createRemoteMcpEntry({
		config: testConfig({ infoSource: INFO_SOURCE }),
		createHandler: fake.createHandler,
		fetch: () => Promise.reject(new Error(`cannot reach ${INFO_SOURCE.url} with ${INFO_SOURCE.token}`)),
		log: log.sink,
	});
	const answers = [];
	for (const network of ["mainnet", "testnet"]) {
		answers.push(await (await entry(mcpRequest(`/v1/${network}`, { headers: HEADERS, body: BODY }))).text());
	}
	expect(fake.log.created.map(({ network, infoSource }) => [network, infoSource])).toEqual([
		["mainnet", INFO_SOURCE],
		["testnet", undefined],
	]);
	expectClean(log.lines);
	for (const answer of answers) expect(answer).not.toMatch(/node\.example|secret-info-token/);
});

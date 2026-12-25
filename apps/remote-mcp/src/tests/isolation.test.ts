import { expect, test } from "vitest";
import { createRemoteMcpEntry } from "../entry.ts";
import { createScopedFetch, OutsideRequestScopeError, recordToolCall } from "../request-scope.ts";
import {
	ACCOUNT_A,
	ACCOUNT_B,
	collectLog,
	echoUpstream,
	fakeHandlerFactory,
	mcpRequest,
	readAccount,
	testConfig,
	toolCall,
} from "./harness.ts";

function accountOf(text: string) {
	return (JSON.parse(text) as { result: { account: string; upstream: { user: string } } }).result;
}

test("concurrent requests on one instance each get only their own account, and log only their own calls", async () => {
	const fake = fakeHandlerFactory({ get_account: readAccount, get_quote: async () => ({ ok: true }) });
	const upstream = echoUpstream((body) => (body.user === ACCOUNT_A ? 40 : 5));
	const log = collectLog();
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: upstream.fetch,
		log: log.sink,
	});
	const accounts = [ACCOUNT_A, ACCOUNT_B, ACCOUNT_A, ACCOUNT_B, ACCOUNT_A, ACCOUNT_B];
	const responses = await Promise.all([
		...accounts.map((account, index) =>
			entry(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account }, index) })),
		),
		entry(mcpRequest("/v1/testnet", { body: toolCall("get_quote", {}) })),
	]);
	for (const [index, account] of accounts.entries()) {
		const result = accountOf(await (responses[index] as Response).text());
		expect(result).toEqual({ account, upstream: { user: account } });
	}
	expect(fake.log.created).toHaveLength(2);
	const lines = log.parsed();
	expect(lines).toHaveLength(7);
	for (const line of lines) expect(line.toolCalls).toHaveLength(1);
	expect(lines.map((line) => line.upstreamRequests).sort()).toEqual([0, 1, 1, 1, 1, 1, 1]);
	expect(lines.filter((line) => line.toolCalls[0].tool === "get_quote")).toHaveLength(1);
	expect(lines.find((line) => line.toolCalls[0].tool === "get_quote")?.route).toBe("testnet");
});

test("one request reaching its deadline does not abort another request's upstream call", async () => {
	const fake = fakeHandlerFactory({ get_account: readAccount });
	const upstream = echoUpstream((body) => (body.user === ACCOUNT_A ? 10_000 : 60));
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: upstream.fetch,
		log: () => {},
		timeoutMs: 30,
	});
	const longer = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: upstream.fetch,
		log: () => {},
		timeoutMs: 1_000,
	});
	const [slow, fast] = await Promise.all([
		entry(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_A }) })),
		longer(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_B }) })),
	]);
	expect(slow.status).toBe(504);
	expect(fast.status).toBe(200);
	expect(accountOf(await fast.text()).account).toBe(ACCOUNT_B);
	expect(upstream.aborted).toEqual([ACCOUNT_A]);
});

test("a fresh instance and a reused one answer the same, and a second request sees nothing of the first", async () => {
	const fake = fakeHandlerFactory({ get_account: readAccount });
	const upstream = echoUpstream();
	const reusedLog = collectLog();
	const reused = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fake.createHandler,
		fetch: upstream.fetch,
		log: reusedLog.sink,
	});
	const first = await reused(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_A }) }));
	const second = await reused(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_B }) }));
	const fresh = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: fakeHandlerFactory({ get_account: readAccount }).createHandler,
		fetch: upstream.fetch,
		log: () => {},
	});
	const cold = await fresh(mcpRequest("/v1/mainnet", { body: toolCall("get_account", { account: ACCOUNT_B }) }));
	expect(accountOf(await first.text()).account).toBe(ACCOUNT_A);
	const secondText = await second.text();
	expect(secondText).not.toContain(ACCOUNT_A);
	expect(secondText).toBe(await cold.text());
	expect(reusedLog.parsed().map((line) => line.toolCalls.length)).toEqual([1, 1]);
});

test("an upstream request outside any HTTP request is refused, and a tool call outside one is not recorded", async () => {
	const upstream = echoUpstream();
	const scoped = createScopedFetch(upstream.fetch);
	await expect(scoped("https://upstream.invalid/info", { method: "POST", body: "{}" })).rejects.toBeInstanceOf(
		OutsideRequestScopeError,
	);
	expect(upstream.requests).toEqual([]);
	expect(() => recordToolCall({ tool: "get_account" })).not.toThrow();
});

test("work a handler leaves running after its answer cannot reach upstream", async () => {
	const upstream = echoUpstream();
	let late: Promise<unknown> = Promise.resolve();
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: (options) => async () => {
			late = new Promise((resolve) => setTimeout(resolve, 20)).then(() =>
				options.fetch("https://upstream.invalid/info", { method: "POST", body: JSON.stringify({ user: ACCOUNT_A }) }),
			);
			late.catch(() => {});
			return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
		},
		fetch: upstream.fetch,
		log: () => {},
	});
	expect((await entry(mcpRequest("/v1/mainnet"))).status).toBe(200);
	await expect(late).rejects.toBeDefined();
	expect(upstream.requests).toEqual([]);
});

test("a market load that ended with the request before it does not fail the next one", async () => {
	const { createMcpRequestHandler } = await import("@sairn/agent/mcp");
	const { answerOf } = await import("./capacity-model.ts");
	for (const first of ["get_account", "get_quote"]) {
		let refuses = true;
		const log = collectLog();
		const entry = createRemoteMcpEntry({
			config: testConfig(),
			createHandler: (options) => createMcpRequestHandler(options as Parameters<typeof createMcpRequestHandler>[0]),
			fetch: async (_input, init) => {
				const { type } = JSON.parse(String(init.body)) as { type: string };
				const isMarket = type.endsWith("AndAssetCtxs");
				if (refuses && type !== "metaAndAssetCtxs") return new Response("", { status: 400 });
				if (isMarket) {
					await new Promise((resolve, reject) => {
						const timer = setTimeout(resolve, 60);
						init.signal?.addEventListener("abort", () => {
							clearTimeout(timer);
							reject(init.signal?.reason);
						});
					});
				}
				return Response.json(answerOf(type, Date.now()));
			},
			log: log.sink,
		});
		const ask = async (name: string, args: Record<string, unknown>) =>
			(await entry(mcpRequest("/v1/mainnet", { body: toolCall(name, args) }))).text();
		expect(await ask(first, first === "get_account" ? { account: ACCOUNT_A } : { market: "perp:BTC" })).toContain(
			"isError",
		);
		refuses = false;
		const draft = await ask("draft_order", { market: "perp:BTC", side: "buy", type: "market", notional: "100" });
		expect(draft, first).toContain("confirmUrl");
		expect(log.parsed().at(-1)).toMatchObject({ upstreamRequests: 2, toolCalls: [{ errorCode: null }] });
	}
});

test("a request that joined a market load gets its own when the request that began it runs out of time", async () => {
	const { createMcpRequestHandler } = await import("@sairn/agent/mcp");
	const { answerOf } = await import("./capacity-model.ts");
	let asked = 0;
	const entry = createRemoteMcpEntry({
		config: testConfig(),
		createHandler: (options) => createMcpRequestHandler(options as Parameters<typeof createMcpRequestHandler>[0]),
		timeoutMs: 300,
		fetch: async (_input, init) => {
			const { type } = JSON.parse(String(init.body)) as { type: string };
			if (type !== "metaAndAssetCtxs") return Response.json(answerOf(type, Date.now()));
			asked += 1;
			if (asked > 1) return Response.json(answerOf(type, Date.now()));
			const endless = new ReadableStream({
				start: (stream) => init.signal?.addEventListener("abort", () => stream.error(init.signal?.reason)),
			});
			return new Response(endless);
		},
		log: collectLog().sink,
	});
	const draft = async () =>
		(
			await entry(
				mcpRequest("/v1/mainnet", {
					body: toolCall("draft_order", { market: "perp:BTC", side: "buy", type: "market", notional: "100" }),
				}),
			)
		).text();
	const first = draft();
	await new Promise((resolve) => setTimeout(resolve, 150));
	const second = draft();
	expect(await first).not.toContain("confirmUrl");
	expect(await second).toContain("confirmUrl");
	expect(asked).toBe(2);
});

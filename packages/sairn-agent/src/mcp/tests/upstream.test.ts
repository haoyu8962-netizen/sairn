import { describe, expect, test } from "vitest";
import { TOOL_ERROR_CODES, ToolError } from "../errors.ts";
import { INFO_URLS, TOOL_TIME_LIMIT_MS } from "../info-client.ts";
import { RESULT_CHARACTER_LIMIT, toCallToolResult } from "../result.ts";
import {
	ACCOUNT,
	type CallOutcome,
	call,
	callError,
	callOk,
	connect,
	fakeInfo,
	perpContext,
	perpSnapshot,
	type Route,
	type Session,
	spotSnapshot,
} from "./harness.ts";

const never = () => new Promise<never>(() => {});

describe("upstream failures", () => {
	test("the time limit is 20 seconds, retries included", () => {
		expect(TOOL_TIME_LIMIT_MS).toBe(20_000);
	});

	test("429 is RATE_LIMITED with the wait the exchange asked for, and is not retried", async () => {
		const session = await connect({
			routes: { metaAndAssetCtxs: () => new Response("slow down", { status: 429, headers: { "retry-after": "7" } }) },
		});
		const error = await callError(session, "get_markets", {});
		expect(error).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 7 });
		expect(error.message).toContain("7 seconds");
		expect(session.info.count("metaAndAssetCtxs")).toBe(1);
		await session.close();
	});

	test("a 5xx answer is retried once inside the limit", async () => {
		const session = await connect({
			routes: {
				metaAndAssetCtxs: (_body, attempt) => (attempt === 1 ? new Response("busy", { status: 502 }) : perpSnapshot()),
			},
		});
		await callOk(session, "get_markets", {});
		expect(session.info.count("metaAndAssetCtxs")).toBe(2);
		await session.close();
	});

	test("repeated 5xx, other statuses and network failures are UPSTREAM_ERROR; nothing failed is cached", async () => {
		let failing = true;
		const session = await connect({
			routes: { metaAndAssetCtxs: () => (failing ? new Response("down", { status: 503 }) : perpSnapshot()) },
		});
		expect(await callError(session, "get_markets", {})).toMatchObject({ code: "UPSTREAM_ERROR", status: 503 });
		failing = false;
		await callOk(session, "get_markets", {});
		await session.close();
		const refused = await connect({ routes: { metaAndAssetCtxs: () => new Response("no", { status: 400 }) } });
		expect(await callError(refused, "get_markets", {})).toMatchObject({ code: "UPSTREAM_ERROR", status: 400 });
		await refused.close();
		const offline = await connect({
			routes: {
				metaAndAssetCtxs: () => {
					throw new TypeError("fetch failed: secret internal detail");
				},
			},
		});
		const error = await callError(offline, "get_markets", {});
		expect(error.code).toBe("UPSTREAM_ERROR");
		expect(JSON.stringify(error)).not.toContain("secret internal detail");
		expect(offline.info.count("metaAndAssetCtxs")).toBe(2);
		await offline.close();
	});

	test("an answer that never comes is UPSTREAM_TIMEOUT within the limit", async () => {
		const session = await connect({ routes: { l2Book: never }, handler: { timeoutMs: 100 } });
		const startedAt = Date.now();
		expect((await callError(session, "get_quote", { market: "perp:BTC" })).code).toBe("UPSTREAM_TIMEOUT");
		expect(Date.now() - startedAt).toBeLessThan(2000);
		await session.close();
	});

	test("bad JSON and missing or wrong fields are UPSTREAM_INVALID, never zeros", async () => {
		const badJson = await connect({ routes: { metaAndAssetCtxs: () => new Response("{not json") } });
		expect((await callError(badJson, "get_markets", {})).code).toBe("UPSTREAM_INVALID");
		await badJson.close();
		const cases: Route[] = [
			() => perpSnapshot({ BTC: { markPx: undefined } }),
			() => perpSnapshot({ BTC: { markPx: 95000 } }),
			() => perpSnapshot({ BTC: { markPx: "1e5" } }),
			() => perpSnapshot({ BTC: { markPx: "" } }),
			() => [perpSnapshot()[0], []],
			() => null,
		];
		for (const route of cases) {
			const session = await connect({ routes: { metaAndAssetCtxs: route } });
			expect((await callError(session, "get_quote", { market: "perp:BTC" })).code).toBe("UPSTREAM_INVALID");
			await session.close();
		}
	});

	test("an account answer of the wrong shape is UPSTREAM_INVALID, not an empty account", async () => {
		for (const routes of [
			{ clearinghouseState: () => ({}) },
			{ spotClearinghouseState: () => ({ balances: "none" }) },
			{ frontendOpenOrders: () => null },
			{ userAbstraction: () => 0 },
		] as Record<string, Route>[]) {
			const session = await connect({ routes });
			expect((await callError(session, "get_account", { account: ACCOUNT })).code).toBe("UPSTREAM_INVALID");
			await session.close();
		}
	});
});

describe("cache", () => {
	test("prices are reused for one second and concurrent calls share one request", async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const session = await connect({
			routes: {
				metaAndAssetCtxs: async () => {
					await gate;
					return perpSnapshot();
				},
			},
		});
		const pending = Promise.all([
			call(session, "get_quote", { market: "perp:BTC" }),
			call(session, "get_quote", { market: "perp:ETH" }),
			call(session, "get_markets", { kind: "perp" }),
		]);
		await new Promise((resolve) => setTimeout(resolve, 50));
		release();
		const outcomes: CallOutcome[] = await pending;
		expect(outcomes.every((outcome) => !outcome.isError)).toBe(true);
		expect(session.info.count("metaAndAssetCtxs")).toBe(1);
		session.clock.now += 900;
		await callOk(session, "get_quote", { market: "perp:BTC" });
		expect(session.info.count("metaAndAssetCtxs")).toBe(1);
		session.clock.now += 200;
		await callOk(session, "get_quote", { market: "perp:BTC" });
		expect(session.info.count("metaAndAssetCtxs")).toBe(2);
		expect(session.info.count("l2Book")).toBe(4);
		await session.close();
	});

	test("the market list is kept for 60 seconds, and a price that no longer matches it is STALE_DATA", async () => {
		let renamed = false;
		const session = await connect({
			routes: {
				metaAndAssetCtxs: () => {
					const [meta, contexts] = perpSnapshot() as [{ universe: { name: string }[] }, unknown[]];
					if (renamed) meta.universe[1] = { ...meta.universe[1], name: "NEWETH" };
					return [meta, contexts];
				},
			},
		});
		await callOk(session, "get_markets", {});
		renamed = true;
		session.clock.now += 5000;
		const listed = await callOk(session, "get_markets", { kind: "perp" });
		expect((listed.structured?.markets as { market: string }[]).map((market) => market.market)).toContain("perp:ETH");
		expect((await callError(session, "get_quote", { market: "perp:ETH" })).code).toBe("STALE_DATA");
		session.clock.now += 60_000;
		const refreshed = await callOk(session, "get_markets", { kind: "perp" });
		expect((refreshed.structured?.markets as { market: string }[]).map((market) => market.market)).toContain(
			"perp:NEWETH",
		);
		await session.close();
	});

	test("a shared load that one call gave up on ends by its own deadline and frees the cache", async () => {
		let healthy = false;
		const session = await connect({
			routes: {
				spotMetaAndAssetCtxs: () => (healthy ? spotSnapshot() : new Response("{not json", { status: 200 })),
				metaAndAssetCtxs: () => (healthy ? perpSnapshot() : never()),
			},
			handler: { timeoutMs: 50 },
		});
		expect((await callError(session, "get_markets", {})).code).toBe("UPSTREAM_INVALID");
		await new Promise((resolve) => setTimeout(resolve, 90));
		healthy = true;
		await callOk(session, "get_markets", {});
		expect(session.info.count("metaAndAssetCtxs")).toBe(2);
		await session.close();
	});

	test("a caller that fails early does not cancel the load another caller waits on", async () => {
		const session = await connect({
			routes: {
				userAbstraction: () => new Response("{not json", { status: 200 }),
				metaAndAssetCtxs: () => new Promise((resolve) => setTimeout(() => resolve(perpSnapshot()), 60)),
			},
			handler: { timeoutMs: 1_000 },
		});
		const [account, quote] = await Promise.all([
			call(session, "get_account", { account: ACCOUNT }),
			call(session, "get_quote", { market: "perp:BTC" }),
		]);
		expect(account.json.code).toBe("UPSTREAM_INVALID");
		expect(quote.isError).toBe(false);
		expect(session.info.count("metaAndAssetCtxs")).toBe(1);
		await session.close();
	});

	test("each network reads only its own fixed /info address", async () => {
		for (const network of ["mainnet", "testnet"] as const) {
			const info = fakeInfo();
			const session = await connect({ info, handler: { network } });
			await callOk(session, "get_quote", { market: "perp:BTC" });
			await callOk(session, "get_account", { account: ACCOUNT });
			expect(new Set(info.requests.map((request) => request.url))).toEqual(new Set([INFO_URLS[network]]));
			await session.close();
		}
		expect(INFO_URLS).toEqual({
			mainnet: "https://api.hyperliquid.xyz/info",
			testnet: "https://api.hyperliquid-testnet.xyz/info",
		});
	});
});

test("every error code has a path that produces it", async () => {
	const seen = new Set<string>();
	const expectCode = async (session: Session, code: string, name: string, args: Record<string, unknown>) => {
		const error = await callError(session, name, args);
		expect(error.code).toBe(code);
		expect(typeof error.message).toBe("string");
		expect(typeof error.next).toBe("string");
		seen.add(error.code);
		await session.close();
	};
	const draft = { market: "perp:BTC", side: "buy", type: "market", size: "0.01" };
	await expectCode(await connect(), "INVALID_ARGUMENT", "get_markets", { limit: 0 });
	await expectCode(await connect(), "AMBIGUOUS_MARKET", "get_quote", { market: "BTC" });
	await expectCode(await connect(), "MARKET_NOT_FOUND", "get_quote", { market: "perp:NOPE" });
	await expectCode(await connect(), "MARKET_NOT_ALLOWED", "draft_order", {
		market: "spot:PURR/USDC",
		side: "buy",
		type: "market",
		notional: "20",
	});
	await expectCode(await connect(), "MIN_NOTIONAL", "draft_order", { ...draft, size: "0.0001" });
	await expectCode(await connect(), "PRICE_DEVIATION", "draft_order", {
		...draft,
		type: "limit",
		limitPrice: "99000",
	});
	const changing = await connect({
		routes: {
			metaAndAssetCtxs: (_, call) => {
				const snapshot = perpSnapshot() as [{ universe: Record<string, unknown>[] }, unknown];
				if (call > 1) snapshot[0].universe[0] = { ...snapshot[0].universe[0], szDecimals: 4 };
				return snapshot;
			},
		},
	});
	await callOk(changing, "get_markets", {});
	changing.clock.now += 1_100;
	await expectCode(changing, "STALE_DATA", "draft_order", draft);
	await expectCode(
		await connect({ routes: { metaAndAssetCtxs: () => perpSnapshot({ BTC: perpContext({ markPx: "0" }) }) } }),
		"UPSTREAM_INVALID",
		"draft_order",
		draft,
	);
	await expectCode(await connect(), "ACCOUNT_NOT_SET", "get_history", { type: "fills" });
	await expectCode(
		await connect({ routes: { l2Book: () => new Response("", { status: 429 }) } }),
		"RATE_LIMITED",
		"get_quote",
		{ market: "perp:BTC" },
	);
	await expectCode(
		await connect({ routes: { l2Book: never }, handler: { timeoutMs: 50 } }),
		"UPSTREAM_TIMEOUT",
		"get_quote",
		{ market: "perp:BTC" },
	);
	await expectCode(
		await connect({ routes: { l2Book: () => new Response("", { status: 404 }) } }),
		"UPSTREAM_ERROR",
		"get_quote",
		{ market: "perp:BTC" },
	);
	await expectCode(await connect({ routes: { l2Book: () => ({ coin: "BTC" }) } }), "UPSTREAM_INVALID", "get_quote", {
		market: "perp:BTC",
	});
	await expectCode(
		await connect({ handler: { randomBytes: () => new Uint8Array(0) } }),
		"INTERNAL_ERROR",
		"draft_order",
		draft,
	);
	try {
		toCallToolResult({ text: "x".repeat(RESULT_CHARACTER_LIMIT) });
	} catch (error) {
		expect(error).toBeInstanceOf(ToolError);
		seen.add((error as ToolError).code);
	}
	expect([...seen].sort()).toEqual([...TOOL_ERROR_CODES].sort());
});

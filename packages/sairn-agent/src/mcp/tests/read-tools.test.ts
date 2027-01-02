import { describe, expect, test } from "vitest";
import {
	ACCOUNT,
	callError,
	callOk,
	clearinghouseState,
	connect,
	fill,
	frontendOrder,
	INJECTION,
	l2Book,
	NOW,
	perpSnapshot,
	spotClearinghouseState,
	spotSnapshot,
	WHOLE_ACCOUNT,
} from "./harness.ts";

describe("get_markets", () => {
	test("lists every market that shares a name, with draft eligibility, and never picks one", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "get_markets", { query: "BTC" });
		const markets = structured?.markets as Record<string, unknown>[];
		expect(markets.map((market) => market.market)).toEqual(["perp:BTC", "spot:BTC/USDC"]);
		expect(markets[0]).toMatchObject({ assetId: 0, coin: "BTC", sizeDecimals: 5, maxLeverage: 40, canDraft: true });
		expect(markets[1]).toMatchObject({ assetId: 10142, coin: "@142", canDraft: true, canAuto: false });
		expect(markets[1]?.untrustedText).toBe("Unit Bitcoin");
		expect(structured).toMatchObject({ matched: 2, truncated: false, note: null });
		await session.close();
	});

	test("puts text a deployer wrote, injection included, only in untrustedText, unchanged", async () => {
		const session = await connect();
		const { structured, text } = await callOk(session, "get_markets", { query: "EVIL" });
		const markets = structured?.markets as Record<string, unknown>[];
		expect(markets).toHaveLength(1);
		expect(markets[0]).toMatchObject({ market: "spot:EVIL/USDC", canDraft: false, untrustedText: INJECTION });
		expect(text.split(INJECTION).length - 1).toBe(1);
		await session.close();
	});

	test("bounds long deployer text", async () => {
		const long = "x".repeat(5000);
		const [meta, contexts] = spotSnapshot() as [{ tokens: { name: string; fullName: string | null }[] }, unknown];
		for (const token of meta.tokens) if (token.name === "EVIL") token.fullName = long;
		const session = await connect({ routes: { spotMetaAndAssetCtxs: () => [meta, contexts] } });
		const { structured } = await callOk(session, "get_markets", { query: "EVIL" });
		const [market] = structured?.markets as { untrustedText: string }[];
		expect(market?.untrustedText).toBe(`${"x".repeat(200)}…`);
		await session.close();
	});

	test("says when more markets match than it shows", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "get_markets", { limit: 2 });
		expect(structured).toMatchObject({ truncated: true, matched: 7 });
		expect((structured?.markets as unknown[]).length).toBe(2);
		expect(String(structured?.note)).toContain("Showing 2 of 7");
		await session.close();
	});
});

describe("get_quote", () => {
	test("returns the book, mark, funding and the next funding time", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "get_quote", { market: "perp:BTC", depth: 1 });
		expect(structured).toMatchObject({
			market: "perp:BTC",
			bestBid: "95000",
			bestAsk: "95002",
			mid: "95001",
			mark: "95000",
			oracle: "94990",
			previousDayPrice: "94000",
			change24hPercent: "1.06",
			fundingRateHourly: "0.0000125",
			nextFundingAt: "2026-12-17T09:00:00.000Z",
			bids: [{ price: "95000", size: "1.5", orders: 3 }],
			asks: [{ price: "95002", size: "0.5", orders: 2 }],
		});
		await session.close();
	});

	test("an empty side is reported empty, with no estimated mid", async () => {
		const session = await connect({
			routes: { l2Book: (body) => ({ ...l2Book(body.coin as string), levels: [[{ px: "1", sz: "1", n: 1 }], []] }) },
		});
		const { structured } = await callOk(session, "get_quote", { market: "perp:BTC" });
		expect(structured).toMatchObject({ bestAsk: null, mid: null, asks: [] });
		await session.close();
	});

	test.each([
		[
			"bids out of order",
			[
				[
					{ px: "94999", sz: "1", n: 1 },
					{ px: "95000", sz: "1", n: 1 },
				],
				[{ px: "95002", sz: "1", n: 1 }],
			],
		],
		[
			"asks out of order",
			[
				[{ px: "95000", sz: "1", n: 1 }],
				[
					{ px: "95003", sz: "1", n: 1 },
					{ px: "95002", sz: "1", n: 1 },
				],
			],
		],
		[
			"a price listed twice",
			[
				[
					{ px: "95000", sz: "1", n: 1 },
					{ px: "95000", sz: "2", n: 1 },
				],
				[],
			],
		],
		["a crossed book", [[{ px: "95003", sz: "1", n: 1 }], [{ px: "95002", sz: "1", n: 1 }]]],
	])("a book with %s is UPSTREAM_INVALID, never a best price picked from it", async (_, levels) => {
		const session = await connect({ routes: { l2Book: (body) => ({ ...l2Book(body.coin as string), levels }) } });
		expect((await callError(session, "get_quote", { market: "perp:BTC" })).code).toBe("UPSTREAM_INVALID");
		await session.close();
	});

	test("an old book is STALE_DATA and a book for another coin is UPSTREAM_INVALID", async () => {
		const stale = await connect({ routes: { l2Book: (body) => l2Book(body.coin as string, NOW - 11_000) } });
		expect((await callError(stale, "get_quote", { market: "perp:BTC" })).code).toBe("STALE_DATA");
		await stale.close();
		const other = await connect({ routes: { l2Book: () => l2Book("ETH") } });
		expect((await callError(other, "get_quote", { market: "perp:BTC" })).code).toBe("UPSTREAM_INVALID");
		await other.close();
	});
});

describe("get_candles", () => {
	const candle = (t: number, close = "100") => ({
		t,
		T: t + 59_999,
		s: "BTC",
		i: "1m",
		o: "99",
		c: close,
		h: "101",
		l: "98",
		v: "5",
		n: 3,
	});

	test("returns compact rows oldest first, marks an open last candle and offers older pages", async () => {
		const session = await connect({
			routes: {
				candleSnapshot: () => [candle(NOW - 60_000), candle(NOW - 180_000), candle(NOW - 120_000), candle(NOW)],
			},
		});
		const { structured } = await callOk(session, "get_candles", { market: "perp:BTC", interval: "1m", limit: 3 });
		expect(structured?.columns).toEqual(["openTimeMs", "open", "high", "low", "close", "volume"]);
		expect((structured?.candles as unknown[][]).map((row) => row[0])).toEqual([NOW - 120_000, NOW - 60_000, NOW]);
		expect(structured).toMatchObject({ lastCandleOpen: true, truncated: false });
		expect(structured?.olderEndTime).toBe(new Date(NOW - 120_001).toISOString());
		const request = session.info.requests.find((entry) => entry.body.type === "candleSnapshot");
		expect(request?.body.req).toEqual({ coin: "BTC", interval: "1m", startTime: NOW - 180_000, endTime: NOW });
		await session.close();
	});

	test("the first instant of 1970 has no usable older cursor", async () => {
		const session = await connect({ routes: { candleSnapshot: () => [candle(0)] } });
		const { structured } = await callOk(session, "get_candles", {
			market: "perp:BTC",
			interval: "1m",
			endTime: "1970-01-01T00:00:00Z",
			limit: 1,
		});
		expect(structured?.candles).toHaveLength(1);
		expect(structured?.olderEndTime).toBeNull();
		await session.close();
	});

	describe("past the 5,000 candles the exchange keeps", () => {
		const MINUTE = 60_000;
		const HOUR = 60 * MINUTE;
		/** Off the minute, as a real clock is. */
		const CLOCK = NOW + 25_000;
		const OLDEST_KEPT = NOW - 4999 * MINUTE;
		const kept = (body: Record<string, unknown>) => {
			const { startTime, endTime } = body.req as { startTime: number; endTime: number };
			const first = Math.max(OLDEST_KEPT, Math.ceil(startTime / MINUTE) * MINUTE);
			const count = Math.max(0, Math.floor((Math.min(endTime, NOW) - first) / MINUTE) + 1);
			return Array.from({ length: count }, (_, index) => candle(first + index * MINUTE));
		};
		const read = async (endTime: number, limit = 100, now = CLOCK) => {
			const session = await connect({ routes: { candleSnapshot: kept } });
			session.clock.now = now;
			const { structured } = await callOk(session, "get_candles", {
				market: "perp:BTC",
				interval: "1m",
				limit,
				endTime: new Date(endTime).toISOString(),
			});
			await session.close();
			return structured as { candles: unknown[]; note: string | null; olderEndTime: string | null };
		};

		test.each([
			["empty answer", NOW - 16 * 24 * 60 * MINUTE, 0],
			["answer cut short", OLDEST_KEPT + 40 * MINUTE, 41],
			["answer one candle short", OLDEST_KEPT + 99 * MINUTE - 1, 99],
		])("an %s says why", async (_, endTime, count) => {
			const result = await read(endTime);
			expect(result.candles).toHaveLength(count);
			expect(result.olderEndTime).toBeNull();
			expect(result.note).toContain("5,000 most recent candles");
			expect(result.note).toContain("longer interval");
		});

		test.each([NOW, NOW + 1, CLOCK, NOW + 59_999])("one candle past the limit says why at clock %d", async (now) => {
			const result = await read(OLDEST_KEPT + 98 * MINUTE, 100, now);
			expect(result.candles).toHaveLength(99);
			expect(result.note).toContain("5,000 most recent candles");
		});

		test.each([
			["while the market was looked up", "metaAndAssetCtxs", 1],
			["while the market was looked up", "metaAndAssetCtxs", 100],
			["while the candles were read", "candleSnapshot", 1],
			["while the candles were read", "candleSnapshot", 100],
		])("a minute that ends %s moves the limit too (%s, limit %i)", async (_, during, limit) => {
			let now = NOW - 1;
			const startMinute = () => {
				now = NOW;
			};
			const session = await connect({
				handler: { now: () => now },
				routes: {
					metaAndAssetCtxs: () => {
						if (during === "metaAndAssetCtxs") startMinute();
						return perpSnapshot();
					},
					candleSnapshot: (body) => {
						startMinute();
						return kept(body);
					},
				},
			});
			const { structured } = await callOk(session, "get_candles", {
				market: "perp:BTC",
				interval: "1m",
				limit,
				endTime: new Date(NOW - (5001 - limit) * MINUTE).toISOString(),
			});
			expect(structured?.candles).toHaveLength(limit - 1);
			expect(structured?.note).toContain("5,000 most recent candles");
			await session.close();
		});

		test.each([1, 100])(
			"a clock set back over the minute while the candles were read keeps the note, limit %i",
			async (limit) => {
				let now = NOW + 100;
				const session = await connect({
					handler: { now: () => now },
					routes: {
						candleSnapshot: (body) => {
							now = NOW - 100;
							return kept(body);
						},
					},
				});
				const { structured } = await callOk(session, "get_candles", {
					market: "perp:BTC",
					interval: "1m",
					limit,
					endTime: new Date(NOW - (5001 - limit) * MINUTE).toISOString(),
				});
				expect(structured?.candles).toHaveLength(limit - 1);
				expect(structured?.note).toContain("5,000 most recent candles");
				await session.close();
			},
		);

		test.each([
			["the market lookup", false, 1],
			["the market lookup", false, 100],
			["a retry", true, 1],
			["a retry", true, 100],
		])(
			"a minute that began by %s and was then set back keeps the note (retry %s, limit %i)",
			async (_, retry, limit) => {
				let now = NOW - 5_200;
				const session = await connect({
					handler: { now: () => now },
					routes: {
						metaAndAssetCtxs: () => {
							if (!retry) now = NOW - 4_900;
							return perpSnapshot();
						},
						candleSnapshot: (body, call) => {
							if (retry && call === 1) {
								now = NOW - 4_900;
								return new Response(null, { status: 503 });
							}
							now = NOW - 5_001;
							return kept(body);
						},
					},
				});
				const { structured } = await callOk(session, "get_candles", {
					market: "perp:BTC",
					interval: "1m",
					limit,
					endTime: new Date(NOW - (5001 - limit) * MINUTE).toISOString(),
				});
				expect(session.info.count("candleSnapshot")).toBe(retry ? 2 : 1);
				expect(structured?.candles).toHaveLength(limit - 1);
				expect(structured?.note).toContain("5,000 most recent candles");
				await session.close();
			},
		);

		test.each([
			["began the minute before this clock did", -100, -50, 1],
			["began the minute before this clock did", -100, -50, 100],
			["may have answered before the minute began", -50, 10, 100],
		])("names the limit only as possible when the exchange %s (%i, %i, limit %i)", async (_, before, after, limit) => {
			let now = NOW + before;
			const session = await connect({
				handler: { now: () => now },
				routes: {
					candleSnapshot: (body) => {
						now = NOW + after;
						return kept(body);
					},
				},
			});
			const { structured } = await callOk(session, "get_candles", {
				market: "perp:BTC",
				interval: "1m",
				limit,
				endTime: new Date(NOW - (5001 - limit) * MINUTE).toISOString(),
			});
			expect(structured?.candles).toHaveLength(limit - 1);
			expect(structured?.olderEndTime).toBeNull();
			expect(structured?.note).toContain("5,000 most recent candles");
			expect(structured?.note).toContain("before the market was listed");
			await session.close();
		});

		test("blames the limit for certain once the window starts well before it", async () => {
			expect((await read(OLDEST_KEPT + 98 * MINUTE)).note).toContain("part of the time asked for is older");
		});

		test("a full page has no note, the last one the exchange keeps included", async () => {
			expect((await read(NOW)).note).toBeNull();
			const last = await read(OLDEST_KEPT + 99 * MINUTE);
			expect(last.candles).toHaveLength(100);
			expect(last.note).toBeNull();
			expect((await read(Date.parse(last.olderEndTime as string))).note).toContain("5,000");
		});

		test.each([
			["newest 1m page", "1m", MINUTE, CLOCK],
			["newest 1h page", "1h", HOUR, CLOCK],
			["1h page inside the oldest kept candle", "1h", HOUR, NOW - 4899 * HOUR],
			["1h page that starts at the oldest kept candle", "1h", HOUR, NOW - 4900 * HOUR],
			["1m page that starts at the oldest kept candle, on the minute", "1m", MINUTE, NOW - 4900 * MINUTE, NOW],
			[
				"1m page that starts at the oldest kept candle, a millisecond later",
				"1m",
				MINUTE,
				NOW - 4900 * MINUTE,
				NOW + 1,
			],
			[
				"1m page that starts at the oldest kept candle, late in the minute",
				"1m",
				MINUTE,
				NOW - 4900 * MINUTE,
				NOW + 59_999,
			],
		])(
			"a short %s of a market listed inside it is not blamed on the limit",
			async (_, interval, length, endTime, clock = CLOCK) => {
				const newest = Math.floor(endTime / length) * length;
				const listed = Array.from({ length: 11 }, (_, index) => {
					const t = newest - (10 - index) * length;
					return { ...candle(t), T: t + length - 1, i: interval };
				});
				const session = await connect({ routes: { candleSnapshot: () => listed } });
				session.clock.now = clock;
				const { structured } = await callOk(session, "get_candles", {
					market: "perp:BTC",
					interval,
					limit: 100,
					endTime: new Date(endTime).toISOString(),
				});
				expect(structured?.candles).toHaveLength(11);
				expect(structured).toMatchObject({ note: null, olderEndTime: null });
				await session.close();
			},
		);
	});

	test("a bad time or interval is INVALID_ARGUMENT, a broken candle UPSTREAM_INVALID", async () => {
		const session = await connect({ routes: { candleSnapshot: () => [{ ...candle(NOW), c: null }] } });
		expect(
			(await callError(session, "get_candles", { market: "perp:BTC", interval: "1m", endTime: "yesterday" })).code,
		).toBe("INVALID_ARGUMENT");
		expect((await callError(session, "get_candles", { market: "perp:BTC", interval: "2m" })).code).toBe(
			"INVALID_ARGUMENT",
		);
		expect((await callError(session, "get_candles", { market: "perp:BTC", interval: "1m" })).code).toBe(
			"UPSTREAM_INVALID",
		);
		await session.close();
	});
});

describe("get_account", () => {
	test("needs an address: ACCOUNT_NOT_SET without one", async () => {
		const session = await connect();
		const error = await callError(session, "get_account", {});
		expect(error.code).toBe("ACCOUNT_NOT_SET");
		expect(session.info.requests).toHaveLength(0);
		await session.close();
	});

	test("a unified account's equity is its spot balances only; perp value is never added", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(structured).toMatchObject({ account: "0x1111...1111", accountMode: "unifiedAccount" });
		expect(structured?.summary).toMatchObject({
			equityBasis: "unified-spot-balances",
			equityUsdc: "1961",
			availableUsdc: { shared: "900", perp: null, spot: null },
			unpricedTokens: [],
		});
		expect(structured?.perp).toMatchObject({ accountValue: "1000", includedInSpotBalances: true });
		const balances = structured?.balances as { token: string; valueUsdc: string }[];
		expect(balances.map((row) => [row.token, row.valueUsdc])).toEqual([
			["USDC", "1000"],
			["BTC", "951"],
			["PURR", "10"],
		]);
		const [position] = structured?.positions as Record<string, unknown>[];
		expect(position).toMatchObject({
			market: "perp:BTC",
			side: "short",
			size: "0.01",
			markPrice: "95000",
			liquidationDistancePercent: "89.47",
		});
		const [order] = structured?.openOrders as Record<string, unknown>[];
		expect(order).toMatchObject({ market: "perp:BTC", side: "buy", orderId: "77", source: "draft" });
		await session.close();
	});

	test.each([
		["unifiedAccount", { shared: "100", perp: null, spot: null }],
		["portfolioMargin", { shared: "100", perp: null, spot: null }],
		["disabled", { shared: null, perp: "900", spot: "100" }],
	])("%s: available is total minus hold, never the distance to liquidation", async (mode, availableUsdc) => {
		const session = await connect({
			routes: {
				userAbstraction: () => mode,
				spotClearinghouseState: () =>
					spotClearinghouseState({
						balances: [
							{ coin: "USDC", token: 0, total: "1000", hold: "900", entryNtl: "0" },
							{ coin: "HYPE", token: 150, total: "10", hold: "10", entryNtl: "0" },
							{ coin: "PURR", token: 1, total: "50", hold: "0", entryNtl: "10" },
						],
						tokenToAvailableAfterMaintenance: [
							[0, "950"],
							[150, "10"],
							[1, "20"],
						],
					}),
			},
		});
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT });
		expect(structured?.summary).toMatchObject({ availableUsdc });
		const balances = structured?.balances as { token: string; available: string }[];
		expect(Object.fromEntries(balances.map((row) => [row.token, row.available]))).toEqual({
			USDC: "100",
			HYPE: "0",
			PURR: "50",
		});
		await session.close();
	});

	const PERP_FIGURES_NOTE = "perp.accountValue and perp.withdrawable are not usable balances";
	const BORROWING_NOTE = "can borrow against collateral";

	test.each([
		["unifiedAccount", { perpFigures: true, borrowing: false }],
		["portfolioMargin", { perpFigures: true, borrowing: true }],
		["disabled", { perpFigures: false, borrowing: false }],
	])("%s: the note says which figures are not what the account can use", async (mode, expected) => {
		const session = await connect({ routes: { userAbstraction: () => mode } });
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT });
		const { note } = structured?.summary as { note: string };
		expect({ perpFigures: note.includes(PERP_FIGURES_NOTE), borrowing: note.includes(BORROWING_NOTE) }).toEqual(
			expected,
		);
		await session.close();
	});

	test.each([
		["12.5", "-12.5"],
		["-0.5", "0.5"],
		["0.0", "0"],
	])("funding the exchange counts as %s paid is shown as %s, signed as in get_history", async (sinceOpen, shown) => {
		const state = clearinghouseState();
		(state.assetPositions[0] as { position: Record<string, unknown> }).position.cumFunding = {
			allTime: "7",
			sinceOpen,
			sinceChange: "3",
		};
		const session = await connect({ routes: { clearinghouseState: () => state } });
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT });
		expect((structured?.positions as { fundingSinceOpen: string }[])[0]?.fundingSinceOpen).toBe(shown);
		expect(structured?.note).toContain("A negative fundingSinceOpen was paid by the account");
		await session.close();
	});

	test("a separate account adds perp and spot, and lists their available USDC apart", async () => {
		const session = await connect({ routes: { userAbstraction: () => "disabled" } });
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT, include: ["positions"] });
		expect(structured?.summary).toMatchObject({
			equityBasis: "perp-plus-spot",
			equityUsdc: "2961",
			availableUsdc: { shared: null, perp: "900", spot: "900" },
		});
		expect(structured).toMatchObject({ balances: null, openOrders: null });
		expect(session.info.count("frontendOpenOrders")).toBe(0);
		await session.close();
	});

	test("open orders are read only when asked for, and the answer says that they were not", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT });
		expect(session.info.requests.map(({ body }) => body.type).sort()).toEqual([
			"clearinghouseState",
			"metaAndAssetCtxs",
			"spotClearinghouseState",
			"spotMetaAndAssetCtxs",
			"userAbstraction",
		]);
		expect(structured).toMatchObject({ openOrders: null, omitted: { openOrders: 0 } });
		expect(structured?.balances).toHaveLength(3);
		expect(structured?.positions).toHaveLength(1);
		expect(structured?.scope).toMatchObject({ openOrders: "not_read" });
		expect(structured?.note).toContain("not asked for: openOrders; null there does not mean that there are none");
		expect(structured?.note).toContain('with include ["balances","positions","openOrders"]');
		const whole = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(whole.structured?.openOrders).toHaveLength(1);
		expect(whole.structured?.scope).toMatchObject({ openOrders: "main_perp_dex_and_spot" });
		expect(whole.structured?.note).not.toContain("not asked for");
		const orders = await callOk(session, "get_account", { account: ACCOUNT, include: ["openOrders"] });
		expect(orders.structured).toMatchObject({ balances: null, positions: null });
		expect(orders.structured?.note).toContain("not asked for: balances, positions;");
		await session.close();
	});

	test("an account state older than a minute is STALE_DATA", async () => {
		const session = await connect({ routes: { clearinghouseState: () => clearinghouseState({ time: NOW - 60_000 }) } });
		await callOk(session, "get_account", { account: ACCOUNT });
		session.clock.now += 1;
		expect((await callError(session, "get_account", { account: ACCOUNT })).code).toBe("STALE_DATA");
		await session.close();
	});

	test("an unsupported mode adds nothing up", async () => {
		const session = await connect({ routes: { userAbstraction: () => "dexAbstraction" } });
		const { structured } = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(structured).toMatchObject({ accountMode: "dexAbstraction", untrustedText: null });
		expect(structured?.summary).toMatchObject({
			equityBasis: "unavailable",
			equityUsdc: null,
			note: expect.stringContaining("does not combine balances for this account mode"),
		});
		await session.close();
	});

	test("a token without a USDC price is named, not valued at zero", async () => {
		const session = await connect({
			routes: {
				spotClearinghouseState: () =>
					spotClearinghouseState({ balances: [{ coin: "EVIL", token: 300, total: "5", hold: "0", entryNtl: "0" }] }),
				spotMetaAndAssetCtxs: () => spotSnapshot({ "@300": { markPx: "0" } }),
			},
		});
		const { structured } = await callOk(session, "get_account", WHOLE_ACCOUNT);
		expect(structured?.summary).toMatchObject({ equityUsdc: "0", unpricedTokens: ["EVIL"], unpricedCount: 1 });
		expect(String((structured?.summary as { note: string }).note)).toContain("left out of equity");
		expect(String((structured?.summary as { note: string }).note)).not.toContain("EVIL");
		expect((structured?.balances as { valueUsdc: string | null }[])[0]?.valueUsdc).toBeNull();
		await session.close();
	});

	test("a broken position fails the whole answer; a broken open order is left out and counted", async () => {
		const broken = clearinghouseState();
		(broken.assetPositions[0] as { position: Record<string, unknown> }).position.unrealizedPnl = undefined;
		const session = await connect({ routes: { clearinghouseState: () => broken } });
		expect((await callError(session, "get_account", WHOLE_ACCOUNT)).code).toBe("UPSTREAM_INVALID");
		await session.close();
		const badOrder = await connect({
			routes: { frontendOpenOrders: () => [frontendOrder(), { ...frontendOrder({ oid: 78 }), side: "X" }] },
		});
		const { structured } = await callOk(badOrder, "get_account", WHOLE_ACCOUNT);
		expect(structured).toMatchObject({ unreadableOpenOrders: 1, omitted: { openOrders: 0 } });
		expect((structured?.openOrders as { orderId: string }[]).map((order) => order.orderId)).toEqual(["77"]);
		expect(String(structured?.note)).toContain("unreadableOpenOrders");
		await badOrder.close();
		const duplicate = await connect({ routes: { frontendOpenOrders: () => [frontendOrder(), frontendOrder()] } });
		expect((await callError(duplicate, "get_account", WHOLE_ACCOUNT)).code).toBe("UPSTREAM_INVALID");
		await duplicate.close();
	});
});

describe("get_history", () => {
	test("lists fills newest first with fees, PnL and the AI source, and pages with a cursor", async () => {
		const fills = Array.from({ length: 5 }, (_, index) =>
			fill({
				tid: index + 1,
				time: NOW - (index + 1) * 1000,
				cloid: index === 0 ? "0x53410100bbbbbbbbbbbbbbbbbbbbbbbb" : null,
			}),
		);
		const session = await connect({ routes: { userFills: () => fills } });
		const first = await callOk(session, "get_history", { account: ACCOUNT, type: "fills", limit: 2 });
		const rows = first.structured?.fills as Record<string, unknown>[];
		expect(rows.map((row) => row.time)).toEqual([
			new Date(NOW - 1000).toISOString(),
			new Date(NOW - 2000).toISOString(),
		]);
		expect(rows[0]).toMatchObject({
			market: "perp:BTC",
			fee: "0.4275",
			feeToken: "USDC",
			realizedPnl: "0",
			source: "draft",
		});
		expect(rows[1]?.source).toBeNull();
		expect(first.structured).toMatchObject({ funding: null, orders: null, truncated: false });
		const cursor = first.structured?.nextCursor as string;
		expect(cursor).toMatch(/^fills:/);
		const second = await callOk(session, "get_history", { account: ACCOUNT, type: "fills", limit: 10, cursor });
		expect((second.structured?.fills as unknown[]).length).toBe(3);
		expect(second.structured?.nextCursor).toBeNull();
		await session.close();
	});

	test("filters by market and since, and flags what lies beyond the 2,000 records the exchange serves", async () => {
		const fills = Array.from({ length: 2000 }, (_, index) =>
			fill({ tid: index + 1, time: NOW - (index + 1) * 1000, coin: index % 2 === 0 ? "BTC" : "ETH" }),
		);
		const session = await connect({ routes: { userFills: () => fills } });
		const filtered = await callOk(session, "get_history", {
			account: ACCOUNT,
			type: "fills",
			market: "perp:ETH",
			since: new Date(NOW - 10_500).toISOString(),
		});
		expect((filtered.structured?.fills as { coin: string }[]).map((row) => row.coin)).toEqual(Array(5).fill("ETH"));
		expect(filtered.structured?.truncated).toBe(false);
		const all = await callOk(session, "get_history", { account: ACCOUNT, type: "fills", limit: 200 });
		expect(all.structured?.truncated).toBe(false);
		expect(all.structured?.nextCursor).not.toBeNull();
		await session.close();
	});

	test("funding walks the time window forward and refuses a window too large to read whole", async () => {
		const payment = (time: number, coin = "BTC") => ({
			time,
			hash: `0x${"0".repeat(64)}`,
			delta: { type: "funding", coin, usdc: "-0.5", szi: "0.01", fundingRate: "0.0000125", nSamples: null },
		});
		const page = (start: number) => Array.from({ length: 500 }, (_, index) => payment(start + index * 1000));
		const session = await connect({
			routes: {
				userFunding: (body, call) =>
					call === 1 ? page(body.startTime as number) : [payment((body.startTime as number) + 1)],
			},
		});
		const { structured } = await callOk(session, "get_history", { account: ACCOUNT, type: "funding", limit: 3 });
		expect(structured?.windowStart).toBe(new Date(NOW - 7 * 24 * 3_600_000).toISOString());
		expect((structured?.funding as { amountUsdc: string }[])[0]).toMatchObject({
			amountUsdc: "-0.5",
			market: "perp:BTC",
		});
		expect(session.info.count("userFunding")).toBe(2);
		await session.close();
		const busy = await connect({ routes: { userFunding: (body) => page(body.startTime as number) } });
		const error = await callError(busy, "get_history", { account: ACCOUNT, type: "funding" });
		expect(error.code).toBe("INVALID_ARGUMENT");
		expect(error.next).toBe(
			"Call get_history again with a later since and no cursor. A market does not make the range smaller.",
		);
		expect(busy.info.count("userFunding")).toBe(4);
		await busy.close();
	});

	test("past orders keep the exchange status and the filled size", async () => {
		const session = await connect({
			routes: {
				historicalOrders: () => [
					{ order: frontendOrder({ sz: "0.004" }), status: "canceled", statusTimestamp: NOW - 5000 },
				],
			},
		});
		const { structured } = await callOk(session, "get_history", { account: ACCOUNT, type: "orders" });
		expect((structured?.orders as Record<string, unknown>[])[0]).toMatchObject({
			status: "canceled",
			size: "0.01",
			filledSize: "0.006",
			source: "draft",
		});
		await session.close();
	});

	test.each(["funding", "orders"])("filters raw %s by coin before choosing the next cursor", async (type) => {
		const coins = ["BTC", "ETH", "BTC", "ETH"];
		const session = await connect({
			routes: {
				historicalOrders: () =>
					coins.map((coin, index) => ({
						order: frontendOrder({ coin, oid: index + 1, timestamp: NOW - index * 1000 }),
						status: "canceled",
						statusTimestamp: NOW,
					})),
				userFunding: () =>
					coins.map((coin, index) => ({
						time: NOW - index * 1000,
						delta: { type: "funding", coin, usdc: "-0.5", szi: "0.01", fundingRate: "0.0000125" },
					})),
			},
		});
		const args = { type, market: "perp:ETH", account: ACCOUNT, limit: 1 };
		const first = await callOk(session, "get_history", args);
		expect(first.structured?.[type]).toMatchObject([{ coin: "ETH", time: new Date(NOW - 1000).toISOString() }]);
		const cursor = first.structured?.nextCursor;
		expect(cursor).toBeTypeOf("string");
		const second = await callOk(session, "get_history", { ...args, cursor });
		expect(second.structured?.[type]).toMatchObject([{ coin: "ETH", time: new Date(NOW - 3000).toISOString() }]);
		expect(second.structured?.nextCursor).toBeNull();
		await session.close();
	});

	test("a cursor from another type or a made-up one is INVALID_ARGUMENT", async () => {
		const session = await connect();
		expect(
			(await callError(session, "get_history", { account: ACCOUNT, type: "orders", cursor: "fills:1:2" })).code,
		).toBe("INVALID_ARGUMENT");
		expect((await callError(session, "get_history", { account: ACCOUNT, type: "fills", cursor: "x" })).code).toBe(
			"INVALID_ARGUMENT",
		);
		await session.close();
	});
});

describe("get_order_status", () => {
	test("an ID the exchange has no record of is unknown, and a draft is never said to be not submitted", async () => {
		const session = await connect();
		const draft = await callOk(session, "get_order_status", {
			account: ACCOUNT,
			id: "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa",
		});
		expect(draft.structured).toMatchObject({ status: "unknown", idKind: "draft", filledSize: null });
		expect(draft.structured?.note).toContain("does not prove nothing was submitted");
		expect(draft.structured?.note).toContain("Do not draft the same order again because of this answer alone.");
		expect(JSON.stringify(draft.structured)).not.toContain("not_submitted");
		const oid = await callOk(session, "get_order_status", { account: ACCOUNT, id: "123" });
		expect(oid.structured).toMatchObject({ status: "unknown", idKind: "oid" });
		expect(session.info.requests.at(-1)?.body).toEqual({ type: "orderStatus", user: ACCOUNT, oid: 123 });
		await session.close();
	});

	test("a partly filled order reports the average price and fees from its fills", async () => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.004", origSz: "0.01" }), status: "open", statusTimestamp: NOW },
				}),
				userFills: () => [
					fill({ oid: 77, sz: "0.002", px: "95000", fee: "0.1", tid: 1 }),
					fill({ oid: 77, sz: "0.004", px: "95300", fee: "0.2", tid: 2 }),
					fill({ oid: 78, sz: "1", px: "1", fee: "9", tid: 3 }),
				],
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({
			status: "partially_filled",
			exchangeStatus: "open",
			filledSize: "0.006",
			remainingSize: "0.004",
			averagePrice: "95200",
			fees: [{ token: "USDC", amount: "0.3" }],
			fillsComplete: true,
			source: "draft",
		});
		await session.close();
	});

	test("when the readable fills do not cover the filled size, no average is invented", async () => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0" }), status: "filled", statusTimestamp: NOW },
				}),
				userFills: () => [fill({ oid: 77, sz: "0.004" })],
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({ status: "filled", averagePrice: null, fees: [], fillsComplete: false });
		await session.close();
	});

	test.each([
		// [exchange status, sz, state, filledSize, remainingSize, working]
		["open", "0.01", "resting", "0", "0.01", true],
		["open", "0.004", "partially_filled", "0.006", "0.004", true],
		["filled", "0.0", "filled", "0.01", "0.0", false],
		["filled", "0.004", "partially_filled", "0.006", "0.004", false],
		["canceled", "0.01", "canceled", "0", "0.01", false],
		["canceled", "0.004", "canceled", "0.006", "0.004", false],
		["marginCanceled", "0.01", "canceled", "0", "0.01", false],
		["scheduledCancel", "0.01", "canceled", "0", "0.01", false],
		["rejected", "0.01", "rejected", "0", "0.01", false],
		["iocCancelRejected", "0.01", "rejected", "0", "0.01", false],
		["perpMarginRejected", "0.01", "rejected", "0", "0.01", false],
		["perpMarginRejected", "0.004", "unknown", null, null, null],
		["filled", "0.02", "unknown", null, null, null],
		["triggered", "0.01", "unknown", null, null, null],
	])("exchange status %s with sz %s is %s", async (exchangeStatus, sz, state, filledSize, remainingSize, working) => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz, origSz: "0.01" }), status: exchangeStatus, statusTimestamp: NOW },
				}),
				userFills: () => [fill({ oid: 77, sz: "0.006", px: "95000", fee: "0.25" })],
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({ status: state, exchangeStatus, filledSize, remainingSize, working });
		if (state === "unknown") expect(structured).toMatchObject({ fillsComplete: false, averagePrice: null });
		const note = String(structured?.note);
		if (state === "unknown") expect(note).toContain("fills");
		if (filledSize === "0") expect(note).not.toMatch(/part of/i);
		if (filledSize === "0.006") {
			expect(note).toMatch(/part/i);
			expect(structured).toMatchObject({ averagePrice: "95000", fillsComplete: true });
		}
		await session.close();
	});

	test("a TP/SL sized by its position (origSz 0) reports no filled size", async () => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.0", origSz: "0.0" }), status: "filled", statusTimestamp: NOW },
				}),
			},
		});
		const { structured } = await callOk(session, "get_order_status", { account: ACCOUNT, id: "77" });
		expect(structured).toMatchObject({ status: "unknown", filledSize: null, fillsComplete: false });
		await session.close();
	});

	test("an answer about another order is UPSTREAM_INVALID, by order number and by client ID", async () => {
		const other = (cloid: string | null) => ({
			status: "order",
			order: { order: frontendOrder({ oid: 77, sz: "0.0", cloid }), status: "filled", statusTimestamp: NOW },
		});
		const byOid = await connect({ routes: { orderStatus: () => other(null) } });
		expect((await callError(byOid, "get_order_status", { account: ACCOUNT, id: "88" })).code).toBe("UPSTREAM_INVALID");
		await byOid.close();
		const byCloid = await connect({ routes: { orderStatus: () => other(`0x${"c".repeat(32)}`) } });
		const asked = `0x${"d".repeat(32)}`;
		expect((await callError(byCloid, "get_order_status", { account: ACCOUNT, id: asked })).code).toBe(
			"UPSTREAM_INVALID",
		);
		await byCloid.close();
		const missingCloid = await connect({ routes: { orderStatus: () => other(null) } });
		expect((await callError(missingCloid, "get_order_status", { account: ACCOUNT, id: asked })).code).toBe(
			"UPSTREAM_INVALID",
		);
		await missingCloid.close();
		const sameCloid = await connect({ routes: { orderStatus: () => other(asked.toUpperCase().replace("0X", "0x")) } });
		expect((await callOk(sameCloid, "get_order_status", { account: ACCOUNT, id: asked })).structured).toMatchObject({
			status: "filled",
		});
		await sameCloid.close();
	});

	test.each([
		["another market", { coin: "ETH" }],
		["the other side", { side: "A" }],
	])("a fill of this order number on %s is UPSTREAM_INVALID", async (_, overrides) => {
		const session = await connect({
			routes: {
				orderStatus: () => ({
					status: "order",
					order: { order: frontendOrder({ sz: "0.0" }), status: "filled", statusTimestamp: NOW },
				}),
				userFills: () => [fill({ oid: 77, ...overrides })],
			},
		});
		expect((await callError(session, "get_order_status", { account: ACCOUNT, id: "77" })).code).toBe(
			"UPSTREAM_INVALID",
		);
		await session.close();
	});

	test("an ID that is neither a cloid nor an order number is INVALID_ARGUMENT", async () => {
		const session = await connect();
		expect((await callError(session, "get_order_status", { account: ACCOUNT, id: "0x1234" })).code).toBe(
			"INVALID_ARGUMENT",
		);
		expect((await callError(session, "get_order_status", { account: ACCOUNT, id: "99999999999999999999" })).code).toBe(
			"INVALID_ARGUMENT",
		);
		expect((await callError(session, "get_order_status", { id: "77" })).code).toBe("ACCOUNT_NOT_SET");
		await session.close();
	});
});

describe("time arguments and snapshot clocks", () => {
	test.each([
		"1",
		"2026-02-30T12:00:00Z",
		"2025-02-29T12:00:00Z",
		"2026-04-31T23:00:00-04:00",
		"2026-12-01",
		"2026-12-01T04:00:00",
		"2026-12-01T24:00:00Z",
		"2026-12-01T08:00:00+24:00",
		"2026-12-01T08:00:00+08:60",
		"1969-12-31T23:59:59.999Z",
	])("rejects %s before reading either history or candles", async (value) => {
		const session = await connect();
		try {
			const market = "perp:BTC";
			expect((await callError(session, "get_candles", { market, interval: "1m", endTime: value })).code).toBe(
				"INVALID_ARGUMENT",
			);
			expect(
				(await callError(session, "get_history", { account: ACCOUNT, market, type: "fills", since: value })).code,
			).toBe("INVALID_ARGUMENT");
			expect(session.info.requests).toHaveLength(0);
		} finally {
			await session.close();
		}
	});

	test.each(["2024-02-29T23:30:00.125Z", "2024-03-01T07:30:00.125+08:00", "2024-02-29T18:30:00.125-05:00"])(
		"resolves %s to the same UTC millisecond for both tools",
		async (value) => {
			const time = Date.UTC(2024, 1, 29, 23, 30, 0, 125);
			const session = await connect({
				routes: { userFills: () => [fill({ time }), fill({ tid: 2, time: time - 1 })] },
			});
			await callOk(session, "get_candles", { market: "perp:BTC", interval: "1m", endTime: value });
			expect(session.info.requests.find(({ body }) => body.type === "candleSnapshot")?.body.req).toMatchObject({
				endTime: time,
			});
			const { structured } = await callOk(session, "get_history", { account: ACCOUNT, type: "fills", since: value });
			expect(structured?.fills).toHaveLength(1);
			await session.close();
		},
	);

	test.each(["fills", "orders", "funding"])(
		"rejects %s starting in the future before any upstream read",
		async (type) => {
			const session = await connect();
			try {
				const args = { type, account: ACCOUNT, since: new Date(NOW + 1).toISOString() };
				expect((await callError(session, "get_history", args)).code).toBe("INVALID_ARGUMENT");
				expect(session.info.requests).toHaveLength(0);
			} finally {
				await session.close();
			}
		},
	);

	test("a funding window may start at the current millisecond", async () => {
		const session = await connect();
		const since = new Date(NOW).toISOString();
		await callOk(session, "get_history", { account: ACCOUNT, type: "funding", since });
		expect(session.info.requests.find(({ body }) => body.type === "userFunding")?.body).toMatchObject({
			startTime: NOW,
			endTime: NOW,
		});
		await session.close();
	});

	test.each([5_001, 86_400_000])("rejects book and account timestamps %i ms ahead", async (offset) => {
		const session = await connect({
			routes: {
				l2Book: () => l2Book("BTC", NOW + offset),
				clearinghouseState: () => clearinghouseState({ time: NOW + offset }),
			},
		});
		try {
			expect((await callError(session, "get_quote", { market: "perp:BTC" })).code).toBe("STALE_DATA");
			expect((await callError(session, "get_account", { account: ACCOUNT })).code).toBe("STALE_DATA");
		} finally {
			await session.close();
		}
	});

	test.each([5_000, -10_000])(
		"allows timestamps at the clock tolerance and book age limits (%i ms)",
		async (offset) => {
			const session = await connect({
				routes: {
					l2Book: () => l2Book("BTC", NOW + offset),
					clearinghouseState: () => clearinghouseState({ time: NOW + offset }),
				},
			});
			await callOk(session, "get_quote", { market: "perp:BTC" });
			await callOk(session, "get_account", { account: ACCOUNT });
			await session.close();
		},
	);
});

describe("equity coverage within the declared scope", () => {
	test.each([
		["unifiedAccount", "complete_in_scope", "1961"],
		["dexAbstraction", "unavailable", null],
	])("reports coverage for %s", async (mode, equityCoverage, equityUsdc) => {
		const session = await connect({ routes: { userAbstraction: () => mode } });
		const { structured } = await callOk(session, "get_account", { account: ACCOUNT, include: ["positions"] });
		expect(structured?.summary).toMatchObject({ equityCoverage, equityUsdc });
		await session.close();
	});

	test.each([false, true])(
		"reports an incomplete subtotal even with balances omitted (also priced %s)",
		async (priced) => {
			const session = await connect({
				routes: {
					spotClearinghouseState: () =>
						spotClearinghouseState({
							balances: [
								{ coin: "EVIL", token: 300, total: "5", hold: "0", entryNtl: "0" },
								...(priced ? [{ coin: "USDC", token: 0, total: "12", hold: "0", entryNtl: "0" }] : []),
							],
						}),
					spotMetaAndAssetCtxs: () => spotSnapshot({ "@300": { markPx: "0" } }),
				},
			});
			const { structured } = await callOk(session, "get_account", { account: ACCOUNT, include: ["positions"] });
			expect(structured).toMatchObject({
				balances: null,
				summary: {
					equityCoverage: "partial",
					equityUsdc: priced ? "12" : "0",
					unpricedCount: 1,
					note: expect.stringContaining("subtotal"),
				},
			});
			expect(session.info.requests).toHaveLength(5);
			await session.close();
		},
	);
});

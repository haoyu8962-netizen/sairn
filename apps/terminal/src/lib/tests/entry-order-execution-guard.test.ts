import type { OrderParameters } from "@nktkas/hyperliquid";
import { describe, expect, it } from "vitest";
import {
	assertEntryOrderExecutionAllowed,
	assertEntryTwapExecutionAllowed,
	EntryExecutionError,
	type EntryOrderExecutionState,
} from "@/domain/trade/order/entry-execution-guard";

function executionState(overrides: Partial<EntryOrderExecutionState> = {}): EntryOrderExecutionState {
	return {
		active: true,
		assetId: 0,
		szDecimals: 3,
		availabilityStatus: "success",
		availabilityReceivedAt: 1_000,
		availabilityMaxAgeMs: 20_000,
		availability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } },
		positionStateReady: true,
		positionReceivedAt: 1_000,
		positionSignedSize: "-2",
		markPriceStatus: "success",
		markPx: "100",
		markPriceReceivedAt: 1_000,
		executionReferencePx: "100",
		executionPriceReceivedAt: 1_000,
		slippageBps: 250,
		openInterestCapped: false,
		...overrides,
	};
}

function marketOrder(isBuy: boolean, price: string): OrderParameters {
	return {
		orders: [{ a: 0, b: isBuy, p: price, s: "1", r: false, t: { limit: { tif: "FrontendMarket" } } }],
		grouping: "na",
	};
}

function triggerOrder(isBuy: boolean, tpsl: "tp" | "sl", triggerPx: string): OrderParameters {
	return {
		orders: [
			{
				a: 0,
				b: isBuy,
				p: triggerPx,
				s: "1",
				r: false,
				t: { trigger: { isMarket: true, triggerPx, tpsl } },
			},
		],
		grouping: "na",
	};
}

function limitWithAttachedTpSl(tpPx = "110", slPx = "90"): OrderParameters {
	return {
		orders: [
			{ a: 0, b: true, p: "100", s: "1", r: false, t: { limit: { tif: "Gtc" } } },
			{ a: 0, b: false, p: "99", s: "1", r: true, t: { trigger: { isMarket: true, triggerPx: tpPx, tpsl: "tp" } } },
			{ a: 0, b: false, p: "81", s: "1", r: true, t: { trigger: { isMarket: true, triggerPx: slPx, tpsl: "sl" } } },
		],
		grouping: "normalTpsl",
	};
}

describe("entry order SDK execution guard", () => {
	it.each([
		[true, "1380.2", "1380.3"],
		[false, "1377.6", "1377.5"],
	] as const)(
		"rejects a half-up protection tick outside the exact slippage bound for buy=%s",
		(isBuy, safePrice, unsafePrice) => {
			const state = executionState({ markPx: "1378.9", executionReferencePx: "1378.9", slippageBps: 10 });
			expect(() => assertEntryOrderExecutionAllowed(marketOrder(isBuy, safePrice), state, 1_001)).not.toThrow();
			expect(() => assertEntryOrderExecutionAllowed(marketOrder(isBuy, unsafePrice), state, 1_001)).toThrow(
				"Market price moved beyond the confirmed slippage limit",
			);
		},
	);

	it("accepts a fresh market cap and rejects it after the exact mark expires", () => {
		const params = marketOrder(true, "102.5");
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 11_001)).toThrow(
			"Live mark price is unavailable",
		);
	});

	it("rejects availability immediately after its exact receipt deadline", () => {
		const params = marketOrder(true, "102.5");
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 21_001)).toThrow("availability data");
	});

	it("rejects a fresh mark paired with an expired mid execution reference", () => {
		const params = marketOrder(true, "102.5");
		expect(() =>
			assertEntryOrderExecutionAllowed(
				params,
				executionState({ markPriceReceivedAt: 11_000, executionPriceReceivedAt: 1_000 }),
				11_001,
			),
		).toThrow("Live execution price is unavailable");
	});

	it("rejects a queued order after the selected asset or availability changes", () => {
		const params = marketOrder(false, "97.5");
		expect(() => assertEntryOrderExecutionAllowed(params, executionState({ assetId: 1 }), 1_001)).toThrow(
			"selected market",
		);
		expect(() =>
			assertEntryOrderExecutionAllowed(params, executionState({ availabilityStatus: "stale" }), 1_001),
		).toThrow("availability data");
	});

	it("rejects a queued order or TWAP after fresh directional capacity falls", () => {
		const reducedCapacity = executionState({
			availability: { kind: "perp", maxBaseBySide: { buy: "0.5", sell: "10" } },
		});
		expect(() => assertEntryOrderExecutionAllowed(marketOrder(true, "102.5"), reducedCapacity, 1_001)).toThrow(
			"Trading availability changed",
		);
		expect(() =>
			assertEntryTwapExecutionAllowed(
				{ twap: { a: 0, b: true, s: "1", r: false, m: 10, t: false } },
				reducedCapacity,
				1_001,
			),
		).toThrow("Trading availability changed");
	});

	it("sums primary scale sizes but does not double-count attached TP/SL children", () => {
		const scale: OrderParameters = {
			orders: [
				{ a: 0, b: true, p: "99", s: "0.6", r: false, t: { limit: { tif: "Gtc" } } },
				{ a: 0, b: true, p: "98", s: "0.6", r: false, t: { limit: { tif: "Gtc" } } },
			],
			grouping: "na",
		};
		expect(() =>
			assertEntryOrderExecutionAllowed(
				scale,
				executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "1", sell: "10" } } }),
				1_001,
			),
		).toThrow("Trading availability changed");
		expect(() =>
			assertEntryOrderExecutionAllowed(
				limitWithAttachedTpSl(),
				executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "1", sell: "0" } } }),
				1_001,
			),
		).not.toThrow();
	});

	it("uses exact spot quote notional for buys and exact base size for sells", () => {
		const spotCapacity = executionState({
			availability: { kind: "spot", baseAvailable: "2.000000000000000001", quoteAvailable: "100" },
		});
		const expensiveBuy: OrderParameters = {
			orders: [{ a: 0, b: true, p: "20", s: "8", r: false, t: { limit: { tif: "Gtc" } } }],
			grouping: "na",
		};
		const exactSell: OrderParameters = {
			orders: [
				{
					a: 0,
					b: false,
					p: "10",
					s: "2.000000000000000001",
					r: false,
					t: { limit: { tif: "Gtc" } },
				},
			],
			grouping: "na",
		};

		expect(() => assertEntryOrderExecutionAllowed(expensiveBuy, spotCapacity, 1_001)).toThrow(
			"Trading availability changed",
		);
		expect(() => assertEntryOrderExecutionAllowed(exactSell, spotCapacity, 1_001)).not.toThrow();
		expect(() =>
			assertEntryOrderExecutionAllowed(
				{ ...exactSell, orders: [{ ...exactSell.orders[0], s: "2.000000000000000002" }] },
				spotCapacity,
				1_001,
			),
		).toThrow("Trading availability changed");
	});

	it.each([
		{ label: "buy stop", isBuy: true, tpsl: "sl" as const, triggerPx: "101" },
		{ label: "sell stop", isBuy: false, tpsl: "sl" as const, triggerPx: "99" },
		{ label: "buy take profit", isBuy: true, tpsl: "tp" as const, triggerPx: "99" },
		{ label: "sell take profit", isBuy: false, tpsl: "tp" as const, triggerPx: "101" },
	])("accepts the official $label trigger direction", ({ isBuy, tpsl, triggerPx }) => {
		expect(() =>
			assertEntryOrderExecutionAllowed(triggerOrder(isBuy, tpsl, triggerPx), executionState(), 1_001),
		).not.toThrow();
	});

	it.each([
		{ isBuy: true, tpsl: "sl" as const, triggerPx: "99" },
		{ isBuy: false, tpsl: "sl" as const, triggerPx: "101" },
		{ isBuy: true, tpsl: "tp" as const, triggerPx: "101" },
		{ isBuy: false, tpsl: "tp" as const, triggerPx: "99" },
	])("rejects a trigger that crossed to the wrong side", ({ isBuy, tpsl, triggerPx }) => {
		expect(() =>
			assertEntryOrderExecutionAllowed(triggerOrder(isBuy, tpsl, triggerPx), executionState(), 1_001),
		).toThrow("Trigger price is no longer valid");
	});

	it("accepts an opening trigger beyond the current directional capacity, as the official terminal does", () => {
		const opening = triggerOrder(true, "sl", "101");
		expect(opening.orders[0]?.r).toBe(false);
		expect(() => assertEntryOrderExecutionAllowed(opening, executionState(), 1_001)).not.toThrow();

		const reducing: OrderParameters = { ...opening, orders: [{ ...opening.orders[0], r: true }] };
		expect(() => assertEntryOrderExecutionAllowed(reducing, executionState(), 1_001)).not.toThrow();

		expect(() =>
			assertEntryOrderExecutionAllowed(
				opening,
				executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "0.5", sell: "10" } } }),
				1_001,
			),
		).not.toThrow();
		expect(() =>
			assertEntryOrderExecutionAllowed(
				opening,
				executionState({ availability: { kind: "perp", maxBaseBySide: { buy: undefined, sell: undefined } } }),
				1_001,
			),
		).not.toThrow();
	});

	it("fails closed for a reduce-only trigger without a fresh matching position", () => {
		const reducing: OrderParameters = {
			...triggerOrder(false, "sl", "99"),
			orders: [{ ...triggerOrder(false, "sl", "99").orders[0], r: true }],
		};

		expect(() =>
			assertEntryOrderExecutionAllowed(
				reducing,
				executionState({ positionStateReady: false, positionSignedSize: undefined }),
				1_001,
			),
		).toThrow("Live position data is unavailable");
		expect(() =>
			assertEntryOrderExecutionAllowed(
				reducing,
				executionState({
					availabilityReceivedAt: 61_000,
					markPriceReceivedAt: 61_000,
					positionReceivedAt: 1_000,
					positionSignedSize: "2",
				}),
				61_001,
			),
		).toThrow("Live position data is unavailable");
		expect(() =>
			assertEntryOrderExecutionAllowed(reducing, executionState({ positionSignedSize: "-2" }), 1_001),
		).toThrow("Reduce-only order no longer matches");
		expect(() =>
			assertEntryOrderExecutionAllowed(
				{ ...reducing, orders: [{ ...reducing.orders[0], s: "3" }] },
				executionState({ positionSignedSize: "2" }),
				1_001,
			),
		).toThrow("Reduce-only order no longer matches");
	});

	it("validates attached limit TP/SL against the parent price without requiring a live mark", () => {
		expect(() =>
			assertEntryOrderExecutionAllowed(limitWithAttachedTpSl(), executionState({ markPriceStatus: "stale" }), 1_001),
		).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(limitWithAttachedTpSl("90", "110"), executionState(), 1_001)).toThrow(
			"Trigger price is no longer valid",
		);
	});

	it("validates attached market TP/SL against a fresh live mark", () => {
		const params = limitWithAttachedTpSl();
		params.orders[0] = { ...params.orders[0], p: "102.5", t: { limit: { tif: "FrontendMarket" } } };
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 11_001)).toThrow(
			"Live mark price is unavailable",
		);
		const crossed = limitWithAttachedTpSl("90", "110");
		crossed.orders[0] = { ...crossed.orders[0], p: "102.5", t: { limit: { tif: "FrontendMarket" } } };
		expect(() => assertEntryOrderExecutionAllowed(crossed, executionState(), 1_001)).toThrow(
			"Trigger price is no longer valid",
		);
	});

	it("exposes stable reasons and never leaks Big.js parse errors", () => {
		expectExecutionReason(
			() =>
				assertEntryOrderExecutionAllowed(
					{ ...marketOrder(true, "102.5"), orders: [{ ...marketOrder(true, "102.5").orders[0], s: "invalid" }] },
					executionState(),
					1_001,
				),
			"order-request-invalid",
		);
		expectExecutionReason(
			() =>
				assertEntryOrderExecutionAllowed(
					marketOrder(true, "102.5"),
					executionState({ executionReferencePx: "invalid" }),
					1_001,
				),
			"execution-price-unavailable",
		);
	});

	it.each([
		{
			label: "same-side child",
			mutate: (params: OrderParameters) => {
				params.orders[1].b = params.orders[0].b;
			},
		},
		{
			label: "non-reduce-only child",
			mutate: (params: OrderParameters) => {
				params.orders[1].r = false;
			},
		},
		{
			label: "mismatched child size",
			mutate: (params: OrderParameters) => {
				params.orders[1].s = "0.5";
			},
		},
		{
			label: "duplicate TP child",
			mutate: (params: OrderParameters) => {
				const child = params.orders[2];
				if ("trigger" in child.t) child.t.trigger.tpsl = "tp";
			},
		},
		{
			label: "ordinary limit child",
			mutate: (params: OrderParameters) => {
				params.orders[1] = { ...params.orders[1], t: { limit: { tif: "Gtc" } } };
			},
		},
	])("rejects an invalid attached TP/SL structure: $label", ({ mutate }) => {
		const params = limitWithAttachedTpSl();
		mutate(params);
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 1_001)).toThrow(
			"Attached TP/SL order structure is invalid",
		);
	});
});

function expectExecutionReason(action: () => void, reason: ConstructorParameters<typeof EntryExecutionError>[0]) {
	try {
		action();
		throw new Error("Expected entry execution guard to reject");
	} catch (error) {
		expect(error).toBeInstanceOf(EntryExecutionError);
		expect(error).toMatchObject({ reason });
	}
}

describe("entry TWAP SDK execution guard", () => {
	const params = {
		twap: { a: 0, b: true, s: "1", r: false, m: 10, t: false },
	};

	it("accepts a fresh exact asset and blocks queued stale availability", () => {
		expect(() => assertEntryTwapExecutionAllowed(params, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryTwapExecutionAllowed(params, executionState(), 21_001)).toThrow("availability data");
	});

	it("reports an unmounted order form as inactive for orders and TWAPs, not as a market mismatch", () => {
		expectExecutionReason(
			() => assertEntryOrderExecutionAllowed(marketOrder(true, "102.5"), executionState({ active: false }), 1_001),
			"inactive",
		);
		expectExecutionReason(
			() => assertEntryTwapExecutionAllowed(params, executionState({ active: false }), 1_001),
			"inactive",
		);
		expectExecutionReason(
			() => assertEntryTwapExecutionAllowed(params, executionState({ active: false, assetId: 1 }), 1_001),
			"inactive",
		);
	});

	it("rejects a TWAP after the selected asset changes", () => {
		expect(() => assertEntryTwapExecutionAllowed(params, executionState({ assetId: 1 }), 1_001)).toThrow(
			"selected market",
		);
	});

	it("accepts a spot buy TWAP using its official spot asset id and exact quote availability", () => {
		const spotParams = { twap: { ...params.twap, a: 10_000, s: "1.25" } };
		const spotState = executionState({
			assetId: 10_000,
			availability: { kind: "spot", baseAvailable: "0", quoteAvailable: "125" },
		});

		expect(() => assertEntryTwapExecutionAllowed(spotParams, spotState, 1_001)).not.toThrow();
		expect(() =>
			assertEntryTwapExecutionAllowed(
				spotParams,
				{
					...spotState,
					availability: { kind: "spot", baseAvailable: "0", quoteAvailable: "124.999999999999999999" },
				},
				1_001,
			),
		).toThrow("Trading availability changed");
	});

	it("requires a fresh mark to value a spot buy TWAP against quote availability", () => {
		const spotParams = { twap: { ...params.twap, a: 10_000 } };
		const spotState = executionState({
			assetId: 10_000,
			availability: { kind: "spot", baseAvailable: "0", quoteAvailable: "100" },
		});

		expect(() => assertEntryTwapExecutionAllowed(spotParams, spotState, 11_001)).toThrow(
			"Live mark price is unavailable",
		);
	});

	it("uses exact base availability for a spot sell TWAP after checking a fresh mark", () => {
		const spotParams = { twap: { ...params.twap, a: 10_000, b: false, s: "2.000000000000000001" } };
		const spotState = executionState({
			assetId: 10_000,
			availability: {
				kind: "spot",
				baseAvailable: "2.000000000000000001",
				quoteAvailable: "0",
			},
		});

		expect(() => assertEntryTwapExecutionAllowed(spotParams, spotState, 1_001)).not.toThrow();
		expect(() =>
			assertEntryTwapExecutionAllowed(
				spotParams,
				{
					...spotState,
					availability: {
						kind: "spot",
						baseAvailable: "2.000000000000000000",
						quoteAvailable: "0",
					},
				},
				1_001,
			),
		).toThrow("Trading availability changed");
	});

	it("requires a fresh mark for every TWAP so the formatted total can be valued", () => {
		const stale = executionState({ markPriceStatus: "loading", markPx: undefined, markPriceReceivedAt: undefined });
		expect(() => assertEntryTwapExecutionAllowed(params, stale, 1_001)).toThrow("Live mark price is unavailable");
		expect(() => assertEntryTwapExecutionAllowed({ ...params, details: { t: null, s: null } }, stale, 1_001)).toThrow(
			"Live mark price is unavailable",
		);
	});

	it("enforces the official duration and exact formatted-size notional at the SDK boundary", () => {
		const sevenDays = { twap: { ...params.twap, m: 10_080 } };
		const sevenDaysAsSdkInput = { twap: { ...params.twap, m: "10080" } };
		const tooLong = { twap: { ...params.twap, m: 10_081 } };
		const tooShort = { twap: { ...params.twap, m: 4 } };
		const invalidDuration = { twap: { ...params.twap, m: "not-a-duration" } };
		const belowMinimum = { twap: { ...params.twap, s: "0.999999999999999999" } };

		expect(() => assertEntryTwapExecutionAllowed(sevenDays, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryTwapExecutionAllowed(sevenDaysAsSdkInput, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryTwapExecutionAllowed(tooLong, executionState(), 1_001)).toThrow(
			"TWAP duration must be 5-10080 minutes",
		);
		expect(() => assertEntryTwapExecutionAllowed(tooShort, executionState(), 1_001)).toThrow(
			"TWAP duration must be 5-10080 minutes",
		);
		expect(() => assertEntryTwapExecutionAllowed(invalidDuration, executionState(), 1_001)).toThrow(
			"TWAP duration must be 5-10080 minutes",
		);
		expect(() => assertEntryTwapExecutionAllowed(belowMinimum, executionState(), 1_001)).toThrow(
			"TWAP order value must be at least $100",
		);
	});

	it("re-validates the trigger direction against the live mark when the request fires", () => {
		const above = { twap: { ...params.twap, s: "2" }, details: { t: { p: "105", a: true }, s: null } };
		const below = { twap: { ...params.twap, s: "2" }, details: { t: { p: "95", a: false }, s: null } };
		expect(() => assertEntryTwapExecutionAllowed(above, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryTwapExecutionAllowed(below, executionState(), 1_001)).not.toThrow();

		expect(() => assertEntryTwapExecutionAllowed(above, executionState({ markPx: "106" }), 1_001)).toThrow(
			"Trigger price is no longer valid against the live mark price",
		);
		expect(() => assertEntryTwapExecutionAllowed(below, executionState({ markPx: "94" }), 1_001)).toThrow(
			"Trigger price is no longer valid against the live mark price",
		);
		expect(() => assertEntryTwapExecutionAllowed(above, executionState({ markPx: "105" }), 1_001)).toThrow(
			"Trigger price is no longer valid against the live mark price",
		);
	});

	it("rejects TWAP trigger and stop details once the mark is stale or missing", () => {
		const withTrigger = { ...params, details: { t: { p: "105", a: true }, s: null } };
		const withStop = { ...params, details: { t: null, s: "110" } };
		expect(() => assertEntryTwapExecutionAllowed(withTrigger, executionState(), 11_001)).toThrow(
			"Live mark price is unavailable",
		);
		expect(() =>
			assertEntryTwapExecutionAllowed(withStop, executionState({ markPriceStatus: "loading" }), 1_001),
		).toThrow("Live mark price is unavailable");
	});

	it("re-validates the stop side against the live mark for buys and sells", () => {
		const buyStop = { twap: { ...params.twap, s: "2" }, details: { t: null, s: "110" } };
		const sellStop = { twap: { ...params.twap, b: false, s: "2" }, details: { t: null, s: "90" } };
		expect(() => assertEntryTwapExecutionAllowed(buyStop, executionState(), 1_001)).not.toThrow();
		expect(() => assertEntryTwapExecutionAllowed(sellStop, executionState(), 1_001)).not.toThrow();

		expect(() => assertEntryTwapExecutionAllowed(buyStop, executionState({ markPx: "110" }), 1_001)).toThrow(
			"Stop price is no longer valid against the live mark price",
		);
		expect(() => assertEntryTwapExecutionAllowed(sellStop, executionState({ markPx: "89" }), 1_001)).toThrow(
			"Stop price is no longer valid against the live mark price",
		);
	});
});

describe("all reduce-only entry paths", () => {
	const now = 1001;
	const zeroAvailability = { kind: "perp", maxBaseBySide: { buy: "0", sell: "0" } } as const;
	for (const kind of ["market", "limit", "stop", "takeProfit", "scale", "twap"] as const) {
		for (const buy of [false, true]) {
			const size = "2";
			const base = { a: 0, b: buy, s: size, r: true };
			const t: OrderParameters["orders"][number]["t"] =
				kind === "stop" || kind === "takeProfit"
					? {
							trigger: {
								isMarket: true,
								triggerPx: kind === "stop" ? (buy ? "110" : "90") : buy ? "90" : "110",
								tpsl: kind === "stop" ? "sl" : "tp",
							},
						}
					: { limit: { tif: kind === "market" ? "FrontendMarket" : "Gtc" } };
			const order = { ...base, p: "100", t };
			const params: OrderParameters = {
				orders:
					kind === "scale"
						? [
								{ ...order, s: "1" },
								{ ...order, s: "1" },
							]
						: [order],
				grouping: "na",
			};
			function execute(state: EntryOrderExecutionState) {
				if (kind === "twap") return assertEntryTwapExecutionAllowed({ twap: { ...base, m: 30, t: true } }, state, now);
				return assertEntryOrderExecutionAllowed(params, state, now);
			}
			it(`${kind} ${buy ? "buy" : "sell"} closes without opening capacity and never resizes confirmed intent`, () => {
				const state = executionState({ positionSignedSize: buy ? "-2" : "2", availability: zeroAvailability });
				expect(() => execute(state)).not.toThrow();
				expect(() => execute({ ...state, positionSignedSize: buy ? "-3" : "3" })).not.toThrow();
				expect(params.orders.reduce((sum, o) => sum + Number(o.s), 0)).toBe(2);
				for (const positionSignedSize of ["0", buy ? "2" : "-2", buy ? "-1.999" : "1.999"]) {
					expect(() => execute({ ...state, positionSignedSize })).toThrow("Reduce-only order no longer matches");
				}
				for (const patch of [
					{ positionStateReady: false },
					{ positionReceivedAt: undefined },
					{ positionReceivedAt: -60000 },
					{ positionSignedSize: "NaN" },
					{ positionSignedSize: undefined },
				]) {
					expect(() => execute({ ...state, ...patch })).toThrow("Live position data is unavailable");
				}
				expect(() => execute({ ...state, availabilityStatus: "stale" })).toThrow(
					"Trading availability data is unavailable",
				);
			});
		}
	}
	it("rejects malformed precision, mixed opposite reduce directions and total Scale oversize", () => {
		const order = { a: 0, b: true, p: "100", s: "1.0001", r: true, t: { limit: { tif: "Gtc" } } } as const;
		expect(() => assertEntryOrderExecutionAllowed({ orders: [order], grouping: "na" }, executionState(), now)).toThrow(
			"Order request is invalid",
		);
		expect(() =>
			assertEntryOrderExecutionAllowed(
				{
					orders: [
						{ ...order, s: "1.1" },
						{ ...order, s: "1.1" },
					],
					grouping: "na",
				},
				executionState(),
				now,
			),
		).toThrow("Reduce-only order no longer matches");
		expect(() =>
			assertEntryOrderExecutionAllowed(
				{
					orders: [
						{ ...order, s: "1" },
						{ ...order, s: "1", b: false },
					],
					grouping: "na",
				},
				executionState(),
				now,
			),
		).toThrow("Reduce-only order no longer matches");
	});
	it("excludes attached protection orders from current-position capacity", () => {
		expect(() =>
			assertEntryOrderExecutionAllowed(
				limitWithAttachedTpSl(),
				executionState({ positionStateReady: false, positionSignedSize: undefined }),
				now,
			),
		).not.toThrow();
	});
});

describe("open-interest cap SDK re-check", () => {
	function limitOrder(tif: "Gtc" | "Ioc" | "Alo", reduceOnly = false): OrderParameters {
		return {
			orders: [{ a: 0, b: true, p: "100", s: "1", r: reduceOnly, t: { limit: { tif } } }],
			grouping: "na",
		};
	}

	function stopLimitOrder(): OrderParameters {
		return {
			orders: [
				{
					a: 0,
					b: true,
					p: "111",
					s: "1",
					r: false,
					t: { trigger: { isMarket: false, triggerPx: "110", tpsl: "sl" } },
				},
			],
			grouping: "na",
		};
	}

	function marketWithAttachedTpSl(): OrderParameters {
		const params = limitWithAttachedTpSl();
		params.orders[0] = { ...params.orders[0], p: "102.5", t: { limit: { tif: "FrontendMarket" } } };
		return params;
	}

	function scaleOrder(): OrderParameters {
		return {
			orders: [
				{ a: 0, b: true, p: "99", s: "0.6", r: false, t: { limit: { tif: "Gtc" } } },
				{ a: 0, b: true, p: "98", s: "0.6", r: false, t: { limit: { tif: "Gtc" } } },
			],
			grouping: "na",
		};
	}

	const capped = () => executionState({ openInterestCapped: true });

	it.each([
		["a Gtc limit", limitOrder("Gtc")],
		["an Ioc limit", limitOrder("Ioc")],
		["an Alo limit", limitOrder("Alo")],
		["a reduce-only limit", limitOrder("Gtc", true)],
		["a stop-limit trigger", stopLimitOrder()],
		["a limit parent with attached TP/SL", limitWithAttachedTpSl()],
	])("rejects %s while the market is confirmed capped and accepts it otherwise", (_label, params) => {
		expectExecutionReason(() => assertEntryOrderExecutionAllowed(params, capped(), 1_001), "open-interest-capped");
		expect(() => assertEntryOrderExecutionAllowed(params, executionState(), 1_001)).not.toThrow();
	});

	it("checks the cap before availability so a stale snapshot cannot hide the reason", () => {
		expectExecutionReason(
			() =>
				assertEntryOrderExecutionAllowed(
					limitOrder("Gtc"),
					executionState({ openInterestCapped: true, availabilityStatus: "stale" }),
					1_001,
				),
			"open-interest-capped",
		);
		expectExecutionReason(
			() =>
				assertEntryOrderExecutionAllowed(
					limitOrder("Gtc"),
					executionState({ openInterestCapped: true, assetId: 1 }),
					1_001,
				),
			"market-context-mismatch",
		);
	});

	it.each([
		["a market order", marketOrder(true, "102.5")],
		["a stop-market trigger", triggerOrder(true, "sl", "110")],
		["a take-profit-market trigger", triggerOrder(true, "tp", "90")],
		["a market parent with attached TP/SL", marketWithAttachedTpSl()],
		["a multi-level Scale order", scaleOrder()],
	])("keeps %s available on a capped market", (_label, params) => {
		expect(() => assertEntryOrderExecutionAllowed(params, capped(), 1_001)).not.toThrow();
	});

	it("does not add a cap check to TWAP orders", () => {
		expect(() =>
			assertEntryTwapExecutionAllowed({ twap: { a: 0, b: true, s: "1", r: false, m: 10, t: false } }, capped(), 1_001),
		).not.toThrow();
	});
});

describe("entry order margin and reference prices (official terminal parity)", () => {
	function restingLimit(isBuy: boolean, price: string, size: string): OrderParameters {
		return {
			orders: [{ a: 0, b: isBuy, p: price, s: size, r: false, t: { limit: { tif: "Gtc" } } }],
			grouping: "na",
		};
	}

	it("lets a buy resting below mark reserve margin at its own price, as the official maximum does", () => {
		const state = executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } } });
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "80", "12.5"), state, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "80", "12.501"), state, 1_001)).toThrow(
			"Trading availability changed",
		);
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "120", "10"), state, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "120", "10.001"), state, 1_001)).toThrow(
			"Trading availability changed",
		);
	});

	it("compares a resting order's size at mark when no live mark can value its margin, as before", () => {
		const stale = executionState({
			availability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } },
			markPriceReceivedAt: -60_000,
		});
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "80", "12"), stale, 1_001)).toThrow(
			"Trading availability changed",
		);
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(true, "80", "10"), stale, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(false, "125", "10"), stale, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(false, "125", "10"), executionState(), 1_001)).toThrow(
			"Trading availability changed",
		);
	});

	it("holds a sell resting above mark to the margin its own price reserves", () => {
		const state = executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } } });
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(false, "125", "8"), state, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(restingLimit(false, "125", "8.001"), state, 1_001)).toThrow(
			"Trading availability changed",
		);
	});

	it("sums a scale order level by level at the price each level rests at", () => {
		const scale: OrderParameters = {
			orders: [
				{ a: 0, b: true, p: "90", s: "6", r: false, t: { limit: { tif: "Gtc" } } },
				{ a: 0, b: true, p: "110", s: "2", r: false, t: { limit: { tif: "Gtc" } } },
			],
			grouping: "na",
		};
		const fits = executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "7.4", sell: "10" } } });
		const tooSmall = executionState({ availability: { kind: "perp", maxBaseBySide: { buy: "7.399", sell: "10" } } });
		expect(() => assertEntryOrderExecutionAllowed(scale, fits, 1_001)).not.toThrow();
		expect(() => assertEntryOrderExecutionAllowed(scale, tooSmall, 1_001)).toThrow("Trading availability changed");
	});

	it("checks a market order's attached TP/SL against the reference price the form built them from", () => {
		const params: OrderParameters = {
			orders: [
				{ a: 0, b: true, p: "102.5", s: "1", r: false, t: { limit: { tif: "FrontendMarket" } } },
				{
					a: 0,
					b: false,
					p: "90",
					s: "1",
					r: true,
					t: { trigger: { isMarket: true, triggerPx: "100.5", tpsl: "tp" } },
				},
			],
			grouping: "normalTpsl",
		};
		const midBelowMark = executionState({ markPx: "101", executionReferencePx: "100" });
		expect(() => assertEntryOrderExecutionAllowed(params, midBelowMark, 1_001)).not.toThrow();

		const stopLoss: OrderParameters = {
			...params,
			orders: [
				params.orders[0],
				{
					a: 0,
					b: false,
					p: "90",
					s: "1",
					r: true,
					t: { trigger: { isMarket: true, triggerPx: "100.5", tpsl: "sl" } },
				},
			],
		};
		expect(() => assertEntryOrderExecutionAllowed(stopLoss, midBelowMark, 1_001)).toThrow(
			"Trigger price is no longer valid",
		);
	});

	it("checks a TWAP's max or min price against its trigger price when one is set", () => {
		const buyBelowMark = {
			twap: { a: 0, b: true, s: "2", r: false, m: 10, t: false },
			details: { t: { p: "95", a: false }, s: "97" },
		};
		expect(() => assertEntryTwapExecutionAllowed(buyBelowMark, executionState(), 1_001)).not.toThrow();
		expect(() =>
			assertEntryTwapExecutionAllowed(
				{ ...buyBelowMark, details: { t: { p: "95", a: false }, s: "94" } },
				executionState(),
				1_001,
			),
		).toThrow("Stop price is no longer valid");

		const sellAboveMark = {
			twap: { a: 0, b: false, s: "2", r: false, m: 10, t: false },
			details: { t: { p: "105", a: true }, s: "103" },
		};
		expect(() => assertEntryTwapExecutionAllowed(sellAboveMark, executionState(), 1_001)).not.toThrow();
		expect(() =>
			assertEntryTwapExecutionAllowed({ ...sellAboveMark, details: { t: null, s: "103" } }, executionState(), 1_001),
		).toThrow("Stop price is no longer valid");
	});
});

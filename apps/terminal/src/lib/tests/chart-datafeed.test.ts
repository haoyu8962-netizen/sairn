import { createHash } from "node:crypto";
import { i18n } from "@lingui/core";
import type { CandleWsEvent } from "@nktkas/hyperliquid";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatafeed } from "@/components/trade/chart/datafeed";
import { CHART_HISTORY_REQUEST_TIMEOUT_MS } from "@/config/time";
import { CANDLE_GATE_BACKOFF_MS, resetCandleGates } from "@/lib/chart/candle-gate";
import { getChartMarketKeys, getChartMarketLookupKey, getChartSymbolInfo } from "@/lib/chart/market-symbol";
import { getDatafeedRequestResolution, resolutionToInterval } from "@/lib/chart/resolution";
import { getCandleStore } from "@/lib/chart/store";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid";
import type { Bar, LibrarySymbolInfo, ResolutionString } from "@/types/charting_library";

const infoClient = vi.hoisted(() => ({
	allMids: vi.fn(),
	candleSnapshot: vi.fn(),
	meta: vi.fn(),
}));

const subscriptionClient = vi.hoisted(() => ({
	candle: vi.fn(),
	unsubscribe: vi.fn(),
}));

vi.mock("@lingui/core/macro", () => ({
	t: (strings: TemplateStringsArray, ...values: unknown[]) =>
		strings.reduce((result, part, index) => `${result}${part}${values[index] ?? ""}`, ""),
}));

vi.mock("@/lib/hyperliquid", () => ({
	getInfoClient: () => infoClient,
	getSubscriptionClient: () => subscriptionClient,
}));

function messageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

function snapshotCandle(time: number, close: number, volume: number): CandleWsEvent {
	return {
		t: time,
		T: time + 59_999,
		s: "TEST",
		i: "1m",
		o: "100",
		h: "200",
		l: "50",
		c: String(close),
		v: String(volume),
		n: 1,
	};
}

function chartBar(time: number, close: number, volume: number): Bar {
	return { time, open: 100, high: 200, low: 50, close, volume };
}

function getListedSymbolInfo(...coins: string[]) {
	return (_symbolName: string, coin: string) =>
		coins.includes(coin)
			? { name: `${coin}-USDC`, ticker: coin, description: `${coin}-USDC`, pricescale: 100 }
			: undefined;
}

function resolveDatafeedSymbol(datafeed: ReturnType<typeof createDatafeed>, symbolName: string) {
	return new Promise<LibrarySymbolInfo>((resolve, reject) => {
		datafeed.resolveSymbol(symbolName, resolve, reject, {});
	});
}

function getMarketSymbolResolver(market: UnifiedMarketInfo) {
	const keys = new Set(getChartMarketKeys(market).map(getChartMarketLookupKey));
	return (symbolName: string, coin: string) =>
		keys.has(getChartMarketLookupKey(symbolName)) || keys.has(getChartMarketLookupKey(coin))
			? getChartSymbolInfo(market)
			: undefined;
}

describe("TradingView datafeed", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		resetCandleGates();
		infoClient.candleSnapshot.mockReset().mockResolvedValue([]);
		infoClient.allMids.mockResolvedValue({});
		infoClient.meta.mockResolvedValue({ universe: [] });
		subscriptionClient.unsubscribe.mockResolvedValue(undefined);
		subscriptionClient.candle.mockResolvedValue({
			unsubscribe: subscriptionClient.unsubscribe,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("uses canonical spot symbols while preserving display metadata", async () => {
		const datafeed = createDatafeed({
			getSymbolInfo: (symbolName, coin) =>
				symbolName === "ETH/USDH" || coin === "@235"
					? {
							name: "ETH/USDH",
							ticker: "@235",
							description: "ETH/USDH",
							pricescale: 100,
						}
					: undefined,
		});

		const symbol = await resolveDatafeedSymbol(datafeed, "@235");

		expect(symbol.name).toBe("ETH/USDH");
		expect(symbol.ticker).toBe("@235");
		expect(symbol.description).toBe("ETH/USDH");
		expect(symbol.pricescale).toBe(100);
		expect(symbol).not.toHaveProperty("variable_tick_size");

		infoClient.candleSnapshot.mockResolvedValueOnce([]);
		await new Promise<void>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{
					countBack: 100,
					firstDataRequest: false,
					from: Date.UTC(2026, 5, 27) / 1000,
					to: Date.UTC(2026, 5, 28) / 1000,
				},
				() => resolve(),
				reject,
			);
		});

		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({
				coin: "@235",
				interval: "1h",
			}),
		);
	});

	it("preserves a slash-based canonical spot ticker after symbol resolution", async () => {
		const market = {
			kind: "spot",
			name: "PURR/USDC",
			pairName: "PURR/USDC",
			szDecimals: 0,
			markPx: "0.2",
		} as UnifiedMarketInfo;
		const datafeed = createDatafeed({ getSymbolInfo: getMarketSymbolResolver(market) });
		const symbol = await resolveDatafeedSymbol(datafeed, "PURR/USDC");

		infoClient.candleSnapshot.mockResolvedValueOnce([]);
		await new Promise<void>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 100, firstDataRequest: false, from: 1, to: 2 },
				() => resolve(),
				reject,
			);
		});

		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({ coin: "PURR/USDC", interval: "1h" }),
		);
	});

	it("uses canonical HIP-3 symbols while preserving display metadata", async () => {
		const datafeed = createDatafeed({
			getSymbolInfo: (symbolName, coin) =>
				symbolName === "xyz:KR200/USDC" || coin === "xyz:KR200"
					? {
							name: "KR200-USDC",
							ticker: "xyz:KR200",
							description: "KR200-USDC",
							pricescale: 100,
						}
					: undefined,
		});

		const symbol = await resolveDatafeedSymbol(datafeed, "xyz:KR200");

		expect(symbol.name).toBe("KR200-USDC");
		expect(symbol.ticker).toBe("xyz:KR200");
		expect(symbol.description).toBe("KR200-USDC");
		expect(symbol.pricescale).toBe(100);

		infoClient.candleSnapshot.mockResolvedValueOnce([]);
		await new Promise<void>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{
					countBack: 100,
					firstDataRequest: false,
					from: Date.UTC(2026, 5, 27) / 1000,
					to: Date.UTC(2026, 5, 28) / 1000,
				},
				() => resolve(),
				reject,
			);
		});

		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({
				coin: "xyz:KR200",
				interval: "1h",
			}),
		);
	});

	it("maps an exchange-prefixed HIP-3 display symbol back to its canonical API coin", async () => {
		const market = {
			kind: "builderPerp",
			name: "xyz:CXMT",
			pairName: "CXMT-USDC",
			quoteToken: { displayName: "USDC", name: "USDC" },
			szDecimals: 2,
			markPx: "12.34",
		} as UnifiedMarketInfo;
		const datafeed = createDatafeed({ getSymbolInfo: getMarketSymbolResolver(market) });

		const symbol = await resolveDatafeedSymbol(datafeed, "HYPERLIQUID:CXMT-USDC");
		expect(symbol.ticker).toBe("xyz:CXMT");

		infoClient.candleSnapshot.mockResolvedValueOnce([]);
		await new Promise<void>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{
					countBack: 100,
					firstDataRequest: false,
					from: Date.UTC(2026, 5, 27) / 1000,
					to: Date.UTC(2026, 5, 28) / 1000,
				},
				() => resolve(),
				reject,
			);
		});

		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({ coin: "xyz:CXMT", interval: "1h" }),
		);
	});

	it("subscribes to HIP-3 candles with the canonical coin after display-name resolution", async () => {
		const market = {
			kind: "builderPerp",
			name: "xyz:CXMT",
			pairName: "CXMT-USDC",
			quoteToken: { displayName: "USDC", name: "USDC" },
			szDecimals: 2,
			markPx: "12.34",
		} as UnifiedMarketInfo;
		const datafeed = createDatafeed({ getSymbolInfo: getMarketSymbolResolver(market) });
		const symbol = await resolveDatafeedSymbol(datafeed, "HYPERLIQUID:CXMT-USDC");
		vi.useFakeTimers();

		datafeed.subscribeBars(symbol, "60" as ResolutionString, vi.fn(), "cxmt-listener", vi.fn());
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledWith(
			{ coin: "xyz:CXMT", interval: "1h" },
			expect.any(Function),
			expect.objectContaining({ onError: expect.any(Function) }),
		);

		datafeed.unsubscribeBars("cxmt-listener");
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("fails closed when a display symbol is not backed by market metadata", async () => {
		const datafeed = createDatafeed();

		await expect(resolveDatafeedSymbol(datafeed, "HYPERLIQUID:CXMT-USDC")).rejects.toBe(
			"Unknown symbol: HYPERLIQUID:CXMT-USDC",
		);
		expect(infoClient.meta).not.toHaveBeenCalled();
		expect(infoClient.candleSnapshot).not.toHaveBeenCalled();
	});

	it("fails closed when default perp metadata cannot be loaded", async () => {
		infoClient.meta.mockRejectedValueOnce(new Error("meta unavailable"));
		const datafeed = createDatafeed();

		await expect(resolveDatafeedSymbol(datafeed, "CXMT")).rejects.toBe("Unknown symbol: CXMT");
		expect(infoClient.candleSnapshot).not.toHaveBeenCalled();
	});

	it("passes the market's price format to TradingView", async () => {
		const market = {
			kind: "perp",
			name: "HYPE",
			pairName: "HYPE-USDC",
			szDecimals: 2,
			markPx: "90.0865",
		} as UnifiedMarketInfo;
		const datafeed = createDatafeed({ getSymbolInfo: getMarketSymbolResolver(market) });

		const symbol = await resolveDatafeedSymbol(datafeed, "HYPE");

		expect(symbol).toMatchObject({
			ticker: "HYPE",
			minmov: 1,
			pricescale: 1000,
			variable_tick_size:
				"0.0001 9.999949999999998 0.001 99.99949999999998 0.01 999.9949999999999 0.1 9999.949999999999 1",
		});
		expect(infoClient.meta).not.toHaveBeenCalled();
		expect(infoClient.allMids).not.toHaveBeenCalled();
	});

	it.each(["118234", "118234.0", "118234.5"])(
		"derives a listed perp's price format from its metadata when the mid is %s",
		async (mid) => {
			vi.resetModules();
			const { createDatafeed: createIsolatedDatafeed } = await import("@/components/trade/chart/datafeed");
			infoClient.meta.mockResolvedValue({ universe: [{ name: "BTC", szDecimals: 5, maxLeverage: 40 }] });
			infoClient.allMids.mockResolvedValue({ BTC: mid });

			const symbol = await resolveDatafeedSymbol(createIsolatedDatafeed(), "BTC");

			expect(symbol).toMatchObject({ ticker: "BTC", pricescale: 1, variable_tick_size: "0.1 9999.949999999999 1" });
		},
	);

	it("uses a listed perp's finest tick as the scale when mids are unavailable", async () => {
		vi.resetModules();
		const { createDatafeed: createIsolatedDatafeed } = await import("@/components/trade/chart/datafeed");
		infoClient.meta.mockResolvedValue({ universe: [{ name: "HYPE", szDecimals: 2, maxLeverage: 10 }] });
		infoClient.allMids.mockRejectedValue(new Error("mids unavailable"));

		const symbol = await resolveDatafeedSymbol(createIsolatedDatafeed(), "HYPE");

		expect(symbol).toMatchObject({
			ticker: "HYPE",
			pricescale: 10_000,
			variable_tick_size:
				"0.0001 9.999949999999998 0.001 99.99949999999998 0.01 999.9949999999999 0.1 9999.949999999999 1",
		});
	});

	it.each(["@CXMT", "xyz:UNKNOWN"])("rejects an unverified structured coin %s", async (symbolName) => {
		const datafeed = createDatafeed();
		await expect(resolveDatafeedSymbol(datafeed, symbolName)).rejects.toBe(`Unknown symbol: ${symbolName}`);
	});

	it("does not request history or subscribe when TradingView supplies an unresolved symbol", async () => {
		const datafeed = createDatafeed();
		const unresolvedSymbol = { name: "CXMT-USDC", ticker: "CXMT" } as LibrarySymbolInfo;
		const historyError = await new Promise<string>((resolve) => {
			datafeed.getBars(
				unresolvedSymbol,
				"60" as ResolutionString,
				{ countBack: 100, firstDataRequest: true, from: 1, to: 2 },
				() => resolve("unexpected success"),
				resolve,
			);
		});

		datafeed.subscribeBars(unresolvedSymbol, "60" as ResolutionString, vi.fn(), "invalid-listener", vi.fn());
		await Promise.resolve();

		expect(historyError).toBe("Unknown symbol: CXMT");
		expect(infoClient.candleSnapshot).not.toHaveBeenCalled();
		expect(subscriptionClient.candle).not.toHaveBeenCalled();
	});

	it("widens one request to prioritize countBack when the requested range is empty", async () => {
		const recentFromSeconds = Date.UTC(2026, 5, 27) / 1000;
		const recentToSeconds = Date.UTC(2026, 5, 28) / 1000;
		const olderBarTime = recentFromSeconds * 1_000 - 2 * 60 * 60 * 1_000;
		const previousBarTime = recentFromSeconds * 1_000 - 60 * 60 * 1_000;
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: olderBarTime + 3_599_999,
				c: "2100.1",
				h: "2100.1",
				i: "1h",
				l: "2100.1",
				n: 1,
				o: "2100.1",
				s: "@235",
				t: olderBarTime,
				v: "1",
			},
			{
				T: previousBarTime + 3_599_999,
				c: "2110.1",
				h: "2110.1",
				i: "1h",
				l: "2110.1",
				n: 1,
				o: "2110.1",
				s: "@235",
				t: previousBarTime,
				v: "1",
			},
		]);

		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "@235" ? { name: "ETH/USDH", ticker: "@235", description: "ETH/USDH", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "@235");
		vi.useFakeTimers({ now: Date.UTC(2026, 5, 28) });
		const resultPromise = new Promise<{
			bars: { close: number; time: number }[];
			meta: { noData?: boolean } | undefined;
		}>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 26, firstDataRequest: true, from: recentFromSeconds, to: recentToSeconds },
				(bars, meta) => resolve({ bars, meta }),
				reject,
			);
		});
		await vi.advanceTimersByTimeAsync(1);
		const result = await resultPromise;

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({
				coin: "@235",
				interval: "1h",
				startTime: olderBarTime,
				endTime: recentToSeconds * 1000,
			}),
		);
		expect(result.bars).toEqual([
			expect.objectContaining({ close: 2100.1, time: olderBarTime }),
			expect.objectContaining({ close: 2110.1, time: previousBarTime }),
		]);
		expect(result.meta).toEqual({ noData: false });

		vi.useRealTimers();
	});

	it("returns a deduplicated countBack window from one widened request", async () => {
		const hourMs = 60 * 60 * 1000;
		const nowMs = Date.UTC(2026, 5, 28);
		const fromMs = nowMs - 2 * hourMs;
		const oldestTime = nowMs - 4 * hourMs;
		const duplicateTime = nowMs - 3 * hourMs;
		const currentTimeA = fromMs;
		const currentTimeB = fromMs + hourMs;
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: oldestTime + 3_599_999,
				c: "9",
				h: "9",
				i: "1h",
				l: "9",
				n: 1,
				o: "9",
				s: "PARTIAL",
				t: oldestTime,
				v: "1",
			},
			{
				T: duplicateTime + 3_599_999,
				c: "10",
				h: "10",
				i: "1h",
				l: "10",
				n: 1,
				o: "10",
				s: "PARTIAL",
				t: duplicateTime,
				v: "1",
			},
			{
				T: duplicateTime + 3_599_999,
				c: "11",
				h: "11",
				i: "1h",
				l: "11",
				n: 1,
				o: "11",
				s: "PARTIAL",
				t: duplicateTime,
				v: "1",
			},
			{
				T: currentTimeA + 3_599_999,
				c: "20",
				h: "20",
				i: "1h",
				l: "20",
				n: 1,
				o: "20",
				s: "PARTIAL",
				t: currentTimeA,
				v: "1",
			},
			{
				T: currentTimeB + 3_599_999,
				c: "21",
				h: "21",
				i: "1h",
				l: "21",
				n: 1,
				o: "21",
				s: "PARTIAL",
				t: currentTimeB,
				v: "1",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "PARTIAL"
					? { name: "PARTIAL-USDC", ticker: "PARTIAL", description: "PARTIAL-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "PARTIAL");
		vi.useFakeTimers({ now: nowMs });
		const resultPromise = new Promise<Bar[]>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 4, firstDataRequest: false, from: fromMs / 1_000, to: nowMs / 1_000 },
				(bars) => resolve(bars),
				reject,
			);
		});
		await vi.advanceTimersByTimeAsync(1);
		const bars = await resultPromise;

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({ startTime: oldestTime, endTime: nowMs }),
		);
		expect(bars.map((bar) => bar.time)).toEqual([oldestTime, duplicateTime, currentTimeA, currentTimeB]);
		expect(bars[1]?.close).toBe(11);
		datafeed.destroy();
	});

	it("preserves all main-range bars when they already satisfy countBack", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const fromMs = nowMs - 24 * 60 * 60 * 1000;
		const times = [fromMs, fromMs + 60 * 60 * 1000, fromMs + 2 * 60 * 60 * 1000];
		infoClient.candleSnapshot.mockResolvedValueOnce(
			times.map((time, index) => ({
				T: time + 3_599_999,
				c: String(20 + index),
				h: String(20 + index),
				i: "1h",
				l: String(20 + index),
				n: 1,
				o: String(20 + index),
				s: "COMPLETE",
				t: time,
				v: "1",
			})),
		);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "COMPLETE"
					? { name: "COMPLETE-USDC", ticker: "COMPLETE", description: "COMPLETE-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "COMPLETE");
		vi.useFakeTimers({ now: nowMs });
		const resultPromise = new Promise<Bar[]>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 2, firstDataRequest: true, from: fromMs / 1_000, to: nowMs / 1_000 },
				(bars) => resolve(bars),
				reject,
			);
		});
		await vi.advanceTimersByTimeAsync(1);

		await expect(resultPromise).resolves.toEqual(times.map((time) => expect.objectContaining({ time })));
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		datafeed.destroy();
	});

	it("uses one bounded probe to recover older bars across an empty history window", async () => {
		const oldFromSeconds = Date.UTC(2026, 4, 1) / 1000;
		const oldToSeconds = Date.UTC(2026, 4, 2) / 1000;
		const requestFromMs = oldToSeconds * 1_000 - 100 * 60 * 60 * 1_000;
		const olderBarTime = requestFromMs - 60 * 60 * 1_000;
		infoClient.candleSnapshot.mockResolvedValueOnce([]).mockResolvedValueOnce([
			{
				T: olderBarTime + 3_599_999,
				c: "20",
				h: "20",
				i: "1h",
				l: "20",
				n: 1,
				o: "20",
				s: "@235",
				t: olderBarTime,
				v: "1",
			},
		]);

		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "@235" ? { name: "ETH/USDH", ticker: "@235", description: "ETH/USDH", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "@235");
		vi.useFakeTimers({ now: Date.UTC(2026, 5, 28) });
		const resultPromise = new Promise<{
			bars: { close: number; time: number }[];
			meta: { noData?: boolean } | undefined;
		}>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 100, firstDataRequest: false, from: oldFromSeconds, to: oldToSeconds },
				(bars, meta) => resolve({ bars, meta }),
				reject,
			);
		});
		await vi.advanceTimersByTimeAsync(1);
		const result = await resultPromise;

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(infoClient.candleSnapshot).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				startTime: requestFromMs,
				endTime: oldToSeconds * 1_000,
			}),
		);
		expect(infoClient.candleSnapshot).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ startTime: 0, endTime: requestFromMs }),
		);
		expect(result.bars).toEqual([expect.objectContaining({ time: olderBarTime })]);
		expect(result.meta).toEqual({ noData: false });

		vi.useRealTimers();
	});

	it("times out a stalled history request and ignores a late response", async () => {
		let resolveSnapshot: ((value: []) => void) | undefined;
		infoClient.candleSnapshot.mockImplementationOnce(
			() =>
				new Promise<[]>((resolve) => {
					resolveSnapshot = resolve;
				}),
		);
		const onHistoryError = vi.fn();
		const datafeed = createDatafeed({
			onHistoryError,
			getSymbolInfo: (_symbolName, coin) =>
				coin === "HYPE" ? { name: "HYPE-USDC", ticker: "HYPE", description: "HYPE-USDC", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "HYPE");
		vi.useFakeTimers();
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 100, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);

		await vi.advanceTimersByTimeAsync(CHART_HISTORY_REQUEST_TIMEOUT_MS - 1);
		expect(onResult).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(onHistoryError).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(onError).not.toHaveBeenCalled();
		expect(onHistoryError).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ name: "TimeoutError" }),
			"HYPE:1h",
			expect.objectContaining({ streamKey: "HYPE:1h" }),
		);
		expect(onResult).not.toHaveBeenCalled();

		resolveSnapshot?.([]);
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(1);
		expect(onHistoryError).toHaveBeenCalledTimes(1);
		expect(onResult).not.toHaveBeenCalled();

		expect(datafeed.resume()).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("consumes a late history rejection without reporting a second error", async () => {
		let rejectSnapshot: ((reason: Error) => void) | undefined;
		infoClient.candleSnapshot.mockReturnValueOnce(
			new Promise<[]>((_resolve, reject) => {
				rejectSnapshot = reject;
			}),
		);
		const onHistoryError = vi.fn();
		const datafeed = createDatafeed({
			onHistoryError,
			getSymbolInfo: (_symbolName, coin) =>
				coin === "HYPE" ? { name: "HYPE-USDC", ticker: "HYPE", description: "HYPE-USDC", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "HYPE");
		vi.useFakeTimers();
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 100, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(CHART_HISTORY_REQUEST_TIMEOUT_MS + 1);
		expect(onHistoryError).toHaveBeenCalledTimes(1);

		rejectSnapshot?.(new Error("late transport failure"));
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(1);
		expect(onHistoryError).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ name: "TimeoutError" }),
			"HYPE:1h",
			expect.objectContaining({ streamKey: "HYPE:1h" }),
		);
		expect(onError).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("clears the timeout after a settled history request", async () => {
		infoClient.candleSnapshot.mockResolvedValueOnce([]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "SETTLED"
					? { name: "SETTLED-USDC", ticker: "SETTLED", description: "SETTLED-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "SETTLED");
		vi.useFakeTimers();
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: false, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(onResult).toHaveBeenCalledWith([], { noData: true });
		await vi.advanceTimersByTimeAsync(CHART_HISTORY_REQUEST_TIMEOUT_MS);
		expect(onError).not.toHaveBeenCalled();
		expect(onResult).toHaveBeenCalledTimes(1);
		datafeed.destroy();
	});

	it("returns partial bars from the single countBack-prioritized request", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const fromMs = nowMs - 2 * 60 * 60 * 1000;
		const mainBarTime = fromMs + 60 * 60 * 1000;
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: mainBarTime + 3_599_999,
				c: "20",
				h: "20",
				i: "1h",
				l: "20",
				n: 1,
				o: "20",
				s: "PARTIALTIMEOUT",
				t: mainBarTime,
				v: "1",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "PARTIALTIMEOUT"
					? {
							name: "PARTIALTIMEOUT-USDC",
							ticker: "PARTIALTIMEOUT",
							description: "PARTIALTIMEOUT-USDC",
							pricescale: 100,
						}
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "PARTIALTIMEOUT");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 10, firstDataRequest: true, from: fromMs / 1_000, to: nowMs / 1_000 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({
				startTime: nowMs - 10 * 60 * 60 * 1000,
				endTime: nowMs,
			}),
		);
		expect(onResult).toHaveBeenCalledWith([expect.objectContaining({ time: mainBarTime, close: 20 })], {
			noData: false,
		});
		expect(onError).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(CHART_HISTORY_REQUEST_TIMEOUT_MS);
		expect(onResult).toHaveBeenCalledTimes(1);
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("reports synchronous validation failures asynchronously", async () => {
		const datafeed = createDatafeed();
		const onError = vi.fn();
		vi.useFakeTimers();

		datafeed.getBars(
			{ name: "UNKNOWN", ticker: "UNKNOWN" } as LibrarySymbolInfo,
			"2S" as ResolutionString,
			{ countBack: 100, firstDataRequest: true, from: 1, to: 2 },
			vi.fn(),
			onError,
		);

		expect(onError).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(0);
		expect(onError).toHaveBeenCalledWith("Unsupported resolution: 2S");
	});

	it("completes disabled symbol searches asynchronously", async () => {
		const datafeed = createDatafeed();
		const onResult = vi.fn();
		vi.useFakeTimers();

		datafeed.searchSymbols("HYPE", "HYPERLIQUID", "crypto", onResult);

		expect(onResult).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(0);
		expect(onResult).toHaveBeenCalledWith([]);
	});

	it("does not advertise server time when only the browser clock is available", async () => {
		const datafeed = createDatafeed();
		const onReady = vi.fn();
		vi.useFakeTimers();

		datafeed.onReady(onReady);

		expect(onReady).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(0);
		expect(onReady).toHaveBeenCalledWith(expect.objectContaining({ supports_time: false }));
		expect(datafeed.getServerTime).toBeUndefined();
	});

	it("declares direct minute and daily bars while delegating calendar weekly and monthly bars", async () => {
		const dailyTime = Date.UTC(2026, 7, 10);
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: dailyTime + 86_399_999,
				c: "40",
				h: "42",
				i: "1d",
				l: "38",
				n: 1,
				o: "39",
				s: "HYPE",
				t: dailyTime,
				v: "10",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "HYPE" ? { name: "HYPE-USDC", ticker: "HYPE", description: "HYPE-USDC", pricescale: 100 } : undefined,
		});

		const symbol = await resolveDatafeedSymbol(datafeed, "HYPE");

		expect(symbol).toEqual(
			expect.objectContaining({
				has_intraday: true,
				intraday_multipliers: ["1", "3", "5", "15", "30", "60", "120", "240", "480", "720"],
				has_daily: true,
				daily_multipliers: ["1"],
				has_weekly_and_monthly: false,
			}),
		);
		expect(resolutionToInterval("1D" as ResolutionString)).toBe("1d");
		expect(resolutionToInterval("1W" as ResolutionString)).toBeUndefined();
		expect(resolutionToInterval("1M" as ResolutionString)).toBeUndefined();

		await new Promise<void>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"1D" as ResolutionString,
				{ countBack: 1, firstDataRequest: true, from: dailyTime / 1_000, to: dailyTime / 1_000 + 86_400 },
				() => resolve(),
				reject,
			);
		});
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(expect.objectContaining({ coin: "HYPE", interval: "1d" }));

		vi.useFakeTimers();
		datafeed.subscribeBars(symbol, "1D" as ResolutionString, vi.fn(), "daily-listener", vi.fn());
		await Promise.resolve();
		await Promise.resolve();
		expect(subscriptionClient.candle).toHaveBeenCalledWith(
			{ coin: "HYPE", interval: "1d" },
			expect.any(Function),
			expect.objectContaining({ onError: expect.any(Function) }),
		);
		datafeed.unsubscribeBars("daily-listener");
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("isolates duplicate listener guids across datafeed replacement and teardown", async () => {
		const streamListeners = new Map<string, (event: CandleWsEvent) => void>();
		const primaryUnsubscribe = vi.fn().mockResolvedValue(undefined);
		const replacementUnsubscribe = vi.fn().mockResolvedValue(undefined);
		const subscribeStream = (params: { coin: string; interval: string }, listener: (event: CandleWsEvent) => void) => {
			streamListeners.set(params.coin, listener);
			return Promise.resolve({
				unsubscribe: params.coin === "NAMESPACE" ? primaryUnsubscribe : replacementUnsubscribe,
			});
		};
		subscriptionClient.candle.mockImplementationOnce(subscribeStream).mockImplementationOnce(subscribeStream);

		const getSymbolInfo = (_symbolName: string, coin: string) =>
			coin === "NAMESPACE" || coin === "NAMESPACE2"
				? { name: `${coin}-USDC`, ticker: coin, description: `${coin}-USDC`, pricescale: 100 }
				: undefined;
		const datafeedA = createDatafeed({ getSymbolInfo });
		const datafeedB = createDatafeed({ getSymbolInfo });
		const [primarySymbolA, primarySymbolB, replacementSymbol] = await Promise.all([
			resolveDatafeedSymbol(datafeedA, "NAMESPACE"),
			resolveDatafeedSymbol(datafeedB, "NAMESPACE"),
			resolveDatafeedSymbol(datafeedA, "NAMESPACE2"),
		]);
		const sharedGuid = "shared-listener-guid";
		const ticksA = vi.fn();
		const ticksB = vi.fn();
		const replacementTicksA = vi.fn();
		vi.useFakeTimers();

		datafeedA.subscribeBars(primarySymbolA, "60" as ResolutionString, ticksA, sharedGuid, vi.fn());
		datafeedB.subscribeBars(primarySymbolB, "60" as ResolutionString, ticksB, sharedGuid, vi.fn());
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledTimes(1);
		expect(getCandleStore().getState().streams["NAMESPACE:1h"]?.listeners.size).toBe(2);
		streamListeners.get("NAMESPACE")?.({
			t: 60_000,
			o: "100",
			h: "105",
			l: "95",
			c: "102",
			v: "1",
		} as CandleWsEvent);
		expect(ticksA).toHaveBeenCalledOnce();
		expect(ticksB).toHaveBeenCalledOnce();

		datafeedA.subscribeBars(replacementSymbol, "60" as ResolutionString, replacementTicksA, sharedGuid, vi.fn());
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledTimes(2);
		expect(getCandleStore().getState().streams["NAMESPACE:1h"]?.listeners.size).toBe(1);
		expect(getCandleStore().getState().streams["NAMESPACE2:1h"]?.listeners.size).toBe(1);
		streamListeners.get("NAMESPACE")?.({
			t: 120_000,
			o: "102",
			h: "106",
			l: "101",
			c: "104",
			v: "1",
		} as CandleWsEvent);
		streamListeners.get("NAMESPACE2")?.({
			t: 120_000,
			o: "20",
			h: "22",
			l: "19",
			c: "21",
			v: "2",
		} as CandleWsEvent);
		expect(ticksA).toHaveBeenCalledOnce();
		expect(ticksB).toHaveBeenCalledTimes(2);
		expect(replacementTicksA).toHaveBeenCalledOnce();

		datafeedA.destroy();
		expect(getCandleStore().getState().streams["NAMESPACE:1h"]?.listeners.size).toBe(1);
		expect(getCandleStore().getState().streams["NAMESPACE2:1h"]?.listeners.size).toBe(0);
		expect(primaryUnsubscribe).not.toHaveBeenCalled();
		expect(replacementUnsubscribe).not.toHaveBeenCalled();

		streamListeners.get("NAMESPACE")?.({
			t: 180_000,
			o: "104",
			h: "108",
			l: "103",
			c: "107",
			v: "1",
		} as CandleWsEvent);
		expect(ticksB).toHaveBeenCalledTimes(3);
		expect(replacementTicksA).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(5_000);
		expect(replacementUnsubscribe).toHaveBeenCalledOnce();
		expect(primaryUnsubscribe).not.toHaveBeenCalled();

		datafeedB.unsubscribeBars(sharedGuid);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(primaryUnsubscribe).toHaveBeenCalledOnce();
		datafeedB.destroy();
	});

	it("keeps duplicate listener guids isolated through shared stream recovery", async () => {
		const streamListeners: Array<(event: CandleWsEvent) => void> = [];
		const streamErrors: Array<(error: unknown) => void> = [];
		const subscribeStream = (
			_params: { coin: string; interval: string },
			listener: (event: CandleWsEvent) => void,
			options?: { onError?: (error: unknown) => void },
		) => {
			streamListeners.push(listener);
			if (options?.onError) streamErrors.push(options.onError);
			return Promise.resolve({ unsubscribe: subscriptionClient.unsubscribe });
		};
		subscriptionClient.candle
			.mockImplementationOnce(subscribeStream)
			.mockImplementationOnce(subscribeStream)
			.mockImplementationOnce(subscribeStream);

		const getSymbolInfo = (_symbolName: string, coin: string) =>
			coin === "RECOVERYNAMESPACE"
				? { name: `${coin}-USDC`, ticker: coin, description: `${coin}-USDC`, pricescale: 100 }
				: undefined;
		const resetA = vi.fn();
		const resetB = vi.fn();
		const onRealtimeResetA = vi.fn();
		const onRealtimeResetB = vi.fn();
		const datafeedA = createDatafeed({ getSymbolInfo, onRealtimeReset: onRealtimeResetA });
		const datafeedB = createDatafeed({ getSymbolInfo, onRealtimeReset: onRealtimeResetB });
		const [symbolA, symbolB] = await Promise.all([
			resolveDatafeedSymbol(datafeedA, "RECOVERYNAMESPACE"),
			resolveDatafeedSymbol(datafeedB, "RECOVERYNAMESPACE"),
		]);
		const ticksA = vi.fn();
		const ticksB = vi.fn();
		const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
		vi.useFakeTimers();

		const hourMs = 3_600_000;
		const periodParams = { countBack: 1, firstDataRequest: true, from: 0, to: 3_600 };
		infoClient.candleSnapshot.mockResolvedValue([snapshotCandle(0, 100, 1)]);
		datafeedA.getBars(symbolA, "60" as ResolutionString, periodParams, vi.fn(), vi.fn());
		datafeedB.getBars(symbolB, "60" as ResolutionString, periodParams, vi.fn(), vi.fn());
		await vi.advanceTimersByTimeAsync(0);
		datafeedA.subscribeBars(symbolA, "60" as ResolutionString, ticksA, "shared-recovery-guid", resetA);
		datafeedB.subscribeBars(symbolB, "60" as ResolutionString, ticksB, "shared-recovery-guid", resetB);
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledTimes(1);
		expect(getCandleStore().getState().streams["RECOVERYNAMESPACE:1h"]?.listeners.size).toBe(2);
		infoClient.candleSnapshot.mockClear();
		infoClient.candleSnapshot.mockResolvedValue([snapshotCandle(0, 109, 8), snapshotCandle(hourMs, 110, 1)]);
		streamErrors[0]?.(new Error("socket dropped"));
		await vi.advanceTimersByTimeAsync(250);
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledTimes(2);
		const repaired = [chartBar(0, 109, 8), chartBar(hourMs, 110, 1)];
		expect(ticksA.mock.calls.map(([bar]) => bar)).toEqual(repaired);
		expect(ticksB.mock.calls.map(([bar]) => bar)).toEqual(repaired);

		streamListeners[1]?.(snapshotCandle(hourMs, 112, 2));
		expect(ticksA).toHaveBeenLastCalledWith(chartBar(hourMs, 112, 2));
		expect(ticksB).toHaveBeenLastCalledWith(chartBar(hourMs, 112, 2));
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);

		datafeedA.destroy();
		infoClient.candleSnapshot.mockResolvedValue([snapshotCandle(hourMs, 119, 9), snapshotCandle(2 * hourMs, 120, 1)]);
		streamErrors[1]?.(new Error("socket dropped again"));
		await vi.advanceTimersByTimeAsync(250);
		await Promise.resolve();
		await Promise.resolve();

		expect(subscriptionClient.candle).toHaveBeenCalledTimes(3);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(3);

		streamListeners[2]?.(snapshotCandle(2 * hourMs, 121, 2));
		expect(ticksA).toHaveBeenCalledTimes(3);
		expect(ticksB.mock.calls.slice(3).map(([bar]) => bar)).toEqual([
			chartBar(hourMs, 119, 9),
			chartBar(2 * hourMs, 120, 1),
			chartBar(2 * hourMs, 121, 2),
		]);
		for (const reset of [resetA, resetB, onRealtimeResetA, onRealtimeResetB]) expect(reset).not.toHaveBeenCalled();

		datafeedB.destroy();
		await vi.advanceTimersByTimeAsync(5_000);
		expect(subscriptionClient.unsubscribe).toHaveBeenCalledOnce();
		randomSpy.mockRestore();
	});

	it("invalidates realtime caches before requesting a TradingView data reset", async () => {
		const onRealtimeReset = vi.fn();
		const throwingReset = vi.fn(() => {
			throw new Error("stale TradingView listener");
		});
		const healthyReset = vi.fn();
		const datafeed = createDatafeed({
			onRealtimeReset,
			getSymbolInfo: (_symbolName, coin) =>
				coin === "HYPE" ? { name: "HYPE-USDC", ticker: "HYPE", description: "HYPE-USDC", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "HYPE");
		vi.useFakeTimers();

		datafeed.subscribeBars(symbol, "60" as ResolutionString, vi.fn(), "hype-listener-a", throwingReset);
		datafeed.subscribeBars(symbol, "60" as ResolutionString, vi.fn(), "hype-listener-b", healthyReset);
		await Promise.resolve();
		await Promise.resolve();

		expect(datafeed.resetRealtimeCache("HYPE:5m")).toBe(false);
		expect(throwingReset).not.toHaveBeenCalled();
		expect(healthyReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).not.toHaveBeenCalled();

		expect(datafeed.resetRealtimeCache("HYPE:1h")).toBe(true);

		expect(throwingReset).toHaveBeenCalledTimes(1);
		expect(healthyReset).toHaveBeenCalledTimes(1);
		expect(onRealtimeReset).toHaveBeenCalledTimes(1);

		datafeed.unsubscribeBars("hype-listener-a");
		datafeed.unsubscribeBars("hype-listener-b");
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("ignores stale realtime reset callbacks after the chart target changes", async () => {
		let target = { coin: "OLD", resolution: "60" as ResolutionString };
		const onRealtimeReset = vi.fn();
		const oldReset = vi.fn();
		const newReset = vi.fn();
		const datafeed = createDatafeed({
			getHistoryTarget: () => target,
			onRealtimeReset,
			getSymbolInfo: (_symbolName, coin) =>
				coin === "OLD" || coin === "NEW"
					? { name: `${coin}-USDC`, ticker: coin, description: `${coin}-USDC`, pricescale: 100 }
					: undefined,
		});
		const oldSymbol = await resolveDatafeedSymbol(datafeed, "OLD");
		const newSymbol = await resolveDatafeedSymbol(datafeed, "NEW");
		vi.useFakeTimers();

		infoClient.candleSnapshot.mockResolvedValue([snapshotCandle(0, 100, 1)]);
		datafeed.getBars(
			oldSymbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 0, to: 3_600 },
			vi.fn(),
			vi.fn(),
		);
		await vi.advanceTimersByTimeAsync(0);
		datafeed.subscribeBars(oldSymbol, "60" as ResolutionString, vi.fn(), "old-listener", oldReset);
		await Promise.resolve();
		await Promise.resolve();
		const oldRecoveryReset = getCandleStore().getState().streams["OLD:1h"]?.listeners.values().next()
			.value?.onResetCache;
		expect(oldRecoveryReset).toBeTypeOf("function");

		target = { coin: "NEW", resolution: "5" as ResolutionString };
		oldRecoveryReset?.();
		expect(datafeed.resetRealtimeCache()).toBe(false);
		expect(oldReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).not.toHaveBeenCalled();

		datafeed.subscribeBars(newSymbol, "5" as ResolutionString, vi.fn(), "new-listener", newReset);
		await Promise.resolve();
		await Promise.resolve();

		expect(datafeed.resetRealtimeCache()).toBe(true);
		expect(newReset).toHaveBeenCalledOnce();
		expect(oldReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).toHaveBeenCalledOnce();

		datafeed.unsubscribeBars("old-listener");
		datafeed.unsubscribeBars("new-listener");
		await vi.advanceTimersByTimeAsync(5_000);
		datafeed.destroy();
	});

	it("reports when TradingView has no realtime cache callback to reset", () => {
		const onRealtimeReset = vi.fn();
		const datafeed = createDatafeed({ onRealtimeReset });

		expect(datafeed.resetRealtimeCache()).toBe(false);
		expect(onRealtimeReset).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("probes an empty window once and caches the confirmed history boundary", async () => {
		const nowMs = Date.UTC(2026, 7, 11, 12);
		const fromMs = nowMs - 60_000;
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "EMPTY"
					? { name: "EMPTY-USDC", ticker: "EMPTY", description: "EMPTY-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "EMPTY");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"1" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: fromMs / 1_000, to: nowMs / 1_000 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(infoClient.candleSnapshot).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ startTime: fromMs, endTime: nowMs }),
		);
		expect(infoClient.candleSnapshot).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ startTime: 0, endTime: fromMs }),
		);
		expect(onResult).toHaveBeenCalledWith([], { noData: true });
		expect(onError).not.toHaveBeenCalled();

		datafeed.getBars(
			symbol,
			"1" as ResolutionString,
			{ countBack: 1, firstDataRequest: false, from: fromMs / 1_000 - 60, to: fromMs / 1_000 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(onResult).toHaveBeenLastCalledWith([], { noData: true });
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("sets noData when the empty bounded request already reaches the start of history", async () => {
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "EMPTY"
					? { name: "EMPTY-USDC", ticker: "EMPTY", description: "EMPTY-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "EMPTY");
		vi.useFakeTimers();
		const onResult = vi.fn();

		datafeed.getBars(
			symbol,
			"1" as ResolutionString,
			{ countBack: 1, firstDataRequest: false, from: 30, to: 60 },
			onResult,
			vi.fn(),
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(expect.objectContaining({ startTime: 0, endTime: 60_000 }));
		expect(onResult).toHaveBeenCalledWith([], { noData: true });
	});

	it("does not claim exhaustion when a raw candle falls on the exclusive request end", async () => {
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: 119_999,
				c: "20",
				h: "20",
				i: "1m",
				l: "20",
				n: 1,
				o: "20",
				s: "EMPTY",
				t: 60_000,
				v: "1",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "EMPTY"
					? { name: "EMPTY-USDC", ticker: "EMPTY", description: "EMPTY-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "EMPTY");
		vi.useFakeTimers();
		const onResult = vi.fn();

		datafeed.getBars(
			symbol,
			"1" as ResolutionString,
			{ countBack: 1, firstDataRequest: false, from: 30, to: 60 },
			onResult,
			vi.fn(),
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(onResult).toHaveBeenCalledWith([], { noData: false });
		datafeed.destroy();
	});

	it("caps the single countBack request at Hyperliquid's 5,000-candle history limit", async () => {
		const nowMs = Date.UTC(2026, 7, 11, 12);
		const mainBarTime = nowMs - 30_000;
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: mainBarTime + 59_999,
				c: "20",
				h: "20",
				i: "1m",
				l: "20",
				n: 1,
				o: "20",
				s: "LIMIT",
				t: mainBarTime,
				v: "1",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "LIMIT"
					? { name: "LIMIT-USDC", ticker: "LIMIT", description: "LIMIT-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "LIMIT");
		vi.useFakeTimers({ now: nowMs });

		datafeed.getBars(
			symbol,
			"1" as ResolutionString,
			{ countBack: 10_000, firstDataRequest: true, from: nowMs / 1_000 - 60, to: nowMs / 1_000 + 60 },
			vi.fn(),
			vi.fn(),
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledWith(
			expect.objectContaining({
				startTime: nowMs - 4_999 * 60_000,
				endTime: nowMs + 60_000,
			}),
		);
	});

	it.each(["a first load sent again after four days", "older history far back"])(
		"leaves no hole in %s of a market that trades every other minute",
		async (load) => {
			const minuteMs = 60_000;
			const nowMs = Date.UTC(2026, 7, 11, 12);
			const fromMs = nowMs - 300 * minuteMs;
			let isOnline = load === "older history far back";
			const endMs = nowMs + 4 * 1_440 * minuteMs;
			infoClient.candleSnapshot.mockImplementation(async ({ startTime, endTime }) => {
				if (!isOnline) throw new Error("network down");
				const candles = [];
				for (let t = Math.ceil(startTime / (2 * minuteMs)) * 2 * minuteMs; t <= endTime; t += 2 * minuteMs) {
					candles.push(snapshotCandle(t, 101, 1));
				}
				return candles.slice(-5_000);
			});
			const datafeed = createDatafeed({
				getSymbolInfo: (name) => ({ name, ticker: name, description: name, pricescale: 100 }),
			});
			const symbol = await resolveDatafeedSymbol(datafeed, "SPARSE");
			vi.useFakeTimers({ now: nowMs });
			const onResult = vi.fn();

			datafeed.getBars(
				symbol,
				"1" as ResolutionString,
				{
					countBack: 300,
					firstDataRequest: !isOnline,
					from: fromMs / 1_000,
					to: (isOnline ? endMs : nowMs) / 1_000,
				},
				onResult,
				vi.fn(),
			);
			await vi.advanceTimersByTimeAsync(1);
			if (!isOnline) {
				expect(onResult).not.toHaveBeenCalled();
				vi.setSystemTime(endMs);
				isOnline = true;
				datafeed.resume();
				await vi.advanceTimersByTimeAsync(1);
			}

			const times = (onResult.mock.calls[0]?.[0] as Bar[]).map(({ time }) => time);
			expect(times[0]).toBe(fromMs);
			expect(times).toEqual(times.map((_, index) => fromMs + index * 2 * minuteMs));
			expect(times.at(-1)).toBe(endMs - 2 * minuteMs);
			datafeed.destroy();
		},
	);

	it("isolates historical cache bars from TradingView callback mutation", async () => {
		const candleTime = Date.UTC(2026, 7, 11, 12);
		infoClient.candleSnapshot.mockResolvedValueOnce([
			{
				T: candleTime + 3_599_999,
				c: "12",
				h: "13",
				i: "1h",
				l: "10",
				n: 1,
				o: "11",
				s: "COPYHIST",
				t: candleTime,
				v: "2",
			},
		]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "COPYHIST"
					? { name: "COPYHIST-USDC", ticker: "COPYHIST", description: "COPYHIST-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "COPYHIST");
		const callbackBars = await new Promise<Bar[]>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 1, firstDataRequest: false, from: candleTime / 1_000, to: candleTime / 1_000 + 3_600 },
				(bars) => resolve(bars),
				reject,
			);
		});

		const callbackBar = callbackBars[0];
		expect(callbackBar).toBeDefined();
		if (callbackBar) Object.assign(callbackBar, { close: 999, time: 1, volume: 999 });

		vi.useFakeTimers({ now: candleTime });
		const onTick = vi.fn();
		datafeed.subscribeBars(symbol, "60" as ResolutionString, onTick, "copyhist-listener", vi.fn());
		infoClient.candleSnapshot.mockResolvedValueOnce([snapshotCandle(candleTime, 12, 2)]);
		datafeed.handleConnectionLoss();
		await vi.advanceTimersByTimeAsync(0);

		expect(infoClient.candleSnapshot).toHaveBeenLastCalledWith(
			expect.objectContaining({ coin: "COPYHIST", interval: "1h", startTime: candleTime }),
		);
		expect(onTick).toHaveBeenCalledExactlyOnceWith(chartBar(candleTime, 12, 2));
		datafeed.destroy();
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("repairs from the newest loaded bar after older history was loaded", async () => {
		const hourMs = 60 * 60 * 1_000;
		const olderTime = Date.UTC(2026, 7, 11, 10);
		const latestTime = olderTime + 2 * hourMs;
		infoClient.candleSnapshot
			.mockResolvedValueOnce([
				{
					T: latestTime + hourMs - 1,
					c: "20",
					h: "20",
					i: "1h",
					l: "20",
					n: 1,
					o: "20",
					s: "MONOTONIC",
					t: latestTime,
					v: "1",
				},
			])
			.mockResolvedValueOnce([
				{
					T: olderTime + hourMs - 1,
					c: "10",
					h: "10",
					i: "1h",
					l: "10",
					n: 1,
					o: "10",
					s: "MONOTONIC",
					t: olderTime,
					v: "1",
				},
			]);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "MONOTONIC"
					? { name: "MONOTONIC-USDC", ticker: "MONOTONIC", description: "MONOTONIC-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "MONOTONIC");
		const requestBars = (fromMs: number) =>
			new Promise<void>((resolve, reject) => {
				datafeed.getBars(
					symbol,
					"60" as ResolutionString,
					{ countBack: 1, firstDataRequest: false, from: fromMs / 1_000, to: (fromMs + hourMs) / 1_000 },
					() => resolve(),
					reject,
				);
			});

		await requestBars(latestTime);
		await requestBars(olderTime);

		vi.useFakeTimers({ now: latestTime });
		const onTick = vi.fn();
		datafeed.subscribeBars(symbol, "60" as ResolutionString, onTick, "monotonic-listener", vi.fn());
		infoClient.candleSnapshot.mockResolvedValueOnce([snapshotCandle(latestTime, 21, 2)]);
		datafeed.handleConnectionLoss();
		await vi.advanceTimersByTimeAsync(0);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(3);
		expect(infoClient.candleSnapshot).toHaveBeenLastCalledWith(
			expect.objectContaining({ coin: "MONOTONIC", interval: "1h", startTime: latestTime }),
		);
		expect(onTick).toHaveBeenCalledExactlyOnceWith(chartBar(latestTime, 21, 2));
		datafeed.destroy();
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("isolates realtime cache bars from TradingView callback mutation", async () => {
		let emitCandle: ((event: CandleWsEvent) => void) | undefined;
		subscriptionClient.candle.mockImplementationOnce((_params: unknown, listener: (event: CandleWsEvent) => void) => {
			emitCandle = listener;
			return Promise.resolve({ unsubscribe: subscriptionClient.unsubscribe });
		});
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "COPYRT"
					? { name: "COPYRT-USDC", ticker: "COPYRT", description: "COPYRT-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "COPYRT");
		const ticks: Bar[] = [];
		const onTick = vi.fn((bar: Bar) => {
			ticks.push({ ...bar });
			Object.assign(bar, { close: 999, time: 1, volume: 999 });
		});
		vi.useFakeTimers();
		datafeed.subscribeBars(symbol, "60" as ResolutionString, onTick, "copyrt-listener", vi.fn());
		await Promise.resolve();
		await Promise.resolve();

		emitCandle?.({
			T: 3_600_999,
			c: "12",
			h: "13",
			i: "1h",
			l: "10",
			n: 1,
			o: "11",
			s: "COPYRT",
			t: 1_000,
			v: "2",
		});

		expect(onTick).toHaveBeenCalledOnce();
		const streamed = { time: 1_000, open: 11, high: 13, low: 10, close: 12, volume: 2 };
		expect(ticks).toEqual([streamed]);
		expect(getCandleStore().getState().streams["COPYRT:1h"]?.lastBar).toEqual(streamed);

		datafeed.handleConnectionLoss();
		expect(infoClient.candleSnapshot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ startTime: 1_000 }));
		datafeed.destroy();
		await vi.advanceTimersByTimeAsync(5_000);
	});

	it("destroy is idempotent and cancels history, realtime, and delayed callbacks", async () => {
		infoClient.candleSnapshot.mockReturnValueOnce(new Promise<[]>(() => {}));
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "DESTROY"
					? { name: "DESTROY-USDC", ticker: "DESTROY", description: "DESTROY-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "DESTROY");
		vi.useFakeTimers();
		const onReady = vi.fn();
		const onResult = vi.fn();
		const onError = vi.fn();
		datafeed.onReady(onReady);
		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: false, from: 1, to: 2 },
			onResult,
			onError,
		);
		datafeed.subscribeBars(symbol, "60" as ResolutionString, vi.fn(), "destroy-listener", vi.fn());

		datafeed.destroy();
		datafeed.destroy();
		await Promise.resolve();
		await vi.advanceTimersByTimeAsync(CHART_HISTORY_REQUEST_TIMEOUT_MS + 5_000);

		expect(onReady).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(subscriptionClient.unsubscribe).toHaveBeenCalledOnce();
	});

	it("excludes a bar sitting exactly on the exclusive range end", async () => {
		const fromSeconds = Date.UTC(2026, 5, 27) / 1000;
		const toSeconds = fromSeconds + 2 * 3600;
		const insideTime = fromSeconds * 1000;
		const boundaryTime = toSeconds * 1000;
		infoClient.candleSnapshot.mockResolvedValueOnce(
			[insideTime, boundaryTime].map((time) => ({
				T: time + 3_599_999,
				c: "20",
				h: "20",
				i: "1h",
				l: "20",
				n: 1,
				o: "20",
				s: "EDGE",
				t: time,
				v: "1",
			})),
		);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "EDGE" ? { name: "EDGE-USDC", ticker: "EDGE", description: "EDGE-USDC", pricescale: 100 } : undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "EDGE");

		const bars = await new Promise<Bar[]>((resolve, reject) => {
			datafeed.getBars(
				symbol,
				"60" as ResolutionString,
				{ countBack: 1, firstDataRequest: true, from: fromSeconds, to: toSeconds },
				(result) => resolve(result),
				reject,
			);
		});

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(bars.map((bar) => bar.time)).toEqual([insideTime]);
		datafeed.destroy();
	});

	it("waits for the candle gate and transparently recovers the first rate-limited history request", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const rateLimitError = Object.assign(new Error("429 Too Many Requests"), {
			response: { status: 429, headers: { get: () => null } },
		});
		infoClient.candleSnapshot.mockRejectedValueOnce(rateLimitError).mockResolvedValueOnce([]);
		const onHistoryError = vi.fn();
		const onHistoryRateLimit = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "LIMITED"
					? { name: "LIMITED-USDC", ticker: "LIMITED", description: "LIMITED-USDC", pricescale: 100 }
					: undefined,
			onHistoryError,
			onHistoryRateLimit,
			onHistorySuccess,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "LIMITED");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(onHistoryRateLimit).toHaveBeenCalledWith(
			expect.objectContaining({ name: "CandleRateLimitError", retryAt: nowMs + CANDLE_GATE_BACKOFF_MS[0] }),
			"LIMITED:1h",
			{
				requestId: 1,
				streamKey: "LIMITED:1h",
				targetGeneration: 0,
			},
		);
		expect(onResult).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(CANDLE_GATE_BACKOFF_MS[0]);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(onHistoryRateLimit).toHaveBeenCalledTimes(1);
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(onHistorySuccess).toHaveBeenCalledWith("LIMITED:1h", {
			requestId: 1,
			streamKey: "LIMITED:1h",
			targetGeneration: 0,
		});
		expect(onResult).toHaveBeenCalledTimes(1);
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("reports one failure when Retry-After exceeds the inline recovery budget and re-sends the request afterwards", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const rateLimitError = Object.assign(new Error("429 Too Many Requests"), {
			response: {
				status: 429,
				headers: { get: (name: string) => (name === "retry-after" ? "30" : null) },
			},
		});
		infoClient.candleSnapshot.mockRejectedValueOnce(rateLimitError);
		const onHistoryError = vi.fn();
		const onHistoryRateLimit = vi.fn();
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "LONG-LIMITED"
					? {
							name: "LONG-LIMITED-USDC",
							ticker: "LONG-LIMITED",
							description: "LONG-LIMITED-USDC",
							pricescale: 100,
						}
					: undefined,
			onHistoryError,
			onHistoryRateLimit,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "LONG-LIMITED");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		const identity = {
			requestId: 1,
			streamKey: "LONG-LIMITED:1h",
			targetGeneration: 0,
		};
		expect(onHistoryRateLimit).toHaveBeenCalledWith(
			expect.objectContaining({ name: "CandleRateLimitError", retryAt: nowMs + 30_000 }),
			"LONG-LIMITED:1h",
			identity,
		);
		expect(onHistoryError).toHaveBeenCalledWith(
			expect.objectContaining({ name: "CandleRateLimitError", retryAt: nowMs + 30_000 }),
			"LONG-LIMITED:1h",
			identity,
		);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(onResult).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(30_000);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(datafeed.resume()).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		expect(onHistoryError).toHaveBeenCalledOnce();
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("neither re-sends nor reports a rate-limited request after the chart left its market, and re-sends it on return", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const rateLimitError = Object.assign(new Error("429 Too Many Requests"), {
			response: { status: 429, headers: { get: () => null } },
		});
		infoClient.candleSnapshot.mockRejectedValueOnce(rateLimitError).mockResolvedValueOnce([]);
		let target = { coin: "OLD-MARKET", resolution: "60" as ResolutionString };
		const onHistoryError = vi.fn();
		const onHistoryRateLimit = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getHistoryTarget: () => target,
			getSymbolInfo: (_symbolName, coin) =>
				coin === "OLD-MARKET"
					? {
							name: "OLD-MARKET-USDC",
							ticker: "OLD-MARKET",
							description: "OLD-MARKET-USDC",
							pricescale: 100,
						}
					: undefined,
			onHistoryError,
			onHistoryRateLimit,
			onHistorySuccess,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "OLD-MARKET");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);
		expect(onHistoryRateLimit).toHaveBeenCalledOnce();

		target = { coin: "NEW-MARKET", resolution: "60" as ResolutionString };
		await vi.advanceTimersByTimeAsync(CANDLE_GATE_BACKOFF_MS[0] + 25_000);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(onHistoryRateLimit).toHaveBeenCalledTimes(1);
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(onHistorySuccess).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		expect(datafeed.resume()).toBe(false);

		target = { coin: "OLD-MARKET", resolution: "60" as ResolutionString };
		expect(datafeed.resume()).toBe(true);
		await vi.advanceTimersByTimeAsync(1);
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		expect(onHistorySuccess).toHaveBeenCalledOnce();
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("answers a request of a market the chart has left with its real bars, without reporting it", async () => {
		const barTime = 60_000;
		let resolveOldSnapshot: ((value: unknown[]) => void) | undefined;
		infoClient.candleSnapshot
			.mockImplementationOnce(
				() =>
					new Promise<unknown[]>((resolve) => {
						resolveOldSnapshot = resolve;
					}),
			)
			.mockResolvedValueOnce([snapshotCandle(barTime, 20, 1)]);
		let targetGeneration = 0;
		let target = { coin: "OLD", resolution: "60" as ResolutionString };
		const onHistoryError = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getHistoryTargetGeneration: () => targetGeneration,
			getHistoryTarget: () => target,
			getSymbolInfo: getListedSymbolInfo("OLD", "NEW"),
			onHistoryError,
			onHistorySuccess,
		});
		const oldSymbol = await resolveDatafeedSymbol(datafeed, "OLD");
		const newSymbol = await resolveDatafeedSymbol(datafeed, "NEW");
		vi.useFakeTimers();
		const oldResult = vi.fn();
		const oldError = vi.fn();
		const newResult = vi.fn();
		const newError = vi.fn();
		const periodParams = { countBack: 1, firstDataRequest: true, from: 60, to: 3_660 };

		datafeed.getBars(oldSymbol, "60" as ResolutionString, periodParams, oldResult, oldError);
		await vi.advanceTimersByTimeAsync(1);

		targetGeneration += 1;
		target = { coin: "NEW", resolution: "60" as ResolutionString };
		datafeed.getBars(newSymbol, "60" as ResolutionString, periodParams, newResult, newError);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(2);
		expect(oldResult).not.toHaveBeenCalled();
		expect(newResult).toHaveBeenCalledWith([chartBar(barTime, 20, 1)], { noData: false });
		expect(onHistorySuccess).toHaveBeenCalledExactlyOnceWith("NEW:1h", {
			requestId: 2,
			streamKey: "NEW:1h",
			targetGeneration: 1,
		});

		resolveOldSnapshot?.([snapshotCandle(barTime, 90, 7)]);
		await vi.advanceTimersByTimeAsync(1);

		expect(oldResult).toHaveBeenCalledExactlyOnceWith([chartBar(barTime, 90, 7)], { noData: false });
		expect(onHistorySuccess).toHaveBeenCalledTimes(1);
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(oldError).not.toHaveBeenCalled();
		expect(newError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("serves other markets and resolutions, such as a study's daily bars, and reports only the chart's own", async () => {
		const barTime = Date.UTC(2026, 7, 10);
		infoClient.candleSnapshot.mockImplementation(({ coin, interval }: { coin: string; interval: string }) =>
			interval === "4h"
				? Promise.reject(new Error("network down"))
				: Promise.resolve([snapshotCandle(barTime, coin === "OLD" ? 90 : 20, interval === "1d" ? 24 : 1)]),
		);
		const target = { coin: "NEW", resolution: "60" as ResolutionString };
		const onHistoryError = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getHistoryTargetGeneration: () => 1,
			getHistoryTarget: () => target,
			getSymbolInfo: getListedSymbolInfo("OLD", "NEW"),
			onHistoryError,
			onHistorySuccess,
		});
		const oldSymbol = await resolveDatafeedSymbol(datafeed, "OLD");
		const newSymbol = await resolveDatafeedSymbol(datafeed, "NEW");
		vi.useFakeTimers({ now: barTime });
		const oldMarketResult = vi.fn();
		const dailyResult = vi.fn();
		const failingResult = vi.fn();
		const chartResult = vi.fn();
		const onError = vi.fn();
		const periodParams = { countBack: 1, firstDataRequest: true, from: barTime / 1_000, to: barTime / 1_000 + 86_400 };

		datafeed.getBars(oldSymbol, "60" as ResolutionString, periodParams, oldMarketResult, onError);
		datafeed.getBars(newSymbol, "1D" as ResolutionString, periodParams, dailyResult, onError);
		datafeed.getBars(newSymbol, "240" as ResolutionString, periodParams, failingResult, onError);
		await vi.advanceTimersByTimeAsync(1);

		expect(oldMarketResult).toHaveBeenCalledExactlyOnceWith([chartBar(barTime, 90, 1)], { noData: false });
		expect(dailyResult).toHaveBeenCalledExactlyOnceWith([chartBar(barTime, 20, 24)], { noData: false });
		expect(onHistorySuccess).not.toHaveBeenCalled();
		expect(onHistoryError).not.toHaveBeenCalled();

		datafeed.getBars(newSymbol, "60" as ResolutionString, periodParams, chartResult, onError);
		await vi.advanceTimersByTimeAsync(1);

		expect(chartResult).toHaveBeenCalledExactlyOnceWith([chartBar(barTime, 20, 1)], { noData: false });
		expect(onHistorySuccess).toHaveBeenCalledExactlyOnceWith("NEW:1h", {
			requestId: 4,
			streamKey: "NEW:1h",
			targetGeneration: 1,
		});
		expect(failingResult).not.toHaveBeenCalled();
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(4);
		datafeed.destroy();
	});

	it.each(["1W", "1M"])(
		"serves the daily bars TradingView builds %s bars from, history and realtime",
		async (chartResolution) => {
			const dayStart = Date.UTC(2026, 0, 5);
			infoClient.candleSnapshot
				.mockResolvedValueOnce([snapshotCandle(dayStart, 20, 1)])
				.mockResolvedValueOnce([snapshotCandle(dayStart, 21, 1)]);
			let emitCandle: ((event: CandleWsEvent) => void) | undefined;
			subscriptionClient.candle.mockImplementationOnce((_params: unknown, listener: (event: CandleWsEvent) => void) => {
				emitCandle = listener;
				return Promise.resolve({ unsubscribe: subscriptionClient.unsubscribe });
			});
			const target = { coin: "WEEKLY", resolution: chartResolution as ResolutionString };
			const onHistorySuccess = vi.fn();
			const datafeed = createDatafeed({
				getHistoryTarget: () => target,
				onHistorySuccess,
				getSymbolInfo: (_symbolName, coin) =>
					coin === "WEEKLY"
						? { name: "WEEKLY-USDC", ticker: "WEEKLY", description: "WEEKLY-USDC", pricescale: 100 }
						: undefined,
			});
			const symbol = await resolveDatafeedSymbol(datafeed, "WEEKLY");
			vi.useFakeTimers();
			const periodParams = {
				countBack: 1,
				firstDataRequest: true,
				from: dayStart / 1_000,
				to: dayStart / 1_000 + 86_400,
			};
			const dailyResult = vi.fn();
			const hourlyResult = vi.fn();

			datafeed.getBars(symbol, "1D" as ResolutionString, periodParams, dailyResult, vi.fn());
			datafeed.getBars(symbol, "60" as ResolutionString, periodParams, hourlyResult, vi.fn());
			await vi.advanceTimersByTimeAsync(1);

			expect(infoClient.candleSnapshot.mock.calls.map(([params]) => params.interval)).toEqual(["1d", "1h"]);
			expect(dailyResult).toHaveBeenCalledWith([chartBar(dayStart, 20, 1)], { noData: false });
			expect(hourlyResult).toHaveBeenCalledWith([chartBar(dayStart, 21, 1)], { noData: false });
			expect(onHistorySuccess).toHaveBeenCalledExactlyOnceWith(
				"WEEKLY:1d",
				expect.objectContaining({ streamKey: "WEEKLY:1d" }),
			);

			const onTick = vi.fn();
			const onReset = vi.fn();
			datafeed.subscribeBars(symbol, "1D" as ResolutionString, onTick, "weekly-listener", onReset);
			datafeed.subscribeBars(symbol, "60" as ResolutionString, vi.fn(), "hourly-listener", vi.fn());
			await Promise.resolve();
			await Promise.resolve();

			expect(getCandleStore().getState().streams["WEEKLY:1d"]?.listeners.size).toBe(1);
			expect(getCandleStore().getState().streams["WEEKLY:1h"]?.listeners.size).toBe(1);
			emitCandle?.({
				T: dayStart + 86_399_999,
				c: "22",
				h: "23",
				i: "1d",
				l: "19",
				n: 2,
				o: "20",
				s: "WEEKLY",
				t: dayStart,
				v: "3",
			});
			expect(onTick).toHaveBeenCalledWith(expect.objectContaining({ time: dayStart, close: 22 }));

			infoClient.candleSnapshot.mockClear();
			infoClient.candleSnapshot
				.mockResolvedValueOnce([snapshotCandle(dayStart, 24, 9), snapshotCandle(dayStart + 86_400_000, 25, 1)])
				.mockResolvedValueOnce([snapshotCandle(dayStart, 21, 1)]);
			datafeed.handleConnectionLoss();
			await vi.advanceTimersByTimeAsync(0);
			expect(infoClient.candleSnapshot.mock.calls.map(([params]) => [params.interval, params.startTime])).toEqual([
				["1d", dayStart],
				["1h", dayStart],
			]);
			expect(onTick.mock.calls.slice(-2)).toEqual([
				[chartBar(dayStart, 24, 9)],
				[chartBar(dayStart + 86_400_000, 25, 1)],
			]);
			expect(onReset).not.toHaveBeenCalled();
			expect(datafeed.resetRealtimeCache("WEEKLY:1h")).toBe(false);
			expect(datafeed.resetRealtimeCache("WEEKLY:1d")).toBe(true);
			expect(onReset).toHaveBeenCalledOnce();

			datafeed.unsubscribeBars("weekly-listener");
			datafeed.unsubscribeBars("hourly-listener");
			await vi.advanceTimersByTimeAsync(5_000);
			datafeed.destroy();
		},
	);

	it("asks for daily bars for every daily, weekly and monthly spelling and leaves intraday ones alone", () => {
		for (const resolution of ["D", "1D", "W", "1W", "M", "1M"]) {
			expect(getDatafeedRequestResolution(resolution)).toBe("1D");
		}
		for (const resolution of ["1", "60", "240", "720"]) {
			expect(getDatafeedRequestResolution(resolution)).toBe(resolution);
		}
	});

	it("destroy cancels an inline rate-limit wait without dispatching a history callback", async () => {
		const nowMs = Date.UTC(2026, 5, 28);
		const rateLimitError = Object.assign(new Error("429 Too Many Requests"), {
			response: { status: 429, headers: { get: () => null } },
		});
		infoClient.candleSnapshot.mockRejectedValueOnce(rateLimitError).mockResolvedValueOnce([]);
		const onHistoryError = vi.fn();
		const onHistoryRateLimit = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "DESTROY-LIMITED"
					? {
							name: "DESTROY-LIMITED-USDC",
							ticker: "DESTROY-LIMITED",
							description: "DESTROY-LIMITED-USDC",
							pricescale: 100,
						}
					: undefined,
			onHistoryError,
			onHistoryRateLimit,
			onHistorySuccess,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "DESTROY-LIMITED");
		vi.useFakeTimers({ now: nowMs });
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);
		expect(onHistoryRateLimit).toHaveBeenCalledOnce();

		datafeed.destroy();
		await vi.advanceTimersByTimeAsync(CANDLE_GATE_BACKOFF_MS[0] + 25_000);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);
		expect(onHistoryError).not.toHaveBeenCalled();
		expect(onHistorySuccess).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("reports a non-rate-limited history failure to the recovery callback", async () => {
		const historyError = new Error("network down");
		infoClient.candleSnapshot.mockRejectedValueOnce(historyError);
		const onHistoryError = vi.fn();
		const onHistorySuccess = vi.fn();
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "RECOVERY"
					? { name: "RECOVERY-USDC", ticker: "RECOVERY", description: "RECOVERY-USDC", pricescale: 100 }
					: undefined,
			onHistoryError,
			onHistorySuccess,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "RECOVERY");
		vi.useFakeTimers();
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(onHistoryError).toHaveBeenCalledOnce();
		expect(onHistoryError).toHaveBeenCalledWith(historyError, "RECOVERY:1h", {
			requestId: 1,
			streamKey: "RECOVERY:1h",
			targetGeneration: 0,
		});
		expect(onHistorySuccess).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("hands TradingView neither the text nor the failure of a transport error", async () => {
		const transportError = Object.assign(
			new Error("503 Service Unavailable - <html><body>upstream connect error</body></html>"),
			{ name: "HttpRequestError", response: { status: 503 } },
		);
		infoClient.candleSnapshot.mockRejectedValueOnce(transportError);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "OUTAGE"
					? { name: "OUTAGE-USDC", ticker: "OUTAGE", description: "OUTAGE-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "OUTAGE");
		vi.useFakeTimers();
		const onResult = vi.fn();
		const onError = vi.fn();

		datafeed.getBars(
			symbol,
			"60" as ResolutionString,
			{ countBack: 1, firstDataRequest: true, from: 1, to: 2 },
			onResult,
			onError,
		);
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledOnce();
		expect(onError).not.toHaveBeenCalled();
		expect(onResult).not.toHaveBeenCalled();
		datafeed.destroy();
	});

	it("reports an unexpected symbol resolution failure in the active language without its internal message", async () => {
		const datafeed = createDatafeed({
			getSymbolInfo: () => {
				throw new Error("Cannot read properties of undefined (reading 'szDecimals')");
			},
		});

		await expect(resolveDatafeedSymbol(datafeed, "HYPE")).rejects.toBe("Chart data could not be loaded");
		i18n.loadAndActivate({
			locale: "zh",
			messages: { [messageId("Chart data could not be loaded")]: "图表数据无法加载" },
		});
		await expect(resolveDatafeedSymbol(datafeed, "HYPE")).rejects.toBe("图表数据无法加载");
	});

	it("joins concurrent identical history requests into one HTTP request", async () => {
		const fromSeconds = Date.UTC(2026, 5, 27) / 1000;
		const toSeconds = Date.UTC(2026, 5, 28) / 1000;
		const barTime = fromSeconds * 1000;
		let resolveSnapshot: ((value: unknown[]) => void) | undefined;
		infoClient.candleSnapshot.mockImplementationOnce(
			() =>
				new Promise<unknown[]>((resolve) => {
					resolveSnapshot = resolve;
				}),
		);
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) =>
				coin === "SHARED"
					? { name: "SHARED-USDC", ticker: "SHARED", description: "SHARED-USDC", pricescale: 100 }
					: undefined,
		});
		const symbol = await resolveDatafeedSymbol(datafeed, "SHARED");
		vi.useFakeTimers({ now: Date.UTC(2026, 5, 28) });
		const firstResult = vi.fn();
		const secondResult = vi.fn();
		const periodParams = { countBack: 1, firstDataRequest: true, from: fromSeconds, to: toSeconds };

		datafeed.getBars(symbol, "60" as ResolutionString, periodParams, firstResult, vi.fn());
		datafeed.getBars(symbol, "60" as ResolutionString, periodParams, secondResult, vi.fn());
		await vi.advanceTimersByTimeAsync(1);

		expect(infoClient.candleSnapshot).toHaveBeenCalledTimes(1);

		resolveSnapshot?.([
			{ T: barTime + 3_599_999, c: "20", h: "20", i: "1h", l: "20", n: 1, o: "20", s: "SHARED", t: barTime, v: "1" },
		]);
		await vi.advanceTimersByTimeAsync(1);

		expect(firstResult).toHaveBeenCalledTimes(1);
		expect(secondResult).toHaveBeenCalledTimes(1);
		expect(firstResult.mock.calls[0]?.[0]).not.toBe(secondResult.mock.calls[0]?.[0]);
		datafeed.destroy();
	});
});

describe("TradingView datafeed recovery", () => {
	type SnapshotRequest = {
		coin: string;
		interval: string;
		startTime: number;
		endTime: number;
		answer: (...candles: CandleWsEvent[]) => Promise<void>;
		fail: () => Promise<void>;
	};
	type Load = { onResult: ReturnType<typeof vi.fn>; onError: ReturnType<typeof vi.fn> };

	const minuteMs = 60_000;
	const start = Date.UTC(2026, 11, 1, 10);
	const firstLoad = { countBack: 1, firstDataRequest: true, from: start / 1_000, to: start / 1_000 + 60 };
	const olderLoad = { countBack: 1, firstDataRequest: false, from: start / 1_000 - 60, to: start / 1_000 };
	const requests: SnapshotRequest[] = [];
	const streams = new Map<string, { push: (candle: CandleWsEvent) => void; fail: (error: unknown) => void }>();
	const openDatafeeds: Array<ReturnType<typeof createDatafeed>> = [];
	let marketCount = 0;

	const minute = (index: number, close: number, volume: number) =>
		snapshotCandle(start + index * minuteMs, close, volume);
	const minuteBar = (index: number, close: number, volume: number) => chartBar(start + index * minuteMs, close, volume);
	const settle = () => vi.advanceTimersByTimeAsync(1);

	function createChart(options: Parameters<typeof createDatafeed>[0] = {}) {
		const callbacks = { onHistoryError: vi.fn(), onHistorySuccess: vi.fn(), onRealtimeReset: vi.fn() };
		const datafeed = createDatafeed({
			getSymbolInfo: (_symbolName, coin) => ({ name: coin, ticker: coin, description: coin, pricescale: 100 }),
			...callbacks,
			...options,
		});
		openDatafeeds.push(datafeed);
		return { datafeed, ...callbacks };
	}

	async function resolveMarket(datafeed: ReturnType<typeof createDatafeed>, coin: string) {
		const symbol = resolveDatafeedSymbol(datafeed, coin);
		await settle();
		return symbol;
	}

	function nextMarket(): string {
		marketCount += 1;
		return `RECOVER${marketCount}`;
	}

	function load(
		datafeed: ReturnType<typeof createDatafeed>,
		symbol: LibrarySymbolInfo,
		periodParams = firstLoad,
		resolution = "1",
	): Load {
		const onResult = vi.fn();
		const onError = vi.fn();
		datafeed.getBars(symbol, resolution as ResolutionString, periodParams, onResult, onError);
		return { onResult, onError };
	}

	function subscribe(
		datafeed: ReturnType<typeof createDatafeed>,
		symbol: LibrarySymbolInfo,
		listenerGuid = "main",
		resolution = "1",
	) {
		const bars: Bar[] = [];
		const onReset = vi.fn();
		const onTick = vi.fn((bar: Bar) => {
			const newest = bars.at(-1);
			if (newest && bar.time < newest.time) throw new Error("time order violation");
			if (newest?.time === bar.time) bars.pop();
			bars.push({ ...bar });
		});
		datafeed.subscribeBars(symbol, resolution as ResolutionString, onTick, listenerGuid, onReset);
		return { bars, onReset };
	}

	async function openEmptyMarket(datafeed: ReturnType<typeof createDatafeed>, coin: string, resolution = "1") {
		const symbol = await resolveMarket(datafeed, coin);
		const barSeconds = resolution === "1" ? 60 : 86_400;
		const from = Math.floor(start / 1_000 / barSeconds) * barSeconds;
		load(datafeed, symbol, { ...firstLoad, from, to: from + barSeconds }, resolution);
		for (const request of [0, 1]) await requests[request]?.answer();
		const view = subscribe(datafeed, symbol, "main", resolution);
		await settle();
		return view;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		resetCandleGates();
		requests.length = 0;
		streams.clear();
		vi.useFakeTimers({ now: start });
		infoClient.candleSnapshot.mockReset().mockImplementation(
			(params: { coin: string; interval: string; startTime: number; endTime: number }) =>
				new Promise((resolve, reject) => {
					requests.push({
						...params,
						answer: async (...candles) => {
							resolve(candles.filter((candle) => candle.t >= params.startTime && candle.t <= params.endTime));
							await settle();
						},
						fail: async () => {
							reject(new Error("network down"));
							await settle();
						},
					});
				}),
		);
		subscriptionClient.candle
			.mockReset()
			.mockImplementation(
				(
					{ coin, interval }: { coin: string; interval: string },
					push: (candle: CandleWsEvent) => void,
					options: { onError: (error: unknown) => void },
				) => {
					streams.set(`${coin}:${interval}`, { push, fail: options.onError });
					return Promise.resolve({ unsubscribe: subscriptionClient.unsubscribe });
				},
			);
		subscriptionClient.unsubscribe.mockResolvedValue(undefined);
	});

	afterEach(async () => {
		for (const datafeed of openDatafeeds.splice(0)) datafeed.destroy();
		await vi.advanceTimersByTimeAsync(5_000);
		expect(vi.getTimerCount()).toBe(0);
		vi.useRealTimers();
	});

	it("shows the final values of a bar that closed while its history was loading", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		const history = load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars, onReset } = subscribe(datafeed, symbol);
		await settle();

		streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));
		expect(bars).toEqual([]);
		expect(requests).toHaveLength(2);
		expect(requests[1]).toMatchObject({ coin, interval: "1m", startTime: start });
		await requests[1]?.answer(minute(0, 109, 8), minute(1, 110, 1));

		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1)], { noData: false });
		expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 1)]);
		streams.get(`${coin}:1m`)?.push(minute(2, 120, 1));
		expect(bars.at(-1)).toEqual(minuteBar(2, 120, 1));
		expect(requests).toHaveLength(2);
		expect(onReset).not.toHaveBeenCalled();
	});

	it("repairs the shown bars after a reconnect without reloading the chart", async () => {
		const coin = nextMarket();
		const { datafeed, onRealtimeReset } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars, onReset } = subscribe(datafeed, symbol);
		await settle();
		streams.get(`${coin}:1m`)?.push(minute(0, 102, 2));

		datafeed.handleConnectionLoss();
		expect(requests).toHaveLength(2);
		streams.get(`${coin}:1m`)?.push(minute(3, 130, 1));
		await requests[1]?.answer(minute(0, 109, 8), minute(1, 110, 7), minute(2, 120, 6), minute(3, 130, 1));

		expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 7), minuteBar(2, 120, 6), minuteBar(3, 130, 1)]);
		expect(requests).toHaveLength(2);
		expect(onReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).not.toHaveBeenCalled();
	});

	it.each(["stays in the foreground", "goes to the background before the second one"])(
		"repairs with a fresh request when a reconnect follows another during its repair and the page %s",
		async (page) => {
			const coin = nextMarket();
			let canRequest = true;
			const { datafeed } = createChart({ canRequest: () => canRequest });
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await requests[0]?.answer(minute(0, 101, 1));
			const { bars } = subscribe(datafeed, symbol);
			await settle();
			datafeed.handleConnectionLoss();
			expect(requests).toHaveLength(2);
			streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));

			canRequest = page === "stays in the foreground";
			datafeed.handleConnectionLoss();
			if (!canRequest) await requests[1]?.answer(minute(0, 105, 4));
			canRequest = true;
			datafeed.resume();
			expect(requests).toHaveLength(3);
			if (page === "stays in the foreground") await requests[1]?.answer(minute(0, 105, 4));
			await requests[2]?.answer(minute(0, 109, 8), minute(1, 110, 1));

			expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 1)]);
			expect(requests).toHaveLength(3);
		},
	);

	it("fills a market without history in place after a reconnect, because its first trades may be missing", async () => {
		const coin = nextMarket();
		const { datafeed, onRealtimeReset } = createChart();
		const { bars, onReset } = await openEmptyMarket(datafeed, coin);

		datafeed.handleConnectionLoss();
		expect(requests).toHaveLength(3);
		expect(requests[2]?.startTime).toBe(0);
		await requests[2]?.answer(minute(0, 101, 1), minute(1, 110, 1));

		expect(bars).toEqual([minuteBar(0, 101, 1), minuteBar(1, 110, 1)]);
		expect(onReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(minuteMs);
		expect(requests).toHaveLength(3);
	});

	it.each(["had its first trade", "still has no trade"])(
		"asks once more when an empty chart reloads in the same candle and the market %s",
		async (outcome) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			const day = Date.UTC(2026, 11, 1);
			const daily = { ...firstLoad, from: day / 1_000 - 9 * 86_400, to: day / 1_000 + 86_400 };
			const first = load(datafeed, symbol, daily, "1D");
			await requests[0]?.answer();
			await requests[1]?.answer();
			expect(first.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });

			await vi.advanceTimersByTimeAsync(minuteMs);
			const reloaded = load(datafeed, symbol, daily, "1D");
			expect(requests).toHaveLength(3);
			expect(requests[2]).toMatchObject({ startTime: day - 9 * 86_400_000, endTime: day + 86_400_000 });
			const candles = outcome === "had its first trade" ? [snapshotCandle(day, 101, 1)] : [];
			await requests[2]?.answer(...candles);
			await requests[3]?.answer();

			const bars = candles.length > 0 ? [chartBar(day, 101, 1)] : [];
			expect(reloaded.onResult).toHaveBeenCalledExactlyOnceWith(bars, { noData: bars.length === 0 });
			for (let times = 0; times < 2; times += 1) {
				const older = load(datafeed, symbol, { ...olderLoad, from: daily.from - 86_400, to: daily.from }, "1D");
				for (const request of [3, 4]) await requests[request]?.answer();
				await settle();
				expect(older.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
				expect(requests).toHaveLength(bars.length > 0 ? 5 : 4);
			}
		},
	);

	it("asks once, without a reload, when a market without any candle is opened ten minutes after its load", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		const history = load(datafeed, symbol);
		await requests[0]?.answer();
		await requests[1]?.answer();
		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });

		await vi.advanceTimersByTimeAsync(10 * minuteMs);
		const { onReset } = subscribe(datafeed, symbol);
		expect(requests).toHaveLength(3);
		await requests[2]?.answer();
		await vi.advanceTimersByTimeAsync(10 * minuteMs);

		expect(onReset).not.toHaveBeenCalled();
		expect(requests).toHaveLength(3);
	});

	it("settles a market without any candle that took fourteen seconds to load, and shows its first trades", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await vi.advanceTimersByTimeAsync(7_000);
		await requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(7_000);
		await requests[1]?.answer();
		const { bars, onReset } = subscribe(datafeed, symbol);
		await settle();
		await requests[2]?.answer();
		await vi.advanceTimersByTimeAsync(minuteMs);
		expect(requests).toHaveLength(3);

		streams.get(`${coin}:1m`)?.push(minute(0, 101, 1));
		await requests[3]?.answer(minute(0, 101, 1));
		streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));
		await vi.advanceTimersByTimeAsync(minuteMs);

		expect(bars).toEqual([minuteBar(0, 101, 1), minuteBar(1, 110, 1)]);
		expect(onReset).not.toHaveBeenCalled();
		expect(requests).toHaveLength(4);
	});

	it.each(
		(["1m", "1d"] as const).flatMap((interval) => [-4_000, 0, 4_000].map((aheadMs) => [interval, aheadMs] as const)),
	)(
		"finds the first %s candle that traded before the stream was live, on a device %i ms ahead of the exchange",
		async (interval, aheadMs) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const [resolution, barMs] = interval === "1m" ? ["1", minuteMs] : ["1D", 86_400_000];
			const first = Math.floor(start / barMs) * barMs;
			const candles = [101, 110, 120].map((close, index) => snapshotCandle(first + index * barMs, close, 1));
			const shown = [101, 110, 120].map((close, index) => chartBar(first + index * barMs, close, 1));
			const push = (index: number) => streams.get(`${coin}:${interval}`)?.push(candles[index] as CandleWsEvent);

			vi.setSystemTime(first + barMs - 3_000 + aheadMs);
			const { bars, onReset } = await openEmptyMarket(datafeed, coin, resolution);
			await vi.advanceTimersByTimeAsync(4_000);
			push(1);
			await requests[2]?.answer(...candles.slice(0, 2));
			expect(bars).toEqual(shown.slice(0, 2));
			push(2);
			await vi.advanceTimersByTimeAsync(minuteMs / 2);

			expect(bars).toEqual(shown);
			expect(onReset).not.toHaveBeenCalled();
			expect(requests).toHaveLength(3);
		},
	);

	it.each(
		(["1m", "1d"] as const).flatMap((interval) =>
			(["an empty market reopens", "an empty market reconnects", "a quiet market reconnects"] as const).flatMap(
				(when) => [-4_000, 0, 4_000].map((aheadMs) => [interval, when, aheadMs] as const),
			),
		),
	)(
		"shows the %s candle that opened on a boundary of 5,000 candles when %s, on a device %i ms ahead",
		async (interval, when, aheadMs) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const [resolution, barMs] = interval === "1m" ? ["1", minuteMs] : ["1D", 86_400_000];
			const windowMs = 5_000 * barMs;
			const opensAt = Math.ceil(start / windowMs) * windowMs;
			const candles = [snapshotCandle(opensAt, 110, 1)];
			const shown = [chartBar(opensAt, 110, 1)];
			if (when === "a quiet market reconnects") {
				candles.unshift(snapshotCandle(opensAt - windowMs, 101, 1));
				shown.unshift(chartBar(opensAt - windowMs, 101, 1));
			}
			const symbol = await resolveMarket(datafeed, coin);
			const show = () => subscribe(datafeed, symbol, "main", resolution);

			vi.setSystemTime(opensAt - 20_000 + aheadMs);
			const range = { ...firstLoad, from: (opensAt - barMs) / 1_000, to: opensAt / 1_000 };
			load(datafeed, symbol, range, resolution);
			for (const request of [0, 1]) await requests[request]?.answer(...candles.slice(0, -1));
			let view = when === "an empty market reopens" ? undefined : show();
			await settle();
			expect(requests).toHaveLength(2);
			vi.setSystemTime(opensAt + 2_500 + aheadMs);
			if (view) datafeed.handleConnectionLoss();
			view ??= show();
			await requests[2]?.answer(...candles);
			await vi.advanceTimersByTimeAsync(2 * minuteMs);

			expect(view.bars).toEqual(shown);
			expect(view.onReset).not.toHaveBeenCalled();
			expect(requests).toHaveLength(3);
		},
	);

	it("still asks for the candle that was open when a device ahead of the exchange found no history", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		vi.setSystemTime(start + minuteMs + 1_000);
		const range = { ...firstLoad, from: start / 1_000, to: start / 1_000 + 120 };
		load(datafeed, symbol, range);
		await requests[0]?.answer();
		await requests[1]?.answer();

		const newest = load(datafeed, symbol, { ...range, from: range.from + 60, to: range.to + 60 });
		await requests[2]?.answer(minute(1, 110, 1));
		expect(newest.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(1, 110, 1)], { noData: false });
		const older = load(datafeed, symbol, { ...olderLoad, from: range.from, to: range.from + 60 });
		await requests[3]?.answer(minute(0, 101, 1));
		await settle();

		expect(older.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1)], { noData: false });
	});

	it.each(["1m", "1d"])(
		"keeps the chart and slows its requests while the snapshot of a first %s candle lags behind the stream",
		async (interval) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const [resolution, barMs] = interval === "1m" ? ["1", minuteMs] : ["1D", 86_400_000];
			const first = Math.floor(start / barMs) * barMs;
			vi.setSystemTime(first - 4_000 + 500);
			const { bars, onReset } = await openEmptyMarket(datafeed, coin, resolution);
			const answers = [4, 7, 12, 20].map((volume) => snapshotCandle(first, 101, volume));
			for (const [index, candle] of answers.entries()) {
				for (let frame = 0; frame < 5; frame += 1) streams.get(`${coin}:${interval}`)?.push(candle);
				await requests[2 + index]?.answer(...(index === 3 ? [candle] : []));
				await vi.advanceTimersByTimeAsync(1_000 * 2 ** index);
				expect(onReset).not.toHaveBeenCalled();
				expect(requests).toHaveLength(Math.min(3 + index + 1, 6));
			}

			expect(bars).toEqual([chartBar(first, 101, 20)]);
		},
	);

	it.each([-720, -10, 0, 10, 720])(
		"shows every recent candle without a reload once a frame arrives on a device %i minutes ahead of the exchange",
		async (aheadMinutes) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			const candles = Array.from({ length: 1_500 }, (_, index) => minute(index - 1_499, 101, 1));
			vi.setSystemTime(start + 1_000 + aheadMinutes * minuteMs);
			const to = Math.floor(Date.now() / 1_000) + 60;
			const history = load(datafeed, symbol, { countBack: 300, firstDataRequest: true, from: to - 300 * 60, to });
			for (const request of requests) await request.answer(...candles);
			const shown = new Map<number, Bar>();
			for (const bar of history.onResult.mock.calls[0]?.[0] ?? []) shown.set(bar.time, bar);
			const sent = requests.length;
			const { bars, onReset } = subscribe(datafeed, symbol);
			await settle();

			for (const candle of [minute(0, 102, 2), minute(1, 110, 1)]) {
				streams.get(`${coin}:1m`)?.push(candle);
				for (const request of requests.slice(sent)) await request.answer(...candles.slice(0, -1), candle);
			}
			await vi.advanceTimersByTimeAsync(5 * minuteMs);

			for (const bar of bars) shown.set(bar.time, bar);
			const expected = [...candles.slice(0, -1).map(({ t }) => chartBar(t, 101, 1)), minuteBar(0, 102, 2)];
			expect([...shown.values()]).toEqual([...expected.slice(1 - shown.size), minuteBar(1, 110, 1)]);
			expect(shown.size).toBeGreaterThanOrEqual(290);
			expect(onReset).not.toHaveBeenCalled();
			expect(requests).toHaveLength(aheadMinutes < 0 ? sent + 1 : sent);
		},
	);

	it.each(["stays wrong", "is corrected"])(
		"shows a market that traded after an empty load on a device nine hours ahead whose clock %s",
		async (clock) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			const openAt = async (deviceMs: number, ...candles: CandleWsEvent[]) => {
				vi.setSystemTime(deviceMs);
				const to = deviceMs / 1_000 + 60;
				const sent = requests.length;
				const history = load(datafeed, symbol, { countBack: 300, firstDataRequest: true, from: to - 300 * 60, to });
				for (const request of [0, 1]) await requests[sent + request]?.answer(...candles);
				await settle();
				return history;
			};
			const empty = await openAt(start + 540 * minuteMs);
			expect(empty.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
			const candles = Array.from({ length: 30 }, (_, index) => minute(index + 1, 101, 1));
			const history = await openAt(start + (clock === "stays wrong" ? 575 : 35) * minuteMs, ...candles);

			const shown = candles.map(({ t }) => chartBar(t, 101, 1));
			expect(history.onResult).toHaveBeenCalledExactlyOnceWith(shown, { noData: false });
		},
	);

	it("fills two charts of markets without history that hear of a later candle at the same time", async () => {
		const coin = nextMarket();
		const charts = [];
		for (const { datafeed } of [createChart(), createChart()]) {
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await settle();
			charts.push({ datafeed, symbol });
		}
		for (const request of requests) await request.answer();
		const views = charts.map(({ datafeed, symbol }) => subscribe(datafeed, symbol));
		await settle();
		const loads = requests.length;

		streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));
		streams.get(`${coin}:1m`)?.push(minute(1, 111, 2));
		for (const request of requests.slice(loads)) await request.answer(minute(0, 101, 1), minute(1, 110, 1));
		await vi.advanceTimersByTimeAsync(minuteMs);

		expect(requests.slice(loads).map((request) => request.startTime)).toEqual([0, 0]);
		for (const { bars, onReset } of views) {
			expect(bars).toEqual([minuteBar(0, 101, 1), minuteBar(1, 111, 2)]);
			expect(onReset).not.toHaveBeenCalled();
		}
	});

	it("sends and shows nothing for a market without history after its chart is destroyed mid-request", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const { bars, onReset } = await openEmptyMarket(datafeed, coin);
		const stream = streams.get(`${coin}:1m`);
		stream?.push(minute(1, 110, 1));
		expect(requests).toHaveLength(3);

		datafeed.destroy();
		await requests[2]?.answer(minute(0, 101, 1), minute(1, 110, 1));
		stream?.push(minute(2, 120, 1));
		await vi.advanceTimersByTimeAsync(minuteMs);

		expect(bars).toEqual([]);
		expect(onReset).not.toHaveBeenCalled();
		expect(requests).toHaveLength(3);
	});

	it("repairs a chart whose recent candles loaded slowly and came back empty before the older ones", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		const history = load(datafeed, symbol);
		await vi.advanceTimersByTimeAsync(7_000);
		await requests[0]?.answer();
		expect(requests[1]).toMatchObject({ startTime: 0, endTime: start });
		await requests[1]?.answer(minute(-300, 101, 1));
		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(-300, 101, 1)], { noData: false });
		const { bars } = subscribe(datafeed, symbol);

		expect(requests).toHaveLength(3);
		expect(requests[2]).toMatchObject({ startTime: start - 300 * minuteMs });
		await requests[2]?.answer(minute(-300, 101, 1), minute(0, 110, 1));

		expect(bars).toEqual([minuteBar(-300, 101, 1), minuteBar(0, 110, 1)]);
		datafeed.resume();
		await vi.advanceTimersByTimeAsync(minuteMs);
		expect(requests).toHaveLength(3);
	});

	it.each([
		["stays open", 7_000, 2],
		["is closed first", 7_000, 2],
		["stays open", 4_000, 1],
	])(
		"dates candles shared with an earlier chart that %s by their own request, %i ms later",
		async (earlier, ageMs, sent) => {
			const coin = nextMarket();
			const { datafeed: earlierDatafeed } = createChart();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			load(earlierDatafeed, await resolveMarket(earlierDatafeed, coin));
			await vi.advanceTimersByTimeAsync(ageMs);
			if (earlier === "is closed first") earlierDatafeed.destroy();
			const history = load(datafeed, symbol);
			expect(requests).toHaveLength(1);
			await requests[0]?.answer(minute(0, 101, 1));
			expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1)], { noData: false });
			const { bars } = subscribe(datafeed, symbol);

			expect(requests).toHaveLength(sent);
			await requests[1]?.answer(minute(0, 109, 8));
			expect(bars).toEqual(sent === 2 ? [minuteBar(0, 109, 8)] : []);
		},
	);

	it("shares the request of an earlier chart although the clock moves on while the range is prepared", async () => {
		const coin = nextMarket();
		const { datafeed: earlierDatafeed } = createChart();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(earlierDatafeed, await resolveMarket(earlierDatafeed, coin));
		let now = Date.now();
		const clock = vi.spyOn(Date, "now").mockImplementation(() => {
			now += 1;
			return now;
		});
		const history = load(datafeed, symbol);
		clock.mockRestore();
		await requests[0]?.answer(minute(0, 101, 1));

		expect(requests).toHaveLength(1);
		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1)], { noData: false });
	});

	it("reloads a series of another market without resetting the chart on screen", async () => {
		const [coin, otherCoin] = [nextMarket(), nextMarket()];
		const { datafeed, onRealtimeReset } = createChart({
			getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }),
		});
		const otherSymbol = await resolveMarket(datafeed, otherCoin);
		load(datafeed, otherSymbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const other = subscribe(datafeed, otherSymbol);
		await settle();

		vi.setSystemTime(start + 500 * minuteMs);
		datafeed.handleConnectionLoss();
		await requests[1]?.answer(...Array.from({ length: 501 }, (_, index) => minute(index, 101, 9)));

		expect(other.onReset).toHaveBeenCalledOnce();
		expect(onRealtimeReset).not.toHaveBeenCalled();
	});

	it("parks a rate-limited load instead of sending it once the page no longer allows requests", async () => {
		const coin = nextMarket();
		let canRequest = true;
		const { datafeed, onHistoryError } = createChart({ canRequest: () => canRequest });
		const symbol = await resolveMarket(datafeed, coin);
		infoClient.candleSnapshot.mockRejectedValueOnce(
			Object.assign(new Error("429 Too Many Requests"), { response: { status: 429, headers: { get: () => "10" } } }),
		);
		const history = load(datafeed, symbol);
		await settle();
		canRequest = false;
		await vi.advanceTimersByTimeAsync(20_000);
		expect(requests).toHaveLength(0);
		expect(onHistoryError).toHaveBeenCalledOnce();

		canRequest = true;
		expect(datafeed.resume()).toBe(true);
		await requests[0]?.answer(minute(0, 101, 1));

		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1)], { noData: false });
		expect(history.onError).not.toHaveBeenCalled();
		expect(requests).toHaveLength(1);
	});

	it("sends no repair request while requests are not allowed and exactly one afterwards", async () => {
		const coin = nextMarket();
		let canRequest = true;
		const { datafeed } = createChart({ canRequest: () => canRequest });
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars } = subscribe(datafeed, symbol);
		await settle();

		canRequest = false;
		datafeed.handleConnectionLoss();
		streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));
		expect(datafeed.resume()).toBe(false);
		await vi.advanceTimersByTimeAsync(10 * minuteMs);
		expect(requests).toHaveLength(1);

		canRequest = true;
		datafeed.resume();
		datafeed.resume();
		expect(requests).toHaveLength(2);
		await requests[1]?.answer(minute(0, 109, 8), minute(1, 110, 1));
		expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 1)]);
	});

	it("reloads only the series that missed more than 500 bars", async () => {
		const coin = nextMarket();
		const { datafeed, onRealtimeReset } = createChart({
			getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }),
		});
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const daily = load(datafeed, symbol, { ...firstLoad, countBack: 1, to: firstLoad.to + 86_400 }, "1D");
		await requests[1]?.answer(minute(0, 101, 1));
		expect(daily.onResult).toHaveBeenCalledOnce();
		const chart = subscribe(datafeed, symbol);
		const study = subscribe(datafeed, symbol, "study", "1D");
		await settle();

		vi.setSystemTime(start + 500 * minuteMs);
		datafeed.handleConnectionLoss();
		expect(requests.slice(2).map((request) => request.interval)).toEqual(["1m", "1d"]);
		await requests[2]?.answer(...Array.from({ length: 501 }, (_, index) => minute(index, 101, 9)));
		await requests[3]?.answer(minute(0, 109, 9));

		expect(chart.onReset).toHaveBeenCalledOnce();
		expect(chart.bars).toEqual([]);
		expect(onRealtimeReset).toHaveBeenCalledOnce();
		expect(study.onReset).not.toHaveBeenCalled();
		expect(study.bars).toEqual([minuteBar(0, 109, 9)]);
	});

	it("finds the first trade after a pause longer than one candle window with one request", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars } = subscribe(datafeed, symbol);
		await settle();

		await vi.advanceTimersByTimeAsync(7_000 * minuteMs);
		streams.get(`${coin}:1m`)?.push(minute(7_000, 110, 1));
		await requests[1]?.answer(minute(0, 101, 1), minute(7_000, 110, 1));
		await vi.advanceTimersByTimeAsync(minuteMs);

		expect(bars).toEqual([minuteBar(0, 101, 1), minuteBar(7_000, 110, 1)]);
		expect(requests).toHaveLength(2);
	});

	it("shows the stream of a market without any history", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		const history = load(datafeed, symbol);
		await requests[0]?.answer();
		await requests[1]?.answer();
		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		const { bars } = subscribe(datafeed, symbol);
		await settle();

		streams.get(`${coin}:1m`)?.push(minute(0, 101, 1));
		await requests[2]?.answer(minute(0, 101, 1));
		expect(bars).toEqual([minuteBar(0, 101, 1)]);
		datafeed.handleConnectionLoss();
		await requests[3]?.answer(minute(0, 109, 8), minute(1, 110, 1));

		expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 1)]);
		expect(requests).toHaveLength(4);
	});

	it("does not confirm a returning chart with a frame from before a reconnect", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		subscribe(datafeed, symbol);
		await settle();
		streams.get(`${coin}:1m`)?.push(minute(0, 103, 3));
		datafeed.unsubscribeBars("main");
		expect(getCandleStore().getState().streams[`${coin}:1m`]?.listeners.size).toBe(0);

		datafeed.handleConnectionLoss();
		expect(getCandleStore().getState().streams[`${coin}:1m`]?.lastBar).toBeUndefined();
		load(datafeed, symbol);
		await requests[1]?.answer(minute(0, 103, 3));
		const { bars } = subscribe(datafeed, symbol);
		await settle();
		streams.get(`${coin}:1m`)?.push(minute(1, 110, 1));

		expect(bars).toEqual([]);
		await requests[2]?.answer(minute(0, 109, 8), minute(1, 110, 1));
		expect(bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 110, 1)]);
		expect(subscriptionClient.candle).toHaveBeenCalledTimes(1);
	});

	it("repairs from the bars of the latest first load, not from one the library never subscribed to", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));

		load(datafeed, symbol, { ...firstLoad, to: firstLoad.to + 300 });
		await requests[1]?.answer(minute(0, 109, 8), minute(5, 150, 1));
		const { bars } = subscribe(datafeed, symbol);
		await settle();
		streams.get(`${coin}:1m`)?.push(minute(6, 160, 1));

		expect(requests[2]).toMatchObject({ startTime: start + 5 * minuteMs });
		await requests[2]?.answer(minute(5, 159, 9), minute(6, 160, 1));
		expect(bars).toEqual([minuteBar(5, 159, 9), minuteBar(6, 160, 1)]);
	});

	it("keeps one series per datafeed on a shared stream", async () => {
		const coin = nextMarket();
		const older = createChart();
		const newer = createChart();
		const olderSymbol = await resolveMarket(older.datafeed, coin);
		const newerSymbol = await resolveMarket(newer.datafeed, coin);
		load(older.datafeed, olderSymbol);
		await requests[0]?.answer(minute(0, 101, 1));
		load(newer.datafeed, newerSymbol, { ...firstLoad, to: firstLoad.to + 60 });
		await requests[1]?.answer(minute(0, 109, 8), minute(1, 110, 1));
		const olderStream = subscribe(older.datafeed, olderSymbol);
		const newerStream = subscribe(newer.datafeed, newerSymbol);
		await settle();

		streams.get(`${coin}:1m`)?.push(minute(1, 111, 2));
		expect(newerStream.bars).toEqual([minuteBar(1, 111, 2)]);
		expect(olderStream.bars).toEqual([]);
		expect(requests).toHaveLength(3);
		await requests[2]?.answer(minute(0, 109, 8), minute(1, 111, 2));

		expect(olderStream.bars).toEqual([minuteBar(0, 109, 8), minuteBar(1, 111, 2)]);
		expect(newerStream.bars).toEqual([minuteBar(1, 111, 2)]);
		expect(subscriptionClient.candle).toHaveBeenCalledTimes(1);

		older.datafeed.destroy();
		streams.get(`${coin}:1m`)?.push(minute(2, 120, 1));
		expect(newerStream.bars.at(-1)).toEqual(minuteBar(2, 120, 1));
		expect(olderStream.bars.at(-1)).toEqual(minuteBar(1, 111, 2));
	});

	it("parks a failed first load without an error and re-sends it once", async () => {
		const coin = nextMarket();
		let canRequest = true;
		const { datafeed, onHistoryError, onHistorySuccess } = createChart({ canRequest: () => canRequest });
		const symbol = await resolveMarket(datafeed, coin);
		const history = load(datafeed, symbol);
		await requests[0]?.fail();

		expect(history.onError).not.toHaveBeenCalled();
		expect(history.onResult).not.toHaveBeenCalled();
		expect(onHistoryError).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(minuteMs);
		expect(requests).toHaveLength(1);

		canRequest = false;
		expect(datafeed.resume()).toBe(false);
		expect(requests).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(179 * minuteMs);
		canRequest = true;
		expect(datafeed.resume()).toBe(true);
		expect(datafeed.resume()).toBe(false);
		expect(requests).toHaveLength(2);
		const sentLaterMs = (requests[1]?.endTime ?? 0) - (requests[0]?.endTime ?? 0);
		expect(sentLaterMs).toBeGreaterThanOrEqual(180 * minuteMs);
		expect(sentLaterMs).toBeLessThan(181 * minuteMs);
		await requests[1]?.answer(minute(0, 101, 1), minute(180, 120, 1));

		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 101, 1), minuteBar(180, 120, 1)], {
			noData: false,
		});
		subscribe(datafeed, symbol);
		await settle();
		expect(requests).toHaveLength(2);
		expect(history.onError).not.toHaveBeenCalled();
		expect(onHistorySuccess).toHaveBeenCalledOnce();
	});

	it.each([
		["first", "the market on screen"],
		["first", "a market that was just left"],
		["older", "the market on screen"],
	])(
		"answers a failed %s load of %s with no bars while the chart is not ready, and loads the series again once it is subscribed to",
		async (range, shown) => {
			const coin = nextMarket();
			const isOnScreen = shown === "the market on screen";
			let target = coin;
			let isChartReady = false;
			const { datafeed, onHistoryError, onRealtimeReset } = createChart({
				isChartReady: () => isChartReady,
				getHistoryTarget: () => ({ coin: target, resolution: "1" as ResolutionString }),
			});
			const symbol = await resolveMarket(datafeed, coin);
			if (range === "older") {
				load(datafeed, symbol);
				await requests[0]?.answer(minute(0, 101, 1));
			}
			const history = load(datafeed, symbol, range === "first" ? firstLoad : olderLoad);
			if (!isOnScreen) target = "OTHER";
			await requests.at(-1)?.fail();

			expect(history.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
			expect(history.onError).not.toHaveBeenCalled();
			expect(onHistoryError).not.toHaveBeenCalled();
			expect(datafeed.resume()).toBe(false);
			const sent = requests.length;
			const { onReset } = subscribe(datafeed, symbol);
			expect(onReset).not.toHaveBeenCalled();
			await settle();
			expect(onReset).toHaveBeenCalledOnce();
			expect(onRealtimeReset).toHaveBeenCalledTimes(isOnScreen ? 1 : 0);

			isChartReady = true;
			datafeed.unsubscribeBars("main");
			const reloaded = load(datafeed, symbol);
			await requests[sent]?.answer(minute(0, 102, 2));
			expect(reloaded.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 102, 2)], { noData: false });
			const view = subscribe(datafeed, symbol);
			await vi.advanceTimersByTimeAsync(minuteMs);
			expect(view.onReset).not.toHaveBeenCalled();
			expect(requests).toHaveLength(sent + 1);
		},
	);

	it.each(
		[
			["before its request", 0],
			["while its first request is open", 2],
			["while its second request is open", 3],
		].flatMap(([moment, sent]) => [
			[moment, "market", sent],
			[moment, "interval", sent],
		]) as [string, string, number][],
	)(
		"answers a load that %s is left for another %s at once while the chart is not ready",
		async (moment, choice, sent) => {
			const coin = nextMarket();
			const built = { coin, resolution: "1" as ResolutionString };
			const picked = choice === "market" ? { ...built, coin: "OTHER" } : { coin, resolution: "15" as ResolutionString };
			let target = built;
			let generation = 1;
			let canRequest = true;
			const { datafeed, onHistoryError, onRealtimeReset } = createChart({
				canRequest: () => canRequest,
				isChartReady: () => false,
				getHistoryTarget: () => target,
				getHistoryTargetGeneration: () => generation,
			});
			const pick = () => {
				target = picked;
				generation = 2;
			};
			const symbol = await resolveMarket(datafeed, coin);
			if (moment === "before its request") pick();
			const history = load(datafeed, symbol);
			const daily = load(datafeed, symbol, { ...firstLoad, to: firstLoad.to + 86_400 }, "1D");
			if (moment === "while its second request is open") await requests[0]?.answer();
			await settle();
			expect(history.onResult).toHaveBeenCalledTimes(moment === "before its request" ? 1 : 0);

			pick();
			canRequest = false;
			datafeed.resume();
			datafeed.resume();
			await settle();
			for (const request of requests) await request.answer(minute(0, 101, 1));
			await vi.advanceTimersByTimeAsync(minuteMs);

			for (const { onResult, onError } of [history, daily]) {
				expect(onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
				expect(onError).not.toHaveBeenCalled();
			}
			expect(onHistoryError).not.toHaveBeenCalled();
			expect(requests).toHaveLength(sent);
			const { onReset } = subscribe(datafeed, symbol);
			await settle();
			expect(onReset).not.toHaveBeenCalled();
			canRequest = true;
			datafeed.resume();
			datafeed.resume();
			expect(onReset).toHaveBeenCalledOnce();
			expect(onRealtimeReset).toHaveBeenCalledTimes(choice === "market" ? 0 : 1);
		},
	);

	it("answers the failed older load of a series the library has before the chart is ready, and loads the series again once", async () => {
		const coin = nextMarket();
		let isChartReady = false;
		const { datafeed, onHistoryError, onRealtimeReset } = createChart({
			isChartReady: () => isChartReady,
			getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }),
		});
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { onReset } = subscribe(datafeed, symbol);
		const older = load(datafeed, symbol, olderLoad);
		await requests[1]?.fail();

		expect(older.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		expect(older.onError).not.toHaveBeenCalled();
		expect(onHistoryError).not.toHaveBeenCalled();
		isChartReady = true;
		expect(datafeed.resume()).toBe(false);
		expect(datafeed.resume()).toBe(false);
		expect(onReset).toHaveBeenCalledOnce();
		expect(onRealtimeReset).toHaveBeenCalledOnce();
		expect(requests).toHaveLength(2);
	});

	// The reload of a slow device ends one minute after its own present, and the market does not trade again.
	it.each([2, 20, 720])(
		"adds the candles a reload cannot reach on a device %i minutes slow without waiting for a trade",
		async (minutesSlow) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await requests[0]?.answer(minute(0, 101, 1));
			const view = subscribe(datafeed, symbol);
			const newest = 5_001;
			vi.setSystemTime(start + (newest - minutesSlow) * minuteMs);
			datafeed.handleConnectionLoss();
			await requests[1]?.answer(...Array.from({ length: 5_000 }, (_, index) => minute(index + 2, 102, 2)));
			expect(view.onReset).toHaveBeenCalledOnce();
			expect(view.bars).toEqual([]);

			datafeed.unsubscribeBars("main");
			const lastReached = newest - minutesSlow;
			const to = start / 1_000 + lastReached * 60 + 60;
			const history = load(datafeed, symbol, { ...firstLoad, from: to - 60, to });
			await requests[2]?.answer(minute(lastReached, 102, 2));
			expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(lastReached, 102, 2)], { noData: false });
			const reloaded = subscribe(datafeed, symbol);
			expect(requests[3]).toMatchObject({ startTime: start + lastReached * minuteMs });
			await requests[3]?.answer(
				...Array.from({ length: minutesSlow + 1 }, (_, index) => minute(lastReached + index, 102, 2)),
			);
			await vi.advanceTimersByTimeAsync(minuteMs);

			expect(reloaded.bars).toEqual(
				Array.from({ length: minutesSlow + 1 }, (_, index) => minuteBar(lastReached + index, 102, 2)),
			);
			expect(reloaded.onReset).not.toHaveBeenCalled();
			expect(requests).toHaveLength(4);
		},
	);

	it.each(["before", "after"])(
		"adds the candles a slow device missed when the repair of an earlier visit answers %s the chart is open again",
		async (order) => {
			const coin = nextMarket();
			const { datafeed } = createChart();
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await requests[0]?.answer(minute(0, 101, 1));
			subscribe(datafeed, symbol);
			vi.setSystemTime(start + minuteMs);
			datafeed.handleConnectionLoss();
			datafeed.unsubscribeBars("main");
			const candles = Array.from({ length: 21 }, (_, index) => minute(index + 1, 102 + index, 2));
			const answerEarlierVisit = () => requests[1]?.answer(minute(0, 101, 1), ...candles);
			if (order === "before") await answerEarlierVisit();

			const to = start / 1_000 + 120;
			load(datafeed, symbol, { ...firstLoad, from: to - 60, to });
			await requests[2]?.answer(minute(1, 102, 2));
			const view = subscribe(datafeed, symbol);
			if (order === "after") await answerEarlierVisit();
			expect(requests[3]).toMatchObject({ startTime: start + minuteMs });
			await requests[3]?.answer(...candles);
			await vi.advanceTimersByTimeAsync(minuteMs);

			expect(view.bars).toEqual(candles.map((_, index) => minuteBar(index + 1, 102 + index, 2)));
			expect(requests).toHaveLength(4);
		},
	);

	it("holds one parked first load per market, however often it is opened and fails", async () => {
		const coins = Array.from({ length: 20 }, nextMarket);
		let shown = "OTHER";
		const { datafeed } = createChart({
			getHistoryTarget: () => ({ coin: shown, resolution: "1" as ResolutionString }),
		});
		for (const coin of [...coins, ...coins, ...coins]) {
			load(datafeed, await resolveMarket(datafeed, coin));
			await requests.at(-1)?.fail();
		}
		expect(requests).toHaveLength(60);
		expect(datafeed.resume()).toBe(false);

		for (const coin of coins) {
			shown = coin;
			expect(datafeed.resume()).toBe(true);
		}
		expect(requests.slice(60).map(({ coin }) => coin)).toEqual(coins);
		datafeed.destroy();
		expect(datafeed.resume()).toBe(false);
		expect(requests).toHaveLength(80);
	});

	it("ends a failed older load of the market on screen as the start of its history", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart({ getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }) });
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars } = subscribe(datafeed, symbol);
		await settle();
		const older = load(datafeed, symbol, olderLoad);
		await requests[1]?.fail();
		expect(older.onError).not.toHaveBeenCalled();
		expect(older.onResult).not.toHaveBeenCalled();

		expect(datafeed.giveUpHistory()).toBe(false);
		expect(older.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: true });
		expect(datafeed.giveUpHistory()).toBe(false);
		expect(datafeed.resume()).toBe(false);
		await settle();

		expect(older.onResult).toHaveBeenCalledOnce();
		expect(older.onError).not.toHaveBeenCalled();
		expect(requests).toHaveLength(2);
		streams.get(`${coin}:1m`)?.push(minute(0, 102, 2));
		expect(bars).toEqual([minuteBar(0, 102, 2)]);
	});

	it("keeps another market's parked older load apart from the missing first load on screen", async () => {
		const [coin, otherCoin] = [nextMarket(), nextMarket()];
		let target = { coin: otherCoin, resolution: "1" as ResolutionString };
		const { datafeed } = createChart({ getHistoryTarget: () => target });
		const symbol = await resolveMarket(datafeed, coin);
		const otherSymbol = await resolveMarket(datafeed, otherCoin);
		load(datafeed, otherSymbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const otherOlder = load(datafeed, otherSymbol, olderLoad);
		await requests[1]?.fail();
		target = { coin, resolution: "1" as ResolutionString };
		const history = load(datafeed, symbol);
		await requests[2]?.fail();

		expect(datafeed.giveUpHistory()).toBe(true);
		expect(otherOlder.onResult).not.toHaveBeenCalled();
		expect(history.onResult).not.toHaveBeenCalled();
		expect(history.onError).not.toHaveBeenCalled();

		expect(datafeed.resume()).toBe(true);
		expect(requests.slice(3).map((request) => request.coin)).toEqual([coin]);
		await requests[3]?.answer(minute(0, 50, 1));
		expect(history.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(0, 50, 1)], { noData: false });
		expect(datafeed.giveUpHistory()).toBe(false);
		expect(otherOlder.onResult).not.toHaveBeenCalled();

		target = { coin: otherCoin, resolution: "1" as ResolutionString };
		expect(datafeed.resume()).toBe(true);
		await requests[4]?.answer(minute(-1, 99, 9));
		expect(otherOlder.onResult).toHaveBeenCalledExactlyOnceWith([minuteBar(-1, 99, 9)], { noData: false });
	});

	it("does not count a study's missing daily load as the chart's own", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart({ getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }) });
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const daily = load(datafeed, symbol, firstLoad, "1D");
		await requests[1]?.fail();

		expect(datafeed.giveUpHistory()).toBe(false);
		expect(daily.onResult).not.toHaveBeenCalled();
		expect(daily.onError).not.toHaveBeenCalled();
		expect(datafeed.resume()).toBe(true);
		expect(requests[2]).toMatchObject({ coin, interval: "1d" });
	});

	it.each(["first", "older"])(
		"asks again every five seconds for a study's failed %s daily load, which holds back the chart's own history",
		async (range) => {
			const coin = nextMarket();
			const state = { canRequest: true, market: coin };
			const { datafeed, onHistoryError } = createChart({
				canRequest: () => state.canRequest,
				getHistoryTarget: () => ({ coin: state.market, resolution: "1" as ResolutionString }),
			});
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await requests[0]?.answer(minute(0, 101, 1));
			const daily = load(datafeed, symbol, range === "first" ? firstLoad : olderLoad, "1D");
			await requests[1]?.fail();
			await vi.advanceTimersByTimeAsync(4_900);
			expect(requests).toHaveLength(2);
			await vi.advanceTimersByTimeAsync(100);
			expect(requests).toHaveLength(3);
			await requests[2]?.fail();

			state.canRequest = false;
			await vi.advanceTimersByTimeAsync(minuteMs);
			state.canRequest = true;
			expect(requests).toHaveLength(3);
			expect(datafeed.resume()).toBe(true);
			await requests[3]?.fail();
			state.market = "OTHER";
			await vi.advanceTimersByTimeAsync(minuteMs);
			state.market = coin;
			expect(requests).toHaveLength(4);
			expect(datafeed.resume()).toBe(true);
			await requests[4]?.answer(snapshotCandle(Date.UTC(2026, 11, 1), 101, 1));
			await vi.advanceTimersByTimeAsync(minuteMs);

			expect(daily.onResult).toHaveBeenCalledOnce();
			expect(daily.onError).not.toHaveBeenCalled();
			expect(onHistoryError).not.toHaveBeenCalled();
			expect(requests).toHaveLength(5);
		},
	);

	it("asks once every five seconds for a study's failed load however often the page returns", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart({ getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }) });
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		load(datafeed, symbol, firstLoad, "1D");
		await requests[1]?.fail();
		for (let returned = 0; returned < 6; returned += 1) {
			await vi.advanceTimersByTimeAsync(700);
			expect(datafeed.resume()).toBe(true);
			await requests.at(-1)?.fail();
		}
		const sent = requests.length;
		for (let second = 0; second < 60; second += 1) {
			const seen = requests.length;
			await vi.advanceTimersByTimeAsync(1_000);
			for (const request of requests.slice(seen)) await request.fail();
		}

		expect(requests.length - sent).toBe(12);
	});

	it("does not mark a series the library emptied as complete when its older load is given up", async () => {
		const coin = nextMarket();
		const { datafeed } = createChart({ getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }) });
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		subscribe(datafeed, symbol);
		const older = load(datafeed, symbol, olderLoad);
		await requests[1]?.fail();
		datafeed.unsubscribeBars("main");

		expect(datafeed.giveUpHistory()).toBe(false);
		expect(older.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: false });
	});

	it.each(["nothing", "older candles"])(
		"answers the older load of a series the library emptied with no bars and not as complete when it finds %s",
		async (found) => {
			const coin = nextMarket();
			const { datafeed } = createChart({ getHistoryTarget: () => ({ coin, resolution: "1" as ResolutionString }) });
			const symbol = await resolveMarket(datafeed, coin);
			load(datafeed, symbol);
			await requests[0]?.answer(minute(0, 101, 1));
			subscribe(datafeed, symbol);
			const older = load(datafeed, symbol, olderLoad);
			await requests[1]?.fail();
			datafeed.unsubscribeBars("main");

			datafeed.resume();
			await requests[2]?.answer(...(found === "nothing" ? [] : [minute(-1, 99, 9)]));
			await requests[3]?.answer();
			expect(older.onResult).toHaveBeenCalledExactlyOnceWith([], { noData: false });
		},
	);

	it("drops a repair that answers after destroy", async () => {
		const coin = nextMarket();
		const { datafeed, onRealtimeReset } = createChart();
		const symbol = await resolveMarket(datafeed, coin);
		load(datafeed, symbol);
		await requests[0]?.answer(minute(0, 101, 1));
		const { bars, onReset } = subscribe(datafeed, symbol);
		await settle();
		datafeed.handleConnectionLoss();

		datafeed.destroy();
		await requests[1]?.answer(minute(1, 110, 1));
		await vi.advanceTimersByTimeAsync(minuteMs);

		expect(bars).toEqual([]);
		expect(onReset).not.toHaveBeenCalled();
		expect(onRealtimeReset).not.toHaveBeenCalled();
		expect(requests).toHaveLength(2);
	});
});

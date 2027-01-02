import { t } from "@lingui/core/macro";
import type { AllMidsResponse, MetaResponse } from "@nktkas/hyperliquid";
import { CHART_HISTORY_REQUEST_TIMEOUT_MS } from "@/config/time";
import { candleSnapshotToBar, filterAndSortBars } from "@/lib/chart/candle";
import { CandleRateLimitError, requestCandleSnapshot } from "@/lib/chart/candle-gate";
import { type CandleSeries, createCandleSeries } from "@/lib/chart/candle-series";
import { type ChartPriceFormat, getChartPriceFormat } from "@/lib/chart/price-format";
import {
	type CandleInterval,
	getDatafeedRequestResolution,
	resolutionToBarMs,
	resolutionToInterval,
} from "@/lib/chart/resolution";
import { getCandleStore, streamKey } from "@/lib/chart/store";
import {
	coinFromSymbolName,
	isChartDisplaySymbolName,
	normalizeChartSymbolKey,
	symbolFromCoin,
} from "@/lib/chart/symbol";
import { getInfoClient } from "@/lib/hyperliquid";
import type {
	Bar,
	DatafeedConfiguration,
	DatafeedErrorCallback,
	HistoryCallback,
	IBasicDataFeed,
	LibrarySymbolInfo,
	OnReadyCallback,
	PeriodParams,
	ResolutionString,
	ResolveCallback,
	SearchSymbolsCallback,
	SubscribeBarsCallback,
} from "@/types/charting_library";
import {
	ALL_MIDS_TTL_MS,
	CHART_DATAFEED_CONFIG,
	EXCHANGE,
	SESSION_24X7,
	SUPPORTED_RESOLUTIONS,
	TIMEZONE,
} from "./constants";

let metaCache: { value: MetaResponse; fetchedAt: number } | undefined;
let metaPromise: Promise<MetaResponse> | undefined;

async function getMeta(): Promise<MetaResponse> {
	if (metaCache) return metaCache.value;
	if (metaPromise) return metaPromise;

	metaPromise = getInfoClient()
		.meta()
		.then((meta) => {
			metaCache = { value: meta, fetchedAt: Date.now() };
			return meta;
		})
		.finally(() => {
			metaPromise = undefined;
		});

	return metaPromise;
}

const allMidsCache = new Map<string, { value: AllMidsResponse; fetchedAt: number }>();
const allMidsPromise = new Map<string, Promise<AllMidsResponse>>();
const HYPERLIQUID_MAX_CANDLES = 5_000;
// Asks for everything up to the newest candle: a device behind the exchange cannot name its time.
const NEWEST_CANDLE_END_MS = Date.UTC(2100, 0);
const CHART_HISTORY_INLINE_RATE_LIMIT_TIMEOUT_MS = 25_000;
const INDICATOR_HISTORY_RETRY_MS = 5_000;
let datafeedInstanceCount = 0;

export interface HistoryRequestIdentity {
	requestId: number;
	streamKey: string;
	targetGeneration: number;
}

type ActiveHistoryRequest = {
	reject: (reason: unknown) => void;
	timeoutId: ReturnType<typeof setTimeout> | null;
};

type HistoryRequestContext = {
	activeRequests: Set<ActiveHistoryRequest>;
	isDestroyed: () => boolean;
};

type FetchBarsResult = {
	bars: Bar[];
	rawCount: number;
	sentAt: number;
};

function createHistoryTimeoutError(): Error {
	const error = new Error("Chart history request timed out");
	error.name = "TimeoutError";
	return error;
}

function createDatafeedDestroyedError(): Error {
	const error = new Error("Chart datafeed destroyed");
	error.name = "AbortError";
	return error;
}

function createHistoryTargetLeftError(): Error {
	const error = new Error("Chart market or interval left");
	error.name = "AbortError";
	return error;
}

function cloneBar(bar: Bar): Bar {
	return { ...bar };
}

function cloneBars(bars: Bar[]): Bar[] {
	return bars.map(cloneBar);
}

function getDexForCoin(coin: string): string | undefined {
	const separatorIdx = coin.indexOf(":");
	if (separatorIdx <= 0) return undefined;
	return coin.slice(0, separatorIdx);
}

async function getAllMids(dex?: string): Promise<AllMidsResponse> {
	const cacheKey = dex ?? "";
	const now = Date.now();
	const cached = allMidsCache.get(cacheKey);
	if (cached && now - cached.fetchedAt < ALL_MIDS_TTL_MS) return cached.value;

	const pending = allMidsPromise.get(cacheKey);
	if (pending) return pending;

	const request = getInfoClient()
		.allMids(dex ? { dex } : undefined)
		.then((mids) => {
			allMidsCache.set(cacheKey, { value: mids, fetchedAt: Date.now() });
			return mids;
		})
		.finally(() => {
			allMidsPromise.delete(cacheKey);
		});

	allMidsPromise.set(cacheKey, request);
	return request;
}

async function findListedPerp(coin: string): Promise<MetaResponse["universe"][number] | undefined> {
	// Structured spot and HIP-3 symbols must be resolved from the application's market metadata.
	// Their shape alone does not prove that Hyperliquid accepts the coin.
	if (coin.startsWith("@") || coin.includes(":")) return undefined;

	try {
		const meta = await getMeta();
		return meta.universe.find((asset) => asset.name === coin && !(asset.isDelisted ?? false));
	} catch {
		return undefined;
	}
}

async function isKnownCoin(coin: string): Promise<boolean> {
	return (await findListedPerp(coin)) !== undefined;
}

async function inferPerpPriceFormat(coin: string): Promise<ChartPriceFormat> {
	const [asset, mids] = await Promise.all([
		findListedPerp(coin),
		getAllMids(getDexForCoin(coin)).catch(() => undefined),
	]);
	return getChartPriceFormat(asset?.szDecimals, "perp", mids?.[coin]);
}

function cacheKey(symbol: LibrarySymbolInfo, resolution: ResolutionString): string {
	return `${symbol.ticker ?? symbol.name}:${resolution as string}`;
}

async function fetchBars(
	coin: string,
	interval: CandleInterval,
	fromMs: number,
	toMs: number,
	requestContext: HistoryRequestContext,
	timeoutMs = CHART_HISTORY_REQUEST_TIMEOUT_MS,
	canJoin = true,
): Promise<FetchBarsResult> {
	if (requestContext.isDestroyed()) throw createDatafeedDestroyedError();
	if (timeoutMs <= 0) throw createHistoryTimeoutError();

	const activeRequest: ActiveHistoryRequest = {
		reject: () => undefined,
		timeoutId: null,
	};
	const cancellation = new Promise<never>((_resolve, reject) => {
		activeRequest.reject = reject;
	});
	requestContext.activeRequests.add(activeRequest);
	activeRequest.timeoutId = setTimeout(() => {
		activeRequest.reject(createHistoryTimeoutError());
	}, timeoutMs);

	try {
		const request = requestCandleSnapshot({ coin, interval, startTime: fromMs, endTime: toMs }, canJoin);
		const { candles, sentAt } = await Promise.race([request, cancellation]);
		return {
			bars: filterAndSortBars(candles.map(candleSnapshotToBar), fromMs, toMs),
			rawCount: candles.length,
			sentAt,
		};
	} finally {
		if (activeRequest.timeoutId !== null) clearTimeout(activeRequest.timeoutId);
		activeRequest.timeoutId = null;
		requestContext.activeRequests.delete(activeRequest);
	}
}

async function waitForHistoryRetry(waitMs: number, requestContext: HistoryRequestContext): Promise<void> {
	if (requestContext.isDestroyed()) throw createDatafeedDestroyedError();
	if (waitMs <= 0) return;

	await new Promise<void>((resolve, reject) => {
		const activeRequest: ActiveHistoryRequest = {
			reject,
			timeoutId: null,
		};
		requestContext.activeRequests.add(activeRequest);
		activeRequest.timeoutId = setTimeout(() => {
			activeRequest.timeoutId = null;
			requestContext.activeRequests.delete(activeRequest);
			resolve();
		}, waitMs);
	});
}

function clampCountBack(periodParams: PeriodParams): number {
	return Math.min(HYPERLIQUID_MAX_CANDLES, Math.max(1, Math.floor(periodParams.countBack) || 1));
}

function getHistoryRequestFromMs(fromMs: number, toMs: number, barMs: number, countBack: number): number {
	return Math.max(0, Math.min(fromMs, toMs - countBack * barMs));
}

function selectHistoryBars(bars: Bar[], fromMs: number, countBack: number): Bar[] {
	const requestedRangeBars = bars.filter((bar) => bar.time >= fromMs);
	if (requestedRangeBars.length >= countBack) return requestedRangeBars;
	return bars.length > countBack ? bars.slice(-countBack) : bars;
}

const configuration: DatafeedConfiguration = {
	exchanges: [{ value: EXCHANGE, name: EXCHANGE, desc: EXCHANGE }],
	supported_resolutions: SUPPORTED_RESOLUTIONS,
	supports_marks: false,
	supports_time: false,
	supports_timescale_marks: false,
};

interface DatafeedOptions {
	canRequest?: () => boolean;
	isChartReady?: () => boolean;
	getHistoryTargetGeneration?: () => number;
	getHistoryTarget?: () => { coin: string; resolution: ResolutionString };
	isKnownCoin?: (coin: string) => boolean | undefined;
	getSymbolInfo?: (
		symbolName: string,
		coin: string,
	) =>
		| {
				name: string;
				ticker: string;
				description?: string;
				pricescale?: number;
				variable_tick_size?: string;
		  }
		| undefined;
	onRealtimeReset?: () => void;
	onHistoryError?: (error: unknown, historyStreamKey?: string, identity?: HistoryRequestIdentity) => void;
	onHistoryRateLimit?: (
		error: CandleRateLimitError,
		historyStreamKey: string,
		identity: HistoryRequestIdentity,
	) => void;
	onHistorySuccess?: (historyStreamKey?: string, identity?: HistoryRequestIdentity) => void;
}

type ActiveRealtimeSubscription = {
	streamKey: string;
	storeListenerId: string;
	seriesKey: string;
	series: CandleSeries;
	coin: string;
	resolution: ResolutionString;
	onResetCache: () => void;
};

export interface ChartDatafeed extends IBasicDataFeed {
	destroy(): void;
	handleConnectionLoss(): void;
	resume(): boolean;
	giveUpHistory(): boolean;
	resetRealtimeCache(historyStreamKey?: string): boolean;
}

export function createDatafeed(options: DatafeedOptions = {}): ChartDatafeed {
	const store = getCandleStore();
	datafeedInstanceCount += 1;
	const listenerNamespace = `datafeed-${datafeedInstanceCount}`;
	const realtimeSubscriptions = new Map<string, ActiveRealtimeSubscription>();
	const resolvedCoinBySymbol = new Map<string, string>();
	const activeHistoryRequests = new Set<ActiveHistoryRequest>();
	const pendingCallbacks = new Set<ReturnType<typeof setTimeout>>();
	const exhaustedHistoryByStream = new Map<string, number>();
	const seriesByKey = new Map<string, CandleSeries>();
	const seenByKey = new Map<string, { time: number }>();
	const parkedHistoryRequests = new Map<
		() => void,
		{ coin: string; resolution: ResolutionString; skip?: () => void }
	>();
	const canRequest = options.canRequest ?? (() => true);
	const isChartReady = options.isChartReady ?? (() => true);
	let destroyed = false;
	let nextHistoryRequestId = 0;
	const historyRequestContext: HistoryRequestContext = {
		activeRequests: activeHistoryRequests,
		isDestroyed: () => destroyed,
	};
	const resolveAsync = (callback: () => void, delayMs = 0) => {
		if (destroyed) return;
		const timeoutId = setTimeout(() => {
			pendingCallbacks.delete(timeoutId);
			if (!destroyed) callback();
		}, delayMs);
		pendingCallbacks.add(timeoutId);
	};
	const getHistoryTargetGeneration = () => options.getHistoryTargetGeneration?.() ?? 0;
	const isTargetMarket = (coin: string) => {
		const target = options.getHistoryTarget?.();
		return !target || normalizeChartSymbolKey(coin) === normalizeChartSymbolKey(target.coin);
	};
	// Until its first load is answered the chart keeps the market and the interval it was built with.
	const builtTargetGeneration = getHistoryTargetGeneration();
	const isHoldingChartBack = () => !isChartReady() && getHistoryTargetGeneration() !== builtTargetGeneration;
	const matchesHistoryTarget = (coin: string, resolution: ResolutionString) => {
		const target = options.getHistoryTarget?.();
		return (
			isTargetMarket(coin) &&
			(!target || String(resolution) === getDatafeedRequestResolution(String(target.resolution)))
		);
	};
	const rememberResolvedCoin = (rawSymbolName: string, symbolInfo: LibrarySymbolInfo) => {
		const apiTicker = symbolInfo.ticker;
		if (!apiTicker) return;

		for (const symbolName of [
			rawSymbolName,
			symbolInfo.name,
			apiTicker,
			`${EXCHANGE}:${symbolInfo.name}`,
			`${EXCHANGE}:${apiTicker}`,
		]) {
			resolvedCoinBySymbol.set(normalizeChartSymbolKey(symbolName), apiTicker);
		}
	};
	const coinFromLibrarySymbol = (symbol: LibrarySymbolInfo): string | undefined => {
		for (const symbolName of [symbol.ticker, symbol.name]) {
			if (!symbolName) continue;
			const coin = resolvedCoinBySymbol.get(normalizeChartSymbolKey(symbolName));
			if (coin) return coin;
		}
		return undefined;
	};

	const getSeries = (key: string, coin: string, interval: CandleInterval): CandleSeries => {
		let series = seriesByKey.get(key);
		if (!series) {
			const seen = seenByKey.get(key) ?? { time: 0 };
			seenByKey.set(key, seen);
			series = createCandleSeries({
				canRequest,
				seen,
				fetchFrom: async (time) =>
					(await fetchBars(coin, interval, time, NEWEST_CANDLE_END_MS, historyRequestContext, undefined, false)).bars,
			});
			seriesByKey.set(key, series);
		}
		return series;
	};

	const datafeed: ChartDatafeed = {
		destroy: () => {
			if (destroyed) return;
			destroyed = true;

			for (const timeoutId of pendingCallbacks) clearTimeout(timeoutId);
			pendingCallbacks.clear();

			const destroyedError = createDatafeedDestroyedError();
			for (const request of activeHistoryRequests) {
				if (request.timeoutId !== null) clearTimeout(request.timeoutId);
				request.timeoutId = null;
				request.reject(destroyedError);
			}
			activeHistoryRequests.clear();

			for (const subscription of realtimeSubscriptions.values()) {
				subscription.series.close();
				store.getState().unsubscribe(subscription.streamKey, subscription.storeListenerId);
			}
			realtimeSubscriptions.clear();
			seriesByKey.clear();
			parkedHistoryRequests.clear();
			resolvedCoinBySymbol.clear();
			exhaustedHistoryByStream.clear();
		},

		handleConnectionLoss: () => {
			for (const key of Object.keys(store.getState().streams)) store.getState().invalidateStream(key);
			for (const series of seriesByKey.values()) series.interrupt();
		},

		resume: () => {
			if (isHoldingChartBack()) {
				for (const request of activeHistoryRequests) request.reject(createHistoryTargetLeftError());
			}
			if (!canRequest()) return false;
			for (const series of seriesByKey.values()) series.resume();
			let didRetry = false;
			for (const [retry, { coin }] of [...parkedHistoryRequests]) {
				if (!isTargetMarket(coin)) continue;
				parkedHistoryRequests.delete(retry);
				retry();
				didRetry = true;
			}
			return didRetry;
		},

		giveUpHistory: () => {
			let isFirstLoadMissing = false;
			for (const [retry, { coin, resolution, skip }] of [...parkedHistoryRequests]) {
				if (!isTargetMarket(coin)) continue;
				if (skip) {
					parkedHistoryRequests.delete(retry);
					skip();
				} else if (matchesHistoryTarget(coin, resolution)) {
					isFirstLoadMissing = true;
				}
			}
			return isFirstLoadMissing;
		},

		resetRealtimeCache: (historyStreamKey) => {
			if (destroyed) return false;
			let didReset = false;
			for (const subscription of [...realtimeSubscriptions.values()]) {
				if (!matchesHistoryTarget(subscription.coin, subscription.resolution)) continue;
				if (historyStreamKey && subscription.streamKey !== historyStreamKey) continue;
				try {
					subscription.onResetCache();
					didReset = true;
				} catch {}
			}
			if (!didReset) return false;
			options.onRealtimeReset?.();
			return true;
		},

		onReady: (callback: OnReadyCallback) => {
			resolveAsync(() => callback(configuration));
		},

		searchSymbols: (_userInput: string, _exchange: string, _symbolType: string, onResult: SearchSymbolsCallback) => {
			resolveAsync(() => onResult([]));
		},

		resolveSymbol: (symbolName: string, onResolve: ResolveCallback, onError: DatafeedErrorCallback, extension) => {
			if (destroyed) return;
			void extension;

			void (async () => {
				const rawSymbolName = symbolName.trim();
				const coin = coinFromSymbolName(symbolName);
				const resolvedSymbol = options.getSymbolInfo?.(rawSymbolName, coin);
				if (!resolvedSymbol && isChartDisplaySymbolName(rawSymbolName)) {
					resolveAsync(() => onError(t`Unknown symbol: ${symbolName}`));
					return;
				}
				const displayName = resolvedSymbol?.name ?? symbolFromCoin(coin);
				const apiTicker = resolvedSymbol?.ticker ?? coin;

				const knownByCaller = resolvedSymbol ? true : options.isKnownCoin?.(apiTicker);
				const knownCoin = knownByCaller ?? (await isKnownCoin(apiTicker));
				if (!knownCoin) {
					resolveAsync(() => onError(t`Unknown symbol: ${symbolName}`));
					return;
				}

				const priceFormat: ChartPriceFormat =
					resolvedSymbol?.pricescale === undefined
						? await inferPerpPriceFormat(apiTicker)
						: { pricescale: resolvedSymbol.pricescale, variable_tick_size: resolvedSymbol.variable_tick_size };
				if (destroyed) return;

				const symbolInfo: LibrarySymbolInfo = {
					name: displayName,
					ticker: apiTicker,
					description: resolvedSymbol?.description ?? displayName,
					type: CHART_DATAFEED_CONFIG.SYMBOL_TYPE,
					session: SESSION_24X7,
					timezone: TIMEZONE,
					exchange: EXCHANGE,
					listed_exchange: EXCHANGE,
					format: CHART_DATAFEED_CONFIG.FORMAT,
					pricescale: priceFormat.pricescale,
					...(priceFormat.variable_tick_size ? { variable_tick_size: priceFormat.variable_tick_size } : {}),
					minmov: CHART_DATAFEED_CONFIG.MIN_MOVEMENT,
					has_intraday: true,
					intraday_multipliers: ["1", "3", "5", "15", "30", "60", "120", "240", "480", "720"],
					has_daily: true,
					daily_multipliers: ["1"],
					has_weekly_and_monthly: false,
					supported_resolutions: SUPPORTED_RESOLUTIONS,
					volume_precision: CHART_DATAFEED_CONFIG.VOLUME_PRECISION,
					data_status: CHART_DATAFEED_CONFIG.DATA_STATUS,
				};

				rememberResolvedCoin(rawSymbolName, symbolInfo);
				resolveAsync(() => onResolve(symbolInfo));
			})().catch(() => {
				resolveAsync(() => onError(t`Chart data could not be loaded`));
			});
		},

		getBars: (
			symbolInfo: LibrarySymbolInfo,
			resolution: ResolutionString,
			periodParams: PeriodParams,
			onResult: HistoryCallback,
			onError: DatafeedErrorCallback,
		) => {
			if (destroyed) return;
			const interval = resolutionToInterval(resolution);
			const barMs = resolutionToBarMs(resolution);
			if (!interval || !barMs) {
				resolveAsync(() => onError(t`Unsupported resolution: ${String(resolution)}`));
				return;
			}
			const coin = coinFromLibrarySymbol(symbolInfo);
			if (!coin) {
				resolveAsync(() => onError(t`Unknown symbol: ${symbolInfo.ticker ?? symbolInfo.name}`));
				return;
			}

			const historyStreamKey = streamKey(coin, interval);
			const seriesKey = cacheKey(symbolInfo, resolution);
			if (periodParams.firstDataRequest) seriesByKey.delete(seriesKey);
			const series = getSeries(seriesKey, coin, interval);
			// The library empties a series it has left or reloads, and asks for it again only once this request is answered.
			// Older bars would then stand as the newest ones, and "no data" would mark the empty series as complete.
			const isEmptied = () => !periodParams.firstDataRequest && seriesByKey.get(seriesKey) !== series;
			const calledAt = Date.now();
			nextHistoryRequestId += 1;
			const requestId = nextHistoryRequestId;
			const report = (callback: (identity: HistoryRequestIdentity) => void) => {
				if (!matchesHistoryTarget(coin, resolution)) return;
				try {
					callback({ requestId, streamKey: historyStreamKey, targetGeneration: getHistoryTargetGeneration() });
				} catch {}
			};

			const load = async (): Promise<{ bars: Bar[]; noData: boolean; sentAt: number }> => {
				if (isHoldingChartBack()) throw createHistoryTargetLeftError();
				const fromMs = Math.max(0, Math.floor(periodParams.from * 1000));
				// A first load ends at the present, which has moved on when a parked one is sent again. In whole seconds, as in
				// the library's range, so that two charts that ask for the same range at once share one request.
				const elapsedMs = periodParams.firstDataRequest ? Math.floor((Date.now() - calledAt) / 1_000) * 1_000 : 0;
				const toMs = Math.max(0, Math.floor(periodParams.to * 1000)) + elapsedMs;
				// A first load always asks: a market may have traded since, and its range follows the device clock.
				const emptyUntilMs = periodParams.firstDataRequest ? 0 : (exhaustedHistoryByStream.get(historyStreamKey) ?? 0);
				if (toMs <= fromMs) return { bars: [], noData: false, sentAt: 0 };
				if (toMs <= emptyUntilMs) return { bars: [], noData: true, sentAt: 0 };

				const countBack = clampCountBack(periodParams);
				const requestFromMs = getHistoryRequestFromMs(fromMs, toMs, barMs, countBack);
				let rateLimitDeadline: number | null = null;
				const fetchHistorySnapshot = async (startTime: number, endTime: number) => {
					for (;;) {
						const timeoutMs =
							rateLimitDeadline === null
								? CHART_HISTORY_REQUEST_TIMEOUT_MS
								: Math.min(CHART_HISTORY_REQUEST_TIMEOUT_MS, rateLimitDeadline - Date.now());
						try {
							return await fetchBars(coin, interval, startTime, endTime, historyRequestContext, timeoutMs);
						} catch (error) {
							if (!(error instanceof CandleRateLimitError)) throw error;
							rateLimitDeadline ??= Date.now() + CHART_HISTORY_INLINE_RATE_LIMIT_TIMEOUT_MS;
							report((identity) => options.onHistoryRateLimit?.(error, historyStreamKey, identity));
							if (error.retryAt >= rateLimitDeadline || !matchesHistoryTarget(coin, resolution)) throw error;
							await waitForHistoryRetry(Math.min(error.retryAt, rateLimitDeadline) - Date.now(), historyRequestContext);
							if (!matchesHistoryTarget(coin, resolution) || !canRequest()) throw error;
						}
					}
				};
				// Older candles say nothing about the newest ones, so the age of a load is that of its newest range.
				let { bars, rawCount, sentAt } = await fetchHistorySnapshot(requestFromMs, toMs);
				if (rawCount === 0 && requestFromMs > emptyUntilMs) {
					({ bars, rawCount } = await fetchHistorySnapshot(0, requestFromMs));
				}
				if (rawCount === 0) exhaustedHistoryByStream.set(historyStreamKey, toMs);
				else if (periodParams.firstDataRequest) exhaustedHistoryByStream.delete(historyStreamKey);
				return { bars: selectHistoryBars(bars, fromMs, countBack), noData: rawCount === 0, sentAt };
			};

			const run = () => {
				load().then(
					({ bars, noData, sentAt }) => {
						resolveAsync(() => {
							report((identity) => options.onHistorySuccess?.(historyStreamKey, identity));
							if (isEmptied()) {
								onResult([], { noData: false });
								return;
							}
							const lastBar = bars.at(-1);
							if (lastBar || periodParams.firstDataRequest) series.load(lastBar && { ...lastBar }, sentAt);
							onResult(cloneBars(bars), { noData });
						});
					},
					(error: unknown) => {
						if (destroyed) return;
						// Until its first load is answered the chart is not ready: it keeps the studies and drawings it was given to
						// itself and takes no other market. So it gets an empty answer, and the series loads again once it is used.
						const skip = () => onResult([], { noData: !isEmptied() });
						if (!isChartReady()) {
							series.reloadOnceOpen();
							resolveAsync(skip);
							return;
						}
						const parked = { coin, resolution, skip: periodParams.firstDataRequest ? undefined : skip };
						parkedHistoryRequests.set(run, parked);
						report((identity) => options.onHistoryError?.(error, historyStreamKey, identity));
						if (matchesHistoryTarget(coin, resolution)) return;
						// Until an indicator has its data, the chart asks for at most one more range of its own older history.
						resolveAsync(() => {
							if (!canRequest() || !isTargetMarket(coin) || parkedHistoryRequests.get(run) !== parked) return;
							parkedHistoryRequests.delete(run);
							run();
						}, INDICATOR_HISTORY_RETRY_MS);
					},
				);
			};
			run();
		},

		subscribeBars: (
			symbolInfo: LibrarySymbolInfo,
			resolution: ResolutionString,
			onTick: SubscribeBarsCallback,
			listenerGuid: string,
			onResetCacheNeededCallback: () => void,
		) => {
			if (destroyed) return;
			const interval = resolutionToInterval(resolution);
			const barMs = resolutionToBarMs(resolution);
			if (!interval || !barMs) return;

			const coin = coinFromLibrarySymbol(symbolInfo);
			if (!coin) return;

			datafeed.unsubscribeBars(listenerGuid);
			const seriesKey = cacheKey(symbolInfo, resolution);
			const key = streamKey(coin, interval);
			const series = getSeries(seriesKey, coin, interval);

			const realtimeSubscription: ActiveRealtimeSubscription = {
				streamKey: key,
				storeListenerId: `${listenerNamespace}:${listenerGuid}`,
				seriesKey,
				series,
				coin,
				resolution,
				onResetCache: onResetCacheNeededCallback,
			};
			realtimeSubscriptions.set(listenerGuid, realtimeSubscription);

			store
				.getState()
				.subscribe(key, coin, interval, realtimeSubscription.storeListenerId, series.push, series.interrupt);
			series.open(onTick, () => {
				onResetCacheNeededCallback();
				if (isTargetMarket(coin)) options.onRealtimeReset?.();
			});
		},

		unsubscribeBars: (listenerGuid: string) => {
			const subscription = realtimeSubscriptions.get(listenerGuid);
			if (!subscription) return;
			subscription.series.close();
			if (seriesByKey.get(subscription.seriesKey) === subscription.series) seriesByKey.delete(subscription.seriesKey);
			store.getState().unsubscribe(subscription.streamKey, subscription.storeListenerId);
			realtimeSubscriptions.delete(listenerGuid);
		},
	};

	return datafeed;
}

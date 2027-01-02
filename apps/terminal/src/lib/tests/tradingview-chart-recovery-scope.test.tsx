// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { CandleWsEvent } from "@nktkas/hyperliquid";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TradingViewChart } from "@/components/trade/chart/tradingview-chart";
import { requestCandleSnapshot, resetCandleGates } from "@/lib/chart/candle-gate";
import { RESOLUTIONS } from "@/lib/chart/resolution";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid";
import type { Bar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from "@/types/charting_library";

type Ohlcv = [open: number, high: number, low: number, close: number, volume: number];
type SnapshotParams = { coin: string; interval: string; startTime: number; endTime: number };
type Stream = { coin: string; interval: string; listener: (event: CandleWsEvent) => void };

const exchange = vi.hoisted(() => ({
	candles: new Map<string, unknown>(),
	requests: [] as string[],
	failure: undefined as
		| ((params: { coin: string; interval: string; endTime: number }) => Error | undefined)
		| undefined,
	held: undefined as (() => void)[] | undefined,
	streams: new Set<unknown>(),
	isConnected: true,
	reconnectListener: undefined as ((generation: number) => void) | undefined,
	overlayLines: [] as unknown[],
}));

// A snapshot is frozen when its request is sent, whenever its answer arrives.
vi.mock("@/lib/hyperliquid", () => ({
	subscribeWsReconnect: (listener: (generation: number) => void) => {
		exchange.reconnectListener = listener;
		return () => {
			exchange.reconnectListener = undefined;
		};
	},
	getInfoClient: () => ({
		candleSnapshot: async (params: SnapshotParams) => {
			exchange.requests.push(`${params.coin} ${params.interval}${params.endTime < Date.now() ? " older" : ""}`);
			const failure = exchange.failure?.(params);
			const answer = ([...exchange.candles.values()] as CandleWsEvent[]).filter(
				({ s, i, t }) => s === params.coin && i === params.interval && t >= params.startTime && t <= params.endTime,
			);
			const { held } = exchange;
			if (held) await new Promise<void>((resolve) => held.push(resolve));
			if (failure) throw failure;
			return answer;
		},
	}),
	getSubscriptionClient: () => ({
		candle: async ({ coin, interval }: Omit<Stream, "listener">, listener: Stream["listener"]) => {
			const stream = { coin, interval, listener };
			exchange.streams.add(stream);
			return { unsubscribe: async () => exchange.streams.delete(stream) };
		},
	}),
}));

vi.mock("@/components/trade/chart/use-tradingview-overlay-lines", () => ({
	useTradingViewOverlayLines: () => exchange.overlayLines,
}));
vi.mock("@/lib/chart/load-tradingview", () => ({ loadTradingViewScript: async () => {} }));
vi.mock("@/lib/chart/theme-colors", () => ({
	buildChartOverrides: () => ({}),
	colorToHex: (color: string) => color,
	colorToRgba: (color: string) => color,
	getChartColors: () => ({ green: "green", red: "red", textSecondary: "secondary" }),
	getChartCssUrl: () => "/chart.css",
	getLoadingScreenColors: () => ({}),
}));

const LIBRARY_PURGE_MS = 10_000;
const FIRST_LOAD_BARS = 5;
const SERVER_BARS = 40;
const PAUSE_MS = 20_000;
const MIDNIGHT = Date.UTC(2026, 7, 12);
const barMs = (resolution: string) => RESOLUTIONS[resolution]?.barMs ?? 0;
const intervalOf = (resolution: string) => RESOLUTIONS[resolution]?.candleInterval ?? "1m";
const market = (coin: string) =>
	({
		kind: "perp",
		name: coin,
		pairName: `${coin}-USDC`,
		quoteToken: { displayName: "USDC", name: "USDC" },
		szDecimals: 2,
		markPx: "61000",
	}) as unknown as UnifiedMarketInfo;

function trade(coin: string, resolution: string, time: number, [o, h, l, c, v]: Ohlcv) {
	const interval = intervalOf(resolution);
	const candle = {
		t: time,
		T: time + barMs(resolution) - 1,
		s: coin,
		i: interval,
		o: String(o),
		h: String(h),
		l: String(l),
		c: String(c),
		v: String(v),
		n: 1,
	} as CandleWsEvent;
	exchange.candles.set(`${coin}:${interval}:${time}`, candle);
	if (!exchange.isConnected) return;
	for (const stream of [...exchange.streams] as Stream[]) {
		if (stream.coin === coin && stream.interval === interval) stream.listener(candle);
	}
}

function appendBar(bars: Bar[], bar: Bar) {
	const last = bars.at(-1);
	if (last && last.time > bar.time) throw new Error("putToCacheNewBar: time violation");
	if (last?.time === bar.time) bars.pop();
	bars.push({ ...bar });
}

type Reader = { countBack: number; bars?: Bar[]; onAnswer: () => void };

// One series of one market and one resolution, as TradingView 28 keeps it (DatafeedRequestsCachedProcessor): one
// getBars call at a time without any timeout, an error that answers every later reader until the series is emptied,
// bars that are only replaced or appended at the end, and a purge ten seconds after the last reader left.
class LibrarySeries {
	bars: Bar[] = [];
	error: string | undefined;
	private leftDate: number | undefined;
	private isEndOfData = false;
	private isLive = false;
	private isRequesting = false;
	private isDestroyed = false;
	private purgeTimer: ReturnType<typeof setTimeout> | undefined;
	private waiting: Reader[] = [];
	private readers: Reader[] = [];

	constructor(
		private readonly datafeed: IBasicDataFeed,
		private readonly symbolInfo: LibrarySymbolInfo,
		private readonly resolution: string,
	) {}

	add(reader: Reader) {
		this.waiting.push(reader);
		clearTimeout(this.purgeTimer);
		setTimeout(() => this.answerReaders(), 0);
	}

	remove(reader: Reader) {
		this.waiting = this.waiting.filter((entry) => entry !== reader);
		const { length } = this.readers;
		this.readers = this.readers.filter((entry) => entry !== reader);
		if (length === 0 || this.readers.length > 0) return;
		this.purgeTimer = setTimeout(() => {
			this.purge();
			this.stopLive();
		}, LIBRARY_PURGE_MS);
	}

	destroy() {
		clearTimeout(this.purgeTimer);
		this.stopLive();
		this.purge();
		this.isDestroyed = true;
	}

	private get listenerId() {
		return `${this.symbolInfo.ticker}_#_${this.resolution}`;
	}

	private purge() {
		this.bars = [];
		this.error = undefined;
		this.leftDate = undefined;
		this.isEndOfData = false;
	}

	private stopLive() {
		if (this.isLive) this.datafeed.unsubscribeBars(this.listenerId);
		this.isLive = false;
	}

	private answerReaders() {
		if (this.isDestroyed || this.isRequesting || this.waiting.length === 0) return;
		if (this.error !== undefined) {
			for (const reader of this.waiting.splice(0)) reader.onAnswer();
			return;
		}
		const missing = Math.max(...this.waiting.map(({ countBack }) => countBack - this.bars.length));
		if (!this.isEndOfData && (this.leftDate === undefined || missing > 0)) {
			this.request(missing);
			return;
		}
		if (this.bars.length === 0 && this.leftDate === undefined) throw new Error("Value is null");
		for (const reader of this.waiting.splice(0)) {
			reader.bars = this.bars.slice(-reader.countBack).map((bar) => ({ ...bar }));
			this.readers.push(reader);
			reader.onAnswer();
		}
		if (this.isLive) return;
		this.isLive = true;
		this.datafeed.subscribeBars(
			this.symbolInfo,
			this.resolution as ResolutionString,
			(bar) => {
				appendBar(this.bars, bar);
				for (const reader of this.readers) appendBar(reader.bars ?? [], bar);
			},
			this.listenerId,
			() => {
				const { leftDate } = this;
				this.stopLive();
				this.purge();
				if (leftDate !== undefined) this.request(Math.ceil((Date.now() - leftDate) / barMs(this.resolution)));
			},
		);
	}

	private request(countBack: number) {
		const span = barMs(this.resolution);
		const firstDataRequest = this.leftDate === undefined;
		const to = this.leftDate ?? Date.now() + 60_000;
		const from = to - countBack * span;
		let isAnswered = false;
		const answer = (apply: () => void) => {
			if (this.isDestroyed) return;
			if (isAnswered) throw new Error("getBars callback is already called before");
			isAnswered = true;
			this.isRequesting = false;
			apply();
			this.answerReaders();
		};
		this.isRequesting = true;
		this.leftDate = from;
		this.datafeed.getBars(
			this.symbolInfo,
			this.resolution as ResolutionString,
			{ from: from / 1_000, to: to / 1_000, countBack, firstDataRequest },
			(bars, meta) =>
				answer(() => {
					if (bars.length === 0) this.isEndOfData ||= meta?.noData === true;
					else this.prepend(bars);
				}),
			(reason) =>
				answer(() => {
					this.error = reason;
				}),
		);
	}

	private prepend(bars: Bar[]) {
		const newest = bars[bars.length - 1].time;
		if (this.bars[0]?.time === newest) this.bars.shift();
		if (this.bars.length > 0 && newest >= this.bars[0].time) {
			const coversCache = this.bars[this.bars.length - 1].time === newest;
			this.bars = [];
			if (!coversCache) {
				this.leftDate = undefined;
				return;
			}
		}
		this.bars = [...bars, ...this.bars];
		if (this.leftDate !== undefined) this.leftDate = Math.min(this.leftDate, this.bars[0].time);
	}
}

// The widget. It reports that the chart is ready once its first history is answered, which an unanswered request
// delays, and keeps studies and drawings in memory: a new widget has only those of the state it was given. A study
// may read a series of its own and keeps it from being purged.
class FakeLibrary {
	static current: FakeLibrary;
	static created = 0;
	studies: string[] = [];
	drawings: string[] = [];
	dataResets = 0;
	lines: string[] = [];
	private readonly series = new Map<string, LibrarySeries>();
	private readonly datafeed: IBasicDataFeed;
	private readyCallback: (() => void) | undefined;
	private isReady = false;
	private symbolName: string;
	private resolutionName: string;
	private symbolInfo: LibrarySymbolInfo | undefined;
	private main: { series: LibrarySeries; reader: Reader } | undefined;
	private study: { series: LibrarySeries; reader: Reader } | undefined;
	private readonly chart = {
		createShape: (_point: object, { text }: { text: string }) => {
			if (this.shownBars.length === 0) return null;
			this.lines.push(text);
			return text;
		},
		onIntervalChanged: () => ({ subscribe: () => {}, unsubscribe: () => {} }),
		onSymbolChanged: () => ({ subscribe: () => {}, unsubscribe: () => {} }),
		removeEntity: (id: string) => {
			this.lines = this.lines.filter((line) => line !== id);
		},
		resetData: () => {
			this.dataResets += 1;
			if (this.main) this.read(this.main.series, FIRST_LOAD_BARS);
		},
		resolution: () => this.resolutionName,
		symbol: () => this.symbolName,
	};

	constructor(options: {
		datafeed: IBasicDataFeed;
		symbol: string;
		interval: string;
		saved_data?: { studies: string[]; drawings: string[] };
	}) {
		FakeLibrary.current = this;
		FakeLibrary.created += 1;
		this.datafeed = options.datafeed;
		this.symbolName = options.symbol;
		this.resolutionName = options.interval;
		this.studies = options.saved_data?.studies ?? [];
		this.drawings = options.saved_data?.drawings ?? [];
		this.open(options.symbol, options.interval);
	}

	get shownBars(): Bar[] {
		return this.main?.reader.bars ?? [];
	}

	get cachedBars(): Bar[] {
		return this.main?.series.bars ?? [];
	}

	get seriesError() {
		return this.main?.series.error;
	}

	private open(symbolName: string, resolution: string, onApplied?: () => void) {
		this.datafeed.resolveSymbol(
			symbolName,
			(symbolInfo) => {
				this.symbolInfo = symbolInfo;
				this.symbolName = symbolName;
				this.resolutionName = resolution;
				this.read(this.getSeries(symbolInfo, resolution), FIRST_LOAD_BARS);
				onApplied?.();
			},
			() => {},
			{},
		);
	}

	private getSeries(symbolInfo: LibrarySymbolInfo, resolution: string) {
		const key = `${symbolInfo.ticker}_#_${resolution}`;
		const series = this.series.get(key) ?? new LibrarySeries(this.datafeed, symbolInfo, resolution);
		this.series.set(key, series);
		return series;
	}

	private read(series: LibrarySeries, countBack: number) {
		if (this.main) this.main.series.remove(this.main.reader);
		const reader: Reader = {
			countBack,
			onAnswer: () => {
				this.isReady = true;
				this.readyCallback?.();
				this.readyCallback = undefined;
			},
		};
		this.main = { series, reader };
		series.add(reader);
	}

	addStudy(resolution: string) {
		if (!this.symbolInfo) return;
		const series = this.getSeries(this.symbolInfo, resolution);
		this.study = { series, reader: { countBack: FIRST_LOAD_BARS, onAnswer: () => {} } };
		series.add(this.study.reader);
	}

	removeStudy() {
		this.study?.series.remove(this.study.reader);
		this.study = undefined;
	}

	scrollBack() {
		if (this.main) this.read(this.main.series, this.cachedBars.length + 5);
	}

	setSymbol(symbolName: string, resolution: string, onApplied: () => void) {
		this.open(symbolName, resolution, onApplied);
	}

	activeChart() {
		return this.chart;
	}

	onChartReady(callback: () => void) {
		if (this.isReady) callback();
		else this.readyCallback = callback;
	}
	getTheme() {
		return "dark";
	}
	applyOverrides() {}
	remove() {
		for (const series of this.series.values()) series.destroy();
	}
	save(callback: (state: object) => void) {
		callback({ studies: this.studies, drawings: this.drawings });
	}
	subscribe() {}
	unsubscribe() {}
}

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("recovery of chart series", () => {
	let container: HTMLDivElement;
	let root: Root;
	let generation = 0;

	const advance = (ms: number) =>
		act(async () => {
			await vi.advanceTimersByTimeAsync(ms);
		});
	const advanceTo = (time: number) => advance(time - Date.now());
	const render = (
		coin: string,
		interval: string,
		settings: Pick<ComponentProps<typeof TradingViewChart>, "active" | "locale" | "numberFormatLocale"> = {},
	) =>
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradingViewChart symbol={coin} market={market(coin)} interval={interval} theme="dark" {...settings} />
				</I18nProvider>,
			),
		);
	const show = async (coin: string, interval: string) => {
		render(coin, interval);
		await advance(20);
	};
	const frame = async (coin: string, resolution: string, time: number, values: Ohlcv) => {
		act(() => trade(coin, resolution, time, values));
		await advance(0);
	};
	const reconnect = async () => {
		exchange.isConnected = true;
		generation += 1;
		act(() => exchange.reconnectListener?.(generation));
		await advance(0);
	};
	const releaseAnswers = async () => {
		const held = exchange.held ?? [];
		exchange.held = undefined;
		for (const release of held) release();
		await advance(20);
	};
	const addWork = () => {
		FakeLibrary.current.studies.push("MA");
		FakeLibrary.current.drawings.push("trend");
	};
	const expectWorkKept = (built = 1) => {
		expect(FakeLibrary.created).toBe(built);
		expect(FakeLibrary.current.studies).toEqual(["MA"]);
		expect(FakeLibrary.current.drawings).toEqual(["trend"]);
	};
	const shownCandle = (time: number): Ohlcv | undefined => {
		const bar = FakeLibrary.current.shownBars.find((entry) => entry.time === time);
		return bar && [bar.open, bar.high, bar.low, bar.close, bar.volume ?? 0];
	};
	const expectNoGaps = (resolution: string) => {
		const times = FakeLibrary.current.shownBars.map(({ time }) => time);
		expect(times.length).toBeGreaterThanOrEqual(FIRST_LOAD_BARS);
		expect(times).toEqual(times.map((_, index) => times[0] + index * barMs(resolution)));
	};
	const expectLive = async (coin: string, resolution: string, time: number, values: Ohlcv) => {
		await frame(coin, resolution, time, values);
		await advance(20);
		expect(FakeLibrary.current.seriesError).toBeUndefined();
		expect(shownCandle(time)).toEqual(values);
		expectNoGaps(resolution);
	};
	const retryButton = () => container.querySelector<HTMLButtonElement>('[role="alert"] button');
	const setVisibility = (value: "hidden" | "visible") => {
		Object.defineProperty(document, "visibilityState", { configurable: true, value });
		document.dispatchEvent(new Event("visibilitychange"));
	};
	const setOnline = (value: boolean) => {
		Object.defineProperty(navigator, "onLine", { configurable: true, value });
		window.dispatchEvent(new Event(value ? "online" : "offline"));
	};
	const offline = () => new Error("offline");
	const failsFor = (coin: string, interval: string) => (params: { coin: string; interval: string }) =>
		params.coin === coin && params.interval === interval ? offline() : undefined;
	const rateLimit = (seconds: number) =>
		Object.assign(new Error("rate limited"), {
			response: { status: 429, headers: { get: () => String(seconds) } },
		});
	const limitRequests = () => {
		exchange.failure = () => rateLimit(PAUSE_MS / 1_000);
		requestCandleSnapshot({ coin: "OTHER", interval: "1m", startTime: 0, endTime: 1 }).catch(() => {});
		exchange.failure = undefined;
	};

	beforeEach(() => {
		vi.useFakeTimers({ now: MIDNIGHT - 30_000 });
		i18n.loadAndActivate({ locale: "en", messages: {} });
		resetCandleGates();
		exchange.candles.clear();
		exchange.streams.clear();
		exchange.requests = [];
		exchange.failure = undefined;
		exchange.held = undefined;
		exchange.isConnected = true;
		exchange.overlayLines = [];
		FakeLibrary.created = 0;
		Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
		Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
		Object.defineProperty(window, "TradingView", { configurable: true, value: { widget: FakeLibrary } });
		for (const coin of ["BTC", "HYPE"]) {
			for (const resolution of ["1", "5"]) {
				for (let back = SERVER_BARS; back > 1; back -= 1) {
					trade(coin, resolution, MIDNIGHT - back * barMs(resolution), [61_000, 61_010, 60_990, 61_000, 5]);
				}
				trade(coin, resolution, MIDNIGHT - barMs(resolution), openValues);
			}
		}
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		act(() => root.unmount());
		container.remove();
		await vi.advanceTimersByTimeAsync(10_000);
		vi.useRealTimers();
		vi.restoreAllMocks();
		Reflect.deleteProperty(window, "TradingView");
	});

	const openValues: Ohlcv = [61_000, 61_010, 60_990, 61_005, 1];
	const closedValues: Ohlcv = [61_000, 61_500, 60_400, 60_450, 9];
	const nextValues: Ohlcv = [60_450, 60_460, 60_440, 60_455, 1];
	const liveValues: Ohlcv = [60_450, 60_470, 60_440, 60_465, 2];
	const closingBar = MIDNIGHT - barMs("1");

	describe("a bar that closes while the chart waits for history", () => {
		const closeBar = async () => {
			await frame("BTC", "1", closingBar, closedValues);
			await advanceTo(MIDNIGHT + 100);
			await frame("BTC", "1", MIDNIGHT, nextValues);
		};
		const closeWhileHeld = async () => {
			await closeBar();
			await releaseAnswers();
		};
		const expectClosedBar = async () => {
			await advance(2_000);
			expect(shownCandle(closingBar)).toEqual(closedValues);
			expect(shownCandle(MIDNIGHT)).toEqual(nextValues);
			await expectLive("BTC", "1", MIDNIGHT, liveValues);
			expect(shownCandle(closingBar)).toEqual(closedValues);
			expect(FakeLibrary.created).toBe(1);
		};

		it("keeps its final values when both frames arrive during the catch-up after a reconnect", async () => {
			await show("BTC", "1");
			await advanceTo(MIDNIGHT - 1_500);
			exchange.requests = [];
			exchange.held = [];
			await reconnect();
			expect(exchange.requests).toEqual(["BTC 1m"]);

			await closeWhileHeld();

			await expectClosedBar();
			expect(exchange.requests).toEqual(["BTC 1m"]);
		});

		it("keeps its final values when the chart was on another interval during the reconnect and came back", async () => {
			await show("BTC", "1");
			await advanceTo(MIDNIGHT - 3_000);
			await show("BTC", "5");
			await advanceTo(MIDNIGHT - 1_500);
			exchange.requests = [];
			exchange.held = [];
			await reconnect();
			await show("BTC", "1");
			expect([...exchange.requests].sort()).toEqual(["BTC 1m", "BTC 5m"]);

			await closeWhileHeld();

			await expectClosedBar();
			expect([...exchange.requests].sort()).toEqual(["BTC 1m", "BTC 5m"]);
		});

		it("keeps its final values when both frames arrive during the reload of a released series", async () => {
			await advanceTo(MIDNIGHT - 12_500);
			await show("BTC", "1");
			await show("BTC", "5");
			await advanceTo(MIDNIGHT - 1_500);
			exchange.requests = [];
			exchange.held = [];
			await reconnect();
			await show("BTC", "1");
			expect([...exchange.requests].sort()).toEqual(["BTC 1m", "BTC 5m"]);
			expect(FakeLibrary.current.shownBars).toEqual([]);

			await closeWhileHeld();

			await expectClosedBar();
			expect(exchange.requests.filter((request) => request === "BTC 1m")).toHaveLength(2);
		});

		it("gets its final values from the next frame when both frames arrive during the first load", async () => {
			await show("BTC", "5");
			await advanceTo(MIDNIGHT - 1_500);
			exchange.requests = [];
			exchange.held = [];
			await show("BTC", "1");
			expect(exchange.requests).toEqual(["BTC 1m"]);

			await closeWhileHeld();

			await expectLive("BTC", "1", MIDNIGHT, liveValues);
			expect(shownCandle(closingBar)).toEqual(closedValues);
			expect(exchange.requests).toEqual(["BTC 1m", "BTC 1m older", "BTC 1m"]);
		});

		it.each(["stays on the series", "was on another interval and came back"])(
			"keeps its final values when the connection is lost again during the repair and the chart %s",
			async (chart) => {
				await show("BTC", "1");
				await advanceTo(MIDNIGHT - 3_000);
				if (chart !== "stays on the series") await show("BTC", "5");
				await advanceTo(MIDNIGHT - 1_500);
				exchange.held = [];
				await reconnect();
				if (chart !== "stays on the series") await show("BTC", "1");

				exchange.isConnected = false;
				await closeBar();
				await reconnect();
				await releaseAnswers();

				await expectLive("BTC", "1", MIDNIGHT, liveValues);
				expect(shownCandle(closingBar)).toEqual(closedValues);
				expect(FakeLibrary.created).toBe(1);
			},
		);
	});

	describe("a chart the library reloads after a long outage", () => {
		const missFiveHundredBars = async () => {
			await show("BTC", "1");
			addWork();
			exchange.isConnected = false;
			for (let index = 0; index <= 510; index += 1) trade("BTC", "1", MIDNIGHT + index * barMs("1"), closedValues);
			await advanceTo(MIDNIGHT + 510 * barMs("1") + 1_000);
			exchange.requests = [];
		};
		const newestBar = MIDNIGHT + 510 * barMs("1");

		it("offers Retry when the reload keeps failing, and Retry loads the present", async () => {
			await missFiveHundredBars();
			exchange.failure = () => (exchange.requests.length > 1 ? offline() : undefined);
			await reconnect();
			await advance(20);
			expect(FakeLibrary.current.shownBars).toEqual([]);
			expect(retryButton()).toBeNull();
			await advance(18_000);
			expect(retryButton()).not.toBeNull();
			exchange.failure = undefined;

			act(() => retryButton()?.click());
			await advance(20);

			expect(retryButton()).toBeNull();
			expect(shownCandle(newestBar)).toEqual(closedValues);
			await expectLive("BTC", "1", newestBar, [61_000, 61_600, 60_400, 60_500, 12]);
			expectWorkKept();
		});

		it("is up to date after another market was selected and left again while the chart was not shown", async () => {
			await missFiveHundredBars();
			exchange.held = [];
			await reconnect();
			render("BTC", "1", { active: false });
			render("HYPE", "1", { active: false });
			await releaseAnswers();
			render("BTC", "1", { active: false });
			render("BTC", "1");
			await advance(1_000);

			await expectLive("BTC", "1", newestBar, [61_000, 61_600, 60_400, 60_500, 12]);
			expectWorkKept();
		});
	});

	describe("a market whose first load fails", () => {
		it("loads up to the present when the browser comes back three hours later", async () => {
			await show("BTC", "1");
			addWork();
			exchange.failure = failsFor("HYPE", "1m");
			await show("HYPE", "1");
			act(() => setOnline(false));
			exchange.failure = undefined;
			exchange.isConnected = false;
			for (let index = 0; index <= 180; index += 1) trade("HYPE", "1", MIDNIGHT + index * barMs("1"), closedValues);
			await advanceTo(MIDNIGHT + 180 * barMs("1") + 1_000);
			exchange.isConnected = true;
			exchange.requests = [];

			act(() => setOnline(true));
			await advance(20);

			expect(FakeLibrary.current.shownBars.at(-1)?.time).toBe(MIDNIGHT + 180 * barMs("1"));
			expectNoGaps("1");
			expect(exchange.requests.filter((request) => request === "HYPE 1m")).toHaveLength(1);
			expect(retryButton()).toBeNull();
			expectWorkKept();
		});

		it.each([
			["another market", "HYPE", "1"],
			["another interval of the market", "BTC", "5"],
		])(
			"loads when the chart returns to %s, in the same widget with its studies and drawings",
			async (_kind, coin, interval) => {
				const time = MIDNIGHT - barMs(interval);
				const requests = [`${coin} ${interval}m`, `${coin} ${interval}m older`];
				await show("BTC", "1");
				addWork();
				exchange.failure = failsFor(coin, `${interval}m`);
				await show(coin, interval);
				expect(FakeLibrary.current.shownBars).toEqual([]);
				await advance(280);
				await show("BTC", "1");
				await expectLive("BTC", "1", closingBar, closedValues);
				await advance(580);
				exchange.failure = undefined;
				exchange.requests = [];

				await show(coin, interval);

				await expectLive(coin, interval, time, closedValues);
				expect(exchange.requests).toEqual(requests);
				expectWorkKept();
				await advance(20_000);
				expect(exchange.requests).toEqual(requests);
				expectWorkKept();
				expect(retryButton()).toBeNull();
			},
		);

		it("loads from the Retry button in the same widget with its studies and drawings", async () => {
			await show("BTC", "1");
			addWork();
			exchange.failure = failsFor("HYPE", "1m");
			await show("HYPE", "1");
			await advance(16_900);
			expectWorkKept();
			expect(retryButton()).toBeNull();
			await advance(200);
			expect(retryButton()).not.toBeNull();
			exchange.failure = undefined;
			exchange.requests = [];

			act(() => retryButton()?.click());
			await advance(20);

			expect(retryButton()).toBeNull();
			expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("false");
			await expectLive("HYPE", "1", closingBar, closedValues);
			expect(exchange.requests).toEqual(["HYPE 1m", "HYPE 1m older"]);
			expectWorkKept();

			await show("BTC", "1");
			await expectLive("BTC", "1", closingBar, closedValues);
			expectWorkKept();
		});

		it.each(
			[false, true].flatMap((isSlow) => [
				{ event: "the browser is online", isSlow, lose: () => setOnline(false), regain: () => setOnline(true) },
				{
					event: "the page is visible",
					isSlow,
					lose: () => setVisibility("hidden"),
					regain: () => setVisibility("visible"),
				},
			]),
		)(
			"loads once from the Retry button although it just failed again when $event again (slow answer: $isSlow)",
			async ({ isSlow, lose, regain }) => {
				await show("BTC", "1");
				exchange.failure = failsFor("HYPE", "1m");
				await show("HYPE", "1");
				await advance(17_100);
				act(lose);
				act(regain);
				await advance(500);
				expect(retryButton()).not.toBeNull();
				exchange.failure = undefined;
				exchange.requests = [];
				if (isSlow) exchange.held = [];

				act(() => retryButton()?.click());
				await advance(3_000);
				await releaseAnswers();
				await advance(20_000);

				expect(retryButton()).toBeNull();
				await expectLive("HYPE", "1", closingBar, closedValues);
				expect(exchange.requests).toEqual(["HYPE 1m", "HYPE 1m older"]);
				expect(FakeLibrary.current.dataResets).toBe(0);
				expect(FakeLibrary.created).toBe(1);
			},
		);

		it("draws the lines of a position within about a second after the candles are there", async () => {
			exchange.overlayLines = [{ key: "position", kind: "position", label: "Long", price: 61_000, side: "buy" }];
			exchange.failure = failsFor("BTC", "1m");
			await show("BTC", "1");
			await advance(8_000);
			expect(FakeLibrary.current.lines).toEqual([]);
			exchange.failure = undefined;
			await advance(9_020);
			expect(FakeLibrary.current.shownBars).toHaveLength(FIRST_LOAD_BARS);
			await advance(1_000);

			await expectLive("BTC", "1", closingBar, closedValues);
			expect(FakeLibrary.current.lines).toEqual(["Long"]);
		});

		it("loads and drops the error by itself when the browser is online again", async () => {
			await show("BTC", "1");
			addWork();
			exchange.failure = failsFor("HYPE", "1m");
			await show("HYPE", "1");
			await advance(17_100);
			expect(retryButton()).not.toBeNull();
			exchange.failure = undefined;

			act(() => setOnline(true));
			await advance(20);

			expect(retryButton()).toBeNull();
			await expectLive("HYPE", "1", closingBar, closedValues);
			expectWorkKept();
		});

		it("loads after a long rate limit without resetting the chart's data", async () => {
			await show("BTC", "1");
			addWork();
			exchange.failure = () => rateLimit(30);
			await show("HYPE", "1");
			await advance(91_000);
			expect(retryButton()).not.toBeNull();
			exchange.failure = undefined;

			await advance(30_000);

			expect(retryButton()).toBeNull();
			expect(container.querySelector("[data-chart-rate-limited]")).toBeNull();
			await expectLive("HYPE", "1", closingBar, closedValues);
			expect(FakeLibrary.current.dataResets).toBe(0);
			expectWorkKept();
		});

		it.each([5, 20, 29, 31, 90])(
			"loads a market picked %i seconds after opening while the first one keeps failing",
			async (seconds) => {
				exchange.failure = failsFor("BTC", "1m");
				await show("BTC", "1");
				await advance(seconds * 1_000);
				await show("HYPE", "1");
				await advance(15_000);

				expect(retryButton()).toBeNull();
				await expectLive("HYPE", "1", closingBar, closedValues);
			},
		);

		it("offers Retry in the same widget when the market it opened with keeps failing", async () => {
			exchange.failure = failsFor("BTC", "1m");
			await show("BTC", "1");
			expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("false");
			await advance(16_900);
			expect(retryButton()).toBeNull();
			await advance(200);
			expect(retryButton()).not.toBeNull();

			exchange.failure = undefined;
			act(() => retryButton()?.click());
			await advance(20);
			expect(retryButton()).toBeNull();
			await expectLive("BTC", "1", closingBar, closedValues);
			expect(FakeLibrary.created).toBe(1);
		});

		it.each([
			["language", "fails at once", 1_000],
			["language", "fails for good", 31_000],
			["language", "does not answer", 13_000],
			["language", "has not answered yet", 2_000],
			["number format", "fails at once", 1_000],
			["number format", "fails for good", 31_000],
		] as const)(
			"keeps studies and drawings when a new %s builds the chart again, its first load %s and another market is picked",
			async (setting, outcome, leftAfterMs) => {
				await show("BTC", "1");
				addWork();
				if (outcome.includes("answer")) exchange.held = [];
				else exchange.failure = failsFor("BTC", "1m");
				const settings =
					setting === "language" ? ({ locale: "zh" } as const) : ({ numberFormatLocale: "de-DE" } as const);
				render("BTC", "1", settings);
				await advance(leftAfterMs);
				exchange.held = undefined;
				render("HYPE", "1", settings);
				await advance(1_000);
				expect(retryButton()).toBeNull();
				await expectLive("HYPE", "1", closingBar, closedValues);
				exchange.failure = undefined;
				await advance(11_000);
				render("BTC", "1", settings);
				await advance(1_000);

				await expectLive("BTC", "1", closingBar, closedValues);
				expectWorkKept(2);
				expect(retryButton()).toBeNull();
			},
		);

		it.each([
			["market", "HYPE", "1"],
			["interval", "BTC", "5"],
		] as const)("loads the %s picked while the first load has not answered yet", async (_choice, coin, interval) => {
			exchange.held = [];
			await show("BTC", "1");
			await advance(1_000);
			exchange.held = undefined;
			await show(coin, interval);
			await advance(500);

			await expectLive(coin, interval, MIDNIGHT - barMs(interval), closedValues);
			expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("false");
			expect(FakeLibrary.created).toBe(1);
		});

		it("loads a market that was left and picked again while the chart was not shown and had no answer yet", async () => {
			exchange.held = [];
			render("BTC", "1", { active: false });
			await advance(1_000);
			render("HYPE", "1", { active: false });
			await advance(1_000);
			render("BTC", "1", { active: false });
			await advance(1_000);
			exchange.held = undefined;
			render("BTC", "1");
			await advance(1_000);

			await expectLive("BTC", "1", closingBar, closedValues);
			expect(FakeLibrary.created).toBe(1);
		});

		it("loads a market picked after the first one failed while the browser was offline once it is online again", async () => {
			exchange.failure = failsFor("BTC", "1m");
			await show("BTC", "1");
			await advance(31_000);
			expect(retryButton()).not.toBeNull();
			act(() => setOnline(false));
			await show("HYPE", "1");
			await advance(60_000);
			act(() => setOnline(true));
			await advance(20);

			expect(retryButton()).toBeNull();
			await expectLive("HYPE", "1", closingBar, closedValues);
		});

		it("keeps the widget when a study's failed series is opened just before it is asked for again", async () => {
			await show("BTC", "1");
			addWork();
			exchange.failure = failsFor("BTC", "5m");
			FakeLibrary.current.addStudy("5");
			await advance(4_000);
			await show("BTC", "5");
			exchange.failure = undefined;
			await advance(5_000);

			await expectLive("BTC", "5", MIDNIGHT - barMs("5"), closedValues);
			expect(FakeLibrary.current.dataResets).toBe(0);
			expectWorkKept();
		});

		it("offers Retry although another market still waits for older history", async () => {
			await show("BTC", "1");
			exchange.failure = offline;
			act(() => FakeLibrary.current.scrollBack());
			await advance(20);
			await show("HYPE", "1");

			await advance(17_100);

			expect(retryButton()).not.toBeNull();
			exchange.failure = undefined;
			act(() => retryButton()?.click());
			await advance(20);
			await expectLive("HYPE", "1", closingBar, closedValues);

			await show("BTC", "1");
			await expectLive("BTC", "1", closingBar, closedValues);
			expect(FakeLibrary.current.cachedBars).toHaveLength(FIRST_LOAD_BARS + 5);
			expect(FakeLibrary.created).toBe(1);
			expect(retryButton()).toBeNull();
		});

		it.each(["before", "after"])(
			"does not hold the next market back when it fails %s the switch and the chart is not ready yet",
			async (order) => {
				exchange.failure = offline;
				if (order === "after") exchange.held = [];
				render("BTC", "1");
				await advance(order === "after" ? 20 : 900);
				await show("HYPE", "1");
				expect(FakeLibrary.current.shownBars).toEqual([]);
				await releaseAnswers();
				exchange.failure = undefined;

				await advance(2_500);

				await expectLive("HYPE", "1", closingBar, closedValues);
				expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("false");
				expect(FakeLibrary.created).toBe(1);
				expect(retryButton()).toBeNull();
			},
		);
	});

	describe("older history that keeps failing", () => {
		const failOlder = ({ endTime }: { endTime: number }) => (endTime < Date.now() ? offline() : undefined);

		it.each(["was just loaded", "came back from the library's cache"])(
			"leaves the chart that %s without an error",
			async (chart) => {
				await show("BTC", "1");
				addWork();
				if (chart !== "was just loaded") {
					await show("BTC", "5");
					await show("BTC", "1");
				}
				exchange.failure = failOlder;
				act(() => FakeLibrary.current.scrollBack());

				await advance(18_000);

				expect(retryButton()).toBeNull();
				expect(container.querySelector("[data-chart-rate-limited]")).toBeNull();
				await expectLive("BTC", "1", closingBar, closedValues);
				expectWorkKept();
				exchange.requests = [];
				await advance(30_000);
				expect(exchange.requests).toEqual([]);
			},
		);

		it.each([
			["come after 8 seconds", 8_000],
			["never come", Number.POSITIVE_INFINITY],
		])("draws the lines of a position with the candles when the bar its first load lacks %s", async (_when, ms) => {
			exchange.overlayLines = [{ key: "position", kind: "position", label: "Long", price: 61_000, side: "buy" }];
			await show("BTC", "1");
			const failsUntil = Date.now() + ms;
			exchange.failure = (params) => (Date.now() < failsUntil ? failOlder(params) : undefined);
			await show("HYPE", "1");
			expect(FakeLibrary.current.cachedBars).toHaveLength(FIRST_LOAD_BARS - 1);
			expect(FakeLibrary.current.shownBars).toEqual([]);

			for (let waited = 0; waited < 30_000 && FakeLibrary.current.shownBars.length === 0; waited += 100) {
				await advance(100);
			}
			await advance(20);

			expect(FakeLibrary.current.shownBars.length).toBeGreaterThanOrEqual(FIRST_LOAD_BARS - 1);
			expect(FakeLibrary.current.lines).toEqual(["Long"]);
		});

		it("shows a series the chart left meanwhile without waiting for its older bars for good", async () => {
			await show("BTC", "1");
			exchange.failure = failOlder;
			act(() => FakeLibrary.current.scrollBack());
			await advance(20);
			await show("BTC", "5");
			await advance(11_000);

			await show("BTC", "1");
			await advance(18_000);

			await expectLive("BTC", "1", closingBar, closedValues);
			expect(FakeLibrary.created).toBe(1);
			expect(retryButton()).toBeNull();
		});

		it.each([1_000, 3_000, 4_000, 4_900])(
			"keeps the loaded bars when the chart returns %i ms after its older bars failed on another interval",
			async (ms) => {
				await show("BTC", "1");
				addWork();
				exchange.failure = (params) => (params.interval === "1m" ? failOlder(params) : undefined);
				act(() => FakeLibrary.current.scrollBack());
				await advance(20);
				await show("BTC", "5");
				await advance(ms - 20);
				await show("BTC", "1");
				exchange.failure = undefined;
				await advance(6_000);

				expect(FakeLibrary.current.dataResets).toBe(0);
				expect(FakeLibrary.current.cachedBars).toHaveLength(FIRST_LOAD_BARS + 5);
				await expectLive("BTC", "1", closingBar, closedValues);
				expectWorkKept();
			},
		);

		it.each(["after the chart returned", "while the chart showed another interval"])(
			"loads a series the library purged once its older bars were given up %s",
			async (moment) => {
				await show("BTC", "1");
				FakeLibrary.current.addStudy("1");
				await advance(20);
				exchange.failure = failOlder;
				act(() => FakeLibrary.current.scrollBack());
				await advance(20);
				await show("BTC", "5");
				FakeLibrary.current.removeStudy();
				if (moment === "after the chart returned") {
					await advance(11_000);
					await show("BTC", "1");
				} else {
					act(() => FakeLibrary.current.scrollBack());
				}
				await advance(18_000);
				exchange.failure = undefined;

				await show("BTC", "1");
				await advance(2_000);

				await expectLive("BTC", "1", closingBar, closedValues);
				expect(FakeLibrary.created).toBe(1);
				expect(retryButton()).toBeNull();
			},
		);
	});

	describe.each<[state: string, pause: () => void, resume: () => void]>([
		["the page is hidden", () => setVisibility("hidden"), () => setVisibility("visible")],
		["the browser is offline", () => setOnline(false), () => setOnline(true)],
		["candle requests are rate limited", limitRequests, () => {}],
	])("while %s", (_state, pause, resume) => {
		const resumeAfter = async (ms: number) => {
			await advance(ms - 100);
			expect(exchange.requests).toEqual([]);
			await advance(110);
			act(resume);
			await advance(20);
		};

		it("does not repair after a reconnect, then asks exactly once", async () => {
			await show("BTC", "1");
			act(pause);
			await advance(0);
			exchange.requests = [];
			exchange.isConnected = false;
			await advance(5_000);
			await frame("BTC", "1", closingBar, [61_000, 61_500, 60_990, 61_400, 6]);
			await reconnect();

			await resumeAfter(PAUSE_MS - 5_000);

			expect(exchange.requests).toEqual(["BTC 1m"]);
			expect(shownCandle(closingBar)).toEqual([61_000, 61_500, 60_990, 61_400, 6]);
			await expectLive("BTC", "1", closingBar, closedValues);
			await advanceTo(MIDNIGHT + 100);
			await expectLive("BTC", "1", MIDNIGHT, nextValues);
			expect(shownCandle(closingBar)).toEqual(closedValues);
			expect(exchange.requests).toEqual(["BTC 1m"]);
			expect(FakeLibrary.created).toBe(1);
		});

		it("does not retry the failed load of the market it opened with, then asks exactly once", async () => {
			exchange.failure = offline;
			exchange.held = [];
			render("BTC", "1");
			await advance(10);
			act(pause);
			await releaseAnswers();
			expect(exchange.requests.filter((request) => request.startsWith("BTC"))).toEqual(["BTC 1m"]);
			exchange.failure = undefined;
			exchange.requests = [];

			await resumeAfter(PAUSE_MS);

			expect(exchange.requests).toEqual(["BTC 1m", "BTC 1m older"]);
			await expectLive("BTC", "1", closingBar, closedValues);
			await advance(20_000);
			expect(exchange.requests).toEqual(["BTC 1m", "BTC 1m older"]);
			expect(FakeLibrary.created).toBe(1);
			expect(retryButton()).toBeNull();
		});

		it("does not retry a failed first load, then asks exactly once", async () => {
			await show("BTC", "1");
			exchange.failure = failsFor("HYPE", "1m");
			await show("HYPE", "1");
			exchange.failure = undefined;
			act(pause);
			await advance(0);
			exchange.requests = [];

			await resumeAfter(PAUSE_MS);

			expect(exchange.requests).toEqual(["HYPE 1m", "HYPE 1m older"]);
			await expectLive("HYPE", "1", closingBar, closedValues);
			await advance(20_000);
			expect(exchange.requests).toEqual(["HYPE 1m", "HYPE 1m older"]);
			expect(FakeLibrary.created).toBe(1);
		});
	});
});

import type { TradingViewOverlayLine } from "@/lib/chart/tradingview-overlays";

// The exchange behind chart-history-probe.mjs. It owns the true candles: a trade changes them and reaches the
// chart only while the connection is up, and a snapshot is frozen when it is requested, however late it answers.
export type Candle = [open: number, high: number, low: number, close: number, volume: number];
interface CandleRequest {
	coin: string;
	interval: string;
	startTime: number;
	endTime: number;
}
export interface RequestFilter {
	coin?: string;
	interval?: string;
	older?: boolean;
}
interface CandleSubscription {
	coin: string;
	interval: string;
	listener: (candle: object) => void;
}

const HOUR_MS = 3_600_000;
const BAR_MS: Record<string, number> = {
	"1m": 60_000,
	"3m": 180_000,
	"15m": 900_000,
	"1h": HOUR_MS,
	"1d": 24 * HOUR_MS,
};
const BASE_PRICE: Record<string, number> = { BTC: 60_000, HYPE: 30 };
const HISTORY_START = Date.now() - 400 * 24 * HOUR_MS;
const ANSWER_DELAY_MS = 120;

const trades = new Map<string, Candle>();
const untradedSince = new Map<string, number>();
const requests: string[] = [];
const waiting: Array<() => void> = [];
const subscriptions = new Set<CandleSubscription>();
const reconnectListeners = new Set<(generation: number) => void>();
let failing: RequestFilter[] = [];
let held: RequestFilter[] = [];
let failures = 0;
let generation = 0;
let isOffline = false;
let deviceLeadMs = 0;
let positionLines: TradingViewOverlayLine[] = [];

const now = () => Date.now() - deviceLeadMs;

function matches(filters: RequestFilter[], request: CandleRequest) {
	return filters.some(
		({ coin = request.coin, interval = request.interval, older = false }) =>
			coin === request.coin && interval === request.interval && (!older || request.endTime < now() - HOUR_MS),
	);
}

function toCandle(coin: string, interval: string, time: number) {
	const price = BASE_PRICE[coin];
	const [o, h, l, c, v] = trades.get(`${coin} ${interval} ${time}`) ?? [price, price + 2, price - 2, price + 1, 5];
	return {
		t: time,
		T: time + BAR_MS[interval] - 1,
		s: coin,
		i: interval,
		o: String(o),
		h: String(h),
		l: String(l),
		c: String(c),
		v: String(v),
		n: 1,
	};
}

export const exchange = {
	failures: () => failures,
	isSubscribed: (coin: string, interval: string) =>
		[...subscriptions].some((subscription) => subscription.coin === coin && subscription.interval === interval),
	openBar: (interval: string) => Math.floor(now() / BAR_MS[interval]) * BAR_MS[interval],
	reconnect: () => {
		generation += 1;
		for (const listener of [...reconnectListeners]) listener(generation);
	},
	release: () => {
		held = [];
		for (const answer of waiting.splice(0)) answer();
	},
	requests: () => requests,
	// The device's clock is this far ahead of the exchange's; a negative number puts it behind.
	setDeviceLead: (milliseconds: number) => {
		deviceLeadMs = milliseconds;
	},
	setFailing: (...filters: RequestFilter[]) => {
		failing = filters;
	},
	setHeld: (...filters: RequestFilter[]) => {
		held = filters;
	},
	setOffline: (value: boolean) => {
		isOffline = value;
	},
	// The chart draws it with its next render, for instance of another market.
	setPositionLine: (price: number) => {
		positionLines = [{ key: "position", kind: "position", label: "Long", price, side: "buy" }];
	},
	// From this moment the market has only the candles that `trade` gives it.
	setUntraded: (coin: string, since: number) => void untradedSince.set(coin, since),
	trade: (coin: string, interval: string, time: number, candle: Candle) => {
		trades.set(`${coin} ${interval} ${time}`, candle);
		if (isOffline) return;
		for (const subscription of subscriptions) {
			if (subscription.coin !== coin || subscription.interval !== interval) continue;
			subscription.listener(toCandle(coin, interval, time));
		}
	},
};

export function getInfoClient() {
	return {
		meta: async () => ({ universe: Object.keys(BASE_PRICE).map((name) => ({ name, szDecimals: 2 })) }),
		allMids: async () => ({}),
		candleSnapshot: async (request: CandleRequest) => {
			const { coin, interval, startTime, endTime } = request;
			const barMs = BAR_MS[interval];
			const newest = Math.min(Math.floor(now() / barMs) * barMs, endTime);
			const oldest = Math.max(newest - 4_999 * barMs, HISTORY_START, startTime);
			const candles: object[] = [];
			for (let time = Math.ceil(oldest / barMs) * barMs; time <= newest; time += barMs) {
				const isTraded = time < (untradedSince.get(coin) ?? Infinity) || trades.has(`${coin} ${interval} ${time}`);
				if (isTraded) candles.push(toCandle(coin, interval, time));
			}
			const isFailing = matches(failing, request);
			requests.push(`${coin} ${interval}`);
			if (matches(held, request)) await new Promise<void>((resolve) => waiting.push(resolve));
			else await new Promise((resolve) => setTimeout(resolve, ANSWER_DELAY_MS));
			if (!isFailing) return candles;
			failures += 1;
			throw new Error("The probe's exchange rejects this request");
		},
	};
}

export function getSubscriptionClient() {
	return {
		candle: async (params: { coin: string; interval: string }, listener: (candle: object) => void) => {
			const subscription = { ...params, listener };
			subscriptions.add(subscription);
			return { unsubscribe: async () => subscriptions.delete(subscription) };
		},
	};
}

export function subscribeWsReconnect(listener: (generation: number) => void) {
	reconnectListeners.add(listener);
	return () => reconnectListeners.delete(listener);
}

export function useTradingViewOverlayLines() {
	return positionLines;
}

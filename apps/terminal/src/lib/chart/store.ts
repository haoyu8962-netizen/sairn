import { createStore, type StoreApi } from "zustand/vanilla";
import type { Bar, SubscribeBarsCallback } from "@/types/charting_library";
import type { CandleInterval } from "./resolution";
import {
	clearCooldownTimer,
	clearReconnectTimer,
	runUnsubscribe,
	type StreamRuntime,
	type SubscribeContext,
	startSubscription,
} from "./subscribe-with-reconnect";

type CandleListener = {
	id: string;
	onTick: SubscribeBarsCallback;
	onResetCache: () => void;
};

type CandleStream = {
	listeners: Map<string, CandleListener>;
	lastBar?: Bar;
};

export type CandleStoreState = {
	streams: Record<string, CandleStream>;
	subscribe: (
		streamKey: string,
		coin: string,
		interval: CandleInterval,
		listenerId: string,
		onTick: SubscribeBarsCallback,
		onResetCache: () => void,
	) => void;
	unsubscribe: (streamKey: string, listenerId: string) => void;
	invalidateStream: (streamKey: string) => void;
};

export type CandleStore = StoreApi<CandleStoreState>;

const STREAM_RELEASE_DELAY_MS = 5_000;

function streamKey(coin: string, interval: CandleInterval): string {
	return `${coin}:${interval}`;
}

export function createCandleStore(): CandleStore {
	const runtime = new Map<string, StreamRuntime>();

	const clearReleaseTimer = (entry: StreamRuntime) => {
		if (entry.releaseTimer) {
			clearTimeout(entry.releaseTimer);
			entry.releaseTimer = undefined;
		}
	};

	return createStore<CandleStoreState>((set, get) => {
		const releaseStream = (key: string) => {
			const stream = get().streams[key];
			if (stream && stream.listeners.size > 0) return;

			set((state) => {
				const current = state.streams[key];
				if (current && current.listeners.size > 0) return state;
				const { [key]: _, ...rest } = state.streams;
				return { streams: rest };
			});

			const runtimeEntry = runtime.get(key);
			if (!runtimeEntry) return;

			clearReleaseTimer(runtimeEntry);
			clearReconnectTimer(runtimeEntry);
			clearCooldownTimer(runtimeEntry);

			const subscription = runtimeEntry.subscription;
			runtimeEntry.subscription = undefined;
			runtimeEntry.promise = undefined;

			runtime.delete(key);

			if (subscription) {
				runUnsubscribe(subscription);
			}
		};

		return {
			streams: {},

			subscribe: (key, coin, interval, listenerId, onTick, onResetCache) => {
				const listener: CandleListener = { id: listenerId, onTick, onResetCache };

				set((state) => {
					const existing = state.streams[key];
					if (existing) {
						const prevListener = existing.listeners.get(listenerId);
						if (
							prevListener &&
							prevListener.onTick === listener.onTick &&
							prevListener.onResetCache === listener.onResetCache
						) {
							return state;
						}
						const listeners = new Map(existing.listeners);
						listeners.set(listenerId, listener);
						return {
							streams: { ...state.streams, [key]: { ...existing, listeners } },
						};
					}

					return { streams: { ...state.streams, [key]: { listeners: new Map([[listenerId, listener]]) } } };
				});

				let runtimeEntry = runtime.get(key);
				if (!runtimeEntry) {
					runtimeEntry = {
						reconnectAttempts: 0,
						recoveryGeneration: 0,
						recoveredGeneration: 0,
						awaitingFirstCandle: false,
						coin,
						interval,
					};
					runtime.set(key, runtimeEntry);
				} else {
					runtimeEntry.coin = coin;
					runtimeEntry.interval = interval;
				}

				clearReleaseTimer(runtimeEntry);
				clearReconnectTimer(runtimeEntry);
				clearCooldownTimer(runtimeEntry);

				const ctx: SubscribeContext = {
					key,
					runtime,
					hasListeners: () => {
						const stream = get().streams[key];
						return !!stream && stream.listeners.size > 0;
					},
					onCandle: (bar) => {
						const current = get().streams[key];
						if (!current) return;
						set((state) => ({ streams: { ...state.streams, [key]: { ...current, lastBar: bar } } }));
						for (const l of current.listeners.values()) {
							l.onTick(bar);
						}
					},
					onError: () => get().invalidateStream(key),
					onResetListeners: () => {
						const current = get().streams[key];
						if (!current) return;
						for (const entry of current.listeners.values()) {
							try {
								entry.onResetCache();
							} catch {}
						}
					},
				};

				if (runtimeEntry.subscription || runtimeEntry.promise) {
					setTimeout(() => {
						const stream = get().streams[key];
						const current = stream?.listeners.get(listenerId);
						if (!stream || !current || current.onTick !== onTick || current.onResetCache !== onResetCache) return;
						if (stream.lastBar) current.onTick(stream.lastBar);
					}, 0);
					return;
				}

				startSubscription(ctx);
			},

			unsubscribe: (key, listenerId) => {
				const stream = get().streams[key];
				if (!stream || !stream.listeners.has(listenerId)) return;

				const listeners = new Map(stream.listeners);
				listeners.delete(listenerId);

				if (listeners.size === 0) {
					set((state) => {
						const current = state.streams[key];
						if (!current) return state;
						return { streams: { ...state.streams, [key]: { ...current, listeners } } };
					});

					const runtimeEntry = runtime.get(key);
					if (runtimeEntry) {
						clearReconnectTimer(runtimeEntry);
						clearCooldownTimer(runtimeEntry);
						clearReleaseTimer(runtimeEntry);
						runtimeEntry.releaseTimer = setTimeout(() => releaseStream(key), STREAM_RELEASE_DELAY_MS);
					}
				} else {
					set((state) => ({
						streams: { ...state.streams, [key]: { ...stream, listeners } },
					}));
				}
			},

			invalidateStream: (key) => {
				set((state) => {
					const stream = state.streams[key];
					if (!stream || stream.lastBar === undefined) return state;
					return {
						streams: { ...state.streams, [key]: { ...stream, lastBar: undefined } },
					};
				});
			},
		};
	});
}

let candleStoreInstance: CandleStore | null = null;

export function getCandleStore(): CandleStore {
	if (!candleStoreInstance) {
		candleStoreInstance = createCandleStore();
	}
	return candleStoreInstance;
}

export { streamKey };

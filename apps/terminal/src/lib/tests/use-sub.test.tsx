// @vitest-environment jsdom

import type { L2BookWsEvent, TradesWsEvent } from "@nktkas/hyperliquid";
import {
	type CompactSubscriptionClient,
	markFrameReceivedAt,
	OversizedWebSocketPayloadError,
	type SubscriptionResult,
} from "@sairn/hl-react";
import { useSubscription } from "@sairn/hl-react/hooks/useSubscription";
import { useSub } from "@sairn/hl-react/hooks/utils/useSub";
import { HyperliquidContext, type HyperliquidContextValue, HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore, getStoreInternals, type HyperliquidStore } from "@sairn/hl-react/store";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function createFakeSubscription() {
	return {
		subscribe: async () => ({
			unsubscribe: async () => {},
		}),
	};
}

describe("useSub hook surface", () => {
	let store: HyperliquidStore;
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(async () => {
		vi.useFakeTimers();
		vi.resetModules();
		Object.defineProperty(document, "hidden", { value: false, configurable: true });
		store = createHyperliquidStore({ ssr: false, triggerReconnect: vi.fn() });
		container = document.createElement("div");
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.useRealTimers();
		Object.defineProperty(document, "hidden", { value: false, configurable: true });
	});

	function Wrapper({ children }: { children: ReactNode }) {
		return createElement(HyperliquidStoreContext.Provider, { value: store }, children);
	}

	function FullWrapper({ children, subscription }: { children: ReactNode; subscription: CompactSubscriptionClient }) {
		const value: HyperliquidContextValue = {
			info: {} as HyperliquidContextValue["info"],
			subscription,
			env: "Testnet",
			isTestnet: true,
			builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
			clientKey: "0x0000000000000000000000000000000000000000",
			sessionMode: "wallet",
			exchangeLifecycle: { id: Symbol("use-sub-test-provider"), active: true },
			exchangeSession: {
				id: Symbol("use-sub-test-session"),
				env: "Testnet",
				clientKey: "0x0000000000000000000000000000000000000000",
				sessionMode: "wallet",
				active: true,
			},
			enforceLegalActions: false,
		};

		return createElement(
			HyperliquidStoreContext.Provider,
			{ value: store },
			createElement(HyperliquidContext.Provider, { value }, children),
		);
	}

	it("acquires on mount and releases on unmount", async () => {
		const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "ETH" }]);
		const { subscribe } = createFakeSubscription();

		function Consumer() {
			useSub(key, () => subscribe(), {});
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		const runtime = getStoreInternals(store).subscriptionRuntime;
		expect(runtime.has(key)).toBe(true);
		expect(runtime.get(key)?.refCount).toBe(1);

		act(() => {
			root.render(createElement(Wrapper, null, null));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(runtime.has(key)).toBe(false);
	});

	it.each([
		{ method: "bbo", throttleMs: 16 },
		{ method: "allMids", throttleMs: undefined },
	])("ignores a delayed old $method listener after same-key reacquisition", async ({ method, throttleMs }) => {
		const params = method === "allMids" ? { dex: "" } : { coin: "ETH" };
		const key = JSON.stringify(["hl", "subscription", method, params]);
		const listeners: Array<(data: { sequence: number }) => void> = [];
		let captured: { data: { sequence: number } | undefined; status: string } = {
			data: undefined,
			status: "idle",
		};
		const subscribe = vi.fn(async (listener: (data: { sequence: number }) => void) => {
			listeners.push(listener);
			return { unsubscribe: vi.fn(async () => {}) };
		});

		function Consumer() {
			const result = useSub(key, subscribe, { throttleMs });
			captured = { data: result.data, status: result.status };
			return null;
		}

		act(() => {
			root.render(<Wrapper>{createElement(Consumer, { key: "old" })}</Wrapper>);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => {
			root.render(<Wrapper>{createElement(Consumer, { key: "current" })}</Wrapper>);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(listeners).toHaveLength(2);
		expect(captured).toEqual({ data: undefined, status: "active" });

		act(() => listeners[0]?.({ sequence: 1 }));
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toEqual({ data: undefined, status: "active" });

		act(() => listeners[1]?.({ sequence: 2 }));
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toEqual({ data: { sequence: 2 }, status: "active" });
	});

	it("keeps a shared throttled runtime live when its acquiring consumer unmounts", async () => {
		vi.setSystemTime(1_000);
		const key = JSON.stringify(["hl", "subscription", "bbo", { coin: "ETH" }]);
		const listeners: Array<(data: { sequence: number }) => void> = [];
		const unsubscribe = vi.fn(async () => {});
		const setSubscriptionData = vi.spyOn(store.getState(), "setSubscriptionData");
		const captured: Record<string, { sequence: number } | undefined> = {};
		const subscribe = vi.fn(async (listener: (data: { sequence: number }) => void) => {
			listeners.push(listener);
			return { unsubscribe };
		});

		function Consumer({ consumer }: { consumer: string }) {
			captured[consumer] = useSub<{ sequence: number }>(key, subscribe, { throttleMs: 16 }).data;
			return null;
		}

		act(() => {
			root.render(
				<Wrapper>
					<Consumer key="owner" consumer="owner" />
					<Consumer key="shared" consumer="shared" />
				</Wrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));
		expect(listeners).toHaveLength(1);

		act(() => listeners[0]?.({ sequence: 1 }));
		expect(captured.shared).toEqual({ sequence: 1 });

		act(() => listeners[0]?.({ sequence: 2 }));
		expect(captured.shared).toEqual({ sequence: 1 });

		act(() => {
			root.render(
				<Wrapper>
					<Consumer key="shared" consumer="shared" />
				</Wrapper>,
			);
		});
		expect(unsubscribe).not.toHaveBeenCalled();
		expect(getStoreInternals(store).subscriptionRuntime.get(key)?.refCount).toBe(1);

		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured.shared).toEqual({ sequence: 2 });
		expect(setSubscriptionData).toHaveBeenCalledTimes(2);

		act(() => listeners[0]?.({ sequence: 3 }));
		act(() => {
			root.render(<Wrapper>{null}</Wrapper>);
		});
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(setSubscriptionData).toHaveBeenCalledTimes(2);
	});

	it("drops queued throttled data instead of flushing it during cleanup", async () => {
		vi.setSystemTime(1_000);
		const key = JSON.stringify(["hl", "subscription", "bbo", { coin: "ETH" }]);
		const listeners: Array<(data: { sequence: number }) => void> = [];
		const setSubscriptionData = vi.spyOn(store.getState(), "setSubscriptionData");

		function Consumer() {
			useSub<{ sequence: number }>(
				key,
				async (listener) => {
					listeners.push(listener);
					return { unsubscribe: vi.fn(async () => {}) };
				},
				{ throttleMs: 16 },
			);
			return null;
		}

		act(() => {
			root.render(<Wrapper>{createElement(Consumer)}</Wrapper>);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => listeners[0]?.({ sequence: 1 }));
		expect(setSubscriptionData).toHaveBeenCalledTimes(1);
		setSubscriptionData.mockClear();

		act(() => listeners[0]?.({ sequence: 2 }));
		expect(setSubscriptionData).not.toHaveBeenCalled();

		act(() => {
			root.render(<Wrapper>{null}</Wrapper>);
		});
		expect(setSubscriptionData).not.toHaveBeenCalled();

		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(setSubscriptionData).not.toHaveBeenCalled();
	});

	it("exposes isStale that flips with store state", async () => {
		const key = JSON.stringify(["hl", "subscription", "allMids", { dex: "" }]);
		const { subscribe } = createFakeSubscription();
		let captured: { isStale: boolean; status: string } = { isStale: false, status: "idle" };

		function Consumer() {
			const result = useSub(key, () => subscribe(), {});
			captured = { isStale: result.isStale, status: result.status };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => {
			store.getState().setSubscriptionData(key, { mids: {} });
		});
		expect(captured.isStale).toBe(false);

		await act(() => vi.advanceTimersByTimeAsync(25_000));

		expect(captured.isStale).toBe(true);

		act(() => {
			store.getState().setSubscriptionData(key, { mids: { BTC: "1" } });
		});
		expect(captured.isStale).toBe(false);

		act(() => {
			root.render(createElement(Wrapper, null, null));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));
	});

	it("plumbs maxStaleMs override to the store", async () => {
		const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "SOL" }]);
		const { subscribe } = createFakeSubscription();
		let captured = { isStale: false };

		function Consumer() {
			const result = useSub(key, () => subscribe(), { maxStaleMs: 5_000 });
			captured = { isStale: result.isStale };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => {
			store.getState().setSubscriptionData(key, {});
		});

		await act(() => vi.advanceTimersByTimeAsync(5_000));
		expect(captured.isStale).toBe(false);

		await act(() => vi.advanceTimersByTimeAsync(5_000));
		expect(captured.isStale).toBe(true);

		act(() => {
			root.render(createElement(Wrapper, null, null));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));
	});

	it("does not subscribe when enabled is false", async () => {
		const key = JSON.stringify(["hl", "subscription", "trades", { coin: "ETH" }]);
		const { subscribe } = createFakeSubscription();

		function Consumer() {
			useSub(key, () => subscribe(), { enabled: false });
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		const runtime = getStoreInternals(store).subscriptionRuntime;
		expect(runtime.has(key)).toBe(false);
		expect(store.getState().subscriptions[key]).toBeUndefined();

		act(() => {
			root.render(createElement(Wrapper, null, null));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));
	});

	it("keeps oversized account payloads instead of silently dropping balances", async () => {
		const key = JSON.stringify(["hl", "subscription", "openOrders", { user: "0xabc" }]);
		let emit: ((data: { orders: string[] }) => void) | undefined;
		let captured: { data: { orders: string[] } | undefined; status: string } = {
			data: undefined,
			status: "idle",
		};

		function Consumer() {
			const result = useSub<{ orders: string[] }>(
				key,
				async (listener) => {
					emit = listener;
					return { unsubscribe: async () => {} };
				},
				{ maxPayloadBytes: 1 },
			);
			captured = { data: result.data, status: result.status };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => emit?.({ orders: ["large-account-payload"] }));

		expect(captured.status).toBe("active");
		expect(captured.data).toEqual({ orders: ["large-account-payload"] });
	});

	it("surfaces oversized market payloads as observable subscription errors", async () => {
		const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "ETH" }]);
		let emit: ((data: { levels: string[] }) => void) | undefined;
		let captured: { error: unknown; status: string } = { error: undefined, status: "idle" };

		function Consumer() {
			const result = useSub<{ levels: string[] }>(
				key,
				async (listener) => {
					emit = listener;
					return { unsubscribe: async () => {} };
				},
				{ maxPayloadBytes: 1 },
			);
			captured = { error: result.error, status: result.status };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => emit?.({ levels: ["large-market-payload"] }));

		expect(captured.status).toBe("error");
		expect(captured.error).toBeInstanceOf(OversizedWebSocketPayloadError);
	});

	it.each(["l2Book", "bbo"])("does not apply queued %s data after the SDK reports an error", async (method) => {
		const key = JSON.stringify(["hl", "subscription", method, { coin: "ETH" }]);
		let emit: ((data: { sequence: number }) => void) | undefined;
		let reportError: ((error: unknown) => void) | undefined;
		let captured: { data: { sequence: number } | undefined; status: string } = {
			data: undefined,
			status: "idle",
		};

		function Consumer() {
			const result = useSub<{ sequence: number }>(
				key,
				async (listener, failureOptions) => {
					emit = listener;
					reportError = failureOptions?.onError;
					return { unsubscribe: async () => {} };
				},
				{ throttleMs: 16 },
			);
			captured = { data: result.data, status: result.status };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => emit?.({ sequence: 1 }));
		expect(captured.data).toEqual({ sequence: 1 });
		act(() => emit?.({ sequence: 2 }));
		act(() => reportError?.(new Error("socket failed")));

		expect(captured).toEqual({ data: undefined, status: "error" });
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toEqual({ data: undefined, status: "error" });
	});

	it.each(["l2Book", "bbo"])("does not apply queued %s data after the subscribe promise rejects", async (method) => {
		const key = JSON.stringify(["hl", "subscription", method, { coin: "ETH" }]);
		let emit: ((data: { sequence: number }) => void) | undefined;
		let rejectSubscription: ((error: unknown) => void) | undefined;
		let captured: { data: { sequence: number } | undefined; status: string } = {
			data: undefined,
			status: "idle",
		};

		function Consumer() {
			const result = useSub<{ sequence: number }>(
				key,
				(listener) => {
					emit = listener;
					return new Promise((_, reject) => {
						rejectSubscription = reject;
					});
				},
				{ throttleMs: 16 },
			);
			captured = { data: result.data, status: result.status };
			return null;
		}

		act(() => {
			root.render(createElement(Wrapper, null, createElement(Consumer)));
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => emit?.({ sequence: 1 }));
		expect(captured.data).toEqual({ sequence: 1 });
		act(() => emit?.({ sequence: 2 }));
		await act(async () => rejectSubscription?.(new Error("subscribe failed")));

		expect(captured).toEqual({ data: undefined, status: "error" });
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toEqual({ data: undefined, status: "error" });
	});

	it("uses refreshKey to resubscribe without changing SDK params", async () => {
		const unsubscribes: Array<ReturnType<typeof vi.fn>> = [];
		const l2Book = vi.fn(async (..._args: unknown[]) => {
			const unsubscribe = vi.fn(async () => {});
			unsubscribes.push(unsubscribe);
			return {
				unsubscribe,
			};
		});
		const subscription = { l2Book } as unknown as CompactSubscriptionClient;

		function Consumer({ refreshKey }: { refreshKey: string }) {
			useSubscription("l2Book", { coin: "ETH" }, { refreshKey });
			return null;
		}

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer refreshKey="ledger-a" />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(l2Book).toHaveBeenCalledTimes(1);

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer refreshKey="ledger-b" />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(unsubscribes[0]).toHaveBeenCalledTimes(1);
		expect(l2Book).toHaveBeenCalledTimes(2);
		expect(l2Book.mock.calls.map(([params]) => params)).toEqual([{ coin: "ETH" }, { coin: "ETH" }]);

		act(() => {
			root.render(<FullWrapper subscription={subscription}>{null}</FullWrapper>);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));
	});

	it("shares one public market subscription group across consumers", async () => {
		const allDexsAssetCtxsUnsubscribe = vi.fn(async () => {});
		const spotAssetCtxsUnsubscribe = vi.fn(async () => {});
		const fastAssetCtxsUnsubscribe = vi.fn(async () => {});
		const allDexsAssetCtxs = vi.fn(async () => ({ unsubscribe: allDexsAssetCtxsUnsubscribe }));
		const spotAssetCtxs = vi.fn(async () => ({ unsubscribe: spotAssetCtxsUnsubscribe }));
		const fastAssetCtxs = vi.fn(async () => ({ unsubscribe: fastAssetCtxsUnsubscribe }));
		const subscription = {
			allDexsAssetCtxs,
			spotAssetCtxs,
			fastAssetCtxs,
		} as unknown as CompactSubscriptionClient;
		const methods = ["allDexsAssetCtxs", "spotAssetCtxs", "fastAssetCtxs"] as const;
		const keys = methods.map((method) => JSON.stringify(["hl", "subscription", method, {}]));

		function MarketSubscriptions() {
			useSubscription("allDexsAssetCtxs", undefined);
			useSubscription("spotAssetCtxs", undefined);
			useSubscription("fastAssetCtxs", undefined);
			return null;
		}

		function Consumers({ first, second }: { first: boolean; second: boolean }) {
			return (
				<FullWrapper subscription={subscription}>
					{first ? <MarketSubscriptions key="first" /> : null}
					{second ? <MarketSubscriptions key="second" /> : null}
				</FullWrapper>
			);
		}

		act(() => root.render(<Consumers first second />));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(allDexsAssetCtxs).toHaveBeenCalledOnce();
		expect(spotAssetCtxs).toHaveBeenCalledOnce();
		expect(fastAssetCtxs).toHaveBeenCalledOnce();
		const runtime = getStoreInternals(store).subscriptionRuntime;
		for (const key of keys) expect(runtime.get(key)?.refCount).toBe(2);

		act(() => root.render(<Consumers first={false} second />));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(allDexsAssetCtxsUnsubscribe).not.toHaveBeenCalled();
		expect(spotAssetCtxsUnsubscribe).not.toHaveBeenCalled();
		expect(fastAssetCtxsUnsubscribe).not.toHaveBeenCalled();
		for (const key of keys) expect(runtime.get(key)?.refCount).toBe(1);

		act(() => root.render(<Consumers first={false} second={false} />));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(allDexsAssetCtxsUnsubscribe).toHaveBeenCalledOnce();
		expect(spotAssetCtxsUnsubscribe).toHaveBeenCalledOnce();
		expect(fastAssetCtxsUnsubscribe).toHaveBeenCalledOnce();
		for (const key of keys) expect(runtime.has(key)).toBe(false);
	});

	it("filters SDK l2Book channel cross-talk before it reaches the shared store", async () => {
		let emit: ((event: L2BookWsEvent) => void) | undefined;
		let captured: L2BookWsEvent | undefined;
		const l2Book = vi.fn(async (_params: unknown, listener: (event: L2BookWsEvent) => void) => {
			emit = listener;
			return { unsubscribe: vi.fn(async () => {}) };
		});
		const subscription = { l2Book } as unknown as CompactSubscriptionClient;

		function Consumer() {
			captured = useSubscription("l2Book", { coin: "ETH", fast: true }).data;
			return null;
		}

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => emit?.({ coin: "ETH", levels: [[], []], time: 1 }));
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toBeUndefined();

		act(() => emit?.({ coin: "ETH", fast: true, levels: [[], []], time: 2 }));
		await act(() => vi.advanceTimersByTimeAsync(16));
		expect(captured).toMatchObject({ coin: "ETH", fast: true, time: 2 });
	});

	it("resets accumulating data when subscription params change", async () => {
		const listeners = new Map<string, (event: TradesWsEvent) => void>();
		const trades = vi.fn(async (params: { coin: string }, listener: (event: TradesWsEvent) => void) => {
			listeners.set(params.coin, listener);
			return { unsubscribe: vi.fn(async () => {}) };
		});
		const subscription = { trades } as unknown as CompactSubscriptionClient;
		let captured: TradesWsEvent | undefined;

		function Consumer({ coin }: { coin: string }) {
			captured = useSubscription("trades", { coin }).data;
			return null;
		}

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer coin="ETH" />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => {
			listeners.get("ETH")?.([
				{
					coin: "ETH",
					side: "B",
					px: "3000",
					sz: "1",
					hash: "0xeth",
					time: 1,
					tid: 1,
					users: ["0xbuyer", "0xseller"],
				},
			]);
		});
		expect(captured?.map((trade) => trade.coin)).toEqual(["ETH"]);

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer coin="BTC" />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		act(() => {
			listeners.get("BTC")?.([
				{
					coin: "BTC",
					side: "A",
					px: "64000",
					sz: "0.1",
					hash: "0xbtc",
					time: 2,
					tid: 2,
					users: ["0xbuyer", "0xseller"],
				},
			]);
		});
		expect(captured?.map((trade) => trade.coin)).toEqual(["BTC"]);
	});

	describe("when the first consumer of a shared key moves to another market", () => {
		type Listener = (event: unknown) => void;
		interface ServerSubscription {
			coin: string;
			listener: Listener;
			fail: () => void;
		}

		function setHidden(hidden: boolean) {
			Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
			document.dispatchEvent(new Event("visibilitychange"));
		}

		function createServer(method: "activeAssetCtx" | "bbo" | "trades") {
			const live = new Set<ServerSubscription>();
			const requested: string[] = [];
			const subscribe = async (
				params: { coin: string },
				listener: Listener,
				options?: { onError?: (error: unknown) => void },
			) => {
				requested.push(params.coin);
				const entry: ServerSubscription = {
					coin: params.coin,
					listener,
					fail: () => {
						live.delete(entry);
						options?.onError?.(new Error("subscription failed"));
					},
				};
				live.add(entry);
				return { unsubscribe: async () => void live.delete(entry) };
			};
			return {
				client: { [method]: subscribe } as unknown as CompactSubscriptionClient,
				live,
				requested,
				send: (createEvent: (coin: string) => unknown) => {
					for (const entry of [...live]) entry.listener(createEvent(entry.coin));
				},
			};
		}

		function setup(method: "activeAssetCtx" | "bbo" | "trades") {
			const server = createServer(method);
			const seen: { page?: unknown; dialog?: unknown } = {};

			function Page({ coin }: { coin: string }) {
				seen.page = useSubscription(method, { coin }).data;
				return null;
			}

			function Dialog() {
				seen.dialog = useSubscription(method, { coin: "BTC" }).data;
				return null;
			}

			async function show(coin: string, dialogOpen: boolean) {
				act(() => {
					root.render(
						<FullWrapper subscription={server.client}>
							<Page coin={coin} />
							{dialogOpen ? <Dialog /> : null}
						</FullWrapper>,
					);
				});
				await act(() => vi.advanceTimersByTimeAsync(0));
			}

			return { ...server, seen, show };
		}

		it("resubscribes the market the key names after the page was suspended", async () => {
			const { requested, seen, send, show } = setup("activeAssetCtx");
			const createEvent = (coin: string) => ({ coin, ctx: { markPx: coin === "BTC" ? "100000" : "3000" } });

			await show("BTC", true);
			await show("ETH", true);
			act(() => send(createEvent));
			expect(seen.dialog).toMatchObject({ coin: "BTC", ctx: { markPx: "100000" } });

			act(() => setHidden(true));
			await act(() => vi.advanceTimersByTimeAsync(12_000));
			act(() => setHidden(false));
			await act(() => vi.advanceTimersByTimeAsync(0));
			act(() => send(createEvent));

			expect(requested.slice(2).sort()).toEqual(["BTC", "ETH"]);
			expect(seen.dialog).toMatchObject({ coin: "BTC", ctx: { markPx: "100000" } });
			expect(seen.page).toMatchObject({ coin: "ETH", ctx: { markPx: "3000" } });

			await show("BTC", true);
			await show("BTC", false);
			act(() => send(createEvent));
			expect(seen.page).toMatchObject({ coin: "BTC", ctx: { markPx: "100000" } });
		});

		it.each(["activeAssetCtx", "bbo"] as const)(
			"retries a failed %s subscription for the same market",
			async (method) => {
				const { live, requested, seen, send, show } = setup(method);

				await show("BTC", true);
				await show("ETH", true);
				expect(requested).toEqual(["BTC", "ETH"]);

				act(() => [...live].find((entry) => entry.coin === "BTC")?.fail());
				await act(() => vi.advanceTimersByTimeAsync(5_000));
				expect(requested).toEqual(["BTC", "ETH", "BTC"]);

				act(() => send((coin) => ({ coin })));
				await act(() => vi.advanceTimersByTimeAsync(16));
				expect(seen.dialog).toEqual({ coin: "BTC" });
				expect(seen.page).toEqual({ coin: "ETH" });
			},
		);

		it("accumulates each market's trades separately", async () => {
			const { seen, send, show } = setup("trades");
			let tid = 0;
			const createEvent = (coin: string) => [{ coin, time: ++tid, tid }];
			const coins = (value: unknown) => (value as Array<{ coin: string }>).map((trade) => trade.coin);

			await show("BTC", true);
			act(() => send(createEvent));
			await show("ETH", true);
			act(() => send(createEvent));

			expect(coins(seen.dialog)).toEqual(["BTC", "BTC"]);
			expect(coins(seen.page)).toEqual(["ETH"]);

			await show("BTC", true);
			act(() => send(createEvent));
			expect(coins(seen.page)).toEqual(["BTC", "BTC", "BTC"]);
		});

		it("keeps trades that arrive for the left market out of the next market's list", async () => {
			const listeners = new Map<string, Listener>();
			const subscription = {
				trades: ({ coin }: { coin: string }, listener: Listener) => {
					listeners.set(coin, listener);
					return new Promise(() => {});
				},
			} as unknown as CompactSubscriptionClient;
			let trades: Array<{ coin: string }> | undefined;

			function Panel({ coin }: { coin: string }) {
				trades = useSubscription("trades", { coin }).data;
				return null;
			}

			for (const coin of ["BTC", "ETH"]) {
				act(() => {
					root.render(
						<FullWrapper subscription={subscription}>
							<Panel coin={coin} />
						</FullWrapper>,
					);
				});
			}
			act(() => listeners.get("BTC")?.([{ coin: "BTC", time: 2, tid: 2 }]));
			act(() => listeners.get("ETH")?.([{ coin: "ETH", time: 1, tid: 1 }]));

			expect(trades?.map((trade) => trade.coin)).toEqual(["ETH"]);
		});
	});

	it("keeps a replayed frame's original receipt time through confirmation and staleness", async () => {
		const receivedAt = Date.now() - 20_000;
		const monotonicReceivedAt = performance.now() - 20_000;
		const l2Book = vi.fn(async (_params: unknown, listener: (data: unknown) => void) => {
			const frame = { coin: "ETH", levels: [[], []], time: 1 };
			markFrameReceivedAt(frame, receivedAt, monotonicReceivedAt);
			listener(frame);
			return { unsubscribe: vi.fn(async () => {}) };
		});
		const subscription = { l2Book } as unknown as CompactSubscriptionClient;
		let result: SubscriptionResult<unknown> | undefined;
		function Consumer() {
			result = useSubscription("l2Book", { coin: "ETH" });
			return null;
		}

		act(() => {
			root.render(
				<FullWrapper subscription={subscription}>
					<Consumer />
				</FullWrapper>,
			);
		});
		await act(() => vi.advanceTimersByTimeAsync(50));

		expect(result?.status).toBe("active");
		expect(result?.lastMessageAt).toBe(receivedAt);
		expect(result?.monotonicLastMessageAt).toBe(monotonicReceivedAt);
		expect(result?.isStale).toBe(true);
	});

	it.each([
		{ path: "throttled", options: {} },
		{ path: "direct", options: { throttleMs: 0 } },
	])(
		"judges a replayed frame by its monotonic receipt on the $path path when the system clock was set back before delivery",
		async ({ options }) => {
			const receivedAt = Date.now() + 60 * 60_000;
			const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "ETH" }]);
			const l2Book = vi.fn(async (_params: unknown, listener: (data: unknown) => void) => {
				const frame = { coin: "ETH", levels: [[], []], time: 1 };
				markFrameReceivedAt(frame, receivedAt, performance.now() - 20_000);
				listener(frame);
				return { unsubscribe: vi.fn(async () => {}) };
			});
			const subscription = { l2Book } as unknown as CompactSubscriptionClient;
			let result: SubscriptionResult<unknown> | undefined;
			function Consumer() {
				result = useSubscription("l2Book", { coin: "ETH" }, options);
				return null;
			}

			act(() => {
				root.render(
					<FullWrapper subscription={subscription}>
						<Consumer />
					</FullWrapper>,
				);
			});
			await act(() => vi.advanceTimersByTimeAsync(50));

			expect(result?.status).toBe("active");
			expect(result?.lastMessageAt).toBe(receivedAt);
			expect(result?.isStale).toBe(true);
			expect(getStoreInternals(store).watchdog.isStale(key)).toBe(true);
		},
	);

	it.each([
		{ method: "pac", frame: (sequence: number) => [["", [{ sequence }]]] },
		{ method: "allDexsAssetCtxs", frame: (sequence: number) => ({ ctxs: [["", [{ sequence }]]] }) },
	] as const)(
		"keeps $method contexts live across a clock rollback and not live once they go silent",
		async ({ method, frame }) => {
			let emit: ((event: unknown) => void) | undefined;
			const subscribeChannel = vi.fn(async (listener: (event: unknown) => void) => {
				emit = listener;
				return { unsubscribe: vi.fn(async () => {}) };
			});
			const subscription = { [method]: subscribeChannel } as unknown as CompactSubscriptionClient;
			let result: SubscriptionResult<unknown> | undefined;
			function Consumer() {
				result = useSubscription(method, undefined, { throttleMs: 5_000 });
				return null;
			}
			function contextsLive() {
				return result?.data !== undefined && result.status === "active" && !result.isStale;
			}

			act(() => {
				root.render(
					<FullWrapper subscription={subscription}>
						<Consumer />
					</FullWrapper>,
				);
			});
			await act(() => vi.advanceTimersByTimeAsync(0));
			act(() => emit?.(frame(0)));
			expect(contextsLive()).toBe(true);

			vi.setSystemTime(Date.now() - 60 * 60_000);
			for (let sequence = 1; sequence <= 12; sequence += 1) {
				await act(() => vi.advanceTimersByTimeAsync(5_000));
				act(() => emit?.(frame(sequence)));
			}
			await act(() => vi.advanceTimersByTimeAsync(0));

			expect(result?.data).toEqual(frame(12));
			expect(result?.lastMessageAt).toBe(Date.now());
			expect(result?.monotonicLastMessageAt).toBe(performance.now());
			expect(contextsLive()).toBe(true);

			await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));

			expect(result?.data).toEqual(frame(12));
			expect(result?.isStale).toBe(true);
			expect(contextsLive()).toBe(false);
		},
	);
});

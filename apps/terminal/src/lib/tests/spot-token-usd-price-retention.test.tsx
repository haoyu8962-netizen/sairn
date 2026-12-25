// @vitest-environment jsdom

import type { ISubscription, SubscriptionOptions as SdkSubscriptionOptions } from "@nktkas/hyperliquid";
import { type CompactSubscriptionClient, FastAssetCtxsLockedError } from "@sairn/hl-react";
import { HyperliquidContext, type HyperliquidContextValue, HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore, getStoreInternals, type HyperliquidStore } from "@sairn/hl-react/store";
import { Activity, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSpotTokenUsdPriceState } from "@/hooks/trade/use-spot-token-usd-prices";
import { useMarketsInfoInternal } from "@/lib/hyperliquid/hooks/useMarketsInfo";

vi.mock("@sairn/hl-react", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react")>()),
	canUseL2Decompression: () => true,
}));

const reportClientError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error-reporting/client", () => ({ reportClientError }));

const markets = vi.hoisted(() => ({
	builderPerp: [],
	catalogQueries: { spotMeta: { data: { tokens: [], universe: [] } } },
	error: null,
	isLoading: false,
	perp: [],
	spot: [{ kind: "spot", name: "@107", pairName: "HYPE/USDC", tokensInfo: [{ name: "HYPE" }, { name: "USDC" }] }],
}));
vi.mock("@/lib/hyperliquid/markets/use-markets", () => ({ useMarkets: () => markets }));

vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({ scope: "all" }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Listener = (event: unknown) => void;

interface Channel {
	listeners: Listener[];
	options: SdkSubscriptionOptions[];
	subscribe: ReturnType<typeof vi.fn>;
}

function createChannel(hasParams = false): Channel {
	const channel: Channel = {
		listeners: [],
		options: [],
		subscribe: vi.fn(async (...args: unknown[]): Promise<ISubscription> => {
			const [listener, options] = hasParams ? args.slice(1) : args;
			channel.listeners.push(listener as Listener);
			channel.options.push((options as SdkSubscriptionOptions | undefined) ?? {});
			return { unsubscribe: async () => {} };
		}),
	};
	return channel;
}

describe("token USD prices when the account view is hidden and shown again", () => {
	let container: HTMLDivElement;
	let root: Root;
	let store: HyperliquidStore;
	let fast: Channel;
	let allMids: Channel;
	let context: HyperliquidContextValue;
	let state: ReturnType<typeof useSpotTokenUsdPriceState>;
	let shownStatuses: string[];

	beforeEach(() => {
		reportClientError.mockReset();
		vi.useFakeTimers({ now: 1_000_000 });
		Object.defineProperty(document, "hidden", { value: false, configurable: true });
		container = document.createElement("div");
		root = createRoot(container);
		store = createHyperliquidStore({ ssr: false, triggerReconnect: vi.fn() });
		fast = createChannel();
		allMids = createChannel(true);
		shownStatuses = [];
		context = {
			info: {} as HyperliquidContextValue["info"],
			subscription: {
				pac: createChannel().subscribe,
				sac: createChannel().subscribe,
				allDexsAssetCtxs: createChannel().subscribe,
				spotAssetCtxs: createChannel().subscribe,
				fastAssetCtxs: fast.subscribe,
				allMids: allMids.subscribe,
			} as unknown as CompactSubscriptionClient,
			env: "Mainnet",
			isTestnet: false,
			builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
			clientKey: "disconnected",
			sessionMode: "wallet",
			exchangeLifecycle: { id: Symbol("token-price-test"), active: true },
			exchangeSession: {
				id: Symbol("token-price-session"),
				env: "Mainnet",
				clientKey: "disconnected",
				sessionMode: "wallet",
				active: true,
			},
			enforceLegalActions: false,
		};
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	function PageMarkets() {
		useMarketsInfoInternal({ alwaysSubscribeAll: true });
		return null;
	}

	function AccountView() {
		state = useSpotTokenUsdPriceState(true);
		shownStatuses.push(state.status);
		return null;
	}

	async function show(tab: "account" | "trade") {
		await act(async () => {
			root.render(
				<HyperliquidStoreContext.Provider value={store}>
					<HyperliquidContext.Provider value={context}>
						<PageMarkets />
						<Activity mode={tab === "account" ? "visible" : "hidden"}>
							<AccountView />
						</Activity>
					</HyperliquidContext.Provider>
				</HyperliquidStoreContext.Provider>,
			);
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	async function emit(channel: Channel, event: unknown) {
		await act(async () => {
			channel.listeners.at(-1)?.(event);
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	it("shows current prices at once on return, without another frame or subscription", async () => {
		await show("account");
		expect(state.status).toBe("loading");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		expect(state).toMatchObject({ status: "success", prices: { HYPE: "30" } });

		await show("trade");
		await emit(fast, { "@107": { midPx: "31" } });
		shownStatuses = [];
		await show("account");

		expect(new Set(shownStatuses)).toEqual(new Set(["success"]));
		expect(state.prices.HYPE).toBe("31");
		expect(fast.subscribe).toHaveBeenCalledOnce();
		expect(allMids.subscribe).not.toHaveBeenCalled();
		const fastEntries = [...getStoreInternals(store).subscriptionRuntime].filter(([key]) =>
			key.includes("fastAssetCtxs"),
		);
		expect(fastEntries.map(([, runtime]) => runtime.refCount)).toEqual([2]);
	});

	it("does not present prices that went stale while the view was hidden as current", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		await show("trade");
		await act(() => vi.advanceTimersByTimeAsync(16_000));
		shownStatuses = [];
		await show("account");

		expect(shownStatuses).not.toContain("success");
	});

	it("takes prices from allMids once the fast stream is locked, and reports it once", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		await act(async () => {
			fast.options[0]?.onError?.(new FastAssetCtxsLockedError("invalid_frame"));
			await vi.advanceTimersByTimeAsync(0);
		});

		expect(state).toEqual({ prices: {}, status: "loading" });
		expect(allMids.subscribe).toHaveBeenCalledOnce();
		expect(allMids.subscribe.mock.calls[0]?.[0]).toEqual({ dex: "ALL_DEXS" });
		await emit(allMids, { mids: { "@107": "32" } });

		expect(state).toMatchObject({ status: "success", prices: { HYPE: "32" } });
		expect(fast.subscribe).toHaveBeenCalledOnce();
	});
});

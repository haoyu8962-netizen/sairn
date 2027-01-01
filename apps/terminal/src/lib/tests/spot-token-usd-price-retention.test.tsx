// @vitest-environment jsdom

import type { ISubscription, SubscriptionOptions as SdkSubscriptionOptions } from "@nktkas/hyperliquid";
import { type CompactSubscriptionClient, FastAssetCtxsLockedError } from "@sairn/hl-react";
import { HyperliquidContext, type HyperliquidContextValue, HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore, getStoreInternals, type HyperliquidStore } from "@sairn/hl-react/store";
import { Activity, act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountBalances } from "@/hooks/trade/use-account-balances";
import { useAccountOverview } from "@/hooks/trade/use-account-overview";
import { useBalanceRows } from "@/hooks/trade/use-balance-rows";
import { MarketsInfoProvider } from "@/lib/hyperliquid/hooks/MarketsInfoProvider";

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
	getToken: (name: string) => (name === "USDC" ? { index: 0, name } : undefined),
	isLoading: false,
	perp: [],
	spot: [{ kind: "spot", name: "@107", pairName: "HYPE/USDC", tokensInfo: [{ name: "HYPE" }, { name: "USDC" }] }],
}));
vi.mock("@/lib/hyperliquid/markets/use-markets", () => ({ useMarkets: () => markets }));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => unknown }) =>
		select({ location: { pathname: "/trade/BTC" } }),
}));

vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({ scope: "all" }),
}));

const balances = vi.hoisted(
	(): AccountBalances => ({
		accountAbstraction: "unifiedAccount",
		allDexClearinghouseStates: [],
		crossMaintenanceMarginUsed: "0",
		dex: "",
		hasAllDexsSnapshot: true,
		hasOwnerBalanceSnapshots: true,
		hasError: false,
		hasSpotStateSnapshot: true,
		isDataStale: false,
		isLoading: false,
		isPerpStateStale: false,
		isSpotStateStale: false,
		marginSummary: { accountValue: "0", totalMarginUsed: "0", totalNtlPos: "0", totalRawUsd: "0" },
		perpPositions: [],
		perpsAtOpenInterestCap: null,
		perpStateReceivedAt: 1,
		perpStateStatus: "success",
		perpSummary: { accountValue: "0", totalMarginUsed: "0", totalNtlPos: "0", totalRawUsd: "0" },
		portfolioMarginRatio: null,
		spotAvailableAfterMaintenance: [],
		spotBalances: [
			{ coin: "USDC", token: 0, total: "100", hold: "0", entryNtl: "0" },
			{ coin: "HYPE", token: 150, total: "2", hold: "0", entryNtl: "40" },
		],
		spotStateReceivedAt: 1,
		spotStateStatus: "success",
		snapshotAvailability: { perpStateStatus: "success", isDataStale: false, isLoading: false, hasError: false },
		withdrawable: "0",
	}),
);
vi.mock("@/hooks/trade/use-account-balances", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/trade/use-account-balances")>()),
	useDefaultDexBalances: () => balances,
	useSelectedDexBalances: () => balances,
}));
vi.mock("@/hooks/trade/use-account-mode-setup", () => ({ useAccountModeSetupKind: () => "not-applicable" }));
vi.mock("@/hooks/trade/use-active-asset-data", () => ({
	useActiveAssetData: () => ({ data: undefined, market: undefined, status: "idle" }),
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x0000000000000000000000000000000000000001", isConnected: true }),
}));
vi.mock("@/lib/hyperliquid", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid")>()),
	useInfo: () => ({ data: undefined, dataUpdatedAt: 0, isSuccess: false }),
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

interface Shown {
	equity: string | null;
	hypeValue: string | null | undefined;
	status: string;
}

describe("token USD prices when the account view is hidden and shown again", () => {
	let container: HTMLDivElement;
	let root: Root;
	let store: HyperliquidStore;
	let fast: Channel;
	let allMids: Channel;
	let context: HyperliquidContextValue;
	let shown: Shown[];

	beforeEach(() => {
		reportClientError.mockReset();
		vi.useFakeTimers({ now: 1_000_000 });
		Object.defineProperty(document, "hidden", { value: false, configurable: true });
		container = document.createElement("div");
		root = createRoot(container);
		store = createHyperliquidStore({ ssr: false, triggerReconnect: vi.fn() });
		fast = createChannel();
		allMids = createChannel(true);
		shown = [];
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

	function AccountView() {
		const { accountEquityValue, status } = useAccountOverview();
		const { spotBalanceRows } = useBalanceRows();
		const hypeValue = spotBalanceRows.find((row) => row.asset === "HYPE")?.usdValue;
		shown.push({ equity: accountEquityValue, hypeValue, status });
		return null;
	}

	async function show(tab: "account" | "trade") {
		await act(async () => {
			root.render(
				<StrictMode>
					<HyperliquidStoreContext.Provider value={store}>
						<HyperliquidContext.Provider value={context}>
							<MarketsInfoProvider>
								<Activity mode={tab === "account" ? "visible" : "hidden"}>
									<AccountView />
								</Activity>
							</MarketsInfoProvider>
						</HyperliquidContext.Provider>
					</HyperliquidStoreContext.Provider>
				</StrictMode>,
			);
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	async function lockFastStream() {
		await act(async () => {
			fast.options.at(-1)?.onError?.(new FastAssetCtxsLockedError("invalid_frame"));
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	async function emit(channel: Channel, event: unknown) {
		await act(async () => {
			channel.listeners.at(-1)?.(event);
			await vi.advanceTimersByTimeAsync(0);
		});
	}

	it("shows the summary and balances at once on return, without another frame or subscription", async () => {
		await show("account");
		expect(shown.at(-1)).toMatchObject({ hypeValue: null, status: "loading" });
		await emit(fast, { "@107": { markPx: "29", midPx: "30" }, "@1": { midPx: "7" } });
		expect(shown.at(-1)).toEqual({ equity: "160", hypeValue: "60", status: "ready" });
		const subscribed = fast.subscribe.mock.calls.length;

		await show("trade");
		await emit(fast, { "@1": { midPx: "8" } });
		await emit(fast, { "@107": { midPx: "31" } });
		shown = [];
		await show("account");

		expect(shown.length).toBeGreaterThan(0);
		for (const view of shown) expect(view).toEqual({ equity: "162", hypeValue: "62", status: "ready" });
		expect(fast.subscribe).toHaveBeenCalledTimes(subscribed);
		expect(allMids.subscribe).not.toHaveBeenCalled();
		const fastEntries = [...getStoreInternals(store).subscriptionRuntime].filter(([key]) =>
			key.includes("fastAssetCtxs"),
		);
		expect(fastEntries.map(([, runtime]) => runtime.refCount)).toEqual([3]);
	});

	it("keeps the price of a token that did not change while the view was hidden", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" }, "@1": { midPx: "7" } });
		await show("trade");
		await emit(fast, { "@1": { midPx: "8" } });
		shown = [];
		await show("account");

		expect(shown.length).toBeGreaterThan(0);
		for (const view of shown) expect(view).toEqual({ equity: "160", hypeValue: "60", status: "ready" });
	});

	it("does not present prices that went stale while the view was hidden as current", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		await show("trade");
		await act(() => vi.advanceTimersByTimeAsync(16_000));
		shown = [];
		await show("account");

		expect(shown.length).toBeGreaterThan(0);
		expect(shown.map((view) => view.status)).not.toContain("ready");
	});

	it("takes prices from allMids once the fast stream is locked, and reports it once", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		shown = [];
		await lockFastStream();

		expect(shown.map((view) => view.hypeValue)).not.toContain("0");
		expect(shown.at(-1)).toMatchObject({ hypeValue: null, status: "loading" });
		expect(allMids.subscribe.mock.calls.at(-1)?.[0]).toEqual({ dex: "ALL_DEXS" });
		await emit(allMids, { mids: { "@107": "32" } });

		expect(shown.at(-1)).toEqual({ equity: "164", hypeValue: "64", status: "ready" });
		expect(reportClientError).toHaveBeenCalledOnce();
		expect(reportClientError.mock.calls[0]?.[0]).toBeInstanceOf(FastAssetCtxsLockedError);
	});

	it("falls back when the fast stream was locked while the view was hidden", async () => {
		await show("account");
		await emit(fast, { "@107": { markPx: "29", midPx: "30" } });
		await show("trade");
		fast.subscribe.mockRejectedValue(new FastAssetCtxsLockedError("invalid_frame"));
		await lockFastStream();
		shown = [];
		await show("account");
		expect(shown.length).toBeGreaterThan(0);
		expect(shown.map((view) => view.hypeValue)).not.toContain("0");
		expect(shown.map((view) => view.status)).not.toContain("ready");
		await emit(allMids, { mids: { "@107": "32" } });

		expect(shown.at(-1)).toEqual({ equity: "164", hypeValue: "64", status: "ready" });
	});
});

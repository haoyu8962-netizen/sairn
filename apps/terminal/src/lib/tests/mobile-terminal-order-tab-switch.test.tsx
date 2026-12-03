/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactNode, useLayoutEffect, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Tab = "markets" | "trade" | "account";

const mocks = vi.hoisted(() => {
	const listeners = new Set<() => void>();
	const view = { tab: "trade" as "markets" | "trade" | "account", routeMarketName: "BTC", maxBuy: "10" };
	return {
		owner: "0x1111111111111111111111111111111111111111",
		order: vi.fn(),
		twapOrder: vi.fn(),
		legalCheck: vi.fn(),
		session: { id: Symbol("mobile-tab-switch"), active: true },
		executionGuards: [] as Array<(params: never) => void>,
		view,
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		update(next: Partial<typeof view>) {
			Object.assign(view, next);
			for (const listener of listeners) listener();
		},
	};
});

vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		trading: { order: mocks.order, twapOrder: mocks.twapOrder },
		user: {},
		info: {},
		subscription: {},
		userWalletMismatch: false,
	}),
}));
vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => ({ assertCurrent: () => {} }),
}));
vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		clientKey: mocks.owner,
		env: "Mainnet",
		isTestnet: false,
		sessionMode: "wallet",
		exchangeSession: mocks.session,
		exchangeLifecycle: mocks.session,
		enforceLegalActions: true,
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		info: { legalCheck: mocks.legalCheck },
	}),
}));
vi.mock("@sairn/hl-react", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react")>()),
	useConnectionWalletClient: () => ({ data: { account: { address: mocks.owner } } }),
}));
vi.mock("@sairn/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/ui")>()),
	Button: ({
		children,
		iconLeft: _iconLeft,
		intent: _intent,
		size: _size,
		variant: _variant,
		...props
	}: Record<string, unknown>) => createElement("button", { type: "button", ...props }, children as ReactNode),
	Tooltip: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/lib/hyperliquid", async () => ({
	useExchange: (await import("@sairn/hl-react/hooks/useExchange")).useExchange,
	useHyperliquid: (await import("@sairn/hl-react/provider")).useHyperliquid,
	useSubscription: (method: string) => ({
		status: "active",
		isStale: false,
		data: method === "twapStates" ? { states: [] } : { history: [] },
	}),
	getMarketCapabilities: () => ({ allowsCrossMargin: true, hasReduceOnly: true, hasTpSl: true, isLeveraged: true }),
	useMarketsInfo: () => ({ spotMarkets: [], isLoading: false, error: null }),
	useSelectedMarketInfo: () => ({
		data: {
			assetId: 0,
			kind: "perp",
			marginMetadataReady: true,
			markPriceReceivedAt: Date.now(),
			markPriceStatus: "success",
			markPx: "100",
			midPriceReceivedAt: Date.now(),
			midPx: "100",
			name: "BTC",
			pairName: "BTC-USDC",
			prevDayPx: "100",
			szDecimals: 2,
		},
	}),
	useTradingAuthorization: () => ({ authorize: vi.fn(), status: "idle" }),
	useTradingStatus: () => ({
		isBuilderFeeLoading: false,
		isReady: true,
		isSignerLoading: false,
		isSignerReady: true,
		signerMode: "owner",
	}),
	useUserPositions: () => ({
		getPosition: () => null,
		hasError: false,
		isLoading: false,
		isStale: false,
		receivedAt: Date.now(),
	}),
}));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({
		activeTab: useSyncExternalStore(mocks.subscribe, () => mocks.view.tab),
		setActiveTab: (tab: Tab) => mocks.update({ tab }),
	}),
}));
vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: useSyncExternalStore(mocks.subscribe, () => mocks.view.routeMarketName),
	}),
}));
vi.mock("@/components/trade/mobile/use-mobile-disclosure-set", () => ({
	useMobilePositionsDisclosureStates: () => ({}),
}));
vi.mock("@/components/trade/mobile/mobile-market-bar-provider", () => ({
	MobileMarketBarProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/trade/mobile/mobile-account-view", () => ({ MobileAccountView: () => null }));
vi.mock("@/components/trade/mobile/mobile-header", () => ({ MobileHeader: () => null }));
vi.mock("@/components/trade/geo/geo-restriction-banner", () => ({ GeoRestrictionBanner: () => null }));
vi.mock("@/components/trade/mobile/offline-banner", () => ({ OfflineBanner: () => null }));
vi.mock("@/components/trade/mobile/mobile-balances-tab", () => ({ MobileBalancesTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-book-view", () => ({ MobileBookView: () => null }));
vi.mock("@/components/trade/mobile/mobile-chart-view", () => ({ MobileChartView: () => null }));
vi.mock("@/components/trade/mobile/mobile-market-bar", () => ({ MobileMarketBar: () => null }));
vi.mock("@/components/trade/mobile/mobile-positions-view", () => ({ MobilePositionsView: () => null }));
vi.mock("@/components/trade/chart/lazy-funding-history-panel", () => ({
	FundingHistoryPanel: () => null,
	warmFundingHistoryPanel: () => {},
}));
vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/tradebox/trade-header", () => ({ TradeHeader: () => null }));
vi.mock("@/components/trade/tradebox/order-summary", () => ({ OrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/scale-order-summary", () => ({ ScaleOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/twap-order-summary", () => ({ TwapOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/lazy-trade-settings-modals", () => ({
	LeverageModal: () => null,
	MarginModeModal: () => null,
	MaxSlippageModal: () => null,
	warmTradeSettingsModals: () => {},
}));
vi.mock("@/components/ui/lazy-dialog-host", () => ({ LazyDialogHost: () => null }));

vi.mock("@/hooks/trade/use-account-abstraction-control", () => ({
	useAccountAbstractionControl: () => ({
		accountAbstraction: "disabled",
		canSet: false,
		isLoading: false,
		isUpdating: false,
		portfolioMarginActivationEnabled: false,
		setAccountAbstraction: vi.fn(async () => false),
	}),
}));
vi.mock("@/hooks/trade/use-builder-fee-config", () => ({ useBuilderFeeTenthsBps: () => 0 }));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, unavailableReason: null }),
}));
vi.mock("@/hooks/trade/use-fee-rates", () => ({
	useMarketFeeRates: () => ({ makerRate: 0.0001, takerRate: 0.0002 }),
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/hooks/trade/use-market-slippage-estimate", () => ({ useMarketSlippageEstimate: () => null }));
vi.mock("@/hooks/trade/use-order-submit", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/trade/use-order-submit")>();
	return {
		...actual,
		useOrderSubmit: (options: Parameters<typeof actual.useOrderSubmit>[0]) => {
			if (options?.executionGuard) mocks.executionGuards.push(options.executionGuard as (params: never) => void);
			return actual.useOrderSubmit(options);
		},
	};
});
vi.mock("@/hooks/trade/use-order-entry-data", () => ({
	useOrderEntryData: () => ({
		accountAbstraction: "disabled",
		allowsIsolatedMarginRemoval: false,
		applyMarginAndLeverage: vi.fn(),
		applySizePercent: vi.fn(),
		availabilityMaxAgeMs: 20_000,
		availabilityReceivedAt: Date.now(),
		availabilityStatus: "success",
		availableBalance: 1000,
		availableBalanceToken: "USDC",
		baseToken: "BTC",
		beginSizePercentGesture: vi.fn(),
		capabilities: { allowsCrossMargin: true, hasReduceOnly: true, hasTpSl: true, isLeveraged: true },
		committedLeverage: null,
		conversionPrice: 100,
		currentLeverage: 10,
		displayAvailableBalance: 1000,
		displayAvailableBalanceToken: "USDC",
		endSizePercentGesture: vi.fn(),
		executionAvailability: {
			kind: "perp",
			maxBaseBySide: { buy: useSyncExternalStore(mocks.subscribe, () => mocks.view.maxBuy), sell: "10" },
		},
		hasAvailabilityError: false,
		hasPosition: false,
		isAvailabilityBlocked: false,
		isAvailabilityLoading: false,
		isAvailabilityStale: false,
		isAwaitingFirstDeposit: false,
		isBalanceAvailabilityBlocked: false,
		isLeverageUpdating: false,
		isOpenInterestCapped: false,
		isSpotMarket: false,
		isSwitchingMode: false,
		leverage: 10,
		leverageInteractionIdentity: "Mainnet:BTC",
		marginMode: "cross",
		maxLeverage: 50,
		maxSize: 10,
		orderValue: 100,
		pendingLeverage: null,
		positionStateReady: true,
		quoteToken: "USDC",
		requiresAvailableBalance: true,
		resetPendingLeverage: vi.fn(),
		setPendingLeverage: vi.fn(),
		sideLabels: { buy: "Buy", sell: "Sell", buyAria: "Buy", sellAria: "Sell" },
		sizeForOrder: "1",
		sizeModeLabel: "BTC",
		sizeValue: 1,
		spotBalance: { baseAvailable: 10, quoteAvailable: 1000 },
		spotBuyQuoteCost: 100,
		szDecimals: 2,
		toggleSizeDenomination: vi.fn(),
	}),
}));
vi.mock("@/hooks/trade/use-prospective-cross-margin-account", () => ({
	useProspectiveCrossMarginAccount: () => ({ account: null, existingPosition: null }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, isError: false, isResolved: true, tradeRestricted: false }),
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: mocks.owner,
		isConnected: true,
		hasWalletAccess: true,
		isResolving: false,
		sessionMode: "wallet",
	}),
}));
vi.mock("@/lib/lazy", () => ({
	createLazyComponent: () => () => null,
	createRetryableLazyComponent: () => () => null,
	preloadLazyComponents: () => Promise.resolve(),
}));
vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: vi.fn() }),
	useEstablishConnectionModalActions: () => ({ open: vi.fn() }),
	useSettingsDialogActions: () => ({ open: vi.fn() }),
	useSwapModalActions: () => ({ open: vi.fn() }),
}));
vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => "en-US",
	getSkipOrderConfirmation: () => true,
	useGlobalSettingsActions: () => ({ setSkipOrderConfirmation: vi.fn() }),
	useMarketOrderSlippageBps: () => 50,
	useMarketOrderSlippagePercent: () => 0.5,
}));
vi.mock("@/stores/use-orderbook-actions-store", () => ({
	getOrderbookActionsStore: () => ({
		actions: { clearSelectedPrice: vi.fn(), clearSizeModeRequest: vi.fn(), takeSizeModeRequest: () => true },
	}),
	getSelectedPriceForMarket: () => null,
	useSelectedPrice: () => null,
	useSizeModeRequest: () => null,
}));

import { MobileTerminal } from "@/components/trade/mobile/mobile-terminal";
import {
	getDefaultOrderSubmissionFeedbackMessage,
	orderSubmissionFeedback,
} from "@/lib/trade/order-submission-feedback";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { getOrderQueueItems, removeOrderQueueItem } from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";
import { getPendingTwapActions } from "@/stores/use-pending-twap-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const LEGAL_ALLOWED = { acceptedTerms: true, userAllowed: true, restrictions: "n" };

describe("MobileTerminal: an order already submitted survives a bottom-tab switch", () => {
	let container: HTMLDivElement;
	let root: Root;
	let query: QueryClient;
	let actions: ReturnType<typeof useOrderEntryActions>;
	let releaseLegalCheck: (value: unknown) => void;

	function Harness() {
		actions = useOrderEntryActions();
		return (
			<QueryClientProvider client={query}>
				<I18nProvider i18n={i18n}>
					<MobileTerminal />
				</I18nProvider>
			</QueryClientProvider>
		);
	}

	function getButton(name: string): HTMLButtonElement {
		const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(node) => node.textContent === name,
		);
		if (!button) throw new Error(`Expected button ${name}`);
		return button;
	}

	function lastQueueItem() {
		return getOrderQueueItems().at(-1);
	}

	async function submitUntilLegalCheckHangs() {
		await act(async () => {
			getButton("Buy").click();
			await new Promise((resolve) => setTimeout(resolve, 30));
		});
		expect(mocks.legalCheck).toHaveBeenCalledTimes(1);
		expect(mocks.order).not.toHaveBeenCalled();
		expect(mocks.twapOrder).not.toHaveBeenCalled();
	}

	async function releaseAndSettle() {
		await act(async () => {
			releaseLegalCheck(LEGAL_ALLOWED);
			await new Promise((resolve) => setTimeout(resolve, 30));
		});
		await vi.waitFor(() => expect(lastQueueItem()?.status).not.toBe("pending"));
	}

	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${mocks.owner}`,
			JSON.stringify({ version: 1, epoch: "mobile-tab-switch-test", state: "active" }),
		);
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: async (name: string, _options: LockOptions, callback: (lock: Lock) => unknown) =>
					callback({ name, mode: "exclusive" }),
			},
		});
		vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
		i18n.loadAndActivate({ locale: "en", messages: {} });
		for (const item of getOrderQueueItems()) removeOrderQueueItem(item.id);
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		getPendingTwapActions().prune(Number.MAX_SAFE_INTEGER);
		mocks.view.tab = "trade";
		mocks.view.routeMarketName = "BTC";
		mocks.view.maxBuy = "10";
		mocks.executionGuards = [];
		mocks.order.mockReset().mockImplementation(async (params) => ({
			status: "ok",
			response: {
				type: "order",
				data: { statuses: params.orders.map(() => ({ filled: { totalSz: "1", avgPx: "100", oid: 123 } })) },
			},
		}));
		mocks.twapOrder.mockReset().mockResolvedValue({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 123 } } } },
		});
		mocks.legalCheck.mockReset().mockImplementation(
			() =>
				new Promise((resolve) => {
					releaseLegalCheck = resolve;
				}),
		);
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		act(() => root.render(<Harness />));
		act(() => {
			actions.resetFormForMarket("Mainnet:BTC");
			actions.resetForm();
			actions.setSide("buy");
			actions.setOrderType("market");
			actions.setSize("1");
		});
	});

	afterEach(() => {
		act(() => actions.resetForm());
		act(() => root.unmount());
		query.clear();
		container.remove();
		vi.unstubAllGlobals();
	});

	describe.each(["Markets", "Account"] as const)("switching to %s while the legal re-check is pending", (tab) => {
		it("sends a market order exactly once", async () => {
			await submitUntilLegalCheckHangs();
			act(() => getButton(tab).click());
			expect(mocks.view.tab).toBe(tab.toLowerCase());

			await releaseAndSettle();

			expect(mocks.order, JSON.stringify(lastQueueItem())).toHaveBeenCalledTimes(1);
			expect(mocks.twapOrder).not.toHaveBeenCalled();
			expect(lastQueueItem()?.error).toBeUndefined();
		});

		it("sends a TWAP exactly once", async () => {
			act(() => actions.setOrderType("twap"));
			await submitUntilLegalCheckHangs();
			act(() => getButton(tab).click());
			expect(mocks.view.tab).toBe(tab.toLowerCase());

			await releaseAndSettle();

			expect(mocks.twapOrder, JSON.stringify(lastQueueItem())).toHaveBeenCalledTimes(1);
			expect(mocks.order).not.toHaveBeenCalled();
			expect(lastQueueItem()?.error).toBeUndefined();
		});
	});

	describe.each([
		["the market changes and the form remounts", () => act(() => mocks.update({ routeMarketName: "ETH" }))],
		["the terminal unmounts", () => act(() => root.render(null))],
	] as const)("when %s while the legal re-check is pending", (_name, unmountForm) => {
		it.each(["market", "twap"] as const)("sends no %s request and reports that the form closed", async (orderType) => {
			act(() => actions.setOrderType(orderType));
			await submitUntilLegalCheckHangs();
			unmountForm();

			await releaseAndSettle();

			expect(mocks.order).not.toHaveBeenCalled();
			expect(mocks.twapOrder).not.toHaveBeenCalled();
			expect(lastQueueItem()?.error).toEqual({ kind: "order-submission", code: "order-form-closed" });
			const message = getDefaultOrderSubmissionFeedbackMessage(orderSubmissionFeedback("order-form-closed"));
			expect(message).toContain("the order form closed first");
			expect(message).not.toContain("market context");
		});
	});

	it.each(["market", "twap"] as const)(
		"still rejects a %s order when the hidden form's fresh balance no longer covers it",
		async (orderType) => {
			act(() => actions.setOrderType(orderType));
			await submitUntilLegalCheckHangs();
			act(() => getButton("Account").click());
			act(() => mocks.update({ maxBuy: "0.5" }));

			await releaseAndSettle();

			expect(mocks.order).not.toHaveBeenCalled();
			expect(mocks.twapOrder).not.toHaveBeenCalled();
			expect(lastQueueItem()?.error).toEqual({ kind: "order-submission", code: "order-conditions-changed" });
		},
	);

	it("revokes the execution guard in the commit that unmounts the form, before passive effects run", () => {
		const guard = mocks.executionGuards.at(-1);
		if (!guard) throw new Error("Expected the form to register an execution guard");
		const order = {
			orders: [{ a: 0, b: true, p: "100.5", s: "1", r: false, t: { limit: { tif: "FrontendMarket" } } }],
			grouping: "na",
		} as never;
		expect(() => guard(order)).not.toThrow();
		let reasonDuringUnmountCommit: unknown = "not run";
		function CommitProbe() {
			useLayoutEffect(() => {
				try {
					guard?.(order);
					reasonDuringUnmountCommit = "allowed";
				} catch (error) {
					reasonDuringUnmountCommit = (error as { reason?: unknown }).reason;
				}
			}, []);
			return null;
		}

		act(() => root.render(<CommitProbe />));

		expect(reasonDuringUnmountCommit).toBe("inactive");
	});
});

/** @vitest-environment jsdom */

import { act, type ReactNode, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortfolioPage } from "@/components/portfolio/portfolio-page";
import { MobilePositionsTab } from "@/components/trade/mobile/mobile-positions-tab";
import { useMobilePositionsDisclosureStates } from "@/components/trade/mobile/use-mobile-disclosure-set";
import type { Position } from "@/lib/hyperliquid";
import type { OpenOrder } from "@/lib/trade/open-orders";
import { createI18nRoot } from "./harness/react";

const subListeners = vi.hoisted(() => new Set<() => void>());
const mocks = vi.hoisted(() => ({
	subVersion: 0,
	address: "0x1111111111111111111111111111111111111111",
	isConnected: true,
	positions: [] as Position[],
	positionsLoading: false,
	positionsError: false,
	positionsStale: false,
	openOrders: [] as OpenOrder[],
	openOrdersStatus: "active" as "active" | "subscribing" | "idle" | "error",
	openOrdersStale: false,
	hasOpenOrdersSnapshot: true,
	navigateToMarket: vi.fn(),
	setActiveTab: vi.fn(),
	selectedMarket: "ETH",
	capturedOnGoToTrade: undefined as (() => void) | undefined,
	activeTab: "account" as "markets" | "trade" | "account",
	geo: { actionsBlocked: false, tradeRestricted: false, isError: false },
	shareModalMounts: 0,
	shareModalUnmounts: 0,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: mocks.isConnected ? mocks.address : null,
		isConnected: mocks.isConnected,
		hasWalletAccess: true,
		sessionMode: "wallet",
	}),
	useReconnectWallet: () => ({ reconnectWallet: vi.fn(), isReconnecting: false }),
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({
	useMarketNavigation: () => mocks.navigateToMarket,
}));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ activeTab: mocks.activeTab, setActiveTab: mocks.setActiveTab }),
}));

vi.mock("@/stores/use-market-store", () => ({
	useSelectedMarket: () => mocks.selectedMarket,
}));

vi.mock("@/stores/use-order-entry-store", () => ({
	useOrderEntryActions: () => ({ setSide: vi.fn() }),
}));

vi.mock("@/stores/use-position-dialog-store", () => ({
	usePositionDialogActions: () => ({
		openIsolatedMargin: vi.fn(),
		openLimitClose: vi.fn(),
		openReverse: vi.fn(),
		openTpSl: vi.fn(),
	}),
}));

vi.mock("@/hooks/trade/use-position-close-all-action", () => ({
	usePositionCloseAllAction: () => ({ canOpen: false, open: vi.fn(), unavailableReason: null }),
}));

vi.mock("@/hooks/trade/use-position-market-close-action", () => ({
	usePositionMarketCloseAction: () => ({ open: vi.fn(), pendingAssetId: null }),
}));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => mocks.geo,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: mocks.address, env: "Mainnet" as const }),
	useMarkets: () => ({
		getAssetId: () => 0,
		getMarket: (coin: string) => ({
			kind: "perp" as const,
			name: coin,
			shortName: coin,
			pairName: `${coin}-USDC`,
			assetId: coin === "ETH" ? 1 : 0,
			szDecimals: 4,
		}),
	}),
	useMarketsInfo: () => ({
		getMarketInfo: () => ({ markPx: "62000", markPriceStatus: "success" as const }),
	}),
	useSelectedMarketInfo: () => ({ data: undefined }),
	useSubscription: () => {
		useSyncExternalStore(
			(listener) => {
				subListeners.add(listener);
				return () => subListeners.delete(listener);
			},
			() => mocks.subVersion,
		);
		return {
			data: mocks.hasOpenOrdersSnapshot ? { orders: mocks.openOrders } : undefined,
			status: mocks.openOrdersStatus,
			isStale: mocks.openOrdersStale,
		};
	},
	useUserPositions: () => ({
		positions: mocks.positions,
		isLoading: mocks.positionsLoading,
		hasError: mocks.positionsError,
		isStale: mocks.positionsStale,
	}),
}));

vi.mock("@/components/trade/positions/position-pnl-share-modal", async () => {
	const { useEffect } = await import("react");
	return {
		PositionPnlShareModal: ({ position }: { position: unknown }) => {
			useEffect(() => {
				mocks.shareModalMounts += 1;
				return () => {
					mocks.shareModalUnmounts += 1;
				};
			}, []);
			return position ? <div data-testid="pnl-share-open" /> : null;
		},
	};
});

vi.mock("@/components/dashboard/dashboard-chrome", () => ({
	DashboardHeader: () => null,
	FooterBar: () => null,
	GlobalModals: () => null,
}));

vi.mock("@/components/dashboard/dashboard-frame-view", () => ({
	DashboardFrameView: ({ main }: { main: ReactNode }) => <div>{main}</div>,
}));

vi.mock("@/components/trade/account-activity-feed-owner", () => ({ AccountActivityFeedOwner: () => null }));
vi.mock("@/components/trade/mobile/mobile-account-transfers-tab", () => ({ MobileAccountTransfersTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-balances-tab", () => ({ MobileBalancesTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-positions-view", () => ({
	MobilePositionsView: ({ onGoToTrade }: { onGoToTrade?: () => void }) => {
		mocks.capturedOnGoToTrade = onGoToTrade;
		return (
			<button type="button" data-testid="portfolio-go-to-trade" onClick={onGoToTrade}>
				Go to Trade
			</button>
		);
	},
}));
vi.mock("@/components/trade/tradebox/account-mode-modal", () => ({ AccountModeModal: () => null }));
vi.mock("@/components/portfolio/portfolio-overview", () => ({ PortfolioOverview: () => null }));
vi.mock("@/lib/lazy", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/lazy")>()),
	createLazyComponent: () => () => null,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: () => true,
	useDefaultDexBalances: () => ({
		accountAbstraction: "disabled",
		hasError: false,
		isDataStale: false,
		perpStateStatus: "success",
		spotStateStatus: "success",
	}),
}));
vi.mock("@/hooks/trade/use-account-abstraction-control", () => ({
	useAccountAbstractionControl: () => ({
		canSet: false,
		isLoading: false,
		isUpdating: false,
		portfolioMarginActivationEnabled: false,
		setAccountAbstraction: vi.fn(),
	}),
}));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({
		available: true,
		path: "external",
		reason: null,
		unavailableLabel: "",
		unavailableReason: null,
	}),
}));
vi.mock("@/hooks/trade/use-funds-action-availability", () => ({
	useFundsActionAvailability: () => ({
		assertFreshGeoAllowed: vi.fn(),
		internalTransfer: { available: true, reason: null, unavailableReason: null },
		withdrawal: { available: true, reason: null, unavailableReason: null },
	}),
}));
vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: vi.fn() }),
	useSendModalActions: () => ({ open: vi.fn() }),
	useSwapModalActions: () => ({ openStablecoins: vi.fn() }),
	useTransferModalActions: () => ({ open: vi.fn() }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/stores/use-global-settings-store")>();
	return { ...actual, useIsTestnet: () => false };
});

const btcPosition: Position = {
	dex: "",
	coin: "BTC",
	szi: "0.5",
	entryPx: "60000",
	positionValue: "31000",
	unrealizedPnl: "1000",
	returnOnEquity: "0.1",
	liquidationPx: "50000",
	marginUsed: "3000",
	maxLeverage: 20,
	leverage: { type: "cross", value: 10 },
	cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "-12.5" },
};

const tpSlOrders = [
	{
		coin: "BTC",
		oid: 101,
		side: "A",
		orderType: "Take Profit Market",
		isPositionTpsl: true,
		isTrigger: true,
		reduceOnly: true,
		triggerPx: "70000",
		limitPx: "70000",
		sz: "0",
		origSz: "0",
		timestamp: 1_786_000_000_000,
		triggerCondition: "Price above 70000",
		tif: null,
		cloid: null,
		children: [],
	},
	{
		coin: "BTC",
		oid: 102,
		side: "A",
		orderType: "Stop Market",
		isPositionTpsl: true,
		isTrigger: true,
		reduceOnly: true,
		triggerPx: "55000",
		limitPx: "55000",
		sz: "0",
		origSz: "0",
		timestamp: 1_786_000_000_000,
		triggerCondition: "Price below 55000",
		tif: null,
		cloid: null,
		children: [],
	},
] as unknown as OpenOrder[];

const ethShortPosition: Position = {
	...btcPosition,
	coin: "ETH",
	szi: "-2",
	entryPx: "3000",
	positionValue: "6000",
	leverage: { type: "isolated", value: 5, rawUsd: "7000" },
};

const OWNER_IDENTITY = "Mainnet:0x1111111111111111111111111111111111111111";

function PositionsTabHarness({ onGoToTrade }: { onGoToTrade?: () => void }) {
	const disclosureStates = useMobilePositionsDisclosureStates("Mainnet:0x1111");
	return <MobilePositionsTab disclosureState={disclosureStates.positions} onGoToTrade={onGoToTrade} />;
}

function SharedFiltersHarness({ visible }: { visible: boolean }) {
	const disclosureStates = useMobilePositionsDisclosureStates(OWNER_IDENTITY);
	return (
		<>
			<button
				type="button"
				data-testid="set-short"
				onClick={() => disclosureStates.positionFilters.setDirection("short")}
			>
				Short only
			</button>
			{visible ? (
				<MobilePositionsTab
					disclosureState={disclosureStates.positions}
					filterState={disclosureStates.positionFilters}
				/>
			) : null}
		</>
	);
}

describe("MobilePositionsTab fixes (K1, B1-01, B1-02)", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		mocks.isConnected = true;
		mocks.positions = [btcPosition];
		mocks.positionsLoading = false;
		mocks.positionsError = false;
		mocks.positionsStale = false;
		mocks.openOrders = tpSlOrders;
		mocks.openOrdersStatus = "active";
		mocks.openOrdersStale = false;
		mocks.hasOpenOrdersSnapshot = true;
		mocks.navigateToMarket.mockReset();
		mocks.setActiveTab.mockReset();
		mocks.selectedMarket = "ETH";
		mocks.capturedOnGoToTrade = undefined;
		mocks.activeTab = "account";
		mocks.geo = { actionsBlocked: false, tradeRestricted: false, isError: false };
		mocks.shareModalMounts = 0;
		mocks.shareModalUnmounts = 0;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("forbids vertical scrolling on mobile-position-filters-scroll (K1)", () => {
		act(() => root.render(<PositionsTabHarness />));
		const scroller = container.querySelector<HTMLElement>('[data-testid="mobile-position-filters-scroll"]');
		expect(scroller).not.toBeNull();
		expect(scroller?.className).toContain("overflow-x-auto");
		expect(scroller?.className).toContain("overflow-y-hidden");
	});

	it("never presents an unready openOrders snapshot as a position without TP/SL (B1-01, S2)", () => {
		act(() => root.render(<PositionsTabHarness />));
		const expand = container.querySelector<HTMLButtonElement>('[data-account-card] button[aria-label^="Expand "]');
		act(() => expand?.click());

		const getTpSlButton = () =>
			[...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
				button.textContent?.startsWith("TP/SL"),
			);
		function publish(next: Partial<typeof mocks>) {
			Object.assign(mocks, next, { subVersion: mocks.subVersion + 1 });
			act(() => {
				for (const listener of subListeners) listener();
			});
		}
		function expectNeutralPlaceholder(state: string) {
			const button = getTpSlButton();
			expect(button?.textContent, state).not.toContain("70,000");
			expect(button?.textContent, state).not.toContain("55,000");
			expect(button?.textContent, state).not.toContain("--/--");
			expect(button?.textContent, state).toContain("--");
			expect(button?.getAttribute("aria-label"), state).toBe("TP/SL for BTC");
			expect(button?.getAttribute("aria-describedby"), state).toBeNull();
			expect(button?.disabled, state).toBe(false);
		}

		expect(getTpSlButton()?.textContent).toContain("70,000");
		expect(getTpSlButton()?.textContent).toContain("55,000");
		expect(getTpSlButton()?.getAttribute("aria-label")).toBe("Edit TP/SL for BTC");

		publish({ openOrdersStale: true });
		expectNeutralPlaceholder("stale");

		publish({ openOrdersStale: false, openOrdersStatus: "subscribing" });
		expectNeutralPlaceholder("subscribing");

		publish({ openOrdersStatus: "error" });
		expectNeutralPlaceholder("error");

		publish({ openOrdersStatus: "active", hasOpenOrdersSnapshot: false });
		expectNeutralPlaceholder("missing snapshot");

		publish({ hasOpenOrdersSnapshot: true, openOrders: [] });
		expect(getTpSlButton()?.textContent).toContain("--/--");
		expect(getTpSlButton()?.getAttribute("aria-label")).toBe("Add TP/SL for BTC");
	});

	it("keeps direction and margin filters across tab unmounts for the same owner (M2)", () => {
		mocks.positions = [btcPosition, ethShortPosition];
		act(() => root.render(<SharedFiltersHarness visible />));
		act(() => container.querySelector<HTMLButtonElement>('[data-testid="set-short"]')?.click());

		act(() => root.render(<SharedFiltersHarness visible={false} />));
		expect(container.querySelector('[data-testid="mobile-position-filter-row"]')).toBeNull();
		act(() => root.render(<SharedFiltersHarness visible />));

		const cards = [
			...container.querySelectorAll<HTMLButtonElement>('[data-account-card] button[aria-label^="Expand "]'),
		].map((button) => button.getAttribute("aria-label"));
		expect(cards).toEqual(["Expand ETH position details"]);
		const direction = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by direction:"]',
		);
		expect(direction?.textContent).toContain("Short");
	});

	it("keeps one open share dialog while the list turns pending or confirmed-empty and back", async () => {
		act(() => root.render(<PositionsTabHarness />));
		const share = container.querySelector<HTMLButtonElement>("[data-position-pnl-share]");
		await act(async () => {
			share?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
			await vi.dynamicImportSettled();
		});
		act(() => share?.click());
		expect(container.querySelector('[data-testid="pnl-share-open"]')).not.toBeNull();
		expect([mocks.shareModalMounts, mocks.shareModalUnmounts]).toEqual([1, 0]);

		const steps: Array<Partial<Pick<typeof mocks, "positions" | "positionsLoading" | "positionsStale">>> = [
			{ positionsStale: true },
			{ positionsStale: false },
			{ positionsLoading: true },
			{ positionsLoading: false },
			{ positions: [] },
			{ positions: [btcPosition] },
		];
		for (const step of steps) {
			Object.assign(mocks, step, { subVersion: mocks.subVersion + 1 });
			act(() => {
				for (const listener of subListeners) listener();
			});
			expect(
				container.querySelector('[data-testid="mobile-position-filter-row"]'),
				JSON.stringify(step),
			).not.toBeNull();
			expect(container.querySelector('[data-testid="pnl-share-open"]'), JSON.stringify(step)).not.toBeNull();
			expect([mocks.shareModalMounts, mocks.shareModalUnmounts], JSON.stringify(step)).toEqual([1, 0]);
		}
		expect(container.querySelector("[data-position-pnl-share]")).not.toBeNull();
	});

	it("keeps one filter toolbar and its scroll strip across list, confirmed-empty and pending states", () => {
		act(() => root.render(<PositionsTabHarness onGoToTrade={vi.fn()} />));
		const directionSelector = 'button[aria-label^="Filter positions by direction:"]';
		const scrollSelector = '[data-testid="mobile-position-filters-scroll"]';
		const chip = container.querySelector<HTMLButtonElement>(directionSelector);
		const scroll = container.querySelector<HTMLElement>(scrollSelector);
		expect(chip).not.toBeNull();
		expect(scroll).not.toBeNull();

		function publish(next: Partial<Pick<typeof mocks, "positions" | "positionsStale">>) {
			Object.assign(mocks, next, { subVersion: mocks.subVersion + 1 });
			act(() => {
				for (const listener of subListeners) listener();
			});
		}

		const steps: Array<{ step: Partial<Pick<typeof mocks, "positions" | "positionsStale">>; enabled: boolean }> = [
			{ step: { positions: [] }, enabled: true },
			{ step: { positions: [btcPosition] }, enabled: true },
			{ step: { positionsStale: true }, enabled: false },
			{ step: { positionsStale: false }, enabled: true },
		];
		for (const { step, enabled } of steps) {
			publish(step);
			const label = JSON.stringify(step);
			expect(container.querySelector(scrollSelector), label).toBe(scroll);
			expect(container.querySelector(directionSelector), label).toBe(chip);
			expect(chip?.isConnected, label).toBe(true);
			expect(chip?.disabled, label).toBe(!enabled);
		}
	});

	it("keeps focus on a filter chip while the list empties and fills again", () => {
		act(() => root.render(<PositionsTabHarness onGoToTrade={vi.fn()} />));
		const chip = container.querySelector<HTMLButtonElement>('button[aria-label^="Filter positions by direction:"]');
		expect(chip).not.toBeNull();
		act(() => chip?.focus());
		expect(document.activeElement).toBe(chip);

		for (const positions of [[], [btcPosition], []]) {
			Object.assign(mocks, { positions, subVersion: mocks.subVersion + 1 });
			act(() => {
				for (const listener of subListeners) listener();
			});
			expect(chip?.disabled, JSON.stringify(positions)).toBe(false);
			expect(document.activeElement, JSON.stringify(positions)).toBe(chip);
		}
	});

	it("keeps the filter row above a confirmed empty account (M6)", () => {
		mocks.positions = [];
		mocks.positionsLoading = true;
		act(() => root.render(<PositionsTabHarness onGoToTrade={vi.fn()} />));
		expect(container.querySelector('[data-testid="mobile-position-filter-row"]')).not.toBeNull();

		mocks.positionsLoading = false;
		act(() => root.render(<PositionsTabHarness onGoToTrade={vi.fn()} />));
		const row = container.querySelector('[data-testid="mobile-position-filter-row"]');
		const empty = [...container.querySelectorAll("p")].find(
			(element) => element.textContent === "No active positions.",
		);
		expect(row).not.toBeNull();
		expect(empty).not.toBeUndefined();
		expect(row && empty ? row.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING : 0).toBeTruthy();
		expect(container.querySelector<HTMLButtonElement>('[data-testid="mobile-close-all-positions"]')?.disabled).toBe(
			true,
		);
	});

	it("offers Go to Trade only where it changes the surface (M3)", () => {
		mocks.positions = [];
		const goToTrade = () =>
			[...container.querySelectorAll<HTMLButtonElement>("button")].find(
				(button) => button.textContent?.trim() === "Go to Trade",
			);

		mocks.activeTab = "trade";
		act(() => root.render(<PositionsTabHarness key="trade" />));
		expect(container.textContent).toContain("No active positions.");
		expect(goToTrade()).toBeUndefined();

		mocks.activeTab = "markets";
		act(() => root.render(<PositionsTabHarness key="markets" />));
		expect(goToTrade()).not.toBeUndefined();
		act(() => goToTrade()?.click());
		expect(mocks.setActiveTab).toHaveBeenCalledWith("trade");

		mocks.activeTab = "trade";
		const onGoToTrade = vi.fn();
		act(() => root.render(<PositionsTabHarness key="portfolio" onGoToTrade={onGoToTrade} />));
		act(() => goToTrade()?.click());
		expect(onGoToTrade).toHaveBeenCalledOnce();
	});

	it.each([
		["a confirmed restriction", { actionsBlocked: true, tradeRestricted: true, isError: false }, true],
		["an unresolved region", { actionsBlocked: true, tradeRestricted: false, isError: false }, false],
		["a failed region lookup", { actionsBlocked: true, tradeRestricted: false, isError: true }, false],
	])("describes a blocked Reverse only for %s (R1-10)", (_name, geo, described) => {
		mocks.geo = geo;
		act(() => root.render(<PositionsTabHarness />));
		act(() => container.querySelector<HTMLButtonElement>('[data-account-card] button[aria-label^="Expand "]')?.click());
		const button = (label: string) =>
			[...container.querySelectorAll<HTMLButtonElement>("button")].find(
				(candidate) => candidate.textContent?.trim() === label,
			);

		const reverse = button("Reverse");
		expect(reverse?.disabled).toBe(true);
		const describedBy = reverse?.getAttribute("aria-describedby");
		if (described) {
			expect(describedBy ? document.getElementById(describedBy)?.textContent : null).toBe(
				"Trading is not available in your region",
			);
		} else {
			expect(describedBy).toBeNull();
		}
		expect(button("Limit Close")?.disabled).toBe(false);
		expect(button("Market Close")?.disabled).toBe(false);
	});

	it("delegates empty-positions Go to Trade to host navigation on Portfolio (B1-02)", () => {
		mocks.activeTab = "trade";
		mocks.positions = [];
		const onGoToTrade = vi.fn();
		act(() => root.render(<PositionsTabHarness onGoToTrade={onGoToTrade} />));

		const goToTradeButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent?.trim() === "Go to Trade",
		);
		expect(goToTradeButton).not.toBeUndefined();
		act(() => goToTradeButton?.click());
		expect(onGoToTrade).toHaveBeenCalledOnce();
		expect(mocks.setActiveTab).not.toHaveBeenCalled();

		act(() => root.render(<PortfolioPage />));
		expect(mocks.capturedOnGoToTrade).toBeTypeOf("function");
		act(() => container.querySelector<HTMLButtonElement>('[data-testid="portfolio-go-to-trade"]')?.click());
		expect(mocks.navigateToMarket).toHaveBeenCalledWith("ETH", undefined, { displayedContent: "trade" });
	});
});

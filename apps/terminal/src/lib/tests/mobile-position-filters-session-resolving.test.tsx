/** @vitest-environment jsdom */

import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MobilePositionsDisclosureStates } from "@/components/trade/mobile/use-mobile-disclosure-set";
import type { Position } from "@/lib/hyperliquid";
import { createI18nRoot } from "./harness/react";
import { resetWalletSessionStage, setWalletSessionStage } from "./harness/wallet-session-stage";

const fixtures = vi.hoisted(() => {
	const base = {
		dex: "",
		entryPx: "60000",
		positionValue: "31000",
		unrealizedPnl: "1000",
		returnOnEquity: "0.1",
		liquidationPx: "50000",
		marginUsed: "3000",
		maxLeverage: 20,
		cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
	};
	return {
		positions: [
			{ ...base, coin: "BTC", szi: "0.5", leverage: { type: "cross", value: 10 } },
			{ ...base, coin: "ETH", szi: "-2", leverage: { type: "isolated", value: 5, rawUsd: "7000" } },
		] as unknown as Position[],
	};
});

vi.mock("@privy-io/react-auth", async () => (await import("./harness/wallet-session-stage")).privyMock);
vi.mock("wagmi", async () => (await import("./harness/wallet-session-stage")).wagmiMock);
vi.mock("@privy-io/wagmi", async () => (await import("./harness/wallet-session-stage")).privyWagmiMock);
vi.mock("@/lib/hyperliquid", async () => {
	const harness = await import("./harness/wallet-session-stage");
	return {
		...harness.hyperliquidSessionMock,
		useMarkets: () => ({ getAssetId: () => 0, getMarket: () => undefined, isLoading: false, error: null }),
		useMarketsInfo: () => ({ getMarketInfo: () => undefined }),
		useSubscription: (method: string) => ({
			data: method === "twapStates" ? { states: [] } : { orders: [] },
			status: "active",
			isStale: false,
		}),
		useUserPositions: () => {
			const { clientKey } = harness.useHyperliquidSession();
			return {
				positions: clientKey === "disconnected" ? [] : fixtures.positions,
				isLoading: false,
				hasError: false,
				isStale: false,
			};
		},
	};
});

const terminalPage = vi.hoisted(() => {
	let activeTab: "markets" | "trade" | "account" = "trade";
	const listeners = new Set<() => void>();
	return {
		get: () => activeTab,
		set(next: "markets" | "trade" | "account") {
			activeTab = next;
			for (const listener of listeners) listener();
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
});

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", async () => {
	const { useSyncExternalStore } = await import("react");
	return {
		useMobileTerminalTab: () => ({
			activeTab: useSyncExternalStore(terminalPage.subscribe, terminalPage.get),
			setActiveTab: terminalPage.set,
		}),
	};
});
vi.mock("@/components/trade/mobile/mobile-trade-layout", async () => {
	const { MobilePositionsView } = await import("@/components/trade/mobile/mobile-positions-view");
	return {
		MobileTradeLayout: ({
			active,
			disclosureStates,
		}: {
			active: boolean;
			disclosureStates: MobilePositionsDisclosureStates;
		}) =>
			active ? (
				<>
					<button
						type="button"
						data-testid="filter-short-isolated"
						onClick={() => {
							disclosureStates.positionFilters.setDirection("short");
							disclosureStates.positionFilters.setMargin("isolated");
						}}
					>
						Short isolated
					</button>
					<MobilePositionsView includeBottomNavSpacer={false} disclosureStates={disclosureStates} />
				</>
			) : null,
	};
});
vi.mock("@/components/trade/mobile/mobile-market-bar-provider", () => ({
	MobileMarketBarProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/trade/mobile/mobile-account-view", () => ({ MobileAccountView: () => null }));
vi.mock("@/components/trade/mobile/mobile-bottom-nav", () => ({
	MobileBottomNav: () => null,
	MobileBottomNavSpacer: () => null,
}));
vi.mock("@/components/trade/mobile/mobile-header", () => ({ MobileHeader: () => null }));
vi.mock("@/components/trade/geo/geo-restriction-banner", () => ({ GeoRestrictionBanner: () => null }));
vi.mock("@/components/trade/mobile/offline-banner", () => ({ OfflineBanner: () => null }));
vi.mock("@/stores/use-global-settings-store", () => ({
	useGlobalSettingsActions: () => ({ setPositionsActiveTab: vi.fn() }),
	usePositionsActiveTab: () => "positions",
}));
vi.mock("@/hooks/trade/use-balance-rows", () => ({
	useBalanceRows: () => ({ balances: [], hasAllDexsSnapshot: true, isDataReady: true, isPending: false }),
}));
vi.mock("@/components/trade/mobile/mobile-funding-tab", () => ({ MobileFundingTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-history-tab", () => ({ MobileHistoryTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-orders-history-tab", () => ({ MobileOrdersHistoryTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-orders-tab", () => ({ MobileOrdersTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-twap-tab", () => ({ MobileTwapTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-position-card", () => ({
	MobilePositionCard: ({
		position,
		expanded,
		onExpandedChange,
	}: {
		position: Position;
		expanded?: boolean;
		onExpandedChange?: (expanded: boolean) => void;
	}) => (
		<button
			type="button"
			data-position-coin={position.coin}
			aria-expanded={expanded}
			onClick={() => onExpandedChange?.(!expanded)}
		>
			{position.coin}
		</button>
	),
}));
vi.mock("@/components/trade/positions/position-pnl-share-modal", () => ({ PositionPnlShareModal: () => null }));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/stores/use-order-entry-store", () => ({ useOrderEntryActions: () => ({ setSide: vi.fn() }) }));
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
	useGeoRestriction: () => ({ actionsBlocked: false, tradeRestricted: false, isError: false }),
}));

import { MobileTerminal } from "@/components/trade/mobile/mobile-terminal";

describe("phone position filters while the wallet session resolves", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		window.sessionStorage.clear();
		terminalPage.set("trade");
		resetWalletSessionStage("connected");
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		act(() => root.render(<MobileTerminal />));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		resetWalletSessionStage("connected");
	});

	function listedCoins() {
		return Array.from(container.querySelectorAll<HTMLElement>("[data-position-coin]")).map(
			(card) => card.dataset.positionCoin,
		);
	}

	function expandedCoins() {
		return Array.from(container.querySelectorAll<HTMLElement>('[data-position-coin][aria-expanded="true"]')).map(
			(card) => card.dataset.positionCoin,
		);
	}

	function chips() {
		return Array.from(
			container.querySelectorAll<HTMLElement>('[data-testid="position-filter-toolbar"] [aria-label]'),
		).map((chip) => chip.getAttribute("aria-label"));
	}

	function chooseShortIsolated() {
		act(() => container.querySelector<HTMLButtonElement>('[data-testid="filter-short-isolated"]')?.click());
		expect(listedCoins()).toEqual(["ETH"]);
		expect(chips()).toEqual(SHORT_ISOLATED_CHIPS);
	}

	function openAccountTab(tabValue: string) {
		act(() => container.querySelector<HTMLButtonElement>(`[data-mobile-account-tab="${tabValue}"]`)?.click());
	}

	const ALL_CHIPS = ["Filter positions by direction: All", "Filter positions by margin mode: All"];
	const SHORT_ISOLATED_CHIPS = ["Filter positions by direction: Short", "Filter positions by margin mode: Isolated"];

	it("keeps the filters and expanded cards through a reconnect that settles on the same account", () => {
		expect(listedCoins()).toEqual(["BTC", "ETH"]);
		chooseShortIsolated();
		act(() => container.querySelector<HTMLButtonElement>('[data-position-coin="ETH"]')?.click());
		expect(expandedCoins()).toEqual(["ETH"]);

		act(() => setWalletSessionStage("reconnecting"));
		expect(listedCoins()).toEqual([]);
		expect(chips()).toEqual(["Filter positions by direction: Short", "Filter positions by margin mode: Isolated"]);

		act(() => setWalletSessionStage("connected"));
		expect(listedCoins()).toEqual(["ETH"]);
		expect(expandedCoins()).toEqual(["ETH"]);
		expect(chips()).toEqual(["Filter positions by direction: Short", "Filter positions by margin mode: Isolated"]);
	});

	it("shows the held filters in a positions tab or view that mounts while the session resolves", () => {
		chooseShortIsolated();
		act(() => container.querySelector<HTMLButtonElement>('[data-position-coin="ETH"]')?.click());
		expect(expandedCoins()).toEqual(["ETH"]);

		act(() => setWalletSessionStage("reconnecting"));
		openAccountTab("orders");
		expect(container.querySelector('[data-testid="mobile-position-filter-row"]')).toBeNull();
		openAccountTab("positions");
		expect(chips()).toEqual(SHORT_ISOLATED_CHIPS);

		act(() => terminalPage.set("markets"));
		expect(container.querySelectorAll('[data-testid="mobile-position-filter-row"]')).toHaveLength(1);
		expect(chips()).toEqual(SHORT_ISOLATED_CHIPS);

		act(() => setWalletSessionStage("connected"));
		expect(listedCoins()).toEqual(["ETH"]);
		expect(expandedCoins()).toEqual(["ETH"]);
		expect(chips()).toEqual(SHORT_ISOLATED_CHIPS);
	});

	it.each(["directory-initialising", "activating", "connecting"] as const)(
		"keeps the filters while the session is %s and it settles on the same account",
		(stage) => {
			chooseShortIsolated();

			act(() => setWalletSessionStage(stage));
			act(() => setWalletSessionStage("connected"));
			expect(listedCoins()).toEqual(["ETH"]);
		},
	);

	it("resets the filters and expanded cards when the reconnect settles on another owner", () => {
		chooseShortIsolated();
		act(() => container.querySelector<HTMLButtonElement>('[data-position-coin="ETH"]')?.click());

		act(() => setWalletSessionStage("reconnecting"));
		act(() => setWalletSessionStage("connected-other-owner"));
		expect(listedCoins()).toEqual(["BTC", "ETH"]);
		expect(expandedCoins()).toEqual([]);
		expect(chips()).toEqual(ALL_CHIPS);
	});

	it("resets the filters once another wallet account is observed during the reconnect", () => {
		chooseShortIsolated();

		act(() => setWalletSessionStage("reconnecting-other-account"));
		expect(chips()).toEqual(ALL_CHIPS);
		act(() => terminalPage.set("markets"));
		expect(chips()).toEqual(ALL_CHIPS);
		act(() => setWalletSessionStage("connected"));
		expect(listedCoins()).toEqual(["BTC", "ETH"]);
		expect(chips()).toEqual(ALL_CHIPS);
	});

	it("resets the filters after a settled disconnect, even when the same account connects again", () => {
		chooseShortIsolated();

		act(() => setWalletSessionStage("signed-out"));
		expect(chips()).toEqual(ALL_CHIPS);
		act(() => setWalletSessionStage("connected"));
		expect(listedCoins()).toEqual(["BTC", "ETH"]);
		expect(chips()).toEqual(ALL_CHIPS);
	});
});

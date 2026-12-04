// @vitest-environment jsdom

import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePositionsView } from "@/components/trade/mobile/mobile-positions-view";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";

const listeners = vi.hoisted(() => new Set<() => void>());
const state = vi.hoisted(() => ({
	version: 0,
	status: "subscribing" as "idle" | "subscribing" | "active" | "error",
	isStale: false,
	data: undefined as { user: string; clearinghouseStates: unknown[] } | undefined,
}));

vi.mock("../../../../../packages/hl-react/src/provider", () => ({
	useHyperliquid: () => ({ clientKey: "0x1111111111111111111111111111111111111111" }),
}));
vi.mock("../../../../../packages/hl-react/src/hooks/useSubscription", () => ({
	useSubscription: (method: string) => {
		useSyncExternalStore(
			(listener) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
			() => state.version,
		);
		if (method !== "allDexsClearinghouseState") return { data: undefined };
		return { status: state.status, isStale: state.isStale, data: state.data, lastMessageAt: undefined };
	},
}));
vi.mock("@/lib/hyperliquid", async () => {
	const { useUserPositions } = await import("../../../../../packages/hl-react/src/account/use-user-positions");
	return {
		useHyperliquid: () => ({ clientKey: "0x1111111111111111111111111111111111111111", env: "Mainnet" }),
		useMarkets: () => ({ getMarket: () => undefined, getAssetId: () => undefined, isLoading: false, error: null }),
		useMarketsInfo: () => ({ getMarketInfo: () => undefined }),
		useSelectedMarketInfo: () => ({ data: undefined }),
		useUserPositions,
		useSubscription: (method: string) =>
			method === "twapStates"
				? { data: { states: [] }, status: "active", isStale: false }
				: { data: { orders: [] }, status: "active", isStale: false },
	};
});
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isConnected: true, address: "0x1111111111111111111111111111111111111111" }),
}));
vi.mock("@/hooks/trade/use-balance-rows", () => ({
	useBalanceRows: () => ({
		balances: [],
		hasAllDexsSnapshot: state.data !== undefined,
		isDataReady: state.data !== undefined,
		isPending: false,
	}),
}));
vi.mock("@/stores/use-global-settings-store", () => ({
	useGlobalSettingsActions: () => ({ setPositionsActiveTab: vi.fn() }),
	usePositionsActiveTab: () => "positions",
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, tradeRestricted: false, isError: false }),
}));
vi.mock("@/hooks/trade/use-position-market-close-action", () => ({
	usePositionMarketCloseAction: () => ({ open: vi.fn(), pendingAssetId: null }),
}));
vi.mock("@/hooks/trade/use-position-close-all-action", () => ({
	usePositionCloseAllAction: () => ({
		canOpen: false,
		open: vi.fn(),
		unavailableReason: "Close all is currently unavailable.",
	}),
}));
vi.mock("@/stores/use-order-entry-store", () => ({ useOrderEntryActions: () => ({ setSide: vi.fn() }) }));
vi.mock("@/stores/use-position-dialog-store", () => ({
	usePositionDialogActions: () => ({
		openIsolatedMargin: vi.fn(),
		openLimitClose: vi.fn(),
		openReverse: vi.fn(),
		openTpSl: vi.fn(),
	}),
}));
vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ activeTab: "markets", setActiveTab: vi.fn() }),
}));
vi.mock("@/components/trade/positions/position-pnl-share-modal", () => ({ PositionPnlShareModal: () => null }));
vi.mock("@/components/trade/mobile/mobile-bottom-nav", () => ({ MobileBottomNavSpacer: () => null }));
vi.mock("@/components/trade/mobile/mobile-funding-tab", () => ({ MobileFundingTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-history-tab", () => ({ MobileHistoryTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-orders-history-tab", () => ({ MobileOrdersHistoryTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-orders-tab", () => ({ MobileOrdersTab: () => null }));
vi.mock("@/components/trade/mobile/mobile-twap-tab", () => ({ MobileTwapTab: () => null }));

describe("phone positions snapshot presentation", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(state, { version: 0, status: "subscribing", isStale: false, data: undefined });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function render() {
		act(() => root.render(<MobilePositionsView includeBottomNavSpacer={false} />));
	}

	function update(next: Partial<Omit<typeof state, "version">>) {
		Object.assign(state, next, { version: state.version + 1 });
		act(() => {
			for (const listener of listeners) listener();
		});
	}

	function pending() {
		return container.querySelector<HTMLElement>('[data-slot="data-pending"]');
	}

	function positionsCountSlot() {
		return container.querySelector<HTMLElement>('[data-mobile-position-tab-count="positions"]');
	}

	function filterRow() {
		return container.querySelector<HTMLElement>('[data-testid="mobile-position-filter-row"]');
	}

	it("marks only a waiting first snapshot busy and stops spinning on a failed subscription", () => {
		render();
		expect(pending()?.getAttribute("aria-busy")).toBe("true");
		expect(positionsCountSlot()?.querySelector('[role="status"]')).not.toBeNull();
		expect(container.textContent).not.toContain("No active positions.");

		update({ status: "error" });
		expect(pending()?.getAttribute("aria-busy")).toBe("false");
		expect(positionsCountSlot()?.querySelector('[role="status"]')).toBeNull();
		expect(positionsCountSlot()?.textContent).toBe("");
		expect(container.querySelector('[data-mobile-position-tab-count="orders"]')?.textContent).toBe("(0)");
		expect(container.textContent).not.toContain("No active positions.");
		expect(container.textContent).not.toContain("Failed to load positions");
		expect(filterRow()).not.toBeNull();
	});

	it("does not spin or conclude empty on a stale snapshot", () => {
		state.status = "active";
		state.isStale = true;
		state.data = { user: OWNER, clearinghouseStates: [] };
		render();
		expect(pending()?.getAttribute("aria-busy")).toBe("false");
		expect(positionsCountSlot()?.querySelector('[role="status"]')).toBeNull();
		expect(container.textContent).not.toContain("No active positions.");
	});

	it("keeps the filter row above a confirmed empty snapshot", () => {
		render();
		const pendingRow = filterRow();
		expect(pendingRow).not.toBeNull();

		update({ status: "active", data: { user: OWNER, clearinghouseStates: [] } });
		expect(pending()).toBeNull();
		expect(container.textContent).toContain("No active positions.");
		const emptyRow = filterRow();
		expect(emptyRow).not.toBeNull();
		expect(emptyRow).toBe(pendingRow);
		expect(positionsCountSlot()?.textContent).toBe("(0)");
		const closeAll = container.querySelector<HTMLButtonElement>('[data-testid="mobile-close-all-positions"]');
		expect(closeAll?.disabled).toBe(true);
		const toggle = container.querySelector<HTMLButtonElement>('[data-testid="toggle-position-details"]');
		expect(toggle?.disabled).toBe(true);
		const direction = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by direction:"]',
		);
		expect(direction?.disabled).toBe(false);
	});
});

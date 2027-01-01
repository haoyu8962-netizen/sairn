/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
	accountAbstraction: "disabled" as "disabled" | "unifiedAccount" | "portfolioMargin",
	activeTab: "positions",
	depositAvailable: true,
	depositUnavailableReason: null as string | null,
	geoStatus: "allowed" as "allowed" | "restricted" | "unresolved",
	loadedLazyComponents: new Set<string>(),
	openDepositModal: vi.fn(),
	pendingLazyComponent: new Promise<void>(() => undefined),
	preloadLazyComponent: vi.fn(),
	setPositionsActiveTab: vi.fn(),
	snapshotsReady: true,
	dexAccountValues: { "": "100" } as Record<string, string>,
	spotBalances: [{ coin: "USDC", total: "2" }],
}));

const accountBalances = {
	allDexClearinghouseStates: [],
	crossMaintenanceMarginUsed: "2",
	dex: "",
	marginSummary: { accountValue: "100", totalNtlPos: "0", totalMarginUsed: "0", totalRawUsd: "100" },
	perpPositions: [],
	perpSummary: { accountValue: "100", totalMarginUsed: "0", totalNtlPos: "0", totalRawUsd: "100" },
	spotAvailableAfterMaintenance: [],
	withdrawable: "100",
	hasAllDexsSnapshot: true,
	hasSpotStateSnapshot: true,
	hasError: false,
	isDataStale: false,
	isLoading: false,
	isPerpStateStale: false,
	isSpotStateStale: false,
	perpStateStatus: "success",
	perpStateReceivedAt: Date.now(),
	spotStateStatus: "success",
	spotStateReceivedAt: Date.now(),
	portfolioMarginRatio: null,
};

function getDexState(accountValue: string) {
	const summary = { accountValue, totalNtlPos: "0", totalMarginUsed: "0", totalRawUsd: accountValue };
	return { marginSummary: summary, crossMarginSummary: summary, perpSummary: summary, withdrawable: accountValue };
}

function getMainDexBalances() {
	const mainValue = testState.dexAccountValues[""];
	return {
		...(mainValue === undefined ? undefined : getDexState(mainValue)),
		allDexClearinghouseStates: Object.entries(testState.dexAccountValues).map(([dex, value]) => [
			dex,
			getDexState(value),
		]),
	};
}

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: (value: unknown) =>
		value === "disabled" || value === "unifiedAccount" || value === "portfolioMargin",
	useDefaultDexBalances: () => ({
		...accountBalances,
		...getMainDexBalances(),
		accountAbstraction: testState.accountAbstraction,
		spotBalances: testState.spotBalances,
		hasAllDexsSnapshot: testState.snapshotsReady,
		hasSpotStateSnapshot: testState.snapshotsReady,
		isLoading: !testState.snapshotsReady,
		perpStateStatus: testState.snapshotsReady ? "success" : "pending",
		spotStateStatus: testState.snapshotsReady ? "success" : "pending",
	}),
	useSelectedDexBalances: () => ({
		...accountBalances,
		...getMainDexBalances(),
		accountAbstraction: testState.accountAbstraction,
		spotBalances: testState.spotBalances,
		hasAllDexsSnapshot: testState.snapshotsReady,
		hasSpotStateSnapshot: testState.snapshotsReady,
		isLoading: !testState.snapshotsReady,
		perpStateStatus: testState.snapshotsReady ? "success" : "pending",
		spotStateStatus: testState.snapshotsReady ? "success" : "pending",
		hasOwnerBalanceSnapshots: testState.snapshotsReady,
		snapshotAvailability: {
			perpStateStatus: testState.snapshotsReady ? "success" : "pending",
			isDataStale: false,
			isLoading: !testState.snapshotsReady,
			hasError: false,
		},
	}),
}));

vi.mock("@/hooks/trade/use-spot-token-usd-prices", () => ({
	useSpotTokenUsdPriceState: () => ({ prices: {}, status: "success" }),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x1234", hasWalletAccess: true, isConnected: true }),
}));

vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({
		available: testState.depositAvailable && testState.geoStatus === "allowed",
		unavailableLabel: "Deposit unavailable",
		unavailableReason:
			testState.geoStatus === "allowed"
				? testState.depositUnavailableReason
				: "Funds actions are unavailable in this region.",
	}),
}));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({
		actionsBlocked: testState.geoStatus !== "allowed",
		country: testState.geoStatus === "unresolved" ? null : "GB",
		isError: false,
		isResolved: testState.geoStatus !== "unresolved",
		proxy: false,
		retry: vi.fn().mockResolvedValue({
			data: { country: "GB", proxy: false, tradeRestricted: testState.geoStatus === "restricted" },
			isError: false,
		}),
		tradeRestricted: testState.geoStatus === "restricted",
	}),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({
		builderPerp: [],
		getMarket: () => ({ shortName: "GOOGL" }),
		getToken: () => ({ index: 0 }),
	}),
	useSelectedMarketInfo: () => ({ data: { name: "xyz:GOOGL", kind: "builderPerp", dex: "xyz" } }),
	useSubscription: (name: string) => {
		if (name === "activeAssetData") return { data: undefined, status: "subscribing", isStale: false };
		return name === "openOrders"
			? {
					data: { orders: [{ oid: 1 }, { oid: 2 }] },
					status: testState.snapshotsReady ? "active" : "subscribing",
					isStale: false,
				}
			: {
					data: { states: [[45, {}]] },
					status: testState.snapshotsReady ? "active" : "subscribing",
					isStale: false,
				};
	},
	useInfo: () => ({
		data: undefined,
		dataUpdatedAt: 0,
		isSuccess: false,
		isPlaceholderData: false,
		isFetchedAfterMount: false,
	}),
	useUserPositions: () => ({
		positions: [{ coin: "xyz:GOOGL", dex: "xyz" }],
		isLoading: !testState.snapshotsReady,
		hasError: false,
	}),
}));

vi.mock("@/lib/lazy", () => ({
	createLazyComponent: (_loader: unknown, name: string) =>
		Object.assign(
			function MockLazyComponent({
				toolbarTarget,
				pnlMode,
				onPnlModeChange,
			}: {
				toolbarTarget?: HTMLElement | null;
				pnlMode?: string;
				onPnlModeChange?: (mode: "roe" | "priceChange") => void;
			}) {
				if (!testState.loadedLazyComponents.has(name)) throw testState.pendingLazyComponent;

				return (
					<>
						{toolbarTarget
							? createPortal(<div data-mock-toolbar={name} data-testid={`${name}-header-actions`} />, toolbarTarget)
							: null}
						<div data-lazy-component={name} data-pnl-mode={pnlMode} />
						{onPnlModeChange ? (
							<button type="button" data-pnl-mode-toggle onClick={() => onPnlModeChange("priceChange")} />
						) : null}
					</>
				);
			},
			{
				preload: () => {
					testState.preloadLazyComponent(name);
					testState.loadedLazyComponents.add(name);
					return Promise.resolve();
				},
			},
		),
}));

vi.mock("@/lib/performance/render-profile", () => ({
	useRenderCommitTrack: () => undefined,
}));

vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: testState.openDepositModal }),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useGlobalSettingsActions: () => ({ setPositionsActiveTab: testState.setPositionsActiveTab }),
	usePositionsActiveTab: () => testState.activeTab,
}));

import { PositionFilterToolbar } from "@/components/trade/positions/position-filter-toolbar";
import { PositionsPanel } from "@/components/trade/positions/positions-panel";

describe("desktop positions panel shell", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		testState.accountAbstraction = "disabled";
		testState.spotBalances = [{ coin: "USDC", total: "2" }];
		testState.dexAccountValues = { "": "100" };
		testState.activeTab = "positions";
		testState.depositAvailable = true;
		testState.depositUnavailableReason = null;
		testState.geoStatus = "allowed";
		testState.loadedLazyComponents.clear();
		for (const name of [
			"BalancesTab",
			"AccountTransfersTab",
			"FundingTab",
			"HistoryTab",
			"OrdersHistoryTab",
			"OrdersTab",
			"PositionsTab",
			"TwapTab",
		]) {
			testState.loadedLazyComponents.add(name);
		}
		testState.openDepositModal.mockReset();
		testState.preloadLazyComponent.mockReset();
		testState.setPositionsActiveTab.mockReset();
		testState.snapshotsReady = true;
		i18n.load("en", {});
		i18n.activate("en");
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
	});

	function renderNode(node: ReactNode) {
		act(() => {
			root.render(<I18nProvider i18n={i18n}>{node}</I18nProvider>);
		});
	}

	function render(includeTransfers = false) {
		renderNode(<PositionsPanel includeTransfers={includeTransfers} />);
	}

	it("keeps the positions PNL display mode while another account tab is shown", () => {
		render();
		const positionsTab = () => container.querySelector('[data-lazy-component="PositionsTab"]');
		expect(positionsTab()?.getAttribute("data-pnl-mode")).toBe("roe");

		act(() => container.querySelector<HTMLButtonElement>("[data-pnl-mode-toggle]")?.click());
		expect(positionsTab()?.getAttribute("data-pnl-mode")).toBe("priceChange");

		testState.activeTab = "orders";
		render();
		expect(positionsTab()).toBeNull();

		testState.activeTab = "positions";
		render();
		expect(positionsTab()?.getAttribute("data-pnl-mode")).toBe("priceChange");
	});

	it.each([
		{
			name: "counts the USDC a unified account shares with its perps once",
			accountAbstraction: "unifiedAccount" as const,
			spotBalances: [{ coin: "USDC", total: "2" }],
			label: "Balances(1)",
		},
		{
			name: "counts separate perp and spot USDC twice",
			accountAbstraction: "disabled" as const,
			spotBalances: [{ coin: "USDC", total: "2" }],
			label: "Balances(2)",
		},
		{
			name: "counts the shared USDC of a portfolio margin account that borrowed it",
			accountAbstraction: "portfolioMargin" as const,
			spotBalances: [
				{ coin: "USDC", total: "-19137065" },
				{ coin: "HYPE", total: "529268" },
			],
			label: "Balances(2)",
		},
		{
			name: "counts every funded DEX of a Manual account",
			accountAbstraction: "disabled" as const,
			dexAccountValues: { "": "100", xyz: "25", km: "0", flx: "3" },
			spotBalances: [{ coin: "USDC", total: "2" }],
			label: "Balances(4)",
		},
		{
			name: "counts the HIP-3 balance of a Manual account whose main DEX is empty",
			accountAbstraction: "disabled" as const,
			dexAccountValues: { "": "0", xyz: "25" },
			spotBalances: [],
			label: "Balances(1)",
		},
		{
			name: "counts the shared USDC of a unified account once whatever its DEXs hold",
			accountAbstraction: "unifiedAccount" as const,
			dexAccountValues: { "": "100", xyz: "25" },
			spotBalances: [{ coin: "USDC", total: "2" }],
			label: "Balances(1)",
		},
	])("$name", ({ label, ...account }) => {
		Object.assign(testState, account);
		render();

		expect(container.querySelector('[role="tab"]')?.textContent).toBe(label);
	});

	it("keeps the canonical seven tabs and their live counts", () => {
		render();

		const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'));
		expect(tabs.map((tab) => tab.textContent)).toEqual([
			"Balances(2)",
			"Positions(1)",
			"Open Orders(2)",
			"TWAP(1)",
			"Trade History",
			"Funding Payments",
			"Order History",
		]);
		expect(tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent).toBe("Positions(1)");
		expect(container.querySelectorAll("[data-position-tab-count]")).toHaveLength(4);
	});

	it("preloads compact history tabs while idle without dimming or mounting hidden panels", () => {
		vi.useFakeTimers();
		testState.loadedLazyComponents.delete("FundingTab");
		testState.loadedLazyComponents.delete("HistoryTab");
		testState.loadedLazyComponents.delete("OrdersHistoryTab");
		render();

		expect(testState.preloadLazyComponent).not.toHaveBeenCalled();

		act(() => vi.advanceTimersByTime(1_000));

		expect(testState.preloadLazyComponent.mock.calls.map(([name]) => name)).toEqual([
			"FundingTab",
			"HistoryTab",
			"OrdersHistoryTab",
		]);

		testState.activeTab = "history";
		render();

		const activeContent = container.querySelector<HTMLElement>('[data-lazy-component="HistoryTab"]')?.parentElement;
		expect(activeContent?.className).not.toContain("opacity-70");
		expect(container.querySelector('[role="status"]')).toBeNull();
		expect(container.querySelector('[data-lazy-component="FundingTab"]')).toBeNull();
		expect(container.querySelector('[data-lazy-component="OrdersHistoryTab"]')).toBeNull();
	});

	it("preloads a history chunk from pointer, focus, and direct tab intent", () => {
		vi.useFakeTimers();
		testState.loadedLazyComponents.delete("FundingTab");
		testState.loadedLazyComponents.delete("HistoryTab");
		testState.loadedLazyComponents.delete("OrdersHistoryTab");
		render();

		const historyTab = container.querySelector<HTMLElement>('[data-positions-tab="history"]');
		const fundingTab = container.querySelector<HTMLElement>('[data-positions-tab="funding"]');
		const ordersHistoryTab = container.querySelector<HTMLElement>('[data-positions-tab="orders-history"]');

		act(() => historyTab?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
		expect(testState.preloadLazyComponent).toHaveBeenLastCalledWith("HistoryTab");

		act(() => fundingTab?.focus());
		expect(testState.preloadLazyComponent).toHaveBeenLastCalledWith("FundingTab");

		act(() => ordersHistoryTab?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
		expect(testState.preloadLazyComponent).toHaveBeenLastCalledWith("OrdersHistoryTab");

		testState.preloadLazyComponent.mockClear();
		act(() => historyTab?.click());
		expect(testState.preloadLazyComponent).toHaveBeenCalledWith("HistoryTab");
		expect(testState.setPositionsActiveTab).toHaveBeenCalledWith("history");
	});

	it("reserves count geometry while connected snapshots are loading without displaying stale values", () => {
		testState.snapshotsReady = false;
		render();

		const slots = Array.from(container.querySelectorAll<HTMLElement>("[data-position-tab-count]"));
		expect(slots).toHaveLength(4);
		for (const slot of slots) {
			expect(slot.className).toContain(slot.dataset.positionTabCount === "orders" ? "min-w-[5ch]" : "min-w-[3ch]");
			expect(slot.textContent).toBe("");
		}
		expect(
			Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'), (tab) => tab.textContent).slice(0, 4),
		).toEqual(["Balances", "Positions", "Open Orders", "TWAP"]);
	});

	it("matches the 1a tab rhythm and keeps the position filter without funds actions", () => {
		render();

		const header = container.querySelector<HTMLElement>('[data-testid="positions-toolbar-header"]');
		expect(header?.className).toContain("h-[45px]");
		expect(header?.className).toContain("px-5");
		expect(header?.className).toContain("border-market-close-stroke-card");

		const tabList = container.querySelector<HTMLElement>('[role="tablist"]');
		expect(tabList?.className).toContain("gap-0.5");
		const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'));
		for (const tab of tabs) {
			expect(tab.className).toContain("text-2sm");
			expect(tab.className).toContain("px-3");
			expect(tab.className).toContain("duration-[120ms]");
			expect(tab.className).toContain("font-medium");
			expect(tab.className).not.toContain("data-active:font-bold");
		}

		const indicator = Array.from(tabList?.children ?? []).find((element) =>
			element.className.includes("bg-market-close-fg"),
		) as HTMLElement | undefined;
		expect(indicator?.className).toContain("h-0.5");
		expect(indicator?.className).toContain("transition-[left]");
		expect(indicator?.className).toContain("duration-[120ms]");
		expect(indicator?.className).toContain("ease-linear");

		const filterToolbar = container.querySelector<HTMLElement>('[data-testid="position-filter-toolbar"]');
		expect(filterToolbar?.className).toContain("gap-2");
		expect(header?.lastElementChild?.lastElementChild).toBe(filterToolbar);
		const depositButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent === "Deposit",
		);
		const withdrawButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent === "Withdraw",
		);
		expect(depositButton).toBeUndefined();
		expect(withdrawButton).toBeUndefined();
		expect(testState.openDepositModal).not.toHaveBeenCalled();
		const directionFilter = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by direction:"]',
		);
		const marketFilter = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by market:"]',
		);
		expect(directionFilter).toBeNull();
		expect(marketFilter?.textContent).toContain("Asset: All");
		for (const filter of [marketFilter]) {
			expect(filter?.className).toContain("h-[27px]");
			expect(filter?.className).toContain("rounded-[7px]");
			expect(filter?.className).toContain("border-market-close-stroke-card");
		}
	});

	it("reveals the selected tab without changing the page scroll axis", () => {
		testState.activeTab = "orders-history";
		const scrollByDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollBy");
		const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
		const scrollBy = vi.fn();
		const scrollIntoView = vi.fn();
		Object.defineProperty(HTMLElement.prototype, "scrollBy", { configurable: true, value: scrollBy });
		Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
		const getBoundingClientRect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
		getBoundingClientRect.mockImplementation(function (this: HTMLElement) {
			if (this.dataset.testid === "positions-tabs-scroll") {
				return { bottom: 45, height: 45, left: 0, right: 320, top: 0, width: 320, x: 0, y: 0, toJSON() {} };
			}
			if (this.dataset.positionsTab === "orders-history") {
				return {
					bottom: 45,
					height: 45,
					left: 360,
					right: 460,
					top: 0,
					width: 100,
					x: 360,
					y: 0,
					toJSON() {},
				};
			}
			return { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0, x: 0, y: 0, toJSON() {} };
		});

		try {
			render();
			expect(scrollBy).toHaveBeenCalledWith({ behavior: "auto", left: 140, top: 0 });
			expect(scrollIntoView).not.toHaveBeenCalled();
		} finally {
			getBoundingClientRect.mockRestore();
			if (scrollByDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollBy", scrollByDescriptor);
			else Reflect.deleteProperty(HTMLElement.prototype, "scrollBy");
			if (scrollIntoViewDescriptor) {
				Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoViewDescriptor);
			} else {
				Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
			}
		}
	});

	it.each(["balances", "positions", "twap", "history"])("does not show funds actions on the %s tab", (activeTab) => {
		testState.activeTab = activeTab;
		render();

		const actions = container.querySelector<HTMLElement>('[data-testid="positions-header-actions"]');
		expect(Array.from(actions?.querySelectorAll("button") ?? [], (button) => button.textContent)).not.toContain(
			"Deposit",
		);
		expect(Array.from(actions?.querySelectorAll("button") ?? [], (button) => button.textContent)).not.toContain(
			"Withdraw",
		);
		if (activeTab !== "balances" && activeTab !== "positions") expect(actions?.className).not.toContain("ps-3");
		expect(actions?.className).not.toContain("pl-3");
	});

	it("mounts the balance settings in the tab header", () => {
		testState.activeTab = "balances";
		render();

		const actions = container.querySelector<HTMLElement>('[data-testid="positions-header-actions"]');
		expect(actions?.className).toContain("ps-3");
		expect(actions?.querySelector('[data-testid="BalancesTab-header-actions"]')).not.toBeNull();
	});

	it("keeps funds actions on the account transfers tab", () => {
		testState.activeTab = "transfers";
		render(true);

		const actions = container.querySelector<HTMLElement>('[data-testid="positions-header-actions"]');
		const depositButton = Array.from(actions?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
			(button) => button.textContent === "Deposit",
		);
		const withdrawButton = Array.from(actions?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
			(button) => button.textContent === "Withdraw",
		);
		expect(depositButton).toBeDefined();
		expect(withdrawButton).toBeDefined();
		act(() => depositButton?.click());
		act(() => withdrawButton?.click());
		expect(testState.openDepositModal).toHaveBeenNthCalledWith(1, "deposit");
		expect(testState.openDepositModal).toHaveBeenNthCalledWith(2, "withdraw");
	});

	it.each(["restricted", "unresolved"] as const)(
		"keeps the transfers-tab withdrawal inert when geo is %s",
		(geoStatus) => {
			testState.activeTab = "transfers";
			testState.geoStatus = geoStatus;
			render(true);

			const withdrawButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
				(button) => button.textContent === "Withdraw",
			);
			expect(withdrawButton?.getAttribute("aria-disabled")).toBe("true");
			act(() => withdrawButton?.click());
			expect(testState.openDepositModal).not.toHaveBeenCalledWith("withdraw");
		},
	);

	it("keeps the transfers Deposit entry inert with an explicit reason when its path is unavailable", () => {
		testState.activeTab = "transfers";
		testState.depositAvailable = false;
		testState.depositUnavailableReason = "Deposits from external wallets are not enabled on Mainnet.";
		render(true);

		const actions = container.querySelector<HTMLElement>('[data-testid="positions-header-actions"]');
		const depositButton = Array.from(actions?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
			(button) => button.textContent === "Deposit",
		);
		expect(depositButton?.disabled).toBe(true);
		expect(depositButton?.getAttribute("aria-label")).toBe("Deposit unavailable");
		expect(depositButton?.title).toBe("Deposits from external wallets are not enabled on Mainnet.");
		act(() => depositButton?.click());
		expect(testState.openDepositModal).not.toHaveBeenCalled();
	});

	it.each([
		["orders", "OrdersTab"],
		["funding", "FundingTab"],
		["orders-history", "OrdersHistoryTab"],
	])("replaces the funds actions with the %s tab toolbar", (activeTab, componentName) => {
		testState.activeTab = activeTab;
		render();

		const actions = container.querySelector<HTMLElement>('[data-testid="positions-header-actions"]');
		expect(actions).not.toBeNull();
		expect(actions?.querySelector(`[data-mock-toolbar="${componentName}"]`)).not.toBeNull();
		expect(Array.from(actions?.querySelectorAll("button") ?? [], (button) => button.textContent)).not.toContain(
			"Deposit",
		);
		expect(Array.from(actions?.querySelectorAll("button") ?? [], (button) => button.textContent)).not.toContain(
			"Withdraw",
		);
	});

	it("gives the mobile filter placeholder labels, the shared 27px chip and a 44px touch area", () => {
		renderNode(
			<PositionFilterToolbar
				direction="all"
				margin="all"
				market={{ type: "all" }}
				marketOptions={[]}
				onDirectionChange={vi.fn()}
				onMarginChange={vi.fn()}
				onMarketChange={vi.fn()}
				mobile
			/>,
		);

		const directionFilter = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by direction:"]',
		);
		const marginFilter = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Filter positions by margin mode:"]',
		);
		expect(directionFilter?.textContent).toContain("Direction");
		expect(directionFilter?.textContent).not.toContain("Direction: All");
		expect(marginFilter?.textContent).toContain("Margin");
		for (const filter of [directionFilter, marginFilter]) {
			expect(filter?.className).toContain("!h-[27px]");
			expect(filter?.className).toContain("px-[9px]");
			expect(filter?.className).toContain("after:h-11");
		}
	});
});

import { useLingui } from "@lingui/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@sairn/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { positionsTab, positionsTabs } from "@/components/trade/mobile/mobile-positions-tabs-view";
import { Spinner } from "@/components/ui/spinner";
import { PORTFOLIO_TRANSFERS_TAB } from "@/config/account-ledger";
import { HL_ALL_DEXS } from "@/config/app";
import { isRtlLocale } from "@/config/i18n";
import { MOBILE_POSITIONS_TABS, type MobilePositionsTabValue } from "@/config/trade";
import { getReadyItemCount } from "@/domain/trade/position-toolbar";
import { getTwapViewState } from "@/domain/trade/twap";
import { useBalanceRows } from "@/hooks/trade/use-balance-rows";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useHyperliquid, useSubscription, useUserPositions } from "@/lib/hyperliquid";
import { toBig } from "@/lib/trade/numbers";
import { useGlobalSettingsActions, usePositionsActiveTab } from "@/stores/use-global-settings-store";
import { MobileBottomNavSpacer } from "./mobile-bottom-nav";
import { MobileFundingTab } from "./mobile-funding-tab";
import { MobileHistoryTab } from "./mobile-history-tab";
import { MobileOrdersHistoryTab } from "./mobile-orders-history-tab";
import { MobileOrdersTab } from "./mobile-orders-tab";
import { MobilePositionsTab } from "./mobile-positions-tab";
import { MobilePositionsPanelView, MobilePositionsTabsView } from "./mobile-positions-tabs-view";
import { MobileTwapTab } from "./mobile-twap-tab";
import { type MobilePositionsDisclosureStates, useMobilePositionsDisclosureStates } from "./use-mobile-disclosure-set";

type TabValue = MobilePositionsTabValue | "transfers";
export type MobileDataScrollMode = "contained" | "page";

const MOBILE_POSITIONS_TAB_VALUES = new Set<string>(MOBILE_POSITIONS_TABS.map((tab) => tab.value));
const COUNTED_MOBILE_POSITION_TABS = new Set<TabValue>(["balances", "positions", "orders", "twap"]);
const MOBILE_TAB_PREFERENCE_DELAY_MS = 120;
const MOBILE_TAB_EDGE_FADE_WIDTH_PX = 28;

interface Props {
	className?: string;
	scrollMode?: MobileDataScrollMode;
	includeBottomNavSpacer?: boolean;
	balancesContent?: ReactNode;
	transfersContent?: ReactNode;
	disclosureStates?: MobilePositionsDisclosureStates;
	onGoToTrade?: () => void;
}

export function MobilePositionsView({
	className,
	scrollMode = "contained",
	includeBottomNavSpacer = true,
	balancesContent,
	transfersContent,
	disclosureStates,
	onGoToTrade,
}: Props) {
	const { _, i18n } = useLingui();
	const locale = i18n.locale;
	const storedActiveTab = usePositionsActiveTab();
	const hasTransfersTab = transfersContent != null;
	const [pendingActiveTab, setPendingActiveTab] = useState<TabValue | null>(null);
	const resolvedStoredActiveTab = resolveMobilePositionsTab(storedActiveTab, hasTransfersTab);
	const activeTab =
		pendingActiveTab === null ? resolvedStoredActiveTab : resolveMobilePositionsTab(pendingActiveTab, hasTransfersTab);
	const tabs = [...MOBILE_POSITIONS_TABS, ...(hasTransfersTab ? [PORTFOLIO_TRANSFERS_TAB] : [])];
	const { setPositionsActiveTab } = useGlobalSettingsActions();
	const tabScrollRef = useRef<HTMLDivElement>(null);
	const tabPreferenceTimerRef = useRef<number | null>(null);
	const pendingTabPreferenceRef = useRef<TabValue | null>(null);
	const { address, isConnected } = useWalletSession();
	const { env } = useHyperliquid();
	const disclosureIdentity = isConnected && address ? `${env}:${address.toLowerCase()}` : null;
	const localDisclosureStates = useMobilePositionsDisclosureStates(disclosureIdentity);
	const activeDisclosureStates =
		disclosureStates?.identity === disclosureIdentity ? disclosureStates : localDisclosureStates;
	const { balances, hasAllDexsSnapshot, isDataReady: isBalancesReady, isPending: balancesLoading } = useBalanceRows();
	const {
		positions,
		isLoading: isLoadingState,
		hasError: positionsError,
		isStale: positionsStale,
	} = useUserPositions();
	const isPageScroll = scrollMode === "page";

	const {
		data: ordersEvent,
		status: ordersStatus,
		isStale: ordersStale,
	} = useSubscription(
		"openOrders",
		{ user: address ?? "0x0", dex: HL_ALL_DEXS },
		{ enabled: isConnected && !!address },
	);
	const openOrders = ordersEvent?.orders;
	const {
		data: twapStatesEvent,
		status: twapStatesStatus,
		isStale: twapStatesStale,
	} = useSubscription(
		"twapStates",
		{ user: address ?? "0x0", dex: HL_ALL_DEXS },
		{ enabled: isConnected && !!address },
	);
	const isLoadingOrders = isAwaitingSnapshot(ordersStatus, ordersEvent !== undefined);
	const isLoadingTwap = isAwaitingSnapshot(twapStatesStatus, twapStatesEvent !== undefined);
	const twapViewState = getTwapViewState({
		isConnected,
		status: twapStatesStatus,
		hasData: twapStatesEvent !== undefined,
		isStale: twapStatesStale,
	});

	useEffect(() => {
		if (storedActiveTab === activeTab) {
			pendingTabPreferenceRef.current = null;
			if (pendingActiveTab !== null) setPendingActiveTab(null);
			return;
		}

		pendingTabPreferenceRef.current = activeTab;
		const timerId = window.setTimeout(() => {
			if (pendingTabPreferenceRef.current !== activeTab) return;
			pendingTabPreferenceRef.current = null;
			tabPreferenceTimerRef.current = null;
			setPositionsActiveTab(activeTab);
			setPendingActiveTab((current) =>
				current !== null && resolveMobilePositionsTab(current, hasTransfersTab) === activeTab ? null : current,
			);
		}, MOBILE_TAB_PREFERENCE_DELAY_MS);
		tabPreferenceTimerRef.current = timerId;

		return () => {
			window.clearTimeout(timerId);
			if (tabPreferenceTimerRef.current === timerId) tabPreferenceTimerRef.current = null;
		};
	}, [activeTab, hasTransfersTab, pendingActiveTab, setPositionsActiveTab, storedActiveTab]);

	useEffect(() => {
		function flushPendingTabPreference() {
			const pendingTab = pendingTabPreferenceRef.current;
			if (pendingTab === null) return;
			if (tabPreferenceTimerRef.current !== null) window.clearTimeout(tabPreferenceTimerRef.current);
			tabPreferenceTimerRef.current = null;
			pendingTabPreferenceRef.current = null;
			setPositionsActiveTab(pendingTab);
		}
		function handleVisibilityChange() {
			if (document.visibilityState === "hidden") flushPendingTabPreference();
		}

		window.addEventListener("pagehide", flushPendingTabPreference);
		document.addEventListener("visibilitychange", handleVisibilityChange);
		return () => {
			window.removeEventListener("pagehide", flushPendingTabPreference);
			document.removeEventListener("visibilitychange", handleVisibilityChange);
			flushPendingTabPreference();
		};
	}, [setPositionsActiveTab]);

	const positionsCount = getReadyItemCount({
		isConnected,
		isReady: hasAllDexsSnapshot && !isLoadingState && !positionsError && !positionsStale,
		count: positions.reduce((count, entry) => {
			const size = toBig(entry.szi);
			return size && !size.eq(0) ? count + 1 : count;
		}, 0),
	});
	const ordersCount = getReadyItemCount({
		isConnected,
		isReady: ordersStatus === "active" && !ordersStale && ordersEvent !== undefined,
		count: openOrders?.length ?? 0,
	});
	const twapCount = getReadyItemCount({
		isConnected,
		isReady: twapViewState === "ready",
		count: twapStatesEvent?.states?.length ?? 0,
	});
	const balancesCount = getReadyItemCount({
		isConnected,
		isReady: isBalancesReady,
		count: balances.length,
	});

	useEffect(() => {
		const scroller = tabScrollRef.current;
		if (!scroller) return;
		const scrollContainer: HTMLDivElement = scroller;

		function keepSelectedTabVisible() {
			const selectedTab = scrollContainer.querySelector<HTMLElement>(`[data-mobile-account-tab="${activeTab}"]`);
			if (!selectedTab) return;

			const scrollerRect = scrollContainer.getBoundingClientRect();
			const selectedTabRect = selectedTab.getBoundingClientRect();
			const horizontalDelta = getHorizontalTabScrollDelta(
				scrollerRect,
				selectedTabRect,
				isElementRtl(scrollContainer, locale),
			);
			if (horizontalDelta === 0) return;

			if (typeof scrollContainer.scrollBy === "function") {
				scrollContainer.scrollBy({ left: horizontalDelta, top: 0, behavior: "auto" });
			} else {
				scrollContainer.scrollLeft += horizontalDelta;
			}
		}

		keepSelectedTabVisible();
		if (typeof ResizeObserver === "undefined") return;

		const resizeObserver = new ResizeObserver(keepSelectedTabVisible);
		resizeObserver.observe(scrollContainer);
		for (const tab of scrollContainer.querySelectorAll<HTMLElement>("[data-mobile-account-tab]")) {
			resizeObserver.observe(tab);
		}
		return () => resizeObserver.disconnect();
	}, [activeTab, locale]);

	function handleTabChange(value: string) {
		const nextTab = resolveMobilePositionsTab(value, hasTransfersTab);
		pendingTabPreferenceRef.current = nextTab === storedActiveTab ? null : nextTab;
		setPendingActiveTab(nextTab === resolvedStoredActiveTab ? null : nextTab);
	}

	function getTabCount(tabValue: TabValue): number | null {
		if (tabValue === "balances") return balancesCount;
		if (tabValue === "positions") return positionsCount;
		if (tabValue === "orders") return ordersCount;
		if (tabValue === "twap") return twapCount;
		return null;
	}

	function isTabLoading(tabValue: TabValue): boolean {
		if (!isConnected) return false;
		if (tabValue === "balances") return balancesLoading;
		if (tabValue === "positions") return isLoadingState;
		if (tabValue === "orders") return isLoadingOrders;
		if (tabValue === "twap") return isLoadingTwap;
		return false;
	}

	const tabContentClass = cn("pt-0", isPageScroll ? "min-h-0 flex flex-col mt-0" : "flex-1 min-h-0 flex flex-col mt-0");

	return (
		<MobilePositionsPanelView
			isPageScroll={isPageScroll}
			className={className}
			renderTabs={(props) => <Tabs value={activeTab} onValueChange={handleTabChange} size="xxs" {...props} />}
		>
			<MobilePositionsTabsView
				scrollRef={tabScrollRef}
				tabs={
					<TabsList
						className={positionsTabs}
						indicatorClassName="bg-market-close-fg transition-[left] duration-[120ms] ease-linear"
					>
						{tabs.map((tab) => {
							const count = getTabCount(tab.value);
							const loading = isTabLoading(tab.value);
							const showCountSlot = isConnected && COUNTED_MOBILE_POSITION_TABS.has(tab.value);

							return (
								<TabsTrigger
									key={tab.value}
									value={tab.value}
									data-mobile-account-tab={tab.value}
									className={positionsTab}
								>
									<span>{_(tab.label)}</span>
									{showCountSlot ? (
										<span
											data-mobile-position-tab-count={tab.value}
											className="inline-flex min-w-[3ch] shrink-0 justify-center tabular-nums"
										>
											{loading ? (
												<Spinner className="size-3 shrink-0" />
											) : typeof count === "number" ? (
												`(${count})`
											) : null}
										</span>
									) : null}
								</TabsTrigger>
							);
						})}
					</TabsList>
				}
			/>

			<TabsContent value="balances" className={tabContentClass}>
				{balancesContent}
			</TabsContent>
			<TabsContent value="positions" className={tabContentClass}>
				<MobilePositionsTab
					scrollMode={scrollMode}
					disclosureState={activeDisclosureStates.positions}
					onGoToTrade={onGoToTrade}
				/>
			</TabsContent>
			<TabsContent value="orders" className={tabContentClass}>
				<MobileOrdersTab scrollMode={scrollMode} disclosureState={activeDisclosureStates.orders} />
			</TabsContent>
			<TabsContent value="twap" className={tabContentClass}>
				<MobileTwapTab scrollMode={scrollMode} />
			</TabsContent>
			<TabsContent value="history" className={tabContentClass}>
				<MobileHistoryTab scrollMode={scrollMode} disclosureState={activeDisclosureStates.tradeHistory} />
			</TabsContent>
			<TabsContent value="orders-history" className={tabContentClass}>
				<MobileOrdersHistoryTab scrollMode={scrollMode} disclosureState={activeDisclosureStates.orderHistory} />
			</TabsContent>
			<TabsContent value="funding" className={tabContentClass}>
				<MobileFundingTab scrollMode={scrollMode} disclosureState={activeDisclosureStates.fundingHistory} />
			</TabsContent>
			{transfersContent != null ? (
				<TabsContent value="transfers" className={tabContentClass}>
					{transfersContent}
				</TabsContent>
			) : null}

			{includeBottomNavSpacer ? <MobileBottomNavSpacer /> : null}
		</MobilePositionsPanelView>
	);
}

function isElementRtl(element: HTMLElement, locale: string): boolean {
	const explicitDir = element.closest<HTMLElement>("[dir]")?.getAttribute("dir")?.toLowerCase();
	if (explicitDir === "rtl") return true;
	if (explicitDir === "ltr") return false;
	if (typeof window !== "undefined") {
		const computed = window.getComputedStyle(element).direction;
		if (computed === "rtl" || computed === "ltr") return computed === "rtl";
	}
	return isRtlLocale(locale);
}

function getHorizontalTabScrollDelta(
	scrollerRect: Pick<DOMRect, "left" | "right">,
	selectedTabRect: Pick<DOMRect, "left" | "right">,
	isRtl: boolean,
): number {
	const visibleLeft = isRtl ? scrollerRect.left + MOBILE_TAB_EDGE_FADE_WIDTH_PX : scrollerRect.left;
	const visibleRight = isRtl ? scrollerRect.right : scrollerRect.right - MOBILE_TAB_EDGE_FADE_WIDTH_PX;
	if (isRtl) {
		if (selectedTabRect.right > visibleRight) return selectedTabRect.right - visibleRight;
		if (selectedTabRect.left < visibleLeft) return selectedTabRect.left - visibleLeft;
		return 0;
	}
	if (selectedTabRect.left < visibleLeft) return selectedTabRect.left - visibleLeft;
	if (selectedTabRect.right > visibleRight) return selectedTabRect.right - visibleRight;
	return 0;
}

function resolveMobilePositionsTab(value: string, hasTransfersTab: boolean): TabValue {
	if (hasTransfersTab && value === PORTFOLIO_TRANSFERS_TAB.value) return PORTFOLIO_TRANSFERS_TAB.value;
	return MOBILE_POSITIONS_TAB_VALUES.has(value) ? (value as TabValue) : "positions";
}

function isAwaitingSnapshot(status: string, hasData: boolean): boolean {
	return status === "subscribing" || status === "idle" || (status === "active" && !hasData);
}

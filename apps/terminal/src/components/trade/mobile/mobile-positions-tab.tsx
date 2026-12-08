import { useLingui } from "@lingui/react/macro";
import { ChartLineIcon, TrendUpIcon } from "@phosphor-icons/react";
import { Button } from "@sairn/ui";
import { useMemo } from "react";
import { warmPositionMarketCloseSubmitHost } from "@/components/trade/components/position-market-close-submit-host-loader";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { HL_ALL_DEXS } from "@/config/app";
import { ALL_POSITION_MARKETS, filterPositions, sortPositions } from "@/domain/trade/position-toolbar";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useOwnerScopedSelection } from "@/hooks/trade/use-owner-scoped-selection";
import { usePositionCloseAllAction } from "@/hooks/trade/use-position-close-all-action";
import { usePositionMarketCloseAction } from "@/hooks/trade/use-position-market-close-action";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useHyperliquid, useMarkets, useMarketsInfo, useSubscription, useUserPositions } from "@/lib/hyperliquid";
import { getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { buildTpSlOrdersByCoin } from "@/lib/trade/open-orders";
import type { Side } from "@/lib/trade/types";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { usePositionDialogActions } from "@/stores/use-position-dialog-store";
import type {
	IsolatedMarginPositionRef,
	LimitClosePositionData,
	PositionMarketCloseRef,
	PositionPnlShareData,
	PositionReverseRef,
	TpSlPositionRef,
} from "../positions/position-dialog-types";
import { PositionFilterToolbar } from "../positions/position-filter-toolbar";
import { PositionPnlShareModal } from "../positions/position-pnl-share-modal";
import { MobilePositionActions } from "./mobile-position-actions";
import { MobilePositionCard } from "./mobile-position-card";
import { MobilePositionSort } from "./mobile-position-sort";
import type { MobileDataScrollMode } from "./mobile-positions-view";
import { useMobileAccountViewIdentity } from "./use-mobile-account-view-identity";
import type { MobileDisclosureSetState } from "./use-mobile-disclosure-set";
import { type MobilePositionFilterState, useMobilePositionFilterState } from "./use-mobile-position-filters";
import { useMobileTerminalTab } from "./use-mobile-terminal-tab";

interface Props {
	scrollMode?: MobileDataScrollMode;
	disclosureState: MobileDisclosureSetState;
	filterState?: MobilePositionFilterState;
	onGoToTrade?: () => void;
}

export function MobilePositionsTab({ scrollMode = "contained", disclosureState, filterState, onGoToTrade }: Props) {
	const { t } = useLingui();
	const { address, isConnected } = useWalletSession();
	const { clientKey, env } = useHyperliquid();
	const ownerKey = address?.toLowerCase() ?? null;
	const localFilterState = useMobilePositionFilterState(useMobileAccountViewIdentity());
	const positionFilters = filterState ?? localFilterState;
	const navigateToMarket = useMarketNavigation();
	const { activeTab, setActiveTab } = useMobileTerminalTab();
	const { setSide } = useOrderEntryActions();
	const positionMarketClose = usePositionMarketCloseAction();
	const closeAll = usePositionCloseAllAction();

	function handleSelectMarket(name: string, side: Side) {
		navigateToMarket(name, undefined, { displayedContent: "trade" });
		setSide(side);
		setActiveTab("trade");
	}
	const { openIsolatedMargin, openLimitClose, openReverse, openTpSl } = usePositionDialogActions();
	const geoRestriction = useGeoRestriction();
	const tradingActionsBlocked = geoRestriction.actionsBlocked;
	const reverseBlockedReason = geoRestriction.tradeRestricted ? t`Trading is not available in your region` : null;
	const pnlShare = useOwnerScopedSelection<PositionPnlShareData>();

	const {
		positions,
		isLoading: positionsLoading,
		hasError: positionsError,
		isStale: positionsStale,
	} = useUserPositions();
	const markets = useMarkets();
	const { getMarketInfo } = useMarketsInfo();

	const {
		data: openOrdersEvent,
		status: openOrdersStatus,
		isStale: openOrdersStale,
	} = useSubscription(
		"openOrders",
		{ user: address ?? "0x0", dex: HL_ALL_DEXS },
		{ enabled: isConnected && !!address },
	);
	const isOpenOrdersReady = openOrdersStatus === "active" && openOrdersEvent !== undefined && !openOrdersStale;
	const openOrders = isOpenOrdersReady ? openOrdersEvent.orders : [];

	const tpSlOrdersByCoin = useMemo(() => buildTpSlOrdersByCoin(openOrders), [openOrders]);
	const isPageScroll = scrollMode === "page";
	const filteredPositions = filterPositions(
		positions,
		positionFilters.direction,
		ALL_POSITION_MARKETS,
		null,
		positionFilters.margin,
	);
	const filteredPositionKeys = filteredPositions.map(
		(position) => `${ownerKey ?? "disconnected"}:${position.dex}:${position.coin}`,
	);
	const sortedPositions = sortPositions(filteredPositions, positionFilters.sort, (position) =>
		getMarketListLabel(markets.getMarket(position.coin), position.coin),
	);
	const positionsDisclosure = disclosureState.createController(filteredPositionKeys);
	const { expandedKeys: expandedPositionKeys, setExpanded: setPositionExpanded } = positionsDisclosure;

	function handlePositionExpandedChange(key: string, expanded: boolean) {
		if (expandedPositionKeys.has(key) === expanded) return;
		setPositionExpanded(key, expanded);
	}

	function handleOpenMarketClose(position: PositionMarketCloseRef) {
		positionMarketClose.open(position);
	}

	const pnlShareModal = (
		<PositionPnlShareModal
			key="pnl-share"
			position={pnlShare.value}
			onOpenChange={(open) => {
				if (!open) pnlShare.clear();
			}}
		/>
	);

	function handleReverse(data: PositionReverseRef) {
		if (tradingActionsBlocked) return;
		if (!address) return;
		openReverse({ ...data, owner: address.toLowerCase(), env });
	}

	function handleOpenLimitCloseModal(data: LimitClosePositionData) {
		if (!address || clientKey === "disconnected" || address.toLowerCase() !== clientKey.toLowerCase()) return;
		openLimitClose({ ...data, owner: clientKey.toLowerCase(), env });
	}

	function handleOpenTpSlModal(data: TpSlPositionRef) {
		if (!address || clientKey === "disconnected" || address.toLowerCase() !== clientKey.toLowerCase()) return;
		openTpSl({ ...data, owner: clientKey.toLowerCase(), env });
	}

	function handleOpenIsolatedMarginModal(data: IsolatedMarginPositionRef) {
		if (!address || clientKey === "disconnected" || address.toLowerCase() !== clientKey.toLowerCase()) return;
		openIsolatedMargin({ ...data, owner: clientKey.toLowerCase(), env });
	}

	const canGoToTrade = onGoToTrade !== undefined || activeTab !== "trade";

	function handleGoToTrade() {
		if (onGoToTrade) onGoToTrade();
		else setActiveTab("trade");
	}

	function handleOpenPnlShare(data: PositionPnlShareData) {
		pnlShare.select(data);
	}

	function renderFilterRow(disabled: boolean) {
		return (
			<div
				data-testid="mobile-position-filter-row"
				className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-market-close-stroke-card px-3.5"
			>
				<div
					className="-ms-2 min-w-0 flex-1 overflow-x-auto overflow-y-hidden py-2 ps-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
					data-testid="mobile-position-filters-scroll"
				>
					<div className="flex w-max items-center gap-1.5">
						<MobilePositionSort
							sort={positionFilters.sort}
							onSortChange={positionFilters.setSort}
							disabled={disabled}
						/>
						<PositionFilterToolbar
							direction={positionFilters.direction}
							margin={positionFilters.margin}
							onDirectionChange={positionFilters.setDirection}
							onMarginChange={positionFilters.setMargin}
							mobile
							disabled={disabled}
						/>
					</div>
				</div>
				<MobilePositionActions
					positionKeys={disabled ? [] : filteredPositionKeys}
					disclosure={positionsDisclosure}
					canCloseAll={!disabled && closeAll.canOpen}
					onCloseAll={closeAll.open}
					unavailableReason={closeAll.unavailableReason}
				/>
			</div>
		);
	}

	if (!isConnected) {
		return (
			<>
				<div className={cn(isPageScroll ? "min-h-0 flex flex-col" : "flex-1 min-h-0 flex flex-col")}>
					{renderFilterRow(true)}
				</div>
				{pnlShareModal}
			</>
		);
	}

	if (positionsLoading || positionsError || positionsStale) {
		return (
			<>
				<div className="contents">
					{renderFilterRow(true)}
					<DataPendingState loading={positionsLoading && !positionsError && !positionsStale} />
				</div>
				{pnlShareModal}
			</>
		);
	}

	if (positions.length === 0) {
		return (
			<>
				<div className="contents">
					{renderFilterRow(false)}
					<div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
						<div className="size-12 rounded-full flex items-center justify-center bg-surface">
							<ChartLineIcon className="size-6 text-fg-muted" />
						</div>
						<p className="text-sm text-fg-muted text-pretty">{t`No active positions.`}</p>
						{canGoToTrade ? (
							<Button
								variant="outline"
								intent="neutral"
								size="sm"
								iconLeft={<TrendUpIcon className="size-4" />}
								onClick={handleGoToTrade}
							>
								{t`Go to Trade`}
							</Button>
						) : null}
					</div>
				</div>
				{pnlShareModal}
			</>
		);
	}

	return (
		<>
			<div
				className={cn(isPageScroll ? "min-h-0 flex flex-col" : "flex-1 min-h-0 flex flex-col")}
				onPointerEnter={warmPositionMarketCloseSubmitHost}
				onPointerDownCapture={warmPositionMarketCloseSubmitHost}
				onFocusCapture={warmPositionMarketCloseSubmitHost}
			>
				{renderFilterRow(false)}
				<div className={cn("space-y-2.5 px-3.5 py-3", !isPageScroll && "flex-1 min-h-0 overflow-y-auto")}>
					{filteredPositions.length === 0 ? (
						<div className="flex min-h-28 items-center justify-center px-4 text-center text-xs text-fg-muted">
							{t`No positions match the selected filters.`}
						</div>
					) : null}
					{sortedPositions.map((p) => {
						const assetId = markets.getAssetId(p.coin);
						const isMarketClosePending = positionMarketClose.pendingAssetId === assetId;
						const isRowClosing = isMarketClosePending;
						const positionKey = `${ownerKey ?? "disconnected"}:${p.dex}:${p.coin}`;
						const marketInfo = getMarketInfo(p.coin);
						return (
							<MobilePositionCard
								key={positionKey}
								position={p}
								env={env}
								isDataStale={positionsStale}
								markets={markets}
								markPx={marketInfo?.markPx}
								markPriceStatus={marketInfo?.markPriceStatus ?? "loading"}
								tpSlInfo={tpSlOrdersByCoin.get(p.coin)}
								isTpSlReady={isOpenOrdersReady}
								isRowClosing={isRowClosing}
								expanded={expandedPositionKeys.has(positionKey)}
								onExpandedChange={(expanded) => handlePositionExpandedChange(positionKey, expanded)}
								onMarketClose={handleOpenMarketClose}
								onShare={handleOpenPnlShare}
								onReverse={handleReverse}
								reverseBlocked={tradingActionsBlocked}
								reverseBlockedReason={reverseBlockedReason}
								onLimitClose={handleOpenLimitCloseModal}
								onOpenTpSl={handleOpenTpSlModal}
								onAdjustMargin={handleOpenIsolatedMarginModal}
								onSelectMarket={handleSelectMarket}
							/>
						);
					})}
				</div>
			</div>
			{pnlShareModal}
		</>
	);
}

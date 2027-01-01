import { Plural, useLingui } from "@lingui/react/macro";
import type { UserFillsResponse } from "@nktkas/hyperliquid";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Button, Select } from "@sairn/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { MOBILE_ACCOUNT_SUBROW_CLASS } from "@/components/trade/mobile/mobile-account-subrow";
import { MOBILE_FILTER_CHIP_CLASS } from "@/components/trade/mobile/mobile-filter-chip";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { RECENT_ACCOUNT_HISTORY_ROWS } from "@/config/trade";
import { useUserFillsCsvExport } from "@/hooks/trade/use-history-csv-export";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useTradeHistory } from "@/hooks/trade/use-trade-history";
import { useUserFills } from "@/hooks/trade/use-user-fills";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { buildCsvRows } from "@/lib/csv";
import { formatDateTime, formatDateTimeShort, useNumberFormat } from "@/lib/format";
import { getExplorerTxUrl, useMarkets } from "@/lib/hyperliquid";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { getFillDirectionPresentation, getFillDirectionTone } from "@/lib/trade/fill-direction";
import { fillSnapshotReachesLiveFills, getFilteredFillsEmptyPresentation } from "@/lib/trade/fill-filter-presentation";
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";
import { TRADE_HISTORY_SNAPSHOT_LIMIT } from "@/lib/trade/trade-history";
import {
	formatUserFillFee,
	formatUserFillNetPnl,
	getUserFillKey,
	getUserFillNetClosedPnl,
	getUserFillQuoteToken,
	hasUserFillExplorerTransaction,
	mergeUserFillSources,
} from "@/lib/trade/user-fills";
import { getMarketCloseValueColorClass } from "@/lib/ui/value-color";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { MOBILE_ACCOUNT_CARD_CLASS } from "./mobile-account-card";
import { MobileBulkDisclosureActions } from "./mobile-bulk-disclosure-actions";
import { MobileDisclosureHeader } from "./mobile-disclosure-header";
import type { MobileDataScrollMode } from "./mobile-positions-view";
import { MobileProgressiveList } from "./mobile-progressive-list";
import { type MobileDisclosureSetState, useMobileDisclosureSet } from "./use-mobile-disclosure-set";
import { useMobileTerminalTab } from "./use-mobile-terminal-tab";

interface Props {
	className?: string;
	disclosureState?: MobileDisclosureSetState;
	scrollMode?: MobileDataScrollMode;
}

type TradeHistoryTypeFilter = "all" | "trade" | "liquidation";
type TradeHistoryDirectionFilter = "all" | "buy" | "sell";
type TradeHistoryRoleFilter = "all" | "maker" | "taker";
type UserFill = UserFillsResponse[number];

const filterTriggerClassName = MOBILE_FILTER_CHIP_CLASS;
const footerActionClassName =
	"relative inline-flex h-[38px] min-h-0 items-center text-xs text-market-close-muted transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-0 after:h-11 after:w-full after:-translate-y-1/2 after:content-[''] active:text-market-close-fg focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-market-close-subtle";

function getTradeHistoryType(fill: UserFill, owner: string | undefined): Exclude<TradeHistoryTypeFilter, "all"> {
	return getFillDirectionTone(fill, owner) === "liquidation" ? "liquidation" : "trade";
}

function isTradeHistoryTypeFilter(value: string | null): value is TradeHistoryTypeFilter {
	return value === "all" || value === "trade" || value === "liquidation";
}

function isTradeHistoryDirectionFilter(value: string | null): value is TradeHistoryDirectionFilter {
	return value === "all" || value === "buy" || value === "sell";
}

function isTradeHistoryRoleFilter(value: string | null): value is TradeHistoryRoleFilter {
	return value === "all" || value === "maker" || value === "taker";
}

export function MobileHistoryTab(props: Props) {
	const { address, isConnected } = useWalletSession();
	const ownerKey = isConnected && address ? address.toLowerCase() : "disconnected";
	const isTestnet = useIsTestnet();

	return <MobileHistoryTabContent key={`${isTestnet}:${ownerKey}`} address={address} ownerKey={ownerKey} {...props} />;
}

interface MobileHistoryTabContentProps extends Props {
	address?: `0x${string}`;
	ownerKey: string;
}

function MobileHistoryTabContent({
	address,
	className,
	disclosureState,
	ownerKey,
	scrollMode = "contained",
}: MobileHistoryTabContentProps) {
	const { formatDecimalString, formatNumber, formatPrice, formatToken, formatUSD } = useNumberFormat();
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const { bufferedFills, error, fills, isConnected, isOffline, isStale, oldestBufferedFillTime, status } =
		useUserFills();
	const navigateToMarket = useMarketNavigation();
	const { setActiveTab } = useMobileTerminalTab();
	const markets = useMarkets();
	const isTestnet = useIsTestnet();
	const [typeFilter, setTypeFilter] = useState<TradeHistoryTypeFilter>("all");
	const [directionFilter, setDirectionFilter] = useState<TradeHistoryDirectionFilter>("all");
	const [roleFilter, setRoleFilter] = useState<TradeHistoryRoleFilter>("all");
	const filtersActive = typeFilter !== "all" || directionFilter !== "all" || roleFilter !== "all";
	const fillSnapshot = useTradeHistory(address ?? "", { enabled: filtersActive });
	const searchedFills = filtersActive ? mergeUserFillSources(fillSnapshot.fills, bufferedFills) : fills;

	const filteredFills = searchedFills
		.filter(
			(fill) =>
				(typeFilter === "all" || getTradeHistoryType(fill, address) === typeFilter) &&
				(directionFilter === "all" || (directionFilter === "buy") === (fill.side === "B")) &&
				(roleFilter === "all" || (roleFilter === "taker") === fill.crossed),
		)
		.slice(0, RECENT_ACCOUNT_HISTORY_ROWS);
	const liveCurrent = status === "ready" && !error && !isOffline && !isStale;
	const emptyPresentation = getFilteredFillsEmptyPresentation({
		liveCurrent,
		snapshot: {
			hasData: fillSnapshot.status === "ready",
			failed: fillSnapshot.hasFailed,
			fetching: fillSnapshot.isFetching,
			offline: fillSnapshot.isOffline,
			reachedLimit: fillSnapshot.reachedLimit,
			reachesLive: fillSnapshotReachesLiveFills(fillSnapshot.newestFillTime, oldestBufferedFillTime),
		},
	});
	const snapshotLimit = formatNumber(TRADE_HISTORY_SNAPSHOT_LIMIT, 0);
	const filteredFillKeys = filteredFills.map(getUserFillKey);
	const disclosure = useMobileDisclosureSet(
		`${isTestnet ? "Testnet" : "Mainnet"}:${ownerKey}`,
		filteredFillKeys,
		disclosureState,
	);
	const { expandedKeys, setExpanded } = disclosure;
	const typeOptions = [
		{ value: "all", label: t`Type` },
		...(["trade", "liquidation"] as const).map((value) => ({ value, label: getTypeFilterLabel(value) })),
	];
	const directionOptions = [
		{ value: "all", label: t`Direction` },
		{ value: "buy", label: t`Buy` },
		{ value: "sell", label: t`Sell` },
	];
	const roleOptions = [
		{ value: "all", label: t`Role` },
		{ value: "maker", label: t`Maker` },
		{ value: "taker", label: t`Taker` },
	];

	const headerCount =
		isConnected &&
		liveCurrent &&
		(!filtersActive || emptyPresentation === "noMatch" || emptyPresentation === "noMatchWithinLimit") ? (
			<Plural value={filteredFills.length} one="# trade" other="# trades" />
		) : (
			FALLBACK_VALUE_PLACEHOLDER
		);
	const isPageScroll = scrollMode === "page";

	function handleSelectMarket(name: string) {
		navigateToMarket(name, undefined, { displayedContent: "trade" });
		setActiveTab("trade");
	}

	function getTypeFilterLabel(filter: Exclude<TradeHistoryTypeFilter, "all">) {
		if (filter === "liquidation") return t`Liquidated`;
		return t`Trade`;
	}

	function getDirection(fill: UserFill) {
		return getFillDirectionPresentation(fill, address, (descriptor) => t(descriptor));
	}

	const { exportCsv, isExporting } = useUserFillsCsvExport({
		filename: "trade_history.csv",
		buildRows: (exportFills) =>
			buildCsvRows(
				exportFills.filter(
					(fill) =>
						(typeFilter === "all" || getTradeHistoryType(fill, address) === typeFilter) &&
						(directionFilter === "all" || (directionFilter === "buy") === (fill.side === "B")) &&
						(roleFilter === "all" || (roleFilter === "taker") === fill.crossed),
				),
				[
					{
						header: t`Time`,
						getValue: (fill) =>
							formatDateTime(fill.time, { locale: i18n.locale, dateStyle: "short", timeStyle: "short" }),
					},
					{ header: t`Asset`, getValue: (fill) => fill.coin },
					{
						header: t`Direction`,
						getValue: (fill) => getDirection(fill).label,
					},
					{ header: t`Type`, getValue: () => t`Trade` },
					{ header: t`Price`, getValue: (fill) => fill.px },
					{ header: t`Size`, getValue: (fill) => fill.sz },
					{ header: t`Fee`, getValue: (fill) => fill.fee },
					{ header: t`Fee Token`, getValue: (fill) => fill.feeToken },
					{ header: t`PNL`, getValue: (fill) => fill.closedPnl },
					{
						header: t`Transaction`,
						getValue: (fill) => (hasUserFillExplorerTransaction(fill) ? fill.hash : FALLBACK_VALUE_PLACEHOLDER),
					},
				],
			),
	});
	const exportFooter = (
		<div className="flex h-[38px] shrink-0 items-center gap-4 px-3.5" data-testid="mobile-trade-history-footer">
			{address ? (
				<Link to="/tradeHistory/$address" params={{ address }} className={footerActionClassName}>
					{t`View all`}
				</Link>
			) : null}
			<button type="button" disabled={isExporting} onClick={() => void exportCsv()} className={footerActionClassName}>
				{t`Export CSV`}
			</button>
		</div>
	);

	function renderFilteredEmpty() {
		if (emptyPresentation === "offline") return <div className="min-h-28" />;
		if (emptyPresentation === "loading") {
			return (
				<div aria-busy="true" className="min-h-28">
					<span className="sr-only">{t`Loading trade history`}</span>
				</div>
			);
		}
		if (emptyPresentation === "retry") {
			return (
				<div className="flex min-h-28 items-center justify-center">
					<Button variant="outline" intent="neutral" size="sm" onClick={fillSnapshot.refresh}>
						{t`Retry`}
					</Button>
				</div>
			);
		}
		return (
			<div className="flex min-h-28 items-center justify-center text-center text-sm text-market-close-muted">
				{emptyPresentation === "noMatchWithinLimit"
					? t`No fills match these filters among the latest ${snapshotLimit}.`
					: t`No fills match these filters.`}
			</div>
		);
	}

	function renderFilterRow(disabled: boolean) {
		return (
			<div data-testid="mobile-trade-history-filter-row" className={MOBILE_ACCOUNT_SUBROW_CLASS}>
				<span className="sr-only" aria-live="polite">
					{headerCount}
				</span>
				<div className="flex shrink-0 items-center gap-1.5">
					<Select
						disabled={disabled}
						size="xxs"
						label={t`Type`}
						value={typeFilter}
						onValueChange={(value) => {
							if (isTradeHistoryTypeFilter(value)) setTypeFilter(value);
						}}
						options={typeOptions}
						className="w-auto shrink-0 [&>label]:sr-only"
						triggerClassName={filterTriggerClassName}
					/>
					<Select
						disabled={disabled}
						size="xxs"
						label={t`Direction`}
						value={directionFilter}
						onValueChange={(value) => {
							if (isTradeHistoryDirectionFilter(value)) setDirectionFilter(value);
						}}
						options={directionOptions}
						className="w-auto shrink-0 [&>label]:sr-only"
						triggerClassName={filterTriggerClassName}
					/>
					<Select
						disabled={disabled}
						size="xxs"
						label={t`Role`}
						value={roleFilter}
						onValueChange={(value) => {
							if (isTradeHistoryRoleFilter(value)) setRoleFilter(value);
						}}
						options={roleOptions}
						className="w-auto shrink-0 [&>label]:sr-only"
						triggerClassName={filterTriggerClassName}
					/>
				</div>
				<MobileBulkDisclosureActions
					keys={disabled ? [] : filteredFillKeys}
					controller={disclosure}
					className="ms-auto ps-3"
				/>
			</div>
		);
	}

	if (!isConnected) {
		return (
			<div className={cn("font-market-close min-h-0 flex flex-col", isPageScroll ? "min-h-0" : "flex-1", className)}>
				{renderFilterRow(true)}
				<div className={cn("min-h-0", !isPageScroll && "flex-1")} />
			</div>
		);
	}

	if (status !== "ready" || ((error || isOffline || isStale) && fills.length === 0)) {
		return (
			<div className={cn("flex min-h-0 flex-1 flex-col", className)}>
				<DataPendingState loading={status === "loading" || status === "idle"} />
				{exportFooter}
			</div>
		);
	}

	if (status === "ready" && fills.length === 0 && !filtersActive) {
		return (
			<div className={cn("font-market-close min-h-0 flex flex-1 flex-col", className)}>
				<div className="flex flex-1 items-center justify-center p-6 text-sm text-market-close-muted">
					{t`No fills found.`}
				</div>
				{exportFooter}
			</div>
		);
	}

	return (
		<div className={cn("font-market-close min-h-0 flex flex-col", isPageScroll ? "min-h-0" : "flex-1", className)}>
			{renderFilterRow(false)}
			<div
				data-testid="mobile-trade-history-list"
				className={cn("min-h-0", !isPageScroll && "flex-1 overflow-y-auto overscroll-y-contain")}
			>
				<div className="flex flex-col gap-2.5 px-3.5 pt-3">
					{filteredFills.length === 0 ? renderFilteredEmpty() : null}
					<MobileProgressiveList key={`${typeFilter}:${directionFilter}:${roleFilter}`} items={filteredFills}>
						{(visibleFills) =>
							visibleFills.map((fill) => {
								const cardKey = getUserFillKey(fill);
								const detailsId = `mobile-trade-history-${fill.hash}-${fill.tid}`;
								const isExpanded = expandedKeys.has(cardKey);
								const market = markets.getMarket(fill.coin);
								const marketLabel = getMarketListLabel(market, fill.coin);
								const marketDex = getMarketDexLabel(market);
								const marketName = marketDex ? `${marketLabel} (${marketDex})` : marketLabel;
								const closedPnl = getUserFillNetClosedPnl(fill, market);
								const pnlQuote = getUserFillQuoteToken(fill, market);
								const showPnl = closedPnl !== null;
								const direction = getDirection(fill);
								const isBuy = fill.side === "B";
								const explorerUrl = hasUserFillExplorerTransaction(fill)
									? getExplorerTxUrl(fill.hash, isTestnet)
									: null;
								const sizeDisplay = market ? formatNumber(fill.sz, market.szDecimals) : formatDecimalString(fill.sz);

								function handleToggle() {
									setExpanded(cardKey, !isExpanded);
								}

								return (
									<article key={cardKey} data-account-card className={cn("overflow-hidden", MOBILE_ACCOUNT_CARD_CLASS)}>
										<MobileDisclosureHeader
											expanded={isExpanded}
											label={
												isExpanded ? t`Collapse ${marketName} history details` : t`Expand ${marketName} history details`
											}
											controls={detailsId}
											onToggle={handleToggle}
											className="min-h-[54px] grid-cols-[minmax(0,1fr)_16px] gap-2.5 px-3.5 py-2"
										>
											<div className="pointer-events-none grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-1.5">
												<button
													type="button"
													onClick={() => handleSelectMarket(fill.coin)}
													aria-label={t`Switch to ${marketName} market`}
													className="pointer-events-auto relative z-10 flex min-h-11 min-w-0 flex-col justify-center text-start focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-market-close-focus"
												>
													<span className="text-3xs leading-[14px] text-market-close-subtle">{t`Market`}</span>
													<span className="flex min-w-0 flex-wrap items-center gap-1">
														<span className="min-w-0 break-words text-xs font-bold leading-[17px] text-market-close-fg [overflow-wrap:anywhere]">
															{marketLabel}
														</span>
														{marketDex ? (
															<span className="shrink-0 rounded-8 bg-fill-weak px-1 py-0.5 text-3xs leading-3 font-semibold text-market-close-muted">
																{marketDex}
															</span>
														) : null}
													</span>
												</button>
												<div className="flex min-w-0 flex-col justify-center">
													<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Time`}</div>
													<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums">
														{formatDateTimeShort(fill.time, { locale })}
													</div>
												</div>
												<div className="col-span-2 min-w-0">
													<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Size`}</div>
													<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
														{sizeDisplay} {market?.shortName ?? fill.coin}
													</div>
												</div>
											</div>
										</MobileDisclosureHeader>

										{isExpanded ? (
											<div id={detailsId} className="flex flex-col gap-2.5 px-3.5 py-3">
												<div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
													<div className="col-span-2 min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Direction`}</div>
														<div
															className={cn(
																"break-words text-xs font-semibold leading-[17px]",
																direction.tone === "liquidation"
																	? "text-market-close-danger"
																	: isBuy
																		? "text-market-close-success"
																		: "text-market-close-danger",
															)}
														>
															{direction.label}
														</div>
													</div>
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Price`}</div>
														<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
															{formatPrice(fill.px, getMarketPriceFormatOptions(markets.getMarket(fill.coin)))}
														</div>
													</div>
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Size`}</div>
														<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
															{sizeDisplay}
														</div>
													</div>
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Realized PNL`}</div>
														<div
															className={cn(
																"break-words text-xs font-semibold leading-[17px] tabular-nums [overflow-wrap:anywhere]",
																showPnl ? getMarketCloseValueColorClass(closedPnl) : "text-market-close-muted",
															)}
														>
															{showPnl
																? formatUserFillNetPnl(
																		closedPnl,
																		pnlQuote,
																		{ formatToken, formatUSD },
																		markets.getTokenDisplayName,
																	)
																: FALLBACK_VALUE_PLACEHOLDER}
														</div>
													</div>
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Fee`}</div>
														<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
															{formatUserFillFee(
																fill,
																{ formatDecimalString, formatToken },
																markets.getTokenDisplayName,
															)}
														</div>
													</div>
												</div>
												{explorerUrl ? (
													<div className="flex min-h-11 items-center border-t border-market-close-stroke-card">
														<a
															href={explorerUrl}
															target="_blank"
															rel="noopener noreferrer"
															className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-market-close-fg focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-market-close-focus"
														>
															{t`Explorer`}
															<ArrowSquareOutIcon className="size-3" aria-hidden="true" />
														</a>
													</div>
												) : null}
											</div>
										) : null}
									</article>
								);
							})
						}
					</MobileProgressiveList>
				</div>
				{exportFooter}
			</div>
		</div>
	);
}

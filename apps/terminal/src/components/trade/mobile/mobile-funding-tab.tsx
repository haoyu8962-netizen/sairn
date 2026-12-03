import { useLingui } from "@lingui/react/macro";
import { Button, Select } from "@sairn/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { MOBILE_ACCOUNT_SUBROW_CLASS } from "@/components/trade/mobile/mobile-account-subrow";
import { MOBILE_FILTER_CHIP_CLASS } from "@/components/trade/mobile/mobile-filter-chip";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { RECENT_FUNDING_ROWS } from "@/config/trade";
import { getToolbarAbsoluteSize } from "@/domain/trade/trading-toolbar-metrics";
import { useFundingHistory } from "@/hooks/trade/use-funding-history";
import { useFundingHistoryCsvExport } from "@/hooks/trade/use-history-csv-export";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useUserFunding } from "@/hooks/trade/use-user-funding";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { buildCsvRows } from "@/lib/csv";
import { formatDateTime, formatDateTimeShort, useNumberFormat } from "@/lib/format";
import { useHyperliquid, useMarkets } from "@/lib/hyperliquid";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { getCollateralSymbol, getFundingCollateralToken } from "@/lib/trade/collateral-amount";
import {
	type FundingHistorySideFilter,
	filterFundingHistory,
	formatFundingTotal,
	getFundingHistorySide,
	getFundingTotals,
	isFundingHistorySideFilter,
} from "@/lib/trade/funding-history";
import { getFundingSideLabel } from "@/lib/trade/funding-position";
import {
	getFilteredHistoryEmptyPresentation,
	historySnapshotReachesLive,
} from "@/lib/trade/history-filter-presentation";
import { getUserFundingKey, mergeUserFundingSources } from "@/lib/trade/user-funding";
import { getMarketCloseValueColorClass } from "@/lib/ui/value-color";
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

const filterTriggerClassName = MOBILE_FILTER_CHIP_CLASS;
const footerActionClassName =
	"relative inline-flex h-[38px] min-h-0 items-center text-xs text-market-close-muted transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-0 after:h-11 after:w-full after:-translate-y-1/2 after:content-[''] active:text-market-close-fg focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-market-close-subtle";
export function MobileFundingTab(props: Props) {
	const { address, isConnected } = useWalletSession();
	const { env } = useHyperliquid();
	const hasConnectedOwner = isConnected && !!address;
	const ownerKey = hasConnectedOwner ? address.toLowerCase() : "disconnected";

	return (
		<MobileFundingTabContent
			key={`${env}:${ownerKey}`}
			address={hasConnectedOwner ? address : undefined}
			disclosureIdentity={`${env}:${ownerKey}`}
			isConnected={hasConnectedOwner}
			{...props}
		/>
	);
}

interface MobileFundingTabContentProps extends Props {
	address?: `0x${string}`;
	disclosureIdentity: string;
	isConnected: boolean;
}

function MobileFundingTabContent({
	address,
	className,
	disclosureIdentity,
	disclosureState,
	isConnected,
	scrollMode = "contained",
}: MobileFundingTabContentProps) {
	const { formatPercent, formatToken, formatUSD } = useNumberFormat();
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const navigateToMarket = useMarketNavigation();
	const { setActiveTab } = useMobileTerminalTab();
	const {
		bufferedFundings,
		error,
		fundings: updates,
		isOffline,
		isStale,
		oldestBufferedFundingTime,
		status,
	} = useUserFunding();
	const markets = useMarkets();
	const [directionFilter, setDirectionFilter] = useState<FundingHistorySideFilter>("all");
	const filtersActive = directionFilter !== "all";
	const fundingSnapshot = useFundingHistory(address ?? "", { enabled: filtersActive });
	const searchedUpdates = filtersActive ? mergeUserFundingSources(fundingSnapshot.fundings, bufferedFundings) : updates;

	const filteredUpdates = filterFundingHistory(searchedUpdates, null, directionFilter).slice(0, RECENT_FUNDING_ROWS);
	const filteredUpdateKeys = filteredUpdates.map(getUserFundingKey);
	const disclosure = useMobileDisclosureSet(disclosureIdentity, filteredUpdateKeys, disclosureState);
	const { expandedKeys, setExpanded } = disclosure;
	const isSnapshotCurrent = status === "ready" && !error && !isOffline && !isStale;
	const emptyPresentation = getFilteredHistoryEmptyPresentation({
		liveCurrent: isSnapshotCurrent,
		snapshot: {
			hasData: fundingSnapshot.status === "ready",
			failed: fundingSnapshot.hasFailed,
			fetching: fundingSnapshot.isFetching,
			offline: fundingSnapshot.isOffline,
			reachedLimit: false,
			reachesLive: historySnapshotReachesLive(fundingSnapshot.rangeEndTime, oldestBufferedFundingTime),
		},
	});
	const canTotal = isSnapshotCurrent && (!filtersActive || emptyPresentation === "noMatch");
	const headerTotal =
		isConnected && canTotal
			? getFundingTotals(filteredUpdates, markets.getMarket)
					.map((total) => formatFundingTotal(total, { formatToken, formatUSD }))
					.join(" · ")
			: FALLBACK_VALUE_PLACEHOLDER;
	const isPageScroll = scrollMode === "page";

	function handleSelectMarket(name: string) {
		navigateToMarket(name, undefined, { displayedContent: "trade" });
		setActiveTab("trade");
	}

	const { exportCsv, isExporting } = useFundingHistoryCsvExport({
		filename: "funding_history.csv",
		buildRows: (fundings) =>
			buildCsvRows(filterFundingHistory(fundings, null, directionFilter), [
				{
					header: t`Time`,
					getValue: (update) =>
						formatDateTime(update.time, { locale: i18n.locale, dateStyle: "short", timeStyle: "short" }),
				},
				{ header: t`Asset`, getValue: (update) => update.coin },
				{
					header: t`Side`,
					getValue: (update) =>
						getFundingSideLabel(update.szi, (descriptor) => t(descriptor)) ?? FALLBACK_VALUE_PLACEHOLDER,
				},
				{ header: t`Size`, getValue: (update) => update.szi.replace(/^-/, "") },
				{ header: t`Rate`, getValue: (update) => update.fundingRate },
				{ header: t`Payment`, getValue: (update) => update.usdc },
				{
					header: t`Payment Token`,
					getValue: (update) =>
						getFundingCollateralToken(update.coin, markets.getMarket(update.coin)) ?? FALLBACK_VALUE_PLACEHOLDER,
				},
			]),
	});
	const exportFooter = (
		<div className="flex h-[38px] shrink-0 items-center gap-4 px-3.5" data-testid="mobile-funding-history-footer">
			{address ? (
				<Link to="/fundingHistory/$address" params={{ address }} className={footerActionClassName}>
					{t`View all`}
				</Link>
			) : null}
			<button type="button" disabled={isExporting} onClick={() => void exportCsv()} className={footerActionClassName}>
				{t`Export CSV`}
			</button>
		</div>
	);

	function renderFilterRow(disabled: boolean) {
		return (
			<div data-testid="mobile-funding-history-filter-row" className={MOBILE_ACCOUNT_SUBROW_CLASS}>
				<div className="flex shrink-0 items-center gap-1.5">
					<Select
						disabled={disabled}
						size="xxs"
						label={t`Direction`}
						value={directionFilter}
						onValueChange={(value) => {
							if (isFundingHistorySideFilter(value)) setDirectionFilter(value);
						}}
						options={[
							{ value: "all", label: t`Direction` },
							{ value: "long", label: t`Long` },
							{ value: "short", label: t`Short` },
						]}
						className="w-auto shrink-0 [&>label]:sr-only"
						triggerClassName={filterTriggerClassName}
					/>
				</div>
				<span className="sr-only" aria-live="polite">
					{t`Funding shown`} <span className="font-semibold tabular-nums">{headerTotal}</span>
				</span>
				<MobileBulkDisclosureActions
					keys={disabled ? [] : filteredUpdateKeys}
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

	if (status !== "ready" || ((error || isOffline || isStale) && updates.length === 0)) {
		return (
			<div className={cn("flex min-h-0 flex-1 flex-col", className)}>
				<DataPendingState loading={status === "loading" || status === "idle"} />
				{exportFooter}
			</div>
		);
	}

	if (status === "ready" && updates.length === 0 && !filtersActive) {
		return (
			<div className={cn("font-market-close min-h-0 flex flex-1 flex-col", className)}>
				<div className="flex flex-1 items-center justify-center p-6 text-sm text-market-close-muted">
					{t`No funding payments found.`}
				</div>
				{exportFooter}
			</div>
		);
	}

	function renderFilteredEmpty() {
		if (emptyPresentation === "offline") return <DataPendingState className="min-h-28" loading={false} />;
		if (emptyPresentation === "retry") {
			return (
				<div className="flex min-h-28 items-center justify-center">
					<Button variant="outline" intent="neutral" size="sm" onClick={fundingSnapshot.refresh}>
						{t`Retry`}
					</Button>
				</div>
			);
		}
		if (emptyPresentation !== "noMatch") return <DataPendingState className="min-h-28" />;
		return (
			<div className="flex min-h-28 items-center justify-center text-center text-sm text-market-close-muted">
				{t`No funding payments match this direction.`}
			</div>
		);
	}

	return (
		<div className={cn("font-market-close min-h-0 flex flex-col", isPageScroll ? "min-h-0" : "flex-1", className)}>
			{renderFilterRow(false)}
			<div className={cn("min-h-0", !isPageScroll && "flex-1 overflow-y-auto overscroll-y-contain")}>
				<div className="flex flex-col gap-2.5 px-3.5 pt-3">
					{filteredUpdates.length === 0 ? renderFilteredEmpty() : null}
					<MobileProgressiveList key={directionFilter} items={filteredUpdates}>
						{(visibleUpdates) =>
							visibleUpdates.map((update) => {
								const cardKey = getUserFundingKey(update);
								const detailsId = `mobile-funding-history-${cardKey}`;
								const isExpanded = expandedKeys.has(cardKey);
								const market = markets.getMarket(update.coin);
								const marketLabel = getMarketListLabel(market, update.coin);
								const marketDex = getMarketDexLabel(market);
								const marketName = marketDex ? `${marketLabel} (${marketDex})` : marketLabel;
								const fundingDirection = getFundingHistorySide(update.szi);
								const positionDisplay = formatToken(getToolbarAbsoluteSize(update.szi), {
									decimals: market?.szDecimals,
									symbol: market?.shortName,
								});

								function handleToggle() {
									setExpanded(cardKey, !isExpanded);
								}

								return (
									<article
										key={cardKey}
										data-account-card
										className="overflow-hidden rounded-[14px] border border-market-close-stroke-card bg-surface"
									>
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
													onClick={() => handleSelectMarket(update.coin)}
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
														{formatDateTimeShort(update.time, { locale })}
													</div>
												</div>
												<div className="col-span-2 min-w-0">
													<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Position`}</div>
													<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
														{positionDisplay}
													</div>
												</div>
											</div>
										</MobileDisclosureHeader>

										{isExpanded ? (
											<div id={detailsId} className="flex flex-col gap-2.5 px-3.5 py-3">
												<div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Direction`}</div>
														<div
															className={cn(
																"break-words text-xs font-semibold leading-[17px]",
																fundingDirection === null
																	? "text-market-close-muted"
																	: fundingDirection === "long"
																		? "text-market-close-success"
																		: "text-market-close-danger",
															)}
														>
															{fundingDirection === null
																? FALLBACK_VALUE_PLACEHOLDER
																: fundingDirection === "long"
																	? t`Long`
																	: t`Short`}
														</div>
													</div>
													<div className="min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Rate`}</div>
														<div className="break-words text-xs font-semibold leading-[17px] text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
															{formatPercent(update.fundingRate, {
																minimumFractionDigits: 4,
																maximumFractionDigits: 4,
															})}
														</div>
													</div>
													<div className="col-span-2 min-w-0">
														<div className="text-3xs leading-[14px] text-market-close-subtle">{t`Payment`}</div>
														<div
															className={cn(
																"break-words text-xs font-semibold leading-[17px] tabular-nums [overflow-wrap:anywhere]",
																getMarketCloseValueColorClass(update.usdc),
															)}
														>
															<bdi dir="ltr">
																{formatToken(update.usdc, {
																	symbol: getCollateralSymbol(update.coin, markets.getMarket(update.coin)) ?? undefined,
																})}
															</bdi>
														</div>
													</div>
												</div>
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

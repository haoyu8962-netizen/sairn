import { useLingui } from "@lingui/react/macro";
import { TwapHistoryLoadMore } from "@/components/trade/twap-history-feedback";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useOrderDisplayLabels } from "@/hooks/trade/use-order-display-labels";
import { useTwapHistory } from "@/hooks/trade/use-twap-history";
import { cn } from "@/lib/cn";
import { formatClockDuration, formatDateTimeShort, useNumberFormat } from "@/lib/format";
import { useMarkets } from "@/lib/hyperliquid";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";
import {
	getTwapAverageFillPrice,
	getTwapHistoryDurationMs,
	getTwapHistoryTimeMs,
	isFilledTwap,
} from "@/lib/trade/order-history";
import { MOBILE_ACCOUNT_CARD_CLASS } from "./mobile-account-card";
import type { MobileDataScrollMode } from "./mobile-positions-view";
import { useMobileTerminalTab } from "./use-mobile-terminal-tab";

interface Props {
	className?: string;
	scrollMode?: MobileDataScrollMode;
}

export function MobileTwapHistoryList({ className, scrollMode = "contained" }: Props) {
	const { formatDecimalString, formatNumber, formatPrice } = useNumberFormat();
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const { activationTimes, canConfirmEmpty, hasMore, history, isConnected, loadMore, status } = useTwapHistory();
	const { getTwapHistoryStatusLabel } = useOrderDisplayLabels();
	const navigateToMarket = useMarketNavigation();
	const { setActiveTab } = useMobileTerminalTab();
	const markets = useMarkets();
	const isPageScroll = scrollMode === "page";

	function handleSelectMarket(name: string) {
		navigateToMarket(name, undefined, { displayedContent: "trade" });
		setActiveTab("trade");
	}

	if (!isConnected) {
		return <div className="flex-1" />;
	}

	if (status !== "ready" || (history.length === 0 && !canConfirmEmpty)) {
		return <DataPendingState loading={status === "loading" || status === "idle"} />;
	}

	if (history.length === 0) {
		return (
			<div className="flex min-h-0 flex-1 flex-col">
				<div className="flex flex-1 items-center justify-center p-6 text-sm text-market-close-muted">
					{t`No TWAP history found.`}
				</div>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"font-market-close flex min-h-0 flex-col gap-2.5 px-3.5 py-3",
				!isPageScroll && "flex-1 overflow-y-auto overscroll-y-contain",
				className,
			)}
		>
			{history.map((entry) => {
				const market = markets.getMarket(entry.state.coin);
				const marketLabel = getMarketListLabel(market, entry.state.coin);
				const marketDex = getMarketDexLabel(market);
				const marketName = marketDex ? `${marketLabel} (${marketDex})` : marketLabel;
				const sizeUnit = market?.shortName ?? entry.state.coin;
				function formatSize(size: string) {
					return market ? formatNumber(size, market.szDecimals) : formatDecimalString(size);
				}
				const priceOptions = getMarketPriceFormatOptions(market);
				const averageFillPrice = getTwapAverageFillPrice(entry);
				const runTimeMs = getTwapHistoryDurationMs(entry, activationTimes);
				const statusLabel = getTwapHistoryStatusLabel(entry);
				const isFilled = isFilledTwap(entry);
				const eventKey = `${entry.twapId ?? entry.state.timestamp}:${entry.time}:${entry.status.status}`;

				return (
					<article
						key={eventKey}
						data-account-card
						className={cn("flex flex-col gap-3 px-3.5 py-3", MOBILE_ACCOUNT_CARD_CLASS)}
					>
						<div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
							<button
								type="button"
								onClick={() => handleSelectMarket(entry.state.coin)}
								aria-label={t`Switch to ${marketName} market`}
								className="-my-2 inline-flex min-h-11 max-w-full items-center gap-1 rounded-[4px] text-start text-sm font-bold text-market-close-fg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
							>
								<span className="min-w-0 break-words">{marketLabel}</span>
								{marketDex ? (
									<span className="shrink-0 rounded-8 bg-fill-weak px-1 py-0.5 text-3xs leading-3 font-semibold text-market-close-muted">
										{marketDex}
									</span>
								) : null}
							</button>
							<div className="flex shrink-0 flex-col items-end gap-0.5 text-end">
								<span
									className={cn(
										"text-xs font-semibold",
										isFilled && "text-market-close-success",
										entry.status.status === "error" && "text-market-close-danger",
										!isFilled && entry.status.status !== "error" && "text-market-close-muted",
									)}
								>
									{statusLabel}
								</span>
								<span className="text-[10px] text-market-close-subtle tabular-nums">
									{formatDateTimeShort(getTwapHistoryTimeMs(entry), { locale })}
								</span>
							</div>
						</div>

						<div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Total Size`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
									{formatSize(entry.state.sz)} {sizeUnit}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Executed Size`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
									{averageFillPrice === null
										? FALLBACK_VALUE_PLACEHOLDER
										: `${formatSize(entry.state.executedSz)} ${sizeUnit}`}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Average Price`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
									{formatPrice(averageFillPrice, priceOptions)}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Total Run Time`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums">
									{runTimeMs === null ? FALLBACK_VALUE_PLACEHOLDER : formatClockDuration(runTimeMs)}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Trigger Price`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
									{formatPrice(entry.state.trigger?.px, priceOptions)}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Highest / Lowest Price`}</div>
								<div className="break-words text-xs font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
									{formatPrice(entry.state.stopPx, priceOptions)}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Reduce Only`}</div>
								<div className="text-xs font-semibold text-market-close-fg">
									{entry.state.reduceOnly ? t`Yes` : t`No`}
								</div>
							</div>
							<div className="min-w-0">
								<div className="break-words text-[10px] text-market-close-subtle">{t`Randomized`}</div>
								<div className="text-xs font-semibold text-market-close-fg">
									{entry.state.randomize ? t`Yes` : t`No`}
								</div>
							</div>
						</div>

						{entry.status.status === "error" ? (
							<p className="border-t border-market-close-stroke-card pt-2.5 text-xs text-market-close-danger">
								{entry.status.description}
							</p>
						) : null}
					</article>
				);
			})}
			{hasMore ? <TwapHistoryLoadMore className="-mx-3.5 -mb-3" onLoadMore={loadMore} /> : null}
		</div>
	);
}

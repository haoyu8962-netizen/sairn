import { useLingui } from "@lingui/react/macro";
import { TwapHistoryLoadMore, TwapRealtimeRetry } from "@/components/trade/twap-history-feedback";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useOrderDisplayLabels } from "@/hooks/trade/use-order-display-labels";
import { useTwapHistory } from "@/hooks/trade/use-twap-history";
import { cn } from "@/lib/cn";
import { formatClockDuration, formatDateTime, useNumberFormat } from "@/lib/format";
import { useMarkets } from "@/lib/hyperliquid";
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";
import {
	getTwapAverageFillPrice,
	getTwapHistoryDurationMs,
	getTwapHistoryTimeMs,
	isFilledTwap,
} from "@/lib/trade/order-history";
import { HistoricalOrderStatusBadge } from "./historical-order-status-badge";
import { PassiveDataPlaceholder } from "./passive-data-placeholder";
import { ConnectPlaceholder, Placeholder } from "./placeholder";
import { positionsPanelTableShellClass } from "./positions-panel-table-styles";

const twapHistoryGridClass =
	"grid min-w-[1570px] grid-cols-[150px_120px_140px_140px_130px_120px_130px_150px_90px_90px_110px] gap-x-4 px-5";

export function TwapHistoryTable() {
	const { formatDecimalString, formatNumber, formatPrice } = useNumberFormat();
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const {
		activationTimes,
		canConfirmEmpty,
		hasMore,
		history,
		isConnected,
		isRealtimeDegraded,
		loadMore,
		retryRealtime,
		status,
	} = useTwapHistory();
	const { getTwapHistoryStatusLabel } = useOrderDisplayLabels();
	const navigateToMarket = useMarketNavigation();
	const markets = useMarkets();

	function renderPlaceholder() {
		if (!isConnected) return <ConnectPlaceholder>{t`Connect your wallet to view TWAP history.`}</ConnectPlaceholder>;
		if (status === "loading" || status === "idle") return <PassiveDataPlaceholder busy />;
		if (status !== "ready" || (history.length === 0 && !canConfirmEmpty)) return <PassiveDataPlaceholder />;
		if (history.length === 0) return <Placeholder>{t`No TWAP history found.`}</Placeholder>;
		return null;
	}

	const placeholder = renderPlaceholder();

	return (
		<div className={positionsPanelTableShellClass}>
			{isRealtimeDegraded ? <TwapRealtimeRetry onRetry={retryRealtime} /> : null}
			{placeholder ?? (
				<ScrollArea className="min-h-0 flex-1 w-full">
					<table aria-label={t`TWAP history`} className="block min-w-[1570px] border-collapse">
						<thead className="block">
							<tr
								className={cn(
									twapHistoryGridClass,
									"h-[33px] items-center border-b border-market-close-stroke-card text-[11px] font-semibold text-market-close-subtle",
								)}
							>
								<th scope="col" className="p-0 text-start font-semibold">{t`Time`}</th>
								<th scope="col" className="p-0 text-start font-semibold">{t`Market`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Total Size`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Executed Size`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Average Price`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Total Run Time`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Trigger Price`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Highest / Lowest Price`}</th>
								<th scope="col" className="p-0 text-center font-semibold">{t`Reduce Only`}</th>
								<th scope="col" className="p-0 text-center font-semibold">{t`Randomized`}</th>
								<th scope="col" className="p-0 text-right font-semibold">{t`Status`}</th>
							</tr>
						</thead>
						<tbody className="block">
							{history.map((entry) => {
								const market = markets.getMarket(entry.state.coin);
								const marketLabel = market?.shortName ?? entry.state.coin;
								function formatSize(size: string) {
									return market ? formatNumber(size, market.szDecimals) : formatDecimalString(size);
								}
								const priceOptions = getMarketPriceFormatOptions(market);
								const averageFillPrice = getTwapAverageFillPrice(entry);
								const runTimeMs = getTwapHistoryDurationMs(entry, activationTimes);
								const statusLabel = getTwapHistoryStatusLabel(entry);
								const isFilled = isFilledTwap(entry);
								const statusDescription = entry.status.status === "error" ? entry.status.description : undefined;
								const eventKey = `${entry.twapId ?? entry.state.timestamp}:${entry.time}:${entry.status.status}`;

								return (
									<tr
										key={eventKey}
										className={cn(
											twapHistoryGridClass,
											"h-[43px] items-center border-b border-market-close-stroke-card/60 text-[13px] transition-colors duration-[120ms] hover:bg-market-close-hover",
										)}
									>
										<td className="p-0 whitespace-nowrap text-market-close-muted tabular-nums">
											{formatDateTime(getTwapHistoryTimeMs(entry), { locale, dateStyle: "short", timeStyle: "short" })}
										</td>
										<td className="p-0">
											<button
												type="button"
												onClick={() => navigateToMarket(entry.state.coin)}
												aria-label={t`Switch to ${marketLabel} market`}
												className="rounded-[4px] font-bold text-market-close-fg outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
											>
												{marketLabel}
											</button>
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{formatSize(entry.state.sz)} {marketLabel}
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{averageFillPrice === null
												? FALLBACK_VALUE_PLACEHOLDER
												: `${formatSize(entry.state.executedSz)} ${marketLabel}`}
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{formatPrice(averageFillPrice, priceOptions)}
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{runTimeMs === null ? FALLBACK_VALUE_PLACEHOLDER : formatClockDuration(runTimeMs)}
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{formatPrice(entry.state.trigger?.px, priceOptions)}
										</td>
										<td className="p-0 text-right text-market-close-fg tabular-nums">
											{formatPrice(entry.state.stopPx, priceOptions)}
										</td>
										<td className="p-0 text-center text-market-close-muted">
											{entry.state.reduceOnly ? t`Yes` : t`No`}
										</td>
										<td className="p-0 text-center text-market-close-muted">
											{entry.state.randomize ? t`Yes` : t`No`}
										</td>
										<td className="p-0 text-right">
											<HistoricalOrderStatusBadge
												status={{ label: statusLabel, reason: statusDescription ?? null }}
												className={cn(
													"font-semibold",
													isFilled && "text-market-close-success",
													entry.status.status === "error" && "text-market-close-danger",
													!isFilled && entry.status.status !== "error" && "text-market-close-muted",
												)}
											/>
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
					{hasMore ? <TwapHistoryLoadMore className="min-w-[1570px]" onLoadMore={loadMore} /> : null}
				</ScrollArea>
			)}
		</div>
	);
}

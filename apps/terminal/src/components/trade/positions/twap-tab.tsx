import { useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { type TwapSubview, TwapSubviewPanel, TwapSubviewTabs } from "@/components/trade/twap/twap-subview-tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TimeTicker } from "@/components/ui/time-ticker";
import { HL_ALL_DEXS } from "@/config/app";
import { TWAP_SUBORDER_INTERVAL_SECONDS } from "@/config/trade";
import { getToolbarTwapMetrics } from "@/domain/trade/trading-toolbar-metrics";
import { getTwapActivation, getTwapViewState } from "@/domain/trade/twap";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useTwapCancel } from "@/hooks/trade/use-twap-cancel";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { type FormatPriceOptions, formatClockDuration, useNumberFormat } from "@/lib/format";
import { useMarkets, useSubscription } from "@/lib/hyperliquid";
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { PassiveDataPlaceholder } from "./passive-data-placeholder";
import { ConnectPlaceholder } from "./placeholder";
import { positionsPanelTableShellClass, positionsPanelTabRootClass } from "./positions-panel-table-styles";
import { TwapFillHistoryTable } from "./twap-fill-history-table";
import { TwapHistoryTable } from "./twap-history-table";

const twapGridClass =
	"grid min-w-[1280px] grid-cols-[110px_90px_minmax(18rem,1fr)_130px_130px_150px_150px] gap-x-4 px-5";

export function TwapTab() {
	const { formatDecimalString, formatNumber, formatPercent, formatPrice } = useNumberFormat();
	const { t } = useLingui();
	const [subview, setSubview] = useState<TwapSubview>("current");
	const { address, isConnected } = useWalletSession();
	const navigateToMarket = useMarketNavigation();
	const {
		data: twapStatesEvent,
		status,
		isStale,
	} = useSubscription(
		"twapStates",
		{ user: address ?? "0x0", dex: HL_ALL_DEXS },
		{ enabled: isConnected && !!address },
	);
	const {
		data: twapHistoryEvent,
		status: historyStatus,
		isStale: isHistoryStale,
	} = useSubscription("userTwapHistory", { user: address ?? "0x0" }, { enabled: isConnected && !!address });
	const markets = useMarkets();
	const { cancelTwap, cancellingTwapId, feedback } = useTwapCancel();
	const { setOrderType } = useOrderEntryActions();

	const twapStates = twapStatesEvent?.states ?? [];
	const activeOrders = useMemo(
		() =>
			twapStates.map(([twapId, state]) => ({ twapId, state })).sort((a, b) => b.state.timestamp - a.state.timestamp),
		[twapStates],
	);
	const viewState = getTwapViewState({ isConnected, status, hasData: twapStatesEvent !== undefined, isStale });
	const historyViewState = getTwapViewState({
		isConnected,
		status: historyStatus,
		hasData: twapHistoryEvent !== undefined,
		isStale: isHistoryStale,
	});
	const activationHistory = { events: twapHistoryEvent?.history, isCurrent: historyViewState === "ready" };

	function renderPlaceholder() {
		if (!isConnected) return <ConnectPlaceholder>{t`Connect your wallet to view TWAP orders.`}</ConnectPlaceholder>;
		if (viewState !== "ready") return <PassiveDataPlaceholder busy={viewState === "loading"} />;
		if (activeOrders.length === 0) {
			return (
				<div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-2 py-14">
					<span
						className="grid size-11 place-items-center rounded-full bg-market-close-hover text-lg text-market-close-subtle"
						aria-hidden="true"
					>
						⏱
					</span>
					<span className="text-[13px] font-semibold text-market-close-muted">{t`No active TWAP orders.`}</span>
					<span className="text-xs text-market-close-subtle">
						{t`Create a TWAP order from Advanced order settings to execute it in smaller batches.`}
					</span>
					{viewState === "ready" ? (
						<button
							type="button"
							onClick={() => setOrderType("twap")}
							className="mt-1 rounded-[7px] border border-market-close-stroke-control px-3.5 py-1.5 text-xs font-semibold text-market-close-fg transition-colors duration-[120ms] hover:border-market-close-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
						>
							{t`Create TWAP`}
						</button>
					) : null}
				</div>
			);
		}
		return null;
	}

	const placeholder = renderPlaceholder();
	const renderTimeMs = Date.now();

	return (
		<TwapSubviewTabs value={subview} onValueChange={setSubview} className={positionsPanelTabRootClass}>
			<TwapSubviewPanel value="current">
				{feedback ? (
					<div
						role={feedback.tone === "error" ? "alert" : "status"}
						className={cn("px-5 py-1 text-xs", feedback.tone === "error" ? "text-error" : "text-warning")}
					>
						{feedback.message}
					</div>
				) : null}
				<div className={positionsPanelTableShellClass}>
					{placeholder ?? (
						<ScrollArea className="h-full w-full">
							<table aria-label={t`Active TWAP orders`} className="block min-w-[1280px] border-collapse">
								<thead className="block">
									<tr
										className={cn(
											twapGridClass,
											"h-[33px] items-center border-b border-market-close-stroke-card text-[11px] font-semibold text-market-close-subtle",
										)}
									>
										<th scope="col" className="p-0 text-start font-semibold">
											{t`Asset`}
										</th>
										<th scope="col" className="p-0 text-start font-semibold">
											{t`Direction`}
										</th>
										<th scope="col" className="p-0 text-start font-semibold">
											{t`Execution Progress`}
										</th>
										<th scope="col" className="p-0 text-right font-semibold">
											{t`Average Fill Price`}
										</th>
										<th scope="col" className="p-0 text-right font-semibold">
											{t`Execution Interval`}
										</th>
										<th scope="col" className="p-0 text-right font-semibold">
											{t`Remaining Time`}
										</th>
										<th scope="col" className="p-0 text-right font-semibold">
											{t`Actions`}
										</th>
									</tr>
								</thead>
								<tbody className="block">
									{activeOrders.map(({ twapId, state }) => {
										const isBuy = state.side === "B";
										const market = markets.getMarket(state.coin);
										const marketLabel = market?.shortName ?? state.coin;
										function formatSize(size: string) {
											return market ? formatNumber(size, market.szDecimals) : formatDecimalString(size);
										}
										const priceOptions: FormatPriceOptions = market
											? { szDecimals: market.szDecimals, marketType: market.kind === "spot" ? "spot" : "perp" }
											: getMarketPriceFormatOptions(market);
										const activation = getTwapActivation(twapId, state, activationHistory);
										const startedAt = activation.kind === "running" ? activation.startedAt : null;
										const metrics = getToolbarTwapMetrics({
											sz: state.sz,
											executedSz: state.executedSz,
											executedNtl: state.executedNtl,
											timestampMs: String(startedAt ?? ""),
											minutes: String(state.minutes),
											nowMs: String(renderTimeMs),
										});
										const progressLabel = formatPercent(metrics.progressRatio, {
											decimals: 1,
											signDisplay: "never",
										});
										const remainingMs = metrics.remainingMs === null ? null : Number(metrics.remainingMs);

										function renderRemainingTime() {
											if (activation.kind === "waiting") {
												const triggerPrice = formatPrice(activation.trigger.px, priceOptions);
												return (
													<span className="block whitespace-normal text-2xs leading-tight text-market-close-muted">
														{activation.trigger.above
															? t`Activates when mark ≥ ${triggerPrice}`
															: t`Activates when mark ≤ ${triggerPrice}`}
													</span>
												);
											}
											if (remainingMs === null) return "—";
											return (
												<TimeTicker
													startTime={renderTimeMs}
													durationMs={remainingMs}
													isActive={remainingMs > 0}
													format={(elapsedMs) => formatClockDuration(remainingMs - elapsedMs)}
												/>
											);
										}

										return (
											<tr
												key={twapId}
												className={cn(
													twapGridClass,
													"h-14 items-center border-b border-market-close-stroke-card/60 transition-colors duration-[120ms] hover:bg-market-close-hover",
												)}
											>
												<td className="p-0">
													<button
														type="button"
														className="rounded-[4px] text-[13px] font-bold text-market-close-fg transition-colors duration-[120ms] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
														onClick={() => navigateToMarket(state.coin)}
														aria-label={t`Switch to ${marketLabel} market`}
													>
														{marketLabel}
													</button>
												</td>
												<td
													className={cn(
														"p-0 whitespace-nowrap text-[11px] font-semibold",
														isBuy ? "text-market-close-success" : "text-market-close-danger",
													)}
												>
													{isBuy ? t`Buy / Long` : t`Sell / Short`}
												</td>
												<td className="flex min-w-0 flex-col gap-1 p-0">
													<div className="flex items-center justify-between gap-3 text-[11px] tabular-nums">
														<span className="shrink-0 whitespace-nowrap text-market-close-muted">
															{formatSize(state.executedSz)} / {formatSize(state.sz)} {marketLabel}
														</span>
														<span className="shrink-0 whitespace-nowrap font-bold text-market-close-fg">
															{progressLabel}
														</span>
													</div>
													<div
														role="progressbar"
														aria-valuemin={0}
														aria-valuemax={1}
														aria-valuenow={metrics.progressRatio === null ? undefined : Number(metrics.progressRatio)}
														aria-valuetext={progressLabel}
														aria-label={t`TWAP execution progress`}
														className="h-[5px] overflow-hidden rounded-[3px] bg-market-close-stroke-card"
													>
														<span
															className={cn(
																"block h-full origin-left rounded-[3px]",
																isBuy ? "bg-market-close-success" : "bg-market-close-danger",
															)}
															style={{ transform: `scaleX(${metrics.progressRatio ?? "0"})` }}
														/>
													</div>
												</td>
												<td className="p-0 text-right text-[13px] font-semibold text-market-close-fg tabular-nums">
													{formatPrice(metrics.executedAvgPx, priceOptions)}
												</td>
												<td className="p-0 text-right text-xs leading-tight text-market-close-muted tabular-nums">
													{t`Every ${TWAP_SUBORDER_INTERVAL_SECONDS} seconds`}
												</td>
												<td className="p-0 whitespace-nowrap text-right text-[13px] text-market-close-fg tabular-nums">
													{renderRemainingTime()}
												</td>
												<td className="flex justify-end p-0">
													<button
														type="button"
														className="h-[27px] min-h-0 whitespace-nowrap rounded-[7px] border border-stroke-error-weak px-3 text-xs font-semibold text-market-close-danger transition-colors duration-[120ms] hover:border-market-close-danger hover:bg-market-close-danger hover:text-market-close-danger-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-50"
														aria-label={t`Terminate TWAP order`}
														aria-busy={cancellingTwapId === twapId}
														disabled={cancellingTwapId !== null}
														onClick={() => void cancelTwap(state.coin, twapId)}
													>
														{t`Terminate`}
													</button>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</ScrollArea>
					)}
				</div>
			</TwapSubviewPanel>
			<TwapSubviewPanel value="history">
				<TwapHistoryTable />
			</TwapSubviewPanel>
			<TwapSubviewPanel value="fills">
				<TwapFillHistoryTable />
			</TwapSubviewPanel>
		</TwapSubviewTabs>
	);
}

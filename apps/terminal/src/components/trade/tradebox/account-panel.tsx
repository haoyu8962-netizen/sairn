import { useLingui } from "@lingui/react/macro";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react";
import { Button, Tooltip } from "@sairn/ui";
import { type ReactNode, useId } from "react";
import { depositModalIntentProps } from "@/components/trade/components/deposit-modal-intent";
import { InfoRow, InfoRowGroup } from "@/components/ui/info-row";
import { Skeleton, SkeletonValue } from "@/components/ui/skeleton";
import { ACCOUNT_LABELS } from "@/config/account-labels";
import { LIFI_BRIDGE_FEATURES, shouldShowLiFiBridgeTab } from "@/config/lifi-bridge";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import { useAccountOverview } from "@/hooks/trade/use-account-overview";
import { useAccountOverviewLabels } from "@/hooks/trade/use-account-overview-labels";
import { useDepositAvailability } from "@/hooks/trade/use-deposit-availability";
import { useFundsActionAvailability } from "@/hooks/trade/use-funds-action-availability";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { useHasExistingBridgeExecution } from "@/lib/lifi/bridge-execution-state";
import { useDepositModalActions, useTransferModalActions } from "@/stores/use-global-modal-store";
import { AccountPanelFrameView } from "./account-panel-frame-view";
import { DisconnectedAccountOverview } from "./disconnected-account-overview";

type SummaryRow = {
	key: string;
	label: ReactNode;
	value: ReactNode;
	valueClassName?: string;
};

export function AccountPanel() {
	const { formatNumber, formatPercent, formatUSD } = useNumberFormat();
	const { t } = useLingui();
	const overviewTitleId = useId();
	const transferDescriptionId = useId();
	const transferUnavailableId = useId();
	const withdrawUnavailableId = useId();
	const { open: openDepositModal } = useDepositModalActions();
	const { open: openTransferModal } = useTransferModalActions();
	const { hasWalletAccess, isConnected, sessionMode, walletAddress } = useWalletSession();
	const depositAvailability = useDepositAvailability();
	const {
		accountAbstraction,
		accountEquityValue,
		accountMode,
		accountRisk,
		crossLeverage,
		fundsActionsReady,
		maintenanceMarginRatio,
		marginRatioReady,
		riskSummary,
		showEmptyAccountSummary,
		snapshotReady: balanceSnapshotReady,
		status: accountOverviewStatus,
		unrealizedPnlTone,
		usesSharedQuoteBalance,
	} = useAccountOverview();
	const overviewLabels = useAccountOverviewLabels({ accountMode, usesSharedQuoteBalance });
	const fundsActionAvailability = useFundsActionAvailability({
		accountDataReady: fundsActionsReady,
		accountAbstraction,
		fundsActionsEnabled: true,
		hasWalletAccess,
		internalTransfersEnabled: !usesSharedQuoteBalance,
	});
	const metricLoading = accountOverviewStatus === "loading";
	const marginRatioLabel = marginRatioReady
		? formatPercent(maintenanceMarginRatio, { maximumFractionDigits: 2, signDisplay: "never" })
		: "—";
	const crossLeverageLabel = crossLeverage === null ? "—" : `${formatNumber(crossLeverage, 2)}x`;

	const hasExistingBridgeExecution = useHasExistingBridgeExecution(walletAddress);
	const showBridgeEntry = shouldShowLiFiBridgeTab({
		isEmbeddedDeposit: false,
		hasExistingExecution: hasExistingBridgeExecution,
		createNewRoute: LIFI_BRIDGE_FEATURES.createNewRoute,
	});
	const withdrawDisabledReason = fundsActionAvailability.withdrawal.unavailableReason;
	const internalTransferDisabledReason = fundsActionAvailability.internalTransfer.unavailableReason;
	const transferDescriptionIds = internalTransferDisabledReason
		? `${transferDescriptionId} ${transferUnavailableId}`
		: transferDescriptionId;
	const depositNotice = getFundsAvailabilityNotice(depositAvailability);
	const withdrawNotice = getFundsAvailabilityNotice(fundsActionAvailability.withdrawal);
	const internalTransferNotice = getFundsAvailabilityNotice(fundsActionAvailability.internalTransfer);
	const depositGeoBlocked = depositAvailability.reason === "geo-restricted";
	const geoUnresolved = depositAvailability.reason === "geo-unresolved";
	const showsFundsActions = hasWalletAccess || sessionMode === "agent-only" || depositAvailability.path === "sponsored";
	const showsSecondaryFundsActions = !depositGeoBlocked && showsFundsActions;

	function renderMetricValue(value: ReactNode) {
		return (
			<Skeleton
				name="desktop-account-overview-metric"
				loading={metricLoading}
				fallback={<SkeletonValue className="w-16" />}
			>
				<span>{value}</span>
			</Skeleton>
		);
	}

	const summaryRows: SummaryRow[] = [
		{
			key: "margin-ratio",
			label: overviewLabels.accountMarginRatio,
			value: renderMetricValue(
				<span
					role="progressbar"
					aria-label={overviewLabels.accountMarginRatio}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={accountRisk.progressPercent === null ? undefined : Number(accountRisk.progressPercent)}
					aria-valuetext={marginRatioLabel}
					className="inline-flex items-center gap-1.5"
				>
					<span className="account-panel-risk-bar h-1 w-14 shrink-0 overflow-hidden rounded-full bg-trading-panel-stroke-card">
						{marginRatioReady ? (
							<span
								className={cn(
									"block h-full rounded-full",
									accountRisk.tone === "danger"
										? "bg-trading-panel-error"
										: accountRisk.tone === "warning"
											? "bg-trading-panel-warning"
											: "bg-trading-panel-success",
								)}
								style={{ width: `${accountRisk.progressPercent ?? 0}%` }}
							/>
						) : null}
					</span>
					<span
						className={cn(
							"font-bold",
							!marginRatioReady
								? "text-trading-panel-muted"
								: accountRisk.tone === "danger"
									? "text-trading-panel-error"
									: accountRisk.tone === "warning"
										? "text-trading-panel-warning"
										: "text-trading-panel-success",
						)}
					>
						{marginRatioLabel}
					</span>
				</span>,
			),
		},
		{
			key: "portfolio-value",
			label: overviewLabels.accountValue,
			value: renderMetricValue(
				balanceSnapshotReady && accountEquityValue !== null ? formatUSD(accountEquityValue, { compact: false }) : "—",
			),
		},
		{
			key: "unrealized-pnl",
			label: overviewLabels.unrealizedPnl,
			value: renderMetricValue(
				balanceSnapshotReady && riskSummary
					? formatUSD(riskSummary.unrealizedPnl, { compact: false, signDisplay: "exceptZero" })
					: "—",
			),
			valueClassName:
				unrealizedPnlTone === "positive" ? "text-success" : unrealizedPnlTone === "negative" ? "text-error" : undefined,
		},
		{
			key: "cross-maintenance-margin",
			label: overviewLabels.maintenanceMargin,
			value: renderMetricValue(
				balanceSnapshotReady && riskSummary
					? formatUSD(riskSummary.crossMaintenanceMarginUsed, { compact: false })
					: "—",
			),
		},
		{
			key: "cross-account-leverage",
			label: overviewLabels.accountLeverage,
			value: renderMetricValue(crossLeverageLabel),
		},
	];

	const showsEmailDeposit = !isConnected && depositAvailability.path === "sponsored";

	return (
		<AccountPanelFrameView title={t(ACCOUNT_LABELS.account)}>
			{!isConnected ? (
				<DisconnectedAccountOverview
					depositEnabled={showsEmailDeposit && depositAvailability.available}
					depositDisabledReason={showsEmailDeposit ? depositNotice : undefined}
					onDeposit={showsEmailDeposit && depositAvailability.available ? () => openDepositModal("deposit") : undefined}
				/>
			) : (
				<div className="flex flex-1 flex-col">
					<div data-grid-content-part className="shrink-0 px-2 pt-3 pb-3">
						{depositGeoBlocked ? (
							<p className="text-center text-xs text-fg-muted">{depositNotice}</p>
						) : !showsFundsActions ? (
							<p className="text-center text-xs text-fg-muted">{t`Deposits and withdrawals are not allowed.`}</p>
						) : (
							<div data-slot="account-panel-actions" className="space-y-2">
								{depositNotice ? (
									<output className="block text-center text-xs text-fg-muted">{depositNotice}</output>
								) : null}
								<div className="grid grid-cols-2 gap-2">
									<Tooltip content={depositNotice} side="top">
										<span className="inline-flex min-w-0 w-full">
											<Button
												variant="filled"
												intent="neutral"
												disabled={!depositAvailability.available}
												onClick={depositAvailability.available ? () => openDepositModal("deposit") : undefined}
												{...(depositAvailability.available ? depositModalIntentProps : undefined)}
												aria-label={t`Deposit`}
												title={depositNotice ?? undefined}
												className="min-h-8 w-full min-w-0 rounded-8 bg-trading-panel-control font-bold text-trading-panel-on-control shadow-none hover:bg-trading-panel-control/90"
											>
												{t`Deposit`}
											</Button>
										</span>
									</Tooltip>
									<Tooltip content={withdrawNotice} side="top">
										<span className="inline-flex min-w-0 w-full">
											<Button
												variant="outline"
												intent="neutral"
												disabled={!fundsActionAvailability.withdrawal.available}
												focusableWhenDisabled
												onClick={
													fundsActionAvailability.withdrawal.available ? () => openDepositModal("withdraw") : undefined
												}
												{...(fundsActionAvailability.withdrawal.available ? depositModalIntentProps : undefined)}
												aria-label={t`Withdraw`}
												aria-describedby={withdrawDisabledReason ? withdrawUnavailableId : undefined}
												className="min-h-8 w-full min-w-0 rounded-8 border-trading-panel-stroke-input font-semibold text-trading-panel-fg shadow-none hover:border-trading-panel-stroke-control"
											>
												{t`Withdraw`}
											</Button>
										</span>
									</Tooltip>
								</div>
								{!usesSharedQuoteBalance ? (
									<Tooltip content={internalTransferNotice} side="top">
										<span className="inline-flex min-w-0 w-full">
											<Button
												variant="outline"
												intent="neutral"
												onClick={
													fundsActionAvailability.internalTransfer.available
														? () => openTransferModal("toPerp")
														: undefined
												}
												aria-describedby={transferDescriptionIds}
												iconLeft={<ArrowsLeftRightIcon className="size-4" />}
												disabled={!fundsActionAvailability.internalTransfer.available}
												focusableWhenDisabled
												className="min-h-8 w-full min-w-0 rounded-8 border-trading-panel-stroke-row font-semibold text-trading-panel-subtle shadow-none hover:border-trading-panel-stroke-control"
											>
												{overviewLabels.perpsSpot}
											</Button>
										</span>
									</Tooltip>
								) : null}
								{hasWalletAccess && showBridgeEntry ? (
									<Button
										variant="outline"
										intent="neutral"
										disabled={geoUnresolved}
										onClick={geoUnresolved ? undefined : () => openDepositModal("bridge")}
										{...(geoUnresolved ? undefined : depositModalIntentProps)}
										aria-label={t`Bridge`}
										iconLeft={<ArrowsLeftRightIcon className="size-4" />}
										className="min-h-8 w-full min-w-0 rounded-8 border-trading-panel-stroke-input font-semibold text-trading-panel-fg shadow-none hover:border-trading-panel-stroke-control"
									>
										{t`Bridge`}
									</Button>
								) : null}
							</div>
						)}
					</div>
					<div
						data-grid-content-part
						className="shrink-0 flow-root border-t border-trading-panel-stroke-row px-2 pt-3 pb-3"
					>
						{metricLoading ? <output className="sr-only">{overviewLabels.loading}</output> : null}
						{showsSecondaryFundsActions ? (
							<span id={transferDescriptionId} className="sr-only">
								{overviewLabels.transferBetweenPerpsAndSpot}
							</span>
						) : null}
						{showsSecondaryFundsActions && !usesSharedQuoteBalance && internalTransferDisabledReason ? (
							<span id={transferUnavailableId} className="sr-only">
								{internalTransferDisabledReason}
							</span>
						) : null}
						{showsSecondaryFundsActions && withdrawDisabledReason ? (
							<span id={withdrawUnavailableId} className="sr-only">
								{withdrawDisabledReason}
							</span>
						) : null}

						<section aria-labelledby={overviewTitleId}>
							{showEmptyAccountSummary ? (
								<div className="space-y-1 px-2">
									<h3 id={overviewTitleId} className="text-2sm font-medium text-trading-panel-muted">
										{overviewLabels.accountValue}
									</h3>
									<p className="text-xl font-semibold tracking-tight text-trading-panel-fg tabular-nums">
										{formatUSD("0", { compact: false })}
									</p>
									<p className="text-xs text-trading-panel-muted">{overviewLabels.noOpenPositions}</p>
								</div>
							) : (
								<>
									<h3
										id={overviewTitleId}
										className="mb-1 text-2sm font-bold text-trading-panel-fg"
										title={overviewLabels.accountMode}
									>
										{overviewLabels.summary}
									</h3>
									<InfoRowGroup className="divide-y-0 tracking-normal">
										{summaryRows.map((row) => (
											<InfoRow
												key={row.key}
												label={row.label}
												value={row.value}
												className="gap-2"
												labelClassName="min-w-0 text-trading-panel-muted"
												valueClassName={cn(
													"shrink-0 whitespace-nowrap font-semibold text-trading-panel-fg tabular-nums",
													row.valueClassName,
												)}
											/>
										))}
									</InfoRowGroup>
								</>
							)}
						</section>
					</div>
				</div>
			)}
		</AccountPanelFrameView>
	);
}

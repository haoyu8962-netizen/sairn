import { useLingui } from "@lingui/react/macro";
import { WalletIcon } from "@phosphor-icons/react";
import { Button } from "@sairn/ui";
import { useId, useState } from "react";
import { depositModalIntentProps } from "@/components/trade/components/deposit-modal-intent";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { LazyDialogHost } from "@/components/ui/lazy-dialog-host";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { isTradingToolbarBalancePositive } from "@/domain/trade/balance-toolbar";
import { getBalanceRowDisplayAvailable } from "@/domain/trade/balances";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import { useBalanceRows } from "@/hooks/trade/use-balance-rows";
import { useDepositAvailability } from "@/hooks/trade/use-deposit-availability";
import { useFundsActionAvailability } from "@/hooks/trade/use-funds-action-availability";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useNumberFormat } from "@/lib/format";
import { useSpotTokens } from "@/lib/hyperliquid/markets/use-spot-tokens";
import { createRetryableLazyComponent } from "@/lib/lazy";
import { formatBalanceAmount } from "@/lib/trade/balance-format";
import { useDepositModalActions } from "@/stores/use-global-modal-store";
import { AssetDisplay } from "../components/asset-display";

const TransferModal = createRetryableLazyComponent(() => import("../positions/transfer-modal"), "TransferModal");

type TransferDirection = "toSpot" | "toPerp";

export function MobileBalancesTab() {
	const numberFormat = useNumberFormat();
	const { formatUSD } = numberFormat;
	const { t } = useLingui();
	const { getToken } = useSpotTokens();
	const { open: openDepositModal } = useDepositModalActions();
	const depositAvailability = useDepositAvailability();
	const depositNotice = getFundsAvailabilityNotice(depositAvailability);
	const { hasWalletAccess, sessionMode } = useWalletSession();
	const transferReasonId = useId();
	const [transferState, setTransferState] = useState<{
		open: boolean;
		direction: TransferDirection;
	}>({ open: false, direction: "toSpot" });
	const {
		accountAbstraction,
		accountDataReady,
		accountModeReady,
		accountModeSetup,
		balances,
		hasError,
		internalTransfersEnabled,
		isConnected,
		isDataReady: balancesDataReady,
		isDataStale,
		isLoading,
		isPending: balancesPending,
		perpFundsActionsEnabled,
		showBalanceAccountType,
	} = useBalanceRows();
	const fundsActionAvailability = useFundsActionAvailability({
		accountDataReady: accountDataReady && !isDataStale,
		accountAbstraction,
		fundsActionsEnabled: true,
		hasWalletAccess,
		internalTransfersEnabled,
	});

	const agentOnlySession = sessionMode === "agent-only";
	const transferAgentOnlyReason = agentOnlySession
		? getFundsAvailabilityNotice(fundsActionAvailability.internalTransfer)
		: null;

	function isTransferEligible(row: (typeof balances)[number]): boolean {
		return (
			internalTransfersEnabled &&
			(row.type === "spot" || perpFundsActionsEnabled) &&
			row.asset === DEFAULT_QUOTE_TOKEN &&
			isTradingToolbarBalancePositive(row.transferable)
		);
	}

	const showsTransferReason = agentOnlySession && balances.some(isTransferEligible);

	function handleTransfer(rowType: "perp" | "spot") {
		setTransferState({
			open: true,
			direction: rowType === "perp" ? "toSpot" : "toPerp",
		});
	}

	function handleTransferOpenChange(open: boolean) {
		setTransferState((current) => ({ ...current, open }));
	}

	if (!isConnected) {
		if (depositAvailability.path === "sponsored") {
			return (
				<MobileBalancesState
					label={depositNotice ?? t`Open Deposit to prepare your email wallet.`}
					actionLabel={t`Deposit`}
					actionDisabled={!depositAvailability.available}
					onAction={depositAvailability.available ? () => openDepositModal("deposit") : undefined}
				/>
			);
		}
		return <div className="flex min-h-0 flex-1" />;
	}
	const isDataReady =
		balancesDataReady ??
		(!hasError &&
			!isLoading &&
			!isDataStale &&
			(accountModeReady || accountModeSetup === "awaiting-funds") &&
			accountDataReady);
	const isPending = balancesPending ?? (isLoading || (!accountModeReady && accountModeSetup === "pending"));
	return (
		<div className="flex min-h-0 flex-col font-market-close">
			{!isDataReady ? (
				<DataPendingState loading={isPending} />
			) : balances.length === 0 ? (
				<MobileBalancesState
					label={depositNotice ?? t`No balances found. Deposit funds to start trading.`}
					actionLabel={t`Deposit`}
					actionDisabled={!depositAvailability.available}
					onAction={depositAvailability.available ? () => openDepositModal("deposit") : undefined}
				/>
			) : (
				<div className="flex min-h-0 flex-col">
					{showsTransferReason && transferAgentOnlyReason ? (
						<p
							id={transferReasonId}
							className="border-b border-trading-panel-stroke-card px-3.5 py-2.5 text-xs text-trading-panel-muted"
						>
							{transferAgentOnlyReason}
						</p>
					) : null}
					{balances.map((row) => {
						const decimals = row.type === "perp" ? 2 : (getToken(row.asset)?.szDecimals ?? 2);
						const displayAvailable = getBalanceRowDisplayAvailable(row);
						const transferEligible = isTransferEligible(row);
						const canTransfer = fundsActionAvailability.internalTransfer.available && transferEligible;
						const showsDisabledTransfer = !canTransfer && transferEligible && showsTransferReason;

						return (
							<article
								key={`${row.type}-${row.asset}`}
								className="flex min-h-[57px] flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-market-close-stroke-card px-3.5 py-3 transition-colors duration-[120ms] active:bg-market-close-hover"
							>
								<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
									<AssetDisplay
										coin={row.asset}
										isToken
										iconClassName="size-[26px]"
										nameClassName="break-words text-[13px] font-bold text-market-close-fg [overflow-wrap:anywhere]"
									/>
									{showBalanceAccountType ? (
										<span className="shrink-0 text-[10px] font-medium text-market-close-subtle">
											{row.type === "perp" ? t`Trading` : t`Spot`}
										</span>
									) : null}
								</div>
								<div className="ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2.5">
									<div className="min-w-0 text-end">
										<div className="break-words text-[13px] font-semibold text-market-close-fg tabular-nums [overflow-wrap:anywhere]">
											{formatUSD(row.usdValue, { compact: true })}
										</div>
										<div className="break-words text-[10px] text-market-close-subtle tabular-nums [overflow-wrap:anywhere]">
											{t`Available`}{" "}
											{displayAvailable === null
												? "—"
												: formatBalanceAmount(displayAvailable, { decimals }, numberFormat)}
										</div>
									</div>
									{canTransfer || showsDisabledTransfer ? (
										<Button
											variant="outline"
											intent="neutral"
											size="xs"
											disabled={!canTransfer}
											focusableWhenDisabled
											aria-describedby={showsDisabledTransfer && transferAgentOnlyReason ? transferReasonId : undefined}
											onPointerDown={canTransfer ? TransferModal.preload : undefined}
											onFocus={canTransfer ? TransferModal.preload : undefined}
											onClick={canTransfer ? () => handleTransfer(row.type) : undefined}
											className="min-h-11 shrink-0 rounded-[6px] border-transparent bg-fill-weak px-2.5 text-xs font-semibold text-market-close-fg shadow-none hover:bg-fill-press data-disabled:border-transparent active:scale-100"
										>
											{t`Transfer`}
										</Button>
									) : null}
								</div>
							</article>
						);
					})}
				</div>
			)}
			<LazyDialogHost open={transferState.open} onOpenChange={handleTransferOpenChange} presentation="modal">
				<TransferModal
					open={transferState.open}
					onOpenChange={handleTransferOpenChange}
					initialDirection={transferState.direction}
				/>
			</LazyDialogHost>
		</div>
	);
}

function MobileBalancesState({
	label,
	actionLabel,
	actionDisabled = false,
	onAction,
}: {
	label: string;
	actionLabel?: string;
	actionDisabled?: boolean;
	onAction?: () => void;
}) {
	return (
		<div className="flex min-h-60 flex-col items-center justify-center gap-2.5 p-6 text-center font-market-close">
			<div className="flex size-10 items-center justify-center rounded-full bg-market-close-hover">
				<WalletIcon className="size-5 text-market-close-subtle" />
			</div>
			<p className="max-w-xs text-xs text-market-close-muted">{label}</p>
			{actionLabel ? (
				<Button
					variant="outline"
					intent="neutral"
					size="sm"
					onClick={onAction}
					{...(onAction ? depositModalIntentProps : undefined)}
					disabled={actionDisabled}
					className="min-h-11 rounded-[8px] border-transparent bg-fill-weak px-4 text-xs font-semibold text-market-close-fg shadow-none hover:bg-fill-press data-disabled:border-transparent"
				>
					{actionLabel}
				</Button>
			) : null}
		</div>
	);
}

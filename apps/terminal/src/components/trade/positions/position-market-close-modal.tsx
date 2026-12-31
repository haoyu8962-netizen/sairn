import { useLingui } from "@lingui/react/macro";
import { WarningIcon } from "@phosphor-icons/react";
import { Checkbox, ModalDescription, ModalTitle } from "@sairn/ui";
import { useEffect, useRef, useState } from "react";
import {
	estimatePositionMarketClosePnl,
	hasPositionMarketCloseSizeChanged,
	resolvePositionMarketClosePercent,
	resolvePositionMarketCloseSize,
} from "@/domain/trade/position-market-close";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { useHyperliquid, useMarketsInfo, useUserPositions } from "@/lib/hyperliquid";
import { formatCollateralAmount, getCollateralPriceStyle, getCollateralSymbol } from "@/lib/trade/collateral-amount";
import { toBig } from "@/lib/trade/numbers";
import { createPositionCloseSizingViewModel } from "@/lib/trade/position-close-sizing-presentation";
import { readPositionMarketCloseConfirmationPreference } from "@/lib/trade/position-market-close-confirmation-preference";
import { getPositionMarketCloseErrorMessage } from "@/lib/trade/position-market-close-errors";
import { submitPositionMarketClose } from "@/lib/trade/position-market-close-submitter";
import { getValueColorClass } from "@/lib/ui/value-color";
import {
	type PositionMarketCloseSizingIntent,
	usePositionMarketCloseActions,
	usePositionMarketCloseSession,
} from "@/stores/use-global-modal-store";
import { warmPositionMarketCloseSubmitHost } from "../components/position-market-close-submit-host-loader";
import { TradingActionButton } from "../components/trading-action-button";
import { PositionCloseDialogContent } from "./position-close-dialog-content";
import { PositionCloseDialogFooter } from "./position-close-dialog-footer";
import { PositionCloseDialogHeader } from "./position-close-dialog-header";
import { PositionCloseDialogShell } from "./position-close-dialog-shell";
import { PositionCloseSizingControls } from "./position-close-sizing-controls";
import { PositionCloseSummary, type PositionCloseSummaryItem } from "./position-close-summary";

export { PositionMarketCloseSubmitHost } from "../components/position-market-close-submit-host";

interface Props {
	showPnl?: boolean;
}

export function PositionMarketCloseModal({ showPnl = true }: Props) {
	const { formatPrice, formatQuoteAmount, formatToken, formatUSD } = useNumberFormat();
	const { t } = useLingui();
	const isMobile = useIsMobile();
	const [dismissFutureConfirmation, setDismissFutureConfirmation] = useState(false);
	const [isClosing, setIsClosing] = useState(false);
	const sizingInteractionActiveRef = useRef(false);
	const [heldSizingError, setHeldSizingError] = useState<{ value: string | null } | null>(null);
	const session = usePositionMarketCloseSession();
	const actions = usePositionMarketCloseActions();
	const userPositions = useUserPositions();
	const { clientKey: liveClientKey, env } = useHyperliquid();
	const { isResolving } = useWalletSession();
	const clientKey = useHeldWhileResolving(liveClientKey, useFundsSessionHold());
	const { getMarketInfo } = useMarketsInfo();
	const positionCoin = session?.position.coin ?? "";
	const positionDex = session?.position.dex;
	const livePosition = session ? userPositions.getPosition(positionCoin, positionDex) : null;

	useEffect(() => warmPositionMarketCloseSubmitHost(), []);

	if (!session) return null;

	const { position, sizingIntent, sessionId, phase } = session;
	const openingPosition = resolvePositionMarketClosePercent({
		signedPositionSize: position.signedPositionSize,
		percent: "100",
		szDecimals: position.szDecimals,
	});
	const latestPosition = resolvePositionMarketClosePercent({
		signedPositionSize: livePosition?.szi ?? "",
		percent: "100",
		szDecimals: position.szDecimals,
	});
	const hasValidLivePosition = latestPosition.errors.length === 0;
	const liveDirectionMatches =
		hasValidLivePosition && latestPosition.side !== null && latestPosition.side === openingPosition.side;
	const signedPositionSize = hasValidLivePosition
		? (livePosition?.szi ?? position.signedPositionSize)
		: position.signedPositionSize;
	const positionStatus = getPositionStatus({
		isSessionResolving: isResolving,
		isLoading: userPositions.isLoading,
		hasError: userPositions.hasError,
		isStale: userPositions.isStale,
		hasValidLivePosition,
		liveDirectionMatches,
	});
	const positionStatusMessage =
		positionStatus === "closed"
			? t`This position is no longer open.`
			: positionStatus === "direction-changed"
				? t`This position changed sides. Close and reopen this dialog before submitting.`
				: null;
	const sizing =
		sizingIntent.kind === "size"
			? resolvePositionMarketCloseSize({
					signedPositionSize,
					closeSize: sizingIntent.value,
					szDecimals: position.szDecimals,
				})
			: resolvePositionMarketClosePercent({
					signedPositionSize,
					percent: sizingIntent.kind === "max" ? "100" : sizingIntent.value,
					szDecimals: position.szDecimals,
				});
	const sizingViewModel = createPositionCloseSizingViewModel(sizingIntent, sizing, position.szDecimals);
	const sizingInteractionIdentity = JSON.stringify([
		sessionId,
		session.owner.toLowerCase(),
		session.env,
		position.coin,
		position.dex,
		position.assetId,
		position.szDecimals,
		position.marginMode,
		openingPosition.side,
		clientKey.toLowerCase(),
		env,
	]);
	const canEdit = phase === "idle" && !isClosing && positionStatus === null;
	const isSizingPaused = phase === "idle" && !isClosing && isPositionDataPending(positionStatus);
	const sizingError = sizing.errors[0]
		? getPositionMarketCloseErrorMessage(sizing.errors[0], (descriptor) => t(descriptor))
		: null;
	const visibleSizingError = isEmptyOrZeroSizingIntent(sizingIntent) ? null : sizingError;
	const shownSizingError = heldSizingError ? heldSizingError.value : visibleSizingError;
	const visibleError = positionStatusMessage ?? (positionStatus === null ? shownSizingError : null);
	const canSubmit = canEdit && sizing.errors.length === 0;
	const showPositionSizeChanged =
		canEdit &&
		session.presentation === "confirmation" &&
		hasPositionMarketCloseSizeChanged(position.signedPositionSize, livePosition?.szi);
	const confirmationPreferenceAlreadyDismissed =
		readPositionMarketCloseConfirmationPreference({ owner: session.owner, env: session.env }) === "dismissed";
	const errorId = `position-market-close-error-${sessionId}`;
	const helperId = `position-market-close-helper-${sessionId}`;
	const closeSizeDescriptionId = `position-market-close-size-${sessionId}`;
	const marketInfo = getMarketInfo(position.coin);
	const sizeSymbol = marketInfo?.shortName ?? position.coin.split(":").pop() ?? position.coin;
	const displayMarkPx = marketInfo?.markPx ?? position.markPx;
	const collateralSymbol = getCollateralSymbol(position.coin, marketInfo);
	const priceStyle = getCollateralPriceStyle(collateralSymbol);
	const positionValuesCurrent = positionStatus === null;
	const displayEntryPx = positionValuesCurrent ? livePosition?.entryPx : undefined;
	const estimatedPnl = positionValuesCurrent
		? estimatePositionMarketClosePnl({
				signedPositionSize,
				normalizedCloseSize: sizing.normalizedSize,
				unrealizedPnl: livePosition?.unrealizedPnl,
				entryPx: livePosition?.entryPx,
				markPx: displayMarkPx,
			})
		: null;
	const formattedCloseSize = formatToken(sizing.normalizedSize, { decimals: position.szDecimals });
	const pnlColorClass = estimatedPnl
		? getValueColorClass(estimatedPnl) === "text-success"
			? "text-market-close-success"
			: "text-market-close-danger"
		: undefined;
	const summaryItems: PositionCloseSummaryItem[] = [
		{
			key: "available",
			label: t`Available to close`,
			value: formatToken(positionStatus === null ? sizing.maxSize : null, {
				decimals: position.szDecimals,
				symbol: isMobile ? undefined : sizeSymbol,
			}),
			valueClassName: "font-semibold text-market-close-fg",
		},
		{
			key: "entry",
			label: t`Entry price`,
			value: formatPrice(displayEntryPx, { szDecimals: position.szDecimals, style: priceStyle }),
			valueClassName: "font-semibold text-market-close-fg min-[1001px]:font-normal",
		},
		{
			key: "mark",
			label: t`Mark price`,
			value: formatPrice(displayMarkPx, { szDecimals: position.szDecimals, style: priceStyle }),
			valueClassName: "font-semibold text-market-close-fg min-[1001px]:font-normal",
		},
		...(showPnl
			? [
					{
						key: "pnl",
						label: t`Estimated PnL`,
						value: formatCollateralAmount(
							estimatedPnl,
							collateralSymbol,
							{ formatQuoteAmount, formatUSD },
							{ signDisplay: "exceptZero" },
						),
						valueClassName: cn("font-semibold", pnlColorClass),
						emphasized: true,
					},
				]
			: []),
	];

	function setSizingIntent(nextIntent: PositionMarketCloseSizingIntent) {
		if (!canEdit) return;
		actions.setSizingIntent(sessionId, nextIntent);
	}

	function handleOpenChange(open: boolean) {
		if (!open) setIsClosing(true);
	}

	function handleOpenChangeComplete(open: boolean) {
		if (!open && isClosing) actions.close(sessionId);
	}

	function handleSizingInteractionChange(interacting: boolean) {
		sizingInteractionActiveRef.current = interacting;
		setHeldSizingError(interacting ? { value: visibleSizingError } : null);
	}

	function isSizingGestureActive() {
		return sizingInteractionActiveRef.current;
	}

	function handleSubmit() {
		if (!canSubmit || sizingInteractionActiveRef.current) return;
		return submitPositionMarketClose({
			sessionId,
			confirmedCloseSize: sizing.normalizedSize,
			dismissFutureConfirmation,
		});
	}

	return (
		<PositionCloseDialogShell
			open={session.presentation === "confirmation" && !isClosing}
			onOpenChange={handleOpenChange}
			onOpenChangeComplete={handleOpenChangeComplete}
			isMobile={isMobile}
			dismissible
			closeLabel={t`Close`}
		>
			<PositionCloseDialogHeader>
				<div className="flex min-w-0 items-center">
					<ModalTitle className="flex h-6 min-w-0 items-baseline gap-1.5 text-[17px] leading-6 font-bold text-market-close-fg min-[1001px]:h-auto min-[1001px]:text-[18px] min-[1001px]:leading-[25px]">
						<span className="shrink-0">{t`Market Close`}</span>
						<span className="truncate text-[13px] font-medium text-market-close-muted min-[1001px]:hidden">
							{sizeSymbol}
						</span>
					</ModalTitle>
				</div>
				<ModalDescription className="sr-only max-w-sm text-2sm leading-[18px] text-market-close-muted min-[1001px]:not-sr-only">
					{t`Reduce this position at the current market price. Filled trades cannot be reversed.`}
				</ModalDescription>
			</PositionCloseDialogHeader>

			<PositionCloseDialogContent>
				<PositionCloseSummary
					testId="position-market-close-summary"
					ariaLabel={t`Position summary`}
					items={summaryItems}
				/>

				<PositionCloseSizingControls
					testId="position-market-close-sizing"
					sliderTestId="position-market-close-slider"
					interactionIdentity={sizingInteractionIdentity}
					intent={sizingIntent}
					resolution={sizing}
					viewModel={sizingViewModel}
					szDecimals={position.szDecimals}
					symbol={sizeSymbol}
					disabled={!canEdit}
					paused={isSizingPaused}
					errorId={errorId}
					hasDescribedError={visibleError !== null}
					visibleSizingError={visibleSizingError}
					priceLabel={t`Price: Market`}
					onIntentChange={setSizingIntent}
					onInteractionChange={handleSizingInteractionChange}
				>
					<Checkbox
						data-testid="position-market-close-confirmation-preference"
						size="md"
						checked={confirmationPreferenceAlreadyDismissed || dismissFutureConfirmation}
						onCheckedChange={setDismissFutureConfirmation}
						disabled={confirmationPreferenceAlreadyDismissed || !canEdit}
						className={cn(
							"w-fit shrink-0 items-center gap-2 min-[1001px]:mt-0.5",
							confirmationPreferenceAlreadyDismissed && canEdit && "opacity-100",
						)}
						controlClassName="size-5 !rounded-[5px] border-market-close-stroke-control bg-modal transition-all duration-[120ms] focus-visible:border-market-close-focus focus-visible:outline-none data-checked:border-market-close-control data-checked:bg-market-close-control"
						indicatorClassName="text-market-close-on-control [&>svg]:size-3"
						labelClassName="text-2sm leading-[18px] font-normal text-market-close-muted"
						label={t`Don't show this confirmation again`}
					/>
				</PositionCloseSizingControls>

				{showPositionSizeChanged && (
					<output
						data-testid="position-market-close-size-changed"
						aria-live="polite"
						className="flex items-start gap-2 rounded-8 bg-warning-soft p-2.5 text-xs text-warning"
					>
						<WarningIcon className="mt-0.5 size-3.5 shrink-0" weight="fill" aria-hidden="true" />
						<span className="leading-relaxed">
							{t`The position size has changed since you opened this dialog. Review the close size before submitting.`}
						</span>
					</output>
				)}

				{visibleError && (
					<div
						id={errorId}
						role="alert"
						aria-live="assertive"
						className="flex items-start gap-2 rounded-8 bg-error-soft p-2.5 text-xs text-error"
					>
						<WarningIcon className="mt-0.5 size-3.5 shrink-0" weight="fill" aria-hidden="true" />
						<span className="leading-relaxed">{visibleError}</span>
					</div>
				)}
			</PositionCloseDialogContent>

			<PositionCloseDialogFooter>
				<TradingActionButton
					onClick={handleSubmit}
					isActivationLocked={isSizingGestureActive}
					requireReadyConfirmation
					disabled={!canSubmit}
					intent="error"
					size="lg"
					aria-describedby={`${closeSizeDescriptionId} ${helperId}`}
					containerClassName="w-full items-stretch"
					className="relative min-h-0 w-full overflow-hidden !rounded-[12px] !bg-market-close-danger py-[15px] text-[15px] leading-[21px] font-bold !text-market-close-danger-text tabular-nums !shadow-none !transition-none hover:!bg-market-close-danger hover:!opacity-100 active:!bg-market-close-danger active:!opacity-100 active:not-data-disabled:!scale-100 data-disabled:!cursor-not-allowed data-disabled:!bg-market-close-danger-disabled data-disabled:!text-market-close-muted min-[1001px]:py-[14px]"
				>
					{t`Market Close`}
				</TradingActionButton>
				<span id={closeSizeDescriptionId} className="sr-only">
					{t`Close size: ${formattedCloseSize} ${sizeSymbol}`}
				</span>
				<div className="flex flex-col gap-0.5 text-center text-xs leading-[17px] text-market-close-subtle">
					<p id={helperId}>{t`Click to submit · Filled trades cannot be reversed`}</p>
					{showPnl && <p>{t`Estimated PnL excludes fees`}</p>}
				</div>
			</PositionCloseDialogFooter>
		</PositionCloseDialogShell>
	);
}

function isEmptyOrZeroSizingIntent(intent: PositionMarketCloseSizingIntent): boolean {
	if (intent.kind === "max") return false;
	const value = toBig(intent.value);
	return intent.value.trim() === "" || value?.eq(0) === true;
}

type PositionStatus = "loading" | "unavailable" | "stale" | "closed" | "direction-changed" | null;

interface PositionStatusInput {
	isSessionResolving: boolean;
	isLoading: boolean;
	hasError: boolean;
	isStale: boolean;
	hasValidLivePosition: boolean;
	liveDirectionMatches: boolean;
}

function isPositionDataPending(status: PositionStatus): boolean {
	return status === "loading" || status === "unavailable" || status === "stale";
}

function getPositionStatus({
	isSessionResolving,
	isLoading,
	hasError,
	isStale,
	hasValidLivePosition,
	liveDirectionMatches,
}: PositionStatusInput): PositionStatus {
	if (isSessionResolving || isLoading) return "loading";
	if (hasError) return "unavailable";
	if (isStale) return "stale";
	if (!hasValidLivePosition) return "closed";
	if (!liveDirectionMatches) return "direction-changed";
	return null;
}

import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowsDownUpIcon, WarningIcon } from "@phosphor-icons/react";
import { ExchangeRequestInvalidatedError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { Button, Modal, ModalContent, ModalDescription, ModalHeader, ModalPopup, ModalTitle } from "@sairn/ui";
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { labelTypographyClass } from "@/components/ui/field-label";
import { NumberInput } from "@/components/ui/number-input";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { ORDER_MIN_NOTIONAL_USD } from "@/config/trade";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import { getSpotAvailable, getSpotAvailableValue, getSpotBalance } from "@/domain/trade/balances";
import { getCloseOrderFeedbackChildren } from "@/domain/trade/close-order-feedback";
import { formatSizeForOrder, throwIfAnyResponseError } from "@/domain/trade/orders";
import {
	assertSpotSwapExecutionAllowed,
	type SpotSwapExecutionState,
	SWAP_ORDERBOOK_MAX_AGE_MS,
} from "@/domain/trade/spot-swap-execution-guard";
import {
	buildSwapQuote,
	DEFAULT_SWAP_SLIPPAGE_BPS,
	findSpotPair,
	getAvailablePairTokens,
	getMaxSwapInput,
	getStablecoinSwapFromTokens,
	getStablecoinSwapToTokens,
	getSwapSide,
} from "@/domain/trade/swap";
import { isSupportedAccountAbstraction, useDefaultDexBalances } from "@/hooks/trade/use-account-balances";
import { useFeeRates } from "@/hooks/trade/use-fee-rates";
import { useTrackedOrder } from "@/hooks/trade/use-tracked-order";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useLiveSessionToken } from "@/hooks/wallet/use-live-session-token";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { type ExchangeParams, useHyperliquid, useSubscription } from "@/lib/hyperliquid";
import { useMarketsInfo } from "@/lib/hyperliquid/hooks/useMarketsInfo";
import { deriveOrderOutcome } from "@/lib/trade/extract-order-status";
import { toBig } from "@/lib/trade/numbers";
import { orderSubmissionFeedback } from "@/lib/trade/order-submission-feedback";
import { getSpotSwapFeedback } from "@/lib/trade/spot-swap-feedback";
import {
	getGlobalModalOpening,
	type SwapMode,
	useGlobalModalOpening,
	useGlobalModalType,
	useSwapModalActions,
	useSwapModalFromToken,
	useSwapModalMode,
	useSwapModalOpen,
	useSwapModalToToken,
} from "@/stores/use-global-modal-store";
import { addOrderQueueItem, type OrderQueueItem, updateOrderQueueItem } from "@/stores/use-order-queue-store";
import { AssetDisplay } from "./asset-display";
import { TokenSelectorDropdown } from "./token-selector-dropdown";
import { TradingActionButton } from "./trading-action-button";

const DEFAULT_SWAP_SLIPPAGE_PERCENT = DEFAULT_SWAP_SLIPPAGE_BPS / 100;

type SwapWarningId = "restricted" | "insufficient" | "minimum" | "partial" | "no-pair" | "no-liquidity";

interface SwapWarningState {
	tradeRestricted: boolean;
	insufficientBalance: boolean;
	belowMinimumNotional: boolean;
	partialFill: boolean;
	noPairAvailable: boolean;
	quoteUnavailable: boolean;
}

/**
 * The swap shows one warning at a time, in one slot that every warning occupies (docs/confirmation-surfaces.md,
 * warnings never move the Swap button): the slot keeps the height of the tallest warning, so a warning appearing,
 * changing or disappearing never resizes the centred dialog.
 */
function getActiveSwapWarning(state: SwapWarningState): SwapWarningId | null {
	if (state.tradeRestricted) return "restricted";
	if (state.insufficientBalance) return "insufficient";
	if (state.belowMinimumNotional) return "minimum";
	if (state.partialFill) return "partial";
	if (state.noPairAvailable) return "no-pair";
	if (state.quoteUnavailable) return "no-liquidity";
	return null;
}

interface SwapWarningProps {
	warning: SwapWarningId;
	activeId: SwapWarningId | null;
	children: React.ReactNode;
}

function SwapWarning({ warning, activeId, children }: SwapWarningProps) {
	const active = warning === activeId;
	return (
		<div
			data-swap-warning={warning}
			data-active={active || undefined}
			aria-hidden={active ? undefined : true}
			className={cn("col-start-1 row-start-1 min-w-0", !active && "invisible")}
		>
			{children}
		</div>
	);
}

function isSubmissionSessionCurrent(
	submission: { readonly current: object | null },
	live: { readonly current: object | null },
): boolean {
	return submission.current !== null && submission.current === live.current;
}

export function SpotSwapModal() {
	const isOpen = useSwapModalOpen();
	const initialFromToken = useSwapModalFromToken() ?? DEFAULT_QUOTE_TOKEN;
	const initialToToken = useSwapModalToToken();
	const mode = useSwapModalMode();
	const { close } = useSwapModalActions();
	const opening = useGlobalModalOpening();

	function closeThisOpening() {
		if (getGlobalModalOpening() === opening) close();
	}

	if (!isOpen) return null;

	return (
		<SpotSwapModalContent
			initialFromToken={initialFromToken}
			initialToToken={initialToToken}
			mode={mode}
			opening={opening}
			onClose={closeThisOpening}
		/>
	);
}

interface Props {
	initialFromToken: string;
	initialToToken?: string;
	mode: SwapMode;
	opening: string | null;
	onClose: () => void;
}

function SpotSwapModalContent({ initialFromToken, initialToToken, mode, opening, onClose }: Props) {
	const { t } = useLingui();
	const { actionsBlocked: tradingActionsBlocked, tradeRestricted } = useGeoRestriction();
	const { formatToken } = useNumberFormat();
	const { spotMarkets } = useMarketsInfo();
	const {
		accountAbstraction,
		spotBalances,
		spotAvailableAfterMaintenance,
		spotStateStatus,
		spotStateReceivedAt,
		isDataStale,
		hasError: hasBalanceError,
	} = useDefaultDexBalances();
	const accountModeReady = isSupportedAccountAbstraction(accountAbstraction);
	const accountDataReady = accountModeReady && spotStateStatus === "success" && !isDataStale && !hasBalanceError;
	const { builderConfig, clientKey, env, sessionMode } = useHyperliquid();
	const executionSessionIdentity = `${env}:${clientKey.toLowerCase()}:${sessionMode}:${accountAbstraction ?? "unavailable"}`;
	const { isResolving, walletAddress } = useWalletSession();
	const liveSessionTokenRef = useLiveSessionToken(
		`${env}:${clientKey.toLowerCase()}:${sessionMode}:${walletAddress?.toLowerCase() ?? "no-wallet"}`,
		isResolving,
	);
	const submissionSessionRef = useRef<object | null>(null);
	const { takerRate } = useFeeRates("spot");
	const isStablecoinSwap = mode === "stablecoin";

	const [fromToken, setFromToken] = useState(initialFromToken);
	const [selectedToToken, setSelectedToToken] = useState(initialToToken ?? "");
	const [amount, setAmount] = useState("");
	const submittedOpeningRef = useRef<string | null>(null);
	const [submittedOpening, setSubmittedOpening] = useState<string | null>(null);
	const [formOpening, setFormOpening] = useState(opening);
	if (formOpening !== opening && submittedOpening === null) {
		setFormOpening(opening);
		setFromToken(initialFromToken);
		setSelectedToToken(initialToToken ?? "");
		setAmount("");
	}
	const getToTokens = useCallback(
		(token: string) =>
			isStablecoinSwap ? getStablecoinSwapToTokens(token, spotMarkets) : getAvailablePairTokens(token, spotMarkets),
		[isStablecoinSwap, spotMarkets],
	);
	const availableToTokens = useMemo(() => (fromToken ? getToTokens(fromToken) : []), [fromToken, getToTokens]);
	const toToken = availableToTokens.some((token) => token.name === selectedToToken)
		? selectedToToken
		: (availableToTokens[0]?.name ?? "");
	const availableFromTokens = useMemo(() => {
		if (isStablecoinSwap) return getStablecoinSwapFromTokens(spotMarkets);
		return toToken ? getAvailablePairTokens(toToken, spotMarkets) : [];
	}, [isStablecoinSwap, spotMarkets, toToken]);

	const getTokenBalance = useCallback(
		(token: string) => {
			if (!accountDataReady) return 0;
			const balance = getSpotBalance(spotBalances, token);
			return getSpotAvailable(balance, spotAvailableAfterMaintenance);
		},
		[accountDataReady, spotAvailableAfterMaintenance, spotBalances],
	);
	const getTokenBalanceExact = useCallback(
		(token: string) => {
			if (!accountDataReady) return "0";
			const balance = getSpotBalance(spotBalances, token);
			return getSpotAvailableValue(balance, spotAvailableAfterMaintenance);
		},
		[accountDataReady, spotAvailableAfterMaintenance, spotBalances],
	);

	const fromBalance = getTokenBalance(fromToken);
	const toBalance = getTokenBalance(toToken);
	const fromBalanceExact = getTokenBalanceExact(fromToken);

	const spotMarket = useMemo(() => {
		if (!fromToken || !toToken) return null;
		return findSpotPair(fromToken, toToken, spotMarkets);
	}, [fromToken, toToken, spotMarkets]);

	const szDecimals = spotMarket?.szDecimals ?? 2;
	const isBuying = spotMarket ? getSwapSide(fromToken, spotMarket) : false;
	const {
		data: orderbook,
		status: orderbookStatus,
		isStale: orderbookIsStale,
		lastMessageAt: orderbookReceivedAt,
	} = useSubscription("l2Book", { coin: spotMarket?.name ?? "" }, { enabled: Boolean(spotMarket?.name) });
	const orderbookAge = orderbookReceivedAt === undefined ? Number.POSITIVE_INFINITY : Date.now() - orderbookReceivedAt;
	const hasLiveOrderbook =
		orderbookStatus === "active" &&
		!orderbookIsStale &&
		orderbook?.coin === spotMarket?.name &&
		orderbookAge >= 0 &&
		orderbookAge <= SWAP_ORDERBOOK_MAX_AGE_MS;
	const liveOrderbook = hasLiveOrderbook ? orderbook : undefined;
	const quote = useMemo(
		() =>
			buildSwapQuote({
				amount,
				isBuying,
				bids: liveOrderbook?.levels[0],
				asks: liveOrderbook?.levels[1],
				referencePrice: spotMarket?.markPx,
				assetId: spotMarket?.assetId ?? -1,
				szDecimals,
				slippageBps: DEFAULT_SWAP_SLIPPAGE_BPS,
				takerFeeRate: takerRate,
				builderFeeTenthsBps: builderConfig?.f ?? 0,
				isStablePair: spotMarket?.isStablePair ?? false,
			}),
		[
			amount,
			builderConfig?.f,
			isBuying,
			liveOrderbook?.levels,
			spotMarket?.assetId,
			spotMarket?.markPx,
			spotMarket?.isStablePair,
			szDecimals,
			takerRate,
		],
	);
	const expectedOrder = useMemo(() => {
		if (!spotMarket || !quote) return undefined;
		return {
			a: spotMarket.assetId,
			b: isBuying,
			p: quote.limitPrice,
			s: formatSizeForOrder(quote.orderSize, szDecimals),
			r: false,
			t: { limit: { tif: "FrontendMarket" as const } },
		};
	}, [isBuying, quote, spotMarket, szDecimals]);
	const requiredInput = quote?.maxInput ?? amount;
	const executionStateRef = useRef<SpotSwapExecutionState>({
		active: true,
		accountDataReady,
		tradeRestricted,
		tradingActionsBlocked,
		assetId: spotMarket?.assetId,
		marketName: spotMarket?.name,
		bookCoin: orderbook?.coin,
		bookStatus: orderbookStatus,
		bookIsStale: orderbookIsStale,
		bookReceivedAt: orderbookReceivedAt,
		balanceReceivedAt: spotStateReceivedAt,
		currentBalance: fromBalanceExact,
		requiredInput,
		expectedOrder,
	});
	const executionSessionIdentityRef = useRef<string | null>(null);
	executionStateRef.current = {
		active: true,
		accountDataReady,
		tradeRestricted,
		tradingActionsBlocked,
		assetId: spotMarket?.assetId,
		marketName: spotMarket?.name,
		bookCoin: orderbook?.coin,
		bookStatus: orderbookStatus,
		bookIsStale: orderbookIsStale,
		bookReceivedAt: orderbookReceivedAt,
		balanceReceivedAt: spotStateReceivedAt,
		currentBalance: fromBalanceExact,
		requiredInput,
		expectedOrder,
	};
	useLayoutEffect(() => {
		executionSessionIdentityRef.current = executionSessionIdentity;
		executionStateRef.current.active = true;
		return () => {
			if (executionSessionIdentityRef.current === executionSessionIdentity) {
				executionSessionIdentityRef.current = null;
			}
			executionStateRef.current.active = false;
		};
	}, [executionSessionIdentity]);
	const mountedRef = useRef(false);
	useLayoutEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);
	const executionGuard = useCallback(
		(params: ExchangeParams<"order">) => {
			if (!isSubmissionSessionCurrent(submissionSessionRef, liveSessionTokenRef)) {
				throw new ExchangeRequestInvalidatedError();
			}
			assertSpotSwapExecutionAllowed(params, executionStateRef.current);
		},
		[liveSessionTokenRef],
	);
	const { submitOrder, isPending: isSubmitting } = useTrackedOrder({ executionGuard });
	const hasPositiveAmount = toBig(amount)?.gt(0) ?? false;
	const estimatedReceive = quote?.estimatedReceive ?? "0";
	const fromTokenInfo =
		availableFromTokens.find((token) => token.name === fromToken) ??
		spotMarket?.tokensInfo.find((token) => token.name === fromToken);
	const toTokenInfo =
		availableToTokens.find((token) => token.name === toToken) ??
		spotMarket?.tokensInfo.find((token) => token.name === toToken);

	function handleFlip() {
		const newFrom = toToken;
		const newTo = fromToken;
		setFromToken(newFrom);
		setSelectedToToken(newTo);
		setAmount("");
	}

	function handleFromTokenChange(token: string) {
		setFromToken(token);
		setAmount("");

		const pairs = getToTokens(token);
		if (!pairs.some((p) => p.name === toToken)) {
			setSelectedToToken(pairs[0]?.name ?? "");
		}
	}

	function handleToTokenChange(token: string) {
		setSelectedToToken(token);
	}

	function handleMaxClick() {
		setAmount(getMaxSwapInput(fromBalanceExact, isBuying, DEFAULT_SWAP_SLIPPAGE_BPS, fromTokenInfo?.szDecimals ?? 6));
	}

	function handleAmountChange(value: string) {
		setAmount(value);
	}

	function handleOpenChange(open: boolean) {
		if (!open && submittedOpeningRef.current === null) onClose();
	}

	async function handleSubmit() {
		if (tradingActionsBlocked || !isOpen || !accountDataReady || !spotMarket || !quote || !expectedOrder) return;
		if (isSubmitting || submittedOpeningRef.current !== null) return;
		const submissionIdentity = executionSessionIdentityRef.current;
		const submissionSession = liveSessionTokenRef.current;
		if (submissionIdentity !== executionSessionIdentity || !submissionSession) return;
		const queueId = addOrderQueueItem({
			owner: clientKey,
			env,
			operation: "spot-swap",
			market: `${fromToken} → ${toToken}`,
			side: isBuying ? "buy" : "sell",
			size: expectedOrder.s,
			orderType: "market",
			status: "pending",
			children: [{ assetId: expectedOrder.a, market: spotMarket.pairName, size: expectedOrder.s, status: "pending" }],
		});

		submittedOpeningRef.current = opening;
		submissionSessionRef.current = submissionSession;
		setSubmittedOpening(opening);

		try {
			const submission = await submitOrder(
				{ orders: [expectedOrder], grouping: "na" },
				{ queueId, riskContext: { marketKind: "spot" } },
			);
			if (submission.state === "blocked") {
				updateOrderQueueItem(queueId, { status: "failed", error: orderSubmissionFeedback("blocked-order") });
			} else if (submission.state === "reconciling") {
				updateOrderQueueItem(queueId, { status: "confirming" });
			} else {
				throwIfAnyResponseError(submission.result.response?.data?.statuses);
				const children = getCloseOrderFeedbackChildren(
					[{ assetId: expectedOrder.a, market: spotMarket.pairName, size: expectedOrder.s }],
					submission.result,
				);
				const child = children[0];
				let status: OrderQueueItem["status"] = "unconfirmed";
				if (child?.status === "filled" || child?.status === "accepted") {
					status = "success";
				} else if (child?.status === "partial") {
					status = "partial";
				} else if (child?.status === "rejected") {
					status = "failed";
				}
				updateOrderQueueItem(queueId, {
					status,
					outcome: deriveOrderOutcome(submission.result.response?.data?.statuses ?? []),
					children,
					error: child?.error,
				});
			}
		} catch (err) {
			updateOrderQueueItem(queueId, { status: "failed", error: getSpotSwapFeedback(err) });
		} finally {
			if (submissionSessionRef.current === submissionSession) submissionSessionRef.current = null;
			if (mountedRef.current) {
				onClose();
				submittedOpeningRef.current = null;
				setSubmittedOpening(null);
			}
		}
	}

	const insufficientBalance = accountDataReady && (toBig(requiredInput)?.gt(fromBalanceExact) ?? false);
	const noPairAvailable = fromToken && toToken && !spotMarket;
	const quoteUnavailable = hasPositiveAmount && Boolean(spotMarket) && Boolean(liveOrderbook) && !quote;
	const belowMinimumNotional = Boolean(quote?.isBelowMinimumNotional);
	const partialFill = Boolean(quote?.isPartial);
	const activeWarning = getActiveSwapWarning({
		tradeRestricted,
		insufficientBalance,
		belowMinimumNotional,
		partialFill,
		noPairAvailable: Boolean(noPairAvailable),
		quoteUnavailable,
	});
	const canSubmit =
		!tradingActionsBlocked &&
		accountDataReady &&
		hasPositiveAmount &&
		!insufficientBalance &&
		!belowMinimumNotional &&
		Boolean(spotMarket) &&
		Boolean(quote);
	const isDisabled = !accountDataReady || isSubmitting || submittedOpening !== null;
	const isOpen = useGlobalModalType() === "swap";
	const token = fromTokenInfo?.displayName ?? fromToken;
	const amountContextLabel = token ? t`Amount (${token})` : t`Amount`;

	return (
		<Modal open={isOpen && submittedOpening === null} onOpenChange={handleOpenChange}>
			<ModalPopup size={isStablecoinSwap ? "md" : "sm"} closeLabel={t`Close`}>
				<ModalHeader
					divider={!isStablecoinSwap}
					className={isStablecoinSwap ? "items-center ps-14 pe-14 py-5 text-center" : undefined}
				>
					<ModalTitle className={isStablecoinSwap ? "text-lg" : undefined}>
						{isStablecoinSwap ? <Trans>Swap Stablecoins</Trans> : <Trans>Swap</Trans>}
					</ModalTitle>
					<ModalDescription className={isStablecoinSwap ? "sr-only" : undefined}>
						{spotMarket ? (
							<Trans>Trade via {spotMarket.pairName} spot market</Trans>
						) : (
							<Trans>Select tokens to swap</Trans>
						)}
					</ModalDescription>
				</ModalHeader>

				<ModalContent className="space-y-3">
					<div className="relative">
						<div className="space-y-1">
							<TokenPanel
								label={isStablecoinSwap ? t`Sell` : t`From`}
								inputAmountLabel={amountContextLabel}
								balance={fromBalance}
								balanceToken={token}
								balanceLabel={isStablecoinSwap ? t`Max` : t`Available`}
								amount={amount}
								onAmountChange={handleAmountChange}
								onMaxClick={handleMaxClick}
								disabled={isDisabled}
								hasError={insufficientBalance}
								editable
								tokenSelector={
									<TokenSelectorDropdown
										tokens={availableFromTokens}
										selectedToken={fromToken}
										onSelect={handleFromTokenChange}
										getBalance={getTokenBalance}
										disabled={isDisabled}
									/>
								}
							/>

							{!isStablecoinSwap && (
								<div className="relative h-0 flex items-center justify-center z-10">
									<Button
										variant="outline"
										intent="neutral"
										size="sm"
										onClick={handleFlip}
										disabled={isDisabled}
										className="size-8 rounded-full bg-background border-stroke-weak hover:border-stroke-action hover:bg-fill-hover transition-colors"
										aria-label={t`Swap direction`}
									>
										<ArrowsDownUpIcon className="size-3.5" />
									</Button>
								</div>
							)}

							<TokenPanel
								label={isStablecoinSwap ? t`Buy` : t`To`}
								balance={toBalance}
								balanceToken={toTokenInfo?.displayName ?? toToken}
								balanceLabel={t`Available`}
								showBalance={!isStablecoinSwap}
								amount={quote ? `~${formatToken(estimatedReceive, 6)}` : ""}
								disabled
								editable={false}
								tokenSelector={
									<TokenSelectorDropdown
										tokens={availableToTokens}
										selectedToken={toToken}
										onSelect={handleToTokenChange}
										getBalance={getTokenBalance}
										disabled={isDisabled}
									/>
								}
							/>
						</div>
					</div>

					{isStablecoinSwap ? (
						<>
							<div className="py-2.5 space-y-2">
								<div className="flex items-center justify-between gap-3 text-xs text-fg-muted">
									<span>
										<Trans>You will approximately receive</Trans>
									</span>
									<span className="shrink-0 tabular-nums text-fg">
										{formatToken(estimatedReceive, 6)} <AssetDisplay coin={toToken} isToken hideIcon />
									</span>
								</div>
								<div className="h-px bg-stroke-weak/30" />
								<div className="flex items-center justify-between gap-3 text-xs text-fg-muted">
									<span>
										<Trans>Estimated fee</Trans>
									</span>
									<span className="shrink-0 tabular-nums text-fg">
										{formatToken(quote?.feeAmount ?? "0", 6)} <AssetDisplay coin={toToken} isToken hideIcon />
									</span>
								</div>
							</div>
							<p className="border-t border-stroke-weak/35 pt-3 text-3xs leading-relaxed text-fg-muted">
								<Trans>
									Execution is not guaranteed due to order book slippage. If slippage exceeds{" "}
									{DEFAULT_SWAP_SLIPPAGE_PERCENT}
									%, the swap may be partially filled.
								</Trans>
							</p>
						</>
					) : (
						<div className="py-2.5 space-y-2">
							<div className="flex items-center justify-between text-xs text-fg-muted">
								<span>
									<Trans>Rate</Trans>
								</span>
								<span className="tabular-nums text-fg">
									{quote ? (
										<>
											1 <AssetDisplay coin={fromToken} isToken hideIcon /> ≈ {formatToken(quote.rate, 6)}{" "}
											<AssetDisplay coin={toToken} isToken hideIcon />
										</>
									) : (
										"-"
									)}
								</span>
							</div>
							<div className="h-px bg-stroke-weak/30" />
							<div className="flex items-center justify-between text-xs text-fg-muted">
								<span>
									<Trans>Slippage tolerance</Trans>
								</span>
								<span className="tabular-nums text-fg">{DEFAULT_SWAP_SLIPPAGE_PERCENT}%</span>
							</div>
						</div>
					)}

					<div data-swap-warning-slot className="grid">
						<SwapWarning warning="restricted" activeId={activeWarning}>
							<div className="flex items-start gap-2 rounded-16 border border-stroke-warning-weak bg-warning-soft p-2.5">
								<WarningIcon className="mt-0.5 size-3.5 shrink-0 text-icon-warning" />
								<p className="text-xs text-warning">{t(TRADE_PANEL_LABELS.regionRestricted)}</p>
							</div>
						</SwapWarning>

						<SwapWarning warning="insufficient" activeId={activeWarning}>
							<div className="flex items-start gap-2 p-2.5 bg-warning-soft border border-stroke-warning-weak rounded-8">
								<WarningIcon className="size-3.5 text-warning shrink-0 mt-0.5" />
								<p className="text-xs text-warning">
									<Trans>
										Insufficient <AssetDisplay coin={fromToken} isToken hideIcon /> balance
									</Trans>
								</p>
							</div>
						</SwapWarning>

						<SwapWarning warning="minimum" activeId={activeWarning}>
							<div className="flex items-start gap-2 rounded-8 border border-stroke-warning-weak bg-warning-soft p-2.5">
								<WarningIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
								<p className="text-xs text-warning">
									<Trans>Minimum order value is {ORDER_MIN_NOTIONAL_USD} USDC after size rounding.</Trans>
								</p>
							</div>
						</SwapWarning>

						<SwapWarning warning="partial" activeId={activeWarning}>
							<div className="flex items-start gap-2 rounded-8 border border-stroke-warning-weak bg-warning-soft p-2.5">
								<WarningIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
								<p className="text-xs text-warning">
									<Trans>Available order book liquidity can only fill part of this swap.</Trans>
								</p>
							</div>
						</SwapWarning>

						<SwapWarning warning="no-pair" activeId={activeWarning}>
							<div className="flex items-start gap-2 p-2.5 bg-warning-soft border border-stroke-warning-weak rounded-8">
								<WarningIcon className="size-3.5 text-warning shrink-0 mt-0.5" />
								<p className="text-xs text-warning">
									<Trans>
										No trading pair available for <AssetDisplay coin={fromToken} isToken hideIcon />/
										<AssetDisplay coin={toToken} isToken hideIcon />
									</Trans>
								</p>
							</div>
						</SwapWarning>

						<SwapWarning warning="no-liquidity" activeId={activeWarning}>
							<div className="flex items-start gap-2 rounded-8 border border-stroke-warning-weak bg-warning-soft p-2.5">
								<WarningIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
								<p className="text-xs text-warning">
									<Trans>No liquidity was available within the {DEFAULT_SWAP_SLIPPAGE_PERCENT}% slippage limit.</Trans>
								</p>
							</div>
						</SwapWarning>
					</div>

					<TradingActionButton
						onClick={handleSubmit}
						disabled={!isOpen || !canSubmit || isSubmitting || submittedOpening !== null}
						className="w-full"
					>
						<Trans>Swap</Trans>
					</TradingActionButton>
				</ModalContent>
			</ModalPopup>
		</Modal>
	);
}

interface TokenPanelProps {
	label: string;
	inputAmountLabel?: string;
	balance: number;
	balanceToken: string;
	balanceLabel: string;
	amount: string;
	onAmountChange?: (value: string) => void;
	onMaxClick?: () => void;
	disabled?: boolean;
	hasError?: boolean;
	showBalance?: boolean;
	editable: boolean;
	tokenSelector: React.ReactNode;
}

function TokenPanel({
	label,
	inputAmountLabel,
	balance,
	balanceToken,
	balanceLabel,
	amount,
	onAmountChange,
	onMaxClick,
	disabled,
	hasError,
	showBalance = true,
	editable,
	tokenSelector,
}: TokenPanelProps) {
	const inputId = useId();
	const labelId = useId();
	const amountContextId = useId();

	return (
		<div
			className={cn(
				"rounded-16 border p-3 space-y-2 transition-colors",
				hasError ? "border-stroke-warning-weak bg-warning-soft" : "border-stroke-weak",
			)}
		>
			<div className="flex items-center justify-between">
				{editable ? (
					<label id={labelId} htmlFor={inputId} className={labelTypographyClass}>
						{label}
					</label>
				) : (
					<span className={labelTypographyClass}>{label}</span>
				)}
				<TokenBalance
					show={showBalance}
					editable={editable}
					label={balanceLabel}
					balance={balance}
					balanceToken={balanceToken}
					onMaxClick={onMaxClick}
					disabled={disabled}
				/>
			</div>

			<div className="flex items-center gap-2">
				<div className="shrink-0">{tokenSelector}</div>
				<div className="flex-1 min-w-0">
					{editable ? (
						<>
							{inputAmountLabel ? (
								<span id={amountContextId} className="sr-only">
									{inputAmountLabel}
								</span>
							) : null}
							<NumberInput
								id={inputId}
								aria-labelledby={inputAmountLabel ? `${labelId} ${amountContextId}` : labelId}
								placeholder="0.00"
								mobileSafe
								value={amount}
								onChange={(e) => onAmountChange?.(e.target.value)}
								className={cn(
									"w-full tabular-nums",
									hasError && "border-stroke-warning-weak text-warning focus:border-stroke-warning-strong",
								)}
								disabled={disabled}
							/>
						</>
					) : (
						<div className="flex h-7 items-center justify-end text-xs tabular-nums text-fg-muted">
							{amount || "0.00"}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

function TokenBalance({
	show,
	editable,
	label,
	balance,
	balanceToken,
	onMaxClick,
	disabled,
}: {
	show: boolean;
	editable: boolean;
	label: string;
	balance: number;
	balanceToken: string;
	onMaxClick?: () => void;
	disabled?: boolean;
}) {
	const { formatToken } = useNumberFormat();
	if (!show) return null;

	const formattedBalance = formatToken(balance, { decimals: 4, symbol: balanceToken });
	if (!editable) {
		return <span className="text-3xs text-fg-muted tabular-nums leading-none">{`${label}: ${formattedBalance}`}</span>;
	}

	return (
		<button
			type="button"
			onClick={onMaxClick}
			disabled={disabled}
			className="text-3xs text-fg-muted tabular-nums leading-none hover:text-fg transition-colors disabled:pointer-events-none"
		>
			{label}:{" "}
			<span className="underline decoration-dashed underline-offset-2 decoration-fg-muted/50">{formattedBalance}</span>
		</button>
	);
}

import { useLingui } from "@lingui/react/macro";
import { useConnectionWalletClient } from "@sairn/hl-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentDraftSlot } from "@/components/agents/order-draft/agent-draft-slot";
import { ButtonLoading } from "@/components/brand/button-loading";
import { depositModalIntentProps } from "@/components/trade/components/deposit-modal-intent";
import { LazyDialogErrorBoundary } from "@/components/ui/lazy-dialog-boundary";
import { LazyDialogHost } from "@/components/ui/lazy-dialog-host";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { APPROVAL_ERROR_DISMISS_MS } from "@/config/time";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import { getPositionDex } from "@/domain/market";
import { getBuilderPerpSwapTargetToken } from "@/domain/trade/collateral-acquisition";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import {
	type ForcedOrderSubmit,
	getForcedReviewWorstPrice,
	getReviewedMarginSettings,
} from "@/domain/trade/forced-order-review";
import { isLiveMarkPriceReady } from "@/domain/trade/market-price";
import {
	assertEntryOrderExecutionAllowed,
	assertEntryTwapExecutionAllowed,
	type EntryOrderExecutionState,
} from "@/domain/trade/order/entry-execution-guard";
import {
	getOrderEntryLimitPx,
	getOrderEntryMarginNotionalForSize,
	getOrderEntryQuoteCostForSize,
	getOrderEntryValueForSize,
} from "@/domain/trade/order/entry-limit-price";
import {
	canEstimateProspectiveLiquidationDraft,
	estimateProspectiveLiquidation,
} from "@/domain/trade/order/liquidation";
import { getOrderMetrics } from "@/domain/trade/order/metrics";
import { getOrderPrice } from "@/domain/trade/order/price";
import type { OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { buildOrderFeeQuote, resolveEstimatedProtocolRate } from "@/domain/trade/order-fee-quote";
import { isOrderSizeValidationError } from "@/domain/trade/order-size-validation";
import { resolveScaleSkewNumber } from "@/domain/trade/orders";
import { getTpSlPriceErrors } from "@/domain/trade/tpsl-price-validation";
import {
	getTwapTriggerDirection,
	parseTwapPriceInput,
	resolveTwapDurationState,
	resolveTwapPriceStates,
} from "@/domain/trade/twap-details";
import {
	type SelectableAccountAbstraction,
	useAccountAbstractionControl,
} from "@/hooks/trade/use-account-abstraction-control";
import { useBookPriceSelection } from "@/hooks/trade/use-book-price-selection";
import { useBookSizeModeRequest } from "@/hooks/trade/use-book-size-mode-request";
import { useBuilderFeeTenthsBps } from "@/hooks/trade/use-builder-fee-config";
import { useDepositAvailability } from "@/hooks/trade/use-deposit-availability";
import { useMarketFeeRates } from "@/hooks/trade/use-fee-rates";
import { useMarketSlippageEstimate } from "@/hooks/trade/use-market-slippage-estimate";
import { useOrderConfirmation } from "@/hooks/trade/use-order-confirmation";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { type OrderSubmitDraftInput, useOrderSubmit } from "@/hooks/trade/use-order-submit";
import { useProspectiveCrossMarginAccount } from "@/hooks/trade/use-prospective-cross-margin-account";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useLingeringValue } from "@/hooks/use-lingering-value";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { type AgentDraftAutoOpenInput, prepareAgentDraftOrder } from "@/lib/agents/order-draft-bridge";
import { formatTransferError } from "@/lib/errors/format";
import { useNumberFormat } from "@/lib/format";
import {
	getMarketCapabilities,
	useMarketsInfo,
	useSelectedMarketInfo,
	useTradingAuthorization,
	useTradingStatus,
	useUserPositions,
} from "@/lib/hyperliquid";
import { createRetryableLazyComponent } from "@/lib/lazy";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { toBig, toNumber, toNumberOrZero } from "@/lib/trade/numbers";
import {
	canUseTpSl as canUseTpSlForOrder,
	isScaleOrderType,
	isStopOrderType,
	isTakeProfitOrderType,
	isTriggerOrderType,
	isTwapOrderType,
	usesLimitPrice as usesLimitPriceForOrder,
} from "@/lib/trade/order-types";
import { getOrderValidationPresentation, isInlineTpSlValidationError } from "@/lib/trade/order-validation-presentation";
import { AGENT_ONLY_OWNER_APPROVAL_MESSAGE } from "@/lib/trade/owner-approval-message";
import { getTpSlCollateralSymbol } from "@/lib/trade/tpsl";
import type { ActiveModal } from "@/lib/trade/types";
import { useButtonContent } from "@/lib/trade/use-button-content";
import { perpInput, spotInput, useOrderValidation } from "@/lib/trade/use-order-validation";
import {
	useDepositModalActions,
	useEstablishConnectionModalActions,
	useSwapModalActions,
} from "@/stores/use-global-modal-store";
import { useMarketOrderSlippageBps, useMarketOrderSlippagePercent } from "@/stores/use-global-settings-store";
import {
	getOrderFormAgentSource,
	useLimitPrice,
	useOrderEntryActions,
	useOrderSide,
	useOrderSize,
	useOrderType,
	useReduceOnly,
	useScaleEnd,
	useScaleLevels,
	useScaleSkew,
	useScaleStart,
	useSizeMode,
	useSlPrice,
	useTif,
	useTpPrice,
	useTpSlEnabled,
	useTpSlReturnInvalid,
	useTriggerPrice,
	useTwapAdvancedEnabled,
	useTwapDurationDraft,
	useTwapMinutes,
	useTwapRandomize,
	useTwapStopPrice,
	useTwapTriggerPrice,
} from "@/stores/use-order-entry-store";
import {
	AccountModeModal,
	LeverageModal,
	MarginModeModal,
	MaxSlippageModal,
	warmTradeSettingsModals,
} from "./lazy-trade-settings-modals";
import { OrderConfirmationModal } from "./order-confirmation-modal";
import { OrderSummary } from "./order-summary";
import { ScaleOrderSummary } from "./scale-order-summary";
import { TradeCtaView } from "./trade-cta-view";
import { TradeFormFields } from "./trade-form-fields";
import { TradeHeader } from "./trade-header";
import { TradePanelBodyView } from "./trade-panel-body-view";
import { TradePanelFooterView } from "./trade-panel-footer-view";
import { TwapOrderSummary } from "./twap-order-summary";

const ORDER_CONFIRMATION_EXIT_MS = 250;

const WalletModal = createRetryableLazyComponent(() => import("../components/wallet-modal"), "WalletModal");

function warmDesktopTradeSettingsModals() {
	warmTradeSettingsModals("desktop");
}

export function TradePanel() {
	const { t } = useLingui();
	const { address, isConnected, hasWalletAccess, isResolving, sessionMode } = useWalletSession();
	const { data: connectionWalletClient } = useConnectionWalletClient();
	const depositAvailability = useDepositAvailability();

	const { data: market } = useSelectedMarketInfo();
	const { spotMarkets, isLoading: isMarketCatalogLoading, error: marketCatalogError } = useMarketsInfo();
	const crossMarginSnapshot = useProspectiveCrossMarginAccount(market);

	const userPositions = useUserPositions();

	const geoRestriction = useGeoRestriction();
	const tradeActionsBlocked = geoRestriction.actionsBlocked;
	const tradeRestricted = geoRestriction.tradeRestricted;

	const slippageBps = useMarketOrderSlippageBps();
	const slippagePercent = useMarketOrderSlippagePercent();
	const side = useOrderSide();
	const markPx = toNumberOrZero(market?.markPx);
	const executionReferencePx = toNumber(market?.midPx) ?? markPx;
	const markPriceStatus = market?.markPriceStatus ?? "loading";
	const sizeMode = useSizeMode();
	const sizeInput = useOrderSize();

	const orderType = useOrderType();
	const limitPriceInput = useLimitPrice();
	const scaleStartPriceInput = useScaleStart();
	const scaleEndPriceInput = useScaleEnd();
	const scaleLevelsNum = useScaleLevels();
	const scaleSkewInput = useScaleSkew();
	const numberFormat = useNumberFormat();
	const { formatDecimalString } = numberFormat;
	const position = market?.name ? userPositions.getPosition(market.name, getPositionDex(market)) : null;
	const positionSize = toNumberOrZero(position?.szi);
	const positionSnapshotReady = !userPositions.isLoading && !userPositions.hasError && !userPositions.isStale;
	const validatedPositionSize = positionSnapshotReady ? (position?.szi ?? "0") : null;
	const reduceOnlyChecked = useReduceOnly();
	const capabilities = getMarketCapabilities(market);
	const reduceOnly = capabilities.hasReduceOnly && reduceOnlyChecked;
	const entryPriceInput = {
		orderType,
		assetId: typeof market?.assetId === "number" ? market.assetId : null,
		szDecimals: market?.szDecimals ?? 0,
		limitPriceInput,
		scaleStartPriceInput,
		scaleEndPriceInput,
		scaleLevelsNum,
		scaleSkewInput,
	};
	const orderEntryData = useOrderEntryData({
		market,
		side,
		markPx,
		sizeMode,
		sizeInput,
		limitPx: getOrderEntryLimitPx(entryPriceInput),
		orderValueForSize: (size: string) => getOrderEntryValueForSize(entryPriceInput, size),
		quoteCostForSize: isScaleOrderType(orderType)
			? (size: string) => getOrderEntryQuoteCostForSize(entryPriceInput, size)
			: undefined,
		marginNotionalForSize: (size: string) => getOrderEntryMarginNotionalForSize(entryPriceInput, size, side, markPx),
		reduceOnly,
		positionSnapshot: {
			ready: positionSnapshotReady,
			receivedAt: userPositions.receivedAt,
			signedSize: validatedPositionSize ?? undefined,
		},
		marketOrderSizing: orderType === "market" ? { referencePx: executionReferencePx, slippageBps } : null,
	});
	const {
		accountAbstraction,
		availabilityStatus,
		availabilityReceivedAt,
		availabilityMaxAgeMs,
		executionAvailability,
		liveMarginSettings,
		isSpotMarket,
		baseToken,
		quoteToken,
		spotBalance,
		availableBalance,
		isAvailabilityBlocked,
		isAvailabilityLoading,
		isAvailabilityStale,
		hasAvailabilityError,
		isAwaitingFirstDeposit,
		requiresAvailableBalance,
		isOpenInterestCapped,
		maxSize,
		exceedsMaxSize,
		spotBuyQuoteCost,
		sizeValue,
		sizeForOrder,
		quoteAmountLimit,
		exceedsQuoteAmount,
		orderValue,
		sideLabels,
		perpActionLabel,
		applySizePercent,
		beginSizePercentGesture,
		endSizePercentGesture,
		toggleSizeDenomination,
		leverage,
		leverageInteractionIdentity,
		marginMode,
		hasPosition,
		positionStateReady,
		currentLeverage,
		pendingLeverage,
		committedLeverage,
		hasAccountLeverageSettings,
		maxLeverage,
		setPendingLeverage,
		resetPendingLeverage,
		applyMarginAndLeverage,
		isLeverageUpdating,
		isSwitchingMode,
		allowsIsolatedMarginRemoval,
	} = orderEntryData;
	const slippageEstimate = useMarketSlippageEstimate(market?.name, side, sizeValue, orderType === "market");

	const orderExecutionStateRef = useRef<EntryOrderExecutionState>({
		active: true,
		assetId: market?.assetId,
		szDecimals: market?.szDecimals,
		availabilityStatus,
		availabilityReceivedAt,
		availabilityMaxAgeMs,
		availability: executionAvailability,
		positionStateReady: positionSnapshotReady,
		positionReceivedAt: userPositions.receivedAt,
		positionSignedSize: validatedPositionSize ?? undefined,
		markPriceStatus,
		markPx: market?.markPx,
		markPriceReceivedAt: market?.markPriceReceivedAt,
		executionReferencePx: market?.midPx ?? market?.markPx,
		executionPriceReceivedAt: market?.midPx !== undefined ? market.midPriceReceivedAt : market?.markPriceReceivedAt,
		slippageBps,
		openInterestCapped: isOpenInterestCapped,
	});
	orderExecutionStateRef.current = {
		active: true,
		assetId: market?.assetId,
		szDecimals: market?.szDecimals,
		availabilityStatus,
		availabilityReceivedAt,
		availabilityMaxAgeMs,
		availability: executionAvailability,
		positionStateReady: positionSnapshotReady,
		positionReceivedAt: userPositions.receivedAt,
		positionSignedSize: validatedPositionSize ?? undefined,
		markPriceStatus,
		markPx: market?.markPx,
		markPriceReceivedAt: market?.markPriceReceivedAt,
		executionReferencePx: market?.midPx ?? market?.markPx,
		executionPriceReceivedAt: market?.midPx !== undefined ? market.midPriceReceivedAt : market?.markPriceReceivedAt,
		slippageBps,
		openInterestCapped: isOpenInterestCapped,
	};
	const liveMarginSettingsRef = useRef(liveMarginSettings);
	liveMarginSettingsRef.current = liveMarginSettings;
	const executionGuard = useCallback(
		(params: Parameters<typeof assertEntryOrderExecutionAllowed>[0]) =>
			assertEntryOrderExecutionAllowed(params, orderExecutionStateRef.current),
		[],
	);
	const twapExecutionGuard = useCallback(
		(params: Parameters<typeof assertEntryTwapExecutionAllowed>[0]) =>
			assertEntryTwapExecutionAllowed(params, orderExecutionStateRef.current),
		[],
	);
	function getLivePositionSize(assetId: number) {
		const state = orderExecutionStateRef.current;
		return state.assetId === assetId && state.positionStateReady ? state.positionSignedSize : undefined;
	}
	const {
		captureDraftResetToken,
		isDraftResetTokenCurrent,
		handleSubmit: submitOrder,
		getSessionIdentity,
		isSubmitting,
	} = useOrderSubmit({
		executionGuard,
		twapExecutionGuard,
		getPositionSize: getLivePositionSize,
		getMarginSettings: () => liveMarginSettingsRef.current,
	});
	const accountModeControl = useAccountAbstractionControl(accountAbstraction);

	useEffect(() => {
		orderExecutionStateRef.current.active = true;
		return () => {
			orderExecutionStateRef.current.active = false;
		};
	}, []);

	const { takerRate, makerRate } = useMarketFeeRates(market);
	const builderFeeTenthsBps = useBuilderFeeTenthsBps();
	const triggerPriceInput = useTriggerPrice();
	const twapMinutesNum = useTwapMinutes();
	const twapDurationDraft = useTwapDurationDraft();
	const twapRandomize = useTwapRandomize();
	const twapAdvancedEnabled = useTwapAdvancedEnabled();
	const twapTriggerPriceInput = useTwapTriggerPrice();
	const twapStopPriceInput = useTwapStopPrice();
	const tpSlEnabled = useTpSlEnabled();
	const tpSlReturnInvalid = useTpSlReturnInvalid();
	const tpPriceInput = useTpPrice();
	const slPriceInput = useSlPrice();
	const tif = useTif();

	const stopOrder = isStopOrderType(orderType);
	const takeProfitOrder = isTakeProfitOrderType(orderType);
	const triggerOrder = isTriggerOrderType(orderType);
	const twapOrder = isTwapOrderType(orderType);
	const requiresBuilderFee = !twapOrder;
	const { isReady, isSignerReady, isSignerLoading, isBuilderFeeLoading, signerMode } = useTradingStatus();
	const isTradingAuthorized = requiresBuilderFee ? isReady : isSignerReady;
	const isWalletLoading = isConnected && signerMode === "owner" && isSignerLoading;
	const { authorize, status: registerStatus } = useTradingAuthorization({ requiresBuilderFee });
	const twapPriceFormat = { assetId: market?.assetId, szDecimals: market?.szDecimals ?? 0 };
	const { trigger: twapTriggerPriceState, stop: twapStopPriceState } = resolveTwapPriceStates(
		twapAdvancedEnabled,
		twapTriggerPriceInput,
		twapStopPriceInput,
		twapPriceFormat,
	);
	const twapTriggerPx = twapTriggerPriceState.price;
	const twapStopPx = twapStopPriceState.price;
	const twapTriggerPriceNum = toNumber(twapTriggerPx);
	const twapTriggerDirection = twapOrder && twapTriggerPx ? getTwapTriggerDirection(twapTriggerPx, markPx) : null;
	const twapStopPriceNum = toNumber(twapStopPx);
	const twapDurationState = resolveTwapDurationState(twapMinutesNum, twapDurationDraft);
	const requiresLiveMarkPrice = orderType === "market" || triggerOrder || twapOrder;
	const scaleOrder = isScaleOrderType(orderType);
	const usesLimitPrice = usesLimitPriceForOrder(orderType);
	const canUseTpSl = canUseTpSlForOrder(orderType);

	const { setSide, setOrderType } = useOrderEntryActions();

	const [approvalError, setApprovalError] = useState<{ cause: unknown } | null>(null);
	const [activeModal, setActiveModal] = useState<ActiveModal>(null);
	function handleAccountModeModalOpenChange(open: boolean) {
		setActiveModal(open ? "accountMode" : null);
	}
	function handleMaxSlippageModalOpenChange(open: boolean) {
		setActiveModal(open ? "maxSlippage" : null);
	}
	function handleWalletModalOpenChange(open: boolean) {
		setActiveModal(open ? "wallet" : null);
	}
	const sizeInteractionRef = useRef(false);
	function handleSizeInteractionChange(active: boolean) {
		sizeInteractionRef.current = active;
		if (active) beginSizePercentGesture();
		else endSizePercentGesture();
	}

	const { open: openDepositModal } = useDepositModalActions();
	const { open: openEstablishConnectionModal } = useEstablishConnectionModalActions();
	const { open: openSwapModal } = useSwapModalActions();

	const swapTargetToken =
		isMarketCatalogLoading || marketCatalogError ? null : getBuilderPerpSwapTargetToken(market, spotMarkets);

	useBookPriceSelection(market?.name, market?.assetId, market?.szDecimals);
	useBookSizeModeRequest(market?.name, sizeMode, toggleSizeDenomination);

	useEffect(() => {
		if (isSpotMarket && triggerOrder) {
			setOrderType("market");
		}
	}, [isSpotMarket, triggerOrder, setOrderType]);

	const tpPriceNum = toNumber(tpPriceInput);
	const slPriceNum = toNumber(slPriceInput);
	const triggerPriceNum = toNumber(triggerPriceInput);
	const scaleStartPriceNum = toNumber(scaleStartPriceInput);
	const scaleEndPriceNum = toNumber(scaleEndPriceInput);
	const scaleSkewNum = resolveScaleSkewNumber(scaleSkewInput);

	const price = getOrderPrice(
		orderType,
		executionReferencePx,
		limitPriceInput,
		triggerPriceInput,
		scaleStartPriceInput,
		scaleEndPriceInput,
	);

	const feeRate = resolveEstimatedProtocolRate({ orderType, tif, takerRate, makerRate });
	const feeMarketKind = market?.kind === "spot" ? "spot" : "perp";
	const feeExecution = twapOrder ? "twap" : "order";
	const feeQuoteInput = {
		orderValue,
		builderFeeTenthsBps,
		marketKind: feeMarketKind,
		side,
		execution: feeExecution,
	} as const;
	const feeQuote = buildOrderFeeQuote({ ...feeQuoteInput, protocolRate: feeRate });
	const takerFeeQuote = buildOrderFeeQuote({ ...feeQuoteInput, protocolRate: takerRate });
	const makerFeeQuote = buildOrderFeeQuote({ ...feeQuoteInput, protocolRate: makerRate });
	const isolatedExistingPosition = position
		? {
				signedSize: position.szi,
				positionValue: position.positionValue,
				marginUsed: position.marginUsed,
				marginMode: position.leverage.type,
				leverage: position.leverage.value,
			}
		: null;
	const prospectiveExistingPosition =
		marginMode === "cross" ? crossMarginSnapshot.existingPosition : isolatedExistingPosition;

	const { marginRequired } = getOrderMetrics({
		sizeValue,
		price,
		leverage,
		reduceOnly,
		scaleOrderValue: getOrderEntryValueForSize(entryPriceInput, sizeForOrder),
	});
	const marginTiers = market?.kind === "perp" || market?.kind === "builderPerp" ? market.marginTiers : null;
	const { liqPrice, liqWarning } = estimateProspectiveLiquidation({
		price,
		orderSize: sizeValue,
		leverage,
		side,
		marginMode,
		accountMode: accountAbstraction,
		marginTiers,
		dataReady:
			isConnected &&
			(orderType === "market" || orderType === "limit") &&
			positionStateReady &&
			market?.marginMetadataReady === true &&
			isLiveMarkPriceReady(markPriceStatus, market?.markPx, market?.markPriceReceivedAt) &&
			canEstimateProspectiveLiquidationDraft({ orderSize: sizeValue }),
		reduceOnly,
		existingPosition: prospectiveExistingPosition,
		crossMarginAccount: crossMarginSnapshot.account,
		executionFee: feeQuote.totalAmount,
	});

	const needsAgentApproval = !isTradingAuthorized;
	const isReadyToTrade = isTradingAuthorized;
	const canApprove = hasWalletAccess && !!address && (signerMode === "owner" || !!connectionWalletClient);
	const ownerApprovalReason = sessionMode === "agent-only" ? t(AGENT_ONLY_OWNER_APPROVAL_MESSAGE) : null;
	const isApprovalLoading = isSignerReady ? requiresBuilderFee && isBuilderFeeLoading : isSignerLoading;

	const baseInput = {
		assetId: typeof market?.assetId === "number" ? market.assetId : null,
		szDecimals: market?.szDecimals ?? 0,
		isConnected,
		isWalletLoading,
		availableBalance,
		hasMarket: !!market,
		hasAssetIndex: typeof market?.assetId === "number",
		markPriceStatus,
		requiresLiveMarkPrice,
		needsAgentApproval,
		isReadyToTrade,
		price,
		sizeValue,
		orderValue,
		side,
		usesLimitPrice,
		usesTriggerPrice: triggerOrder,
		limitPriceInput,
		triggerPriceInput,
		formatDecimalString,
		triggerPriceNum,
		scaleOrder,
		twapOrder,
		scaleStartPriceInput,
		scaleEndPriceInput,
		exceedsQuoteAmount,
		scaleStartPriceNum,
		scaleEndPriceNum,
		scaleLevelsNum,
		scaleSkewNum,
		twapMinutesNum,
		twapTriggerPriceNum,
		twapStopPriceNum,
		twapPricesEnabled: twapAdvancedEnabled,
		twapTriggerPriceInput,
		twapStopPriceInput,
	};

	const validation = useOrderValidation(
		isSpotMarket
			? spotInput(baseInput, {
					markPx,
					baseAvailable: spotBalance.baseAvailable,
					quoteAvailable: spotBalance.quoteAvailable,
					baseToken,
					quoteToken,
					quoteCost: spotBuyQuoteCost,
				})
			: perpInput(baseInput, {
					orderType,
					markPx,
					maxSize,
					exceedsMaxSize,
					requiresAvailableBalance,
					stopOrder,
					takeProfitOrder,
					positionSize: validatedPositionSize,
					sizeForOrder,
					reduceOnly,
					openInterestCapped: isOpenInterestCapped,
					tpSlEnabled,
					canUseTpSl,
					tpSlReturnInvalid,
					tpPriceNum,
					slPriceNum,
				}),
	);

	function canExecuteOrder(input?: OrderSubmitDraftInput) {
		if (input && !isDraftResetTokenCurrent(input.draftResetToken)) return false;
		if (sizeInteractionRef.current) return false;
		if (tradeActionsBlocked) return false;
		if (!isConnected || !address) return false;
		if (isAvailabilityBlocked) return false;
		if (!validation.canSubmit) return false;
		if (!market || !baseToken || typeof market.assetId !== "number") return false;
		if (
			twapOrder &&
			twapAdvancedEnabled &&
			(twapTriggerPriceState.status === "invalid" || twapStopPriceState.status === "invalid")
		) {
			return false;
		}
		if (input?.twapOrder && input.twapAdvancedEnabled) {
			if (
				(input.twapTriggerPriceInput !== undefined &&
					parseTwapPriceInput(input.twapTriggerPriceInput, twapPriceFormat).status === "invalid") ||
				(input.twapStopPriceInput !== undefined &&
					parseTwapPriceInput(input.twapStopPriceInput, twapPriceFormat).status === "invalid")
			) {
				return false;
			}
			if (toBig(input.twapTriggerPx)?.gt(0)) {
				const liveDirection = getTwapTriggerDirection(input.twapTriggerPx, markPx);
				if (!liveDirection || liveDirection !== input.twapTriggerDirection) return false;
			}
		}
		if (!requiresLiveMarkPrice) return true;
		return isLiveMarkPriceReady(market.markPriceStatus, market.markPx, market.markPriceReceivedAt);
	}

	async function submitWithLivePrices(input: OrderSubmitDraftInput) {
		return await submitOrder({ ...input, price, executionReferencePx, markPx });
	}

	const confirmation = useOrderConfirmation({
		execute: submitWithLivePrices,
		canExecute: canExecuteOrder,
		getReviewIdentity: getSessionIdentity,
	});
	const displayedConfirmation = useLingeringValue(confirmation.pending, ORDER_CONFIRMATION_EXIT_MS);

	function handleSizeModeToggle() {
		toggleSizeDenomination();
	}

	function handleSizePercentApply(pct: number) {
		if (maxSize <= 0) return;
		applySizePercent(pct);
	}

	const isRegistering =
		registerStatus === "approving_fee" || registerStatus === "approving_agent" || registerStatus === "verifying";

	const handleMarginApply = useCallback(
		(mode: MarginMode, leverageValue: number) => applyMarginAndLeverage(mode, leverageValue),
		[applyMarginAndLeverage],
	);

	const handleAccountModeChange = useCallback(
		async (nextAccountMode: SelectableAccountAbstraction) => {
			await accountModeControl.setAccountAbstraction(nextAccountMode);
		},
		[accountModeControl.setAccountAbstraction],
	);

	const handleMarginModalOpenChange = useCallback(
		(open: boolean) => {
			if (!open) resetPendingLeverage();
			setActiveModal(open ? "marginMode" : null);
		},
		[resetPendingLeverage],
	);

	const handleLeverageModalOpenChange = useCallback(
		(open: boolean) => {
			if (!open) resetPendingLeverage();
			setActiveModal(open ? "leverage" : null);
		},
		[resetPendingLeverage],
	);

	const handleLeverageApply = useCallback(
		(leverageValue: number) => applyMarginAndLeverage(marginMode, leverageValue),
		[applyMarginAndLeverage, marginMode],
	);

	function handleRegister() {
		if (tradeActionsBlocked) return;
		if (isRegistering) return;
		if (!isConnected || !address) {
			setActiveModal("wallet");
			return;
		}
		setApprovalError(null);
		if (!isSignerReady) {
			if (signerMode === "agent") openEstablishConnectionModal();
			return;
		}

		authorize().catch((error: unknown) => {
			const failure = { cause: error };
			setApprovalError(failure);
			setTimeout(
				() => setApprovalError((current) => (current === failure ? null : current)),
				APPROVAL_ERROR_DISMISS_MS,
			);
		});
	}

	function getApprovalErrorMessage(cause: unknown): string {
		return cause instanceof Error
			? formatTransferError(cause, (descriptor) => t(descriptor), numberFormat)
			: t`Failed to enable trading`;
	}

	async function handleSubmit(forced?: ForcedOrderSubmit) {
		if (isSubmitting || !canExecuteOrder()) return;
		if (!market || !baseToken || typeof market.assetId !== "number") return;

		const draftResetToken = captureDraftResetToken();
		if (!draftResetToken) return;

		const worstPrice = forced
			? getForcedReviewWorstPrice({
					assetId: market.assetId,
					side,
					orderType,
					szDecimals: market.szDecimals ?? 0,
					referencePx: executionReferencePx,
					slippageBps,
				})
			: undefined;
		const reviewedMarginSettings =
			forced && market.kind !== "spot" ? getReviewedMarginSettings(liveMarginSettings) : undefined;
		const draft: OrderConfirmationDraft = {
			assetId: market.assetId,
			marketLabel: market.pairName ?? market.name,
			marketKind: market.kind === "spot" ? "spot" : "perp",
			isLeveraged: capabilities.isLeveraged,
			side,
			orderType,
			tif,
			baseToken,
			szDecimals: market.szDecimals,
			sizeValue,
			sizeForOrder,
			orderValue,
			limitPrice: toNumber(limitPriceInput),
			triggerPrice: triggerPriceNum,
			scaleStartPrice: scaleStartPriceNum,
			scaleEndPrice: scaleEndPriceNum,
			scaleLevels: scaleLevelsNum,
			scaleSkew: scaleSkewNum,
			twapMinutes: twapMinutesNum,
			twapRandomize,
			twapTriggerPrice: twapTriggerPriceNum,
			twapTriggerDirection,
			twapStopPrice: twapStopPriceNum,
			tpSlEnabled: tpSlEnabled && canUseTpSl,
			tpPrice: tpPriceNum,
			slPrice: slPriceNum,
			reduceOnly,
			leverage,
			marginMode,
			marginRequired,
			feeQuote,
			liqPrice,
			liqWarning,
			slippagePercent,
			...(forced && { quoteToken, worstPrice }),
			...(reviewedMarginSettings && {
				leverage: reviewedMarginSettings.leverage ?? 0,
				marginMode: reviewedMarginSettings.marginMode ?? marginMode,
			}),
		};
		const forcedRequestOptions = forced ? [{ forcedReview: forced.review, onSettled: forced.onSettled }] : [];

		await confirmation.requestSubmit(
			{
				draftResetToken,
				market: {
					assetId: market.assetId,
					kind: market.kind === "spot" ? "spot" : "perp",
					name: market.name,
					szDecimals: market.szDecimals,
				},
				baseToken,
				quoteToken,
				side,
				orderType,
				sizeValue,
				sizeForOrder,
				quoteAmountLimit,
				marginMode,
				slippageBps,
				reduceOnly,
				tif,
				limitPriceInput,
				triggerPriceInput,
				scaleStartPriceInput,
				scaleEndPriceInput,
				scaleLevelsNum,
				scaleSkewInput,
				twapMinutesNum,
				twapRandomize,
				twapAdvancedEnabled,
				twapTriggerPx,
				twapTriggerDirection,
				twapStopPx,
				twapTriggerPriceInput,
				twapStopPriceInput,
				tpSlEnabled,
				canUseTpSl,
				tpPriceNum,
				slPriceNum,
				twapOrder,
				scaleOrder,
				triggerOrder,
				...(forced && { clientOrderId: forced.clientOrderId, claimClientOrderId: forced.claimClientOrderId }),
				...(reviewedMarginSettings && { reviewedMarginSettings }),
				...(forced && orderType === "market" && { worstPriceLimit: worstPrice ?? "" }),
			},
			draft,
			...forcedRequestOptions,
		);
	}

	const validationPresentationState = {
		accountReady:
			isConnected &&
			!isWalletLoading &&
			(reduceOnly || requiresAvailableBalance === false || availableBalance > 0) &&
			!validation.needsApproval &&
			!isAvailabilityBlocked &&
			!tradeActionsBlocked,
		marketReady: !!market && typeof market.assetId === "number" && markPriceStatus === "success",
		positionReady: positionSnapshotReady,
		draft: {
			size: sizeInput,
			limitPrice: limitPriceInput,
			triggerPrice: triggerPriceInput,
			tpPrice: tpPriceInput,
			slPrice: slPriceInput,
			scaleStartPrice: scaleStartPriceInput,
			scaleEndPrice: scaleEndPriceInput,
			scaleLevels: scaleLevelsNum,
		},
	};
	const visibleValidationErrors = getOrderValidationPresentation(
		validation.validationErrors,
		validationPresentationState,
		!isConnected && !isResolving && !isAvailabilityBlocked
			? { input: { ...baseInput, maxSize, markPx }, translate: (message) => t(message) }
			: undefined,
	);
	const inlineTpSlPriceErrors = getTpSlPriceErrors({
		assetId: market?.assetId ?? null,
		szDecimals: orderEntryData.szDecimals,
		referencePrice: price,
		tpPrice: tpPriceInput,
		slPrice: slPriceInput,
		side,
	});
	const hideTwapMinutesRangeFooterError = twapOrder && twapMinutesNum === 0 && twapDurationState.hasInlineError;
	const displayValidationError = visibleValidationErrors
		.filter(
			(error) =>
				!isOrderSizeValidationError(error) &&
				!isInlineTpSlValidationError(error, inlineTpSlPriceErrors) &&
				!(hideTwapMinutesRangeFooterError && error.id === "twap-minutes-range"),
		)
		.map((error) => error.message)
		.join(" \u2022 ");

	const buttonContent = useButtonContent({
		isConnected,
		isSessionResolving: isResolving,
		availableBalance,
		reduceOnly,
		requiresAvailableBalance,
		isBalanceLoading: isAvailabilityLoading || isAvailabilityStale || isAvailabilityBlocked,
		hasBalanceError: hasAvailabilityError,
		isAwaitingFirstDeposit,
		canDeposit: depositAvailability.available,
		depositUnavailableReason: getFundsAvailabilityNotice(depositAvailability),
		tradingBlocked: tradeActionsBlocked,
		validation: { ...validation, canSubmit: validation.canSubmit && !isAvailabilityBlocked },
		isSignerReady,
		isApprovalLoading,
		registerStatus,
		canApprove,
		approvalUnavailableReason: ownerApprovalReason,
		side,
		sideLabel: perpActionLabel ?? sideLabels[side],
		isSubmitting: isSubmitting || confirmation.isConfirmingAgentDraft,
		onConnectWallet: () => setActiveModal("wallet"),
		onDeposit: () => openDepositModal("deposit"),
		onRegister: handleRegister,
		onSubmit: handleOrderButtonSubmit,
	});

	function handleOrderButtonSubmit() {
		const forced = AGENTS_FEATURES.enabled
			? prepareAgentDraftOrder(getOrderFormAgentSource(), getSessionIdentity)
			: undefined;
		if (forced === "unloaded") {
			toast.info(t`The AI draft is still loading. Try again in a moment.`);
			return;
		}
		if (forced === "blocked") return;
		void handleSubmit(forced);
	}

	function readAgentDraftAutoOpenInput(): AgentDraftAutoOpenInput {
		return {
			active: true,
			surfaceDialogOpen: activeModal !== null || confirmation.pending !== null,
			stage: buttonContent.stage ?? "balanceLoading",
			isMarkReady: isLiveMarkPriceReady(market?.markPriceStatus ?? "idle", market?.markPx, market?.markPriceReceivedAt),
			canSubmit: !buttonContent.disabled && !tradeRestricted && canExecuteOrder(),
		};
	}

	function handleCtaClick() {
		if (sizeInteractionRef.current) return;
		buttonContent.action();
	}

	function renderSummary() {
		if (twapOrder) {
			return (
				<TwapOrderSummary
					compact
					twapMinutesNum={twapMinutesNum}
					twapTriggerPriceNum={twapTriggerPriceNum}
					twapStopPriceNum={twapStopPriceNum}
					side={side}
					feeQuote={feeQuote}
					szDecimals={market?.szDecimals}
					marketKind={market?.kind}
					totalSize={sizeForOrder}
					referencePx={executionReferencePx}
					baseToken={baseToken}
				/>
			);
		}
		if (scaleOrder) {
			return (
				<ScaleOrderSummary
					compact
					scaleStart={scaleStartPriceNum}
					scaleEnd={scaleEndPriceNum}
					scaleLevels={scaleLevelsNum}
					scaleSkew={scaleSkewNum}
					orderValue={orderValue}
					marginRequired={isConnected ? marginRequired : null}
					feeQuote={feeQuote}
					szDecimals={market?.szDecimals}
					marketKind={market?.kind}
				/>
			);
		}
		return (
			<OrderSummary
				compact
				liqPrice={liqPrice}
				liqWarning={liqWarning}
				orderValue={orderValue}
				marginRequired={isConnected ? marginRequired : null}
				takerFeeQuote={takerFeeQuote}
				makerFeeQuote={makerFeeQuote}
				slippagePercent={slippagePercent}
				estimatedSlippage={slippageEstimate}
				szDecimals={market?.szDecimals}
				onSlippageClick={() => setActiveModal("maxSlippage")}
				orderType={orderType}
				marketKind={market?.kind}
			/>
		);
	}

	return (
		<TradePanelBodyView
			disabled={isResolving}
			onIntent={warmDesktopTradeSettingsModals}
			overlays={
				<>
					<LazyDialogHost
						open={activeModal === "marginMode"}
						onOpenChange={handleMarginModalOpenChange}
						presentation="modal"
					>
						<MarginModeModal
							open={activeModal === "marginMode"}
							onOpenChange={handleMarginModalOpenChange}
							currentMode={marginMode}
							currentLeverage={currentLeverage}
							settingsReady={capabilities.isLeveraged && !isResolving && (!isConnected || hasAccountLeverageSettings)}
							pendingLeverage={pendingLeverage}
							committedLeverage={committedLeverage}
							maxLeverage={maxLeverage}
							onPendingLeverageChange={setPendingLeverage}
							hasPosition={hasPosition}
							positionStateReady={positionStateReady}
							positionStateLoading={
								!positionStateReady && userPositions.isLoading && !userPositions.hasError && !userPositions.isStale
							}
							allowsCrossMargin={capabilities.allowsCrossMargin}
							allowsIsolatedMarginRemoval={allowsIsolatedMarginRemoval}
							isUpdating={isSwitchingMode}
							showLeverage={false}
							onApply={handleMarginApply}
							marketIdentity={leverageInteractionIdentity}
						/>
					</LazyDialogHost>
					<LazyDialogHost
						open={activeModal === "leverage"}
						onOpenChange={handleLeverageModalOpenChange}
						presentation="modal"
					>
						<LeverageModal
							open={activeModal === "leverage"}
							onOpenChange={handleLeverageModalOpenChange}
							currentLeverage={currentLeverage}
							pendingLeverage={pendingLeverage}
							committedLeverage={committedLeverage}
							maxLeverage={maxLeverage}
							onPendingLeverageChange={setPendingLeverage}
							isUpdating={isLeverageUpdating}
							onApply={handleLeverageApply}
							marketIdentity={leverageInteractionIdentity}
							marginTiers={marginTiers}
							quoteSymbol={getTpSlCollateralSymbol(market)}
						/>
					</LazyDialogHost>
					<LazyDialogHost
						open={activeModal === "accountMode"}
						onOpenChange={handleAccountModeModalOpenChange}
						presentation="modal"
					>
						<AccountModeModal
							open={activeModal === "accountMode"}
							onOpenChange={handleAccountModeModalOpenChange}
							currentMode={accountModeControl.accountAbstraction}
							isLoading={accountModeControl.isLoading}
							isUpdating={accountModeControl.isUpdating}
							canChange={accountModeControl.canSet}
							portfolioMarginActivationEnabled={accountModeControl.portfolioMarginActivationEnabled}
							onConnect={() => setActiveModal("wallet")}
							onApply={handleAccountModeChange}
						/>
					</LazyDialogHost>
					<LazyDialogHost
						open={activeModal === "maxSlippage"}
						onOpenChange={handleMaxSlippageModalOpenChange}
						presentation="modal"
					>
						<MaxSlippageModal
							open={activeModal === "maxSlippage"}
							onOpenChange={handleMaxSlippageModalOpenChange}
							presentation="modal"
						/>
					</LazyDialogHost>
					{displayedConfirmation && (
						<OrderConfirmationModal
							open={confirmation.pending !== null}
							draft={displayedConfirmation.draft}
							dontShowAgain={confirmation.dontShowAgain}
							onDontShowAgainChange={confirmation.setDontShowAgain}
							onConfirm={confirmation.confirm}
							onOpenChange={confirmation.cancel}
							forcedReview={displayedConfirmation.forcedReview}
							isActivationLocked={confirmation.isActivationLocked}
							onTradingReady={confirmation.restartActivationLock}
						/>
					)}
					{activeModal === "wallet" && (
						<LazyDialogErrorBoundary open onOpenChange={handleWalletModalOpenChange} presentation="modal">
							<Suspense fallback={null}>
								<WalletModal open onOpenChange={handleWalletModalOpenChange} />
							</Suspense>
						</LazyDialogErrorBoundary>
					)}
				</>
			}
			header={
				<TradeHeader
					compact
					orderType={orderType}
					side={side}
					sideLabels={sideLabels}
					marketKind={market?.kind}
					onOrderTypeChange={setOrderType}
					onSideChange={setSide}
					marginMode={marginMode}
					leverage={leverage}
					onMarginModeClick={() => setActiveModal("marginMode")}
					onLeverageClick={() => setActiveModal("leverage")}
					isLeveraged={capabilities.isLeveraged}
					accountMode={accountModeControl.accountAbstraction}
					isAccountModeLoading={accountModeControl.isLoading}
					isAccountModeUpdating={accountModeControl.isUpdating}
					isAccountModeAutomatic={accountModeControl.isAutomaticSetup}
					onAccountModeClick={() => setActiveModal("accountMode")}
				/>
			}
			footer={
				<TradePanelFooterView
					actions={
						<>
							{AGENTS_FEATURES.enabled && (
								<AgentDraftSlot
									variant="desktop"
									readAutoOpenInput={readAgentDraftAutoOpenInput}
									openReview={handleOrderButtonSubmit}
								/>
							)}
							{displayValidationError && <div className="text-xs text-error">{displayValidationError}</div>}

							{approvalError && (
								<div role="alert" className="text-xs text-error">
									{getApprovalErrorMessage(approvalError.cause)}
								</div>
							)}

							{buttonContent.disabledReason ? (
								<output className="text-center text-xs text-trading-panel-muted">{buttonContent.disabledReason}</output>
							) : null}

							{tradeRestricted && !buttonContent.disabledReason ? (
								<TradeCtaView
									variant="restricted"
									label={t(TRADE_PANEL_LABELS.regionRestricted)}
									disabled
									aria-label={t(TRADE_PANEL_LABELS.regionRestricted)}
								/>
							) : (
								<TradeCtaView
									variant={buttonContent.variant}
									label={buttonContent.text}
									onClick={handleCtaClick}
									{...(buttonContent.opensDeposit ? depositModalIntentProps : undefined)}
									disabled={buttonContent.disabled}
									aria-label={buttonContent.text}
									iconLeft={isRegistering ? <ButtonLoading /> : undefined}
								/>
							)}
						</>
					}
					summary={renderSummary()}
				/>
			}
			fields={
				<TradeFormFields
					orderEntryData={orderEntryData}
					visibleValidationErrors={visibleValidationErrors}
					showTpSlValidation={validationPresentationState.accountReady && validationPresentationState.marketReady}
					price={price}
					positionSize={positionSize}
					swapTargetToken={swapTargetToken}
					onSizeModeToggle={handleSizeModeToggle}
					onSizePercentApply={handleSizePercentApply}
					onSizeInteractionChange={handleSizeInteractionChange}
					onSwapClick={() => {
						if (swapTargetToken) openSwapModal(DEFAULT_QUOTE_TOKEN, swapTargetToken);
					}}
				/>
			}
		/>
	);
}

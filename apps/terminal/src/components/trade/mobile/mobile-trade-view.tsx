import { useLingui } from "@lingui/react/macro";
import { useConnectionWalletClient } from "@sairn/hl-react";
import { Button } from "@sairn/ui";
import {
	type ChangeEvent,
	Suspense,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { AgentDraftSlot } from "@/components/agents/order-draft/agent-draft-slot";
import { ButtonLoading } from "@/components/brand/button-loading";
import { depositModalIntentProps } from "@/components/trade/components/deposit-modal-intent";
import { LazyDialogErrorBoundary } from "@/components/ui/lazy-dialog-boundary";
import { LazyDialogHost } from "@/components/ui/lazy-dialog-host";
import { getFormattedMidPrice } from "@/components/ui/price-input";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import { get24hChange, getPositionDex } from "@/domain/market";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import {
	type ForcedOrderSubmit,
	getForcedReviewWorstPrice,
	getReviewedMarginSettings,
} from "@/domain/trade/forced-order-review";
import { getOrderEntryReferencePrice, isLiveMarkPriceReady } from "@/domain/trade/market-price";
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
import { getSizeInputMaxDecimals, getSliderValue } from "@/domain/trade/order/size";
import { getOrderActionStage } from "@/domain/trade/order-action-stage";
import type { OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { buildOrderFeeQuote, resolveEstimatedProtocolRate } from "@/domain/trade/order-fee-quote";
import { hasOrderSizeValidationError } from "@/domain/trade/order-size-validation";
import { resolveScaleSkewNumber } from "@/domain/trade/orders";
import { getTpSlPriceErrors } from "@/domain/trade/tpsl-price-validation";
import {
	getTwapPriceFieldErrorMessage,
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
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useMarketSlippageEstimate } from "@/hooks/trade/use-market-slippage-estimate";
import { useOrderConfirmation } from "@/hooks/trade/use-order-confirmation";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { type OrderSubmitDraftInput, useOrderSubmit } from "@/hooks/trade/use-order-submit";
import { useProspectiveCrossMarginAccount } from "@/hooks/trade/use-prospective-cross-margin-account";
import { useSizeSliderInteraction } from "@/hooks/trade/use-size-slider-interaction";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useLingeringValue } from "@/hooks/use-lingering-value";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { type AgentDraftAutoOpenInput, prepareAgentDraftOrder } from "@/lib/agents/order-draft-bridge";
import { cn } from "@/lib/cn";
import { formatTransferError } from "@/lib/errors/format";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";
import {
	getMarketCapabilities,
	type UnifiedMarketInfo,
	useSelectedMarketInfo,
	useTradingAuthorization,
	useTradingStatus,
	useUserPositions,
} from "@/lib/hyperliquid";
import { createRetryableLazyComponent } from "@/lib/lazy";
import { formatBalanceAmount } from "@/lib/trade/balance-format";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { isPositive, toBig, toNumber, toNumberOrZero } from "@/lib/trade/numbers";
import { formatOrderSummaryAmount } from "@/lib/trade/order-summary-units";
import {
	canUseTpSl as canUseTpSlForOrder,
	isScaleOrderType,
	isStopOrderType,
	isTakeProfitOrderType,
	isTriggerOrderType,
	isTwapOrderType,
	usesLimitPrice as usesLimitPriceForOrder,
	usesTriggerPrice as usesTriggerPriceForOrder,
} from "@/lib/trade/order-types";
import {
	getOrderPriceFieldErrorMessage,
	getOrderValidationPresentation,
	isInlineTpSlValidationError,
} from "@/lib/trade/order-validation-presentation";
import { AGENT_ONLY_OWNER_APPROVAL_MESSAGE } from "@/lib/trade/owner-approval-message";
import { getTpSlCollateralSymbol } from "@/lib/trade/tpsl";
import type { ButtonContent, Side, SizeMode } from "@/lib/trade/types";
import { perpInput, spotInput, useOrderValidation } from "@/lib/trade/use-order-validation";
import { getValueColorClass } from "@/lib/ui/value-color";
import { useDepositModalActions, useEstablishConnectionModalActions } from "@/stores/use-global-modal-store";
import { useMarketOrderSlippageBps, useMarketOrderSlippagePercent } from "@/stores/use-global-settings-store";
import {
	getOrderFormAgentSource,
	useLimitPrice,
	useOrderEntryActions,
	useOrderSide,
	useOrderSize,
	useOrderSizeSource,
	useOrderType,
	useReduceOnly,
	useScaleEnd,
	useScaleLevels,
	useScaleSkew,
	useScaleStart,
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
import { TokenSelector } from "../chart/token-selector";
import { MarginModeModal, MaxSlippageModal, warmTradeSettingsModals } from "../tradebox/lazy-trade-settings-modals";
import type { MobileTradeSettingsTab } from "../tradebox/margin-mode-modal";
import { OrderConfirmationModal } from "../tradebox/order-confirmation-modal";
import { ScaleOrderSummary } from "../tradebox/scale-order-summary";
import { TradeCtaView } from "../tradebox/trade-cta-view";
import { TradeFormScale } from "../tradebox/trade-form-scale";
import { TradeFormTif } from "../tradebox/trade-form-tif";
import { TradeFormTpSl } from "../tradebox/trade-form-tp-sl";
import { TradeFormTwap } from "../tradebox/trade-form-twap";
import { TradeHeader } from "../tradebox/trade-header";
import { TradeOptionCheckboxes } from "../tradebox/trade-option-checkboxes";
import { TwapOrderSummary } from "../tradebox/twap-order-summary";
import { MobileBottomNavSpacer } from "./mobile-bottom-nav";
import { MobileTradeAvailableView } from "./mobile-trade-available-view";
import { MobileTradeCtaFrameView } from "./mobile-trade-cta-frame-view";
import { MobileTradeFrameView } from "./mobile-trade-frame-view";
import { MobileTradePriceField } from "./mobile-trade-price-field";
import { MobileTradeScrollArea } from "./mobile-trade-scroll-area";
import { MobileTradeSizeControl } from "./mobile-trade-size-control";
import { MobileSlippageRowView, MobileSummaryRowView, MobileTradeSummaryView } from "./mobile-trade-summary-view";

const ORDER_CONFIRMATION_EXIT_MS = 250;

const WalletModal = createRetryableLazyComponent(() => import("../components/wallet-modal"), "WalletModal");

interface Props {
	active?: boolean;
	className?: string;
	embedded?: boolean;
	sizeMode: SizeMode;
	onSizeModeChange: (sizeMode: SizeMode) => void;
}

function warmMobileTradeSettingsModals() {
	warmTradeSettingsModals("mobile");
}

export function MobileTradeView({ active = true, className, embedded, sizeMode, onSizeModeChange }: Props) {
	const numberFormat = useNumberFormat();
	const { formatPrice, formatSlippageBps } = numberFormat;
	const { t } = useLingui();
	const validationErrorId = useId();
	const triggerErrorId = useId();
	const limitErrorId = useId();
	const { address, isConnected, hasWalletAccess, isResolving, sessionMode } = useWalletSession();
	const { data: connectionWalletClient } = useConnectionWalletClient();
	const depositAvailability = useDepositAvailability();

	const { data: market } = useSelectedMarketInfo();
	const crossMarginSnapshot = useProspectiveCrossMarginAccount(market);
	const userPositions = useUserPositions();
	const navigateToMarket = useMarketNavigation();

	function handleMarketChange(marketName: string, nextMarket?: UnifiedMarketInfo) {
		navigateToMarket(marketName, nextMarket);
	}

	const slippageBps = useMarketOrderSlippageBps();
	const slippagePercent = useMarketOrderSlippagePercent();

	const orderType = useOrderType();
	const twapOrder = isTwapOrderType(orderType);
	const requiresBuilderFee = !twapOrder;
	const { isReady, isSignerReady, isSignerLoading, isBuilderFeeLoading, signerMode } = useTradingStatus();
	const isTradingAuthorized = requiresBuilderFee ? isReady : isSignerReady;
	const isWalletLoading = isConnected && signerMode === "owner" && isSignerLoading;
	const { authorize, status: registerStatus } = useTradingAuthorization({ requiresBuilderFee });
	const canApprove = hasWalletAccess && !!address && (signerMode === "owner" || !!connectionWalletClient);
	const ownerApprovalReason = sessionMode === "agent-only" ? t(AGENT_ONLY_OWNER_APPROVAL_MESSAGE) : null;
	const isRegistering =
		registerStatus === "approving_fee" || registerStatus === "approving_agent" || registerStatus === "verifying";
	const isApprovalLoading = isSignerReady ? requiresBuilderFee && isBuilderFeeLoading : isSignerLoading;
	const scaleOrder = isScaleOrderType(orderType);
	const side = useOrderSide();
	const {
		setOrderType,
		setSide,
		setTpSlEnabled,
		setLimitPriceFromPrefill,
		setLimitPriceFromUser,
		setSize: setSizeInput,
		setReduceOnly: setReduceOnlyChecked,
		setTriggerPrice,
	} = useOrderEntryActions();
	const tpSlEnabled = useTpSlEnabled();
	const tpSlReturnInvalid = useTpSlReturnInvalid();
	const tpPrice = useTpPrice();
	const slPrice = useSlPrice();
	const tif = useTif();
	const triggerPrice = useTriggerPrice();
	const scaleStartPriceInput = useScaleStart();
	const scaleEndPriceInput = useScaleEnd();
	const scaleLevelsNum = useScaleLevels();
	const scaleSkewInput = useScaleSkew();
	const twapMinutesNum = useTwapMinutes();
	const twapDurationDraft = useTwapDurationDraft();
	const twapRandomize = useTwapRandomize();
	const twapAdvancedEnabled = useTwapAdvancedEnabled();
	const twapTriggerPriceInput = useTwapTriggerPrice();
	const twapStopPriceInput = useTwapStopPrice();
	const sizeInput = useOrderSize();
	const sizeSource = useOrderSizeSource();
	const { setSizeSelection } = useOrderEntryActions();
	const sizeInteractionRef = useRef(false);
	const availableRowRef = useRef<HTMLButtonElement>(null);
	const [availableRowHeldHeight, setAvailableRowHeldHeight] = useState<number | null>(null);
	function handleSizeInteractionChange(active: boolean) {
		sizeInteractionRef.current = active;
		setAvailableRowHeldHeight(active ? (availableRowRef.current?.getBoundingClientRect().height ?? null) : null);
		if (active) beginSizePercentGesture();
		else endSizePercentGesture();
	}
	const limitPriceInput = useLimitPrice();
	const reduceOnlyChecked = useReduceOnly();
	const capabilities = getMarketCapabilities(market);
	const reduceOnly = capabilities.hasReduceOnly && reduceOnlyChecked;
	const [approvalError, setApprovalError] = useState<{ cause: unknown } | null>(null);

	const canUseTpSl = canUseTpSlForOrder(orderType);

	const [walletModalOpen, setWalletModalOpen] = useState(false);
	const [showMarginDialog, setShowMarginDialog] = useState(false);
	const [showSlippageDialog, setShowSlippageDialog] = useState(false);
	const [settingsTab, setSettingsTab] = useState<MobileTradeSettingsTab>("margin");
	const [marginDialogView, setMarginDialogView] = useState<"margin" | "leverage">("margin");
	const { open: openDepositModal } = useDepositModalActions();
	const { open: openEstablishConnectionModal } = useEstablishConnectionModalActions();
	const geoRestriction = useGeoRestriction();
	const tradeActionsBlocked = geoRestriction.actionsBlocked;
	const tradeRestricted = geoRestriction.tradeRestricted;

	const usesLimitPrice = usesLimitPriceForOrder(orderType);
	const usesTriggerPrice = usesTriggerPriceForOrder(orderType);
	const isTriggerOrder = isTriggerOrderType(orderType);
	const markPx = toNumberOrZero(market?.markPx);
	const executionReferencePx = toNumber(market?.midPx) ?? markPx;
	const markPriceStatus = market?.markPriceStatus ?? "loading";
	const marketType = market?.kind === "spot" ? "spot" : "perp";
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
	const scaleStartPriceNum = toNumber(scaleStartPriceInput);
	const scaleEndPriceNum = toNumber(scaleEndPriceInput);
	const scaleSkewNum = resolveScaleSkewNumber(scaleSkewInput);
	const requiresLiveMarkPrice = orderType === "market" || isTriggerOrder || twapOrder;
	const midReferencePrice = getOrderEntryReferencePrice(market);
	const formattedMidForPrefill = getFormattedMidPrice(
		midReferencePrice,
		market?.szDecimals,
		marketType,
		market?.assetId,
	);
	const limitPrefillIdentity = `${market?.name ?? ""}|${orderType}`;
	useEffect(() => {
		if (!active || !usesLimitPrice || formattedMidForPrefill === undefined) return;
		setLimitPriceFromPrefill(limitPrefillIdentity, formattedMidForPrefill);
	}, [active, usesLimitPrice, limitPrefillIdentity, formattedMidForPrefill, setLimitPriceFromPrefill]);

	const position = market?.name ? userPositions.getPosition(market.name, getPositionDex(market)) : null;
	const positionSnapshotReady = !userPositions.isLoading && !userPositions.hasError && !userPositions.isStale;
	const validatedPositionSize = positionSnapshotReady ? (position?.szi ?? "0") : null;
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
		szDecimals,
		availableBalance,
		isAvailabilityLoading,
		isAvailabilityBlocked,
		isBalanceAvailabilityBlocked,
		conversionPrice,
		isAvailabilityStale,
		hasAvailabilityError,
		isAwaitingFirstDeposit,
		requiresAvailableBalance,
		isOpenInterestCapped,
		availableBalanceToken,
		displayAvailableBalance,
		spotBalance,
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
	} = useOrderEntryData({
		layout: "mobile",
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
	const slippageEstimate = useMarketSlippageEstimate(market?.name, side, sizeValue, active && orderType === "market");
	const estimatedSlippageText = formatSlippageBps(slippageEstimate?.slippageBps, {
		lowerBound: slippageEstimate?.exceedsVisibleDepth,
	});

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

	useLayoutEffect(() => {
		orderExecutionStateRef.current.active = true;
		return () => {
			orderExecutionStateRef.current.active = false;
		};
	}, []);

	useEffect(() => {
		if (active && isSpotMarket && isTriggerOrder) setOrderType("market");
	}, [active, isSpotMarket, isTriggerOrder, setOrderType]);

	useBookPriceSelection(market?.name, market?.assetId, market?.szDecimals);
	useBookSizeModeRequest(market?.name, sizeMode, toggleSizeDenomination);
	const price = getOrderPrice(
		orderType,
		executionReferencePx,
		limitPriceInput,
		triggerPrice,
		scaleStartPriceInput,
		scaleEndPriceInput,
	);
	const { takerRate, makerRate } = useMarketFeeRates(market);
	const builderFeeTenthsBps = useBuilderFeeTenthsBps();
	const feeRate = resolveEstimatedProtocolRate({ orderType, tif, takerRate, makerRate });
	const feeQuote = buildOrderFeeQuote({
		orderValue,
		protocolRate: feeRate,
		builderFeeTenthsBps,
		marketKind: isSpotMarket ? "spot" : "perp",
		side,
		execution: twapOrder ? "twap" : "order",
	});
	const { marginRequired } = getOrderMetrics({
		sizeValue,
		price: conversionPrice,
		leverage: capabilities.isLeveraged ? leverage : null,
		reduceOnly,
		scaleOrderValue: getOrderEntryValueForSize(entryPriceInput, sizeForOrder),
	});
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
		needsAgentApproval: !isTradingAuthorized,
		isReadyToTrade: isTradingAuthorized,
		price,
		sizeValue,
		orderValue,
		side,
		usesLimitPrice,
		usesTriggerPrice,
		limitPriceInput,
		triggerPriceInput: triggerPrice,
		formatDecimalString: numberFormat.formatDecimalString,
		triggerPriceNum: toNumber(triggerPrice),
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
					stopOrder: isStopOrderType(orderType),
					takeProfitOrder: isTakeProfitOrderType(orderType),
					positionSize: validatedPositionSize,
					sizeForOrder,
					reduceOnly,
					openInterestCapped: isOpenInterestCapped,
					tpSlEnabled,
					canUseTpSl,
					tpSlReturnInvalid,
					tpPriceNum: toNumber(tpPrice),
					slPriceNum: toNumber(slPrice),
				}),
	);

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
			triggerPrice,
			tpPrice,
			slPrice,
			scaleStartPrice: scaleStartPriceInput,
			scaleEndPrice: scaleEndPriceInput,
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
		szDecimals,
		referencePrice: price,
		tpPrice,
		slPrice,
		side,
	});
	const hideTwapMinutesRangeFooterError = twapOrder && twapMinutesNum === 0 && twapDurationState.hasInlineError;
	const validationSnapshot = {
		text: visibleValidationErrors
			.filter(
				(error) =>
					!isInlineTpSlValidationError(error, inlineTpSlPriceErrors) &&
					!(hideTwapMinutesRangeFooterError && error.id === "twap-minutes-range"),
			)
			.map((error) => error.message)
			.join(" \u2022 "),
		hasSizeError: hasOrderSizeValidationError(visibleValidationErrors),
	};
	const triggerErrorMessage = getOrderPriceFieldErrorMessage(visibleValidationErrors, "trigger");
	const limitErrorMessage = getOrderPriceFieldErrorMessage(visibleValidationErrors, "limit");
	const twapTriggerErrorMessage = getTwapPriceFieldErrorMessage(visibleValidationErrors, "trigger");
	const twapStopErrorMessage = getTwapPriceFieldErrorMessage(visibleValidationErrors, "stop");
	const twapTriggerHasError = twapTriggerErrorMessage !== "";
	const twapStopHasError = twapStopErrorMessage !== "";

	function applySizeFromPercent(pct: number) {
		if (maxSize <= 0) return;
		applySizePercent(pct);
	}

	const sliderInteractionIdentity = `${leverageInteractionIdentity}:${side}:${orderType}:${reduceOnly}:${sizeMode}:${szDecimals}`;
	const sliderInteraction = useSizeSliderInteraction({
		sizeSource,
		restoreSizeSelection: setSizeSelection,
		onInteractionChange: handleSizeInteractionChange,
		applyPercent: applySizeFromPercent,
		interactionIdentity: sliderInteractionIdentity,
		setSizeInput,
		sizeInput,
	});

	function handleSizeModeToggle() {
		toggleSizeDenomination();
		onSizeModeChange(sizeMode === "base" ? "quote" : "base");
	}

	function handleSizeInputChange(event: ChangeEvent<HTMLInputElement>) {
		setSizeInput(event.target.value);
	}

	function handleMarginSettingsOpen() {
		setMarginDialogView("margin");
		setSettingsTab("margin");
		setShowMarginDialog(true);
	}

	function handleLeverageSettingsOpen() {
		setMarginDialogView("leverage");
		setShowMarginDialog(true);
	}

	const handleAccountModeChange = useCallback(
		async (nextAccountMode: SelectableAccountAbstraction) => {
			await accountModeControl.setAccountAbstraction(nextAccountMode);
		},
		[accountModeControl.setAccountAbstraction],
	);

	const handleMarginDialogOpenChange = useCallback(
		(open: boolean) => {
			if (!open) resetPendingLeverage();
			setShowMarginDialog(open);
		},
		[resetPendingLeverage],
	);

	const handleLeverageApply = useCallback(
		(mode: MarginMode, leverageValue: number) => applyMarginAndLeverage(mode, leverageValue),
		[applyMarginAndLeverage],
	);

	const handleWalletOpen = useCallback(() => setWalletModalOpen(true), []);

	const accountModeForm = useMemo(
		() => ({
			currentMode: accountModeControl.accountAbstraction,
			isLoading: accountModeControl.isLoading,
			isUpdating: accountModeControl.isUpdating,
			canChange: accountModeControl.canSet,
			portfolioMarginActivationEnabled: accountModeControl.portfolioMarginActivationEnabled,
			onConnect: handleWalletOpen,
			onApply: handleAccountModeChange,
		}),
		[
			accountModeControl.accountAbstraction,
			accountModeControl.canSet,
			accountModeControl.isLoading,
			accountModeControl.isUpdating,
			accountModeControl.portfolioMarginActivationEnabled,
			handleAccountModeChange,
			handleWalletOpen,
		],
	);

	async function handleApprove() {
		if (tradeActionsBlocked) return;
		if (isRegistering) return;
		if (!isConnected || !address) {
			setWalletModalOpen(true);
			return;
		}
		setApprovalError(null);
		if (!isSignerReady) {
			if (signerMode === "agent") openEstablishConnectionModal();
			return;
		}
		try {
			await authorize();
		} catch (error) {
			setApprovalError({ cause: error });
		}
	}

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
			marketKind: isSpotMarket ? "spot" : "perp",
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
			triggerPrice: toNumber(triggerPrice),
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
			tpPrice: toNumber(tpPrice),
			slPrice: toNumber(slPrice),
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
					kind: isSpotMarket ? "spot" : "perp",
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
				triggerPriceInput: triggerPrice,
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
				tpPriceNum: toNumber(tpPrice),
				slPriceNum: toNumber(slPrice),
				twapOrder,
				scaleOrder,
				triggerOrder: isTriggerOrder,
				...(forced && { clientOrderId: forced.clientOrderId, claimClientOrderId: forced.claimClientOrderId }),
				...(reviewedMarginSettings && { reviewedMarginSettings }),
				...(forced && orderType === "market" && { worstPriceLimit: worstPrice ?? "" }),
			},
			draft,
			...forcedRequestOptions,
		);
	}

	async function executeSubmit(input: OrderSubmitDraftInput) {
		return await submitOrder({ ...input, price, executionReferencePx, markPx });
	}

	const confirmation = useOrderConfirmation({
		execute: executeSubmit,
		canExecute: canExecuteOrder,
		getReviewIdentity: getSessionIdentity,
	});
	const displayedConfirmation = useLingeringValue(confirmation.pending, ORDER_CONFIRMATION_EXIT_MS);

	const sliderValue = getSliderValue(sizeValue, maxSize);

	const buttonContent = getMobileOrderButtonContent({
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
		needsApproval: validation.needsApproval,
		isSignerReady,
		isApprovalLoading,
		canSubmit: validation.canSubmit && !isAvailabilityBlocked,
		isRegistering,
		canApprove,
		approvalUnavailableReason: ownerApprovalReason,
		isSubmitting: isSubmitting || confirmation.isConfirmingAgentDraft,
		side,
		sideLabel: perpActionLabel ?? sideLabels[side],
		labels: {
			connect: t`Connect Wallet`,
			deposit: t`Deposit`,
			signing: t`Signing...`,
			enableTrading: t`Enable Trading`,
		},
		onConnect: () => setWalletModalOpen(true),
		onDeposit: () => openDepositModal("deposit"),
		onApprove: handleApprove,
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
			active,
			surfaceDialogOpen: walletModalOpen || showMarginDialog || showSlippageDialog || confirmation.pending !== null,
			stage: buttonContent.stage ?? "balanceLoading",
			isMarkReady: isLiveMarkPriceReady(market?.markPriceStatus ?? "idle", market?.markPx, market?.markPriceReceivedAt),
			canSubmit: !buttonContent.disabled && !tradeRestricted && canExecuteOrder(),
		};
	}

	function handleCtaClick() {
		if (sizeInteractionRef.current) return;
		buttonContent.action();
	}

	const isDraftDisabled = isResolving || isAvailabilityBlocked;
	const isFormDisabled =
		!isConnected || isDraftDisabled || (!reduceOnly && requiresAvailableBalance !== false && availableBalance <= 0);
	const maxSizeLabel = reduceOnly ? t`Use max reducible size` : t`Use max available balance`;
	const sizeModeLabel = sizeMode === "base" ? baseToken || "—" : quoteToken || "—";
	const priceUnitLabel = quoteToken || "USDC";
	const notApplicable = t`N/A`;
	const leverageSettingsReady =
		capabilities.isLeveraged && !isResolving && (!isConnected || hasAccountLeverageSettings);
	const headerLeverage = getHeaderLeverage(isResolving, leverageSettingsReady, leverage, committedLeverage);

	function openSlippageDialog() {
		setShowSlippageDialog(true);
	}

	function formatAvailableBalance(): string {
		const decimals = isSpotMarket && side === "sell" ? szDecimals : 2;
		const balance = !isConnected || isBalanceAvailabilityBlocked ? "0" : displayAvailableBalance;
		return formatBalanceAmount(balance, { decimals }, numberFormat);
	}

	const change24h = get24hChange(market?.prevDayPx, market?.markPx);
	const priceColorClass = change24h !== null ? getValueColorClass(change24h) : "text-fg";
	const isMarginDialogUpdating = marginDialogView === "leverage" ? isLeverageUpdating : isSwitchingMode;

	return (
		<MobileTradeFrameView embedded={embedded} className={className} onIntent={warmMobileTradeSettingsModals}>
			<LazyDialogHost open={showMarginDialog} onOpenChange={handleMarginDialogOpenChange} presentation="drawer">
				<MarginModeModal
					open={showMarginDialog}
					onOpenChange={handleMarginDialogOpenChange}
					currentMode={marginMode}
					currentLeverage={currentLeverage}
					settingsReady={leverageSettingsReady}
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
					isUpdating={isMarginDialogUpdating}
					showLeverage={capabilities.isLeveraged}
					onApply={handleLeverageApply}
					presentation="drawer"
					mobileView={marginDialogView}
					marketIdentity={leverageInteractionIdentity}
					marketLabel={market?.pairName ?? market?.name}
					settingsTab={settingsTab}
					onSettingsTabChange={setSettingsTab}
					accountModeForm={accountModeForm}
					marginTiers={marginTiers}
					quoteSymbol={getTpSlCollateralSymbol(market)}
				/>
			</LazyDialogHost>
			<LazyDialogHost open={showSlippageDialog} onOpenChange={setShowSlippageDialog} presentation="drawer">
				<MaxSlippageModal open={showSlippageDialog} onOpenChange={setShowSlippageDialog} presentation="drawer" />
			</LazyDialogHost>
			<div className={cn("shrink-0 border-b border-stroke-weak/60 bg-surface px-4 py-2", embedded && "hidden")}>
				<div className="flex min-w-0 items-center justify-between gap-2">
					<TokenSelector selectedMarket={market} onValueChange={handleMarketChange} />
					<div className="min-w-0 text-right">
						<div className={cn("truncate whitespace-nowrap text-sm font-semibold tabular-nums", priceColorClass)}>
							{formatPrice(markPx || null, { szDecimals: market?.szDecimals, marketType })}
						</div>
						{typeof change24h === "number" && (
							<div className={cn("truncate whitespace-nowrap text-xs tabular-nums", getValueColorClass(change24h))}>
								{numberFormat.markLeadingSign(
									`${change24h >= 0 ? "+" : ""}${numberFormat.formatDecimalString(change24h.toFixed(2))}%`,
								)}
							</div>
						)}
					</div>
				</div>
			</div>
			<MobileTradeScrollArea embedded={embedded} disabled={isResolving}>
				<TradeHeader
					orderType={orderType}
					side={side}
					sideLabels={sideLabels}
					marketKind={market?.kind}
					onOrderTypeChange={setOrderType}
					onSideChange={setSide}
					marginMode={headerLeverage != null || capabilities.isOnlyIsolated ? marginMode : undefined}
					leverage={headerLeverage ?? undefined}
					onMarginLeverageClick={handleMarginSettingsOpen}
					onMarginModeClick={handleMarginSettingsOpen}
					onLeverageClick={handleLeverageSettingsOpen}
					isLeveraged={capabilities.isLeveraged}
					compact={embedded}
					layout="mobile"
				/>

				<MobileTradeAvailableView
					ref={availableRowRef}
					style={availableRowHeldHeight === null ? undefined : { height: availableRowHeldHeight, overflow: "hidden" }}
					label={t`Available`}
					title={maxSizeLabel}
					value={formatAvailableBalance()}
					token={availableBalanceToken}
					disabled={isFormDisabled || maxSize <= 0}
					onClick={() => applySizeFromPercent(100)}
				/>

				{usesTriggerPrice && triggerErrorMessage ? (
					<span id={triggerErrorId} hidden>
						{triggerErrorMessage}
					</span>
				) : null}
				{usesTriggerPrice && (
					<MobileTradePriceField
						label={t`Trigger Price`}
						unitLabel={priceUnitLabel}
						inputMode="decimal"
						placeholder="0.00"
						value={triggerPrice}
						onChange={(e: ChangeEvent<HTMLInputElement>) => setTriggerPrice(e.target.value)}
						aria-describedby={triggerErrorMessage ? triggerErrorId : undefined}
						midPrice={midReferencePrice}
						szDecimals={market?.szDecimals}
						marketType={marketType}
						assetId={market?.assetId}
						disabled={isDraftDisabled}
					/>
				)}

				{usesLimitPrice && (
					<div className={cn(embedded ? "space-y-1.5" : "space-y-2")}>
						{limitErrorMessage ? (
							<span id={limitErrorId} hidden>
								{limitErrorMessage}
							</span>
						) : null}
						<MobileTradePriceField
							label={t`Price`}
							unitLabel={priceUnitLabel}
							inputMode="decimal"
							placeholder="0.00"
							value={limitPriceInput}
							onChange={(e: ChangeEvent<HTMLInputElement>) =>
								setLimitPriceFromUser(limitPrefillIdentity, e.target.value)
							}
							onMidClick={(value) => setLimitPriceFromUser(limitPrefillIdentity, value)}
							aria-describedby={limitErrorMessage ? limitErrorId : undefined}
							midPrice={midReferencePrice}
							szDecimals={market?.szDecimals}
							marketType={marketType}
							assetId={market?.assetId}
							disabled={isDraftDisabled}
						/>
					</div>
				)}

				<MobileTradeSizeControl
					canUsePercent={!isFormDisabled && maxSize > 0}
					disabled={isDraftDisabled}
					sliderPaused={isConnected && isAvailabilityBlocked}
					errorId={validationSnapshot.hasSizeError ? validationErrorId : undefined}
					hasError={validationSnapshot.hasSizeError}
					interactionIdentity={sliderInteractionIdentity}
					maxAllowedDecimals={getSizeInputMaxDecimals(sizeMode, szDecimals)}
					onPercentChange={applySizeFromPercent}
					onPercentCancel={sliderInteraction.onPercentCancel}
					onPercentCommit={sliderInteraction.onPercentCommit}
					onPercentInteractionStart={sliderInteraction.onPercentInteractionStart}
					onPercentInteractionEnd={sliderInteraction.onPercentInteractionEnd}
					onSizeChange={handleSizeInputChange}
					onSizeModeToggle={handleSizeModeToggle}
					percentAriaLabel={`${t`Size`} (%)`}
					side={side}
					sizeAriaLabel={t`Size`}
					sizeInput={sizeInput}
					sizeLabel={t`Size`}
					sizeModeLabel={sizeModeLabel}
					sliderValue={sliderValue}
				/>

				{scaleOrder && (
					<TradeFormScale
						midPrice={midReferencePrice}
						szDecimals={szDecimals}
						marketType={marketType}
						assetId={market?.assetId}
						disabled={isDraftDisabled}
						compact
						mobileSafe
					/>
				)}

				{twapOrder && (
					<TradeFormTwap
						reduceOnly={
							capabilities.hasReduceOnly
								? {
										checked: reduceOnlyChecked,
										disabled: isResolving || !isConnected,
										onCheckedChange: setReduceOnlyChecked,
									}
								: undefined
						}
						priceFieldsDisabled={isDraftDisabled}
						disabled={isFormDisabled}
						triggerPriceInvalid={twapTriggerHasError}
						stopPriceInvalid={twapStopHasError}
						triggerPriceErrorMessage={twapTriggerErrorMessage}
						stopPriceErrorMessage={twapStopErrorMessage}
						side={side}
						quoteToken={priceUnitLabel}
						markPx={markPx}
						assetId={market?.assetId}
						szDecimals={szDecimals}
						compact
						mobileSafe
					/>
				)}

				{((!twapOrder && capabilities.hasReduceOnly) ||
					(capabilities.hasTpSl && canUseTpSl) ||
					usesLimitPrice ||
					scaleOrder) && (
					<TradeOptionCheckboxes
						mobile
						embedded={embedded}
						tradingPanel
						reduceOnly={
							capabilities.hasReduceOnly
								? {
										checked: reduceOnlyChecked,
										disabled: isResolving || !isConnected,
										onCheckedChange: setReduceOnlyChecked,
									}
								: undefined
						}
						tpSl={
							capabilities.hasTpSl && canUseTpSl
								? { checked: tpSlEnabled, disabled: isFormDisabled, onCheckedChange: setTpSlEnabled }
								: undefined
						}
					>
						{orderType === "limit" || scaleOrder ? (
							<TradeFormTif orderType={orderType} disabled={isFormDisabled} tradingPanel />
						) : null}
					</TradeOptionCheckboxes>
				)}

				{capabilities.hasTpSl && tpSlEnabled && canUseTpSl && (
					<TradeFormTpSl
						showValidation={validationPresentationState.accountReady && validationPresentationState.marketReady}
						assetId={market?.assetId ?? null}
						marketId={market?.name ?? null}
						referencePrice={price}
						size={sizeValue}
						szDecimals={szDecimals}
						quoteSymbol={getTpSlCollateralSymbol(market)}
						leverage={leverage}
						disabled={isFormDisabled}
						mobileTouchSafe
					/>
				)}

				<MobileTradeSummaryView embedded={embedded}>
					{twapOrder ? (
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
					) : scaleOrder ? (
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
					) : (
						<>
							{capabilities.isLeveraged && (
								<MobileSummaryRowView
									label={t`Liq. Price`}
									value={formatSummaryPrice(liqPrice, market?.szDecimals, marketType, numberFormat, notApplicable)}
									valueClass={liqWarning ? "text-trading-panel-error" : undefined}
									compact={embedded}
								/>
							)}
							<MobileSummaryRowView
								label={t`Order Value`}
								value={formatSummaryAmount(orderValue, priceUnitLabel, numberFormat, notApplicable)}
								compact={embedded}
							/>
							{capabilities.isLeveraged && (
								<MobileSummaryRowView
									label={t`Margin Req.`}
									value={formatSummaryAmount(
										isConnected ? marginRequired : null,
										priceUnitLabel,
										numberFormat,
										notApplicable,
									)}
									compact={embedded}
								/>
							)}
							{orderType === "market" && (
								<MobileSlippageRowView
									labels={{
										slippage: t`Slippage`,
										estimatedSlippage: t`Est. Slippage`,
										max: t(TRADE_PANEL_LABELS.max),
									}}
									value={formatEstimatedSlippage(estimatedSlippageText, sizeValue, numberFormat, notApplicable)}
									slippagePercent={numberFormat.formatNumber(slippagePercent)}
									onClick={openSlippageDialog}
									embedded={embedded}
								/>
							)}
						</>
					)}
				</MobileTradeSummaryView>
			</MobileTradeScrollArea>

			<MobileTradeCtaFrameView embedded={embedded}>
				{validationSnapshot.text && (
					<p id={validationErrorId} role="alert" className="text-xs text-error mb-2">
						{validationSnapshot.text}
					</p>
				)}
				{approvalError && (
					<p role="alert" className="text-xs text-error mb-2">
						<MobileTradingApprovalErrorMessage cause={approvalError.cause} />
					</p>
				)}
				{tradeRestricted && !buttonContent.disabledReason ? (
					<Button variant="outline" size={embedded ? "md" : "lg"} intent="neutral" disabled className="w-full">
						{t`Trading is not available in your region`}
					</Button>
				) : (
					<TradeCtaView
						mobile
						embedded={embedded}
						label={buttonContent.text}
						variant={buttonContent.variant}
						onClick={handleCtaClick}
						{...(buttonContent.opensDeposit ? depositModalIntentProps : undefined)}
						disabled={buttonContent.disabled}
						iconLeft={isRegistering ? <ButtonLoading /> : undefined}
					/>
				)}
				{AGENTS_FEATURES.enabled && (
					<AgentDraftSlot
						variant="mobile"
						readAutoOpenInput={readAgentDraftAutoOpenInput}
						openReview={handleOrderButtonSubmit}
					/>
				)}
				{geoRestriction.isResolved && buttonContent.disabledReason ? (
					<output className="mt-2 block text-center text-xs text-trading-panel-muted">
						{buttonContent.disabledReason}
					</output>
				) : null}
				{!embedded && <MobileBottomNavSpacer />}
			</MobileTradeCtaFrameView>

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

			{walletModalOpen && (
				<LazyDialogErrorBoundary open onOpenChange={setWalletModalOpen} presentation="drawer">
					<Suspense fallback={null}>
						<WalletModal open onOpenChange={setWalletModalOpen} />
					</Suspense>
				</LazyDialogErrorBoundary>
			)}
		</MobileTradeFrameView>
	);
}

export function MobileTradingApprovalErrorMessage({ cause }: { cause: unknown }) {
	const { t } = useLingui();
	const numberFormat = useNumberFormat();
	return cause instanceof Error
		? formatTransferError(cause, (descriptor) => t(descriptor), numberFormat)
		: t`Failed to enable trading`;
}

function formatSummaryPrice(
	value: number | null,
	szDecimals: number | undefined,
	marketType: "perp" | "spot",
	numberFormat: NumberFormatters,
	emptyLabel: string,
): string {
	return isPositive(value) ? numberFormat.formatPrice(value, { szDecimals, marketType, style: "decimal" }) : emptyLabel;
}

function formatSummaryAmount(
	value: number | null,
	symbol: string,
	numberFormat: NumberFormatters,
	emptyLabel: string,
): string {
	if (!isPositive(value)) return emptyLabel;
	return symbol === DEFAULT_QUOTE_TOKEN
		? numberFormat.formatToken(value, { decimals: 2, symbol })
		: formatOrderSummaryAmount(value, symbol, numberFormat);
}

function formatEstimatedSlippage(
	estimate: string | null,
	size: number,
	numberFormat: NumberFormatters,
	emptyLabel: string,
): string {
	if (estimate) return estimate;
	return size > 0 ? emptyLabel : `${numberFormat.formatNumber(0)}%`;
}

interface MobileButtonContentInput {
	isConnected: boolean;
	isSessionResolving?: boolean;
	availableBalance: number;
	reduceOnly?: boolean;
	requiresAvailableBalance?: boolean;
	isBalanceLoading: boolean;
	hasBalanceError: boolean;
	isAwaitingFirstDeposit?: boolean;
	canDeposit: boolean;
	depositUnavailableReason?: string | null;
	tradingBlocked?: boolean;
	needsApproval: boolean;
	isSignerReady: boolean;
	isApprovalLoading: boolean;
	canSubmit: boolean;
	isRegistering: boolean;
	canApprove: boolean;
	approvalUnavailableReason?: string | null;
	isSubmitting: boolean;
	side: Side;
	sideLabel: string;
	labels: MobileOrderButtonLabels;
	onConnect: () => void;
	onDeposit: () => void;
	onApprove: () => void;
	onSubmit: () => void;
}

interface MobileOrderButtonLabels {
	connect: string;
	deposit: string;
	signing: string;
	enableTrading: string;
}

function getHeaderLeverage(
	isResolving: boolean,
	settingsReady: boolean,
	leverage: number,
	committedLeverage: number | null,
): number | null {
	if (isResolving) return null;
	return settingsReady ? leverage : committedLeverage;
}

function getApprovalButtonText(input: MobileButtonContentInput, canEnable: boolean): string {
	if (input.isRegistering) return input.labels.signing;
	if (canEnable) return input.labels.enableTrading;
	return input.sideLabel;
}

export function getMobileOrderButtonContent(input: MobileButtonContentInput): ButtonContent {
	const stage = getOrderActionStage({
		isConnected: input.isConnected,
		isSessionResolving: input.isSessionResolving,
		needsApproval: input.needsApproval,
		isSignerReady: input.isSignerReady,
		hasBalanceError: input.hasBalanceError,
		isBalanceLoading: input.isBalanceLoading,
		availableBalance: input.availableBalance,
		reduceOnly: input.reduceOnly,
		requiresAvailableBalance: input.requiresAvailableBalance,
		isAwaitingFirstDeposit: input.isAwaitingFirstDeposit === true,
	});

	if (stage === "connect") {
		return {
			text: input.labels.connect,
			action: input.onConnect,
			disabled: false,
			variant: "cyan",
			stage,
		};
	}
	if (stage === "agent" || stage === "builder") {
		const canEnable = !input.isApprovalLoading && input.canApprove && !input.tradingBlocked;
		return {
			text: getApprovalButtonText(input, canEnable),
			action: canEnable ? input.onApprove : () => {},
			disabled: input.isRegistering || !canEnable,
			disabledReason: input.canApprove ? undefined : (input.approvalUnavailableReason ?? undefined),
			variant: "cyan",
			stage,
		};
	}
	if (stage === "balanceError" || stage === "balanceLoading") {
		return {
			text: input.sideLabel,
			action: () => {},
			disabled: true,
			variant: "cyan",
			stage,
		};
	}
	if (stage === "deposit") {
		return {
			text: input.labels.deposit,
			action: input.canDeposit ? input.onDeposit : () => {},
			disabled: !input.canDeposit,
			disabledReason: input.canDeposit ? undefined : (input.depositUnavailableReason ?? undefined),
			opensDeposit: input.canDeposit,
			variant: "cyan",
			stage,
		};
	}
	return {
		text: input.sideLabel,
		action: input.onSubmit,
		disabled: !input.canSubmit || input.isSubmitting || input.tradingBlocked === true,
		variant: input.side,
		stage,
	};
}

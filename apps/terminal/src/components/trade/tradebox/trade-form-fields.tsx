import { useLingui } from "@lingui/react/macro";
import { Button, Tooltip } from "@sairn/ui";
import { useEffect, useId, useRef, useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import { getFormattedMidPrice } from "@/components/ui/price-input";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import { getOrderEntryReferencePrice } from "@/domain/trade/market-price";
import { getSizeInputMaxDecimals, getSliderValue } from "@/domain/trade/order/size";
import { isOrderSizeValidationError } from "@/domain/trade/order-size-validation";
import { getTwapPriceFieldErrorMessage } from "@/domain/trade/twap-details";
import type { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { useSizeSliderInteraction } from "@/hooks/trade/use-size-slider-interaction";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import type { ValidationError } from "@/lib/errors/types";
import { useNumberFormat } from "@/lib/format";
import { useSelectedMarketInfo } from "@/lib/hyperliquid";
import { formatBalanceAmount } from "@/lib/trade/balance-format";
import { formatDecimalFloor, toNumberOrZero } from "@/lib/trade/numbers";
import {
	canUseTpSl as canUseTpSlForOrder,
	isScaleOrderType,
	isTwapOrderType,
	usesLimitPrice as usesLimitPriceForOrder,
	usesTriggerPrice as usesTriggerPriceForOrder,
} from "@/lib/trade/order-types";
import { getOrderPriceFieldErrorMessage } from "@/lib/trade/order-validation-presentation";
import { getTpSlCollateralSymbol } from "@/lib/trade/tpsl";
import { tradingInputFrameErrorClass } from "@/lib/ui/trading-input";
import { getValueColorClass } from "@/lib/ui/value-color";
import {
	useLimitPrice,
	useOrderEntryActions,
	useOrderSide,
	useOrderSize,
	useOrderSizeSource,
	useOrderType,
	useReduceOnly,
	useSizeMode,
	useTpSlEnabled,
	useTriggerPrice,
} from "@/stores/use-order-entry-store";
import { SizePercentInput } from "../components/size-percent-input";
import { TradeSizeSlider } from "../components/trade-size-slider";
import { TradeAvailableRowView } from "./trade-available-row-view";
import { TradeFormFieldsView } from "./trade-form-fields-view";
import { TradeFormScale } from "./trade-form-scale";
import { TradeFormTif } from "./trade-form-tif";
import { TradeFormTpSl } from "./trade-form-tp-sl";
import { TradeFormTwap } from "./trade-form-twap";
import { TRADE_INPUT_CLASS, TradeInputFrameView } from "./trade-input-frame-view";
import { TradeOptionCheckboxes } from "./trade-option-checkboxes";
import { TradeSizeSliderRowView } from "./trade-size-slider-row-view";
import { TradeSizeUnitView } from "./trade-size-unit-view";

type TradeFormOrderEntryData = Pick<
	ReturnType<typeof useOrderEntryData>,
	| "isSpotMarket"
	| "isAvailabilityBlocked"
	| "isBalanceAvailabilityBlocked"
	| "baseToken"
	| "quoteToken"
	| "capabilities"
	| "availableBalance"
	| "requiresAvailableBalance"
	| "displayAvailableBalance"
	| "displayAvailableBalanceToken"
	| "leverage"
	| "leverageInteractionIdentity"
	| "maxSize"
	| "sizeValue"
	| "sizeModeLabel"
	| "szDecimals"
>;

interface Props {
	onSizeInteractionChange?: (active: boolean) => void;
	orderEntryData: TradeFormOrderEntryData;
	visibleValidationErrors: readonly ValidationError[];
	showTpSlValidation?: boolean;
	price: number;
	positionSize: number;
	swapTargetToken: string | null;
	onSizeModeToggle: () => void;
	onSizePercentApply: (pct: number) => void;
	onSwapClick: () => void;
}

export function TradeFormFields({
	orderEntryData,
	visibleValidationErrors,
	showTpSlValidation = true,
	price,
	positionSize,
	swapTargetToken,
	onSizeModeToggle,
	onSizePercentApply,
	onSizeInteractionChange,
	onSwapClick,
}: Props) {
	const { formatDecimalString, markLeadingSign } = useNumberFormat();
	const { t } = useLingui();
	const sizeFieldId = useId();
	const sizeErrorId = useId();
	const limitFieldId = useId();
	const triggerFieldId = useId();
	const triggerErrorId = useId();
	const limitErrorId = useId();
	const sizeUnitId = useId();
	const sizeToggleHintId = useId();

	const { isConnected, isResolving } = useWalletSession();
	const { data: market } = useSelectedMarketInfo();

	const side = useOrderSide();
	const sizeMode = useSizeMode();
	const sizeInput = useOrderSize();
	const sizeSource = useOrderSizeSource();
	const { setSizeSelection } = useOrderEntryActions();
	const orderType = useOrderType();
	const limitPriceInput = useLimitPrice();
	const triggerPriceInput = useTriggerPrice();
	const reduceOnly = useReduceOnly();
	const tpSlEnabled = useTpSlEnabled();

	const markPx = toNumberOrZero(market?.markPx);

	const {
		isSpotMarket,
		isAvailabilityBlocked,
		isBalanceAvailabilityBlocked,
		baseToken,
		quoteToken,
		capabilities,
		availableBalance,
		requiresAvailableBalance,
		displayAvailableBalance,
		displayAvailableBalanceToken,
		leverage,
		leverageInteractionIdentity,
		maxSize,
		sizeValue,
		sizeModeLabel,
		szDecimals,
	} = orderEntryData;

	const { setSize, setLimitPriceFromPrefill, setLimitPriceFromUser, setTriggerPrice, setReduceOnly, setTpSlEnabled } =
		useOrderEntryActions();

	const isDraftDisabled = isResolving || isAvailabilityBlocked;
	const isFormDisabled =
		!isConnected ||
		isDraftDisabled ||
		(!(capabilities.hasReduceOnly && reduceOnly) && requiresAvailableBalance !== false && availableBalance <= 0);
	const isSizeSliderPaused = isConnected && isAvailabilityBlocked;
	const isSizeSliderDisabled = !isSizeSliderPaused && (isFormDisabled || maxSize <= 0);
	const maxSizeLabel =
		capabilities.hasReduceOnly && reduceOnly ? t`Use max reducible size` : t`Use max available balance`;

	const twapOrder = isTwapOrderType(orderType);
	const scaleOrder = isScaleOrderType(orderType);
	const usesLimitPrice = usesLimitPriceForOrder(orderType);
	const usesTriggerPrice = usesTriggerPriceForOrder(orderType);
	const canUseTpSl = canUseTpSlForOrder(orderType);
	const marketType = isSpotMarket ? "spot" : "perp";

	const triggerHasError =
		(sizeValue > 0 && visibleValidationErrors.some((error) => error.id === "enter-trigger-price")) ||
		visibleValidationErrors.some((error) => error.id === "trigger-price-tick");
	const limitHasError =
		(sizeValue > 0 &&
			visibleValidationErrors.some(
				(error) => error.id === "enter-limit-price" || error.id === "spot-enter-limit-price",
			)) ||
		visibleValidationErrors.some((error) => error.id === "limit-price-tick");
	const triggerErrorMessage = getOrderPriceFieldErrorMessage(visibleValidationErrors, "trigger");
	const limitErrorMessage = getOrderPriceFieldErrorMessage(visibleValidationErrors, "limit");
	const twapTriggerErrorMessage = getTwapPriceFieldErrorMessage(visibleValidationErrors, "trigger");
	const twapStopErrorMessage = getTwapPriceFieldErrorMessage(visibleValidationErrors, "stop");
	const twapTriggerHasError = twapTriggerErrorMessage !== "";
	const twapStopHasError = twapStopErrorMessage !== "";

	const sliderValue = getSliderValue(sizeValue, maxSize);
	const sliderInteractionIdentity = `${leverageInteractionIdentity}:${side}:${orderType}:${reduceOnly}:${sizeMode}:${szDecimals}`;

	const availableRowRef = useRef<HTMLDivElement>(null);
	const [availableRowHeldHeight, setAvailableRowHeldHeight] = useState<number | null>(null);
	const swapSlotReserved =
		market?.kind === "builderPerp" && (market.quoteToken?.name.trim() ?? DEFAULT_QUOTE_TOKEN) !== DEFAULT_QUOTE_TOKEN;
	const sizeErrorRowRef = useRef<HTMLParagraphElement>(null);
	const [sizeErrorRowHeld, setSizeErrorRowHeld] = useState<boolean | null>(null);
	const [sizeErrorRowHeight, setSizeErrorRowHeight] = useState<number | null>(null);
	const sizeErrorMessage = visibleValidationErrors
		.filter(isOrderSizeValidationError)
		.map((error) => error.message)
		.join(" \u2022 ");
	const showSizeErrorRow = sizeErrorRowHeld ?? sizeErrorMessage !== "";
	const displaySizeError = showSizeErrorRow ? sizeErrorMessage : "";
	const hasDisplayedSizeError = displaySizeError !== "";
	const midReferencePrice = getOrderEntryReferencePrice(market);
	const formattedMid = getFormattedMidPrice(midReferencePrice, szDecimals, marketType, market?.assetId);
	const limitPrefillIdentity = `${market?.name ?? ""}|${orderType}`;
	useEffect(() => {
		if (!usesLimitPrice || formattedMid === undefined) return;
		setLimitPriceFromPrefill(limitPrefillIdentity, formattedMid);
	}, [usesLimitPrice, limitPrefillIdentity, formattedMid, setLimitPriceFromPrefill]);

	function handleSizePercentApply(pct: number) {
		if (maxSize <= 0) return;
		onSizePercentApply(pct);
	}

	function handleSizeInteractionChange(active: boolean) {
		setSizeErrorRowHeld(active ? sizeErrorMessage !== "" : null);
		setSizeErrorRowHeight(active ? (sizeErrorRowRef.current?.offsetHeight ?? null) : null);
		setAvailableRowHeldHeight(active ? (availableRowRef.current?.getBoundingClientRect().height ?? null) : null);
		onSizeInteractionChange?.(active);
	}

	const sliderInteraction = useSizeSliderInteraction({
		sizeSource,
		restoreSizeSelection: setSizeSelection,
		applyPercent: handleSizePercentApply,
		onInteractionChange: handleSizeInteractionChange,
		interactionIdentity: sliderInteractionIdentity,
		setSizeInput: setSize,
		sizeInput,
	});

	function formatAvailableBalance(): string {
		const isBaseToken = isSpotMarket && side === "sell";
		const decimals = isBaseToken ? szDecimals : 2;
		return formatBalanceAmount(
			!isConnected || isBalanceAvailabilityBlocked ? "0" : displayAvailableBalance,
			{ decimals, symbol: displayAvailableBalanceToken ?? undefined },
			{ formatDecimalString },
		);
	}

	function getSwapAction() {
		if (isConnected && !isBalanceAvailabilityBlocked && swapTargetToken) {
			return (
				<Button
					variant="link"
					intent="brand"
					size="xxs"
					onClick={onSwapClick}
					aria-label={`${t`Swap`} ${swapTargetToken}`}
					className="relative shrink-0 px-0 py-0 shadow-none after:absolute after:inset-x-0 after:top-1/2 after:h-6 after:-translate-y-1/2 after:content-['']"
				>
					{t`Swap`}
				</Button>
			);
		}
		if (!isConnected || !swapSlotReserved) return null;
		return (
			<Button
				variant="link"
				intent="brand"
				size="xxs"
				disabled
				tabIndex={-1}
				aria-hidden
				data-slot="trade-swap-placeholder"
				className="invisible shrink-0 px-0 py-0 shadow-none"
			>
				{t`Swap`}
			</Button>
		);
	}

	return (
		<TradeFormFieldsView
			available={
				<div
					ref={availableRowRef}
					data-slot="trade-available-row-hold"
					style={availableRowHeldHeight === null ? undefined : { height: availableRowHeldHeight, overflow: "hidden" }}
				>
					<TradeAvailableRowView
						label={
							<Tooltip content={t`Balance available to trade`} side="top">
								<span className="cursor-default whitespace-nowrap text-trading-panel-muted">
									{t(TRADE_PANEL_LABELS.available)}
								</span>
							</Tooltip>
						}
						value={
							isConnected ? (
								<button
									type="button"
									onClick={() => handleSizePercentApply(100)}
									disabled={isFormDisabled || maxSize <= 0}
									title={maxSizeLabel}
									className="cursor-pointer border-b border-dashed border-trading-panel-stroke-control font-semibold whitespace-nowrap tabular-nums text-trading-panel-fg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus disabled:cursor-default disabled:border-transparent disabled:hover:opacity-100"
								>
									{formatAvailableBalance()}
								</button>
							) : null
						}
						action={getSwapAction()}
						positionLabel={
							isConnected && !isSpotMarket && positionSize !== 0 ? (
								<Tooltip content={t`Your current open position on this market`} side="top">
									<span className="cursor-default whitespace-nowrap text-trading-panel-muted">
										{t(TRADE_PANEL_LABELS.position)}
									</span>
								</Tooltip>
							) : null
						}
						positionValue={
							<span className={cn("whitespace-nowrap font-semibold tabular-nums", getValueColorClass(positionSize))}>
								{markLeadingSign(
									`${positionSize > 0 ? "+" : ""}${formatDecimalString(formatDecimalFloor(positionSize, szDecimals))}`,
								)}{" "}
								{baseToken}
							</span>
						}
					/>
				</div>
			}
			prices={
				<>
					{usesTriggerPrice && (
						<TradeInputFrameView
							id={triggerFieldId}
							frameClassName={cn(triggerHasError && tradingInputFrameErrorClass, isDraftDisabled && "opacity-50")}
							label={
								<>
									{t`Trigger Price`} <span className="trade-card-label-full">({quoteToken})</span>
								</>
							}
							input={
								<>
									<NumberInput
										id={triggerFieldId}
										aria-label={`${t`Trigger Price`} (${quoteToken})`}
										aria-invalid={triggerHasError || undefined}
										aria-describedby={triggerErrorMessage ? triggerErrorId : undefined}
										placeholder="0.00"
										value={triggerPriceInput}
										onChange={(e) => setTriggerPrice(e.target.value)}
										className={TRADE_INPUT_CLASS}
										disabled={isDraftDisabled}
									/>
									{triggerErrorMessage ? (
										<span id={triggerErrorId} hidden>
											{triggerErrorMessage}
										</span>
									) : null}
								</>
							}
						/>
					)}

					{usesLimitPrice && (
						<div className="flex min-w-0 flex-col gap-2">
							<TradeInputFrameView
								id={limitFieldId}
								label={t`Price`}
								frameClassName={cn(limitHasError && tradingInputFrameErrorClass, isDraftDisabled && "opacity-50")}
								input={
									<>
										<NumberInput
											id={limitFieldId}
											aria-invalid={limitHasError || undefined}
											aria-describedby={limitErrorMessage ? limitErrorId : undefined}
											placeholder="0.00"
											value={limitPriceInput}
											onChange={(e) => setLimitPriceFromUser(limitPrefillIdentity, e.target.value)}
											className={TRADE_INPUT_CLASS}
											disabled={isDraftDisabled}
										/>
										{limitErrorMessage ? (
											<span id={limitErrorId} hidden>
												{limitErrorMessage}
											</span>
										) : null}
									</>
								}
								trailing={
									<>
										<span className="ms-2 shrink-0 whitespace-nowrap text-2xs text-trading-panel-muted">
											{quoteToken}
										</span>
										<button
											type="button"
											onClick={() => formattedMid && setLimitPriceFromUser(limitPrefillIdentity, formattedMid)}
											disabled={isDraftDisabled || !formattedMid}
											aria-pressed={!!formattedMid && limitPriceInput === formattedMid}
											className="ms-2 h-8 shrink-0 cursor-pointer whitespace-nowrap text-xs font-semibold text-trading-panel-success disabled:cursor-not-allowed"
										>
											{t`Mid`}
										</button>
									</>
								}
							/>
						</div>
					)}
				</>
			}
			size={
				<TradeInputFrameView
					id={sizeFieldId}
					label={t(TRADE_PANEL_LABELS.size)}
					frameClassName={cn(hasDisplayedSizeError && tradingInputFrameErrorClass, isDraftDisabled && "opacity-50")}
					input={
						<NumberInput
							id={sizeFieldId}
							aria-describedby={hasDisplayedSizeError ? `${sizeUnitId} ${sizeErrorId}` : sizeUnitId}
							aria-invalid={hasDisplayedSizeError || undefined}
							placeholder="0.00"
							value={sizeInput}
							onChange={(e) => setSize(e.target.value)}
							maxAllowedDecimals={getSizeInputMaxDecimals(sizeMode, szDecimals)}
							className={TRADE_INPUT_CLASS}
							disabled={isDraftDisabled}
						/>
					}
					trailing={
						<>
							<TradeSizeUnitView
								unit={sizeModeLabel}
								unitId={sizeUnitId}
								onClick={onSizeModeToggle}
								aria-describedby={sizeToggleHintId}
								disabled={isDraftDisabled}
							/>
							<span id={sizeToggleHintId} hidden>
								{t`Toggle size mode`}
							</span>
						</>
					}
				/>
			}
			sizeError={
				showSizeErrorRow && (
					<p
						ref={sizeErrorRowRef}
						id={sizeErrorId}
						role="alert"
						style={sizeErrorRowHeight ? { height: sizeErrorRowHeight } : undefined}
						className={cn("min-h-4 text-2xs text-trading-panel-error", sizeErrorRowHeld && "overflow-hidden")}
					>
						{displaySizeError}
					</p>
				)
			}
			slider={
				<TradeSizeSliderRowView
					slider={
						<TradeSizeSlider
							value={sliderValue}
							interactionIdentity={sliderInteractionIdentity}
							onPercentChange={handleSizePercentApply}
							onPercentCancel={sliderInteraction.onPercentCancel}
							onPercentCommit={sliderInteraction.onPercentCommit}
							onPercentInteractionStart={sliderInteraction.onPercentInteractionStart}
							onPercentInteractionEnd={sliderInteraction.onPercentInteractionEnd}
							disabled={isSizeSliderDisabled}
							paused={isSizeSliderPaused}
							ariaLabel={`${t(TRADE_PANEL_LABELS.size)} (%)`}
							ariaDescribedBy={hasDisplayedSizeError ? sizeErrorId : undefined}
							ariaInvalid={hasDisplayedSizeError || undefined}
						/>
					}
					percent={
						<SizePercentInput
							interactionIdentity={sliderInteractionIdentity}
							value={sliderValue}
							onPercentChange={handleSizePercentApply}
							disabled={isFormDisabled || maxSize <= 0}
							ariaLabel={`${t(TRADE_PANEL_LABELS.size)} (%)`}
							ariaDescribedBy={hasDisplayedSizeError ? sizeErrorId : undefined}
							ariaInvalid={hasDisplayedSizeError || undefined}
							frameClassName={cn(
								"h-8 w-16 shrink-0 rounded-[8px] px-2",
								(isFormDisabled || maxSize <= 0) && "opacity-50",
							)}
						/>
					}
				/>
			}
			additional={
				<>
					{scaleOrder && (
						<TradeFormScale
							desktop
							midPrice={midReferencePrice}
							szDecimals={szDecimals}
							marketType={marketType}
							assetId={market?.assetId}
							disabled={isDraftDisabled}
						/>
					)}

					{twapOrder && (
						<TradeFormTwap
							reduceOnly={
								capabilities.hasReduceOnly
									? { checked: reduceOnly, disabled: isResolving || !isConnected, onCheckedChange: setReduceOnly }
									: undefined
							}
							desktop
							priceFieldsDisabled={isDraftDisabled}
							disabled={isFormDisabled}
							triggerPriceInvalid={twapTriggerHasError}
							stopPriceInvalid={twapStopHasError}
							triggerPriceErrorMessage={twapTriggerErrorMessage}
							stopPriceErrorMessage={twapStopErrorMessage}
							side={side}
							quoteToken={quoteToken}
							markPx={markPx}
							assetId={market?.assetId}
							szDecimals={szDecimals}
						/>
					)}
				</>
			}
			options={
				((!twapOrder && capabilities.hasReduceOnly) ||
					(capabilities.hasTpSl && canUseTpSl) ||
					orderType === "limit" ||
					scaleOrder) && (
					<div className="space-y-2 py-0">
						<TradeOptionCheckboxes
							className="flex flex-wrap items-center gap-x-4 gap-y-2.5 text-xs"
							tradingPanel
							reduceOnly={
								capabilities.hasReduceOnly
									? {
											checked: reduceOnly,
											disabled: isResolving || !isConnected,
											onCheckedChange: setReduceOnly,
										}
									: undefined
							}
							tpSl={
								capabilities.hasTpSl && canUseTpSl
									? {
											checked: tpSlEnabled,
											disabled: isFormDisabled,
											onCheckedChange: setTpSlEnabled,
										}
									: undefined
							}
						>
							{(orderType === "limit" || scaleOrder) && (
								<TradeFormTif orderType={orderType} disabled={isFormDisabled} tradingPanel />
							)}
						</TradeOptionCheckboxes>

						{capabilities.hasTpSl && canUseTpSl && tpSlEnabled && (
							<TradeFormTpSl
								showValidation={showTpSlValidation}
								assetId={market?.assetId ?? null}
								marketId={market?.name ?? null}
								referencePrice={price}
								size={sizeValue}
								szDecimals={szDecimals}
								quoteSymbol={getTpSlCollateralSymbol(market)}
								leverage={leverage}
								disabled={isFormDisabled}
							/>
						)}
					</div>
				)
			}
		/>
	);
}

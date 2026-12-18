import { i18n, type MessageDescriptor } from "@lingui/core";
import { msg, t } from "@lingui/core/macro";
import { formatLimitPriceForOrder, formatPriceForOrder, formatSizeForOrder } from "@sairn/hl-core/rounding";
import { DEFAULT_QUOTE_TOKEN, FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { type LimitTif, ORDER_TYPE_MESSAGES, type OrderType, SCALE_SKEW_MAX_DECIMALS } from "@/config/trade";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import type { ForcedOrderReview } from "@/domain/trade/forced-order-review";
import type { OrderFeeQuote } from "@/domain/trade/order-fee-quote";
import { formatDuration, type NumberFormatters, shortenAddress } from "@/lib/format";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { isPositive, toNumber } from "@/lib/trade/numbers";
import { formatOrderSummaryAmount } from "@/lib/trade/order-summary-units";
import {
	isScaleOrderType,
	isTriggerOrderType,
	isTwapOrderType,
	usesLimitPrice as usesLimitPriceForOrder,
} from "@/lib/trade/order-types";
import { getTifOptionLabel } from "@/lib/trade/tif";
import { getTwapStopPriceLabel } from "@/lib/trade/twap-labels";
import type { Side } from "@/lib/trade/types";
import type { TwapTriggerDirection } from "./twap-details";

export type OrderConfirmationTone = "up" | "down";

export interface OrderConfirmationRow {
	key: string;
	label: string;
	value: string;
	tone?: OrderConfirmationTone;
}

export interface OrderConfirmationDraft {
	assetId: number;
	marketLabel: string;
	marketKind: "perp" | "spot";
	isLeveraged: boolean;
	side: Side;
	orderType: OrderType;
	tif: LimitTif;
	baseToken: string;
	szDecimals: number | undefined;
	sizeValue: number;
	sizeForOrder?: string;
	orderValue: number;
	limitPrice: number | null;
	triggerPrice: number | null;
	scaleStartPrice: number | null;
	scaleEndPrice: number | null;
	scaleLevels: number | null;
	scaleSkew: number | null;
	twapMinutes: number | null;
	twapRandomize: boolean;
	twapTriggerPrice: number | null;
	twapTriggerDirection?: TwapTriggerDirection | null;
	twapStopPrice: number | null;
	tpSlEnabled: boolean;
	tpPrice: number | null;
	slPrice: number | null;
	reduceOnly: boolean;
	leverage: number | null;
	marginMode: MarginMode;
	marginRequired: number | null;
	feeQuote: OrderFeeQuote;
	liqPrice: number | null;
	liqWarning: boolean;
	slippagePercent: number;
	/** The quote token of the market; read only by the forced review's order value row. */
	quoteToken?: string;
	/** The protocol price a market order may fill at worst; the forced review shows it and binds the submission to it. */
	worstPrice?: string;
}

const FORCED_REVIEW_ACCOUNT_PREFIX_LENGTH = 6;
const FORCED_REVIEW_ACCOUNT_SUFFIX_LENGTH = 4;

/**
 * The rows of a forced review (an AI draft the user did not type): market, action, size, order
 * value, price and account come first so they fit a small phone without scrolling, then the
 * ordinary order rows, leverage and margin mode, estimated fee, liquidation and the source.
 */
export function buildForcedOrderConfirmationRows(
	draft: OrderConfirmationDraft,
	review: ForcedOrderReview,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
	locale: string,
): OrderConfirmationRow[] {
	const tone: OrderConfirmationTone = draft.side === "buy" ? "up" : "down";
	const marketKindLabel = translate(draft.marketKind === "spot" ? msg`Spot` : msg`Perp`);
	return [
		{ key: "market", label: translate(msg`Market`), value: `${draft.marketLabel} · ${marketKindLabel}` },
		{ key: "action", label: translate(msg`Action`), value: getOrderConfirmationSideLabel(draft, translate), tone },
		{ key: "size", label: translate(msg`Size`), value: getSizeValue(draft, numberFormat), tone },
		{ key: "orderValue", label: translate(TRADE_PANEL_LABELS.orderValue), value: getOrderValue(draft, numberFormat) },
		...getPriceRows(draft, numberFormat, translate, locale),
		...getWorstPriceRows(draft, numberFormat, translate),
		{ key: "account", label: translate(TRADE_PANEL_LABELS.account), value: getAccountValue(review, translate) },
		...getOrderTypeRows(draft, translate),
		...getTpSlRows(draft, numberFormat),
		...getReduceOnlyRows(draft),
		...getLeverageRows(draft, numberFormat, translate),
		{
			key: "fee",
			label: translate(TRADE_PANEL_LABELS.estimatedFee),
			value: numberFormat.formatUSD(draft.feeQuote.totalAmount, { compact: false }),
		},
		...getLiquidationRows(draft, numberFormat),
		{ key: "source", label: translate(msg`Source`), value: translate(msg`AI draft`) },
	];
}

function getOrderValue(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): string {
	if (!isPositive(draft.orderValue)) return FALLBACK_VALUE_PLACEHOLDER;
	return formatOrderSummaryAmount(draft.orderValue, draft.quoteToken ?? DEFAULT_QUOTE_TOKEN, numberFormat);
}

function getWorstPriceRows(
	draft: OrderConfirmationDraft,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
): OrderConfirmationRow[] {
	if (draft.orderType !== "market") return [];
	return [
		{
			key: "worstPrice",
			label: translate(msg`Worst Price`),
			value: formatEstimatedPrice(draft, toNumber(draft.worstPrice), numberFormat),
		},
	];
}

function getAccountValue(review: ForcedOrderReview, translate: (message: MessageDescriptor) => string): string {
	const account = shortenAddress(
		review.accountAddress,
		FORCED_REVIEW_ACCOUNT_PREFIX_LENGTH,
		FORCED_REVIEW_ACCOUNT_SUFFIX_LENGTH,
	);
	const network = translate(review.network === "Mainnet" ? msg`Mainnet` : msg`Testnet`);
	return `${account} · ${network}`;
}

function getLeverageRows(
	draft: OrderConfirmationDraft,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
): OrderConfirmationRow[] {
	if (draft.marketKind !== "perp") return [];
	const label = translate(TRADE_PANEL_LABELS.leverage);
	if (!isPositive(draft.leverage)) return [{ key: "leverage", label, value: FALLBACK_VALUE_PLACEHOLDER }];
	const leverage = numberFormat.formatNumber(draft.leverage, { maximumFractionDigits: 0 });
	const marginMode = translate(draft.marginMode === "isolated" ? msg`Isolated` : TRADE_PANEL_LABELS.cross);
	return [{ key: "leverage", label, value: `${leverage}x · ${marginMode}` }];
}

export function buildOrderConfirmationRows(
	draft: OrderConfirmationDraft,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string = translateOrderMessage,
	locale: string = i18n.locale,
): OrderConfirmationRow[] {
	const tone: OrderConfirmationTone = draft.side === "buy" ? "up" : "down";
	return [
		{ key: "action", label: t`Action`, value: getOrderConfirmationSideLabel(draft, translate), tone },
		...getOrderTypeRows(draft, translate),
		{ key: "size", label: t`Size`, value: getSizeValue(draft, numberFormat), tone },
		...getPriceRows(draft, numberFormat, translate, locale),
		...getTpSlRows(draft, numberFormat),
		...getReduceOnlyRows(draft),
		...getLiquidationRows(draft, numberFormat),
	];
}

function translateOrderMessage(message: MessageDescriptor): string {
	return i18n._(message);
}

export function getOrderConfirmationSideLabel(
	draft: Pick<OrderConfirmationDraft, "marketKind" | "side">,
	translate: (message: MessageDescriptor) => string = translateOrderMessage,
): string {
	if (draft.marketKind === "spot") return translate(draft.side === "buy" ? msg`Buy` : msg`Sell`);
	return translate(draft.side === "buy" ? msg`Long` : msg`Short`);
}

export function getOrderConfirmationSubmitLabel(
	draft: Pick<OrderConfirmationDraft, "marketKind" | "side">,
	translate: (message: MessageDescriptor) => string = translateOrderMessage,
): string {
	if (draft.marketKind === "spot") return getOrderConfirmationSideLabel(draft, translate);
	return translate(draft.side === "buy" ? msg`Buy / Long` : msg`Sell / Short`);
}

function getOrderTypeRows(
	draft: OrderConfirmationDraft,
	translate: (message: MessageDescriptor) => string,
): OrderConfirmationRow[] {
	if (draft.orderType === "market") return [];
	const label = translate(ORDER_TYPE_MESSAGES[draft.orderType]);
	if (isScaleOrderType(draft.orderType)) {
		if (draft.tif === "Gtc") return [{ key: "orderType", label: translate(msg`Type`), value: label }];
		const tifLabel = getTifOptionLabel(draft.tif, translate(msg`Post Only`));
		return [{ key: "orderType", label: translate(msg`Type`), value: `${label} · ${tifLabel}` }];
	}
	if (draft.orderType !== "limit") return [{ key: "orderType", label: t`Type`, value: label }];
	if (draft.tif === "Gtc") return [];
	const tifLabel = getTifOptionLabel(draft.tif, translate(msg`Post Only`));
	return [{ key: "orderType", label: t`Type`, value: `${label} · ${tifLabel}` }];
}

function getMarketExecutionLabel(): string {
	return t({ message: "Market", context: "Order type" });
}

function getSizeValue(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): string {
	if (!isPositive(draft.sizeValue)) return FALLBACK_VALUE_PLACEHOLDER;
	const submittedSize = formatSizeForOrder(draft.sizeForOrder ?? draft.sizeValue, draft.szDecimals ?? 0);
	return numberFormat.formatToken(submittedSize, { decimals: draft.szDecimals, symbol: draft.baseToken });
}

function getPriceRows(
	draft: OrderConfirmationDraft,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
	locale: string,
): OrderConfirmationRow[] {
	if (isTwapOrderType(draft.orderType)) return getTwapPriceRows(draft, numberFormat, translate, locale);
	if (isScaleOrderType(draft.orderType)) return getScalePriceRows(draft, numberFormat);
	if (isTriggerOrderType(draft.orderType)) return getTriggerPriceRows(draft, numberFormat);
	if (usesLimitPriceForOrder(draft.orderType)) {
		return [{ key: "price", label: t`Price`, value: formatSubmittedLimitPrice(draft, numberFormat) }];
	}
	return [{ key: "price", label: t`Price`, value: getMarketExecutionLabel() }];
}

function getTwapPriceRows(
	draft: OrderConfirmationDraft,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
	locale: string,
): OrderConfirmationRow[] {
	const rows: OrderConfirmationRow[] = [
		{ key: "price", label: t`Price`, value: getMarketExecutionLabel() },
		{ key: "twapRuntime", label: t`Runtime`, value: getRuntimeValue(draft.twapMinutes, locale) },
		{ key: "twapRandomize", label: t`Randomize timing`, value: draft.twapRandomize ? t`Yes` : t`No` },
	];
	if (isPositive(draft.twapTriggerPrice)) {
		rows.push({
			key: "twapTrigger",
			label: t`Trigger Price`,
			value: formatTwapTriggerValue(draft, draft.twapTriggerPrice, numberFormat, translate),
		});
	}
	if (isPositive(draft.twapStopPrice)) {
		rows.push({
			key: "twapStop",
			label: getTwapStopPriceLabel(draft.side, { buy: translate(msg`Max Price`), sell: translate(msg`Min Price`) }),
			value: formatSubmittedPrice(draft, draft.twapStopPrice, numberFormat),
		});
	}
	return rows;
}

function formatTwapTriggerValue(
	draft: OrderConfirmationDraft,
	value: number,
	numberFormat: NumberFormatters,
	translate: (message: MessageDescriptor) => string,
): string {
	const triggerPrice = formatSubmittedPrice(draft, value, numberFormat);
	if (draft.twapTriggerDirection === "above") return translate(msg`Activates when mark ≥ ${triggerPrice}`);
	if (draft.twapTriggerDirection === "below") return translate(msg`Activates when mark ≤ ${triggerPrice}`);
	return triggerPrice;
}

function getScalePriceRows(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): OrderConfirmationRow[] {
	return [
		{
			key: "scaleStart",
			label: t`Start Price`,
			value: formatSubmittedPrice(draft, draft.scaleStartPrice, numberFormat),
		},
		{ key: "scaleEnd", label: t`End Price`, value: formatSubmittedPrice(draft, draft.scaleEndPrice, numberFormat) },
		{ key: "scaleLevels", label: t`Number of Orders`, value: formatCount(draft.scaleLevels, numberFormat) },
		{
			key: "scaleSkew",
			label: t`Size Skew`,
			value: formatCount(draft.scaleSkew, numberFormat, SCALE_SKEW_MAX_DECIMALS),
		},
	];
}

function getTriggerPriceRows(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): OrderConfirmationRow[] {
	const limitRow: OrderConfirmationRow = usesLimitPriceForOrder(draft.orderType)
		? { key: "price", label: t`Price`, value: formatSubmittedLimitPrice(draft, numberFormat) }
		: { key: "price", label: t`Price`, value: getMarketExecutionLabel() };
	return [
		{ key: "trigger", label: t`Trigger Price`, value: formatSubmittedPrice(draft, draft.triggerPrice, numberFormat) },
		limitRow,
	];
}

function getTpSlRows(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): OrderConfirmationRow[] {
	if (!draft.tpSlEnabled) return [];
	const rows: OrderConfirmationRow[] = [];
	if (isPositive(draft.tpPrice)) {
		rows.push({
			key: "takeProfit",
			label: t`Take Profit`,
			value: formatSubmittedPrice(draft, draft.tpPrice, numberFormat),
		});
	}
	if (isPositive(draft.slPrice)) {
		rows.push({
			key: "stopLoss",
			label: t`Stop Loss`,
			value: formatSubmittedPrice(draft, draft.slPrice, numberFormat),
		});
	}
	return rows;
}

function getReduceOnlyRows(draft: OrderConfirmationDraft): OrderConfirmationRow[] {
	if (!draft.reduceOnly) return [];
	return [{ key: "reduceOnly", label: t`Reduce Only`, value: t`Yes` }];
}

function getLiquidationRows(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): OrderConfirmationRow[] {
	if (!draft.isLeveraged) return [];
	return [
		{
			key: "liqPrice",
			label: t`Estimated Liquidation Price`,
			value: formatEstimatedPrice(draft, draft.liqPrice, numberFormat),
			tone: draft.liqWarning && isPositive(draft.liqPrice) ? "down" : undefined,
		},
	];
}

function getRuntimeValue(minutes: number | null, locale: string): string {
	if (!isPositive(minutes)) return FALLBACK_VALUE_PLACEHOLDER;
	return formatDuration(Math.round(minutes), { locale });
}

function formatCount(value: number | null, numberFormat: NumberFormatters, maximumFractionDigits = 0): string {
	if (!isPositive(value)) return FALLBACK_VALUE_PLACEHOLDER;
	return numberFormat.formatNumber(value, { maximumFractionDigits });
}

function formatSubmittedPrice(
	draft: OrderConfirmationDraft,
	value: number | null,
	numberFormat: NumberFormatters,
): string {
	if (!isPositive(value)) return FALLBACK_VALUE_PLACEHOLDER;
	const submitted = formatPriceForOrder(value, { assetId: draft.assetId, szDecimals: draft.szDecimals ?? 0 });
	return formatEstimatedPrice(draft, Number(submitted), numberFormat);
}

function formatSubmittedLimitPrice(draft: OrderConfirmationDraft, numberFormat: NumberFormatters): string {
	if (!isPositive(draft.limitPrice)) return FALLBACK_VALUE_PLACEHOLDER;
	const submitted = formatLimitPriceForOrder(
		draft.limitPrice,
		{ assetId: draft.assetId, szDecimals: draft.szDecimals ?? 0 },
		draft.side,
	);
	return formatEstimatedPrice(draft, Number(submitted), numberFormat);
}

function formatEstimatedPrice(
	draft: OrderConfirmationDraft,
	value: number | null,
	numberFormat: NumberFormatters,
): string {
	if (!isPositive(value)) return FALLBACK_VALUE_PLACEHOLDER;
	return numberFormat.formatPrice(value, { szDecimals: draft.szDecimals, marketType: draft.marketKind });
}

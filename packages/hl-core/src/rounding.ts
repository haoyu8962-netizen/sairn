import Big from "big.js";
import { isSpotAssetId } from "./asset-id.ts";
import { type Numeric, toBig } from "./decimal.ts";
import { HL_PERP_PRICE_MAX_DECIMALS, HL_PRICE_MAX_DECIMALS, HL_PRICE_MAX_SIG_FIGS } from "./trading-rules.ts";

export type OrderSide = "buy" | "sell";

export interface FrontendMarketPriceParams {
	assetId: number;
	side: OrderSide;
	szDecimals: number;
	markPx: Numeric;
	slippageBps: Numeric;
}

export function isValidSizeDecimalsForAsset(assetId: number, szDecimals: number): boolean {
	if (!Number.isSafeInteger(assetId) || assetId < 0 || !Number.isSafeInteger(szDecimals) || szDecimals < 0) {
		return false;
	}
	const maxDecimals = isSpotAssetId(assetId) ? HL_PRICE_MAX_DECIMALS : HL_PERP_PRICE_MAX_DECIMALS;
	return szDecimals <= maxDecimals;
}

/**
 * The price a FrontendMarket order is sent at: the reference price moved by the slippage limit,
 * rounded back toward the reference so the limit the user confirmed is never exceeded.
 */
export function getFrontendMarketOrderPrice(params: FrontendMarketPriceParams): string {
	const markPx = toBig(params.markPx);
	const slippageBps = toBig(params.slippageBps);
	let orderPrice = Big(0);

	if (markPx?.gt(0) && slippageBps?.gte(0)) {
		const slippage = slippageBps.div(10000);
		const multiplier = params.side === "buy" ? Big(1).plus(slippage) : Big(1).minus(slippage);
		orderPrice = markPx.times(multiplier);
	}
	const roundingMode = params.side === "buy" ? Big.roundDown : Big.roundUp;
	return formatPriceForOrderWithRounding(orderPrice, params, roundingMode);
}

/**
 * Format a price to Hyperliquid's tick rules: at most 5 significant figures, capped by the
 * market's `MAX_DECIMALS - szDecimals` rule when metadata is available. Big.js based so the magnitude (via `.e`) and rounding (via
 * `toFixed`) are exact — no `Math.log10`/`Math.round` float error — and it accepts a Big/string
 * directly so callers don't lose precision by converting to a number first.
 */
export interface PriceFormatOptions {
	assetId: number;
	szDecimals: number;
}

export function formatPriceForOrder(value: Numeric, options?: PriceFormatOptions): string {
	return formatPriceForOrderWithRounding(value, options, Big.roundHalfUp);
}

/**
 * A limit price is the user's bound, so any rounding goes toward the side that keeps it: down for
 * a buy, up for a sell. The form already rejects a limit price that is not on the tick.
 */
export function formatLimitPriceForOrder(
	value: Numeric,
	options: PriceFormatOptions | undefined,
	side: OrderSide,
): string {
	return formatPriceForOrderWithRounding(value, options, side === "buy" ? Big.roundDown : Big.roundUp);
}

/**
 * Returns a valid order price next to `value` when `value` itself is not on the market's tick, or
 * null when it is (or cannot be checked). The example is rounded toward the bound of `side`, or
 * down without a side, as the official terminal does.
 */
export function getOffTickPriceExample(value: Numeric, options: PriceFormatOptions, side?: OrderSide): string | null {
	const price = toBig(value);
	if (!price?.gt(0) || !isValidSizeDecimalsForAsset(options.assetId, options.szDecimals)) return null;
	const example = formatPriceForOrderWithRounding(price, options, side === "sell" ? Big.roundUp : Big.roundDown);
	if (toBig(example)?.eq(price)) return null;
	return example === "0" ? formatPriceForOrderWithRounding(price, options, Big.roundUp) : example;
}

function formatPriceForOrderWithRounding(
	value: Numeric,
	options: PriceFormatOptions | undefined,
	roundingMode: Big.RoundingMode,
): string {
	const price = toBig(value);
	if (!price || price.lte(0)) return "0";
	if (options && !isValidSizeDecimalsForAsset(options.assetId, options.szDecimals)) return "0";

	// price.e is the exponent of the most significant digit, so integerDigits = e + 1.
	const integerDigits = price.e + 1;
	let decimals = price.gte(1)
		? Math.max(0, HL_PRICE_MAX_SIG_FIGS - integerDigits)
		: HL_PRICE_MAX_SIG_FIGS - integerDigits;
	const protocolMaxDecimals = options
		? Math.max(
				0,
				(isSpotAssetId(options.assetId) ? HL_PRICE_MAX_DECIMALS : HL_PERP_PRICE_MAX_DECIMALS) - options.szDecimals,
			)
		: HL_PRICE_MAX_DECIMALS;
	decimals = Math.min(decimals, protocolMaxDecimals);

	const fixed = price.toFixed(decimals, roundingMode);
	if (decimals === 0) return fixed;
	return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function formatSizeForOrder(size: Numeric, szDecimals: number): string {
	const sizeValue = toBig(size);
	if (!sizeValue || !Number.isSafeInteger(szDecimals) || szDecimals < 0 || szDecimals > HL_PRICE_MAX_DECIMALS) {
		return "0";
	}
	const fixed = sizeValue.round(szDecimals, Big.roundDown).toFixed(szDecimals);
	if (!fixed.includes(".")) return fixed;
	return fixed.replace(/\.?0+$/, "");
}

/**
 * The size a quote amount buys at `price`, floored to the market's size decimals; "0" without a positive amount
 * or price. Both the order form's quote mode and a drafted notional convert this way.
 */
export function convertQuoteToSize(quoteAmount: Numeric, price: Numeric, szDecimals: number): string {
	const amount = toBig(quoteAmount);
	if (!amount || amount.lte(0)) return "0";
	const px = toBig(price);
	if (!px || px.lte(0)) return "0";
	return amount.div(px).round(szDecimals, Big.roundDown).toFixed();
}

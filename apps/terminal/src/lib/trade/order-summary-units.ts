import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { getBaseQuoteFromPairName } from "@/domain/market/display";
import type { FormatPriceOptions, NumberFormatters } from "@/lib/format";
import type { MarketKind } from "@/lib/hyperliquid";
import { toBig } from "@/lib/trade/numbers";

interface OrderSummaryMarket {
	pairName?: string | null;
	kind?: MarketKind | null;
}

/**
 * The token an order-entry summary writes its prices and amounts in: the quote of the selected
 * market's pair name, as the phone summary's Order Value and Margin Req. rows already do
 * (`priceUnitLabel`), and USDC while the market has not loaded.
 */
export function getOrderSummaryQuoteSymbol(market: OrderSummaryMarket | null | undefined): string {
	return getBaseQuoteFromPairName(market?.pairName, market?.kind).quoteToken || DEFAULT_QUOTE_TOKEN;
}

/**
 * A price in an order-entry summary: dollars for a USDC market (unchanged), a bare number for a
 * market quoted in another token, as the position row and dialogs write a non-USDC price
 * (`getCollateralPriceStyle`).
 */
export function formatOrderSummaryPrice(
	value: number,
	quoteSymbol: string,
	options: FormatPriceOptions,
	numberFormat: Pick<NumberFormatters, "formatPrice">,
): string {
	if (quoteSymbol === DEFAULT_QUOTE_TOKEN) return numberFormat.formatPrice(value, options);
	return numberFormat.formatPrice(value, { ...options, style: "decimal" });
}

/**
 * An amount in an order-entry summary: dollars for a USDC market (unchanged), two decimals and the
 * quote token otherwise. Bound tiny amounts explicitly so a nonzero estimate never reads as zero.
 */
export function formatOrderSummaryAmount(
	value: number | string,
	quoteSymbol: string,
	numberFormat: Pick<NumberFormatters, "formatQuoteAmount" | "formatUSD">,
): string {
	if (quoteSymbol === DEFAULT_QUOTE_TOKEN) return numberFormat.formatUSD(value, { compact: false });
	const amount = toBig(value);
	if (amount && !amount.eq(0) && amount.abs().lt("0.01")) {
		const bound = amount.lt(0) ? ">" : "<";
		return (
			bound + numberFormat.formatQuoteAmount(amount.lt(0) ? -0.01 : 0.01, quoteSymbol, { compact: false, decimals: 2 })
		);
	}
	return numberFormat.formatQuoteAmount(value, quoteSymbol, { compact: false, decimals: 2 });
}

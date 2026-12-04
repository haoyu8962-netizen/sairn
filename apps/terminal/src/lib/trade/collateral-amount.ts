import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import type { FormatOptions, NumberFormatters } from "@/lib/format";
import type { UnifiedMarket } from "@/lib/hyperliquid";

/**
 * The token a perpetual on `coin` settles in (its positions, margin, PNL and funding), or null when
 * the catalog cannot tell: a HIP-3 market that is no longer listed, has not loaded yet, or whose
 * quote token has not loaded. A HIP-3 amount is never labelled USDC by guess; main-DEX perpetuals
 * always settle in USDC.
 */
export function getCollateralSymbol(coin: string, market: UnifiedMarket | undefined): string | null {
	if (market?.kind === "builderPerp") return market.quoteToken?.displayName ?? null;
	if (market) return DEFAULT_QUOTE_TOKEN;
	return coin.includes(":") ? null : DEFAULT_QUOTE_TOKEN;
}

/**
 * An amount a position settles in its collateral (PNL, margin, funding): US dollars for USDC
 * markets, an amount of the collateral token otherwise, and a bare two-decimal number when the
 * collateral is unknown (`getCollateralSymbol` returned null).
 */
export function formatCollateralAmount(
	value: string | number | null | undefined,
	collateralSymbol: string | null,
	numberFormat: Pick<NumberFormatters, "formatQuoteAmount" | "formatUSD">,
	options: FormatOptions = {},
): string {
	if (collateralSymbol === DEFAULT_QUOTE_TOKEN) {
		return numberFormat.formatUSD(value, { compact: false, currencyDisplay: "narrowSymbol", ...options });
	}
	return numberFormat.formatQuoteAmount(value, collateralSymbol ?? "", { compact: false, decimals: 2, ...options });
}

/** The protocol name of a funding payment's collateral (`USDT0`, not its display name `USDT`), as CSV exports write it (ADR 0048). */
export function getFundingCollateralToken(coin: string, market: UnifiedMarket | undefined): string | null {
	if (market?.kind === "builderPerp") return market.quoteToken?.name ?? null;
	if (market) return DEFAULT_QUOTE_TOKEN;
	return coin.includes(":") ? null : DEFAULT_QUOTE_TOKEN;
}

/**
 * The number style of a market price in a position's collateral: dollars for USDC, a bare number
 * otherwise, as the positions row writes it (a HIP-3 price is not in dollars, and an unknown
 * collateral is not guessed).
 */
export function getCollateralPriceStyle(collateralSymbol: string | null): "currency" | "decimal" {
	return collateralSymbol === DEFAULT_QUOTE_TOKEN ? "currency" : "decimal";
}

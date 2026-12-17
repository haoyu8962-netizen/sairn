export const ORDER_MIN_NOTIONAL_USD = 10;
export const QUOTE_SIZE_INPUT_MAX_DECIMALS = 2;

// HL tick-size protocol: prices must carry at most 5 significant figures.
export const HL_PRICE_MAX_SIG_FIGS = 5;
export const HL_PERP_PRICE_MAX_DECIMALS = 6;
export const HL_PRICE_MAX_DECIMALS = 8;

export const DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT = 2.5;

/**
 * How far a drafted limit price may sit on the losing side of the fresh mark and mid prices, as a fraction:
 * buying above them or selling below them. Selling spot back to USDC and reduce-only orders exit a position,
 * so they get the wider bound (plan §15.2).
 */
export const DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION = "0.01";
export const DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION = "0.03";

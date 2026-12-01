import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { OrderParameters, TwapOrderParameters } from "@nktkas/hyperliquid";

export const QUICK_PERCENT_OPTIONS = [25, 50, 100, 200, 400] as const;
export const TP_QUICK_PERCENT_OPTIONS = [25, 50, 100, 200] as const;
export const SL_QUICK_PERCENT_OPTIONS = [5, 10, 25, 50] as const;

/** The official terminal hides balances under $5 when Hide Small Balances is on, HYPE excepted. */
export const SMALL_BALANCE_THRESHOLD_USD = 5;
export const MAX_HISTORY_ROWS = 200;
export const RECENT_ACCOUNT_HISTORY_ROWS = 30;
export const RECENT_FUNDING_ROWS = 30;
export const TWAP_HISTORY_PAGE_SIZE = 200;
export const MAX_TWAP_HISTORY_ROWS = 2000;
export const LIQ_WARNING_PROXIMITY = 0.1;

export const ORDER_MIN_NOTIONAL_USD = 10;
export const ORDER_FEE_RATE_TAKER = 0.00045;
export const ORDER_FEE_RATE_MAKER = 0.00015;
export const ORDER_FEE_RATE_SPOT_TAKER = 0.0007;
export const ORDER_FEE_RATE_SPOT_MAKER = 0.0004;
export const QUOTE_SIZE_INPUT_MAX_DECIMALS = 2;

/** Distance ratio below which the estimated liquidation price is flagged as too close. */
export const LIQ_WARNING_THRESHOLD = 0.05;
export const BPS_PER_UNIT = 10000;

// HL tick-size protocol: prices must carry at most 5 significant figures.
export const HL_PRICE_MAX_SIG_FIGS = 5;
export const HL_PERP_PRICE_MAX_DECIMALS = 6;
export const HL_PRICE_MAX_DECIMALS = 8;
/** Leverage ceiling below which `getDefaultLeverage` returns the max instead of halving. */
export const DEFAULT_LEVERAGE_FALLBACK = 5;

export const TWAP_MINUTES_MIN = 5;
export const TWAP_MINUTES_MAX = 7 * 24 * 60;
export const TWAP_MIN_NOTIONAL_USD = 100;
export const TWAP_SUBORDER_INTERVAL_SECONDS = 30;
export const SCALE_LEVELS_MIN = 2;
export const SCALE_LEVELS_MAX = 100;
export const SCALE_SKEW_DEFAULT = 1;
export const SCALE_SKEW_MIN = 0.01;
export const SCALE_SKEW_MAX = 100;
export const SCALE_SKEW_MAX_DECIMALS = 4;

export const DEFAULT_MAX_LEVERAGE = 50;
export const MARKET_LEVERAGE_HARD_MAX = 100;
export const DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT = 2.5;
export const MARKET_ORDER_SLIPPAGE_MIN_PERCENT = 0.1;
export const MARKET_ORDER_SLIPPAGE_MAX_PERCENT = 5;
export const TRIGGER_MARKET_SLIPPAGE_BPS = 1000;
export const DEFAULT_LEVERAGE_BY_MODE = { cross: 10, isolated: 10 } as const;

export const POSITIONS_TABS = [
	{ value: "balances", label: msg`Balances` },
	{ value: "positions", label: msg`Positions` },
	{ value: "orders", label: msg`Open Orders` },
	{ value: "twap", label: msg`TWAP` },
	{ value: "history", label: msg`Trade History` },
	{ value: "funding", label: msg`Funding Payments` },
	{ value: "orders-history", label: msg`Order History` },
] as const;

export const MOBILE_POSITIONS_TABS = [
	POSITIONS_TABS[0],
	POSITIONS_TABS[1],
	{ value: "orders", label: msg`Orders` },
	POSITIONS_TABS[3],
	POSITIONS_TABS[4],
	POSITIONS_TABS[5],
	POSITIONS_TABS[6],
] as const;

export type MobilePositionsTabValue = (typeof MOBILE_POSITIONS_TABS)[number]["value"];

export const ORDER_TYPES = [
	"market",
	"limit",
	"stopMarket",
	"stopLimit",
	"takeProfitMarket",
	"takeProfitLimit",
	"twap",
	"scale",
] as const;

export type OrderType = (typeof ORDER_TYPES)[number];
export const ORDER_TYPE_MESSAGES = {
	market: msg({ message: "Market", context: "Order type" }),
	limit: msg({ message: "Limit", context: "Order type" }),
	stopMarket: msg`Stop Market`,
	stopLimit: msg`Stop Limit`,
	takeProfitMarket: msg`Take Profit Market`,
	takeProfitLimit: msg`Take Profit Limit`,
	twap: msg`TWAP`,
	scale: msg`Scale`,
} satisfies Record<OrderType, MessageDescriptor>;

export const COMPACT_ORDER_TYPE_MESSAGES = {
	takeProfitMarket: msg({ message: "TP Market", context: "Compact order type" }),
	takeProfitLimit: msg({ message: "TP Limit", context: "Compact order type" }),
} satisfies Partial<Record<OrderType, MessageDescriptor>>;

export function getCompactOrderTypeMessage(type: OrderType): MessageDescriptor | undefined {
	return type === "takeProfitMarket" || type === "takeProfitLimit" ? COMPACT_ORDER_TYPE_MESSAGES[type] : undefined;
}

export type AdvancedOrderType = Exclude<OrderType, "market" | "limit">;
export type AdvancedOrderGroup = "trigger" | "execution";
export type ExchangeOrder = OrderParameters["orders"][number];
export type TwapOrderParams = TwapOrderParameters;

type OrderTypeSpec = ExchangeOrder["t"];
export type LimitTif = Extract<OrderTypeSpec, { limit: unknown }>["limit"]["tif"];

export const TIF_OPTIONS: Record<"Gtc" | "Ioc" | "Alo", { label: string }> = {
	Gtc: { label: "GTC" },
	Ioc: { label: "IOC" },
	Alo: { label: "Post Only" },
};

export const ADVANCED_ORDER_TYPES: AdvancedOrderType[] = [
	"stopMarket",
	"stopLimit",
	"takeProfitMarket",
	"takeProfitLimit",
	"twap",
	"scale",
];

export const ADVANCED_ORDER_GROUPS: Record<AdvancedOrderType, AdvancedOrderGroup> = {
	stopMarket: "trigger",
	stopLimit: "trigger",
	takeProfitMarket: "trigger",
	takeProfitLimit: "trigger",
	twap: "execution",
	scale: "execution",
};

export const SPOT_ALLOWED_TYPES: AdvancedOrderType[] = ["twap", "scale"];

export const OPEN_ORDER_TYPE_PREFIXES = {
	takeProfit: "Take Profit",
	stop: "Stop",
} as const;

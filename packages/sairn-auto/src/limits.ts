import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { DRAFT_SPOT_PAIRS } from "@sairn/hl-core/order-link";
import {
	DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION,
	DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION,
	ORDER_MIN_NOTIONAL_USD,
} from "@sairn/hl-core/trading-rules";

const SECOND = 1_000;
const HOUR = 60 * 60 * SECOND;

/** The operator's hard limits (2026-12-19). A local setting can only lower them. */
export const HARD_MAX_ORDER_USD = "1000";
export const HARD_MAX_DAILY_BUY_USD = "3000";
export const HARD_MAX_DAILY_BUY_ORDERS = 50;
export const HARD_MAX_DAILY_BUY_SENDS = 200;

/** A smaller buy could fall below the exchange's 10 USD minimum and not be sellable again. */
export const MIN_BUY_USD = "12";
export const MIN_SELL_USD = String(ORDER_MIN_NOTIONAL_USD);

/** How far a limit price may be worse than the mark and than the mid price, as a fraction. */
export const BUY_PRICE_BAND = DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION;
export const SELL_PRICE_BAND = DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION;

export const USAGE_WINDOW_MS = 24 * HOUR;
export const MIN_BUY_INTERVAL_MS = 5 * SECOND;
/** Below this many requests left for the address, only risk-reducing actions are sent. */
export const MIN_REQUEST_BUDGET = 1_000;

export const SNAPSHOT_MAX_AGE_MS = 5 * SECOND;
/** From the first question about an order to its signature: the most that the reads and a slow disk may take. */
export const PREPARATION_MAX_AGE_MS = 20 * SECOND;
export const CLOCK_SAMPLE_MAX_AGE_MS = 60 * SECOND;
/** A time answer that took longer says too little about the moment it was given. */
export const CLOCK_SAMPLE_MAX_ROUND_TRIP_MS = 2 * SECOND;
export const CLOCK_MAX_DIVERGENCE_MS = 1 * SECOND;

/** The exchange refuses an action it has not accepted by then. */
export const ACTION_LIFETIME_MS = 15 * SECOND;
/** An action with less time left than this is not sent. */
export const ACTION_MIN_REMAINING_MS = 5 * SECOND;
/** How long after an action's expiry it is taken as no longer able to execute. */
export const ACTION_SETTLE_MARGIN_MS = 5 * SECOND;
/** How long the executor waits for an answer before the outcome counts as unknown. */
export const SEND_TIMEOUT_MS = 20 * SECOND;
/**
 * Looking up unresolved orders before anything else, and asking for the authorization's end when an executor opens and
 * before a sell. Neither may hold up a sell for long, so an answer that takes longer is dropped.
 */
export const SETTLE_TIMEOUT_MS = 2 * SECOND;
/** Each group of reads that nothing goes on without: an order's ID, a buy's permissions, then all the rest together. */
export const READ_TIMEOUT_MS = 5 * SECOND;

/** No buys in the last 24 hours of an authorization, so there is time to renew it. */
export const NO_BUY_BEFORE_EXPIRY_MS = 24 * HOUR;

export interface Limits {
	maxOrderUsd: string;
	maxDailyBuyUsd: string;
	maxDailyBuyOrders: number;
	maxDailyBuySends: number;
	/** Market IDs (`spot:BTC/USDC`) that may be bought. Selling stays possible on every pinned market. */
	markets: readonly string[];
}

export function hardLimits(network: DraftNetwork): Limits {
	return {
		maxOrderUsd: HARD_MAX_ORDER_USD,
		maxDailyBuyUsd: HARD_MAX_DAILY_BUY_USD,
		maxDailyBuyOrders: HARD_MAX_DAILY_BUY_ORDERS,
		maxDailyBuySends: HARD_MAX_DAILY_BUY_SENDS,
		markets: Object.keys(DRAFT_SPOT_PAIRS[network]),
	};
}

export type LimitSettingProblem =
	| "not-json"
	| "not-an-object"
	| "unknown-key"
	| "repeated-key"
	| "invalid-value"
	| "above-hard-limit";

export class LimitSettingsError extends Error {
	readonly problem: LimitSettingProblem;
	readonly key: string | null;

	constructor(problem: LimitSettingProblem, key: string | null = null) {
		super(key === null ? problem : `${problem}: ${key}`);
		this.name = "LimitSettingsError";
		this.problem = problem;
		this.key = key;
	}
}

const AMOUNT_KEYS = ["maxOrderUsd", "maxDailyBuyUsd"] as const;
const COUNT_KEYS = ["maxDailyBuyOrders", "maxDailyBuySends"] as const;

function readAmount(key: string, value: unknown, hardLimit: string): string {
	const amount = typeof value === "string" ? readBoundedDecimal(value) : null;
	if (!amount?.gt(0) || !amount.round(2).eq(amount)) throw new LimitSettingsError("invalid-value", key);
	if (amount.gt(hardLimit)) throw new LimitSettingsError("above-hard-limit", key);
	return amount.toFixed();
}

function readCount(key: string, value: unknown, hardLimit: number): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
		throw new LimitSettingsError("invalid-value", key);
	}
	if (value > hardLimit) throw new LimitSettingsError("above-hard-limit", key);
	return value;
}

function readMarkets(value: unknown, allowed: readonly string[]): readonly string[] {
	if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
		throw new LimitSettingsError("invalid-value", "markets");
	}
	if (value.some((entry) => !allowed.includes(entry))) throw new LimitSettingsError("above-hard-limit", "markets");
	return allowed.filter((entry) => value.includes(entry));
}

/**
 * The limits in force: the hard limits, lowered by the text of a local `config.json`. Anything it cannot read, does
 * not know or finds above a hard limit is an error, never ignored, so a typo cannot leave a higher limit in force.
 */
export function readLimits(network: DraftNetwork, text: string | null): Limits {
	const hard = hardLimits(network);
	if (text === null) return hard;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new LimitSettingsError("not-json");
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		throw new LimitSettingsError("not-an-object");
	}
	const settings = parsed as Record<string, unknown>;
	const keys = Object.keys(settings);
	// JSON takes the last of two entries with the same name, which could be the higher one.
	if ((text.match(/"[^"]*"\s*:/g) ?? []).length > keys.length) throw new LimitSettingsError("repeated-key");
	const limits: Limits = { ...hard };
	for (const [key, value] of Object.entries(settings)) {
		const amountKey = AMOUNT_KEYS.find((name) => name === key);
		const countKey = COUNT_KEYS.find((name) => name === key);
		if (amountKey) limits[amountKey] = readAmount(key, value, hard[amountKey]);
		else if (countKey) limits[countKey] = readCount(key, value, hard[countKey]);
		else if (key === "markets") limits.markets = readMarkets(value, hard.markets);
		else throw new LimitSettingsError("unknown-key", key);
	}
	return limits;
}

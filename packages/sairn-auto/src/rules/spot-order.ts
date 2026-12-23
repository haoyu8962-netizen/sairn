import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import { convertQuoteToSize, formatSizeForOrder } from "@sairn/hl-core/rounding";
import Big from "big.js";
import type { AccountFill, TokenBalance } from "../exchange-port.ts";
import type { OrderAttempt } from "../journal/ledger.ts";
import { type Limits, MIN_BUY_INTERVAL_MS, MIN_BUY_USD, MIN_SELL_USD } from "../limits.ts";
import { refuse } from "../refusal.ts";
import type { OrderRequest } from "../request.ts";
import { addUncountedBuys } from "./activity.ts";
import type { SpotMarket } from "./market.ts";
import { type ReferencePrices, resolveLimitPrice } from "./price.ts";
import { readUsage } from "./usage.ts";

export interface PlannedOrder {
	size: string;
	limitPrice: string;
	/** Size times limit price: the most a buy can cost, the least a full sell brings. */
	notional: string;
}

export interface PlanInput {
	request: OrderRequest;
	market: SpotMarket;
	references: ReferencePrices;
	balances: readonly TokenBalance[];
	/** Every order in the journal. */
	orders: readonly OrderAttempt[];
	/** What the account traded in the last 24 hours; nothing for a sell, which has no limit. */
	fills: readonly AccountFill[];
	limits: Limits;
	/** Exchange time. */
	now: number;
	/** This computer's time. */
	wallNow: number;
}

function resolveSize(request: OrderRequest, limitPrice: Big, market: SpotMarket): Big {
	const { unit, value } = request.amount;
	if (unit === "notional") return Big(convertQuoteToSize(value, limitPrice, market.szDecimals));
	const rounded = formatSizeForOrder(value, market.szDecimals);
	if (!Big(rounded).eq(value)) {
		return refuse("SIZE_PRECISION", { size: value, maxDecimals: String(market.szDecimals), example: rounded });
	}
	return Big(value);
}

/** Total minus hold of one token; a token the account does not list is a balance of zero. */
export function freeBalance(balances: readonly TokenBalance[], token: number): Big {
	const entries = balances.filter((balance) => balance.token === token);
	if (entries.length === 0) return Big(0);
	const total = readBoundedDecimal(entries[0].total);
	const hold = readBoundedDecimal(entries[0].hold);
	if (entries.length > 1 || !total || !hold || total.lt(0) || hold.lt(0)) {
		return refuse("DATA_UNAVAILABLE", { source: "account" });
	}
	const free = total.minus(hold);
	return free.gt(0) ? free : Big(0);
}

function checkBuyLimits(notional: Big, { limits, orders, fills, now, wallNow }: PlanInput): void {
	if (notional.gt(limits.maxOrderUsd)) {
		refuse("ORDER_LIMIT", { notional: notional.toFixed(), limit: limits.maxOrderUsd });
	}
	const usage = addUncountedBuys(readUsage(orders, now, wallNow), fills, orders);
	if (usage.spentUsd.plus(notional).gt(limits.maxDailyBuyUsd)) {
		refuse("DAILY_LIMIT", {
			notional: notional.toFixed(),
			used: usage.spentUsd.toFixed(),
			limit: limits.maxDailyBuyUsd,
		});
	}
	if (usage.orders + 1 > limits.maxDailyBuyOrders) {
		refuse("TOO_FREQUENT", { rule: "orders", used: String(usage.orders), limit: String(limits.maxDailyBuyOrders) });
	}
	if (usage.sends + 1 > limits.maxDailyBuySends) {
		refuse("TOO_FREQUENT", { rule: "sends", used: String(usage.sends), limit: String(limits.maxDailyBuySends) });
	}
	const wait = MIN_BUY_INTERVAL_MS - usage.sinceLast;
	if (wait > 0) refuse("TOO_FREQUENT", { rule: "interval" }, wait);
}

/** Turns a request into the exact order to send, or refuses it. */
export function planSpotOrder(input: PlanInput): PlannedOrder {
	const { request, market, references, balances } = input;
	const isBuy = request.side === "buy";
	const limitPrice = resolveLimitPrice(request.side, request.limitPrice, references, market);
	const size = resolveSize(request, limitPrice, market);
	const notional = size.times(limitPrice);
	const minimum = isBuy ? MIN_BUY_USD : MIN_SELL_USD;
	if (notional.lt(minimum)) {
		const isRounded = request.amount.unit === "notional";
		refuse("BELOW_MINIMUM", { notional: notional.toFixed(), minimum, isRounded: String(isRounded) });
	}
	if (isBuy) checkBuyLimits(notional, input);
	const needed = isBuy ? notional : size;
	const available = freeBalance(balances, isBuy ? market.quoteToken : market.baseToken);
	if (needed.gt(available)) {
		refuse("INSUFFICIENT_BALANCE", { needed: needed.toFixed(), available: available.toFixed() });
	}
	return { size: size.toFixed(), limitPrice: limitPrice.toFixed(), notional: notional.toFixed() };
}

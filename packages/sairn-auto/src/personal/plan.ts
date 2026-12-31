import { createAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { convertQuoteToSize, formatLimitPriceForOrder, formatSizeForOrder } from "@sairn/hl-core/rounding";
import { ORDER_MIN_NOTIONAL_USD } from "@sairn/hl-core/trading-rules";
import Big from "big.js";
import type { Capacity, Instrument, Leverage, OpenOrder, Quote, Snapshot } from "../hyperliquid/personal-snapshots.ts";
import {
	checkedPrice,
	checkMarketable,
	checkStopDistance,
	MAX_SHORT_STOP_FACTOR,
	MIN_OPENING_STOP_USDC,
	tradePrice,
} from "../personal-prices.ts";
import { ACTIONS, ensure, type Intent, validInput } from "./contract.ts";
import type { ActiveProfile, Policy } from "./profile.ts";

interface Common {
	intent: Intent;
	coin: string;
	asset: number;
	position: string;
}
export type Plan = Common &
	(
		| { type: "cancel"; target: OpenOrder }
		| { type: "updateLeverage"; before: Leverage; after: Leverage }
		| {
				type: "order";
				buy: boolean;
				limitPrice: string;
				size: string;
				reduceOnly: boolean;
				cloid: string;
				orderType: { limit: { tif: "Ioc" } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: "tp" | "sl" } };
				stop?: { price: string; trigger: string; cloid: string };
				currentLeverage?: Leverage;
		  }
	);
export interface Decision {
	plan: Plan;
	/** Notional at the higher of the current mark and the approved price, not execution proceeds. */
	estimate: string;
	charge: string;
}
export interface Inputs {
	market: Instrument;
	account: Snapshot;
	quote?: Quote;
	capacity?: Capacity;
}

export function increasesRisk(intent: Intent) {
	return (
		intent.action === "buy_spot" ||
		intent.action === "open_long" ||
		intent.action === "open_short" ||
		intent.action === "set_leverage"
	);
}

function maximum(a: string, b: string) {
	return Big(a).gt(b) ? a : b;
}
function triggerTerms(intent: Intent, m: Instrument, buy: boolean, mark: string) {
	const triggerPx = checkedPrice(m, intent.triggerPrice as string);
	const tp = intent.action === "take_profit";
	const above = tp !== buy;
	ensure(
		above ? Big(triggerPx).gt(mark) : Big(triggerPx).lt(mark),
		"TRIGGER_SIDE",
		"触发价在当前标记价的错误一侧，可能立即触发。",
	);
	const isMarket = intent.limitPrice === undefined;
	const limitPrice = intent.limitPrice
		? checkedPrice(m, intent.limitPrice)
		: formatLimitPriceForOrder(Big(triggerPx).times(buy ? "1.1" : "0.9"), m, buy ? "buy" : "sell");
	const limit = Big(limitPrice),
		trigger = Big(triggerPx);
	ensure(
		limit.gt(0) &&
			(buy
				? limit.gte(trigger) && limit.lte(trigger.times("1.1"))
				: limit.lte(trigger) && limit.gte(trigger.times("0.9"))),
		"TRIGGER_LIMIT",
		"止盈止损限价必须在触发方向允许成交，最大价差 10%。",
	);
	return { limitPrice, orderType: { trigger: { isMarket, triggerPx, tpsl: tp ? ("tp" as const) : ("sl" as const) } } };
}
function checkedSize(m: Instrument, size: string) {
	const rounded = formatSizeForOrder(size, m.szDecimals);
	ensure(
		Big(rounded).gt(0) && Big(rounded).eq(size),
		"SIZE_TICK",
		"数量为零或不符合该市场精度，不自动放大或截断指定数量。",
	);
	return rounded;
}
function activeLeverage(capacity: Capacity): Leverage {
	return { marginMode: capacity.marginMode, leverage: capacity.leverage };
}

export function isProtected(account: Snapshot, coin: string, expected?: string): boolean {
	const pos = account.positions.find((p) => p.coin === coin);
	if (!pos || Big(pos.size).eq(0)) return false;
	const size = Big(pos.size);
	return account.orders.some(
		(o) =>
			o.coin === coin &&
			o.kind === "Stop Market" &&
			o.reduceOnly &&
			o.buy === size.lt(0) &&
			o.triggerPrice !== undefined &&
			(!expected || Big(o.triggerPrice).eq(expected)) &&
			// Position TP/SL uses zero original size to follow the entire position.
			((o.isPositionTpsl && Big(o.originalSize).eq(0)) || Big(o.size).gte(size.abs())) &&
			(!pos.liquidationPrice ||
				(size.lt(0) ? Big(o.triggerPrice).lt(pos.liquidationPrice) : Big(o.triggerPrice).gt(pos.liquidationPrice))),
	);
}

export { MIN_OPENING_STOP_USDC };

/** Necessary bounds only. Actual prices, lot sizes and prior usage may be more restrictive. */
export function openingLimitWarning(policy: Policy) {
	if (!policy.markets.some((market) => market.startsWith("perp:"))) return "";
	const cap = Big(policy.maxOrder);
	const warnings: string[] = [];
	if (cap.times(MAX_SHORT_STOP_FACTOR).lt(MIN_OPENING_STOP_USDC)) {
		warnings.push(
			`当前单笔上限下，永续开多和开空都无法满足 ${MIN_OPENING_STOP_USDC} USDC 的最低止损金额。仍可查询、减仓和撤销独立限价单。`,
		);
	} else if (cap.lte(MIN_OPENING_STOP_USDC)) {
		warnings.push(
			`当前单笔上限不高于 ${MIN_OPENING_STOP_USDC} USDC，无法通过永续开多的止损检查。开空也可能受止损金额限制。`,
		);
	}
	// A long costs strictly more than the stop minimum, a short at least minimum / factor.
	if (
		Big(policy.maxDaily)
			.times(MAX_SHORT_STOP_FACTOR)
			.lte(Big(MAX_SHORT_STOP_FACTOR).plus(1).times(MIN_OPENING_STOP_USDC))
	) {
		warnings.push("滚动 24 小时上限不足以在同一窗口内开多、开空各一次。平仓不会返还额度。");
	}
	return warnings.join("\n");
}

function openingStop(
	p: ActiveProfile,
	intent: Intent,
	m: Instrument,
	q: Quote,
	buy: boolean,
	price: string,
	amount: Big,
) {
	const terms = triggerTerms(
		{ action: "stop_loss", market: m.id, requestId: intent.requestId, triggerPrice: intent.stopLoss },
		m,
		!buy,
		q.mark,
	);
	const trigger = terms.orderType.trigger.triggerPx;
	checkStopDistance(buy, q, price, trigger);
	ensure(
		amount.times(trigger).gte(MIN_OPENING_STOP_USDC),
		"STOP_MIN",
		`止损价对应的仓位至少须为 ${MIN_OPENING_STOP_USDC} USDC。`,
	);
	return {
		price: terms.limitPrice,
		trigger,
		cloid: createAutoOrderId({ network: p.network, account: p.owner, requestId: intent.requestId, orderIndex: 1 }),
	};
}

/** Called at preview and again with fresh evidence after confirmation. Only the preview's exact prices can be signed. */
export function decide(p: ActiveProfile, intent: Intent, inputs: Inputs, approved?: Plan): Decision {
	const { market: m, account, quote: q, capacity: c } = inputs;
	const { policy } = p;
	ensure(m.id === intent.market && policy.markets.includes(m.id), "MARKET_DENIED", "市场未获本机授权。");
	const { action } = intent;
	const position = account.positions.find((pos) => pos.coin === m.coin);
	const signed = Big(position?.size ?? 0);
	const orders = account.orders.filter((o) => o.coin === m.coin);
	const { closeAll, ...fixed } = intent;
	const common = {
		intent: closeAll ? { ...fixed, size: signed.abs().toFixed() } : intent,
		coin: m.coin,
		asset: m.assetId,
		position: signed.toFixed(),
	};
	if (action === "cancel") {
		const target = orders.find((o) => o.oid === intent.oid);
		ensure(
			target && !target.triggerPrice && !target.hasChildren && target.kind === "Limit",
			"ORDER_MISMATCH",
			"只可撤销独立普通限价委托。触发单和带联动子单的委托请在 Sairn 核对。",
		);
		return { plan: { ...common, type: "cancel", target }, charge: "0", estimate: "0" };
	}
	if (action === "set_leverage") {
		validInput(c && m.kind === "perp" && intent.leverage && intent.marginMode);
		ensure(signed.eq(0) && orders.length === 0, "POSITION_EXISTS", "调整杠杆或保证金模式前，该市场须无持仓和挂单。");
		ensure(
			intent.leverage <= policy.maxLeverage && (m.maxLeverage ?? 0) >= 10 && intent.marginMode === "isolated",
			"LEVERAGE_LIMIT",
			"只支持本人上限以内的逐仓设置。",
		);
		ensure(c.leverage !== intent.leverage || c.marginMode !== intent.marginMode, "UNCHANGED", "当前已是该设置。");
		return {
			plan: {
				...common,
				type: "updateLeverage",
				before: activeLeverage(c),
				after: { leverage: intent.leverage, marginMode: intent.marginMode },
			},
			charge: "0",
			estimate: "0",
		};
	}
	validInput(q);
	const trigger = action === "take_profit" || action === "stop_loss";
	const reduceOnly = trigger || action === "close_long" || action === "close_short";
	const buy = trigger ? signed.lt(0) : action === "buy_spot" || action === "open_long" || action === "close_short";
	if (reduceOnly) {
		ensure(buy ? signed.lt(0) : signed.gt(0), "POSITION_MISMATCH", "没有对应方向的持仓。");
	} else if (m.kind === "perp") {
		ensure(signed.eq(0) && orders.length === 0, "NO_REVERSAL", "该市场已有持仓或挂单，不加仓也不反手。");
		ensure(
			!account.positions.some((pos) => !Big(pos.size).eq(0) && !isProtected(account, pos.coin)),
			"UNPROTECTED",
			"主交易所有未核实止损的持仓，请先保护或减仓。",
		);
	}
	const { limitPrice, orderType } = trigger
		? triggerTerms(intent, m, buy, q.mark)
		: {
				limitPrice: tradePrice(m, buy, q, approved?.type === "order" ? approved.limitPrice : intent.limitPrice),
				orderType: { limit: { tif: "Ioc" as const } },
			};
	if (!trigger) checkMarketable(buy, q, limitPrice);
	if (action === "stop_loss" && position) {
		const triggerPx = Big(intent.triggerPrice as string);
		const liquidation = position.liquidationPrice;
		ensure(
			!intent.limitPrice &&
				(!liquidation || (buy ? triggerPx.lt(liquidation) : triggerPx.gt(liquidation))) &&
				orders.every(
					(o) =>
						!o.kind.startsWith("Stop") ||
						!o.triggerPrice ||
						(buy ? triggerPx.lt(o.triggerPrice) : triggerPx.gt(o.triggerPrice)),
				),
			"STOP_UNSAFE",
			"只支持强平前的触发市价止损。已有止损时只能加挂更近的一张。",
		);
	}
	const costPrice = maximum(q.mark, limitPrice);
	// Reserve 0.5% for a rising mark on quote-sized shorts. Keep the exact quantity
	// through confirmation and enforce the original notional and all caps again.
	const sizingPrice = action === "open_short" && intent.notional ? Big(costPrice).times("1.005").toFixed() : costPrice;
	const size = checkedSize(
		m,
		common.intent.size ??
			(trigger
				? signed.abs().toFixed()
				: approved?.type === "order"
					? approved.size
					: convertQuoteToSize(intent.notional as string, sizingPrice, m.szDecimals)),
	);
	const amount = Big(size),
		estimate = amount.times(costPrice);
	ensure(!reduceOnly || amount.lte(signed.abs()), "OVERCLOSE", "减仓数量超过当前持仓。");
	ensure(
		reduceOnly || amount.times(limitPrice).gte(ORDER_MIN_NOTIONAL_USD),
		"MIN_NOTIONAL",
		"按市场精度取整后订单金额低于最小值。",
	);
	ensure(!intent.notional || estimate.lte(intent.notional), "NOTIONAL_CHANGED", "委托金额超出所填金额。");
	ensure(reduceOnly || estimate.lte(policy.maxOrder), "ORDER_LIMIT", "超过本人设置的单笔估算金额上限。");
	if (m.kind === "spot") {
		validInput(m.token);
		const available = account.balances.get(buy ? 0 : m.token)?.available ?? "0";
		ensure(
			Big(available).gte(buy ? amount.times(limitPrice) : amount),
			"SPOT_FUNDS",
			"现货可用数量不足。手动模式下永续账户余额不能直接买入现货。",
		);
	} else if (!reduceOnly) {
		validInput(c);
		ensure(
			c.leverage <= policy.maxLeverage && (m.maxLeverage ?? 0) >= 10 && c.marginMode === "isolated",
			"LEVERAGE_LIMIT",
			"开仓只允许逐仓，杠杆不能超过本人上限。不会自动调整。",
		);
		const maxSize = Big(buy ? c.maxBuy : c.maxSell),
			margin = Big(buy ? c.buyMargin : c.sellMargin);
		ensure(
			estimate.lte(maxSize.times(c.mark)) && estimate.lte(margin.times(c.leverage)),
			"PERP_FUNDS",
			"永续方向可交易量或可用保证金不足。",
		);
		// Resting orders in other perpetuals may consume the cap between reads.
		ensure(
			!account.orders.some(
				(order) => !order.reduceOnly && !order.coin.startsWith("@") && !order.coin.endsWith("/USDC"),
			),
			"PENDING_EXPOSURE",
			"主交易所有其他可能增加仓位的委托，请先核对。",
		);
		const total = account.positions.reduce((sum, pos) => sum.plus(pos.value), estimate);
		ensure(total.lte(policy.maxPosition), "POSITION_LIMIT", "计入主交易所其他持仓后超过本人永续仓位上限。");
	}
	const cloid = createAutoOrderId({ network: p.network, account: p.owner, requestId: intent.requestId, orderIndex: 0 });
	const stop = m.kind === "perp" && !reduceOnly ? openingStop(p, intent, m, q, buy, limitPrice, amount) : undefined;
	return {
		plan: {
			...common,
			type: "order",
			buy,
			limitPrice,
			orderType,
			size,
			reduceOnly,
			cloid,
			...(stop ? { stop } : {}),
			...(c ? { currentLeverage: activeLeverage(c) } : {}),
		},
		estimate: estimate.toFixed(),
		charge: increasesRisk(intent) ? estimate.toFixed() : "0",
	};
}
/** Structured display fields only. Never pass through the plan, exchange IDs of new orders or signing payloads. */
export function previewDetails({ plan, estimate }: Decision) {
	const { market, action } = plan.intent;
	if (plan.type === "updateLeverage") return { market, action, before: plan.before, after: plan.after };
	if (plan.type === "cancel") {
		const { oid, size, limitPrice, reduceOnly, buy } = plan.target;
		return { market, action, oid, size, limitPrice, reduceOnly, side: buy ? "buy" : "sell" };
	}
	return {
		market,
		action,
		side: plan.buy ? "buy" : "sell",
		size: plan.size,
		limitPrice: plan.limitPrice,
		reduceOnly: plan.reduceOnly,
		estimatedNotionalUSDC: estimate,
		...("trigger" in plan.orderType
			? { triggerPrice: plan.orderType.trigger.triggerPx, triggerMarket: plan.orderType.trigger.isMarket }
			: { timeInForce: "IOC" }),
		...(plan.stop ? { stopLoss: plan.stop.trigger } : {}),
		...(plan.currentLeverage ? { leverage: plan.currentLeverage } : {}),
	};
}

export function describePlan(decision: Decision) {
	const { plan, estimate } = decision;
	const lines = [`${plan.intent.market}  ${ACTIONS[plan.intent.action]}`];
	if (plan.type === "cancel") {
		const t = plan.target;
		lines.push(
			"委托号 " +
				t.oid +
				"  " +
				(t.buy ? "买" : "卖") +
				" " +
				t.size +
				" @ " +
				t.limitPrice +
				"  " +
				t.kind +
				(t.reduceOnly ? "  只减仓" : ""),
		);
		if (t.triggerPrice) lines.push(`撤销触发价 ${t.triggerPrice} 的保护单可能使持仓失去保护。`);
	} else if (plan.type === "updateLeverage") {
		lines.push(
			"从 " +
				plan.before.marginMode +
				" " +
				plan.before.leverage +
				"× 调整到 " +
				plan.after.marginMode +
				" " +
				plan.after.leverage +
				"×",
		);
	} else {
		lines.push(
			(plan.buy ? "买" : "卖") +
				" " +
				plan.size +
				"  委托价 " +
				plan.limitPrice +
				" USDC" +
				(plan.reduceOnly ? "  只减仓" : ""),
		);
		if (plan.currentLeverage)
			lines.push(`${plan.currentLeverage.marginMode} ${plan.currentLeverage.leverage}×  当前仓位 ${plan.position}`);
		if ("trigger" in plan.orderType) {
			const trigger = plan.orderType.trigger;
			lines.push(
				"标记价触发 " +
					trigger.triggerPx +
					(trigger.isMarket ? "  触发市价，可能滑点或未成交" : "  触发限价，可能不成交"),
				"独立减仓单，不会自动撤销另一笔触发单。",
			);
		} else {
			lines.push("立即成交，未成交部分撤销");
			if (plan.stop)
				lines.push(`附只减仓市价止损，标记价 ${plan.stop.trigger} 触发。部分成交可能没有保护，务必查回执。`);
		}
		lines.push(`估算名义金额 ${estimate} USDC，未含费用。`);
		if (plan.intent.action === "open_short" && plan.intent.notional)
			lines.push(`按标记价预留 0.5% 后取整，复核估算金额仍不得超过 ${plan.intent.notional} USDC。`);
	}
	return lines.join("\n");
}

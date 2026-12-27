import { formatLimitPriceForOrder, getOffTickPriceExample } from "@sairn/hl-core/rounding";
import Big from "big.js";
import type { Instrument, Quote } from "./hyperliquid/personal-snapshots.ts";
import { ensure } from "./personal/contract.ts";

// Pure price rules shared by the quote calculator and the independent execution checks.
type Precision = Pick<Instrument, "assetId" | "szDecimals">;
type Book = Pick<Quote, "mark" | "bid" | "ask">;
export const MIN_OPENING_STOP_USDC = 13;
export const MAX_SHORT_STOP_FACTOR = "1.2";

export function checkedPrice(m: Precision, price: string) {
	ensure(getOffTickPriceExample(price, m) === null, "PRICE_TICK", "价格不符合该市场精度，请先获取报价。");
	return Big(price).toFixed();
}
export function tradePrice(m: Precision, buy: boolean, q: Book, price?: string) {
	const px =
		price === undefined
			? formatLimitPriceForOrder(Big(buy ? q.ask : q.bid).times(buy ? "1.005" : "0.995"), m, buy ? "buy" : "sell")
			: checkedPrice(m, price);
	const bound = Big(px),
		mark = Big(q.mark);
	ensure(
		bound.gt(0) && (buy ? bound.lte(mark.times("1.01")) : bound.gte(mark.times("0.99"))),
		"PRICE_BOUND",
		"成交方向的限价偏离标记价超过 1%，或价格已失效。",
	);
	return px;
}

export function checkMarketable(buy: boolean, q: Book, limitPrice: string) {
	ensure(
		buy ? Big(limitPrice).gte(q.ask) : Big(limitPrice).lte(q.bid),
		"NOT_MARKETABLE",
		"限价当前不能立即成交。请核对报价，执行器不会挂开仓单。",
	);
}

export function checkStopDistance(buy: boolean, q: Book, price: string, trigger: string) {
	const entry = Big(price);
	ensure(
		buy
			? Big(trigger).lt(q.bid) && Big(trigger).gte(entry.times("0.8"))
			: Big(trigger).gt(q.ask) && Big(trigger).lte(entry.times(MAX_SHORT_STOP_FACTOR)),
		"STOP_DISTANCE",
		"止损应在保护方向，距委托价不超过 20%。",
	);
}

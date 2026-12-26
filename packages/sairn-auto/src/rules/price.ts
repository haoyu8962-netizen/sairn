import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import { formatLimitPriceForOrder, getOffTickPriceExample, type OrderSide } from "@sairn/hl-core/rounding";
import Big from "big.js";
import type { MarketSnapshot } from "../exchange-port.ts";
import { BUY_PRICE_BAND, SELL_PRICE_BAND } from "../limits.ts";
import { refuse } from "../refusal.ts";
import type { SpotMarket } from "./market.ts";

/** The two prices an order may not be much worse than. */
export interface ReferencePrices {
	mark: Big;
	/** The mid price for a buy, the best bid for a sell. */
	book: Big;
}

function positive(value: string | null): Big | null {
	const parsed = readBoundedDecimal(value);
	return parsed?.gt(0) ? parsed : null;
}

/**
 * Null when a reference cannot be told. A buy needs both sides of the book. A sell needs only the bids it would hit:
 * a missing or distant ask says nothing about them and must not keep anyone from getting out.
 */
export function readReferencePrices(side: OrderSide, snapshot: MarketSnapshot): ReferencePrices | null {
	const mark = positive(snapshot.mark);
	const bid = positive(snapshot.bestBid);
	const ask = positive(snapshot.bestAsk);
	if (!mark || !bid || (ask && bid.gt(ask))) return null;
	if (side === "sell") return { mark, book: bid };
	return ask ? { mark, book: bid.plus(ask).times("0.5") } : null;
}

/** 1% above the lower reference for a buy, 3% below the higher one for a sell. */
function worstPrice(side: OrderSide, { mark, book }: ReferencePrices): Big {
	const low = mark.lt(book) ? mark : book;
	const high = mark.gt(book) ? mark : book;
	return side === "buy" ? low.times(Big(1).plus(BUY_PRICE_BAND)) : high.times(Big(1).minus(SELL_PRICE_BAND));
}

/** The limit price to send: the caller's when it is on the tick and inside the band, the band's edge without one. */
export function resolveLimitPrice(
	side: OrderSide,
	requested: string | null,
	references: ReferencePrices,
	market: SpotMarket,
): Big {
	const format = { assetId: market.assetId, szDecimals: market.szDecimals };
	const worst = worstPrice(side, references);
	const edge = Big(formatLimitPriceForOrder(worst, format, side));
	if (requested === null) return edge.gt(0) ? edge : refuse("PRICE_OUT_OF_RANGE", { worst: worst.toFixed() });
	const price = Big(requested);
	const example = getOffTickPriceExample(price, format, side);
	if (example !== null) return refuse("PRICE_OFF_TICK", { price: price.toFixed(), example });
	if (side === "buy" ? price.gt(worst) : price.lt(worst)) {
		return refuse("PRICE_OUT_OF_RANGE", { price: price.toFixed(), worst: edge.toFixed() });
	}
	return price;
}

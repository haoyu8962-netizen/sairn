import { formatLimitPriceForOrder, isValidSizeDecimalsForAsset } from "@sairn/hl-core/rounding";
import { ORDER_MIN_NOTIONAL_USD } from "@sairn/hl-core/trading-rules";
import Big from "big.js";
import { AMOUNT_PATTERN, ensure, exactKeys, isMarket, validInput } from "../personal/contract.ts";
import {
	checkedPrice,
	checkMarketable,
	checkStopDistance,
	MIN_OPENING_STOP_USDC,
	tradePrice,
} from "../personal-prices.ts";

function positive(value: unknown): value is string {
	return typeof value === "string" && AMOUNT_PATTERN.test(value) && Big(value).gt(0);
}

/** Quote-only options never cross the executor socket. Ordinary quotes have no inferred direction or stop. */
export function readProposal(args: Record<string, unknown>) {
	const { market, minimumFor: action, stopLoss, stopDistanceBps, limitPrice } = args;
	if (action === undefined && stopLoss === undefined && stopDistanceBps === undefined && limitPrice === undefined)
		return undefined;
	exactKeys(args, ["market", "minimumFor", "stopLoss", "stopDistanceBps", "limitPrice"]);
	validInput(isMarket(market) && market.startsWith("perp:") && (action === "open_long" || action === "open_short"));
	validInput(limitPrice === undefined || positive(limitPrice));
	const base = { market, action, limitPrice } as const;
	if (stopLoss !== undefined) {
		validInput(positive(stopLoss) && stopDistanceBps === undefined);
		return { ...base, stopLoss };
	}
	validInput(
		typeof stopDistanceBps === "number" &&
			Number.isSafeInteger(stopDistanceBps) &&
			stopDistanceBps > 0 &&
			stopDistanceBps <= 2000,
	);
	return { ...base, stopDistanceBps };
}

// Check the product after division to avoid crossing a lot boundary on a rounded quotient.
function minimumSize(price: string, minimum: number, decimals: number) {
	const floor = Big(minimum).div(price).round(decimals, Big.roundDown);
	return floor.times(price).gte(minimum) ? floor : floor.plus(Big(10).pow(-decimals));
}

export function minimumEntry(
	request: NonNullable<ReturnType<typeof readProposal>>,
	data: Readonly<Record<string, unknown>>,
) {
	const { market, action } = request;
	const { sizeDecimals, quote } = data;
	validInput(data.market === market && typeof sizeDecimals === "number" && quote !== null && typeof quote === "object");
	// All supported perps share the non-spot decimal rule. This format selector is never an order asset ID.
	const precision = { assetId: 0, szDecimals: sizeDecimals };
	validInput(isValidSizeDecimalsForAsset(precision.assetId, sizeDecimals));
	const { mark, bid, ask } = quote as Record<string, unknown>;
	validInput(positive(mark) && positive(bid) && positive(ask) && Big(bid).lt(ask));
	const book = { mark, bid, ask };
	const buy = action === "open_long";
	const limitPrice = tradePrice(precision, buy, book, request.limitPrice);
	checkMarketable(buy, book, limitPrice);
	// Round a distance towards the mark. Never widen a stop to qualify for a smaller lot.
	const stopLoss =
		"stopLoss" in request
			? checkedPrice(precision, request.stopLoss)
			: formatLimitPriceForOrder(
					Big(mark)
						.times(10000 + (buy ? -request.stopDistanceBps : request.stopDistanceBps))
						.div(10000),
					precision,
					buy ? "sell" : "buy",
				);
	ensure(buy ? Big(stopLoss).lt(mark) : Big(stopLoss).gt(mark), "TRIGGER_SIDE", "止损取整后必须在标记价的保护方向。");
	checkStopDistance(buy, book, limitPrice, stopLoss);
	const order = minimumSize(limitPrice, ORDER_MIN_NOTIONAL_USD, sizeDecimals);
	const stop = minimumSize(stopLoss, MIN_OPENING_STOP_USDC, sizeDecimals);
	const size = (order.gt(stop) ? order : stop).toFixed();
	validInput(positive(size) && positive(limitPrice) && positive(stopLoss));
	return { market, action, size, limitPrice, stopLoss };
}

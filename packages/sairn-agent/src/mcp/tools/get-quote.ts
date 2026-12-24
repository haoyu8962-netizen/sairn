import Big from "big.js";
import { MARKET_ARGUMENT, objectArguments } from "../arguments.ts";
import { ToolError } from "../errors.ts";
import { commonFields } from "../result.ts";
import { resultSchema, S, type ToolDefinition } from "../tool.ts";
import { type BookLevel, readL2Book, upstreamInvalid } from "../upstream.ts";

const DEFAULT_DEPTH = 5;
const MAX_DEPTH = 20;
/** An order book snapshot older than this, by the server clock, is not shown (plan §15.2 data freshness). */
export const BOOK_MAX_AGE_MS = 10_000;
const HOUR_MS = 3_600_000;

const levelSchema = S.object({ price: S.decimal, size: S.decimal, orders: S.integer });

function percentChange(current: string, previous: string): string | null {
	const base = Big(previous);
	if (base.lte(0)) return null;
	return Big(current).minus(base).div(base).times(100).round(2, Big.roundHalfUp).toFixed(2);
}

function compact(levels: readonly BookLevel[], depth: number) {
	return levels.slice(0, depth).map(({ price, size, orders }) => ({ price, size, orders }));
}

export const getQuote: ToolDefinition = {
	name: "get_quote",
	title: "Get a quote",
	description:
		"Read one market's best bid and ask, mid and mark price, 24-hour change and volume, funding rate (perps) and order book levels. The order book is from bookTime; mark, oracle, change, volume and funding are from pricesAsOf, up to a few seconds earlier. An empty side is returned empty, never estimated.",
	inputSchema: objectArguments(
		{ market: MARKET_ARGUMENT, depth: { type: "integer", minimum: 1, maximum: MAX_DEPTH, default: DEFAULT_DEPTH } },
		["market"],
	),
	outputSchema: resultSchema({
		market: S.string,
		kind: S.enumOf(["perp", "spot"]),
		assetId: S.integer,
		coin: S.string,
		bestBid: S.nullableDecimal,
		bestAsk: S.nullableDecimal,
		mid: S.nullableDecimal,
		mark: S.decimal,
		pricesAsOf: S.string,
		oracle: S.nullableDecimal,
		previousDayPrice: S.decimal,
		change24hPercent: S.nullableDecimal,
		volume24hUsdc: S.decimal,
		fundingRateHourly: S.nullableDecimal,
		nextFundingAt: S.nullableString,
		openInterest: S.nullableDecimal,
		bookTime: S.string,
		bids: S.array(levelSchema),
		asks: S.array(levelSchema),
	}),
	async run(args, context) {
		const depth = (args.depth as number | undefined) ?? DEFAULT_DEPTH;
		const { market } = await context.markets.resolve(args.market as string, context.scope);
		const [{ prices, pricesAsOf }, rawBook] = await Promise.all([
			context.markets.fresh(market, context.scope),
			context.info.post({ type: "l2Book", coin: market.coin }, context.scope),
		]);
		const book = readL2Book(rawBook);
		if (book.coin !== market.coin) throw upstreamInvalid("order book");
		const now = context.now();
		if (now - book.time > BOOK_MAX_AGE_MS) {
			throw new ToolError(
				"STALE_DATA",
				"The order book Hyperliquid sent is older than 10 seconds.",
				"Call get_quote again in a moment. Do not use these prices to decide.",
			);
		}
		const bestBid = book.bids[0]?.price ?? null;
		const bestAsk = book.asks[0]?.price ?? null;
		const mid = bestBid !== null && bestAsk !== null ? Big(bestBid).plus(bestAsk).div(2).toFixed() : null;
		return {
			...commonFields(context.network, null, now),
			market: market.id,
			kind: market.kind,
			assetId: market.assetId,
			coin: market.coin,
			bestBid,
			bestAsk,
			mid,
			mark: prices.mark,
			pricesAsOf,
			oracle: prices.perp?.oraclePx ?? null,
			previousDayPrice: prices.prevDay,
			change24hPercent: percentChange(prices.mark, prices.prevDay),
			volume24hUsdc: prices.dayVolumeUsdc,
			fundingRateHourly: prices.perp?.funding ?? null,
			nextFundingAt: prices.perp ? new Date(Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS).toISOString() : null,
			openInterest: prices.perp?.openInterest ?? null,
			bookTime: new Date(book.time).toISOString(),
			bids: compact(book.bids, depth),
			asks: compact(book.asks, depth),
		};
	},
};

import { MARKET_ARGUMENT, objectArguments } from "../arguments.ts";
import { commonFields, fitPrefix } from "../result.ts";
import { readTimeArgument } from "../time.ts";
import { resultSchema, S, type ToolDefinition } from "../tool.ts";
import { type Candle, readCandles } from "../upstream.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** `candleSnapshot` serves only this many of the newest candles of each interval, however far back it is asked. */
const RETAINED_CANDLES = 5000;
const RETENTION_NOTE =
	"Hyperliquid serves only the 5,000 most recent candles of each interval, and part of the time asked for is older. Candles missing there can be past that limit, which does not mean that there was no trading. For older prices use a longer interval.";
const BOUNDARY_NOTE =
	"Hyperliquid serves only the 5,000 most recent candles of each interval, and the time asked for starts at about that limit. A candle missing there can be past it or from before the market was listed, which does not mean that there was no trading. For older prices use a longer interval.";
/** How far the exchange's clock may differ from this one. An estimate; the answer does not say when it was made. */
const CLOCK_TOLERANCE_MS = 5_000;
const MINUTE_MS = 60_000;
/** Interval lengths; a month is taken as 31 days so the requested window always covers enough candles. */
export const CANDLE_INTERVALS: Readonly<Record<string, number>> = {
	"1m": MINUTE_MS,
	"3m": 3 * MINUTE_MS,
	"5m": 5 * MINUTE_MS,
	"15m": 15 * MINUTE_MS,
	"30m": 30 * MINUTE_MS,
	"1h": 60 * MINUTE_MS,
	"2h": 120 * MINUTE_MS,
	"4h": 240 * MINUTE_MS,
	"8h": 480 * MINUTE_MS,
	"12h": 720 * MINUTE_MS,
	"1d": 1440 * MINUTE_MS,
	"3d": 3 * 1440 * MINUTE_MS,
	"1w": 7 * 1440 * MINUTE_MS,
	"1M": 31 * 1440 * MINUTE_MS,
};

/**
 * Why a page is short, counted in candles: the request starts up to one interval before the first candle that was asked
 * for. The limit moves on while the request waits and the exchange runs on another clock, so around the start of a candle
 * only the times seen here are known and the note leaves the reason open.
 */
function retentionNote(limit: number, returned: number, endTime: number, intervalMs: number, observed: number[]) {
	if (returned >= limit) return null;
	const oldestKeptAt = (time: number) => Math.floor(time / intervalMs) - (RETAINED_CANDLES - 1);
	const firstAsked = Math.floor(endTime / intervalMs) - (limit - 1);
	const latest = Math.max(...observed);
	if (firstAsked < oldestKeptAt(Math.min(...observed) - CLOCK_TOLERANCE_MS)) return RETENTION_NOTE;
	if (firstAsked < oldestKeptAt(latest)) return BOUNDARY_NOTE;
	const dropped = oldestKeptAt(latest + CLOCK_TOLERANCE_MS) - firstAsked;
	return dropped > 0 && returned === limit - dropped ? BOUNDARY_NOTE : null;
}

export const CANDLE_COLUMNS = ["openTimeMs", "open", "high", "low", "close", "volume"] as const;

function toRow(candle: Candle): [number, string, string, string, string, string] {
	return [candle.openTime, candle.open, candle.high, candle.low, candle.close, candle.volume];
}

export const getCandles: ToolDefinition = {
	name: "get_candles",
	title: "Get candles",
	description:
		"Read OHLCV rows oldest first. Check columns, lastCandleOpen and note. Use olderEndTime as endTime for earlier candles.",
	inputSchema: objectArguments(
		{
			market: MARKET_ARGUMENT,
			interval: { type: "string", enum: Object.keys(CANDLE_INTERVALS) },
			limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT },
			endTime: {
				type: "string",
				maxLength: 40,
				description: "ISO 8601 date and time with Z or an offset for the newest candle to include. Default: now.",
			},
		},
		["market", "interval"],
	),
	outputSchema: resultSchema({
		market: S.string,
		interval: S.string,
		columns: S.array(S.string),
		candles: S.array({ type: "array", items: { type: ["integer", "string"] }, minItems: 6, maxItems: 6 }),
		lastCandleOpen: S.boolean,
		truncated: S.boolean,
		olderEndTime: S.nullableString,
		note: S.nullableString,
	}),
	async run(args, context) {
		const interval = args.interval as string;
		const limit = (args.limit as number | undefined) ?? DEFAULT_LIMIT;
		const now = context.now();
		const endTime = Math.min(readTimeArgument("endTime", args.endTime) ?? now, now);
		const { market } = await context.markets.resolve(args.market as string, context.scope);
		const intervalMs = CANDLE_INTERVALS[interval] as number;
		const startTime = Math.max(0, endTime - limit * intervalMs);
		const request = { coin: market.coin, interval, startTime, endTime };
		const observed = [now];
		const raw = await context.info.post({ type: "candleSnapshot", req: request }, context.scope, (sentAt) => {
			observed.push(sentAt);
		});
		observed.push(context.now());
		const candles = readCandles(raw, request)
			.filter((candle) => candle.openTime <= endTime)
			.sort((left, right) => left.openTime - right.openTime)
			.slice(-limit);
		const note = retentionNote(limit, candles.length, endTime, intervalMs, observed);
		const newestFirst = [...candles].reverse();
		const render = (kept: readonly Candle[]) => {
			const rows = [...kept].reverse().map(toRow);
			const oldest = rows[0]?.[0];
			const truncated = kept.length < candles.length;
			const mayHaveOlder = oldest !== undefined && oldest > 0 && (truncated || candles.length === limit);
			return {
				...commonFields(context.network, null, now),
				market: market.id,
				interval,
				columns: [...CANDLE_COLUMNS],
				candles: rows,
				lastCandleOpen: candles.length > 0 && (candles.at(-1) as Candle).closeTime >= now,
				truncated,
				olderEndTime: mayHaveOlder ? new Date((oldest as number) - 1).toISOString() : null,
				note,
			};
		};
		return fitPrefix(newestFirst, render).result;
	},
};

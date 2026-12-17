import { MARKET_ARGUMENT, objectArguments } from "../arguments.ts";
import { invalidArgument } from "../errors.ts";
import { commonFields, fitPrefix } from "../result.ts";
import { resultSchema, S, type ToolDefinition } from "../tool.ts";
import { type Candle, readCandles } from "../upstream.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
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

export const CANDLE_COLUMNS = ["openTimeMs", "open", "high", "low", "close", "volume"] as const;

/** Reads an ISO 8601 time argument; INVALID_ARGUMENT when it is not one. */
export function readTimeArgument(name: string, value: unknown): number | undefined {
	if (value === undefined) return undefined;
	const time = Date.parse(value as string);
	if (!Number.isFinite(time) || time < 0) {
		throw invalidArgument(`"${name}" must be an ISO 8601 time such as "2026-12-17T08:00:00Z".`);
	}
	return time;
}

function toRow(candle: Candle): [number, string, string, string, string, string] {
	return [candle.openTime, candle.open, candle.high, candle.low, candle.close, candle.volume];
}

export const getCandles: ToolDefinition = {
	name: "get_candles",
	title: "Get candles",
	description:
		"Read historical candles of one market, oldest first, as rows of openTimeMs, open, high, low, close and volume. The last candle may still be open (lastCandleOpen). When olderEndTime is set, pass it as endTime to read earlier candles.",
	inputSchema: objectArguments(
		{
			market: MARKET_ARGUMENT,
			interval: { type: "string", enum: Object.keys(CANDLE_INTERVALS) },
			limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT },
			endTime: {
				type: "string",
				maxLength: 40,
				description: "ISO 8601 time of the newest candle to include. Default: now.",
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
	}),
	async run(args, context) {
		const interval = args.interval as string;
		const limit = (args.limit as number | undefined) ?? DEFAULT_LIMIT;
		const now = context.now();
		const endTime = Math.min(readTimeArgument("endTime", args.endTime) ?? now, now);
		const { market } = await context.markets.resolve(args.market as string, context.scope);
		const startTime = Math.max(0, endTime - limit * (CANDLE_INTERVALS[interval] as number));
		const request = { coin: market.coin, interval, startTime, endTime };
		const raw = await context.info.post({ type: "candleSnapshot", req: request }, context.scope);
		const candles = readCandles(raw, request)
			.filter((candle) => candle.openTime <= endTime)
			.sort((left, right) => left.openTime - right.openTime)
			.slice(-limit);
		const newestFirst = [...candles].reverse();
		const render = (kept: readonly Candle[]) => {
			const rows = [...kept].reverse().map(toRow);
			const oldest = rows[0]?.[0];
			const truncated = kept.length < candles.length;
			const mayHaveOlder = oldest !== undefined && (truncated || candles.length === limit);
			return {
				...commonFields(context.network, null, now),
				market: market.id,
				interval,
				columns: [...CANDLE_COLUMNS],
				candles: rows,
				lastCandleOpen: candles.length > 0 && (candles.at(-1) as Candle).closeTime >= now,
				truncated,
				olderEndTime: mayHaveOlder ? new Date((oldest as number) - 1).toISOString() : null,
			};
		};
		return fitPrefix(newestFirst, render).result;
	},
};

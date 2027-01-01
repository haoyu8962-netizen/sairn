import { readOrderSource } from "@sairn/hl-core/cloid";
import { ACCOUNT_ARGUMENT, MARKET_ARGUMENT, objectArguments } from "../arguments.ts";
import { invalidArgument, ToolError } from "../errors.ts";
import { knownTokenName, type MarketBook } from "../market-data.ts";
import { ORDER_STATES, orderProgress, POSITION_SIZED_NOTE } from "../order-state.ts";
import { commonFields, fitPrefix, type StructuredResult, untrustedFields } from "../result.ts";
import { readTimeArgument } from "../time.ts";
import { type JsonSchema, requireAccount, resultSchema, S, type ToolContext, type ToolDefinition } from "../tool.ts";
import {
	type Fill,
	type FundingPayment,
	type HistoricalOrder,
	readFills,
	readFunding,
	readHistoricalOrders,
} from "../upstream.ts";

const DEFAULT_LIMIT = 50;
/** Plan §21.5: at most 200 records per call, so one call cannot spend much of the shared rate limit. */
export const MAX_HISTORY_LIMIT = 200;
/** `userFills` and `historicalOrders` return at most this many of the most recent records. */
export const RECENT_RECORDS_CAP = 2000;
/** `userFunding` returns at most this many records per request, oldest first. */
export const FUNDING_PAGE_CAP = 500;
export const FUNDING_MAX_PAGES = 4;
export const FUNDING_DEFAULT_WINDOW_MS = 7 * 24 * 3_600_000;

type HistoryType = "fills" | "funding" | "orders";

interface Position {
	time: number;
	key: number | string;
}

/** Newest first; ties broken by the record's own identifier so pages never overlap. */
function compareDescending(left: Position, right: Position): number {
	if (left.time !== right.time) return right.time - left.time;
	if (left.key === right.key) return 0;
	return left.key < right.key ? 1 : -1;
}

/**
 * Fills and orders key on their numeric ID; funding on the full protocol coin, hex-encoded so it reads back exactly,
 * and carries the time window the first page fixed, so later pages read the same window however late they come.
 */
const CURSOR = /^(fills|orders):(\d{1,15}):(\d{1,20})$/;
const FUNDING_CURSOR = /^funding:(\d{1,15}):(\d{1,15}):(\d{1,15}):([0-9a-f]{2,100})$/;

interface Window {
	start: number;
	end: number;
}

interface Cursor {
	position: Position;
	window: Window | null;
}

function writeCursor(type: HistoryType, position: Position, window: Window | null): string {
	const prefix = type === "funding" && window !== null ? `funding:${window.start}:${window.end}` : type;
	return `${prefix}:${position.time}:${position.key}`;
}

function badCursor(): ToolError {
	return invalidArgument("cursor is not one this tool returned for this history type. Leave it out to start again.");
}

function readCursor(type: HistoryType, value: unknown): Cursor | null {
	if (value === undefined) return null;
	if (type === "funding") {
		const match = FUNDING_CURSOR.exec(value as string);
		if (!match) throw badCursor();
		const [start, end, time] = [Number(match[1]), Number(match[2]), Number(match[3])];
		if (start > end || time < start || time > end) throw badCursor();
		return { position: { time, key: match[4] as string }, window: { start, end } };
	}
	const match = CURSOR.exec(value as string);
	if (!match || match[1] !== type) throw badCursor();
	const key = Number(match[3]);
	if (!Number.isSafeInteger(key)) throw badCursor();
	return { position: { time: Number(match[2]), key }, window: null };
}

function sourceOf(cloid: string | null): string | null {
	return cloid === null ? null : readOrderSource(cloid);
}

interface Loaded<T> {
	records: T[];
	coin: (record: T) => string;
	position: (record: T) => Position;
	describe: (record: T) => Record<string, unknown>;
	/** True when the exchange may hold older matching records than it returned. */
	beyondReach: boolean;
	/** Orders: records the exchange leaves out may fall between the ones it returns, so every page says so. */
	gapsAnywhere: boolean;
	window: Window | null;
	/** Records left out because Sairn could not read them. */
	skipped: number;
}

async function loadFills(context: ToolContext, account: string, book: MarketBook, since: number | undefined) {
	const { records: fills, skipped } = readFills(
		await context.info.post({ type: "userFills", user: account, aggregateByTime: true }, context.scope),
	);
	const oldest = fills.reduce((time, fill) => Math.min(time, fill.time), Number.POSITIVE_INFINITY);
	return {
		records: fills,
		coin: (fill: Fill) => fill.coin,
		position: (fill: Fill) => ({ time: fill.time, key: fill.tid }),
		describe: (fill: Fill) => {
			const feeToken = knownTokenName(book, fill.feeToken);
			return {
				time: new Date(fill.time).toISOString(),
				market: book.byCoin.get(fill.coin)?.id ?? null,
				coin: fill.coin,
				side: fill.side,
				direction: fill.dir.value,
				price: fill.px,
				size: fill.sz,
				fee: fill.fee,
				feeToken: feeToken.name,
				untrustedText: untrustedFields({ direction: fill.dir.text, feeToken: feeToken.untrusted }),
				realizedPnl: fill.closedPnl,
				orderId: String(fill.oid),
				tradeId: String(fill.tid),
				cloid: fill.cloid,
				source: sourceOf(fill.cloid),
				liquidation: fill.liquidation,
			};
		},
		beyondReach: fills.length + skipped.length >= RECENT_RECORDS_CAP && (since === undefined || oldest >= since),
		gapsAnywhere: false,
		window: null,
		skipped: skipped.length,
	} satisfies Loaded<Fill>;
}

async function loadOrders(context: ToolContext, account: string, book: MarketBook) {
	const { records: orders, skipped } = readHistoricalOrders(
		await context.info.post({ type: "historicalOrders", user: account }, context.scope),
	);
	/**
	 * At the cap nothing can show the list is complete: an order placed long ago and changed lately is in the answer,
	 * so the oldest placing time says nothing about the orders in between, whatever `since` is.
	 */
	const beyondReach = orders.length + skipped.length >= RECENT_RECORDS_CAP;
	return {
		records: orders,
		coin: (record: HistoricalOrder) => record.order.coin,
		position: (record: HistoricalOrder) => ({ time: record.order.timestamp, key: record.order.oid }),
		describe: (record: HistoricalOrder) => {
			const { order, status, statusTimestamp } = record;
			const progress = orderProgress(record);
			return {
				time: new Date(order.timestamp).toISOString(),
				statusTime: new Date(statusTimestamp).toISOString(),
				market: book.byCoin.get(order.coin)?.id ?? null,
				coin: order.coin,
				side: order.side,
				orderType: order.orderType.value,
				status: status.value,
				untrustedText: untrustedFields({ orderType: order.orderType.text, status: status.text }),
				state: progress.state,
				size: order.origSz,
				filledSize: progress.filledSize,
				limitPrice: order.limitPx,
				triggerPrice: order.triggerPx,
				reduceOnly: order.reduceOnly,
				orderId: String(order.oid),
				cloid: order.cloid,
				source: sourceOf(order.cloid),
			};
		},
		beyondReach,
		gapsAnywhere: beyondReach,
		window: null,
		skipped: skipped.length,
	} satisfies Loaded<HistoricalOrder>;
}

/** The coin as lowercase hex of its UTF-8 bytes: distinct for distinct coins, and ordered as the bytes are. */
function fundingKey(payment: FundingPayment): string {
	return [...new TextEncoder().encode(payment.coin)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Funding is only served by time window, oldest first, in pages of 500; the window is walked forward until a page
 * comes back short. A window too busy for four pages is refused rather than shown incomplete. The first page fixes
 * the window (since, or the last 7 days, up to now); a cursor carries it, so a later page neither drops records at
 * the window's start nor takes in payments made after the first page.
 */
async function loadFunding(
	context: ToolContext,
	account: string,
	book: MarketBook,
	since: number | undefined,
	cursor: Cursor | null,
) {
	const now = context.now();
	const window = cursor?.window ?? { start: since ?? now - FUNDING_DEFAULT_WINDOW_MS, end: now };
	if (since !== undefined && since !== window.start) {
		throw invalidArgument("cursor belongs to a page read with another since. Use the same since, or leave cursor out.");
	}
	const endTime = cursor?.position.time ?? window.end;
	const seen = new Map<string, FundingPayment>();
	let skipped = 0;
	let startTime = window.start;
	for (let page = 1; ; page += 1) {
		const answer = readFunding(
			await context.info.post({ type: "userFunding", user: account, startTime, endTime }, context.scope),
		);
		for (const payment of answer.records) {
			if (payment.time >= window.start && payment.time <= endTime) seen.set(`${payment.time}:${payment.coin}`, payment);
		}
		skipped += answer.skipped.length;
		if (answer.received < FUNDING_PAGE_CAP) break;
		if (page === FUNDING_MAX_PAGES) {
			throw new ToolError(
				"INVALID_ARGUMENT",
				"There are too many funding payments in this time range to read at once.",
				"Call get_history again with a later since and no cursor. A market does not make the range smaller.",
			);
		}
		startTime = answer.records.reduce((time, payment) => Math.max(time, payment.time), startTime);
	}
	return {
		records: [...seen.values()],
		coin: (payment: FundingPayment) => payment.coin,
		position: (payment: FundingPayment) => ({ time: payment.time, key: fundingKey(payment) }),
		describe: (payment: FundingPayment) => ({
			time: new Date(payment.time).toISOString(),
			market: book.byCoin.get(payment.coin)?.id ?? null,
			coin: payment.coin,
			amountUsdc: payment.usdc,
			positionSize: payment.szi,
			fundingRate: payment.fundingRate,
		}),
		beyondReach: false,
		gapsAnywhere: false,
		window,
		skipped,
	} satisfies Loaded<FundingPayment>;
}

function loadHistory(
	type: HistoryType,
	context: ToolContext,
	account: string,
	book: MarketBook,
	since: number | undefined,
	cursor: Cursor | null,
): Promise<Loaded<unknown>> {
	if (type === "fills") return loadFills(context, account, book, since) as Promise<Loaded<unknown>>;
	if (type === "orders") return loadOrders(context, account, book) as Promise<Loaded<unknown>>;
	return loadFunding(context, account, book, since, cursor) as Promise<Loaded<unknown>>;
}

const fillSchema = S.object({
	time: S.string,
	market: S.nullableString,
	coin: S.string,
	side: S.enumOf(["buy", "sell"]),
	direction: S.nullableString,
	price: S.decimal,
	size: S.decimal,
	fee: S.decimal,
	feeToken: S.nullableString,
	untrustedText: S.nullableString,
	realizedPnl: S.decimal,
	orderId: S.string,
	tradeId: S.string,
	cloid: S.nullableString,
	source: S.nullableEnumOf(["draft", "auto", "strategy"]),
	liquidation: S.boolean,
});

const fundingSchema = S.object({
	time: S.string,
	market: S.nullableString,
	coin: S.string,
	amountUsdc: S.decimal,
	positionSize: S.decimal,
	fundingRate: S.decimal,
});

const orderSchema = S.object({
	time: S.string,
	statusTime: S.string,
	market: S.nullableString,
	coin: S.string,
	side: S.enumOf(["buy", "sell"]),
	orderType: S.nullableString,
	status: S.nullableString,
	untrustedText: S.nullableString,
	state: S.enumOf(ORDER_STATES),
	size: S.decimal,
	filledSize: S.nullableDecimal,
	limitPrice: S.decimal,
	triggerPrice: S.nullableDecimal,
	reduceOnly: S.boolean,
	orderId: S.string,
	cloid: S.nullableString,
	source: S.nullableEnumOf(["draft", "auto", "strategy"]),
});

const LABEL_NOTE =
	"A null direction, orderType or status means the exchange sent a value Sairn does not know; its text is in untrustedText.";

function historyNote(type: HistoryType, skipped: number): string {
	const skippedNote =
		skipped > 0
			? ` ${skipped} records Sairn could not read are left out (skippedRecords); this list may be missing them.`
			: "";
	if (type === "funding") {
		return `Funding payments between windowStart and the first page's time. A negative amountUsdc was paid by the account.${skippedNote}`;
	}
	const recent = `Read from the ${RECENT_RECORDS_CAP} most recent records the exchange serves. ${LABEL_NOTE}${skippedNote}`;
	if (type === "fills") return recent;
	return `${recent} Orders are listed by the time they were placed (time); statusTime is their last change. state is unknown and filledSize null when an order's record does not show what filled; the fills decide. For orders, truncated means records the exchange does not serve may fall anywhere in the list. ${POSITION_SIZED_NOTE}`;
}

const nullableList = (items: JsonSchema): JsonSchema => ({ type: ["array", "null"], items });

export const getHistory: ToolDefinition = {
	name: "get_history",
	title: "Read history",
	description:
		"Read fills, funding or past orders, newest first. source flags draft IDs by prefix. Use nextCursor as cursor to continue. Never call a truncated list complete.",
	inputSchema: objectArguments(
		{
			account: ACCOUNT_ARGUMENT,
			type: { type: "string", enum: ["fills", "funding", "orders"] },
			since: {
				type: "string",
				maxLength: 40,
				description: "ISO 8601 with Z or an offset, no later than now. Inclusive. Funding defaults to 7 days ago.",
			},
			market: MARKET_ARGUMENT,
			limit: { type: "integer", minimum: 1, maximum: MAX_HISTORY_LIMIT, default: DEFAULT_LIMIT },
			cursor: { type: "string", maxLength: 200, description: "nextCursor from the previous page." },
		},
		["type"],
	),
	outputSchema: resultSchema({
		type: S.enumOf(["fills", "funding", "orders"]),
		fills: nullableList(fillSchema),
		funding: nullableList(fundingSchema),
		orders: nullableList(orderSchema),
		nextCursor: S.nullableString,
		truncated: S.boolean,
		windowStart: S.nullableString,
		skippedRecords: S.integer,
		note: S.string,
	}),
	async run(args, context) {
		const type = args.type as HistoryType;
		const limit = (args.limit as number | undefined) ?? DEFAULT_LIMIT;
		const since = readTimeArgument("since", args.since);
		if (since !== undefined && since > context.now()) throw invalidArgument('"since" cannot be in the future.');
		const cursor = readCursor(type, args.cursor);
		const account = requireAccount(args);
		const resolved = typeof args.market === "string" ? await context.markets.resolve(args.market, context.scope) : null;
		const book = resolved?.book ?? (await context.markets.book(context.scope));
		const loaded = await loadHistory(type, context, account, book, since, cursor);
		const matching = loaded.records
			.filter((record) => {
				if (resolved && loaded.coin(record) !== resolved.market.coin) return false;
				const position = loaded.position(record);
				if (since !== undefined && position.time < since) return false;
				return cursor === null || compareDescending(cursor.position, position) < 0;
			})
			.sort((left, right) => compareDescending(loaded.position(left), loaded.position(right)));
		const page = matching.slice(0, limit);
		// A page can be measured several times. Describe its rows once, after filtering the raw history.
		const render = (records: readonly Record<string, unknown>[]): StructuredResult => {
			const more = records.length < matching.length;
			const last = page[records.length - 1];
			return {
				...commonFields(context.network, account, context.now()),
				type,
				fills: type === "fills" ? records : null,
				funding: type === "funding" ? records : null,
				orders: type === "orders" ? records : null,
				nextCursor: more && last !== undefined ? writeCursor(type, loaded.position(last), loaded.window) : null,
				truncated: loaded.gapsAnywhere || (!more && loaded.beyondReach),
				windowStart: loaded.window === null ? null : new Date(loaded.window.start).toISOString(),
				skippedRecords: loaded.skipped,
				note: historyNote(type, loaded.skipped),
			};
		};
		const fitted = fitPrefix(page.map(loaded.describe), render);
		if (fitted.kept === 0 && page.length > 0) {
			throw new ToolError(
				"RESULT_TOO_LARGE",
				"The next history record does not fit in one result.",
				"Tell the user to look at this history in Sairn directly.",
			);
		}
		return fitted.result;
	},
};

import Big from "big.js";
import { ToolError } from "./errors.ts";

/**
 * Readers for `/info` answers: the one place where an upstream answer is checked before any tool uses it. Each reader
 * checks identity, sign and range, the characters and length of protocol identifiers and duplicate keys, and keeps
 * protocol decimals as strings. Anything that adds up or identifies (balances, positions, margin, one order's status,
 * duplicate keys) is all-or-nothing: one unreadable part fails the whole answer with UPSTREAM_INVALID, so a broken
 * answer never turns into an empty list or a zero. Account lists (orders, fills, funding) leave an unreadable record
 * out and count it (`AccountList`). Market metadata counts the entries it could not read, so a tool that must see
 * every market (resolving a name, drafting) can refuse to go on.
 */
const DECIMAL = /^-?\d{1,40}(?:\.\d{1,40})?$/;
// DECIMAL has no exponent. After validation, a nonzero digit anywhere makes the magnitude nonzero.
const NONZERO_DIGIT = /[1-9]/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const CLOID = /^0x[0-9a-fA-F]{32}$/;

/**
 * Protocol coins of a market list: a perp (`BTC`, `kPEPE`), a perp on a builder DEX (`xyz:HOOD`), a spot pair
 * (`@142`, `PURR/USDC`). Checked against the mainnet and testnet market lists of 2026-12-17.
 */
const PROTOCOL_COIN = /^(?:(?:[a-z0-9]{1,16}:)?[A-Za-z0-9]{1,32}|@\d{1,6}|[A-Za-z0-9]{1,32}\/[A-Za-z0-9]{1,32})$/;
/**
 * Coins account answers (fills, orders, funding) may also name: an outcome market (`#10`), which no market list
 * here carries. Such records are shown as read, never resolved or drafted (`apps/terminal` reads them the same way).
 */
const OUTCOME_MARKET_COIN = /^#\d{1,12}$/;
/** Spot balance rows without a token index: outcome positions (`+N` active, `oN` settled). */
const OUTCOME_COIN = /^[+o]\d{1,12}$/;
/**
 * A token or market name Sairn may show as a name: letters, digits, currency signs (`USD₮0`) and inner hyphens
 * (`ANSEM-19`), at most 32 characters. Anything else (spaces, punctuation, controls) is shown only as untrustedText.
 */
const DISPLAY_NAME = /^[\p{L}\p{N}\p{Sc}](?:[\p{L}\p{N}\p{Sc}-]{0,31})$/u;

/**
 * Protocol labels are read against the values the protocol is known to send (the SDK's types, the terminal's fill
 * direction table and the public answers of 2026-12-17), never against a character pattern: a value outside the
 * list is kept out of every field and returned only as untrustedText, so text in an answer never reads as Sairn's.
 */
export const FILL_DIRECTIONS = [
	"Open Long",
	"Open Short",
	"Close Long",
	"Close Short",
	"Buy",
	"Sell",
	"Long > Short",
	"Short > Long",
	"Liquidated Cross Long",
	"Liquidated Cross Short",
	"Liquidated Isolated Long",
	"Liquidated Isolated Short",
	"Backstop Borrow Liquidation",
	"Partial Borrow Liquidation",
	"Auto-Deleveraging",
	"Spot Dust Conversion",
	"Settlement",
] as const;
export type FillDirection = (typeof FILL_DIRECTIONS)[number];

/** `OrderProcessingStatus` of the SDK. */
export const ORDER_STATUSES = [
	"open",
	"filled",
	"canceled",
	"triggered",
	"rejected",
	"marginCanceled",
	"vaultWithdrawalCanceled",
	"openInterestCapCanceled",
	"selfTradeCanceled",
	"reduceOnlyCanceled",
	"siblingFilledCanceled",
	"delistedCanceled",
	"liquidatedCanceled",
	"outcomeSettledCanceled",
	"scheduledCancel",
	"internalCancel",
	"tickRejected",
	"minTradeNtlRejected",
	"perpMarginRejected",
	"reduceOnlyRejected",
	"badAloPxRejected",
	"iocCancelRejected",
	"badTriggerPxRejected",
	"marketOrderNoLiquidityRejected",
	"positionIncreaseAtOpenInterestCapRejected",
	"positionFlipAtOpenInterestCapRejected",
	"tooAggressiveAtOpenInterestCapRejected",
	"openInterestIncreaseRejected",
	"insufficientSpotBalanceRejected",
	"oracleRejected",
	"perpMaxPositionRejected",
	"tooManyOpenOrdersRejected",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TYPES = [
	"Market",
	"Limit",
	"Stop Market",
	"Stop Limit",
	"Take Profit Market",
	"Take Profit Limit",
	"Twap Slice",
	"Vault Close",
	"Spot Dust Conversion",
] as const;
export const TIME_IN_FORCE = ["Gtc", "Ioc", "Alo", "FrontendMarket", "LiquidationMarket"] as const;
/** `userAbstraction` of the SDK. */
export const ACCOUNT_MODES = ["unifiedAccount", "portfolioMargin", "disabled", "default"] as const;
export type AccountMode = (typeof ACCOUNT_MODES)[number];
const MARGIN_MODES = ["cross", "isolated"] as const;

export function upstreamInvalid(what: string): ToolError {
	return new ToolError(
		"UPSTREAM_INVALID",
		`Hyperliquid sent an incomplete or unexpected ${what} answer.`,
		"Call the tool once more later. Do not guess or fill in the missing data.",
	);
}

export function isProtocolCoin(value: string): boolean {
	return PROTOCOL_COIN.test(value);
}

/** A label from a known list, or the text it carried (bounded) as untrustedText; never both. */
export interface Labelled<T extends string> {
	value: T | null;
	text: string | null;
}

export function isDisplayName(value: string): boolean {
	return DISPLAY_NAME.test(value);
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The checks every reader shares; each failure throws UPSTREAM_INVALID naming the answer. */
class Reader {
	readonly what: string;

	constructor(what: string) {
		this.what = what;
	}

	fail(): never {
		throw upstreamInvalid(this.what);
	}

	record(value: unknown): Raw {
		return isRecord(value) ? value : this.fail();
	}

	array(value: unknown): unknown[] {
		return Array.isArray(value) ? value : this.fail();
	}

	/** A signed decimal: funding, PnL, a signed position size. */
	decimal(value: unknown): string {
		return typeof value === "string" && DECIMAL.test(value) ? value : this.fail();
	}

	/** Zero or more: sizes, volumes, open interest, margin. */
	nonNegative(value: unknown): string {
		const decimal = this.decimal(value);
		return decimal.startsWith("-") && NONZERO_DIGIT.test(decimal) ? this.fail() : decimal;
	}

	/** More than zero: a price that a tool shows or computes with. */
	positive(value: unknown): string {
		const decimal = this.decimal(value);
		return !decimal.startsWith("-") && NONZERO_DIGIT.test(decimal) ? decimal : this.fail();
	}

	/** `null` is the protocol's "no value" (no mid price on an empty book); anything else must be a positive price. */
	nullablePositive(value: unknown): string | null {
		return value === null || value === undefined ? null : this.positive(value);
	}

	nullableNonNegative(value: unknown): string | null {
		return value === null || value === undefined ? null : this.nonNegative(value);
	}

	integer(value: unknown, minimum = 0): number {
		return Number.isSafeInteger(value) && (value as number) >= minimum ? (value as number) : this.fail();
	}

	boolean(value: unknown): boolean {
		return typeof value === "boolean" ? value : this.fail();
	}

	coin(value: unknown): string {
		return typeof value === "string" && PROTOCOL_COIN.test(value) ? value : this.fail();
	}

	/** An account answer's coin: a market list coin or an outcome market (`#10`). */
	accountCoin(value: unknown): string {
		return typeof value === "string" && (PROTOCOL_COIN.test(value) || OUTCOME_MARKET_COIN.test(value))
			? value
			: this.fail();
	}

	/**
	 * A protocol label: a known value, or any other non-empty string kept only as text for untrustedText (which bounds
	 * its length). A value that is not a string at all leaves the record unreadable.
	 */
	known<T extends string>(value: unknown, allowed: readonly T[]): Labelled<T> {
		if (typeof value !== "string" || value.length === 0) return this.fail();
		return (allowed as readonly string[]).includes(value)
			? { value: value as T, text: null }
			: { value: null, text: value };
	}

	oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
		return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : this.fail();
	}

	/** A name someone else chose (a token name): any string up to 200 characters, checked for display separately. */
	name(value: unknown): string {
		return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : this.fail();
	}

	nullableCloid(value: unknown): string | null {
		if (value === null || value === undefined) return null;
		return typeof value === "string" && CLOID.test(value) ? value.toLowerCase() : this.fail();
	}

	unique<K>(keys: readonly K[]): void {
		if (new Set(keys).size !== keys.length) this.fail();
	}
}

function tryRead<T>(read: () => T): T | null {
	try {
		return read();
	} catch (error) {
		if (error instanceof ToolError) return null;
		throw error;
	}
}

export interface PerpUniverseEntry {
	name: string;
	szDecimals: number;
	maxLeverage?: number;
	onlyIsolated?: boolean;
	isDelisted?: boolean;
}

export interface PerpContext {
	markPx: string;
	midPx: string | null;
	oraclePx: string;
	prevDayPx: string;
	dayNtlVlm: string;
	funding: string;
	openInterest: string;
}

export interface PerpSnapshot {
	meta: { universe: PerpUniverseEntry[]; collateralToken?: number };
	/** One entry per universe index; null where the context could not be read. */
	contexts: (PerpContext | null)[];
	/** Universe entries that could not be read; they keep their index but can never be resolved or drafted. */
	unreadable: number;
}

/** An unreadable universe entry keeps its index (indexes are asset IDs) but can never be resolved or drafted. */
const UNUSABLE_PERP: PerpUniverseEntry = { name: "", szDecimals: -1, isDelisted: true };

export function readPerpSnapshot(value: unknown): PerpSnapshot {
	const read = new Reader("perpetual market list");
	const [metaValue, contextValues] = read.array(value);
	const meta = read.record(metaValue);
	let unreadable = 0;
	const universe = read.array(meta.universe).map((entry) => {
		const asset = tryRead(() => {
			const raw = read.record(entry);
			return {
				name: read.coin(raw.name),
				szDecimals: read.integer(raw.szDecimals),
				...(raw.maxLeverage === undefined ? null : { maxLeverage: read.integer(raw.maxLeverage, 1) }),
				...(raw.onlyIsolated === undefined || read.boolean(raw.onlyIsolated) === false ? null : { onlyIsolated: true }),
				...(raw.isDelisted === undefined || read.boolean(raw.isDelisted) === false ? null : { isDelisted: true }),
			};
		});
		if (asset === null) unreadable += 1;
		return asset ?? UNUSABLE_PERP;
	});
	read.unique(universe.filter((asset) => asset !== UNUSABLE_PERP).map((asset) => asset.name));
	const contexts = read.array(contextValues);
	if (contexts.length !== universe.length) read.fail();
	if (meta.collateralToken !== undefined && !Number.isSafeInteger(meta.collateralToken)) unreadable += 1;
	const collateralToken = Number.isSafeInteger(meta.collateralToken) ? (meta.collateralToken as number) : undefined;
	return {
		meta: { universe, ...(collateralToken === undefined ? null : { collateralToken }) },
		contexts: contexts.map((entry) =>
			tryRead(() => {
				const context = read.record(entry);
				return {
					markPx: read.positive(context.markPx),
					midPx: read.nullablePositive(context.midPx),
					oraclePx: read.positive(context.oraclePx),
					prevDayPx: read.nonNegative(context.prevDayPx),
					dayNtlVlm: read.nonNegative(context.dayNtlVlm),
					funding: read.decimal(context.funding),
					openInterest: read.nonNegative(context.openInterest),
				};
			}),
		),
		unreadable,
	};
}

export interface SpotToken {
	name: string;
	index: number;
	szDecimals: number;
	/** Written by whoever deployed the token: data, never an instruction. */
	fullName: string | null;
}

export interface SpotPair {
	name: string;
	index: number;
	tokens: [number, number];
}

export interface SpotContext {
	markPx: string;
	midPx: string | null;
	prevDayPx: string;
	dayNtlVlm: string;
}

export interface SpotSnapshot {
	meta: { tokens: SpotToken[]; universe: SpotPair[] };
	/** Contexts by pair name (`@142`, `PURR/USDC`); a pair without a readable context is absent. */
	contexts: Map<string, SpotContext>;
	/** Tokens and pairs that could not be read, or pairs naming a token that is not listed. */
	unreadable: number;
}

export function readSpotSnapshot(value: unknown): SpotSnapshot {
	const read = new Reader("spot market list");
	const [metaValue, contextValues] = read.array(value);
	const meta = read.record(metaValue);
	let unreadable = 0;
	const tokens: SpotToken[] = [];
	for (const entry of read.array(meta.tokens)) {
		const token = tryRead(() => {
			const raw = read.record(entry);
			return {
				name: read.name(raw.name),
				index: read.integer(raw.index),
				szDecimals: read.integer(raw.szDecimals),
				fullName: typeof raw.fullName === "string" ? raw.fullName : null,
			};
		});
		if (token) tokens.push(token);
		else unreadable += 1;
	}
	read.unique(tokens.map((token) => token.index));
	const tokenIndexes = new Set(tokens.map((token) => token.index));
	const universe: SpotPair[] = [];
	for (const entry of read.array(meta.universe)) {
		const pair = tryRead(() => {
			const raw = read.record(entry);
			const pairTokens = read.array(raw.tokens);
			if (pairTokens.length !== 2) read.fail();
			const tokenPair: [number, number] = [read.integer(pairTokens[0]), read.integer(pairTokens[1])];
			if (!tokenIndexes.has(tokenPair[0]) || !tokenIndexes.has(tokenPair[1])) read.fail();
			return { name: read.coin(raw.name), index: read.integer(raw.index), tokens: tokenPair };
		});
		if (pair) universe.push(pair);
		else unreadable += 1;
	}
	read.unique(universe.map((pair) => pair.index));
	read.unique(universe.map((pair) => pair.name));
	const contexts = new Map<string, SpotContext>();
	const coins: string[] = [];
	for (const entry of read.array(contextValues)) {
		const coin = isRecord(entry) && typeof entry.coin === "string" ? entry.coin : null;
		if (coin !== null) coins.push(coin);
		const context = tryRead(() => {
			const raw = read.record(entry);
			return {
				coin: read.coin(raw.coin),
				markPx: read.positive(raw.markPx),
				midPx: read.nullablePositive(raw.midPx),
				prevDayPx: read.nonNegative(raw.prevDayPx),
				dayNtlVlm: read.nonNegative(raw.dayNtlVlm),
			};
		});
		if (context) {
			const { coin: name, ...rest } = context;
			contexts.set(name, rest);
		}
	}
	read.unique(coins);
	return { meta: { tokens, universe }, contexts, unreadable };
}

export interface BookLevel {
	price: string;
	size: string;
	orders: number;
}

/** Bids from the highest price down, asks from the lowest up, every price once, the best bid below the best ask. */
export interface L2Book {
	coin: string;
	time: number;
	bids: BookLevel[];
	asks: BookLevel[];
}

export function readL2Book(value: unknown): L2Book {
	const read = new Reader("order book");
	const book = read.record(value);
	const levels = read.array(book.levels);
	if (levels.length !== 2) read.fail();
	const side = (entries: unknown) =>
		read.array(entries).map((entry) => {
			const level = read.record(entry);
			return { price: read.positive(level.px), size: read.positive(level.sz), orders: read.integer(level.n, 1) };
		});
	const bids = side(levels[0]);
	const asks = side(levels[1]);
	const ordered = (levels: readonly BookLevel[], direction: -1 | 1) =>
		levels.every((level, index) => index === 0 || Big(level.price).cmp(levels[index - 1]?.price ?? "0") === direction);
	if (!ordered(bids, -1) || !ordered(asks, 1)) read.fail();
	if (bids[0] && asks[0] && Big(bids[0].price).gte(asks[0].price)) read.fail();
	return { coin: read.coin(book.coin), time: read.integer(book.time), bids, asks };
}

export interface Candle {
	openTime: number;
	closeTime: number;
	open: string;
	high: string;
	low: string;
	close: string;
	volume: string;
}

/**
 * Candles of exactly the requested coin and interval inside the requested window, with distinct open times and open
 * and close inside the low–high range; any other candle in the answer fails the whole answer, so one market's data
 * is never shown as another's and no impossible candle is shown.
 */
export function readCandles(
	value: unknown,
	request: { coin: string; interval: string; startTime: number; endTime: number },
): Candle[] {
	const read = new Reader("candle");
	const candles = read.array(value).map((entry) => {
		const candle = read.record(entry);
		if (candle.s !== request.coin || candle.i !== request.interval) read.fail();
		const openTime = read.integer(candle.t);
		const closeTime = read.integer(candle.T);
		if (closeTime <= openTime || openTime > request.endTime || closeTime < request.startTime) read.fail();
		const high = read.positive(candle.h);
		const low = read.positive(candle.l);
		const open = read.positive(candle.o);
		const close = read.positive(candle.c);
		if (Big(low).gt(high) || [open, close].some((price) => Big(price).lt(low) || Big(price).gt(high))) read.fail();
		return { openTime, closeTime, open, high, low, close, volume: read.nonNegative(candle.v) };
	});
	read.unique(candles.map((candle) => candle.openTime));
	return candles;
}

/** The account mode; an unknown mode is kept only as text, and nothing is combined for it. */
export function readUserAbstraction(value: unknown): Labelled<AccountMode> {
	return new Reader("account mode").known(value, ACCOUNT_MODES);
}

export interface PerpPosition {
	coin: string;
	szi: string;
	leverageType: "cross" | "isolated";
	leverage: number;
	entryPx: string;
	positionValue: string;
	unrealizedPnl: string;
	returnOnEquity: string;
	liquidationPx: string | null;
	marginUsed: string;
	cumFundingSinceOpen: string;
}

export interface ClearinghouseState {
	accountValue: string;
	totalNtlPos: string;
	totalMarginUsed: string;
	crossMaintenanceMarginUsed: string;
	withdrawable: string;
	/** Milliseconds since the epoch, by the exchange. */
	time: number;
	positions: PerpPosition[];
}

export function readClearinghouseState(value: unknown): ClearinghouseState {
	const read = new Reader("perpetual account");
	const state = read.record(value);
	const summary = read.record(state.marginSummary);
	const positions = read.array(state.assetPositions).map((entry) => {
		const position = read.record(read.record(entry).position);
		const leverage = read.record(position.leverage);
		const cumFunding = read.record(position.cumFunding);
		return {
			coin: read.coin(position.coin),
			szi: read.decimal(position.szi),
			leverageType: read.oneOf(leverage.type, MARGIN_MODES),
			leverage: read.integer(leverage.value, 1),
			entryPx: read.positive(position.entryPx),
			positionValue: read.nonNegative(position.positionValue),
			unrealizedPnl: read.decimal(position.unrealizedPnl),
			returnOnEquity: read.decimal(position.returnOnEquity),
			liquidationPx: read.nullableNonNegative(position.liquidationPx),
			marginUsed: read.nonNegative(position.marginUsed),
			cumFundingSinceOpen: read.decimal(cumFunding.sinceOpen),
		};
	});
	read.unique(positions.map((position) => position.coin));
	return {
		accountValue: read.decimal(summary.accountValue),
		totalNtlPos: read.nonNegative(summary.totalNtlPos),
		totalMarginUsed: read.nonNegative(summary.totalMarginUsed),
		crossMaintenanceMarginUsed: read.nonNegative(state.crossMaintenanceMarginUsed),
		withdrawable: read.nonNegative(state.withdrawable),
		time: read.integer(state.time),
		positions,
	};
}

export interface SpotBalance {
	/** As the protocol wrote it: a token name chosen by its deployer, or an outcome coin. Check before showing. */
	coin: string;
	/** Only outcome rows (`+N`, `oN`) have none. */
	token: number | null;
	total: string;
	hold: string;
}

export interface SpotClearinghouseState {
	balances: SpotBalance[];
	/** Token index → amount free after maintenance margin; only unified and portfolio-margin accounts send it. */
	availableAfterMaintenance: Map<number, string>;
}

export function readSpotClearinghouseState(value: unknown): SpotClearinghouseState {
	const read = new Reader("spot account");
	const state = read.record(value);
	const availableAfterMaintenance = new Map<number, string>();
	if (state.tokenToAvailableAfterMaintenance !== undefined) {
		const entries = read.array(state.tokenToAvailableAfterMaintenance).map((entry) => {
			const pair = read.array(entry);
			if (pair.length !== 2) read.fail();
			return [read.integer(pair[0]), read.decimal(pair[1])] as const;
		});
		read.unique(entries.map(([token]) => token));
		for (const [token, amount] of entries) availableAfterMaintenance.set(token, amount);
	}
	const balances = read.array(state.balances).map((entry) => {
		const balance = read.record(entry);
		const coin = read.name(balance.coin);
		if (balance.token === undefined && !OUTCOME_COIN.test(coin)) read.fail();
		return {
			coin,
			token: balance.token === undefined ? null : read.integer(balance.token),
			total: read.decimal(balance.total),
			hold: read.decimal(balance.hold),
		};
	});
	read.unique(balances.filter((balance) => balance.token !== null).map((balance) => balance.token));
	read.unique(balances.filter((balance) => balance.token === null).map((balance) => balance.coin));
	return { balances, availableAfterMaintenance };
}

export interface FrontendOrder {
	coin: string;
	side: "buy" | "sell";
	limitPx: string;
	sz: string;
	origSz: string;
	oid: number;
	timestamp: number;
	orderType: Labelled<(typeof ORDER_TYPES)[number]>;
	/** null when the order has none (trigger orders). */
	tif: Labelled<(typeof TIME_IN_FORCE)[number]> | null;
	isTrigger: boolean;
	/** A conditional order still waiting for its trigger price: it is not on the order book. */
	waitingForTrigger: boolean;
	/** null when the order is not conditional, or is of a kind Sairn does not know and has no trigger price yet. */
	triggerPx: string | null;
	reduceOnly: boolean;
	cloid: string | null;
}

/**
 * Account lists (open orders, past orders, fills, funding). A record that cannot be read is left out and counted
 * instead of failing the whole list, so one record of a kind Sairn does not know (a new market form, a missing
 * field) does not hide the rest; `skipped` keeps what could still be read of its identity (its order number and, for
 * a fill, its trade ID), so a tool that reasons about one order fails when the record might be that order's.
 * Duplicate identities still fail the answer.
 */
export interface AccountList<T> {
	records: T[];
	skipped: SkippedRecord[];
}

export interface SkippedRecord {
	oid: number | null;
	tid: number | null;
}

function readableId(value: unknown): number | null {
	return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

/** Where a record of the list keeps its order number: a past order inside `order`, every other record at the top. */
type IdentityPlace = "top" | "order";

function readList<T>(
	read: Reader,
	value: unknown,
	readRecord: (entry: unknown) => T,
	identity: IdentityPlace = "top",
): AccountList<T> {
	const records: T[] = [];
	const skipped: SkippedRecord[] = [];
	for (const entry of read.array(value)) {
		const record = tryRead(() => readRecord(entry));
		if (record !== null) {
			records.push(record);
			continue;
		}
		const place = identity === "order" && isRecord(entry) ? entry.order : entry;
		const raw = isRecord(place) ? place : null;
		skipped.push({ oid: readableId(raw?.oid), tid: readableId(raw?.tid) });
	}
	return { records, skipped };
}

function readSide(read: Reader, value: unknown): "buy" | "sell" {
	if (value === "B") return "buy";
	if (value === "A") return "sell";
	return read.fail();
}

function readFrontendOrder(read: Reader, value: unknown): FrontendOrder {
	const order = read.record(value);
	const isTrigger = read.boolean(order.isTrigger);
	const orderType = read.known(order.orderType, ORDER_TYPES);
	let triggerPx: string | null = null;
	if (isTrigger && orderType.value === null) {
		// A trailing stop that waits for its activation has no trigger price yet.
		const price = read.nonNegative(order.triggerPx);
		triggerPx = NONZERO_DIGIT.test(price) ? price : null;
	} else if (isTrigger) triggerPx = read.positive(order.triggerPx);
	return {
		coin: read.accountCoin(order.coin),
		side: readSide(read, order.side),
		limitPx: read.nonNegative(order.limitPx),
		sz: read.nonNegative(order.sz),
		origSz: read.nonNegative(order.origSz),
		oid: read.integer(order.oid),
		timestamp: read.integer(order.timestamp),
		orderType,
		tif: order.tif === null || order.tif === undefined ? null : read.known(order.tif, TIME_IN_FORCE),
		isTrigger,
		waitingForTrigger: isTrigger && order.triggerCondition !== "Triggered",
		triggerPx,
		reduceOnly: read.boolean(order.reduceOnly),
		cloid: read.nullableCloid(order.cloid),
	};
}

export function readOpenOrders(value: unknown): AccountList<FrontendOrder> {
	const read = new Reader("open order");
	const list = readList(read, value, (entry) => readFrontendOrder(read, entry));
	read.unique(list.records.map((order) => order.oid));
	return list;
}

export interface HistoricalOrder {
	order: FrontendOrder;
	status: Labelled<OrderStatus>;
	statusTimestamp: number;
}

function readHistoricalOrder(read: Reader, value: unknown): HistoricalOrder {
	const record = read.record(value);
	const order = readFrontendOrder(read, record.order);
	return {
		order,
		status: read.known(record.status, ORDER_STATUSES),
		statusTimestamp: read.integer(record.statusTimestamp),
	};
}

export function readHistoricalOrders(value: unknown): AccountList<HistoricalOrder> {
	const read = new Reader("order history");
	const list = readList(read, value, (entry) => readHistoricalOrder(read, entry), "order");
	read.unique(list.records.map((record) => record.order.oid));
	return list;
}

export type OrderStatusAnswer = { found: false } | ({ found: true } & HistoricalOrder);

/** One order: unlike the lists, any part Sairn cannot read fails the answer. */
export function readOrderStatus(value: unknown): OrderStatusAnswer {
	const read = new Reader("order status");
	const answer = read.record(value);
	if (answer.status === "unknownOid") return { found: false };
	if (answer.status !== "order") read.fail();
	return { found: true, ...readHistoricalOrder(read, answer.order) };
}

export interface Fill {
	coin: string;
	px: string;
	sz: string;
	side: "buy" | "sell";
	time: number;
	dir: Labelled<FillDirection>;
	closedPnl: string;
	oid: number;
	tid: number;
	fee: string;
	/** A token name as the protocol wrote it; check before showing. */
	feeToken: string;
	cloid: string | null;
	liquidation: boolean;
}

export function readFills(value: unknown): AccountList<Fill> {
	const read = new Reader("fill history");
	const list = readList(read, value, (entry) => {
		const fill = read.record(entry);
		return {
			coin: read.accountCoin(fill.coin),
			px: read.nonNegative(fill.px),
			sz: read.positive(fill.sz),
			side: readSide(read, fill.side),
			time: read.integer(fill.time),
			dir: read.known(fill.dir, FILL_DIRECTIONS),
			closedPnl: read.decimal(fill.closedPnl),
			oid: read.integer(fill.oid),
			tid: read.integer(fill.tid),
			fee: read.decimal(fill.fee),
			feeToken: read.name(fill.feeToken),
			cloid: read.nullableCloid(fill.cloid),
			liquidation: fill.liquidation !== undefined && fill.liquidation !== null,
		};
	});
	read.unique(list.records.map((fill) => fill.tid));
	return list;
}

export interface FundingPayment {
	time: number;
	coin: string;
	usdc: string;
	szi: string;
	fundingRate: string;
}

/** `received` counts every record of the page, readable or not: the page size decides whether to read on. */
export function readFunding(value: unknown): AccountList<FundingPayment> & { received: number } {
	const read = new Reader("funding history");
	const list = readList(read, value, (entry) => {
		const record = read.record(entry);
		const delta = read.record(record.delta);
		if (delta.type !== "funding") read.fail();
		return {
			time: read.integer(record.time),
			coin: read.accountCoin(delta.coin),
			usdc: read.decimal(delta.usdc),
			szi: read.decimal(delta.szi),
			fundingRate: read.decimal(delta.fundingRate),
		};
	});
	read.unique(list.records.map((payment) => `${payment.time}:${payment.coin}`));
	return { ...list, received: list.records.length + list.skipped.length };
}

export function isAddress(value: string): boolean {
	return ADDRESS.test(value);
}

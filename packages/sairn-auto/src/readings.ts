import { ageOf, type ExchangeClock, type LocalClock, type Moment, momentOf } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type {
	ActivitySnapshot,
	ExchangePort,
	MarketSnapshot,
	StandingSnapshot,
	TokenBalance,
} from "./exchange-port.ts";
import { hardLimits, PREPARATION_MAX_AGE_MS, READ_TIMEOUT_MS, SNAPSHOT_MAX_AGE_MS, USAGE_WINDOW_MS } from "./limits.ts";
import { RefusedError, refusal, refuse } from "./refusal.ts";
import type { OrderRequest } from "./request.ts";
import { findSpotMarket, type SpotMarket } from "./rules/market.ts";

/** What a buy depends on besides the market and the money. */
export interface Buyer {
	standing: StandingSnapshot;
	/** Everything traded within the usage window. */
	activity: ActivitySnapshot;
}

/** The market and the account as the exchange described them for one order. */
export interface Quote {
	market: SpotMarket;
	snapshot: MarketSnapshot;
	balances: readonly TokenBalance[];
	/** Null for a sell: nobody needs a permission to reduce risk. */
	buyer: Buyer | null;
	/** When the oldest of them was asked for. */
	requestedAt: Moment;
}

/** Everything the exchange said that one order depends on. */
export interface Readings extends Quote {
	/** When the first question about this order was asked. */
	beganAt: Moment;
}

/**
 * Turns every failure of a reading, or of what was made of it, into a refusal that names its source. Of several readings
 * under one deadline it names the group: which of them was late is not told. It starts the
 * reading itself, because one that fails at once would otherwise leave those started before it without anyone to catch
 * their failure.
 */
export async function named<Result>(source: string, read: () => Promise<Result>): Promise<Result> {
	try {
		return await read();
	} catch (error) {
		throw error instanceof RefusedError ? error : new RefusedError(refusal("DATA_UNAVAILABLE", { source }));
	}
}

export async function readTime(
	port: ExchangePort,
	local: LocalClock,
	exchange: ExchangeClock,
	signal: AbortSignal,
): Promise<void> {
	const sent = momentOf(local);
	const isUsable = exchange.record(await named("time", () => port.readTime(signal)), sent);
	if (!isUsable) refuse("DATA_UNAVAILABLE", { source: "time" });
}

/** The largest number that is a date. */
const LATEST_DATE = 8_640_000_000_000_000;

/** The end of an approval when it can be used; null stays what it is, an agent that is not listed. */
export function readEnd(end: number | null): number | null {
	const isUsable = end === null || (Number.isSafeInteger(end) && end > 0 && end <= LATEST_DATE);
	return isUsable ? end : refuse("DATA_UNAVAILABLE", { source: "permissions" });
}

export interface ReadingContext {
	port: ExchangePort;
	local: LocalClock;
	exchange: ExchangeClock;
	account: string;
}

/** Reads all of it anew for one order, under one deadline; one missing answer refuses the order. */
export async function readForOrder(context: ReadingContext, request: OrderRequest): Promise<Quote> {
	const { port, local, exchange, account } = context;
	if (!hardLimits(port.network).markets.includes(request.market)) {
		refuse("MARKET_NOT_ALLOWED", { market: request.market });
	}
	return withDeadline(local, READ_TIMEOUT_MS, async (signal) => {
		const [meta] = await Promise.all([
			named("spot-meta", () => port.readSpotMeta(signal)),
			readTime(port, local, exchange, signal),
		]);
		const market = findSpotMarket(port.network, meta, request.market);
		if (!market) return refuse("DATA_UNAVAILABLE", { source: "spot-meta" });
		const now = exchange.now() ?? refuse("DATA_UNAVAILABLE", { source: "time" });
		const requestedAt = momentOf(local);
		const readBuyer = async (): Promise<Buyer> => {
			const [standing, activity] = await Promise.all([
				named("account", () => port.readStanding(account, signal)),
				named("activity", () => port.readActivity(account, now - USAGE_WINDOW_MS, signal)),
			]);
			return { standing, activity };
		};
		const [[snapshot], balances, buyer] = await Promise.all([
			named("market", () => port.readMarkets([market.coin], signal)),
			named("account", () => port.readBalances(account, signal)),
			request.side === "buy" ? readBuyer() : null,
		]);
		return { market, snapshot, balances, buyer, requestedAt };
	});
}

/**
 * Which of the readings is too old to act on. A computer that sleeps finds the answers it was waiting for when it wakes
 * up, so all of them are judged by this computer's clocks since they were asked for, and the book by the exchange's own
 * time too.
 */
export function findStale(
	{ beganAt, requestedAt, snapshot }: Readings,
	local: LocalClock,
	now: number,
): "exchange" | "market" | null {
	if (ageOf(beganAt, local) > PREPARATION_MAX_AGE_MS) return "exchange";
	const age = Math.max(ageOf(requestedAt, local), Math.abs(now - snapshot.time));
	return age <= SNAPSHOT_MAX_AGE_MS ? null : "market";
}

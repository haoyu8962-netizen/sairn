import { ageOf, type ExchangeClock, type LocalClock, type Moment, momentOf } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { AccountSnapshot, ExchangePort, MarketSnapshot, PermissionSnapshot } from "./exchange-port.ts";
import type { Authorization } from "./journal/ledger.ts";
import { hardLimits, READ_TIMEOUT_MS, SNAPSHOT_MAX_AGE_MS } from "./limits.ts";
import { RefusedError, refusal, refuse } from "./refusal.ts";
import type { OrderRequest } from "./request.ts";
import { findSpotMarket, type SpotMarket } from "./rules/market.ts";

/** What the exchange said about everything one order depends on. */
export interface Readings {
	market: SpotMarket;
	snapshot: MarketSnapshot;
	account: AccountSnapshot;
	/** When the oldest of the market and account requests was sent. */
	requestedAt: Moment;
}

/**
 * Turns every failure of a reading, or of what was made of it, into a refusal that names its source. It starts the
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

/**
 * The permissions when their end can be used; null stays what it is, an agent that is not listed. The terms are judged
 * with the order, so that an answer whose other part is broken still tells an earlier end.
 */
export async function readPermissions(
	port: ExchangePort,
	{ account, agent }: Pick<Authorization, "account" | "agent">,
	signal: AbortSignal,
): Promise<PermissionSnapshot> {
	const permissions = await port.readPermissions(account, agent, signal);
	const { agentValidUntil: end } = permissions;
	const isUsable = end === null || (Number.isSafeInteger(end) && end > 0 && end <= LATEST_DATE);
	return isUsable ? permissions : refuse("DATA_UNAVAILABLE", { source: "permissions" });
}

export interface ReadingContext {
	port: ExchangePort;
	local: LocalClock;
	exchange: ExchangeClock;
	account: string;
}

/** Reads all of it anew for one order, under one deadline; one missing answer refuses the order. */
export async function readForOrder(context: ReadingContext, request: OrderRequest): Promise<Readings> {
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
		const requestedAt = momentOf(local);
		const [snapshot, accountSnapshot] = await Promise.all([
			named("market", () => port.readMarket(market.coin, signal)),
			named("account", () => port.readAccount(account, signal)),
		]);
		return { market, snapshot, account: accountSnapshot, requestedAt };
	});
}

/** Both by this computer's clocks since the request, and by the exchange's own time of the book. */
export function isFresh({ requestedAt, snapshot }: Readings, local: LocalClock, now: number): boolean {
	return ageOf(requestedAt, local) <= SNAPSHOT_MAX_AGE_MS && Math.abs(now - snapshot.time) <= SNAPSHOT_MAX_AGE_MS;
}

import { ageOf, type ExchangeClock, type LocalClock, type Moment, momentOf } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type {
	AccountSnapshot,
	ExchangePort,
	MarketSnapshot,
	OrderLookup,
	PermissionSnapshot,
} from "./exchange-port.ts";
import type { Authorization } from "./journal/ledger.ts";
import { READ_TIMEOUT_MS, SNAPSHOT_MAX_AGE_MS } from "./limits.ts";
import { RefusedError, refusal, refuse } from "./refusal.ts";
import type { OrderRequest } from "./request.ts";
import { findSpotMarket, type SpotMarket } from "./rules/market.ts";

/** What the exchange said about everything one order depends on. */
export interface Readings {
	market: SpotMarket;
	snapshot: MarketSnapshot;
	account: AccountSnapshot;
	/** Read for buys only: nobody needs a permission to reduce risk. */
	permissions: PermissionSnapshot | null;
	/** Whether the exchange already has an order with this request's ID. */
	existing: OrderLookup;
	/** When the oldest of the market and account requests was sent. */
	requestedAt: Moment;
}

async function named<Result>(source: string, reading: Promise<Result>): Promise<Result> {
	try {
		return await reading;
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
	exchange.record(await named("time", port.readTime(signal)), sent);
}

export interface ReadingContext {
	port: ExchangePort;
	local: LocalClock;
	exchange: ExchangeClock;
	authorization: Authorization;
}

/** Reads all of it anew for one order, under one deadline; one missing answer refuses the order. */
export function readForOrder(context: ReadingContext, request: OrderRequest, cloid: string): Promise<Readings> {
	const { port, local, exchange, authorization } = context;
	const { account, agent } = authorization;
	const readings = withDeadline(local, READ_TIMEOUT_MS, async (signal) => {
		const [meta, existing, permissions] = await Promise.all([
			named("spot-meta", port.readSpotMeta(signal)),
			named("order", port.findOrder(account, cloid, signal)),
			request.side === "buy" ? named("permissions", port.readPermissions(account, agent, signal)) : null,
			readTime(port, local, exchange, signal),
		]);
		const market = findSpotMarket(port.network, meta, request.market);
		if (!market) return refuse("MARKET_NOT_ALLOWED", { market: request.market });
		const requestedAt = momentOf(local);
		const [snapshot, accountSnapshot] = await Promise.all([
			named("market", port.readMarket(market.coin, signal)),
			named("account", port.readAccount(account, signal)),
		]);
		return { market, snapshot, account: accountSnapshot, permissions, existing, requestedAt };
	});
	return named("exchange", readings);
}

/** Both by this computer's clocks since the request, and by the exchange's own time of the book. */
export function isFresh({ requestedAt, snapshot }: Readings, local: LocalClock, now: number): boolean {
	return ageOf(requestedAt, local) <= SNAPSHOT_MAX_AGE_MS && Math.abs(now - snapshot.time) <= SNAPSHOT_MAX_AGE_MS;
}

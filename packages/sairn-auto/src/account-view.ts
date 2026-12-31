import { USDC_TOKEN_INDEX } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import { checkStanding } from "./admission.ts";
import type { LocalClock } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { ExchangePort, MarketSnapshot, StandingSnapshot, TokenBalance } from "./exchange-port.ts";
import { hardLimits, MIN_SELL_USD, READ_TIMEOUT_MS, SNAPSHOT_MAX_AGE_MS } from "./limits.ts";
import { named } from "./readings.ts";
import { type Refusal, RefusedError, refuse } from "./refusal.ts";
import { findSpotMarket, type SpotMarket } from "./rules/market.ts";
import { readReferencePrices, resolveLimitPrice } from "./rules/price.ts";
import { freeBalance } from "./rules/spot-order.ts";

interface Holding {
	total: string;
	available: string;
}

interface Sale {
	/** Available in size steps and above the minimum at the default protected price. Never a promise of a fill. */
	sellable: string;
	/** The book may be stale or the local clock may be off. Only admission has the exchange time. */
	quoteTimeMismatch?: boolean;
	sellIssue?:
		| { code: "PRICE_UNAVAILABLE" | "BELOW_SIZE_STEP" }
		| { code: "BELOW_MINIMUM"; notional: string; minimum: string; sizeAtBid?: string };
}

/** Use only this overview's readings. The exchange clock and all other guards are checked at admission. */
function estimateSale(available: string, market: SpotMarket, snapshot: MarketSnapshot): Sale {
	const free = Big(available);
	if (free.eq(0)) return { sellable: "0" };
	const size = free.round(market.szDecimals, Big.roundDown);
	if (size.eq(0)) return { sellable: "0", sellIssue: { code: "BELOW_SIZE_STEP" } };
	const references = readReferencePrices("sell", snapshot);
	if (!references) {
		return { sellable: "0", sellIssue: { code: "PRICE_UNAVAILABLE" } };
	}
	const price = resolveLimitPrice("sell", null, references, market);
	const notional = size.times(price);
	if (notional.lt(MIN_SELL_USD)) {
		// A user limit can still work when the rounded holding clears the minimum at the current bid.
		const atBid = size.times(references.book).gte(MIN_SELL_USD) ? { sizeAtBid: size.toFixed() } : {};
		return {
			sellable: "0",
			sellIssue: { code: "BELOW_MINIMUM", notional: notional.toFixed(), minimum: MIN_SELL_USD, ...atBid },
		};
	}
	return { sellable: size.toFixed() };
}
export interface AccountView {
	usdc: Holding;
	markets: readonly (Holding & Sale & Omit<MarketSnapshot, "time"> & { id: string })[];
	/** Why the exchange's side does not allow buying right now; null when it does. */
	problem: Refusal | null;
}

function holdingOf(balances: readonly TokenBalance[], token: number): Holding {
	const available = freeBalance(balances, token).toFixed();
	return { total: balances.find((balance) => balance.token === token)?.total ?? "0", available };
}

function problemOf(standing: StandingSnapshot): Refusal | null {
	try {
		checkStanding(standing);
		return null;
	} catch (error) {
		if (error instanceof RefusedError && error.refusal.code !== "DATA_UNAVAILABLE") return error.refusal;
		throw error;
	}
}

/** Reads it anew. It is left for later when it would use up what a sell may need to ask. */
export async function readAccountView(
	port: ExchangePort,
	clock: LocalClock,
	account: string,
	superseded?: AbortSignal,
): Promise<AccountView> {
	const wait = port.waitForCapacity();
	if (wait > 0) refuse("TOO_FREQUENT", { rule: "requests" }, wait);
	const read = async (signal: AbortSignal): Promise<AccountView> => {
		const meta = await named("spot-meta", () => port.readSpotMeta(signal));
		// A late result must not start another batch of requests after an order invalidated the view.
		signal.throwIfAborted();
		const markets = hardLimits(port.network).markets.map((id) => {
			return findSpotMarket(port.network, meta, id) ?? refuse("DATA_UNAVAILABLE", { source: "spot-meta" });
		});
		const coins = markets.map(({ coin }) => coin);
		const [snapshots, balances, standing] = await Promise.all([
			named("market", () => port.readMarkets(coins, signal)),
			named("account", () => port.readBalances(account, signal)),
			named("account", () => port.readStanding(account, signal)),
		]);
		signal.throwIfAborted();
		return {
			usdc: holdingOf(balances, USDC_TOKEN_INDEX),
			markets: markets.map((market, index) => {
				const snapshot = snapshots[index];
				const { mark, bestBid, bestAsk } = snapshot;
				const holding = holdingOf(balances, market.baseToken);
				const sale = estimateSale(holding.available, market, snapshot);
				if (!(Math.abs(clock.wallNow() - snapshot.time) <= SNAPSHOT_MAX_AGE_MS)) sale.quoteTimeMismatch = true;
				return { id: market.id, mark, bestBid, bestAsk, ...holding, ...sale };
			}),
			problem: problemOf(standing),
		};
	};
	return named("exchange", () => withDeadline(clock, READ_TIMEOUT_MS, read, superseded));
}

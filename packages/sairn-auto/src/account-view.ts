import { USDC_TOKEN_INDEX } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import { checkStanding } from "./admission.ts";
import type { LocalClock } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { ExchangePort, MarketSnapshot, StandingSnapshot, TokenBalance } from "./exchange-port.ts";
import { hardLimits, READ_TIMEOUT_MS } from "./limits.ts";
import { named } from "./readings.ts";
import { type Refusal, RefusedError, refuse } from "./refusal.ts";
import { findSpotMarket } from "./rules/market.ts";
import { freeBalance } from "./rules/spot-order.ts";

interface Holding {
	total: string;
	available: string;
}

/**
 * The account and the markets it can trade, for whoever wants to decide on an order. `sellable` is what is available in
 * steps that the market trades: the fee of a buy is taken from the coins, which leaves an amount that is none.
 */
export interface AccountView {
	usdc: Holding;
	markets: readonly (Holding & Omit<MarketSnapshot, "time"> & { id: string; sellable: string })[];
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
export async function readAccountView(port: ExchangePort, clock: LocalClock, account: string): Promise<AccountView> {
	const wait = port.waitForCapacity();
	if (wait > 0) refuse("TOO_FREQUENT", { rule: "requests" }, wait);
	const read = async (signal: AbortSignal): Promise<AccountView> => {
		const meta = await named("spot-meta", () => port.readSpotMeta(signal));
		const markets = hardLimits(port.network).markets.map((id) => {
			return findSpotMarket(port.network, meta, id) ?? refuse("DATA_UNAVAILABLE", { source: "spot-meta" });
		});
		const coins = markets.map(({ coin }) => coin);
		const [snapshots, balances, standing] = await Promise.all([
			named("market", () => port.readMarkets(coins, signal)),
			named("account", () => port.readBalances(account, signal)),
			named("account", () => port.readStanding(account, signal)),
		]);
		return {
			usdc: holdingOf(balances, USDC_TOKEN_INDEX),
			markets: markets.map(({ id, baseToken, szDecimals }, index) => {
				const { mark, bestBid, bestAsk } = snapshots[index];
				const holding = holdingOf(balances, baseToken);
				const sellable = Big(holding.available).round(szDecimals, Big.roundDown).toFixed();
				return { id, mark, bestBid, bestAsk, ...holding, sellable };
			}),
			problem: problemOf(standing),
		};
	};
	return named("exchange", () => withDeadline(clock, READ_TIMEOUT_MS, read));
}

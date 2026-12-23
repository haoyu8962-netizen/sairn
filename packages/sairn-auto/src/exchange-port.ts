import type { DraftNetwork, SpotMetaInput } from "@sairn/hl-core/market-ids";
import type { OrderSide } from "@sairn/hl-core/rounding";

/**
 * Everything the executor needs from an exchange, and its only way out of this process. Amounts are the exchange's
 * decimal strings. A read that fails, times out or gives an answer it does not understand throws; it never guesses.
 * Every call ends when its signal is aborted: what it answers later is dropped, whatever it says.
 */
export interface ExchangePort {
	readonly network: DraftNetwork;
	/** True when orders reach a real network; such a port is refused while that network's gate is closed. */
	readonly live: boolean;
	readTime(signal: AbortSignal): Promise<number>;
	readSpotMeta(signal: AbortSignal): Promise<SpotMetaInput>;
	readMarket(coin: string, signal: AbortSignal): Promise<MarketSnapshot>;
	readAccount(account: string, signal: AbortSignal): Promise<AccountSnapshot>;
	readPermissions(account: string, agent: string, signal: AbortSignal): Promise<PermissionSnapshot>;
	findOrder(account: string, cloid: string, signal: AbortSignal): Promise<OrderLookup>;
	/** Sends one immediate-or-cancel spot order. It may be signed once and sent once; there is no retry inside. */
	placeSpotIoc(order: SpotIocOrder, signal: AbortSignal): Promise<PlaceAnswer>;
}

export interface MarketSnapshot {
	/** The exchange's own time of the book: a server that lags behind answers quickly with an old one. */
	time: number;
	mark: string;
	/** Null when that side of the book is empty. */
	bestBid: string | null;
	bestAsk: string | null;
}

export interface TokenBalance {
	/** The protocol's token index; names are not unique. */
	token: number;
	total: string;
	hold: string;
}

export interface AccountSnapshot {
	mode: string;
	balances: readonly TokenBalance[];
	/** How many more actions the exchange accepts from this address. */
	requestBudget: number;
}

export interface PermissionSnapshot {
	legalAllowed: boolean;
	/** The end of this agent's approval as the exchange lists it; null when the account does not list the agent. */
	agentValidUntil: number | null;
}

export interface SpotIocOrder {
	cloid: string;
	assetId: number;
	side: OrderSide;
	size: string;
	limitPrice: string;
	/** Exchange time after which the action must not be accepted. */
	expiresAfter: number;
}

export type PlaceAnswer =
	| { kind: "filled"; oid: number; filledSize: string; averagePrice: string }
	/** The exchange refused the order; nothing was executed. */
	| { kind: "rejected"; reason: string }
	/** Certain that nothing was signed or that no byte of it left this computer. */
	| { kind: "not-sent"; reason: string }
	| { kind: "unknown"; reason: string };

export type OrderLookup =
	/** Exactly the exchange's `unknownOid`. */
	{ kind: "absent" } | { kind: "found"; order: FoundOrder };

export interface FoundOrder {
	oid: number;
	coin: string;
	side: OrderSide;
	limitPrice: string;
	originalSize: string;
	/** `rejected` only for the exchange's rejection states; a state the port does not know is `other`. */
	state: "filled" | "rejected" | "canceled" | "open" | "other";
	filledSize: string | null;
	averagePrice: string | null;
}

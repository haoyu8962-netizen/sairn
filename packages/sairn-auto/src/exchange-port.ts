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
	/** One snapshot for each of `coins`, in that order. */
	readMarkets(coins: readonly string[], signal: AbortSignal): Promise<readonly MarketSnapshot[]>;
	readBalances(account: string, signal: AbortSignal): Promise<readonly TokenBalance[]>;
	/** What only a buy depends on. */
	readStanding(account: string, signal: AbortSignal): Promise<StandingSnapshot>;
	/** Check both the owner and listing. A sell only asks whether the listed deadline is now earlier. */
	readAgentEnd(
		account: string,
		agent: string,
		signal: AbortSignal,
		purpose: "verify" | "expiry",
		/** An earlier listed expiry still applies if the parallel owner check fails. */
		onListedEnd?: (end: number) => void,
	): Promise<number | null>;
	/** Asked when a person authorizes the agent. */
	readApproval(account: string, agent: string, signal: AbortSignal): Promise<ApprovalSnapshot>;
	findOrder(account: string, cloid: string, signal: AbortSignal): Promise<OrderLookup>;
	/** Open orders, and what was filled since `since`, an exchange time. An incomplete list throws. */
	readActivity(account: string, since: number, signal: AbortSignal): Promise<ActivitySnapshot>;
	/** What the account has besides spot coins; nothing for one that is only used here. */
	readHoldings(account: string, signal: AbortSignal): Promise<readonly OtherHolding[]>;
	/**
	 * How long until the questions of another buy, or of a look at the whole account, fit into what the exchange answers
	 * one computer in a minute; 0 when they do now. What is left is for selling.
	 */
	waitForCapacity(): number;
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

export interface StandingSnapshot {
	mode: string;
	/** How many more actions the exchange accepts from this address. */
	requestBudget: number;
	legalAllowed: boolean;
}

export interface NamedAgent {
	name: string;
	address: string;
}

export interface ApprovalSnapshot {
	/** The account whose agent it is, whichever that is; null when nobody has approved it. */
	owner: string | null;
	isListed: boolean;
	/** Null also when it is listed without an end. */
	validUntil: number | null;
	/** Every other agent that the account lists. The exchange never lists one without a name. */
	otherAgents: readonly NamedAgent[];
}

/** Trades of the account, whoever made them. */
export interface ActivitySnapshot {
	openOrders: number;
	fills: readonly AccountFill[];
}

export interface AccountFill {
	/** Exchange order ID, shared by the partial fills of one order. */
	oid: number;
	/** Exchange trade ID. Omitted only by synthetic exchanges without an execution stream. */
	tid?: number;
	/** Null when the order had no ID of its own. */
	cloid: string | null;
	coin: string;
	side: OrderSide;
	size: string;
	price: string;
	/** Exchange time. */
	time: number;
}

export type OtherHolding =
	| "sub-accounts"
	| "led-vaults"
	| "vault-deposits"
	| "staking"
	| "borrow-lend"
	| "perp-positions";

export interface SpotIocOrder {
	/** The key that signs it. */
	agent: string;
	cloid: string;
	assetId: number;
	side: OrderSide;
	size: string;
	limitPrice: string;
	/** Exchange time when it was judged. */
	sentAt: number;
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

import type { DraftNetwork, SpotMetaInput } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import type {
	AccountSnapshot,
	ExchangePort,
	FoundOrder,
	MarketSnapshot,
	OrderLookup,
	PermissionSnapshot,
	PlaceAnswer,
	SpotIocOrder,
} from "../exchange-port.ts";
import type { ManualClock } from "./manual-clock.ts";

const USDC = 0;

interface FakeToken {
	index: number;
	/** The exchange's own token name; the market ID shows another one. */
	name: string;
	szDecimals: number;
	pair: number;
	price: string;
}

const TOKENS: readonly FakeToken[] = [
	{ index: 1129, name: "UNIT", szDecimals: 5, pair: 1054, price: "95000" },
	{ index: 1242, name: "UETH", szDecimals: 4, pair: 1137, price: "3200" },
	{ index: 1279, name: "USOL", szDecimals: 3, pair: 1165, price: "140" },
	{ index: 1105, name: "HYPE", szDecimals: 2, pair: 1035, price: "25" },
	{ index: 9, name: "PURR", szDecimals: 0, pair: 900, price: "0.2" },
];

export const TOKEN = { USDC, BTC: 1129, ETH: 1242, SOL: 1279, HYPE: 1105, PURR: 9 } as const;

export type PlaceFault =
	/** The order executes, its answer never arrives. */
	| "answer-lost"
	/** The order never arrives. */
	| "request-lost"
	/** The order executes and the connection stays silent. */
	| "silent"
	/** The order executes, the answer reports more than was asked for. */
	| "impossible-fill"
	/** The order executes, the answer cannot be read. */
	| "garbage"
	| "throws"
	| "not-sent"
	| "rejected";

export type ReadName = "time" | "spotMeta" | "market" | "account" | "permissions" | "order";
export type ReadFault = "fails" | "silent";

interface FakeOrder {
	request: SpotIocOrder;
	found: FoundOrder;
}

function untilAborted(signal: AbortSignal): Promise<never> {
	return new Promise((_, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
}

/** The one account the fake exchange knows. */
export const FAKE_ACCOUNT = `0x${"a".repeat(40)}`;

/**
 * An exchange in memory with one account. It is deliberately less careful than the executor has to be: it executes an
 * order ID as often as it is sent, and it fails in every way a network can when it is told to.
 */
export class FakeExchange implements ExchangePort {
	readonly network: DraftNetwork = "testnet";
	readonly live = false;
	readonly balances = new Map<number, { total: string; hold: string }>();
	readonly markets = new Map<string, MarketSnapshot>();
	/** Everything that arrived, in order. */
	readonly orders: FakeOrder[] = [];
	readonly reads: ReadName[] = [];
	/** The agents whose permissions were asked for, in order. */
	readonly agentsAsked: string[] = [];
	readonly readFaults = new Map<ReadName, ReadFault>();
	permissions: PermissionSnapshot = { legalAllowed: true, agentValidUntil: null };
	mode = "disabled";
	requestBudget = 10_000;
	/** What the exchange's clock shows more than this computer's. */
	timeOffset = 0;
	/** How far the exchange's book lags behind its clock. */
	bookAge = 0;
	/** Lookups answer that they do not know the order. */
	hidesOrders = false;
	/** The most one order gets filled. */
	liquidity: string | null = null;
	/** Runs when an order arrives, before anything else happens to it. */
	onPlace: ((order: SpotIocOrder) => void) | null = null;
	placeFault: PlaceFault | null = null;
	readonly #clock: ManualClock;
	#oid = 1_000;

	constructor(clock: ManualClock) {
		this.#clock = clock;
		this.balances.set(USDC, { total: "5000", hold: "0" });
		for (const { pair, price } of TOKENS) this.setPrice(`@${pair}`, price);
	}

	now(): number {
		return this.#clock.wallNow() + this.timeOffset;
	}

	setPrice(coin: string, price: string): void {
		this.markets.set(coin, { time: 0, mark: price, bestBid: price, bestAsk: price });
	}

	balanceOf(token: number): string {
		return this.balances.get(token)?.total ?? "0";
	}

	async readTime(signal: AbortSignal): Promise<number> {
		return this.#read("time", signal, () => this.now());
	}

	async readSpotMeta(signal: AbortSignal): Promise<SpotMetaInput> {
		return this.#read("spotMeta", signal, () => ({
			tokens: [{ name: "USDC", index: USDC, szDecimals: 8 }, ...TOKENS],
			universe: TOKENS.map(({ index, pair }) => ({ name: `@${pair}`, index: pair, tokens: [index, USDC] })),
		}));
	}

	async readMarket(coin: string, signal: AbortSignal): Promise<MarketSnapshot> {
		return this.#read("market", signal, () => {
			const market = this.markets.get(coin);
			if (!market) throw new Error(`No market ${coin}.`);
			return { ...market, time: this.now() - this.bookAge };
		});
	}

	async readAccount(account: string, signal: AbortSignal): Promise<AccountSnapshot> {
		this.#requireAccount(account);
		return this.#read("account", signal, () => ({
			mode: this.mode,
			requestBudget: this.requestBudget,
			balances: [...this.balances].map(([token, balance]) => ({ token, ...balance })),
		}));
	}

	async readPermissions(account: string, agent: string, signal: AbortSignal): Promise<PermissionSnapshot> {
		this.#requireAccount(account);
		this.agentsAsked.push(agent);
		return this.#read("permissions", signal, () => ({ ...this.permissions }));
	}

	async findOrder(account: string, cloid: string, signal: AbortSignal): Promise<OrderLookup> {
		this.#requireAccount(account);
		return this.#read("order", signal, () => {
			const order = this.hidesOrders ? undefined : this.orders.find(({ request }) => request.cloid === cloid);
			return order ? { kind: "found", order: { ...order.found } } : { kind: "absent" };
		});
	}

	async placeSpotIoc(order: SpotIocOrder, signal: AbortSignal): Promise<PlaceAnswer> {
		this.onPlace?.(order);
		const fault = this.placeFault;
		this.placeFault = null;
		if (fault === "not-sent") return { kind: "not-sent", reason: "no connection" };
		if (fault === "throws") throw new Error("socket closed");
		if (fault === "request-lost") return { kind: "unknown", reason: "connection lost" };
		if (fault === "rejected") return this.#reject(order, "Order rejected.");
		const answer = this.#execute(order);
		if (fault === "answer-lost") return { kind: "unknown", reason: "connection lost" };
		if (fault === "silent") return untilAborted(signal);
		if (fault === "garbage") return null as unknown as PlaceAnswer;
		if (fault === "impossible-fill" && answer.kind === "filled") {
			return { ...answer, filledSize: Big(order.size).times(2).toFixed() };
		}
		return answer;
	}

	#requireAccount(account: string): void {
		if (account !== FAKE_ACCOUNT) throw new Error("No such account.");
	}

	async #read<Result>(name: ReadName, signal: AbortSignal, answer: () => Result): Promise<Result> {
		this.reads.push(name);
		const fault = this.readFaults.get(name);
		if (fault === "silent") return untilAborted(signal);
		if (fault === "fails") throw new Error(`${name} failed`);
		return answer();
	}

	#record(order: SpotIocOrder, state: FoundOrder["state"], filledSize: string, averagePrice: string | null): number {
		this.#oid += 1;
		const coin = `@${order.assetId - 10_000}`;
		const { side, limitPrice, size: originalSize } = order;
		const found = { oid: this.#oid, coin, side, limitPrice, originalSize, state, filledSize, averagePrice };
		this.orders.push({ request: { ...order }, found });
		return this.#oid;
	}

	#reject(order: SpotIocOrder, reason: string): PlaceAnswer {
		this.#record(order, "rejected", "0", null);
		return { kind: "rejected", reason };
	}

	#execute(order: SpotIocOrder): PlaceAnswer {
		if (this.now() > order.expiresAfter) return { kind: "rejected", reason: "The action has expired." };
		const token = TOKENS.find(({ pair }) => pair === order.assetId - 10_000);
		const market = token && this.markets.get(`@${token.pair}`);
		if (!token || !market) return this.#reject(order, "Unknown asset.");
		const isBuy = order.side === "buy";
		const price = isBuy ? market.bestAsk : market.bestBid;
		const isMatched = price !== null && (isBuy ? Big(price).lte(order.limitPrice) : Big(price).gte(order.limitPrice));
		if (!isMatched) {
			return this.#reject(order, "Order could not immediately match against any resting orders.");
		}
		const isPartial = this.liquidity !== null && Big(this.liquidity).lt(order.size);
		const filled = isPartial ? Big(this.liquidity as string) : Big(order.size);
		const cost = filled.times(price);
		this.#move(token.index, isBuy ? filled : filled.times(-1));
		this.#move(USDC, isBuy ? cost.times(-1) : cost);
		const oid = this.#record(order, isPartial ? "canceled" : "filled", filled.toFixed(), price);
		return { kind: "filled", oid, filledSize: filled.toFixed(), averagePrice: price };
	}

	#move(token: number, change: Big): void {
		const { total, hold } = this.balances.get(token) ?? { total: "0", hold: "0" };
		this.balances.set(token, { total: Big(total).plus(change).toFixed(), hold });
	}
}

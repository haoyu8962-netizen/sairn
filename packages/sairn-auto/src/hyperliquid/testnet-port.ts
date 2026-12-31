import type { AbstractWallet } from "@nktkas/hyperliquid/signing";
import type { SpotMetaInput } from "@sairn/hl-core/market-ids";
import { ageOf, type LocalClock, type Moment, momentOf, systemClock } from "../clock.ts";
import type {
	ActivitySnapshot,
	ApprovalSnapshot,
	ExchangePort,
	MarketSnapshot,
	OrderLookup,
	OtherHolding,
	PlaceAnswer,
	SpotIocOrder,
	StandingSnapshot,
	TokenBalance,
} from "../exchange-port.ts";
import {
	MAX_FILLS,
	readBalances,
	readDistinctAgents,
	readFills,
	readLegalAllowed,
	readOtherHoldings,
	readOwner,
	readRequestBudget,
} from "./account-answers.ts";
import { readInteger, readList, readObject, readPositiveDecimal, readText, UnreadableAnswerError } from "./fields.ts";
import { NoAnswerError, type Post } from "./http.ts";
import { readOrderLookup, readPlaceAnswer } from "./order-answers.ts";
import { RequestWeight, weightOf } from "./request-weight.ts";
import { signSpotIoc } from "./spot-order.ts";

/** Which pairs exist and how many decimals they have; both are fixed once a pair is listed. */
const SPOT_META_MAX_AGE_MS = 10 * 60 * 1_000;

export interface TestnetPortOptions {
	post: Post;
	/** The key of an agent, when this computer has it. */
	findWallet: (agent: string) => AbstractWallet | null;
	clock?: LocalClock;
}

function bestPrice(levels: unknown): string | null {
	const [best] = readList(levels);
	if (best === undefined) return null;
	const { px, sz, n } = readObject(best);
	if (readInteger(n) < 1) throw new UnreadableAnswerError("orders at the best price");
	readPositiveDecimal(sz);
	return readPositiveDecimal(px);
}

/** Hyperliquid's testnet as the executor sees it. Every question is asked once and every order is sent once. */
export class TestnetPort implements ExchangePort {
	readonly network = "testnet";
	readonly live = true;
	readonly #post: Post;
	readonly #findWallet: TestnetPortOptions["findWallet"];
	readonly #clock: LocalClock;
	readonly #weight: RequestWeight;
	#spotMeta: { value: SpotMetaInput; at: Moment } | null = null;

	constructor({ post, findWallet, clock = systemClock }: TestnetPortOptions) {
		this.#post = post;
		this.#findWallet = findWallet;
		this.#clock = clock;
		this.#weight = new RequestWeight(clock);
	}

	async readTime(signal: AbortSignal): Promise<number> {
		return readInteger(readObject(await this.#ask({ type: "exchangeStatus" }, signal)).time);
	}

	async readSpotMeta(signal: AbortSignal): Promise<SpotMetaInput> {
		if (this.#spotMeta && ageOf(this.#spotMeta.at, this.#clock) <= SPOT_META_MAX_AGE_MS) return this.#spotMeta.value;
		const at = momentOf(this.#clock);
		const value = readObject(await this.#ask({ type: "spotMeta" }, signal)) as unknown as SpotMetaInput;
		readList(value.tokens);
		readList(value.universe);
		signal.throwIfAborted();
		this.#spotMeta = { value, at };
		return value;
	}

	async readMarkets(coins: readonly string[], signal: AbortSignal): Promise<readonly MarketSnapshot[]> {
		const [answer, ...books] = await Promise.all([
			this.#ask({ type: "spotMetaAndAssetCtxs" }, signal),
			...coins.map((coin) => this.#ask({ type: "l2Book", coin }, signal)),
		]);
		const prices = readList(readList(answer)[1]).map(readObject);
		return coins.map((name, index) => {
			const { coin, time, levels } = readObject(books[index]);
			if (coin !== name) throw new UnreadableAnswerError("the book that was asked for");
			const sides = readList(levels);
			if (sides.length !== 2) throw new UnreadableAnswerError("two sides of the book");
			const [bids, asks] = sides;
			const marks = prices.filter((entry) => entry.coin === name);
			if (marks.length !== 1) throw new UnreadableAnswerError("one mark for the pair");
			const mark = readPositiveDecimal(marks[0].markPx);
			return { time: readInteger(time), mark, bestBid: bestPrice(bids), bestAsk: bestPrice(asks) };
		});
	}

	async readBalances(user: string, signal: AbortSignal): Promise<readonly TokenBalance[]> {
		return readBalances(await this.#ask({ type: "spotClearinghouseState", user }, signal));
	}

	async readStanding(user: string, signal: AbortSignal): Promise<StandingSnapshot> {
		const [mode, limits, legal] = await Promise.all([
			this.#ask({ type: "userAbstraction", user }, signal),
			this.#ask({ type: "userRateLimit", user }, signal),
			this.#ask({ type: "legalCheck", user }, signal),
		]);
		return { mode: readText(mode), requestBudget: readRequestBudget(limits), legalAllowed: readLegalAllowed(legal) };
	}

	async readAgentEnd(
		user: string,
		agent: string,
		signal: AbortSignal,
		purpose: "verify" | "expiry" = "verify",
		onListedEnd?: (end: number) => void,
	): Promise<number | null> {
		const [end, owner] = await Promise.all([
			this.#ask({ type: "extraAgents", user }, signal).then((answer) => {
				const listed = readDistinctAgents(answer).find(({ address }) => address === agent);
				if (!listed) return null;
				const end = readInteger(listed.validUntil);
				if (!signal.aborted) onListedEnd?.(end);
				return end;
			}),
			purpose === "verify" ? this.#ask({ type: "userRole", user: agent }, signal).then(readOwner) : undefined,
		]);
		return purpose === "verify" && owner !== user ? null : end;
	}

	async readApproval(user: string, agent: string, signal: AbortSignal): Promise<ApprovalSnapshot> {
		const [agents, owner] = await Promise.all([
			this.#ask({ type: "extraAgents", user }, signal).then(readDistinctAgents),
			this.#ask({ type: "userRole", user: agent }, signal).then(readOwner),
		]);
		const listed = agents.find(({ address }) => address === agent);
		const otherAgents = agents
			.filter(({ address }) => address !== agent)
			.map(({ name, address }) => ({ name, address }));
		return { owner, isListed: listed !== undefined, validUntil: listed?.validUntil ?? null, otherAgents };
	}

	async findOrder(user: string, cloid: string, signal: AbortSignal): Promise<OrderLookup> {
		return readOrderLookup(await this.#ask({ type: "orderStatus", user, oid: cloid }, signal), cloid);
	}

	async readActivity(user: string, startTime: number, signal: AbortSignal): Promise<ActivitySnapshot> {
		// A timed-out response can still have cost the full list. Only an actual list releases the difference.
		const countFills = this.#weight.addFills(MAX_FILLS);
		const [orders, fills] = await Promise.all([
			this.#ask({ type: "openOrders", user }, signal).then(readList),
			this.#ask({ type: "userFillsByTime", user, startTime }, signal).then((answer) => {
				const list = readList(answer);
				countFills(list.length);
				return list;
			}),
		]);
		return { openOrders: orders.length, fills: readFills(fills, startTime) };
	}

	async readHoldings(user: string, signal: AbortSignal): Promise<readonly OtherHolding[]> {
		const ask = (type: string) => this.#ask({ type, user }, signal);
		const [subAccounts, leadingVaults, userVaultEquities, delegatorSummary, borrowLendUserState, clearinghouseState] =
			await Promise.all([
				ask("subAccounts"),
				ask("leadingVaults"),
				ask("userVaultEquities"),
				ask("delegatorSummary"),
				ask("borrowLendUserState"),
				ask("clearinghouseState"),
			]);
		return readOtherHoldings({
			subAccounts,
			leadingVaults,
			userVaultEquities,
			delegatorSummary,
			borrowLendUserState,
			clearinghouseState,
		});
	}

	waitForCapacity(): number {
		return this.#weight.waitForCapacity();
	}

	async placeSpotIoc(order: SpotIocOrder, signal: AbortSignal): Promise<PlaceAnswer> {
		const request = await this.#sign(order).catch(() => null);
		if (!request) return { kind: "not-sent", reason: "no signature" };
		this.#weight.add(1);
		try {
			return readPlaceAnswer(await this.#post("/exchange", request, signal), order.cloid);
		} catch (error) {
			const isUnsent = error instanceof NoAnswerError && error.isUnsent;
			return { kind: isUnsent ? "not-sent" : "unknown", reason: (error as Error).message };
		}
	}

	/** Null when this computer does not have the key. */
	async #sign(order: SpotIocOrder) {
		const wallet = this.#findWallet(order.agent);
		return wallet && signSpotIoc(wallet, order);
	}

	#ask(question: Readonly<Record<string, unknown>> & { type: string }, signal: AbortSignal): Promise<unknown> {
		this.#weight.add(weightOf(question.type));
		return this.#post("/info", question, signal);
	}
}

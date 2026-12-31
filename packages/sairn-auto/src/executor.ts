import { randomUUID } from "node:crypto";
import { createAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { admitOrder, checkMode, remainingUntil } from "./admission.ts";
import { ExchangeClock, type LocalClock, momentOf, systemClock } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { ActivitySnapshot, ApprovalSnapshot, ExchangePort } from "./exchange-port.ts";
import { failureReason, isGone, readTextIfPresent } from "./journal/directory.ts";
import { type FileOperations, JournalUnavailableError } from "./journal/journal-file.ts";
import {
	type Authorization,
	isUnresolved,
	type OrderAttempt,
	type OutcomeRecord,
	readOutcome,
} from "./journal/ledger.ts";
import { PermitDraft, type PermitState, readPermit, withdrawBuying } from "./journal/permit.ts";
import type { JournalRecords, SendingRecord, StoppedBy } from "./journal/records.ts";
import { Store } from "./journal/store.ts";
import {
	ACTION_LIFETIME_MS,
	ACTION_MIN_REMAINING_MS,
	hardLimits,
	type Limits,
	MIN_BUY_INTERVAL_MS,
	NO_BUY_BEFORE_EXPIRY_MS,
	READ_TIMEOUT_MS,
	readLimits,
	SEND_TIMEOUT_MS,
	SETTLE_TIMEOUT_MS,
} from "./limits.ts";
import { NETWORK_GATES } from "./network-gate.ts";
import { findStale, named, type Readings, readEnd, readForOrder, readTime } from "./readings.ts";
import { type Refusal, RefusedError, refusal, refuse } from "./refusal.ts";
import { digestOf, type OrderRequest, readOrderRequest } from "./request.ts";
import { findOtherTrades } from "./rules/activity.ts";
import { waitUntilSettled } from "./rules/expiry.ts";
import { isKeyUnknown, judgeAnswer, judgeLookup, readLookup } from "./settlement.ts";
import { shortLine } from "./short-line.ts";
import { type BuyingState, buyingState, describeStatus, type ExecutorStatus } from "./status.ts";

export interface ExecutorOptions {
	directory: string;
	port: ExchangePort;
	clock?: LocalClock;
	fileOperations?: FileOperations;
}

export type OrderAnswer =
	/** This call sent nothing, which says nothing about earlier ones. */
	| { kind: "refused"; refusal: Refusal }
	| {
			kind: "order";
			order: OrderAttempt;
			/** The request had been sent before; this is what became of it, and nothing was sent now. */
			isRepeat: boolean;
			/** False when the disk may not hold the outcome: it is true all the same, and nothing more will be sent. */
			isRecorded: boolean;
	  };

export type AuthorizeAnswer =
	| { kind: "refused"; refusal: Refusal }
	| {
			kind: "authorized";
			/** In force from now on, for sells too. */
			authorization: Authorization;
			/**
			 * Permission after authorization. Status also checks budget limits. The permit can fail or be withdrawn. With
			 * `journal-unavailable` this executor sells nothing either; the next one does.
			 */
			buying: BuyingState;
	  };

export interface StopAnswer {
	/** False when a restart could undo the stop: neither the permit's removal nor the stop's record is certain. */
	isDurable: boolean;
	/**
	 * True when this executor cannot tell that buying has stopped: the directory is not its own any more, nothing keeps
	 * the stop, and a permit is there or may be. Another executor may then go on buying at once, without any restart.
	 */
	mayOthersBuy: boolean;
	/** The buy that was handed to the exchange and whose outcome is not known yet: stopping cannot take it back. */
	buyInFlight: string | null;
	/**
	 * False when the directory is not this executor's any more, as after `close`: `buyInFlight` is then only what it knew
	 * last, and another executor may be sending a buy that is not named here.
	 */
	seesOrders: boolean;
}

export interface AuthorizeInput {
	account: string;
	agent: string;
	/** Aborted when the person gives up. Nothing is recorded after that. */
	signal?: AbortSignal;
}

export interface SettleInput {
	requestId: string;
	/** What the person saw on the exchange's page. */
	verdict: "executed" | "not-executed";
	reason: string;
}

/** This build may not send orders to the network the port is connected to. */
export class NetworkClosedError extends Error {
	constructor(network: string) {
		super(`Orders to ${network} are switched off in this build.`);
		this.name = "NetworkClosedError";
	}
}

/** A stop of the authorization in force that this executor knows of, and what keeps it for the next one. */
interface KnownStop {
	by: StoppedBy;
	reason: string;
	/** The permit was removed for certain, which counts as long as none is there again. */
	isRemoved: boolean;
	/** The journal took it, or there was no authorization to stop. It counts as long as the journal is there. */
	isRecorded: boolean;
}

/** What an authorization holds from its beginning on, which may be long before its key is approved. */
interface Preparation {
	/** The key it is for; null until one is named. */
	agent: string | null;
	/** `#stopCount` when it began. */
	stopCount: number;
	permit: PermitDraft;
}

type JudgedOrder = Omit<SendingRecord, "digest" | "cloid" | "attempt">;

function notSent(data: JournalRecords["not-sent"]): OutcomeRecord {
	return { type: "not-sent", data };
}

function repeated(order: OrderAttempt): OrderAnswer {
	return { kind: "order", order: { ...order }, isRepeat: true, isRecorded: true };
}

/** Runs a step on the permit's file before anything is recorded. When it fails, the authorization does not begin. */
function needPermit<Result>(run: () => Result): Result {
	try {
		return run();
	} catch (error) {
		if (error instanceof RefusedError) throw error;
		return refuse("NOT_AUTHORIZED", { reason: "no-permit", cause: failureReason(error) });
	}
}

const ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/;

function readAddress(field: string, value: string): string {
	const address = typeof value === "string" ? value.toLowerCase() : "";
	return ADDRESS_PATTERN.test(address) ? address : refuse("INVALID_REQUEST", { field });
}

/**
 * Sends the orders of one authorized account, one at a time. Every order is written to the journal before it is signed
 * and is signed at most once; what cannot be written, read or told apart is not sent.
 */
export class Executor {
	readonly #port: ExchangePort;
	readonly #local: LocalClock;
	readonly #exchange: ExchangeClock;
	readonly #store: Store;
	/** The one write that is running. */
	#active: { requestId: string | null; done: Promise<void> } | null = null;
	/** Set by the first call of `close`, shared by the others. */
	#closing: Promise<void> | null = null;
	/** How often this process was told to stop, so that an authorization notices a stop that came while it waited. */
	#stopCount = 0;
	/** The last one that this process made or noticed. */
	#lastStop: KnownStop | null = null;
	#preparation: Preparation | null = null;
	/** The account of which the exchange has said to this process that it is used for nothing but spot trading. */
	#dedicated: string | null = null;
	/** The agent of which the exchange has said last that it does not list it, or that it does not know it. */
	#unlisted: string | null = null;
	/** An extra in-process floor when both the wall and the exchange clocks are corrected. */
	#nextBuyAt = 0;

	private constructor(options: ExecutorOptions, store: Store) {
		this.#port = options.port;
		this.#local = options.clock ?? systemClock;
		this.#exchange = new ExchangeClock(this.#local);
		this.#store = store;
	}

	/** Takes over the directory. A file, a setting or a network it may not use ends it here. */
	static async open(options: ExecutorOptions, purpose: "run" | "authorize" = "run"): Promise<Executor> {
		const { directory, port, clock = systemClock, fileOperations } = options;
		if (port.live && !NETWORK_GATES[port.network]) throw new NetworkClosedError(port.network);
		const store = Store.open(directory, {
			network: port.network,
			now: () => clock.wallNow(),
			...(fileOperations ? { operations: fileOperations } : null),
		});
		let executor: Executor | undefined;
		try {
			executor = new Executor(options, store);
			executor.#readLimits();
			executor.#markInterrupted();
			executor.#readPermit();
			// A stopped account has no active permit. Reserve the empty file before even the opening
			// network reads, so a second stop during recovery invalidates this renewal as well.
			if (purpose === "authorize") executor.#prepare(null);
			await Promise.all([executor.#settleUnresolved(), executor.#recheckEnd("open")]);
			if (executor.#preparation) executor.#requireNoStop(executor.#preparation);
			return executor;
		} catch (error) {
			if (executor) executor.#preparation?.permit.close();
			const failure = executor && error instanceof RefusedError ? new RefusedError(executor.#refusalOf(error)) : error;
			store.close();
			throw failure;
		}
	}

	/** Bytes behind the journal's last complete line that opening removed, as an interrupted write leaves them. */
	get repairedBytes(): number {
		return this.#store.repairedBytes;
	}

	/** Covers both a new submission and a later resolution of an unknown order. */
	get untilOrderChange(): AbortSignal {
		return this.#store.ledger.untilOrderChange;
	}

	get authorization(): Authorization | null {
		const { authorization } = this.#store.ledger;
		return authorization && { ...authorization };
	}

	/**
	 * A copy that shares nothing with the executor. A stop that it finds is recorded, also when it then fails because
	 * `config.json` cannot be used, as opening does.
	 */
	status(): ExecutorStatus {
		if (!this.#closing) this.#secureStop();
		const facts = this.#buyingFacts();
		const limits = this.#readLimits();
		const isStopDurable = !this.#isStopAtRisk;
		const status = describeStatus({ ...facts, isStopDurable, mayOthersBuy: this.#mayOthersBuy, limits });
		status.usage.intervalRemainingMs = Math.max(status.usage.intervalRemainingMs, this.#buyWait());
		return structuredClone(status);
	}

	#buyWait(): number {
		return Math.max(0, Math.ceil(this.#nextBuyAt - this.#local.monotonicNow()));
	}

	/** Sends an order, or says why not. The same request ID never leads to a second order. */
	async submit(input: unknown): Promise<OrderAnswer> {
		return this.#answer(() => {
			const request = readOrderRequest(input);
			return this.#exclusive(request.requestId, () => this.#submit(request));
		});
	}

	/** Why an account cannot be traded with here, as far as that shows before it has approved a key; null when nothing does. */
	async checkAccount(input: string): Promise<Refusal | null> {
		const answer = await this.#answer(() => this.#exclusive(null, () => this.#checkAccount(input)));
		return answer?.refusal ?? null;
	}

	/** Starts, or after a stop restarts, buying with an agent that was never used here before. */
	async authorize(input: AuthorizeInput): Promise<AuthorizeAnswer> {
		return this.#answer(() => this.#exclusive(null, () => this.#authorize(input)));
	}

	/** What became of a request, asked at the exchange first when the journal does not know; null when it was never sent. */
	async findOrder(requestId: string): Promise<OrderAttempt | null> {
		const { ledger } = this.#store;
		const known = ledger.latestAttempt(requestId);
		// Not while another request is being handled: that one may be about to record the outcome itself.
		if (known && isUnresolved(known) && !this.#closing && !this.#active) {
			await this.#exclusive(null, () => this.#settleUnresolved(known));
		}
		const order = ledger.latestAttempt(requestId);
		return order && { ...order };
	}

	/** Records that a person knows the trades which the journal does not explain, up to the last one they were shown. */
	acceptOtherTrades(through: number): void {
		this.#store.record("trades-accepted", { through });
	}

	/** Records what a person found out about an order that no lookup could settle. */
	async settleByHand(input: SettleInput): Promise<OrderAnswer> {
		return this.#answer(() => this.#exclusive(input.requestId, () => this.#settleByHand(input)));
	}

	/**
	 * Ends all buying at once, also while an order is being prepared; only a new authorization starts it again. It works
	 * after `close` too, and then stops whichever executor uses the directory.
	 */
	stop(by: Extract<StoppedBy, "ai" | "person">, reason: string): StopAnswer {
		return this.#stop(by === "person" ? by : "ai", reason);
	}

	/**
	 * Waits for the order that was handed to the exchange, so that its outcome is recorded, and gives the directory back.
	 * One that is still being prepared is not sent any more.
	 */
	close(): Promise<void> {
		this.#closing ??= this.#finish();
		return this.#closing;
	}

	async #finish(): Promise<void> {
		await this.#active?.done;
		this.#preparation?.permit.close();
		this.#secureStop();
		this.#store.close();
	}

	/** Sees to a stop first, whatever becomes of the call, and turns what refuses the call into its answer. */
	async #answer<Answer>(run: () => Promise<Answer>): Promise<Answer | { kind: "refused"; refusal: Refusal }> {
		if (!this.#closing) this.#secureStop();
		try {
			return await run();
		} catch (error) {
			return { kind: "refused", refusal: this.#refusalOf(error) };
		}
	}

	/** Registers the write before it starts: an answer may call back into this executor before anything is awaited. */
	async #exclusive<Result>(requestId: string | null, run: () => Promise<Result>): Promise<Result> {
		if (this.#closing) refuse("CLOSED");
		if (this.#active) {
			refuse(requestId !== null && this.#active.requestId === requestId ? "IN_PROGRESS" : "BUSY");
		}
		let finish = () => {};
		const done = new Promise<void>((resolve) => {
			finish = resolve;
		});
		this.#active = { requestId, done };
		try {
			return await run();
		} finally {
			this.#active = null;
			finish();
		}
	}

	/** The error as an answer. Whatever was refused, it also tells of a stop that is not certain. */
	#refusalOf(error: unknown): Refusal {
		if (!(error instanceof RefusedError) && !(error instanceof JournalUnavailableError)) throw error;
		const isRefused = error instanceof RefusedError;
		const told = isRefused ? error.refusal : refusal("JOURNAL_UNAVAILABLE", { reason: error.message });
		if (!this.#isStopAtRisk) return told;
		const risk = { isStopDurable: "false", ...(this.#mayOthersBuy ? { mayOthersBuy: "true" } : null) };
		return { ...told, detail: { ...told.detail, ...risk } };
	}

	/** Read anew every time, so that the limits a person sees in the file are the ones in force. */
	#readLimits(): Limits {
		return readLimits(this.#port.network, readTextIfPresent(this.#store.paths.config));
	}

	/** A settings file that cannot be used stops buys; it must not keep anyone from selling. */
	#limitsFor(side: OrderRequest["side"]): Limits {
		if (side === "sell") return hardLimits(this.#port.network);
		try {
			return this.#readLimits();
		} catch (error) {
			return refuse("LIMITS_UNREADABLE", { reason: failureReason(error) });
		}
	}

	#requireAuthorization(): Authorization {
		return this.#store.ledger.authorization ?? refuse("NOT_AUTHORIZED", { reason: "never-authorized" });
	}

	/** An order without an outcome in the journal of a process that ended may have been sent. */
	#markInterrupted(): void {
		for (const { state, cloid, attempt } of this.#store.ledger.unresolved) {
			if (state === "sending") this.#store.record("unknown", { cloid, attempt, reason: "interrupted" });
		}
	}

	#stop(by: StoppedBy, reason: string): StopAnswer {
		this.#stopCount += 1;
		const { ledger, paths } = this.#store;
		// What an earlier stop has removed for certain and nobody has put back does not need this attempt.
		let isRemoved = this.#lastStop?.isRemoved === true && this.#store.isOwned && isGone(paths.permit);
		try {
			// A directory that has taken this one's place has a permit of its own, before or while this one's is removed.
			if (this.#store.isInPlace()) {
				withdrawBuying(paths.permit);
				isRemoved = this.#store.isInPlace();
			}
		} catch {
			// The permit may still be there, or come back after a power cut.
		}
		if (ledger.authorization && !ledger.stop) {
			try {
				this.#store.record("stopped", { by, reason: shortLine(reason) });
			} catch {
				// The permit alone keeps buying stopped; the next executor records it.
			}
		}
		// Without an authorization there is nothing to undo, as long as nobody else could have recorded one here.
		const isRecorded = this.#store.isOwned && (ledger.stop !== null || ledger.authorization === null);
		this.#lastStop = { by, reason, isRemoved, isRecorded };
		return {
			isDurable: !this.#isStopAtRisk,
			mayOthersBuy: this.#mayOthersBuy,
			buyInFlight: ledger.unresolved.find(({ side }) => side === "buy")?.requestId ?? null,
			seesOrders: this.#store.isOwned,
		};
	}

	get #knownStop(): KnownStop | null {
		const { stop } = this.#store.ledger;
		return this.#lastStop ?? (stop && { ...stop, isRemoved: false, isRecorded: true });
	}

	/**
	 * Looks for a stop from another process, and stops again when a stop is not certain: the disk may work again by now,
	 * or somebody has put the permit back. That removes whatever permit is there. In a directory that another executor
	 * may use, only a stop that never was certain is repeated: the permit may be a later authorization's.
	 */
	#secureStop(): void {
		const stop = this.#knownStop;
		const isIncomplete = stop !== null && this.#isStopAtRisk;
		const isToRepeat = isIncomplete && (this.#store.isOwned || !(stop.isRemoved || stop.isRecorded));
		if (isToRepeat) this.#stop(stop.by, stop.reason);
		else this.#readPermit();
	}

	/**
	 * Whether a stop is not certain to be there for the next executor, judged by what is there now. A permit that is gone
	 * from a directory that another executor may use is such a stop too: somebody made it, and it is no longer this
	 * executor's to secure.
	 */
	get #isStopAtRisk(): boolean {
		const { ledger, paths, isKept, isOwned } = this.#store;
		const stop = this.#knownStop;
		if (stop) return !(stop.isRecorded && isKept) && !(stop.isRemoved && isGone(paths.permit));
		return ledger.authorization !== null && !isOwned && this.#store.isInPlace() && isGone(paths.permit);
	}

	/** Whether another executor may buy in spite of the last stop. */
	get #mayOthersBuy(): boolean {
		if (!this.#isStopAtRisk || this.#store.isOwned) return false;
		return !(this.#store.isInPlace() && isGone(this.#store.paths.permit));
	}

	/**
	 * What the permit says now, looked at once. One that is gone was withdrawn by another process: whoever finds that
	 * records it, so that putting the file back does not undo the stop. When the journal takes nothing any more, the
	 * removal is at least flushed, because the other process may have failed to.
	 */
	#readPermit(): PermitState {
		const { ledger, paths } = this.#store;
		const permit = readPermit(paths.permit, ledger.permit);
		const isKnown = ledger.authorization === null || this.#knownStop !== null;
		if (permit === "missing" && !isKnown && this.#store.isOwned) this.#stop("outside", "permit-missing");
		return permit;
	}

	/** Why nothing may be bought now: `permit` when it cannot be told whether somebody stopped, which records no stop. */
	#buyingObstacle(): "stopped" | "permit" | null {
		const permit = this.#readPermit();
		if (this.#store.ledger.stop || permit === "missing") return "stopped";
		return permit === "unreadable" ? "permit" : null;
	}

	/** Everything that decides whether buying is possible; the permit first, because it can lead to a record. */
	#buyingFacts() {
		const permit = this.#readPermit();
		const { ledger, isUsable: isJournalUsable } = this.#store;
		const isApprovalGone = ledger.authorization !== null && ledger.authorization.agent === this.#unlisted;
		const [now, wallNow] = [this.#exchange.now(), this.#local.wallNow()];
		return { ledger, permit, isJournalUsable, isApprovalGone, now, wallNow };
	}

	/** Opportunistic refreshes, bounded by the ordinary read budget. Skipped or failed reads keep the outcome unknown. */
	async #settleUnresolved(requested?: OrderAttempt): Promise<void> {
		const { ledger } = this.#store;
		const { authorization } = ledger;
		const unresolved = requested ? [requested] : ledger.unresolved;
		if (!authorization || unresolved.length === 0) return;
		const settle = async (order: OrderAttempt, signal: AbortSignal) => {
			if (this.#port.waitForCapacity() > 0) return;
			const verdict = judgeLookup(order, await this.#port.findOrder(authorization.account, order.cloid, signal));
			if (typeof verdict !== "string" && !signal.aborted) this.#store.recordFact(verdict.type, verdict.data);
		};
		await withDeadline(this.#local, SETTLE_TIMEOUT_MS, (signal) =>
			Promise.allSettled(unresolved.map((order) => settle(order, signal))),
		).catch(() => undefined);
	}

	/**
	 * Asks whether the exchange already has an order that this journal has never seen. It is asked before anything else
	 * is read, so that no other failure can hide the answer; only a clear no lets the order go on.
	 */
	async #requireNewOrder(requestId: string, account: string, cloid: string): Promise<void> {
		const answer = await named("order", () =>
			withDeadline(this.#local, READ_TIMEOUT_MS, (signal) => this.#port.findOrder(account, cloid, signal)),
		);
		const lookup = readLookup(answer) ?? refuse("DATA_UNAVAILABLE", { source: "order" });
		if (lookup.kind === "absent") return;
		// With another executor in this directory, the order may well be in the journal that is there now.
		this.#store.check();
		this.#stop("executor", "journal-incomplete");
		refuse("DUPLICATE_ORDER", { requestId });
	}

	/**
	 * When the agent's approval ends, as the exchange lists it now; null when it is not listed. An earlier end than the
	 * authorized one is written down at once, whatever becomes of the order, and holds from then on. When it cannot be
	 * written down, this executor sends nothing any more and the next one will not know it, so buying ends until a person
	 * authorizes again.
	 */
	async #readAgentEnd(
		{ account, agent, validUntil }: Authorization,
		purpose: "open" | "buy" | "sell",
	): Promise<number | null> {
		const timeoutMs = purpose === "buy" ? READ_TIMEOUT_MS : SETTLE_TIMEOUT_MS;
		const mode = purpose === "sell" ? "expiry" : "verify";
		let earliest = validUntil;
		const observe = (listed: number | null) => {
			const end = readEnd(listed);
			if (end !== null) earliest = Math.min(earliest, end);
			return end;
		};
		try {
			const end = await named("permissions", async () => {
				const read = (signal: AbortSignal) => this.#port.readAgentEnd(account, agent, signal, mode, observe);
				return observe(await withDeadline(this.#local, timeoutMs, read));
			});
			if (end === null) this.#unlisted = agent;
			else if (purpose !== "sell") this.#unlisted = null;
			return end;
		} finally {
			// A partial answer can shorten the local deadline. It can never authorize a buy.
			if (earliest < validUntil) this.#shorten(earliest);
		}
	}

	#shorten(validUntil: number): void {
		try {
			this.#store.recordFact("shortened", { validUntil });
		} catch (error) {
			this.#stop("executor", "end-not-recorded");
			throw error;
		}
	}

	/**
	 * Asks whether the authorization ends earlier by now, for whoever does not depend on the answer: an executor that
	 * opens, because the one before may not have been able to write it down, and a sell, which nothing may hold up. An
	 * answer that takes longer is dropped, and the next order asks again.
	 */
	async #recheckEnd(purpose: "open" | "sell"): Promise<void> {
		const { authorization } = this.#store.ledger;
		if (authorization) await this.#readAgentEnd(authorization, purpose).catch(() => undefined);
	}

	/** Asked once in every process: what is found there is a person's to change, not something that happens by itself. */
	async #requireDedicated(account: string): Promise<void> {
		if (this.#dedicated === account) return;
		const holdings = await named("holdings", () =>
			withDeadline(this.#local, READ_TIMEOUT_MS, (signal) => this.#port.readHoldings(account, signal)),
		);
		if (holdings.length > 0) refuse("NOT_DEDICATED", { holdings: holdings.join(", ") });
		this.#dedicated = account;
	}

	async #checkAccount(input: string): Promise<null> {
		const account = readAddress("account", input);
		await named("account", async () => {
			const read = (signal: AbortSignal) => this.#port.readStanding(account, signal);
			checkMode(await withDeadline(this.#local, READ_TIMEOUT_MS, read));
		});
		await this.#requireDedicated(account);
		if (this.#preparation) this.#requireNoStop(this.#preparation);
		return null;
	}

	/** What rules out a buy before anything is asked. */
	#requireBuying(): void {
		const obstacle = this.#buyingObstacle();
		if (obstacle) refuse(obstacle === "stopped" ? "STOPPED" : "PERMIT_UNREADABLE");
		const { otherTrades } = this.#store.ledger;
		if (otherTrades) refuse("OTHER_TRADES", { count: String(otherTrades.count) });
		const wait = this.#port.waitForCapacity();
		if (wait > 0) refuse("TOO_FREQUENT", { rule: "requests" }, wait);
	}

	/** Whether what was begun may still lead to an order. */
	#requireUsable(): void {
		if (this.#closing) refuse("CLOSED");
		this.#store.check();
	}

	async #submit(request: OrderRequest): Promise<OrderAnswer> {
		this.#requireUsable();
		const { ledger } = this.#store;
		const authorization = this.#requireAuthorization();
		const digest = digestOf(request);
		const known = ledger.latestAttempt(request.requestId);
		if (known && known.digest !== digest) refuse("REQUEST_ID_REUSED", { requestId: request.requestId });
		// Before the first question of any kind: a computer that sleeps during it must not wake up to an old request.
		const beganAt = momentOf(this.#local);
		await this.#settleUnresolved();
		this.#requireUsable();
		if (known && known.state !== "not-sent") return repeated(known);
		if (request.side === "buy") this.#requireBuying();
		const { network } = this.#port;
		const { requestId } = request;
		const { account } = authorization;
		const cloid = createAutoOrderId({ network, account, requestId, orderIndex: 0 });
		await this.#requireNewOrder(requestId, account, cloid);
		const attempt = (known?.attempt ?? 0) + 1;
		if (request.side === "sell") await this.#recheckEnd("sell");
		else {
			const end = await this.#readAgentEnd(authorization, "buy");
			if (end === null) refuse("NOT_AUTHORIZED", { reason: "approval-gone" });
			await this.#requireDedicated(account);
		}
		this.#requireUsable();
		const context = { port: this.#port, local: this.#local, exchange: this.#exchange, account };
		const quote = await named("exchange", () => readForOrder(context, request));
		const readings: Readings = { ...quote, beganAt };
		const judged = await named("exchange", () => this.#judge(request, readings));
		return this.#send({ ...judged, digest, cloid, attempt }, readings);
	}

	/** Judges what was read. Nothing is written or sent, so any failure here is a refusal. */
	async #judge(request: OrderRequest, readings: Readings): Promise<JudgedOrder> {
		const authorization = this.#requireAuthorization();
		const now = this.#requireTime();
		const stale = findStale(readings, this.#local, now);
		if (stale) refuse("DATA_UNAVAILABLE", { source: stale });
		const wallNow = this.#local.wallNow();
		if (readings.buyer) this.#requireKnownTrades(readings.buyer.activity, now);
		const limits = this.#limitsFor(request.side);
		const { orders } = this.#store.ledger;
		const admitted = admitOrder({ request, readings, authorization, orders, limits, now, wallNow });
		const { requestId, side } = request;
		const wait = side === "buy" ? this.#buyWait() : 0;
		if (wait > 0) refuse("TOO_FREQUENT", { rule: "interval" }, wait);
		const { id: market, assetId, coin, szDecimals: sizeDecimals } = readings.market;
		const expiresAfter = Math.min(now + ACTION_LIFETIME_MS, authorization.validUntil);
		// It is the nonce too, which has to be new also when the exchange's time reads earlier than it did.
		const sentAt = Math.max(now, (orders.at(-1)?.sentAt ?? 0) + 1);
		return { requestId, market, assetId, coin, sizeDecimals, side, ...admitted, sentAt, expiresAfter };
	}

	/**
	 * Trades that no order of the journal explains end all buying until a person has looked at them: either somebody else
	 * has the key, or the journal is not complete.
	 */
	#requireKnownTrades({ fills }: ActivitySnapshot, now: number): void {
		const found = findOtherTrades(fills, this.#store.ledger);
		if (!found) return;
		// A future review cursor would hide later activity from the person checking this account.
		if (found.time > now) refuse("DATA_UNAVAILABLE", { source: "activity" });
		this.#store.recordFact("other-trades", found);
		refuse("OTHER_TRADES", { count: String(found.count) });
	}

	#requireTime(): number {
		return this.#exchange.now() ?? refuse("DATA_UNAVAILABLE", { source: "time" });
	}

	/** Checked after the disk write, which may have taken long, and directly before signing. */
	#lastObstacle(order: SendingRecord, readings: Readings): string | null {
		if (this.#closing) return "closing";
		if (!this.#store.isUsable) return "journal";
		const obstacle = order.side === "buy" ? this.#buyingObstacle() : null;
		if (obstacle) return obstacle;
		const now = this.#exchange.now();
		if (now === null) return "clock";
		if (order.expiresAfter - now < ACTION_MIN_REMAINING_MS) return "too-late";
		const { validUntil } = this.#requireAuthorization();
		const margin = order.side === "buy" ? NO_BUY_BEFORE_EXPIRY_MS : 0;
		if (remainingUntil(validUntil, now, this.#local.wallNow()) <= margin) return "expired";
		return findStale(readings, this.#local, now) ? "stale" : null;
	}

	async #send(order: SendingRecord, readings: Readings): Promise<OrderAnswer> {
		const { cloid, attempt } = order;
		const start = this.#local.monotonicNow();
		const recordedAt = this.#store.record("sending", order);
		const reason = this.#lastObstacle(order, readings);
		const outcome = reason ? notSent({ cloid, attempt, reason }) : await this.#place(order);
		if (order.side === "buy" && outcome.type !== "not-sent") this.#nextBuyAt = start + MIN_BUY_INTERVAL_MS;
		const isRecorded = this.#recordOutcome(outcome);
		if (outcome.type === "not-sent") {
			return refuse("NOT_SENT", { reason: outcome.data.reason, isRecorded: String(isRecorded) });
		}
		return { kind: "order", order: { ...order, recordedAt, ...readOutcome(outcome) }, isRepeat: false, isRecorded };
	}

	/** Hands the order to the exchange. Whatever goes wrong from here on, it may have executed. */
	async #place(order: SendingRecord): Promise<OutcomeRecord> {
		const { cloid, attempt, assetId, side, size, limitPrice, sentAt, expiresAfter } = order;
		const { agent } = this.#requireAuthorization();
		const action = { agent, cloid, assetId, side, size, limitPrice, sentAt, expiresAfter };
		try {
			const answer = await withDeadline(this.#local, SEND_TIMEOUT_MS, (signal) =>
				this.#port.placeSpotIoc(action, signal),
			);
			const outcome = judgeAnswer(order, answer);
			if (outcome.type === "rejected" && isKeyUnknown(outcome.data.reason)) this.#unlisted = agent;
			return outcome;
		} catch (error) {
			const reason = error instanceof Error ? shortLine(error.message) : "unspecified";
			return { type: "unknown", data: { cloid, attempt, reason } };
		}
	}

	/** False when it could not be written down. This executor then knows it all the same, and the next one does not. */
	#recordOutcome(outcome: OutcomeRecord): boolean {
		try {
			this.#store.recordFact(outcome.type, outcome.data);
			return true;
		} catch {
			return false;
		}
	}

	/** What the exchange has to say about an authorization before it can count. */
	async #confirm(account: string, agent: string): Promise<Authorization> {
		const authorization = await this.#readApproval(account, agent);
		await this.#requireDedicated(account);
		return authorization;
	}

	/** The authorization as the exchange confirms it: of this account, by name, with an end, and with no other agent. */
	async #readApproval(account: string, agent: string): Promise<Authorization> {
		const validUntil = await named("permissions", () =>
			withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
				await readTime(this.#port, this.#local, this.#exchange, signal);
				return this.#judgeApproval(account, await this.#port.readApproval(account, agent, signal));
			}),
		);
		const authorizedAt = this.#requireTime();
		if (remainingUntil(validUntil, authorizedAt, this.#local.wallNow()) <= 0) {
			refuse("NOT_AUTHORIZED", { reason: "approval-ended" });
		}
		return { account, agent, validUntil, authorizedAt };
	}

	/** The end of an approval that can be used. A key that another account has approved is never used here. */
	#judgeApproval(account: string, { owner, isListed, validUntil, otherAgents }: ApprovalSnapshot): number {
		if (owner !== null && owner !== account) refuse("NOT_AUTHORIZED", { reason: "other-account", owner });
		if (owner === null) refuse("NOT_AUTHORIZED", { reason: "agent-not-listed" });
		// The exchange lists only agents that were given a name.
		if (!isListed) refuse("NOT_AUTHORIZED", { reason: "agent-without-name" });
		if (otherAgents.length > 0) {
			const agents = otherAgents.map(({ name, address }) => shortLine(`${name} ${address}`)).join(", ");
			refuse("NOT_AUTHORIZED", { reason: "other-agents", agents });
		}
		return readEnd(validUntil) ?? refuse("NOT_AUTHORIZED", { reason: "no-end" });
	}

	/**
	 * Opens the permit's file, which is written to only when the exchange has confirmed the key: whoever stops buying
	 * until then, in this process or another, takes it away and wins.
	 */
	#prepare(agent: string | null): Preparation {
		this.#preparation?.permit.close();
		this.#preparation = null;
		this.#store.check();
		const { ledger, paths } = this.#store;
		const stopCount = this.#stopCount;
		const isInForce = ledger.authorization !== null && ledger.stop === null;
		const permit = needPermit(() => {
			try {
				return new PermitDraft(paths.permit, isInForce);
			} catch (error) {
				this.#readPermit();
				if (this.#stopCount !== stopCount) refuse("STOPPED");
				throw error;
			}
		});
		this.#preparation = { agent, stopCount, permit };
		return this.#preparation;
	}

	/** The preparation for this key: the one it was named in before, or one that waits for a key, or a new one. */
	#preparationFor(agent: string): Preparation {
		const known = this.#preparation;
		if (!known || (known.agent !== null && known.agent !== agent)) return this.#prepare(agent);
		known.agent = agent;
		return known;
	}

	#requireNoStop({ stopCount, permit }: Preparation): void {
		// Another executor may have taken the directory over meanwhile, with a permit of its own.
		const isToLookAt = this.#stopCount === stopCount && this.#store.isOwned;
		if (isToLookAt && !needPermit(() => permit.isInPlace())) this.#stop("outside", "permit-missing");
		if (this.#stopCount !== stopCount) refuse("STOPPED");
	}

	async #authorize(input: AuthorizeInput): Promise<AuthorizeAnswer> {
		this.#store.check();
		const account = readAddress("account", input.account);
		const agent = readAddress("agent", input.agent);
		const { ledger } = this.#store;
		if (ledger.authorization && ledger.authorization.account !== account) refuse("ACCOUNT_MISMATCH");
		if (ledger.wasAgentUsed(agent)) refuse("AGENT_REUSED");
		const preparation = this.#preparationFor(agent);
		this.#requireNoStop(preparation);
		const authorization = await this.#confirm(account, agent).finally(() => this.#readPermit());
		this.#requireNoStop(preparation);
		this.#store.check();
		if (input.signal?.aborted) refuse("NOT_AUTHORIZED", { reason: "given-up" });
		this.#replaceAuthorization(authorization, preparation.permit);
		preparation.permit.close();
		this.#preparation = null;
		return { kind: "authorized", authorization, buying: buyingState(this.#buyingFacts()) };
	}

	/**
	 * The permit is written last, so that buying never begins with an authorization that was not recorded for certain.
	 * When it cannot be written, the authorization is in force without buying.
	 */
	#replaceAuthorization(authorization: Authorization, draft: PermitDraft): void {
		const { ledger } = this.#store;
		const permit = randomUUID();
		needPermit(() => draft.clear());
		if (ledger.authorization && !ledger.stop) this.#store.record("stopped", { by: "executor", reason: "replaced" });
		this.#store.record("authorized", { ...authorization, permit });
		this.#lastStop = null;
		try {
			draft.complete(permit);
		} catch (error) {
			this.#stop("executor", `permit-not-written: ${failureReason(error)}`);
		}
	}

	async #settleByHand({ requestId, verdict, reason }: SettleInput): Promise<OrderAnswer> {
		if (verdict !== "executed" && verdict !== "not-executed") refuse("INVALID_REQUEST", { field: "verdict" });
		this.#store.check();
		const { account } = this.#requireAuthorization();
		const order = this.#store.ledger.latestAttempt(requestId);
		if (!order || !isUnresolved(order)) return refuse("CANNOT_SETTLE", { reason: "no-open-question" });
		// Taken before the exchange is asked: "it has no such order" says nothing about an order that came later.
		const { wait, found } = await named("order", () =>
			withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
				await readTime(this.#port, this.#local, this.#exchange, signal);
				const wait = waitUntilSettled(order, this.#requireTime(), this.#local.wallNow());
				return { wait, found: judgeLookup(order, await this.#port.findOrder(account, order.cloid, signal)) };
			}),
		);
		if (typeof found !== "string") {
			this.#store.recordFact(found.type, found.data);
			return repeated(order);
		}
		if (wait > 0) refuse("CANNOT_SETTLE", { reason: "too-early" }, wait);
		const { cloid, attempt } = order;
		if (verdict === "not-executed") {
			if (found !== "absent") refuse("CANNOT_SETTLE", { reason: "no-clear-no" });
			this.#store.record("not-executed", { cloid, attempt, by: "person", reason: shortLine(reason) });
		} else {
			const unknownFill = { oid: null, filledSize: null, averagePrice: null };
			this.#store.record("executed", { cloid, attempt, by: "person", ...unknownFill });
		}
		return repeated(order);
	}
}

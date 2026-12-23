import { createAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { admitOrder, remainingUntil, waitUntilSettled } from "./admission.ts";
import { ExchangeClock, type LocalClock, systemClock } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { ExchangePort } from "./exchange-port.ts";
import { failureReason, readTextIfPresent } from "./journal/directory.ts";
import { type FileOperations, JournalUnavailableError } from "./journal/journal-file.ts";
import {
	type Authorization,
	isUnresolved,
	type OrderAttempt,
	type OutcomeRecord,
	readOutcome,
} from "./journal/ledger.ts";
import { grantBuying, readPermit, withdrawBuying } from "./journal/permit.ts";
import type { SendingRecord, StoppedBy } from "./journal/records.ts";
import { Store } from "./journal/store.ts";
import {
	ACTION_LIFETIME_MS,
	ACTION_MIN_REMAINING_MS,
	hardLimits,
	type Limits,
	NO_BUY_BEFORE_EXPIRY_MS,
	READ_TIMEOUT_MS,
	readLimits,
	SEND_TIMEOUT_MS,
	SETTLE_TIMEOUT_MS,
} from "./limits.ts";
import { NETWORK_GATES } from "./network-gate.ts";
import { isFresh, named, type Readings, readForOrder, readPermissions, readTime } from "./readings.ts";
import { type Refusal, RefusedError, refusal, refuse } from "./refusal.ts";
import { digestOf, type OrderRequest, readOrderRequest } from "./request.ts";
import { judgeAnswer, judgeLookup } from "./settlement.ts";
import { shortLine } from "./short-line.ts";
import { describeStatus, type ExecutorStatus } from "./status.ts";

export interface ExecutorOptions {
	directory: string;
	port: ExchangePort;
	clock?: LocalClock;
	fileOperations?: FileOperations;
}

export type OrderAnswer =
	/** This call sent nothing; `Refusal` says when an earlier one may have. */
	| { kind: "refused"; refusal: Refusal }
	| {
			kind: "order";
			order: OrderAttempt;
			/** The request had been sent before; this is what became of it, and nothing was sent now. */
			isRepeat: boolean;
			/** False when the disk refused the outcome: it is true all the same, and nothing more will be sent. */
			isRecorded: boolean;
	  };

export type AuthorizeAnswer =
	| { kind: "refused"; refusal: Refusal }
	| { kind: "authorized"; authorization: Authorization };

export interface StopAnswer {
	/** False when neither the withdrawn permit nor the stop's record is certain to outlive this process. */
	isDurable: boolean;
	/** The buy that was handed to the exchange and whose outcome is not known yet: stopping cannot take it back. */
	buyInFlight: string | null;
}

export interface AuthorizeInput {
	account: string;
	agent: string;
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

type JudgedOrder = Omit<SendingRecord, "digest" | "cloid" | "attempt">;

function repeated(order: OrderAttempt): OrderAnswer {
	return { kind: "order", order: { ...order }, isRepeat: true, isRecorded: true };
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

	private constructor(options: ExecutorOptions, store: Store) {
		this.#port = options.port;
		this.#local = options.clock ?? systemClock;
		this.#exchange = new ExchangeClock(this.#local);
		this.#store = store;
	}

	/** Takes over the directory. A file, a setting or a network it may not use ends it here. */
	static async open(options: ExecutorOptions): Promise<Executor> {
		const { directory, port, clock = systemClock, fileOperations } = options;
		if (port.live && !NETWORK_GATES[port.network]) throw new NetworkClosedError(port.network);
		const store = Store.open(directory, {
			network: port.network,
			now: () => clock.wallNow(),
			...(fileOperations ? { operations: fileOperations } : null),
		});
		try {
			const executor = new Executor(options, store);
			executor.#readLimits();
			executor.#markInterrupted();
			executor.#noticeStop();
			await executor.#settleUnresolved();
			return executor;
		} catch (error) {
			store.close();
			throw error;
		}
	}

	/** Bytes of an unfinished journal line that opening removed; that line had never counted. */
	get repairedBytes(): number {
		return this.#store.repairedBytes;
	}

	/** A copy that shares nothing with the executor. Fails when `config.json` cannot be used, as opening does. */
	status(): ExecutorStatus {
		const { ledger, paths, failure } = this.#store;
		const now = this.#exchange.now();
		const wallNow = this.#local.wallNow();
		const permit = readPermit(paths.permit);
		const limits = this.#readLimits();
		return structuredClone(describeStatus({ ledger, permit, isJournalUsable: failure === null, limits, now, wallNow }));
	}

	/** Sends an order, or says why not. The same request ID never leads to a second order. */
	async submit(input: unknown): Promise<OrderAnswer> {
		try {
			const request = readOrderRequest(input);
			return await this.#exclusive(request.requestId, () => this.#submit(request));
		} catch (error) {
			return { kind: "refused", refusal: this.#refusalOf(error) };
		}
	}

	/** Starts, or after a stop restarts, buying with an agent that was never used here before. */
	async authorize(input: AuthorizeInput): Promise<AuthorizeAnswer> {
		try {
			return { kind: "authorized", authorization: await this.#exclusive(null, () => this.#authorize(input)) };
		} catch (error) {
			return { kind: "refused", refusal: this.#refusalOf(error) };
		}
	}

	/** Records what a person found out about an order that no lookup could settle. */
	async settleByHand(input: SettleInput): Promise<OrderAnswer> {
		try {
			return await this.#exclusive(input.requestId, () => this.#settleByHand(input));
		} catch (error) {
			return { kind: "refused", refusal: this.#refusalOf(error) };
		}
	}

	/** Ends all buying at once, also while an order is being prepared; only a new authorization starts it again. */
	stop(by: Extract<StoppedBy, "ai" | "person">, reason: string): StopAnswer {
		return this.#stop(by, reason);
	}

	/** Waits for the order that is being sent, so that its outcome is recorded, and gives the directory back. */
	close(): Promise<void> {
		this.#closing ??= this.#finish();
		return this.#closing;
	}

	async #finish(): Promise<void> {
		await this.#active?.done;
		this.#store.close();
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

	#refusalOf(error: unknown): Refusal {
		if (error instanceof RefusedError) return error.refusal;
		if (error instanceof JournalUnavailableError) return refusal("JOURNAL_UNAVAILABLE", { reason: error.message });
		throw error;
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

	#requireJournal(): void {
		if (this.#store.failure) throw this.#store.failure;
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
		let isWithdrawn = false;
		try {
			withdrawBuying(paths.permit);
			isWithdrawn = this.#store.isInPlace();
		} catch {
			isWithdrawn = false;
		}
		if (ledger.authorization && !ledger.stop) {
			try {
				this.#store.record("stopped", { by, reason: shortLine(reason) });
			} catch {
				// The permit alone keeps buying stopped; the next executor records it.
			}
		}
		const isRecorded = ledger.stop !== null && this.#store.failure === null;
		const buyInFlight = ledger.unresolved.find(({ side }) => side === "buy")?.requestId ?? null;
		return { isDurable: isWithdrawn || isRecorded, buyInFlight };
	}

	/** A permit that is gone was withdrawn by another process; recording it makes the stop outlive a new file. */
	#noticeStop(): void {
		const { ledger, paths } = this.#store;
		if (!ledger.authorization || ledger.stop || readPermit(paths.permit) !== "missing") return;
		this.#stop("outside", "permit-missing");
	}

	#isBuyingStopped(): boolean {
		return this.#store.ledger.stop !== null || readPermit(this.#store.paths.permit) !== "present";
	}

	/** Asks the exchange about every order whose outcome is unknown. A failure here changes nothing. */
	async #settleUnresolved(): Promise<void> {
		const { ledger } = this.#store;
		const { authorization, unresolved } = ledger;
		if (!authorization || unresolved.length === 0) return;
		const settle = async (order: OrderAttempt, signal: AbortSignal) => {
			const verdict = judgeLookup(order, await this.#port.findOrder(authorization.account, order.cloid, signal));
			if (typeof verdict !== "string" && !signal.aborted) this.#store.record(verdict.type, verdict.data);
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
		const lookup = await named(
			"order",
			withDeadline(this.#local, READ_TIMEOUT_MS, (signal) => this.#port.findOrder(account, cloid, signal)),
		);
		if (lookup?.kind === "found") {
			this.#stop("executor", "journal-incomplete");
			refuse("DUPLICATE_ORDER", { requestId });
		}
		if (lookup?.kind !== "absent") refuse("DATA_UNAVAILABLE", { source: "order" });
	}

	async #submit(request: OrderRequest): Promise<OrderAnswer> {
		this.#requireJournal();
		const { ledger } = this.#store;
		const authorization = this.#requireAuthorization();
		const digest = digestOf(request);
		const known = ledger.latestAttempt(request.requestId);
		if (known && known.digest !== digest) refuse("REQUEST_ID_REUSED", { requestId: request.requestId });
		await this.#settleUnresolved();
		if (known && known.state !== "not-sent") return repeated(known);
		this.#requireJournal();
		if (request.side === "buy") {
			this.#noticeStop();
			if (this.#isBuyingStopped()) refuse("STOPPED");
		}
		const { network } = this.#port;
		const { requestId } = request;
		const { account } = authorization;
		const cloid = createAutoOrderId({ network, account, requestId, orderIndex: 0 });
		await this.#requireNewOrder(requestId, account, cloid);
		const attempt = (known?.attempt ?? 0) + 1;
		const context = { port: this.#port, local: this.#local, exchange: this.#exchange, authorization };
		const readings = await named("exchange", readForOrder(context, request));
		this.#noticeEarlierEnd(readings);
		const judged = await named("exchange", this.#judge(request, readings));
		return this.#send({ ...judged, digest, cloid, attempt }, readings);
	}

	/** An end that is earlier than the authorized one holds from now on, also for sells, which do not ask for it. */
	#noticeEarlierEnd({ permissions }: Readings): void {
		const validUntil = permissions?.agentValidUntil ?? Number.POSITIVE_INFINITY;
		if (validUntil < this.#requireAuthorization().validUntil) this.#store.record("shortened", { validUntil });
	}

	/** Judges what was read. Nothing is written or sent, so any failure here is a refusal. */
	async #judge(request: OrderRequest, readings: Readings): Promise<JudgedOrder> {
		const authorization = this.#requireAuthorization();
		const now = this.#requireTime();
		if (!isFresh(readings, this.#local, now)) refuse("DATA_UNAVAILABLE", { source: "market" });
		const wallNow = this.#local.wallNow();
		const limits = this.#limitsFor(request.side);
		const { orders } = this.#store.ledger;
		const admitted = admitOrder({ request, readings, authorization, orders, limits, now, wallNow });
		const { requestId, side } = request;
		const { id: market, assetId, coin } = readings.market;
		const expiresAfter = Math.min(now + ACTION_LIFETIME_MS, authorization.validUntil);
		return { requestId, market, assetId, coin, side, ...admitted, sentAt: now, expiresAfter };
	}

	#requireTime(): number {
		return this.#exchange.now() ?? refuse("DATA_UNAVAILABLE", { source: "time" });
	}

	/** Checked after the disk write, which may have taken long, and directly before signing. */
	#lastObstacle(order: SendingRecord, readings: Readings): string | null {
		if (order.side === "buy" && this.#isBuyingStopped()) return "stopped";
		const now = this.#exchange.now();
		if (now === null) return "clock";
		if (order.expiresAfter - now < ACTION_MIN_REMAINING_MS) return "too-late";
		const { validUntil } = this.#requireAuthorization();
		const margin = order.side === "buy" ? NO_BUY_BEFORE_EXPIRY_MS : 0;
		if (remainingUntil(validUntil, now, this.#local.wallNow()) <= margin) return "expired";
		return isFresh(readings, this.#local, now) ? null : "stale";
	}

	async #send(order: SendingRecord, readings: Readings): Promise<OrderAnswer> {
		const recordedAt = this.#store.record("sending", order);
		const obstacle = this.#lastObstacle(order, readings);
		const outcome = obstacle ? judgeAnswer(order, { kind: "not-sent", reason: obstacle }) : await this.#place(order);
		const isRecorded = this.#recordOutcome(outcome);
		if (outcome.type === "not-sent") return refuse("NOT_SENT", { reason: outcome.data.reason });
		return { kind: "order", order: { ...order, recordedAt, ...readOutcome(outcome) }, isRepeat: false, isRecorded };
	}

	/** Hands the order to the exchange. Whatever goes wrong from here on, it may have executed. */
	async #place(order: SendingRecord): Promise<OutcomeRecord> {
		const { cloid, attempt, assetId, side, size, limitPrice, expiresAfter } = order;
		try {
			const answer = await withDeadline(this.#local, SEND_TIMEOUT_MS, (signal) =>
				this.#port.placeSpotIoc({ cloid, assetId, side, size, limitPrice, expiresAfter }, signal),
			);
			return judgeAnswer(order, answer);
		} catch (error) {
			const reason = error instanceof Error ? shortLine(error.message) : "unspecified";
			return { type: "unknown", data: { cloid, attempt, reason } };
		}
	}

	#recordOutcome({ type, data }: OutcomeRecord): boolean {
		try {
			this.#store.record(type, data);
			return true;
		} catch {
			return false;
		}
	}

	/** When the agent's approval ends, as the exchange lists it. */
	async #readApproval(account: string, agent: string): Promise<number> {
		const reading = withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
			await readTime(this.#port, this.#local, this.#exchange, signal);
			const { agentValidUntil } = await readPermissions(this.#port, { account, agent }, signal);
			return agentValidUntil;
		});
		const validUntil =
			(await named("permissions", reading)) ?? refuse("NOT_AUTHORIZED", { reason: "agent-not-listed" });
		if (remainingUntil(validUntil, this.#requireTime(), this.#local.wallNow()) <= 0) {
			refuse("AUTH_EXPIRED", { validUntil: String(validUntil) });
		}
		return validUntil;
	}

	/**
	 * The permit is put in place before the exchange is asked and never touched afterwards: whoever stops buying while
	 * the answer is awaited, in this process or another, takes it away and wins. Until the authorization is recorded the
	 * journal alone keeps buying off.
	 */
	async #authorize(input: AuthorizeInput): Promise<Authorization> {
		this.#requireJournal();
		const account = readAddress("account", input.account);
		const agent = readAddress("agent", input.agent);
		const { ledger, paths } = this.#store;
		if (ledger.authorization && ledger.authorization.account !== account) refuse("ACCOUNT_MISMATCH");
		if (ledger.wasAgentUsed(agent)) refuse("AGENT_REUSED");
		this.#noticeStop();
		if (!ledger.authorization || ledger.stop) this.#grantBuying();
		const stopsBefore = this.#stopCount;
		const validUntil = await this.#readApproval(account, agent).finally(() => this.#noticeStop());
		if (this.#stopCount !== stopsBefore || readPermit(paths.permit) !== "present") refuse("STOPPED");
		if (ledger.authorization && !ledger.stop) this.#store.record("stopped", { by: "executor", reason: "replaced" });
		const authorization: Authorization = { account, agent, validUntil };
		try {
			this.#store.record("authorized", authorization);
		} catch (error) {
			this.#stop("executor", "authorization-not-recorded");
			throw error;
		}
		return authorization;
	}

	#grantBuying(): void {
		try {
			grantBuying(this.#store.paths.permit);
		} catch (error) {
			refuse("JOURNAL_UNAVAILABLE", { reason: failureReason(error) });
		}
	}

	async #settleByHand({ requestId, verdict, reason }: SettleInput): Promise<OrderAnswer> {
		if (verdict !== "executed" && verdict !== "not-executed") refuse("INVALID_REQUEST", { field: "verdict" });
		this.#requireJournal();
		const { account } = this.#requireAuthorization();
		const order = this.#store.ledger.latestAttempt(requestId);
		if (!order || !isUnresolved(order)) return refuse("CANNOT_SETTLE", { reason: "no-open-question" });
		const reading = withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
			await readTime(this.#port, this.#local, this.#exchange, signal);
			return judgeLookup(order, await this.#port.findOrder(account, order.cloid, signal));
		});
		const found = await named("order", reading);
		if (typeof found !== "string") {
			this.#store.record(found.type, found.data);
			return repeated(order);
		}
		const wait = waitUntilSettled(order, this.#requireTime());
		if (wait > 0) refuse("CANNOT_SETTLE", { reason: "too-early" }, wait);
		const { cloid, attempt } = order;
		if (verdict === "not-executed") {
			if (found !== "absent") refuse("CANNOT_SETTLE", { reason: "exchange-has-it" });
			this.#store.record("not-executed", { cloid, attempt, by: "person", reason: shortLine(reason) });
		} else {
			const unknownFill = { oid: null, filledSize: null, averagePrice: null };
			this.#store.record("executed", { cloid, attempt, by: "person", ...unknownFill });
		}
		return repeated(order);
	}
}

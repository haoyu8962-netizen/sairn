import { createAutoOrderId } from "@sairn/hl-core/auto-order-id";
import { type AdmittedOrder, admitOrder, isExpired, waitUntilSettled } from "./admission.ts";
import { ExchangeClock, type LocalClock, systemClock } from "./clock.ts";
import { withDeadline } from "./deadline.ts";
import type { ExchangePort } from "./exchange-port.ts";
import { readTextIfPresent } from "./journal/directory.ts";
import { type FileOperations, JournalUnavailableError } from "./journal/journal-file.ts";
import {
	type Authorization,
	isUnresolved,
	type OrderAttempt,
	type OutcomeRecord,
	readOutcome,
} from "./journal/ledger.ts";
import { grantBuying, readPermit, withdrawBuying } from "./journal/permit.ts";
import type { JournalRecords, SendingRecord, StoppedBy } from "./journal/records.ts";
import { Store } from "./journal/store.ts";
import {
	ACTION_LIFETIME_MS,
	ACTION_MIN_REMAINING_MS,
	type Limits,
	READ_TIMEOUT_MS,
	readLimits,
	SEND_TIMEOUT_MS,
	SETTLE_TIMEOUT_MS,
} from "./limits.ts";
import { NETWORK_GATES } from "./network-gate.ts";
import { isFresh, type Readings, readForOrder, readTime } from "./readings.ts";
import { type Refusal, RefusedError, refusal, refuse } from "./refusal.ts";
import { digestOf, type OrderRequest, readOrderRequest } from "./request.ts";
import { judgeAnswer, judgeLookup, shortReason } from "./settlement.ts";
import { describeStatus, type ExecutorStatus } from "./status.ts";

export interface ExecutorOptions {
	directory: string;
	port: ExchangePort;
	clock?: LocalClock;
	fileOperations?: FileOperations;
}

export type OrderAnswer =
	/** Nothing was sent for this request. */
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
	/** False only when the disk took neither the stop nor its record; nothing is sent then until the next start. */
	isDurable: boolean;
	/** A buy that had already been handed to the exchange and that stopping cannot take back. */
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

function repeated(order: OrderAttempt): OrderAnswer {
	return { kind: "order", order: { ...order }, isRepeat: true, isRecorded: true };
}

const ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/;

function readAddress(field: string, value: string): string {
	const address = value.toLowerCase();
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
	readonly #limits: Limits;
	/** The one write that is running. */
	#active: { requestId: string | null; done: Promise<unknown> } | null = null;
	#isClosed = false;
	/** How often buying was stopped, so that an authorization notices a stop that came while it was waiting. */
	#stopCount = 0;
	#buyInFlight: string | null = null;

	private constructor(options: ExecutorOptions, store: Store, limits: Limits) {
		this.#port = options.port;
		this.#local = options.clock ?? systemClock;
		this.#exchange = new ExchangeClock(this.#local);
		this.#store = store;
		this.#limits = limits;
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
			const executor = new Executor(options, store, readLimits(port.network, readTextIfPresent(store.paths.config)));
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

	status(): ExecutorStatus {
		const { ledger, paths } = this.#store;
		const wallNow = this.#local.wallNow();
		const now = Math.max(this.#exchange.now() ?? wallNow, wallNow);
		const isJournalUsable = this.#store.failure === null;
		return describeStatus({ ledger, permit: readPermit(paths.permit), isJournalUsable, limits: this.#limits, now });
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
	async close(): Promise<void> {
		if (this.#isClosed) return;
		this.#isClosed = true;
		await this.#active?.done;
		this.#store.close();
	}

	async #exclusive<Result>(requestId: string | null, run: () => Promise<Result>): Promise<Result> {
		if (this.#isClosed) refuse("CLOSED");
		if (this.#active) {
			refuse(requestId !== null && this.#active.requestId === requestId ? "IN_PROGRESS" : "BUSY");
		}
		const running = run();
		this.#active = { requestId, done: running.catch(() => undefined) };
		try {
			return await running;
		} finally {
			this.#active = null;
		}
	}

	#refusalOf(error: unknown): Refusal {
		if (error instanceof RefusedError) return error.refusal;
		if (error instanceof JournalUnavailableError) return refusal("JOURNAL_UNAVAILABLE", { reason: error.message });
		throw error;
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
			isWithdrawn = true;
		} catch {
			isWithdrawn = false;
		}
		if (ledger.authorization && !ledger.stop) {
			try {
				this.#store.record("stopped", { by, reason: shortReason(reason) });
			} catch {
				// The permit alone keeps buying stopped; the next executor records it.
			}
		}
		return { isDurable: isWithdrawn || ledger.stop !== null, buyInFlight: this.#buyInFlight };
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
		await withDeadline(this.#local, SETTLE_TIMEOUT_MS, async (signal) => {
			await Promise.all(
				unresolved.map(async (order) => {
					const lookup = await this.#port.findOrder(authorization.account, order.cloid, signal).catch(() => null);
					if (!lookup || signal.aborted) return;
					const verdict = judgeLookup(order, lookup);
					if (typeof verdict !== "string") this.#store.record(verdict.type, verdict.data);
				}),
			);
		}).catch(() => undefined);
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
		const { account } = authorization;
		const cloid = createAutoOrderId({ network, account, requestId: request.requestId, orderIndex: 0 });
		const context = { port: this.#port, local: this.#local, exchange: this.#exchange, authorization };
		const readings = await readForOrder(context, request, cloid);
		if (readings.existing.kind === "found") {
			this.#stop("executor", "journal-incomplete");
			return refuse("DUPLICATE_ORDER", { requestId: request.requestId });
		}
		const now = this.#requireTime();
		if (!isFresh(readings, this.#local, now)) refuse("DATA_UNAVAILABLE", { source: "market", reason: "stale" });
		const wallNow = this.#local.wallNow();
		const limits = this.#limits;
		const admitted = admitOrder({ request, readings, authorization, orders: ledger.orders, limits, now, wallNow });
		return this.#send(
			{
				...this.#describeOrder(request, readings, admitted),
				digest,
				cloid,
				attempt: (known?.attempt ?? 0) + 1,
				sentAt: now,
				expiresAfter: Math.min(now + ACTION_LIFETIME_MS, authorization.validUntil),
			},
			readings,
		);
	}

	#describeOrder(
		{ requestId, side }: OrderRequest,
		{ market }: Readings,
		admitted: AdmittedOrder,
	): Omit<SendingRecord, "digest" | "cloid" | "attempt" | "sentAt" | "expiresAfter"> {
		return { requestId, market: market.id, assetId: market.assetId, coin: market.coin, side, ...admitted };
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
		return isFresh(readings, this.#local, now) ? null : "stale";
	}

	async #send(order: SendingRecord, readings: Readings): Promise<OrderAnswer> {
		this.#store.record("sending", order);
		const obstacle = this.#lastObstacle(order, readings);
		const outcome = obstacle ? judgeAnswer(order, { kind: "not-sent", reason: obstacle }) : await this.#place(order);
		const isRecorded = this.#recordOutcome(outcome);
		if (outcome.type === "not-sent") return refuse("NOT_SENT", { reason: outcome.data.reason });
		return { kind: "order", order: { ...order, ...readOutcome(outcome) }, isRepeat: false, isRecorded };
	}

	/** Hands the order to the exchange. Whatever goes wrong from here on, it may have executed. */
	async #place(order: SendingRecord): Promise<OutcomeRecord> {
		const { requestId, cloid, attempt, assetId, side, size, limitPrice, expiresAfter } = order;
		this.#buyInFlight = side === "buy" ? requestId : null;
		try {
			const answer = await withDeadline(this.#local, SEND_TIMEOUT_MS, (signal) =>
				this.#port.placeSpotIoc({ cloid, assetId, side, size, limitPrice, expiresAfter }, signal),
			);
			return judgeAnswer(order, answer);
		} catch (error) {
			const reason = shortReason(error instanceof Error ? error.message : String(error));
			return { type: "unknown", data: { cloid, attempt, reason } };
		} finally {
			this.#buyInFlight = null;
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

	async #authorize(input: AuthorizeInput): Promise<Authorization> {
		this.#requireJournal();
		const account = readAddress("account", input.account);
		const agent = readAddress("agent", input.agent);
		const { ledger, paths } = this.#store;
		if (ledger.authorization && ledger.authorization.account !== account) refuse("ACCOUNT_MISMATCH");
		if (ledger.wasAgentUsed(agent)) refuse("AGENT_REUSED");
		const stopsBefore = this.#stopCount;
		const permissions = await withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
			await readTime(this.#port, this.#local, this.#exchange, signal);
			return this.#port.readPermissions(account, agent, signal);
		}).catch(() => refuse("DATA_UNAVAILABLE", { source: "permissions" }));
		const validUntil = permissions.agentValidUntil ?? refuse("NOT_AUTHORIZED", { reason: "agent-not-listed" });
		if (!Number.isSafeInteger(validUntil)) refuse("DATA_UNAVAILABLE", { source: "permissions" });
		if (isExpired(validUntil, this.#requireTime(), this.#local.wallNow())) {
			refuse("AUTH_EXPIRED", { validUntil: String(validUntil) });
		}
		if (this.#stopCount !== stopsBefore) refuse("STOPPED");
		if (ledger.authorization && !ledger.stop) this.#store.record("stopped", { by: "executor", reason: "replaced" });
		const authorization: JournalRecords["authorized"] = { account, agent, validUntil };
		grantBuying(paths.permit);
		try {
			this.#store.record("authorized", authorization);
		} catch (error) {
			this.#stop("executor", "authorization-not-recorded");
			throw error;
		}
		return authorization;
	}

	async #settleByHand({ requestId, verdict, reason }: SettleInput): Promise<OrderAnswer> {
		this.#requireJournal();
		const { account } = this.#requireAuthorization();
		const order = this.#store.ledger.latestAttempt(requestId);
		if (!order || !isUnresolved(order)) return refuse("CANNOT_SETTLE", { reason: "no-open-question" });
		const lookup = await withDeadline(this.#local, READ_TIMEOUT_MS, async (signal) => {
			await readTime(this.#port, this.#local, this.#exchange, signal);
			return this.#port.findOrder(account, order.cloid, signal);
		}).catch(() => refuse("DATA_UNAVAILABLE", { source: "order" }));
		const found = judgeLookup(order, lookup);
		if (typeof found !== "string") {
			this.#store.record(found.type, found.data);
			return repeated(order);
		}
		const wait = waitUntilSettled(order, this.#requireTime());
		if (wait > 0) refuse("CANNOT_SETTLE", { reason: "too-early" }, wait);
		const { cloid, attempt } = order;
		if (verdict === "not-executed") {
			if (found !== "absent") refuse("CANNOT_SETTLE", { reason: "exchange-has-it" });
			this.#store.record("not-executed", { cloid, attempt, by: "person", reason: shortReason(reason) });
		} else {
			const unknownFill = { oid: null, filledSize: null, averagePrice: null };
			this.#store.record("executed", { cloid, attempt, by: "person", ...unknownFill });
		}
		return repeated(order);
	}
}

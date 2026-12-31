import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { JournalDamagedError, type JournalEntry } from "./journal-file.ts";
import {
	type AnyRecord,
	JOURNAL_FORMAT,
	type JournalRecords,
	type OtherTrades,
	type OutcomeSource,
	readRecord,
	type SendingRecord,
	type StoppedBy,
} from "./records.ts";

export type AttemptState =
	/** Written before signing; no outcome was recorded yet. */
	| "sending"
	/** It may have executed. */
	| "unknown"
	| "executed"
	| "rejected"
	/** Certain that no byte of it left this computer. */
	| "not-sent"
	/** A person confirmed that the exchange never had it. */
	| "not-executed";

export interface OrderAttempt extends SendingRecord {
	/** This computer's time when it was written down, to go with `sentAt`. */
	recordedAt: number;
	state: AttemptState;
	/** The rejection, or why the outcome is unknown or the order was not sent. */
	reason: string | null;
	settledBy: OutcomeSource | null;
	oid: number | null;
	/** Null while it is not known, also for an executed order whose fill nobody could tell. */
	filledSize: string | null;
	averagePrice: string | null;
}

export type OutcomeRecord = Extract<AnyRecord, { type: Exclude<AttemptState, "sending"> }>;

/** The part of an attempt that its outcome decides. */
export function readOutcome({
	type,
	data,
}: OutcomeRecord): Pick<OrderAttempt, "state" | "reason" | "settledBy" | "oid" | "filledSize" | "averagePrice"> {
	const isExecuted = type === "executed";
	return {
		state: type,
		reason: "reason" in data ? data.reason : null,
		settledBy: "by" in data ? data.by : null,
		oid: isExecuted ? data.oid : null,
		filledSize: isExecuted ? data.filledSize : null,
		averagePrice: isExecuted ? data.averagePrice : null,
	};
}

export interface Authorization {
	account: string;
	agent: string;
	/**
	 * Exchange time; the earliest end the exchange has listed. The exchange itself does not enforce it (measured on
	 * testnet, 2026-12-23).
	 */
	validUntil: number;
	/** Exchange time. */
	authorizedAt: number;
}

export interface Stop {
	by: StoppedBy;
	reason: string;
	at: number;
}

/** The journal is from a newer version of this program, which this one must not write to. */
export class JournalNewerError extends Error {
	constructor(format: number) {
		super(`Journal format ${format} is newer than this program understands.`);
		this.name = "JournalNewerError";
	}
}

/** Applies a checked record; `at` is the time of the entry it was written with. */
type Change = (at: number) => void;

const SETTLEMENTS: Readonly<Record<"sending" | "unknown", readonly AttemptState[]>> = {
	sending: ["not-sent", "executed", "rejected", "unknown"],
	unknown: ["executed", "rejected", "not-executed"],
};

export function isUnresolved(order: OrderAttempt): boolean {
	return order.state === "sending" || order.state === "unknown";
}

/**
 * What the journal says, replayed entry by entry. `prepare` checks an entry against everything before it and returns the
 * change, so that a new entry is applied only after it is on disk and an impossible one is never written.
 */
export class Ledger {
	#genesis: JournalRecords["genesis"] | null = null;
	#authorization: Authorization | null = null;
	#permit: string | null = null;
	#stop: Stop | null = null;
	#otherTrades: JournalRecords["other-trades"] | null = null;
	#reviewedUntil = 0;
	#reviewedEvidence: string | null = null;
	#orderChange: AbortController | null = null;
	readonly #usedAgents = new Set<string>();
	readonly #orders: OrderAttempt[] = [];
	readonly #latestByRequest = new Map<string, OrderAttempt>();
	readonly #latestByCloid = new Map<string, OrderAttempt>();

	static replay(entries: readonly JournalEntry[]): Ledger {
		const ledger = new Ledger();
		for (const entry of entries) ledger.prepare(entry)(entry.at);
		return ledger;
	}

	get network(): DraftNetwork {
		if (!this.#genesis) throw new Error("The ledger has no genesis entry.");
		return this.#genesis.network;
	}

	get authorization(): Authorization | null {
		return this.#authorization;
	}

	/** What the permit has to say for buying under this authorization. */
	get permit(): string | null {
		return this.#permit;
	}

	/** Set until a new agent is authorized. */
	get stop(): Stop | null {
		return this.#stop;
	}

	/** Trades that this journal does not know and nobody has accepted yet; null when there are none. */
	get otherTrades(): OtherTrades | null {
		if (!this.#otherTrades) return null;
		const { count, coin, side, size, price, time } = this.#otherTrades;
		return { count, coin, side, size, price, time };
	}

	/** Time alone cannot prove that an earlier fill appeared in the accepted list. */
	get reviewedUntil(): number {
		return this.#reviewedUntil;
	}

	get reviewedEvidence(): string | null {
		return this.#reviewedEvidence;
	}

	/** Shared by reads until a new outcome is applied. Replaying the journal creates no controllers. */
	get untilOrderChange(): AbortSignal {
		this.#orderChange ??= new AbortController();
		return this.#orderChange.signal;
	}

	/** Every attempt, oldest first. */
	get orders(): readonly OrderAttempt[] {
		return this.#orders;
	}

	get unresolved(): readonly OrderAttempt[] {
		return this.#orders.filter(isUnresolved);
	}

	latestAttempt(requestId: string): OrderAttempt | null {
		return this.#latestByRequest.get(requestId) ?? null;
	}

	attemptForCloid(cloid: string): OrderAttempt | null {
		return this.#latestByCloid.get(cloid) ?? null;
	}

	wasAgentUsed(agent: string): boolean {
		return this.#usedAgents.has(agent);
	}

	prepare(entry: Pick<JournalEntry, "seq" | "type" | "data">): Change {
		const record = readRecord(entry.type, entry.data);
		if (!record) throw new JournalDamagedError(entry.seq, `unknown or malformed record "${entry.type}"`);
		const fail = (reason: string): never => {
			throw new JournalDamagedError(entry.seq, reason);
		};
		if ((record.type === "genesis") !== (this.#genesis === null)) fail("the first entry, and only it, is the genesis");
		return this.#change(record, fail);
	}

	#change(record: AnyRecord, fail: (reason: string) => never): Change {
		switch (record.type) {
			case "genesis":
				if (record.data.format > JOURNAL_FORMAT) throw new JournalNewerError(record.data.format);
				return () => {
					this.#genesis = record.data;
				};
			case "authorized":
				return this.#authorize(record.data, fail);
			case "shortened":
				return this.#shorten(record.data, fail);
			case "stopped":
				if (!this.#authorization) fail("a stop without an authorization");
				return (at) => {
					this.#stop = { ...record.data, at };
				};
			case "other-trades":
				if (!this.#authorization || this.#otherTrades || record.data.time <= this.#authorization.authorizedAt) {
					fail("trades outside the current review");
				}
				if (
					record.data.evidence
						? record.data.evidence === this.#reviewedEvidence
						: record.data.time <= this.#reviewedUntil
				) {
					fail("trades that were looked at before");
				}
				return () => {
					this.#otherTrades = record.data;
				};
			case "trades-accepted":
				if (record.data.through !== this.#otherTrades?.time) fail("an acceptance of trades that nobody has found");
				return () => {
					this.#reviewedUntil = record.data.through;
					this.#reviewedEvidence = this.#otherTrades?.evidence ?? null;
					this.#otherTrades = null;
				};
			case "sending":
				return this.#send(record.data, fail);
			default:
				return this.#settle(record, fail);
		}
	}

	#authorize({ permit, ...authorization }: JournalRecords["authorized"], fail: (reason: string) => never): Change {
		if (this.#authorization && this.#authorization.account !== authorization.account) {
			fail("an authorization of another account");
		}
		if (this.#usedAgents.has(authorization.agent)) fail("an agent that was authorized before");
		return () => {
			this.#authorization = authorization;
			this.#permit = permit;
			this.#usedAgents.add(authorization.agent);
			this.#stop = null;
			this.#otherTrades = null;
			this.#reviewedUntil = authorization.authorizedAt;
			this.#reviewedEvidence = null;
		};
	}

	#shorten({ validUntil }: JournalRecords["shortened"], fail: (reason: string) => never): Change {
		const authorization = this.#authorization ?? fail("an earlier end without an authorization");
		if (validUntil >= authorization.validUntil) fail("an end that is not earlier");
		return () => {
			this.#authorization = { ...authorization, validUntil };
		};
	}

	#send(data: SendingRecord, fail: (reason: string) => never): Change {
		if (!this.#authorization) fail("an order without an authorization");
		const previous = this.#latestByRequest.get(data.requestId);
		if (this.#latestByCloid.get(data.cloid) !== previous) fail("an order ID that belongs to another request");
		if (previous && (previous.state !== "not-sent" || previous.digest !== data.digest)) {
			fail("a request that was already sent");
		}
		if (data.attempt !== (previous?.attempt ?? 0) + 1) fail("an attempt out of order");
		return (recordedAt) => {
			const order: OrderAttempt = {
				...data,
				recordedAt,
				state: "sending",
				reason: null,
				settledBy: null,
				oid: null,
				filledSize: null,
				averagePrice: null,
			};
			this.#orders.push(order);
			this.#latestByRequest.set(data.requestId, order);
			this.#latestByCloid.set(data.cloid, order);
		};
	}

	#settle(record: OutcomeRecord, fail: (reason: string) => never): Change {
		const order = this.#latestByCloid.get(record.data.cloid);
		if (order?.attempt !== record.data.attempt) return fail("an outcome of an order that was not sent");
		const allowed = isUnresolved(order) ? SETTLEMENTS[order.state as "sending" | "unknown"] : [];
		if (!allowed.includes(record.type)) return fail(`an order that is ${order.state} cannot become ${record.type}`);
		return () => {
			Object.assign(order, readOutcome(record));
			if (record.type !== "not-sent" && this.#orderChange) {
				const previous = this.#orderChange;
				this.#orderChange = null;
				previous.abort();
			}
		};
	}
}

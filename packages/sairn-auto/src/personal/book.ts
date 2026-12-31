import { statSync } from "node:fs";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import { pending, type Receipt } from "../hyperliquid/personal-receipt.ts";
import { checkPrivateFile, createMark, isSameFile, prepareDirectory, syncParents } from "../journal/directory.ts";
import { acquireInstanceLock, type InstanceLock } from "../journal/instance-lock.ts";
import { type JournalEntry, JournalWriter } from "../journal/journal-file.ts";
import { ACTION_SETTLE_MARGIN_MS, USAGE_WINDOW_MS } from "../limits.ts";
import { ensure, isRequestId, readIntent, validInput } from "./contract.ts";
import { increasesRisk, type Plan } from "./plan.ts";
import {
	type ActiveProfile,
	type Policy,
	type Profile,
	readProfile,
	type SessionAmounts,
	sessionPolicy,
} from "./profile.ts";

const MAX_RISK_ACTIONS = 50;

export interface Attempt {
	owner: string;
	plan: Plan;
	nonce: number;
	expiresAfter: number;
	charge: string;
	receipt: Receipt;
}
type Event =
	| { type: "pending"; data: Profile }
	| { type: "approved"; data: { until: number } }
	| { type: "removed"; data: Record<string, never> }
	| { type: "reserved"; data: Omit<Attempt, "owner" | "receipt"> }
	| { type: "receipt"; data: { requestId: string; receipt: Receipt } };

function requireBook(ok: unknown): asserts ok {
	ensure(ok, "BOOK", "本机交易记录不完整或不匹配。请保留记录，停止签名并先核对交易所状态。");
}

function key(owner: string, requestId: string) {
	return `${owner}/${requestId}`;
}

/** One sync before signing, another after the outcome. A torn last record cannot turn a send into permission to retry. */
export class PersonalBook {
	readonly #writer: JournalWriter;
	readonly #lock: InstanceLock;
	readonly #history = new Map<string, Attempt>();
	readonly network: DraftNetwork;
	#current: Profile | null = null;
	#sessionPolicy?: Policy;
	#until: number | null = null;
	#lastNonce = 0;
	private constructor(writer: JournalWriter, lock: InstanceLock, network: DraftNetwork) {
		this.#writer = writer;
		this.#lock = lock;
		this.network = network;
		const [header, ...events] = writer.content.entries;
		requireBook(header?.type === "personal" && JSON.stringify(header.data) === JSON.stringify({ version: 1, network }));
		for (const event of events) this.#replay(event);
	}
	static open(root: string, network: DraftNetwork) {
		const paths = prepareDirectory(root),
			dir = statSync(root);
		checkPrivateFile(paths.lock);
		const lock = acquireInstanceLock(paths.lock);
		let writer: JournalWriter | undefined;
		try {
			const used = checkPrivateFile(paths.created);
			writer = JournalWriter.open(paths.journal, {
				first: used ? null : { type: "personal", data: { version: 1, network } },
				now: Date.now,
				isOwner: () => lock.isHeld() && isSameFile(root, dir),
			});
			const book = new PersonalBook(writer, lock, network);
			writer.settle();
			writer.check();
			if (!used) {
				syncParents(root);
				createMark(paths.created);
			}
			return book;
		} catch (err) {
			try {
				writer?.close();
			} finally {
				lock.release();
			}
			throw err;
		}
	}
	close() {
		try {
			this.#writer.close();
		} finally {
			this.#lock.release();
		}
	}
	check() {
		this.#writer.check();
	}
	get current() {
		return this.#current;
	}
	get active(): ActiveProfile | null {
		if (!this.#current || this.#until === null) return null;
		return { ...this.#current, policy: this.#sessionPolicy ?? this.#current.policy, approvedUntil: this.#until };
	}
	get hasSessionLimits() {
		return this.#sessionPolicy !== undefined;
	}
	/** The foreground operator owns the instance lock. No policy event is written to the journal. */
	async withSessionLimits(amounts: SessionAmounts, run: () => Promise<void>) {
		this.check();
		const active = this.active;
		requireBook(active && !this.#sessionPolicy && !this.unresolved.length);
		this.#sessionPolicy = sessionPolicy(active.policy, amounts);
		try {
			await run();
		} finally {
			this.#sessionPolicy = undefined;
		}
	}
	find(requestId: string) {
		return this.#current ? this.#history.get(key(this.#current.owner, requestId)) : undefined;
	}
	get unresolved() {
		return [...this.#history.values()].filter((a) => a.owner === this.#current?.owner && pending(a.receipt));
	}
	nextNonce(now: number) {
		ensure(this.#lastNonce < now + 1000, "CLOCK", "上次提交时间异常，请先校准时钟。");
		return Math.max(now, this.#lastNonce + 1);
	}
	// One pass for the operator's estimate or the authoritative preflight, including pending checks for a plan.
	#rollingUsage(owner: string, now: number, plan?: Plan) {
		let spent = Big(0),
			count = 0;
		for (const attempt of this.#history.values()) {
			if (attempt.owner !== owner) continue;
			if (plan && pending(attempt.receipt)) {
				const same = attempt.plan.intent.market === plan.intent.market;
				ensure(
					!increasesRisk(plan.intent) &&
						(!same ||
							plan.type === "cancel" ||
							(plan.type === "order" &&
								plan.reduceOnly &&
								"limit" in plan.orderType &&
								now > attempt.expiresAfter + ACTION_SETTLE_MARGIN_MS)),
					"UNRESOLVED",
					"有结果不明的操作，请先按原编号查单并在 Sairn 核对。",
				);
			}
			if (attempt.nonce > now - USAGE_WINDOW_MS && attempt.receipt.state !== "not_sent") {
				spent = spent.plus(attempt.charge);
				if (increasesRisk(attempt.plan.intent)) count++;
			}
		}
		return { spent, count };
	}
	estimateBudget(maxDaily: string, now: number) {
		const p = this.active;
		requireBook(p);
		const { spent, count } = this.#rollingUsage(p.owner, now);
		const left = Big(maxDaily).minus(spent);
		return {
			spent: spent.toFixed(),
			remaining: left.gt(0) ? left.toFixed() : "0",
			remainingActions: Math.max(0, MAX_RISK_ACTIONS - count),
		};
	}
	checkBudget(plan: Plan, charge: string, now: number) {
		const p = this.active;
		requireBook(p);
		ensure(!this.find(plan.intent.requestId), "DUPLICATE", "此编号已经使用。只能按原编号查单。");
		const risk = increasesRisk(plan.intent);
		ensure(!risk || this.#lastNonce + 5000 <= now, "TOO_SOON", "新增风险操作之间至少间隔五秒。");
		const { spent, count } = this.#rollingUsage(p.owner, now, plan);
		if (risk)
			ensure(
				count < MAX_RISK_ACTIONS && spent.plus(charge).lte(p.policy.maxDaily),
				"DAILY_LIMIT",
				`超过本人 24 小时额度或 ${MAX_RISK_ACTIONS} 次新增风险操作上限。撤单和成交不会返还预算。`,
			);
	}
	save(event: Event) {
		if (this.#sessionPolicy) requireBook(event.type === "reserved" || event.type === "receipt");
		// The shared journal's torn-write reader expects a flat record. Store one bounded JSON string.
		const entry = this.#writer.append(event.type, { record: JSON.stringify(event.data) });
		this.#replay(entry);
	}
	#replay(entry: JournalEntry) {
		const raw = (entry.data as { record: unknown }).record;
		requireBook(typeof raw === "string");
		const event = { type: entry.type, data: JSON.parse(raw) } as Event;
		switch (event.type) {
			case "pending":
				requireBook(!this.#current);
				this.#current = readProfile(event.data, this.network);
				return;
			case "approved":
				requireBook(
					this.#current &&
						this.#until === null &&
						Number.isSafeInteger(event.data.until) &&
						event.data.until > this.#current.issuedAt,
				);
				this.#until = event.data.until;
				return;
			case "removed":
				requireBook(this.#current);
				this.#current = null;
				this.#until = null;
				return;
			case "reserved": {
				const p = this.active,
					{ nonce, expiresAfter, charge, plan } = event.data;
				requireBook(
					p &&
						Number.isSafeInteger(nonce) &&
						nonce > this.#lastNonce &&
						Number.isSafeInteger(expiresAfter) &&
						expiresAfter > nonce &&
						Big(charge).gte(0),
				);
				const intent = readIntent(plan.intent as unknown as Record<string, unknown>);
				requireBook(
					intent.closeAll === undefined &&
						!this.find(intent.requestId) &&
						p.policy.markets.includes(intent.market) &&
						["cancel", "order", "updateLeverage"].includes(plan.type),
				);
				this.#lastNonce = nonce;
				this.#history.set(key(p.owner, intent.requestId), {
					owner: p.owner,
					...event.data,
					receipt: { state: "unknown" },
				});
				return;
			}
			case "receipt": {
				const { requestId, receipt } = event.data;
				validInput(isRequestId(requestId));
				const attempt = this.find(requestId);
				requireBook(
					attempt &&
						[
							"unknown",
							"not_sent",
							"rejected",
							"open",
							"partial",
							"filled",
							"canceled",
							"updated",
							"observed",
							"triggered",
							"reviewed",
						].includes(receipt.state),
				);
				attempt.receipt = receipt;
				return;
			}
			default:
				requireBook(false);
		}
	}
}

import { type AccountView, readAccountView } from "./account-view.ts";
import { accountAnswer, foundOrderAnswer, orderAnswer, refusalAnswer, statusAnswer, stopAnswer } from "./answers.ts";
import { describeError, describeFailure, formatClock } from "./cli/text.ts";
import type { LocalClock } from "./clock.ts";
import type { ExchangePort } from "./exchange-port.ts";
import type { Executor } from "./executor.ts";
import { RefusedError, refuse } from "./refusal.ts";
import { readRequestId } from "./request.ts";
import { shortLine } from "./short-line.ts";
import { ANSWER_TIMEOUT_MS, type ExecutorAnswer, type ExecutorRequest } from "./socket/protocol.ts";

export interface ServiceOptions {
	executor: Executor;
	port: ExchangePort;
	clock: LocalClock;
	directory: string;
	/** Prints one line on the executor's terminal. */
	write: (line: string) => void;
}

const LABELS: Readonly<Record<ExecutorRequest["type"], string>> = {
	"place-order": "下单",
	"get-order": "查订单",
	"get-status": "查看状态",
	"get-account": "查看账户",
	"stop-buying": "停止买入",
};

/** Untrusted: whoever can open the socket can write anything into it. */
function readRequest(value: unknown): ExecutorRequest {
	const { type, requestId } = (value ?? {}) as { type?: unknown; requestId?: unknown };
	if (typeof type !== "string" || !Object.hasOwn(LABELS, type)) refuse("INVALID_REQUEST", { field: "type" });
	if (type === "get-order") readRequestId(requestId);
	return value as ExecutorRequest;
}

function titleOf(value: unknown): string {
	const { type, requestId, order } = (value ?? {}) as { type?: unknown; requestId?: unknown; order?: unknown };
	const label =
		typeof type === "string" && Object.hasOwn(LABELS, type) ? LABELS[type as ExecutorRequest["type"]] : "请求";
	const id = requestId ?? ((order ?? {}) as { requestId?: unknown }).requestId;
	return typeof id === "string" ? `${label} ${shortLine(id)}` : label;
}

/** Answers what the AI asks of a running executor, and shows each request and its answer on the executor's terminal. */
export class Service {
	readonly #options: ServiceOptions;
	/** The IDs of the orders that are being handled. */
	readonly #handling = new Set<unknown>();
	/** An outcome learned during a lookup can make an earlier balance obsolete too. */
	#view: { answer: Promise<AccountView>; signal: AbortSignal } | null = null;

	constructor(options: ServiceOptions) {
		this.#options = options;
	}

	/** Fails only for a bug: whoever asked then does not learn what became of the request. */
	async answer(value: unknown): Promise<ExecutorAnswer> {
		const title = titleOf(value);
		try {
			const answer = await this.#carryOut(value);
			const isShort = !answer.text.includes("\n");
			this.#say(isShort ? `${title} → ${answer.text}` : title);
			return answer;
		} catch (error) {
			this.#say(`${title} → ${describeError(error, this.#options.directory)}`);
			throw error;
		}
	}

	#say(text: string): void {
		const { write, clock } = this.#options;
		write(`${formatClock(clock.wallNow())} ${text}`);
	}

	async #carryOut(value: unknown): Promise<ExecutorAnswer> {
		try {
			return await this.#dispatch(readRequest(value));
		} catch (error) {
			if (error instanceof RefusedError) return refusalAnswer(error.refusal);
			throw error;
		}
	}

	async #dispatch(request: ExecutorRequest): Promise<ExecutorAnswer> {
		const { executor, clock } = this.#options;
		switch (request.type) {
			case "place-order":
				if (!(Math.abs(clock.wallNow() - request.askedAt) <= ANSWER_TIMEOUT_MS)) {
					refuse("NOT_SENT", { reason: "too-old", isRecorded: "true" });
				}
				return this.#placeOrder(request.order);
			case "get-order":
				if (this.#handling.has(request.requestId)) refuse("IN_PROGRESS");
				return foundOrderAnswer(request.requestId, await executor.findOrder(request.requestId), this.#authorizedAt);
			case "get-status":
				return this.#status();
			case "get-account":
				return this.#accountAnswer();
			default:
				return stopAnswer(executor.stop("ai", "asked by the AI"));
		}
	}

	get #authorizedAt(): number {
		return this.#options.executor.authorization?.authorizedAt ?? 0;
	}

	async #accountAnswer(): Promise<ExecutorAnswer> {
		if (!this.#view || this.#view.signal.aborted) {
			const { executor, port, clock } = this.#options;
			const { account } = executor.authorization ?? refuse("NOT_AUTHORIZED", { reason: "never-authorized" });
			const signal = executor.untilOrderChange;
			this.#view = { answer: readAccountView(port, clock, account, signal), signal };
		}
		const view = this.#view;
		try {
			const snapshot = await view.answer;
			// The order may have returned after the final read but before this continuation.
			if (view.signal.aborted) refuse("DATA_UNAVAILABLE", { source: "account" });
			return accountAnswer(snapshot);
		} finally {
			if (this.#view === view) this.#view = null;
		}
	}

	async #placeOrder(order: unknown): Promise<ExecutorAnswer> {
		const { requestId } = (order ?? {}) as { requestId?: unknown };
		const isFirst = !this.#handling.has(requestId);
		this.#handling.add(requestId);
		try {
			const answer = await this.#options.executor.submit(order);
			return orderAnswer(answer, this.#authorizedAt);
		} finally {
			if (isFirst) this.#handling.delete(requestId);
		}
	}

	/** A `config.json` that cannot be used leaves no status to tell. */
	#status(): ExecutorAnswer {
		const { executor, directory } = this.#options;
		try {
			return statusAnswer(executor.status(), directory);
		} catch (error) {
			const text = describeFailure(error, directory);
			if (text === null) throw error;
			return { isError: true, text, data: { code: "STATUS_UNREADABLE" } };
		}
	}
}

import { statusAnswer } from "../answers.ts";
import { commandLine } from "../cli/command.ts";
import { describeError, describeStopFailure } from "../cli/text.ts";
import { directoryPaths } from "../journal/directory.ts";
import { journalOnDisk, type OutsideStop, observeStatus, stopFromOutside } from "../observer.ts";
import { askExecutor, ExecutorNotRunningError } from "../socket/client.ts";
import {
	ANSWER_TIMEOUT_MS,
	type ExecutorAnswer,
	type ExecutorRequest,
	readExecutorAnswer,
} from "../socket/protocol.ts";

/** What came of a question to the executor. After `no-answer` it may have done what it was asked for. */
type Asked = { kind: "answered"; answer: ExecutorAnswer } | { kind: "not-running" } | { kind: "no-answer" };

const STOPPED = "已停止买入，要由用户重新授权才能恢复。卖出不受影响。";
const NO_JOURNAL = "未读到可用账本，无法核对是否有未决买入。请先查看交易所的订单和成交记录，不要重复下单。";
const NOT_CONFIRMED = "没有得到执行器的回答，不知道有没有一笔买入正在发送。";

/**
 * What the AI's process can do: pass questions on to the executor and, when none is running, read the status from the
 * disk and stop buying. It has no key and cannot reach the exchange.
 */
export class ExecutorTools {
	readonly #directory: string;
	readonly #timeoutMs: number;

	constructor(directory: string, timeoutMs = ANSWER_TIMEOUT_MS) {
		this.#directory = directory;
		this.#timeoutMs = timeoutMs;
	}

	placeOrder(order: Readonly<Record<string, unknown>>): Promise<ExecutorAnswer> {
		const text =
			"没有得到执行器的回答：这一笔可能已经发出，也可能没有。请用原来的编号和一模一样的内容再问一次，不要换编号重新下单。";
		return this.#pass(
			{ type: "place-order", order, askedAt: Date.now() },
			{ isError: true, text, data: { code: "RESULT_UNKNOWN" } },
		);
	}

	getOrder(requestId: string): Promise<ExecutorAnswer> {
		return this.#pass({ type: "get-order", requestId });
	}

	getAccount(): Promise<ExecutorAnswer> {
		return this.#pass({ type: "get-account" });
	}

	async getStatus(): Promise<ExecutorAnswer> {
		const asked = await this.#ask({ type: "get-status" });
		if (asked.kind === "answered") return asked.answer;
		return asked.kind === "not-running" ? this.#statusFromDisk() : this.#noAnswer;
	}

	/** Buying ends here already, by the permit. The executor then tells what it cannot take back. */
	async stopBuying(): Promise<ExecutorAnswer> {
		const stop = stopFromOutside(this.#directory);
		const asked = await this.#ask({ type: "stop-buying" });
		if (asked.kind === "answered") return asked.answer;
		// A process closing its socket can still be waiting on the exchange. Check the journal only after trying to remove the permit.
		const journal = journalOnDisk(this.#directory);
		const buyInFlight = journal?.openBuy ?? null;
		const isRunning = asked.kind === "no-answer";
		const [isStopped, text] = this.#describeOutsideStop(stop, !isRunning && !!journal && !buyInFlight);
		const pending = buyInFlight ? `编号 ${buyInFlight} 的买入结果还不清楚，请按原编号核对，不要重新下单。` : "";
		const wrongNetwork = journal?.network === "mainnet";
		const unconfirmed = isRunning || !journal;
		return {
			isError: !isStopped || unconfirmed || wrongNetwork,
			text:
				(wrongNetwork ? "当前目录属于主网，未确认测试网已停止。" : "") +
				(stop.kind === "stopped" && (!journal || wrongNetwork) ? "已移除当前目录的买入许可。" : text) +
				(buyInFlight ? pending : isRunning ? NOT_CONFIRMED : "") +
				(journal ? "" : NO_JOURNAL),
			data: {
				code: wrongNetwork ? "WRONG_NETWORK" : unconfirmed ? "NOT_CONFIRMED" : "EXECUTOR_NOT_RUNNING",
				stop: stop.kind,
				network: journal?.network ?? null,
				seesOrders: journal !== null,
				buyInFlight,
			},
		};
	}

	#describeOutsideStop(stop: OutsideStop, isIdle: boolean): [isStopped: boolean, text: string] {
		if (stop.kind === "stopped") return [true, STOPPED];
		if (stop.kind !== "none") return [false, `${describeStopFailure(stop, this.#directory)}。`];
		return [true, isIdle ? "执行器没有在运行，这里也没有买入许可，本来就不会买入。" : "这里已经没有买入许可。"];
	}

	async #ask(request: ExecutorRequest): Promise<Asked> {
		try {
			const { socket } = directoryPaths(this.#directory);
			return { kind: "answered", answer: readExecutorAnswer(await askExecutor(socket, request, this.#timeoutMs)) };
		} catch (error) {
			return { kind: error instanceof ExecutorNotRunningError ? "not-running" : "no-answer" };
		}
	}

	async #pass(request: ExecutorRequest, noAnswer = this.#noAnswer): Promise<ExecutorAnswer> {
		const asked = await this.#ask(request);
		if (asked.kind === "answered") return asked.answer;
		return asked.kind === "not-running" ? this.#notRunning : noAnswer;
	}

	get #noAnswer(): ExecutorAnswer {
		return { isError: true, text: "没有得到执行器的回答，请稍后再试。", data: { code: "NO_ANSWER" } };
	}

	get #startHint(): string {
		return `请用户自己打开一个终端窗口运行下面的命令，并让窗口一直开着。不要替用户启动。\n  ${commandLine("run", this.#directory)}`;
	}

	get #notRunning(): ExecutorAnswer {
		const text = `执行器没有在运行，这次什么都没有做。${this.#startHint}\n还没有授权的话要先授权，先看 get_status。以前下过的订单，启动以后仍然用原来的编号查询。`;
		return { isError: true, text, data: { code: "EXECUTOR_NOT_RUNNING" } };
	}

	#statusFromDisk(): ExecutorAnswer {
		const data = { code: "EXECUTOR_NOT_RUNNING" };
		const idle = "执行器没有在运行，现在不能下单。";
		const head = `${idle}${this.#startHint}`;
		try {
			const status = observeStatus(this.#directory, Date.now());
			if (!status) {
				const line = commandLine("authorize", this.#directory);
				return {
					isError: false,
					text: `还没有授权。请用户自己打开一个终端窗口运行下面的命令，不要替用户授权。\n  ${line}`,
					data,
				};
			}
			if (status.network !== "testnet") {
				return {
					isError: true,
					text: "这个目录的账本属于主网。测试网工具不能在这里启动或授权，请核对目录。",
					data: { code: "WRONG_NETWORK", network: status.network },
				};
			}
			const answer = statusAnswer(status, this.#directory);
			// Without an authorization in force an executor does nothing: the status names what comes first.
			const needsKey = ["not-authorized", "expired"].includes(status.buying);
			return {
				...answer,
				text: `${needsKey ? idle : head}\n\n磁盘上的记录：\n${answer.text}`,
				data: { ...answer.data, ...data },
			};
		} catch (error) {
			const text = describeError(error, this.#directory);
			return { isError: true, text: `${head}\n\n${text}`, data };
		}
	}
}

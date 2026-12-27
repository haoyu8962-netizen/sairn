import { createInterface } from "node:readline";

/** The person ended the input, with Ctrl-C or by closing the terminal. */
export class PromptClosedError extends Error {
	constructor() {
		super("The input was closed.");
		this.name = "PromptClosedError";
	}
}

export interface Prompt {
	ask(question: string): Promise<string>;
	/** What `work` comes to, unless the input ends first. The work itself goes on. */
	during<Result>(work: Promise<Result>): Promise<Result>;
	/** Aborted with a `PromptClosedError` once the input has ended, also while nothing is asked. */
	readonly ended: AbortSignal;
	close(): void;
}

/**
 * Whether a person can answer here. It keeps an AI from authorizing or starting anything by an honest mistake; one that
 * makes itself a terminal gets past it.
 */
export function isPersonPresent(): boolean {
	return process.stdin.isTTY === true;
}

export function openPrompt(): Prompt {
	const lines = createInterface({ input: process.stdin, output: process.stdout });
	const controller = new AbortController();
	const { signal: ended } = controller;
	lines.once("close", () => controller.abort(new PromptClosedError()));
	const during = <Result>(work: Promise<Result>) =>
		new Promise<Result>((resolve, reject) => {
			const onEnd = () => reject(ended.reason);
			if (ended.aborted) onEnd();
			else ended.addEventListener("abort", onEnd, { once: true });
			work.then(resolve, reject).finally(() => ended.removeEventListener("abort", onEnd));
		});
	return {
		ask: (question) => during(new Promise((resolve) => lines.question(question, (answer) => resolve(answer.trim())))),
		during,
		ended,
		close: () => lines.close(),
	};
}

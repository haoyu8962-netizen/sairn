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
	let isClosed = false;
	lines.once("close", () => {
		isClosed = true;
	});
	return {
		ask: (question) =>
			new Promise((resolve, reject) => {
				if (isClosed) return reject(new PromptClosedError());
				const onClose = () => reject(new PromptClosedError());
				lines.once("close", onClose);
				lines.question(question, (answer) => {
					lines.off("close", onClose);
					resolve(answer.trim());
				});
			}),
		close: () => lines.close(),
	};
}

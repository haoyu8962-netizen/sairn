import { hasShape, isText } from "../shape.ts";

/**
 * All that can be asked of a running executor. Authorizing, settling by hand and accepting trades are not among it: they
 * need a person at the executor's own terminal.
 */
export type ExecutorRequest =
	/** `askedAt` is this computer's time: an order that lay around while the computer slept is not placed any more. */
	| { type: "place-order"; order: Readonly<Record<string, unknown>>; askedAt: number }
	| { type: "get-order"; requestId: string }
	| { type: "get-status" }
	| { type: "get-account" }
	| { type: "stop-buying" };

export interface ExecutorAnswer {
	/** What was asked for was not done, or not for certain. */
	isError: boolean;
	/** For the person, in their language. */
	text: string;
	/** For the program, with a `code` whenever something was refused. */
	data: Readonly<Record<string, unknown>>;
}

/** Longer than an executor takes for any request, and shorter than the 60 seconds that AI clients wait. */
export const ANSWER_TIMEOUT_MS = 50_000;

export function readExecutorAnswer(value: unknown): ExecutorAnswer {
	const isAnswer = hasShape(value, {
		isError: (field) => typeof field === "boolean",
		text: isText,
		data: (field) => typeof field === "object" && field !== null && !Array.isArray(field),
	});
	if (!isAnswer) throw new Error("not an executor's answer");
	return value as ExecutorAnswer;
}

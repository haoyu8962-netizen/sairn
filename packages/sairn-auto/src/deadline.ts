import type { LocalClock } from "./clock.ts";

export class DeadlineError extends Error {
	constructor(ms: number) {
		super(`No answer within ${ms} ms.`);
		this.name = "DeadlineError";
	}
}

/**
 * Settles as `run` does, or fails after `ms` and aborts it. An answer that comes later is dropped. The limit is a timer,
 * so after a pause of the whole process an answer that had already arrived may still be taken: what the exchange said
 * about an order stays true, and what was read before an order is checked for its age separately.
 */
export function withDeadline<Result>(
	clock: LocalClock,
	ms: number,
	run: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
	const controller = new AbortController();
	return new Promise((resolve, reject) => {
		const cancel = clock.after(ms, () => {
			const error = new DeadlineError(ms);
			reject(error);
			controller.abort(error);
		});
		const answer = (async () => run(controller.signal))();
		answer.then(resolve, reject).finally(cancel);
	});
}

import type { LocalClock } from "./clock.ts";

export class DeadlineError extends Error {
	constructor(ms: number) {
		super(`No answer within ${ms} ms.`);
		this.name = "DeadlineError";
	}
}

/**
 * Settles as `run` does, or aborts at the deadline or when `until` fires. Drops late answers. The limit is a timer,
 * so after a pause of the whole process an answer that had already arrived may still be taken: a final state stays true,
 * and everything else is checked for its age where it is used.
 */
export function withDeadline<Result>(
	clock: LocalClock,
	ms: number,
	run: (signal: AbortSignal) => Promise<Result>,
	until?: AbortSignal,
): Promise<Result> {
	const controller = new AbortController();
	return new Promise((resolve, reject) => {
		until?.throwIfAborted();
		const cancel = clock.after(ms, () => fail(new DeadlineError(ms)));
		const invalidate = () => fail(until?.reason);
		function cleanUp() {
			cancel();
			until?.removeEventListener("abort", invalidate);
		}
		function fail(error: unknown) {
			if (controller.signal.aborted) return;
			cleanUp();
			reject(error);
			// A failing Promise.all can leave sibling reads running after the timer is removed.
			controller.abort(error);
		}
		until?.addEventListener("abort", invalidate, { once: true });
		const answer = (async () => run(controller.signal))();
		answer.then((value) => {
			if (controller.signal.aborted) return;
			cleanUp();
			resolve(value);
		}, fail);
	});
}

import { ageOf, type Moment, momentOf, systemClock } from "../clock.ts";

const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** One Ctrl-C arrives twice when a package manager started this process: from the terminal and from the manager. */
const SAME_REQUEST_MS = 1_000;

/**
 * Calls `onAsked` when the process is asked to end, by a signal or by closing the window. Whoever asks again later than
 * a second after that ends it at once.
 */
export function whenAskedToEnd(onAsked: () => void): void {
	let asked: Moment | null = null;
	const listener = () => {
		if (!asked) {
			asked = momentOf(systemClock);
			onAsked();
		} else if (ageOf(asked, systemClock) > SAME_REQUEST_MS) process.exit(130);
	};
	for (const signal of ENDING_SIGNALS) process.on(signal, listener);
}

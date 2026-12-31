import type { LocalClock } from "../clock.ts";

/** What each question counts towards the 1,200 that the exchange answers one address of the internet in a minute. */
const WEIGHTS: Readonly<Record<string, number>> = {
	l2Book: 2,
	clearinghouseState: 2,
	orderStatus: 2,
	spotClearinghouseState: 2,
	exchangeStatus: 2,
	userRole: 60,
};
const OTHER_WEIGHT = 20;
/** A list of fills counts more the longer it is. */
const FILLS_PER_WEIGHT = 20;

const WINDOW_MS = 60_000;

/**
 * Buying and a look at the account begin only while no more than this was asked. A first buy asks for up to 431, a list
 * of 2,000 fills included, and a look at the account that began just before it for 110. What is then left of the 1,200
 * is enough for a sell, which asks for up to 69.
 */
const MAX_BEFORE_BUY = 590;

export function weightOf(type: string): number {
	return WEIGHTS[type] ?? OTHER_WEIGHT;
}

/** Counts what this process has asked in the last minute. Whatever else uses the same address is not in it. */
export class RequestWeight {
	readonly #clock: LocalClock;
	// A wall-clock correction must not make a minute's allowance immediately available again.
	#asked: { at: number; weight: number }[] = [];

	constructor(clock: LocalClock) {
		this.#clock = clock;
	}

	add(weight: number): void {
		this.#record(weight);
	}

	#record(weight: number) {
		const now = this.#clock.monotonicNow();
		this.#asked = this.#asked.filter(({ at }) => now - at < WINDOW_MS);
		const entry = { at: now, weight };
		this.#asked.push(entry);
		return entry;
	}

	/** Charge a provisional length. An answer updates only this request, without starting a fresh minute. */
	addFills(count: number): (received: number) => void {
		const entry = this.#record(Math.ceil(count / FILLS_PER_WEIGHT));
		return (received) => {
			entry.weight = Math.ceil(received / FILLS_PER_WEIGHT);
		};
	}

	/** How long until enough of it is more than a minute ago. */
	waitForCapacity(): number {
		let weight = 0;
		for (let index = this.#asked.length - 1; index >= 0; index--) {
			const { at, weight: added } = this.#asked[index];
			weight += added;
			if (weight > MAX_BEFORE_BUY) return Math.max(0, Math.ceil(at + WINDOW_MS - this.#clock.monotonicNow()));
		}
		return 0;
	}
}

import { ageOf, type LocalClock, type Moment, momentOf } from "../clock.ts";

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
	#asked: { at: Moment; weight: number }[] = [];

	constructor(clock: LocalClock) {
		this.#clock = clock;
	}

	add(weight: number): void {
		this.#asked = this.#asked.filter(({ at }) => ageOf(at, this.#clock) < WINDOW_MS);
		this.#asked.push({ at: momentOf(this.#clock), weight });
	}

	addFills(count: number): void {
		this.add(Math.ceil(count / FILLS_PER_WEIGHT));
	}

	/** How long until enough of it is more than a minute ago. */
	waitForCapacity(): number {
		let weight = 0;
		for (const { at, weight: added } of [...this.#asked].reverse()) {
			weight += added;
			if (weight > MAX_BEFORE_BUY) return Math.max(0, WINDOW_MS - ageOf(at, this.#clock));
		}
		return 0;
	}
}

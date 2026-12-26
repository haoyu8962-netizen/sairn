import { CLOCK_MAX_DIVERGENCE_MS, CLOCK_SAMPLE_MAX_AGE_MS, CLOCK_SAMPLE_MAX_ROUND_TRIP_MS } from "./limits.ts";

/** This computer's clocks and timer; tests replace them. */
export interface LocalClock {
	wallNow(): number;
	monotonicNow(): number;
	/** Runs `callback` after `ms`; the returned function cancels it. */
	after(ms: number, callback: () => void): () => void;
}

export const systemClock: LocalClock = {
	wallNow: () => Date.now(),
	monotonicNow: () => performance.now(),
	after(ms, callback) {
		const timer = setTimeout(callback, ms);
		return () => clearTimeout(timer);
	},
};

/** When something was read. Both clocks are kept: either one alone misses a sleep or a changed system time. */
export interface Moment {
	wall: number;
	monotonic: number;
}

export function momentOf(clock: LocalClock): Moment {
	return { wall: clock.wallNow(), monotonic: clock.monotonicNow() };
}

/** Age on the clock that says it is older. */
export function ageOf(moment: Moment, clock: LocalClock): number {
	return Math.max(clock.wallNow() - moment.wall, clock.monotonicNow() - moment.monotonic);
}

function clocksAgreeSince(moment: Moment, clock: LocalClock): boolean {
	const wallElapsed = clock.wallNow() - moment.wall;
	const monotonicElapsed = clock.monotonicNow() - moment.monotonic;
	return Math.abs(wallElapsed - monotonicElapsed) <= CLOCK_MAX_DIVERGENCE_MS;
}

/**
 * The exchange's time, estimated from one sample and the monotonic clock. Without a sample that is recent and on which
 * both local clocks agree there is no estimate, and then nothing is signed: an action's expiry, the authorization's
 * end and the 24-hour window are all judged on this clock.
 */
export class ExchangeClock {
	readonly #local: LocalClock;
	#sample: { serverTime: number; received: Moment } | null = null;

	constructor(local: LocalClock) {
		this.#local = local;
	}

	/** The estimate in whole milliseconds, or null when the sample may no longer be trusted. */
	now(): number | null {
		const sample = this.#sample;
		if (!sample) return null;
		if (ageOf(sample.received, this.#local) > CLOCK_SAMPLE_MAX_AGE_MS) return null;
		if (!clocksAgreeSince(sample.received, this.#local)) return null;
		return Math.floor(sample.serverTime + this.#local.monotonicNow() - sample.received.monotonic);
	}

	/** Takes a sample from a request that was sent at `sent`; an unusable answer leaves the previous one in place. */
	record(serverTime: number, sent: Moment): boolean {
		if (!Number.isSafeInteger(serverTime) || serverTime <= 0) return false;
		if (ageOf(sent, this.#local) > CLOCK_SAMPLE_MAX_ROUND_TRIP_MS || !clocksAgreeSince(sent, this.#local)) return false;
		this.#sample = { serverTime, received: momentOf(this.#local) };
		return true;
	}
}

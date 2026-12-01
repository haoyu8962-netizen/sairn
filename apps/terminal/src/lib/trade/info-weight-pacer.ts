import { waitForHistoryRetry } from "@/lib/trade/history-pagination";

/** Per-IP REST weight budget documented by Hyperliquid, shared by every REST request from the browser. */
export const INFO_REST_WEIGHT_LIMIT_PER_MINUTE = 1_200;

/** Weight of an Info request that Hyperliquid's rate-limit page does not list with a different weight. */
export const INFO_REQUEST_BASE_WEIGHT = 20;
const INFO_ITEMS_PER_EXTRA_WEIGHT = 20;
const INFO_WEIGHT_WINDOW_MS = 60_000;

/**
 * Weight of an Info request whose endpoint Hyperliquid charges extra per 20 returned items
 * (`userFillsByTime`, `userTwapSliceFillsByTime` and others). The item share is rounded up because
 * the documentation does not say how a partial group of 20 is counted.
 */
export function getItemWeightedInfoRequestWeight(itemCount: number): number {
	return INFO_REQUEST_BASE_WEIGHT + Math.ceil(Math.max(itemCount, 0) / INFO_ITEMS_PER_EXTRA_WEIGHT);
}

export interface InfoWeightPacer {
	/**
	 * Resolves once another request of `reserve` (the pacer's `reserveWeight` when omitted) fits the sliding
	 * window, and reserves that weight in the same step, so requests that wait at the same time cannot all pass
	 * one check.
	 */
	acquire: (signal: AbortSignal, reserve?: number) => Promise<void>;
	/**
	 * Records the weight a request actually cost: it settles the oldest open reservation, or adds a new record
	 * when none is open. A request cancelled before it was sent records 0 to release its reservation.
	 */
	record: (weight: number) => void;
}

export interface InfoWeightPacerOptions {
	now?: (() => number) | undefined;
	/** Weight assumed for the next request before its response size is known. */
	reserveWeight: number;
	wait?: ((delayMs: number, signal: AbortSignal) => Promise<void>) | undefined;
	/** Most weight the paced requests may record within any window. */
	weightPerWindow: number;
	windowMs?: number | undefined;
}

interface RecordedWeight {
	time: number;
	weight: number;
	reserved: boolean;
}

/**
 * Sliding-window pacer for requests that may run at the same time. A request reserves its weight when it is
 * let through, and the reservation is settled when its response arrives, stamped with that later time, which is
 * never earlier than the server counted the request, so the window errs on the safe side.
 */
export function createInfoWeightPacer(options: InfoWeightPacerOptions): InfoWeightPacer {
	const {
		now = () => performance.now(),
		reserveWeight,
		wait = waitForHistoryRetry,
		weightPerWindow,
		windowMs = INFO_WEIGHT_WINDOW_MS,
	} = options;
	const recorded: RecordedWeight[] = [];

	function getDelayMs(currentTime: number, reserve: number): number {
		while (recorded.length > 0 && (recorded[0]?.time ?? currentTime) + windowMs <= currentTime) recorded.shift();
		let excess = recorded.reduce((sum, entry) => sum + entry.weight, 0) + reserve - weightPerWindow;
		if (excess <= 0) return 0;
		for (const entry of recorded) {
			excess -= entry.weight;
			if (excess <= 0) return entry.time + windowMs - currentTime;
		}
		const newestEntry = recorded.at(-1);
		return newestEntry ? newestEntry.time + windowMs - currentTime : 0;
	}

	async function acquire(signal: AbortSignal, reserve = reserveWeight): Promise<void> {
		for (let delayMs = getDelayMs(now(), reserve); delayMs > 0; delayMs = getDelayMs(now(), reserve)) {
			await wait(delayMs, signal);
		}
		recorded.push({ time: now(), weight: reserve, reserved: true });
	}

	function record(weight: number): void {
		const reservationIndex = recorded.findIndex((entry) => entry.reserved);
		if (reservationIndex >= 0) recorded.splice(reservationIndex, 1);
		if (weight > 0) recorded.push({ time: now(), weight, reserved: false });
	}

	return { acquire, record };
}

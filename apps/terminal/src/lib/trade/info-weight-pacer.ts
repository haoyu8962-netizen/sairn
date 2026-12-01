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

export interface InfoWeightReservation {
	/** Replaces this reservation with the weight its response actually cost, counted from now. */
	settle: (weight: number) => void;
	/** Drops this reservation; for a request cancelled before it was sent. */
	release: () => void;
}

export interface InfoWeightPacer {
	/** Resolves once another request of `reserve` (the pacer's `reserveWeight` when omitted) fits the sliding window. */
	acquire: (signal: AbortSignal, reserve?: number) => Promise<void>;
	/** Records the weight a completed request actually cost. */
	record: (weight: number) => void;
	/**
	 * Like `acquire`, but takes the weight in the same step that lets the request through, so requests waiting
	 * at the same time cannot all pass one check. Only the returned handle settles or releases it. Optional so
	 * that test doubles with `acquire` and `record` alone keep working; the paced requests fall back to those.
	 */
	reserve?: (signal: AbortSignal, reserve?: number) => Promise<InfoWeightReservation>;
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
}

/**
 * Sliding-window pacer. A weight is recorded when its response arrives, which is never earlier than the server
 * counted the request, so the window errs on the safe side; `reserve` also holds the weight while the request
 * is in flight, so requests that run at the same time are counted before any of them returns.
 */
/** The pacer `createInfoWeightPacer` returns: every real pacer can reserve. */
export type ReservingInfoWeightPacer = InfoWeightPacer & Required<Pick<InfoWeightPacer, "reserve">>;

export function createInfoWeightPacer(options: InfoWeightPacerOptions): ReservingInfoWeightPacer {
	const {
		now = () => performance.now(),
		reserveWeight,
		wait = waitForHistoryRetry,
		weightPerWindow,
		windowMs = INFO_WEIGHT_WINDOW_MS,
	} = options;
	const recorded: RecordedWeight[] = [];

	function getDelayMs(currentTime: number, reserve: number): number {
		for (let index = recorded.length - 1; index >= 0; index--) {
			const entry = recorded[index];
			if (entry && entry.time + windowMs <= currentTime) recorded.splice(index, 1);
		}
		recorded.sort((left, right) => left.time - right.time);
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
	}

	function record(weight: number): void {
		recorded.push({ time: now(), weight });
	}

	async function reserve(signal: AbortSignal, weight = reserveWeight): Promise<InfoWeightReservation> {
		for (let delayMs = getDelayMs(now(), weight); delayMs > 0; delayMs = getDelayMs(now(), weight)) {
			await wait(delayMs, signal);
		}
		const entry: RecordedWeight = { time: now(), weight };
		recorded.push(entry);
		let open = true;
		function drop() {
			const index = recorded.indexOf(entry);
			if (index >= 0) recorded.splice(index, 1);
		}
		return {
			settle: (actual) => {
				if (!open) return;
				open = false;
				drop();
				if (actual > 0) record(actual);
			},
			release: () => {
				if (!open) return;
				open = false;
				drop();
			},
		};
	}

	return { acquire, record, reserve };
}

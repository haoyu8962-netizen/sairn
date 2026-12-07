import type { Network } from "@/lib/network";
import {
	createInfoWeightPacer,
	getItemWeightedInfoRequestWeight,
	INFO_REQUEST_BASE_WEIGHT,
	INFO_REST_WEIGHT_LIMIT_PER_MINUTE,
	type InfoWeightPacer,
	type InfoWeightPacerOptions,
} from "@/lib/trade/info-weight-pacer";

/**
 * Share of the per-IP REST budget that the paced history walks of one tab (the funding
 * history window, the funding, fills, TWAP fill and ledger exports) may spend per minute together. Orders,
 * cancels and the legal re-check on the execution path count against the same per-IP budget, so the
 * rest stays with them and the terminal's other reads.
 */
export const HISTORY_WALK_WEIGHT_PER_MINUTE = (INFO_REST_WEIGHT_LIMIT_PER_MINUTE * 3) / 5;
/** Retry delay after a 429 without `Retry-After`, long enough for the per-minute budget to recover. */
export const HISTORY_WALK_RATE_LIMIT_FALLBACK_MS = 60_000;
/** Largest page a paced walk requests (`userFillsByTime`, and the largest observed TWAP slice page). */
const LARGEST_HISTORY_PAGE_ITEMS = 2_000;

const historyWalkPacers = new Map<Network, InfoWeightPacer>();

export function createHistoryWalkPacer(options: Pick<InfoWeightPacerOptions, "now" | "wait"> = {}): InfoWeightPacer {
	return createInfoWeightPacer({
		...options,
		reserveWeight: getItemWeightedInfoRequestWeight(LARGEST_HISTORY_PAGE_ITEMS),
		weightPerWindow: HISTORY_WALK_WEIGHT_PER_MINUTE,
	});
}

/**
 * Returns the history pacer of one request target, the network's API host. It lives as long as the
 * tab, so weight recorded by an earlier walk, whether it finished, failed or was aborted, still counts
 * against the next one, and walks that run at the same time share the per-minute share.
 */
export function getHistoryWalkPacer(network: Network): InfoWeightPacer {
	const existingPacer = historyWalkPacers.get(network);
	if (existingPacer) return existingPacer;
	const pacer = createHistoryWalkPacer();
	historyWalkPacers.set(network, pacer);
	return pacer;
}

export function clearHistoryWalkPacersForTests(): void {
	historyWalkPacers.clear();
}

/**
 * Waits for room for a page of `reserveItems` in `pacer`, then records the attempt: a returned page at
 * its item-weighted cost, any other outcome at the reserve, since the server may have counted it. An
 * attempt cancelled before it was sent releases its reservation and sends nothing.
 */
export function requestPacedItemWeightedPage<T>(
	pacer: InfoWeightPacer,
	reserveItems: number,
	request: (signal: AbortSignal) => Promise<T>,
	signal: AbortSignal,
): Promise<T> {
	return requestPaced(pacer, getItemWeightedInfoRequestWeight(reserveItems), request, signal, (page) =>
		getItemWeightedInfoRequestWeight(Array.isArray(page) ? page.length : 0),
	);
}

/**
 * Waits for room for one request of the base Info weight in `pacer`, then records that weight whatever
 * the outcome. For walks of an endpoint that Hyperliquid does not list as item-weighted
 * (`userNonFundingLedgerUpdates`).
 */
export function requestPacedBaseWeightPage<T>(
	pacer: InfoWeightPacer,
	request: (signal: AbortSignal) => Promise<T>,
	signal: AbortSignal,
): Promise<T> {
	return requestPaced(pacer, INFO_REQUEST_BASE_WEIGHT, request, signal, () => INFO_REQUEST_BASE_WEIGHT);
}

async function requestPaced<T>(
	pacer: InfoWeightPacer,
	reserve: number,
	request: (signal: AbortSignal) => Promise<T>,
	signal: AbortSignal,
	getWeight: (page: T) => number,
): Promise<T> {
	if (!pacer.reserve) {
		await pacer.acquire(signal, reserve);
		let weight = reserve;
		try {
			const page = await request(signal);
			weight = getWeight(page);
			return page;
		} finally {
			pacer.record(weight);
		}
	}
	const reservation = await pacer.reserve(signal, reserve);
	if (signal.aborted) {
		reservation.release();
		throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
	}
	let weight = reserve;
	try {
		const page = await request(signal);
		weight = getWeight(page);
		return page;
	} finally {
		reservation.settle(weight);
	}
}

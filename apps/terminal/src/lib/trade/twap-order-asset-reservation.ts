import {
	TWAP_ACTIVE_RESERVATION_MAX_AGE_MS,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	type TwapIntent,
} from "@/domain/trade/twap";
import {
	clearOrderAssetReservations,
	type OrderAssetLockIdentity,
	type OrderAssetLockLease,
	type OrderAssetReservationIntent,
	releaseOrderAssetReservations,
	reserveOrderAssets,
	runWithOrderAssetLocks,
} from "@/lib/trade/order-asset-lock";

const ACTIVE_TWAP_RESERVATION_PREFIX = "active-twap";

export function getTwapOrderAssetReservationIntent(intent: TwapIntent): OrderAssetReservationIntent {
	return {
		intentKey: [
			"twap",
			intent.assetId,
			intent.coin,
			intent.side,
			intent.size,
			intent.minutes,
			intent.reduceOnly ? "reduce" : "increase",
			intent.randomize ? "random" : "linear",
			intent.stopPx ?? "no-stop",
			intent.trigger ? `${intent.trigger.px}:${intent.trigger.above ? "above" : "below"}` : "no-trigger",
		].join(":"),
		exclusiveAssetLock: false,
		isRiskReducing: intent.reduceOnly,
	};
}

export function getActiveTwapReservationId(twapId: number): string {
	if (!Number.isSafeInteger(twapId) || twapId < 0) throw new Error("Invalid active TWAP ID");
	return `${ACTIVE_TWAP_RESERVATION_PREFIX}:${twapId}`;
}

export function promoteTwapReservationToActive(
	lease: OrderAssetLockLease,
	input: {
		intent: TwapIntent;
		pendingSubmissionId: string;
		twapId: number;
		startedAt: number;
	},
): boolean {
	const now = Date.now();
	const activeSubmissionId = getActiveTwapReservationId(input.twapId);
	const reserved = reserveOrderAssets(lease, {
		...getTwapOrderAssetReservationIntent(input.intent),
		submissionId: activeSubmissionId,
		createdAt: normalizeStartedAt(input.startedAt, now),
		expiresAt: getActiveTwapReservationExpiry(input.startedAt, input.intent.minutes, now),
	});
	if (!reserved) return false;
	clearOrderAssetReservations(lease, input.pendingSubmissionId);
	return true;
}

type ActiveTwap = { twapId: number; startedAt: number };

/**
 * Releases the pending reservation, or promotes it to the active reservation of `active`. Waiting for
 * the asset lock can take as long as another tab holds it, so `confirmActive` is read once the lock is
 * held and before anything is written: it returns the TWAP still running, `null` once it has ended
 * (the pending reservation and the active reservation of `active` or `endedTwapId` are released under
 * that same lock), or `undefined` when nothing can be concluded. Nothing is written, and the call
 * reports failure, when nothing can be concluded or when a TWAP the caller took for ended (no `active`)
 * turns out to be running.
 */
export async function reconcileTwapOrderAssetReservation(input: {
	identity: OrderAssetLockIdentity;
	intent: TwapIntent;
	pendingSubmissionId: string;
	active?: ActiveTwap;
	endedTwapId?: number;
	confirmActive?: () => ActiveTwap | null | undefined;
}): Promise<boolean> {
	const { active, confirmActive } = input;
	if (!active && !confirmActive) {
		return releaseOrderAssetReservations(input.identity, input.pendingSubmissionId);
	}

	try {
		const result = await runWithOrderAssetLocks(input.identity, async (lease) => {
			const current = confirmActive ? confirmActive() : active;
			if (current === undefined) return false;
			if (current === null) {
				const endedTwapId = active?.twapId ?? input.endedTwapId;
				if (endedTwapId !== undefined) clearOrderAssetReservations(lease, getActiveTwapReservationId(endedTwapId));
				clearOrderAssetReservations(lease, input.pendingSubmissionId);
				return true;
			}
			if (!active) return false;
			return promoteTwapReservationToActive(lease, {
				intent: input.intent,
				pendingSubmissionId: input.pendingSubmissionId,
				twapId: current.twapId,
				startedAt: current.startedAt,
			});
		});
		return result.supported && result.value;
	} catch {
		return false;
	}
}

export async function releaseActiveTwapOrderAssetReservation(
	identity: OrderAssetLockIdentity,
	twapId: number,
): Promise<boolean> {
	return releaseOrderAssetReservations(identity, getActiveTwapReservationId(twapId));
}

export function getActiveTwapReservationExpiry(startedAt: number, minutes: number, now: number): number {
	const normalizedStartedAt = normalizeStartedAt(startedAt, now);
	const durationMs =
		Number.isSafeInteger(minutes) && minutes > 0
			? Math.min(minutes * 60_000, TWAP_ACTIVE_RESERVATION_MAX_AGE_MS)
			: TWAP_ACTIVE_RESERVATION_MAX_AGE_MS;
	const estimatedExpiry = normalizedStartedAt + durationMs + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
	const minimumExpiry = now + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
	const maximumExpiry = now + TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
	return Math.min(Math.max(estimatedExpiry, minimumExpiry), maximumExpiry);
}

function normalizeStartedAt(startedAt: number, now: number): number {
	if (!Number.isSafeInteger(startedAt) || startedAt < 0) return now;
	return Math.min(startedAt, now + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);
}

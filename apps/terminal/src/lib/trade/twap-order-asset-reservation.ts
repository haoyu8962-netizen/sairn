import { TWAP_MINUTES_MAX } from "@/config/trade";
import {
	TWAP_ACTIVE_RESERVATION_MAX_AGE_MS,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	type TwapIntent,
} from "@/domain/trade/twap";
import {
	clearOrderAssetReservations,
	extendOrderAssetReservations,
	listOrderAssetReservations,
	type OrderAssetLockIdentity,
	type OrderAssetLockLease,
	type OrderAssetReservationIntent,
	releaseOrderAssetReservations,
	reserveOrderAssets,
} from "@/lib/trade/order-asset-lock";

const ACTIVE_TWAP_RESERVATION_PREFIX = "active-twap";
const NO_TRIGGER_KEY = "no-trigger";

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
			intent.trigger ? `${intent.trigger.px}:${intent.trigger.above ? "above" : "below"}` : NO_TRIGGER_KEY,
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
		// A TWAP with a trigger may not have started yet, so its planned end is unknown.
		expiresAt: getActiveTwapReservationExpiry(
			input.startedAt,
			input.intent.trigger ? TWAP_MINUTES_MAX : input.intent.minutes,
			now,
		),
	});
	if (!reserved) return false;
	clearOrderAssetReservations(lease, input.pendingSubmissionId);
	return true;
}

/**
 * Settles the reservations of one creation under the asset lock the caller already holds, after it
 * re-read the evidence under that lock. A TWAP that has ended (no `activeStartedAt`) releases the
 * pending reservation and the active reservation of its exact id in this same lease, so neither is
 * released before the ending was confirmed; a running TWAP promotes the pending reservation.
 */
export function reconcileTwapOrderAssetReservation(
	lease: OrderAssetLockLease,
	input: {
		intent: TwapIntent;
		pendingSubmissionId: string;
		twapId: number;
		activeStartedAt?: number;
	},
): boolean {
	if (input.activeStartedAt === undefined) {
		clearOrderAssetReservations(lease, input.pendingSubmissionId);
		clearOrderAssetReservations(lease, getActiveTwapReservationId(input.twapId));
		return true;
	}
	return promoteTwapReservationToActive(lease, {
		intent: input.intent,
		pendingSubmissionId: input.pendingSubmissionId,
		twapId: input.twapId,
		startedAt: input.activeStartedAt,
	});
}

export async function releaseActiveTwapOrderAssetReservation(
	identity: OrderAssetLockIdentity,
	twapId: number,
): Promise<boolean> {
	return releaseOrderAssetReservations(identity, getActiveTwapReservationId(twapId));
}

/**
 * Whether an active reservation was written before 2027-01-01, when a TWAP with a trigger was still reserved for its
 * planned running time from its creation. Later ones last the longest running time and the confirmation window, so one
 * correction is enough. While the clock is behind the creation the target would move with it, so that waits.
 */
export function endsBeforeTriggerTwapMay(reservation: {
	intentKey: string;
	createdAt: number;
	expiresAt: number;
}): boolean {
	return (
		reservation.intentKey.startsWith("twap:") &&
		!reservation.intentKey.endsWith(`:${NO_TRIGGER_KEY}`) &&
		reservation.createdAt <= Date.now() &&
		reservation.expiresAt - reservation.createdAt <
			TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS
	);
}

/** Gives such a reservation the expiry a new one gets, counted from its own creation however late it is corrected. */
export function extendTriggerTwapReservation(lease: OrderAssetLockLease, twapId: number): void {
	extendOrderAssetReservations(lease, getActiveTwapReservationId(twapId), (reservation) =>
		endsBeforeTriggerTwapMay(reservation)
			? reservation.createdAt + TWAP_ACTIVE_RESERVATION_MAX_AGE_MS + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS
			: reservation.expiresAt,
	);
}

export function listActiveTwapReservations(
	identity: Omit<OrderAssetLockIdentity, "assetIds">,
): { assetId: number; twapId: number; intentKey: string; createdAt: number; expiresAt: number }[] {
	const prefix = `${ACTIVE_TWAP_RESERVATION_PREFIX}:`;
	return listOrderAssetReservations(identity)
		.filter(({ submissionId }) => submissionId.startsWith(prefix))
		.map(({ assetId, submissionId, intentKey, createdAt, expiresAt }) => ({
			assetId,
			twapId: Number(submissionId.slice(prefix.length)),
			intentKey,
			createdAt,
			expiresAt,
		}));
}

/** A running TWAP blocks any order that adds risk, and a risk-reducing one only when it repeats the same request. */
export function isReservedByActiveTwap(identity: OrderAssetLockIdentity, reducingIntentKey?: string): boolean {
	return listActiveTwapReservations(identity).some(
		({ assetId, intentKey }) =>
			identity.assetIds.includes(assetId) && (reducingIntentKey === undefined || intentKey === reducingIntentKey),
	);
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

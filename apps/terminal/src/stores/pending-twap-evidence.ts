import { STORAGE_KEYS } from "@/config/app";
import { TWAP_RECONCILIATION_MAX_AGE_MS } from "@/domain/trade/twap";
import { z } from "@/lib/zod";
import type { PendingTwapSubmission } from "./use-pending-twap-store";

export type PendingTwapStorage = Pick<Storage, "getItem" | "key" | "length" | "removeItem" | "setItem">;

// Older tabs round-trip only the fields in their schema. They see the pending fact with both
// baselines disabled; reconciliation evidence lives in keys their reader never touches.
export const TWAP_EVIDENCE_PREFIX = `${STORAGE_KEYS.PENDING_TWAPS}:evidence-v1:`;
export const TWAP_SUBMISSION_V2_PREFIX = "pending-twap-v2-";

const evidenceSchema = z.looseObject({
	activeReady: z.boolean(),
	historyReady: z.boolean(),
	twapId: z.number().int().nonnegative().optional(),
	recordedAt: z.number().int().nonnegative().optional(),
});

type TwapEvidence = z.infer<typeof evidenceSchema>;

function scope(submission: PendingTwapSubmission): string {
	return `${TWAP_EVIDENCE_PREFIX}${submission.env}:${submission.user.toLowerCase()}:`;
}

function keyOf(submission: PendingTwapSubmission): string {
	return `${scope(submission)}${encodeURIComponent(submission.id)}:${submission.createdAt}`;
}

function parseEvidence(raw: string): TwapEvidence | undefined {
	try {
		return evidenceSchema.safeParse(JSON.parse(raw)).data;
	} catch {
		return undefined;
	}
}

export function withoutTwapBaselineMatching(submission: PendingTwapSubmission): PendingTwapSubmission {
	return {
		...submission,
		activeBaseline: { ...submission.activeBaseline, ready: false },
		historyBaseline: { ...submission.historyBaseline, ready: false },
	};
}

// The old schema round-trips this list even when it strips twapId. In v2, ordinary baselines
// are sets; a repeated leading ID in the disabled active baseline is reserved for a binding.
export function toCompatibleTwapRecord(
	submission: PendingTwapSubmission,
	evidenceSaved: boolean,
): PendingTwapSubmission {
	const record = withoutTwapBaselineMatching(submission);
	if (!submission.id.startsWith(TWAP_SUBMISSION_V2_PREFIX)) return record;
	const knownIds = [...new Set(submission.activeBaseline.knownIds)];
	if (!evidenceSaved && submission.twapId !== undefined) knownIds.unshift(submission.twapId, submission.twapId);
	return { ...record, activeBaseline: { ready: false, knownIds } };
}

function readCompatibleTwapRecord(record: PendingTwapSubmission): PendingTwapSubmission {
	if (!record.id.startsWith(TWAP_SUBMISSION_V2_PREFIX) || record.activeBaseline.ready || record.historyBaseline.ready)
		return record;
	const ids = record.activeBaseline.knownIds;
	const twapId = ids[0];
	if (twapId === undefined || twapId !== ids[1]) return record;
	return { ...record, twapId, activeBaseline: { ready: false, knownIds: ids.slice(2) } };
}

export function readTwapEvidence(
	storage: PendingTwapStorage,
	record: PendingTwapSubmission,
	requireReadable: boolean,
): PendingTwapSubmission {
	const submission = readCompatibleTwapRecord(record);
	let raw: string | null | undefined;
	try {
		raw = storage.getItem(keyOf(submission));
	} catch (error) {
		if (requireReadable) throw error;
		// A read failure cannot supply a baseline for matching by intent.
	}
	const evidence = raw ? parseEvidence(raw) : undefined;
	const ids = new Set([record.twapId, submission.twapId, evidence?.twapId].filter((id) => id !== undefined));
	if (ids.size > 1) {
		return withoutTwapBaselineMatching({ ...submission, twapId: undefined, conflictingTwapIds: [...ids] });
	}
	if (raw === null) return submission;
	if (!evidence) {
		if (requireReadable) throw new Error("Invalid pending TWAP evidence");
		return withoutTwapBaselineMatching(submission);
	}
	return {
		...submission,
		...(evidence.twapId !== undefined && { twapId: evidence.twapId }),
		activeBaseline: { ...submission.activeBaseline, ready: evidence.activeReady },
		historyBaseline: { ...submission.historyBaseline, ready: evidence.historyReady },
	};
}

export function writeTwapEvidence(storage: PendingTwapStorage, submission: PendingTwapSubmission): boolean {
	try {
		const key = keyOf(submission);
		const raw = storage.getItem(key);
		const previous = raw === null ? undefined : parseEvidence(raw);
		if (raw !== null && !previous) return false;
		const next: TwapEvidence = {
			...previous,
			activeReady: submission.activeBaseline.ready,
			historyReady: submission.historyBaseline.ready,
		};
		if (submission.twapId !== undefined) {
			if (previous?.twapId !== undefined && previous.twapId !== submission.twapId) return false;
			next.twapId = submission.twapId;
			next.recordedAt ??= Date.now();
		}
		const serialized = JSON.stringify(next);
		storage.setItem(key, serialized);
		return storage.getItem(key) === serialized;
	} catch {
		return false;
	}
}

export type TwapIdClaim = "available" | "owned" | "conflict" | "unavailable";

function readClaimEvidence(storage: PendingTwapStorage, key: string): TwapEvidence | undefined {
	try {
		return parseEvidence(storage.getItem(key) ?? "");
	} catch {
		return undefined;
	}
}

/** A removed pending record can still own an ID. Unreadable evidence cannot hide a proven conflict. */
export function readTwapIdClaim(
	storage: PendingTwapStorage | null,
	submission: PendingTwapSubmission,
	twapId: number,
): TwapIdClaim {
	if (!storage || !Number.isSafeInteger(twapId) || twapId < 0) return "unavailable";
	try {
		const prefix = scope(submission);
		const ownKey = keyOf(submission);
		let owned = false;
		let unreadable = false;
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index);
			if (!key?.startsWith(prefix)) continue;
			const evidence = readClaimEvidence(storage, key);
			if (!evidence) {
				unreadable = true;
				continue;
			}
			if (evidence.twapId === undefined) continue;
			if (key === ownKey) {
				if (evidence.twapId !== twapId) return "conflict";
				owned = true;
			} else if (evidence.twapId === twapId) {
				return "conflict";
			}
		}
		if (unreadable) return "unavailable";
		return owned ? "owned" : "available";
	} catch {
		return "unavailable";
	}
}

/** A pending submission must retain its ambiguity marker. Once its main key is gone, only an ID claim is needed. */
export function forgetUnboundTwapEvidence(
	storage: PendingTwapStorage | null,
	submission: PendingTwapSubmission,
	removedSubmissionKey?: string,
): void {
	try {
		if (removedSubmissionKey !== undefined && storage?.getItem(removedSubmissionKey) !== null) return;
		const key = keyOf(submission);
		const raw = storage?.getItem(key);
		const evidence = raw ? parseEvidence(raw) : undefined;
		if (
			evidence &&
			evidence.twapId === undefined &&
			(removedSubmissionKey !== undefined || evidence.activeReady || evidence.historyReady)
		)
			storage?.removeItem(key);
	} catch {
		// Keep any evidence whose scope or binding could not be checked.
	}
}

export function pruneTwapEvidence(storage: PendingTwapStorage | null, now: number): void {
	if (!storage) return;
	try {
		for (let index = storage.length - 1; index >= 0; index -= 1) {
			const key = storage.key(index);
			if (!key?.startsWith(TWAP_EVIDENCE_PREFIX)) continue;
			const createdAt = Number(key.slice(key.lastIndexOf(":") + 1));
			if (now - createdAt < TWAP_RECONCILIATION_MAX_AGE_MS) continue;
			const evidence = parseEvidence(storage.getItem(key) ?? "");
			if (now - (evidence?.recordedAt ?? createdAt) >= TWAP_RECONCILIATION_MAX_AGE_MS) storage.removeItem(key);
		}
	} catch {
		// Retain the evidence until the next cleanup.
	}
}

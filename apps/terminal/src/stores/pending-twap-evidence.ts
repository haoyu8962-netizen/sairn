import { STORAGE_KEYS } from "@/config/app";
import { TWAP_RECONCILIATION_MAX_AGE_MS } from "@/domain/trade/twap";
import { z } from "@/lib/zod";
import type { PendingTwapSubmission } from "./use-pending-twap-store";

export type PendingTwapStorage = Pick<Storage, "getItem" | "key" | "length" | "removeItem" | "setItem">;

// Older tabs round-trip only the fields in their schema. They see the pending fact with both
// baselines disabled; reconciliation evidence lives in keys their reader never touches.
export const TWAP_EVIDENCE_PREFIX = `${STORAGE_KEYS.PENDING_TWAPS}:evidence-v1:`;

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

export function readTwapEvidence(
	storage: PendingTwapStorage,
	submission: PendingTwapSubmission,
): PendingTwapSubmission {
	try {
		const raw = storage.getItem(keyOf(submission));
		if (raw === null) return submission;
		const evidence = parseEvidence(raw);
		if (!evidence) return withoutTwapBaselineMatching(submission);
		return {
			...submission,
			...(evidence.twapId !== undefined && { twapId: evidence.twapId }),
			activeBaseline: { ...submission.activeBaseline, ready: evidence.activeReady },
			historyBaseline: { ...submission.historyBaseline, ready: evidence.historyReady },
		};
	} catch {
		return withoutTwapBaselineMatching(submission);
	}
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

/** Called under the asset lock before binding an ID. A removed pending record can still own the ID. */
export function canUseTwapId(
	storage: PendingTwapStorage | null,
	submission: PendingTwapSubmission,
	twapId: number,
): boolean {
	if (!storage || !Number.isSafeInteger(twapId) || twapId < 0) return false;
	try {
		const prefix = scope(submission);
		const ownKey = keyOf(submission);
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index);
			if (!key?.startsWith(prefix)) continue;
			const evidence = parseEvidence(storage.getItem(key) ?? "");
			if (!evidence) return false;
			if (evidence.twapId === undefined) continue;
			if (key === ownKey && evidence.twapId !== twapId) return false;
			if (key !== ownKey && evidence.twapId === twapId) return false;
		}
		return true;
	} catch {
		return false;
	}
}

/** The compatibility record already forbids guessing; removing unbound evidence preserves that on reload. */
export function forgetUnboundTwapEvidence(storage: PendingTwapStorage | null, submission: PendingTwapSubmission): void {
	try {
		const key = keyOf(submission);
		const raw = storage?.getItem(key);
		const evidence = raw ? parseEvidence(raw) : undefined;
		if (evidence && evidence.twapId === undefined) storage?.removeItem(key);
	} catch {
		// The submitting tab also retains the ID in memory while storage is inaccessible.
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

import { create } from "zustand";
import { STORAGE_KEYS } from "@/config/app";
import {
	matchesTwapIntent,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	TWAP_RECONCILIATION_MAX_AGE_MS,
	type TwapIntent,
} from "@/domain/trade/twap";
import {
	type PendingSubmissionIdentity,
	type PendingSubmissionSharing,
	shareSubmissionsBetweenTabs,
} from "@/lib/trade/pending-submission-tab-ownership";
import { z } from "@/lib/zod";
import {
	forgetUnboundTwapEvidence,
	type PendingTwapStorage,
	pruneTwapEvidence,
	readTwapEvidence,
	readTwapIdClaim,
	TWAP_EVIDENCE_PREFIX,
	TWAP_SUBMISSION_V2_PREFIX,
	toCompatibleTwapRecord,
	withoutTwapBaselineMatching,
	writeTwapEvidence,
} from "./pending-twap-evidence";

const baselineSchema = z.object({
	ready: z.boolean(),
	knownIds: z.array(z.number().int().nonnegative()),
});

const pendingTwapSubmissionSchema = z.object({
	id: z.string(),
	env: z.enum(["Mainnet", "Testnet"]),
	user: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
	queueId: z.string().optional(),
	createdAt: z.number().int().nonnegative(),
	unconfirmedAt: z.number().int().nonnegative().optional(),
	intent: z.object({
		assetId: z.number().int().nonnegative(),
		coin: z.string().min(1),
		side: z.enum(["B", "A"]),
		size: z.string(),
		minutes: z.number().int().positive(),
		reduceOnly: z.boolean(),
		randomize: z.boolean(),
		stopPx: z.string().nullable().optional(),
		trigger: z.object({ px: z.string(), above: z.boolean() }).nullable().optional(),
	}),
	activeBaseline: baselineSchema,
	historyBaseline: baselineSchema,
});

const legacyPendingTwapStoreSchema = z.object({
	state: z.object({ submissions: z.array(pendingTwapSubmissionSchema) }),
});
const PENDING_TWAP_SUBMISSION_STORAGE_PREFIX = `${STORAGE_KEYS.PENDING_TWAPS}:submission:`;

interface TwapBaseline {
	ready: boolean;
	knownIds: number[];
}

export interface PendingTwapSubmission {
	id: string;
	env: "Mainnet" | "Testnet";
	user: `0x${string}`;
	queueId?: string;
	createdAt: number;
	unconfirmedAt?: number;
	twapId?: number;
	readonly conflictingTwapIds?: readonly number[];
	intent: TwapIntent;
	activeBaseline: TwapBaseline;
	historyBaseline: TwapBaseline;
}

interface AddPendingTwapInput
	extends Omit<PendingTwapSubmission, "id" | "createdAt" | "user" | "twapId" | "conflictingTwapIds"> {
	user: `0x${string}`;
}

export type PersistedPendingTwapAssetState = "clear" | "pending" | "unavailable";

export class PendingTwapPersistenceError extends Error {
	constructor() {
		super("Pending TWAP could not be persisted safely");
		this.name = "PendingTwapPersistenceError";
	}
}

interface PendingTwapStore {
	submissions: PendingTwapSubmission[];
	activeSubmissionIds: Set<string>;
	actions: {
		add: (input: AddPendingTwapInput) => PendingTwapSubmission;
		/** A missing row is undefined. A strict storage read that could not complete is null. */
		readSubmission: (id: string) => PendingTwapSubmission | null | undefined;
		canUseTwapId: (submission: PendingTwapSubmission, twapId: number) => boolean | null;
		recordTwapId: (id: string, twapId: number, source?: "snapshot" | "sdk") => boolean;
		disableIntentMatching: (id: string) => void;
		markActive: (id: string) => void;
		/** The owner and network this tab can reconcile now, or null while it cannot reconcile any. */
		serve: (identity: PendingSubmissionIdentity | null) => void;
		/** Whether this tab still reconciles the submission: an asynchronous step checks it before writing. */
		owns: (id: string) => boolean;
		/** Submissions that left the store while another tab reconciled them, each reported once. */
		takeRemovedElsewhere: () => string[];
		clearActive: (id: string) => void;
		remove: (id: string) => void;
		resolve: (id: string) => PendingTwapSubmission | null;
		markUnconfirmed: (id: string, markedAt: number) => PendingTwapSubmission | null;
		retryUnconfirmedWrites: (now: number) => number | undefined;
		prune: (now: number) => void;
	};
}

function createSubmissionId(): string {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
		return `${TWAP_SUBMISSION_V2_PREFIX}${crypto.randomUUID()}`;
	return `${TWAP_SUBMISSION_V2_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getBrowserPendingTwapStorage(): PendingTwapStorage | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function getSubmissionStorageKey(submission: Pick<PendingTwapSubmission, "env" | "id" | "user">): string {
	return `${PENDING_TWAP_SUBMISSION_STORAGE_PREFIX}${submission.env}:${submission.user.toLowerCase()}:${encodeURIComponent(submission.id)}`;
}

function getPendingTwapStorageKeys(storage: PendingTwapStorage): string[] | null {
	try {
		const keys: string[] = [];
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index);
			if (key?.startsWith(PENDING_TWAP_SUBMISSION_STORAGE_PREFIX)) keys.push(key);
		}
		return keys;
	} catch {
		return null;
	}
}

function readPersistedPendingTwaps(
	storage: PendingTwapStorage | null,
	failClosedOnInvalidRecord = false,
	requiredEvidenceId?: string,
): PendingTwapSubmission[] | null {
	if (!storage) return null;
	const keys = getPendingTwapStorageKeys(storage);
	if (!keys) return null;

	try {
		const submissions: PendingTwapSubmission[] = [];
		for (const key of keys) {
			const serialized = storage.getItem(key);
			if (!serialized) continue;

			try {
				const raw = JSON.parse(serialized);
				const parsed = pendingTwapSubmissionSchema.safeParse(raw);
				if (!parsed.success) {
					if (failClosedOnInvalidRecord) return null;
					storage.removeItem(key);
					continue;
				}
				const submission = {
					...parsed.data,
					user: parsed.data.user.toLowerCase() as `0x${string}`,
				} as PendingTwapSubmission;
				if (Number.isSafeInteger(raw.twapId) && raw.twapId >= 0) submission.twapId = raw.twapId;
				submissions.push(readTwapEvidence(storage, submission, submission.id === requiredEvidenceId));
			} catch {
				if (failClosedOnInvalidRecord) return null;
				storage.removeItem(key);
			}
		}
		submissions.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
		return submissions;
	} catch {
		return null;
	}
}

function writePersistedPendingTwap(
	storage: PendingTwapStorage | null,
	submission: PendingTwapSubmission,
	update?: Partial<PendingTwapSubmission>,
): boolean {
	if (!storage) return false;
	try {
		const key = getSubmissionStorageKey(submission);
		const raw = storage.getItem(key);
		if (raw === null && update !== undefined) return false;
		const previous = JSON.parse(raw ?? "{}");
		const serialized = JSON.stringify({ ...previous, ...(update ?? submission) });
		storage.setItem(key, serialized);
		return storage.getItem(key) === serialized;
	} catch {
		return false;
	}
}

function storeTwapEvidence(storage: PendingTwapStorage | null, submission: PendingTwapSubmission): boolean {
	if (!storage || submission.conflictingTwapIds) return false;
	const savedEvidence = writeTwapEvidence(storage, submission);
	const savedPending = writePersistedPendingTwap(
		storage,
		submission,
		toCompatibleTwapRecord(submission, savedEvidence),
	);
	return savedPending && savedEvidence;
}

function overlappingUnknownSubmissions(
	submission: PendingTwapSubmission,
	submissions: PendingTwapSubmission[],
	now: number,
): PendingTwapSubmission[] {
	if (submission.twapId !== undefined) return [];
	const state = { ...submission.intent, sz: submission.intent.size };
	return submissions.filter(
		(other) =>
			other.id !== submission.id &&
			other.twapId === undefined &&
			other.env === submission.env &&
			other.user === submission.user &&
			now - other.createdAt < TWAP_RECONCILIATION_MAX_AGE_MS &&
			matchesTwapIntent(other.intent, state),
	);
}

function deleteSettledTwap(storage: PendingTwapStorage | null, submission: PendingTwapSubmission): boolean {
	if (!storage) return false;
	const key = getSubmissionStorageKey(submission);
	try {
		if (storage.getItem(key) === null) return false;
		storage.removeItem(key);
		return storage.getItem(key) === null;
	} catch {
		return false;
	}
}

function removePersistedPendingTwap(storage: PendingTwapStorage | null, id: string): void {
	if (!storage) return;
	const keys = getPendingTwapStorageKeys(storage);
	if (!keys) return;
	const encodedId = encodeURIComponent(id);
	try {
		for (const key of keys) {
			if (key.endsWith(`:${encodedId}`)) storage.removeItem(key);
		}
	} catch {
		// Keep the in-memory state usable when persistence becomes unavailable.
	}
}

function mergeMutationWithPersistedSnapshot(
	readCurrent: () => PendingTwapSubmission[] | null,
	fallback: PendingTwapSubmission[],
	upserts: readonly PendingTwapSubmission[] = [],
	removedIds: ReadonlySet<string> = new Set(),
): PendingTwapSubmission[] {
	const persisted = readCurrent();
	if (!persisted) return fallback;

	const merged = new Map(
		persisted.filter((submission) => !removedIds.has(submission.id)).map((submission) => [submission.id, submission]),
	);
	for (const submission of upserts) merged.set(submission.id, submission);
	return Array.from(merged.values()).sort(
		(left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id),
	);
}

function arePendingTwapSnapshotsEqual(
	left: readonly PendingTwapSubmission[],
	right: readonly PendingTwapSubmission[],
): boolean {
	if (left === right) return true;
	if (left.length !== right.length) return false;
	return left.every((submission, index) => JSON.stringify(submission) === JSON.stringify(right[index]));
}

function migrateLegacyPendingTwaps(storage: PendingTwapStorage | null): void {
	if (!storage) return;
	try {
		const serialized = storage.getItem(STORAGE_KEYS.PENDING_TWAPS);
		if (!serialized) return;
		let json: unknown;
		try {
			json = JSON.parse(serialized);
		} catch {
			storage.removeItem(STORAGE_KEYS.PENDING_TWAPS);
			return;
		}
		const parsed = legacyPendingTwapStoreSchema.safeParse(json);
		if (!parsed.success) {
			storage.removeItem(STORAGE_KEYS.PENDING_TWAPS);
			return;
		}

		const persisted = readPersistedPendingTwaps(storage);
		if (!persisted) return;
		const existingIds = new Set(persisted.map((submission) => submission.id));
		for (const entry of parsed.data.state.submissions) {
			if (existingIds.has(entry.id)) continue;
			const migrated = writePersistedPendingTwap(storage, {
				...entry,
				user: entry.user.toLowerCase() as `0x${string}`,
			} as PendingTwapSubmission);
			if (!migrated) return;
		}
		storage.removeItem(STORAGE_KEYS.PENDING_TWAPS);
	} catch {
		// Leave the legacy value intact so a future session can retry migration.
	}
}

/** Creates an isolated store instance; separate instances model independent browser tabs sharing one Storage. */
export function createPendingTwapStore(storage: PendingTwapStorage | null = getBrowserPendingTwapStorage()) {
	migrateLegacyPendingTwaps(storage);
	const submittedHere = new Set<string>();
	const sending = new Set<string>();
	const unpersistedEvidence = new Map<string, PendingTwapSubmission>();
	const timeoutWrites = new Map<string, { markedAt: number; retryAt: number; delay: number }>();
	function withLocalEvidence(submission: PendingTwapSubmission): PendingTwapSubmission {
		const local = unpersistedEvidence.get(submission.id);
		if (!local || submission.conflictingTwapIds) return submission;
		if (local.twapId === undefined) return withoutTwapBaselineMatching(submission);
		if (submission.twapId !== undefined && local.twapId !== submission.twapId) {
			return withoutTwapBaselineMatching({
				...submission,
				twapId: undefined,
				conflictingTwapIds: [submission.twapId, local.twapId],
			});
		}
		return { ...submission, twapId: local.twapId };
	}
	function readCurrent(strict = false, requiredEvidenceId?: string): PendingTwapSubmission[] | null {
		const current = readPersistedPendingTwaps(storage, strict, requiredEvidenceId);
		if (!current || (!timeoutWrites.size && !unpersistedEvidence.size)) return current;
		return current.map((persisted) => {
			const entry = withLocalEvidence(persisted);
			const local = timeoutWrites.get(entry.id);
			if (local && entry.unconfirmedAt === undefined) return { ...entry, unconfirmedAt: local.markedAt };
			return entry;
		});
	}
	function hasPendingIdConflict(
		submission: PendingTwapSubmission,
		twapId: number,
		persisted: PendingTwapSubmission[],
	): boolean {
		if (submission.conflictingTwapIds || (submission.twapId !== undefined && submission.twapId !== twapId)) return true;
		for (const pending of [...persisted, ...unpersistedEvidence.values()]) {
			if (pending.env !== submission.env || pending.user !== submission.user) continue;
			if (pending.conflictingTwapIds && (pending.id === submission.id || pending.conflictingTwapIds.includes(twapId)))
				return true;
			if (pending.twapId === undefined) continue;
			if (pending.id === submission.id && pending.twapId !== twapId) return true;
			if (pending.id !== submission.id && pending.twapId === twapId) return true;
		}
		return false;
	}
	const store = create<PendingTwapStore>()((set) => ({
		submissions: readCurrent() ?? [],
		activeSubmissionIds: new Set(),
		actions: {
			add: (input) => {
				const now = Date.now();
				let submission: PendingTwapSubmission = {
					...input,
					id: createSubmissionId(),
					user: input.user.toLowerCase() as `0x${string}`,
					createdAt: now,
				};
				sharing.claim(submission.id);
				set(() => {
					const current = readCurrent();
					if (!current) throw new PendingTwapPersistenceError();
					const currentIds = new Set(current.map((entry) => entry.id));
					for (const id of submittedHere) if (!currentIds.has(id)) submittedHere.delete(id);
					const overlaps = overlappingUnknownSubmissions(submission, current, now);
					for (const other of overlaps) {
						if (other.conflictingTwapIds) continue;
						if (!storeTwapEvidence(storage, withoutTwapBaselineMatching(other)))
							throw new PendingTwapPersistenceError();
					}
					if (overlaps.length > 0) submission = withoutTwapBaselineMatching(submission);
					// Write the evidence first. If the pending fact cannot be written, nothing is submitted.
					if (
						!storage ||
						!writeTwapEvidence(storage, submission) ||
						!writePersistedPendingTwap(storage, toCompatibleTwapRecord(submission, true))
					) {
						forgetUnboundTwapEvidence(storage, submission, getSubmissionStorageKey(submission));
						throw new PendingTwapPersistenceError();
					}
					pruneTwapEvidence(storage, now);
					submittedHere.add(submission.id);
					const expiredIds = new Set(
						current.filter((entry) => now - entry.createdAt >= TWAP_RECONCILIATION_MAX_AGE_MS).map((entry) => entry.id),
					);
					for (const id of expiredIds) removePersistedPendingTwap(storage, id);
					const fallback = [...current.filter((entry) => !expiredIds.has(entry.id)), submission];
					return {
						submissions: mergeMutationWithPersistedSnapshot(readCurrent, fallback, [submission], expiredIds),
					};
				});
				return submission;
			},
			readSubmission: (id) => {
				const current = readCurrent(true, id);
				if (!current) return null;
				const submission = current.find((entry) => entry.id === id);
				if (!submission) return undefined;
				if (submission.conflictingTwapIds || unpersistedEvidence.has(id)) return submission;
				const overlaps = overlappingUnknownSubmissions(submission, current, Date.now());
				if (overlaps.length === 0) return submission;
				for (const entry of [submission, ...overlaps]) {
					if (entry.activeBaseline.ready || entry.historyBaseline.ready) {
						storeTwapEvidence(storage, withoutTwapBaselineMatching(entry));
					}
				}
				return withoutTwapBaselineMatching(submission);
			},
			canUseTwapId: (submission, twapId) => {
				if (submission.twapId === undefined && !submittedHere.has(submission.id)) return false;
				const persisted = readCurrent(true);
				if (!persisted) return null;
				if (hasPendingIdConflict(submission, twapId, persisted)) return false;
				const claim = readTwapIdClaim(storage, submission, twapId);
				if (claim === "unavailable") return null;
				return claim !== "conflict";
			},
			recordTwapId: (id, twapId, source = "snapshot") => {
				const persisted = readCurrent(true);
				const submission = (persisted ?? store.getState().submissions).find((entry) => entry.id === id);
				if (!submission || !Number.isSafeInteger(twapId) || twapId < 0) return false;
				const claim = readTwapIdClaim(storage, submission, twapId);
				if (claim === "conflict" || hasPendingIdConflict(submission, twapId, persisted ?? [])) {
					if (source === "sdk" && submission.twapId === undefined) store.getState().actions.disableIntentMatching(id);
					return false;
				}
				const bound = { ...submission, twapId };
				if (!persisted || claim === "unavailable") {
					if (source !== "sdk") return false;
					// Keep the direct response on the pending fact until ownership can be verified.
					if (persisted) writePersistedPendingTwap(storage, submission, toCompatibleTwapRecord(bound, false));
				} else if (storeTwapEvidence(storage, bound)) {
					unpersistedEvidence.delete(id);
					const current = readCurrent();
					if (current && !arePendingTwapSnapshotsEqual(store.getState().submissions, current))
						set({ submissions: current });
					return true;
				} else {
					forgetUnboundTwapEvidence(storage, submission);
				}
				unpersistedEvidence.set(id, bound);
				if (!store.getState().submissions.some((entry) => entry.id === id && entry.twapId === twapId)) {
					set((state) => ({ submissions: state.submissions.map((entry) => (entry.id === id ? bound : entry)) }));
				}
				return false;
			},
			disableIntentMatching: (id) => {
				submittedHere.delete(id);
				const current = readCurrent(true, id);
				const submission = current?.find((entry) => entry.id === id);
				if (!submission || (!submission.activeBaseline.ready && !submission.historyBaseline.ready)) return;
				const disabled = withoutTwapBaselineMatching(submission);
				if (!storeTwapEvidence(storage, disabled)) {
					if (!unpersistedEvidence.has(id)) unpersistedEvidence.set(id, disabled);
					forgetUnboundTwapEvidence(storage, submission);
				}
				set((state) => ({ submissions: state.submissions.map((entry) => (entry.id === id ? disabled : entry)) }));
			},
			serve: (identity) => {
				for (const submission of store.getState().submissions) {
					if (submission.env !== identity?.env || submission.user !== identity.user) {
						submittedHere.delete(submission.id);
					}
				}
				sharing.serve(identity);
			},
			owns: (id) => sharing.owns(id),
			takeRemovedElsewhere: () => sharing.takeRemovedElsewhere(),
			markActive: (id) => {
				sending.add(id);
				set((state) => ({ activeSubmissionIds: new Set(state.activeSubmissionIds).add(id) }));
			},
			clearActive: (id) => {
				if (!sending.delete(id)) return;
				set((state) => {
					if (!state.activeSubmissionIds.has(id)) return state;
					if (state.submissions.some((submission) => submission.id === id) && !sharing.owns(id)) return state;
					const activeSubmissionIds = new Set(state.activeSubmissionIds);
					activeSubmissionIds.delete(id);
					return { activeSubmissionIds };
				});
			},
			remove: (id) => {
				set((state) => {
					const current = readCurrent() ?? state.submissions;
					const submissions = current.filter((submission) => submission.id !== id);
					const wasActive = state.activeSubmissionIds.has(id);
					if (submissions.length === current.length && !wasActive) {
						return arePendingTwapSnapshotsEqual(state.submissions, current) ? state : { submissions: current };
					}
					removePersistedPendingTwap(storage, id);
					const removed = current.find((entry) => entry.id === id);
					if (removed) forgetUnboundTwapEvidence(storage, removed, getSubmissionStorageKey(removed));
					const activeSubmissionIds = new Set(state.activeSubmissionIds);
					activeSubmissionIds.delete(id);
					return {
						submissions: mergeMutationWithPersistedSnapshot(readCurrent, submissions, [], new Set([id])),
						activeSubmissionIds,
					};
				});
			},
			resolve: (id) => {
				let completed: PendingTwapSubmission | null = null;
				set((state) => {
					const current = readCurrent(true, id);
					if (!current) return state;
					const submission = current.find((entry) => entry.id === id);
					const boundId = submission?.twapId;
					if (
						!submission ||
						boundId === undefined ||
						hasPendingIdConflict(submission, boundId, current) ||
						readTwapIdClaim(storage, submission, boundId) !== "owned"
					) {
						return arePendingTwapSnapshotsEqual(state.submissions, current) ? state : { submissions: current };
					}
					if (!deleteSettledTwap(storage, submission)) return state;
					completed = submission;
					const submissions = current.filter((submission) => submission.id !== id);
					const activeSubmissionIds = new Set(state.activeSubmissionIds);
					activeSubmissionIds.delete(id);
					return {
						submissions: mergeMutationWithPersistedSnapshot(readCurrent, submissions, [], new Set([id])),
						activeSubmissionIds,
					};
				});
				return completed;
			},
			markUnconfirmed: (id, markedAt) => {
				let marked: PendingTwapSubmission | null = null;
				set((state) => {
					const current = readCurrent() ?? state.submissions;
					const submission = current.find((entry) => entry.id === id);
					if (!submission || submission.unconfirmedAt !== undefined) {
						return arePendingTwapSnapshotsEqual(state.submissions, current) ? state : { submissions: current };
					}
					const next = { ...submission, unconfirmedAt: markedAt };
					marked = next;
					if (!writePersistedPendingTwap(storage, submission, { unconfirmedAt: markedAt })) {
						timeoutWrites.set(id, { markedAt, retryAt: Date.now() + 1_000, delay: 1_000 });
					}
					const submissions = current.map((entry) => (entry.id === id ? next : entry));
					return {
						submissions: mergeMutationWithPersistedSnapshot(readCurrent, submissions, [next]),
					};
				});
				return marked;
			},
			retryUnconfirmedWrites: (now) => {
				let next = Number.POSITIVE_INFINITY;
				for (const [id, write] of timeoutWrites) {
					if (!sharing.owns(id)) continue;
					if (write.retryAt <= now) {
						const current = readPersistedPendingTwaps(storage, true);
						const entry = current?.find((submission) => submission.id === id);
						if (
							current &&
							(!entry ||
								entry.unconfirmedAt !== undefined ||
								writePersistedPendingTwap(storage, entry, { unconfirmedAt: write.markedAt }))
						) {
							timeoutWrites.delete(id);
							continue;
						}
						write.delay = Math.min(write.delay * 2, 30_000);
						write.retryAt = now + write.delay;
					}
					next = Math.min(next, write.retryAt);
				}
				return Number.isFinite(next) ? next : undefined;
			},
			prune: (now) => {
				pruneTwapEvidence(storage, now);
				for (const id of timeoutWrites.keys()) {
					if (
						!store
							.getState()
							.submissions.some((entry) => entry.id === id && now - entry.createdAt < TWAP_RECONCILIATION_MAX_AGE_MS)
					) {
						timeoutWrites.delete(id);
					}
				}
				for (const [id, submission] of unpersistedEvidence) {
					if (now - submission.createdAt >= TWAP_RECONCILIATION_MAX_AGE_MS) unpersistedEvidence.delete(id);
				}
				set((state) => {
					const current = readCurrent() ?? state.submissions;
					const submissions = current.filter(
						(submission) => now - submission.createdAt < TWAP_RECONCILIATION_MAX_AGE_MS,
					);
					if (submissions.length === current.length) {
						return arePendingTwapSnapshotsEqual(state.submissions, submissions) ? state : { submissions };
					}
					const removedIds = new Set(
						current.filter((submission) => !submissions.includes(submission)).map((submission) => submission.id),
					);
					for (const id of removedIds) removePersistedPendingTwap(storage, id);
					const retainedIds = new Set(submissions.map((submission) => submission.id));
					const activeSubmissionIds = new Set(
						Array.from(state.activeSubmissionIds).filter((id) => retainedIds.has(id)),
					);
					return {
						submissions: mergeMutationWithPersistedSnapshot(readCurrent, submissions, [], removedIds),
						activeSubmissionIds,
					};
				});
			},
		},
	}));

	if (typeof window !== "undefined" && storage === getBrowserPendingTwapStorage()) {
		window.addEventListener("storage", (event) => {
			if (
				event.key !== null &&
				event.key !== STORAGE_KEYS.PENDING_TWAPS &&
				!event.key.startsWith(PENDING_TWAP_SUBMISSION_STORAGE_PREFIX) &&
				!event.key.startsWith(TWAP_EVIDENCE_PREFIX)
			) {
				return;
			}
			if (event.key === STORAGE_KEYS.PENDING_TWAPS) migrateLegacyPendingTwaps(storage);
			const submissions = readCurrent();
			if (submissions && !arePendingTwapSnapshotsEqual(store.getState().submissions, submissions)) {
				store.setState({ submissions });
			}
		});
	}

	const sharing: PendingSubmissionSharing = shareSubmissionsBetweenTabs(
		store,
		"sairn-pending-twap-owner-v1:",
		(id) => (readCurrent() ?? store.getState().submissions).some((submission) => submission.id === id),
		(id) => sending.has(id),
	);
	return store;
}

const usePendingTwapStore = createPendingTwapStore();

export function usePendingTwapSubmissions(): PendingTwapSubmission[] {
	return usePendingTwapStore((state) => state.submissions);
}

export function usePendingTwapActiveSubmissionIds(): ReadonlySet<string> {
	return usePendingTwapStore((state) => state.activeSubmissionIds);
}

export function getPendingTwapActions() {
	return usePendingTwapStore.getState().actions;
}

export function getPersistedPendingTwapAssetState(
	env: PendingTwapSubmission["env"],
	user: string,
	assetId: number,
): PersistedPendingTwapAssetState {
	const submissions = readPersistedPendingTwaps(getBrowserPendingTwapStorage(), true);
	if (!submissions) return "unavailable";
	const normalizedUser = user.toLowerCase();
	const now = Date.now();
	return submissions.some(
		(submission) =>
			submission.env === env &&
			submission.user === normalizedUser &&
			submission.intent.assetId === assetId &&
			isPendingTwapSubmissionBlocking(submission, now),
	)
		? "pending"
		: "clear";
}

export function hasPendingTwapForAsset(env: PendingTwapSubmission["env"], user: string, assetId: number): boolean {
	return getPersistedPendingTwapAssetState(env, user, assetId) !== "clear";
}

export function isPendingTwapSubmissionBlocking(submission: PendingTwapSubmission, now: number): boolean {
	return (
		submission.unconfirmedAt === undefined && now - submission.createdAt < TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS
	);
}

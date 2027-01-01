import { msg } from "@lingui/core/macro";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { HL_ALL_DEXS } from "@/config/app";
import {
	isTerminalTwapStatus,
	matchesTwapIntent,
	selectTwapLifecycle,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	TWAP_RECONCILIATION_MAX_AGE_MS,
	type TwapLifecycleStatus,
	type TwapStateLike,
} from "@/domain/trade/twap";
import { useHyperliquid, useSubscription } from "@/lib/hyperliquid";
import {
	clearOrderAssetReservations,
	type OrderAssetLockLease,
	runWithAvailableOrderAssetLocks,
	runWithOrderAssetLocks,
} from "@/lib/trade/order-asset-lock";
import type { TwapHistoryEntry } from "@/lib/trade/order-history";
import {
	orderReconciliationError,
	withdrawNotificationsSettledElsewhere,
} from "@/lib/trade/order-reconciliation-feedback";
import {
	settleUnconfirmedTradingActionFeedback,
	syncPendingTradingActionFeedback,
	updatePendingTradingActionFeedback,
} from "@/lib/trade/pending-trading-action-feedback";
import {
	endsBeforeTriggerTwapMay,
	extendTriggerTwapReservation,
	getActiveTwapReservationId,
	listActiveTwapReservations,
	reconcileTwapOrderAssetReservation,
	releaseActiveTwapOrderAssetReservation,
} from "@/lib/trade/twap-order-asset-reservation";
import { addOrderQueueItem, getOrderQueueItem, updateOrderQueueItem } from "@/stores/use-order-queue-store";
import {
	getNextTradingActionExpiryDelayMs,
	getPendingTradingActionActions,
	getPendingTradingActionSnapshot,
	type PendingTwapCancellation,
	TRADING_ACTION_CONFIRMATION_TIMEOUT_MS,
	usePendingTwapCancellations,
	wasReceivedAfter,
} from "@/stores/use-pending-trading-action-store";
import {
	getPendingTwapActions,
	type PendingTwapSubmission,
	usePendingTwapActiveSubmissionIds,
	usePendingTwapSubmissions,
} from "@/stores/use-pending-twap-store";
import { useConfirmedTwapFacts } from "@/stores/use-twap-facts-store";

interface TwapCandidate {
	twapId: number;
	state: TwapStateLike & { timestamp: number };
	status: TwapLifecycleStatus;
	error?: string;
	conflictingStatus?: boolean;
}

const TWAP_RECONCILIATION_RETRY_MS = 1_000;
const TWAP_CANCELLATION_RELEASE_MAX_ATTEMPTS = 3;

export function TwapReconciliation() {
	const { clientKey, env } = useHyperliquid();
	const address = clientKey === "disconnected" ? undefined : (clientKey as `0x${string}`);
	const submissions = usePendingTwapSubmissions();
	const activeSubmissionIds = usePendingTwapActiveSubmissionIds();
	const cancellations = usePendingTwapCancellations();
	useEffect(() => {
		for (const cancellation of cancellations) syncPendingTradingActionFeedback(cancellation, "twap-cancel");
	}, [cancellations]);
	const {
		data: activeTwaps,
		status: activeTwapsStatus,
		isStale: activeTwapsStale,
		lastMessageAt: activeTwapsLastMessageAt,
		monotonicLastMessageAt: activeTwapsReceivedAt,
	} = useSubscription(
		"twapStates",
		{ user: address ?? "0x0000000000000000000000000000000000000000", dex: HL_ALL_DEXS },
		{ enabled: !!address },
	);

	useEffect(() => {
		const awaiting = cancellations.filter(
			(action) => action.phase === "awaiting" && action.confirmationStartedAt !== null,
		);
		let timer: number | undefined;
		function expireDueCancellations() {
			const now = Date.now();
			const monotonicNow = performance.now();
			markExpiredTwapCancellations(awaiting, now, monotonicNow);
			const delay = getNextTradingActionExpiryDelayMs(awaiting, now, monotonicNow);
			if (delay !== undefined) timer = window.setTimeout(expireDueCancellations, delay);
		}
		expireDueCancellations();
		return () => window.clearTimeout(timer);
	}, [cancellations]);

	const {
		data: twapHistory,
		status: historyStatus,
		isStale: historyStale,
	} = useSubscription(
		"userTwapHistory",
		{ user: address ?? "0x0000000000000000000000000000000000000000" },
		{ enabled: !!address },
	);
	useConfirmedTwapFacts({
		user: address,
		activeIds: activeTwaps?.states.map(([twapId]) => twapId),
		isActiveListCurrent: activeTwapsStatus === "active" && !activeTwapsStale,
		events: twapHistory?.history,
	});
	const queueIdsRef = useRef<ReadonlyMap<string, string>>(new Map());
	const twapHistoryRef = useRef<TwapHistorySnapshot>(undefined);
	useEffect(() => {
		twapHistoryRef.current = twapHistory && {
			env,
			user: twapHistory.user.toLowerCase(),
			entries: twapHistory.history,
		};
	}, [env, twapHistory]);
	const cancellationTasksRef = useRef<TwapCancellationTasks>(undefined);
	useEffect(() => {
		const tasks: TwapCancellationTasks = {
			env,
			owner: address?.toLowerCase(),
			running: new Set(),
			timers: new Set(),
			disposed: false,
		};
		cancellationTasksRef.current = tasks;
		return () => {
			tasks.disposed = true;
			for (const timer of tasks.timers) window.clearTimeout(timer);
		};
	}, [address, env]);
	const creationTasks = useRef(new Map<string, CreationTask>());
	useLayoutEffect(() => {
		const tasks = creationTasks.current;
		const user = address?.toLowerCase();
		getPendingTwapActions().serve(user ? { env, user } : null);
		return () => {
			for (const task of tasks.values()) stopCreationTask(task);
			tasks.clear();
			getPendingTwapActions().serve(null);
		};
	}, [address, env]);

	useEffect(() => {
		const tasks = cancellationTasksRef.current;
		if (!tasks || !address || activeTwapsStatus !== "active" || activeTwapsStale || !activeTwaps) return;
		const owner = address.toLowerCase();
		const activeIds = new Set(activeTwaps.states.map(([twapId]) => twapId));
		for (const cancellation of cancellations) {
			if (cancellation.env !== env || cancellation.owner !== owner || cancellation.phase === "submitting") {
				continue;
			}
			if (!wasReceivedAfter(activeTwapsReceivedAt, cancellation.monotonicRequestStartedAt)) continue;
			if (activeIds.has(cancellation.twapId)) {
				if (cancellation.phase === "unconfirmed") {
					if (!wasReceivedAfter(activeTwapsReceivedAt, cancellation.monotonicUnconfirmedAt)) continue;
					getPendingTradingActionActions().resolveTwapCancellation(cancellation.id);
					settleUnconfirmedTradingActionFeedback(
						cancellation,
						"twap-cancel",
						msg`TWAP termination was not confirmed. Review active TWAPs before retrying.`,
					);
				}
				continue;
			}
			void confirmTwapCancellation(tasks, cancellation, (final) =>
				readTwapCancellationOutcome(cancellation, twapHistoryRef.current, final),
			);
		}
	}, [activeTwaps, activeTwapsReceivedAt, activeTwapsStale, activeTwapsStatus, address, cancellations, env]);

	useEffect(() => {
		if (!address || activeTwapsStatus !== "active" || activeTwapsStale || !activeTwaps) return;
		if (activeTwapsLastMessageAt === undefined || activeTwaps.user.toLowerCase() !== address.toLowerCase()) return;
		const activeIds = new Set(activeTwaps.states.map(([twapId]) => twapId));
		for (const reservation of listActiveTwapReservations({ env, owner: address })) {
			const { assetId, twapId, createdAt } = reservation;
			const isListed = activeIds.has(twapId);
			if (isListed && !endsBeforeTriggerTwapMay(reservation)) continue;
			if (!isListed && activeTwapsLastMessageAt - createdAt < TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS) continue;
			void runWithAvailableOrderAssetLocks({ env, owner: address, assetIds: [assetId] }, async (lease) => {
				if (isListed) extendTriggerTwapReservation(lease, twapId);
				else clearOrderAssetReservations(lease, getActiveTwapReservationId(twapId));
			}).catch(() => undefined);
		}
	}, [activeTwaps, activeTwapsLastMessageAt, activeTwapsStale, activeTwapsStatus, address, env]);

	useEffect(() => {
		withdrawNotificationsSettledElsewhere(getPendingTwapActions().takeRemovedElsewhere(), queueIdsRef.current);
		queueIdsRef.current = new Map(
			submissions.map((submission) => [submission.id, submission.queueId ?? `reconcile-${submission.id}`]),
		);
		for (const submission of submissions) {
			if (!activeSubmissionIds.has(submission.id)) ensureTwapSubmissionQueue(submission);
			showTwapSubmissionUnconfirmed(submission);
		}
		const eligible = submissions.filter(
			(submission) => submission.unconfirmedAt === undefined && !activeSubmissionIds.has(submission.id),
		);
		let timer: number | undefined;
		function expireDue() {
			const now = Date.now();
			markExpiredSubmissions(eligible, now, creationTasks.current);
			getPendingTwapActions().prune(now);
			const nextDeadline = Math.min(
				getPendingTwapActions().retryUnconfirmedWrites(now) ?? Number.POSITIVE_INFINITY,
				...eligible
					.map((submission) => submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS)
					.filter((deadline) => deadline > now),
				...submissions
					.map((submission) => submission.createdAt + TWAP_RECONCILIATION_MAX_AGE_MS)
					.filter((deadline) => deadline > now),
			);
			if (Number.isFinite(nextDeadline)) timer = window.setTimeout(expireDue, nextDeadline - now);
		}
		expireDue();
		return () => window.clearTimeout(timer);
	}, [activeSubmissionIds, submissions]);

	const owner = address?.toLowerCase();
	const activeCandidates: TwapCandidate[] =
		submissions.length > 0 &&
		owner &&
		activeTwaps?.user?.toLowerCase() === owner &&
		activeTwapsStatus === "active" &&
		!activeTwapsStale
			? activeTwaps.states.map(([twapId, state]) => ({ twapId, state, status: "activated" }))
			: [];
	const ownedHistory =
		submissions.length > 0 && owner && twapHistory?.user?.toLowerCase() === owner ? twapHistory : undefined;
	const historyFresh = historyStatus === "active" && !historyStale;
	const historyCandidates: TwapCandidate[] =
		ownedHistory && historyFresh ? getLatestTwapHistoryCandidates(ownedHistory.history) : [];
	const endedInUnavailableHistory: ReadonlySet<number> =
		ownedHistory && !historyFresh ? getEndedTwapIds(ownedHistory.history) : NO_TWAP_IDS;

	const readMatch = useEffectEvent((id: string): CreationRead => {
		const actions = getPendingTwapActions();
		if (!owner || activeSubmissionIds.has(id) || !actions.owns(id)) return;
		const submission = actions.readSubmission(id);
		if (submission === null) return "unavailable";
		if (!submission || submission.env !== env || submission.user !== owner) return;
		const candidate = findMatchingCandidate(
			submission,
			activeCandidates,
			historyCandidates,
			endedInUnavailableHistory,
			creationTasks.current.get(id)?.idsSeenWhileUnreadable,
		);
		if (candidate === "ambiguous") {
			actions.disableIntentMatching(id);
			return;
		}
		if (!candidate) return;
		const canUse = actions.canUseTwapId(submission, candidate.twapId);
		if (canUse === null) return "unavailable";
		if (canUse) return { submission, candidate };
	});

	useEffect(() => {
		const tasks = creationTasks.current;
		const eligible = new Set<string>();
		for (const entry of submissions) {
			if (entry.env !== env || entry.user !== owner || activeSubmissionIds.has(entry.id)) continue;
			const previous = tasks.get(entry.id);
			const match = readMatch(entry.id);
			if (!match) continue;
			const submission = match === "unavailable" ? entry : match.submission;
			const twapId = match === "unavailable" ? undefined : match.candidate.twapId;
			const { unconfirmedAt } = submission;
			let idsSeenWhileUnreadable = previous?.idsSeenWhileUnreadable;
			if (match === "unavailable") {
				if (entry.twapId === undefined && unconfirmedAt === undefined) {
					idsSeenWhileUnreadable ??= { active: new Set(), history: new Set() };
				}
				const active = observeTwapCandidates(entry, activeCandidates, idsSeenWhileUnreadable?.active);
				const history = observeTwapCandidates(entry, historyCandidates, idsSeenWhileUnreadable?.history);
				if (previous) {
					previous.idsSeenWhileUnreadable = idsSeenWhileUnreadable;
					eligible.add(entry.id);
					continue;
				}
				if (!active && !history) continue;
			}
			eligible.add(entry.id);
			if (
				previous &&
				!previous.waitingForStorage &&
				previous.twapId === twapId &&
				previous.unconfirmedAt === unconfirmedAt
			)
				continue;
			if (previous) stopCreationTask(previous);
			const task: CreationTask = { controller: new AbortController(), twapId, unconfirmedAt, idsSeenWhileUnreadable };
			tasks.set(entry.id, task);
			void coordinateTwapReconciliation(
				task,
				submission,
				() => readMatch(entry.id),
				() => {
					if (tasks.get(entry.id) === task) tasks.delete(entry.id);
				},
			);
		}
		for (const [id, task] of tasks) {
			if (eligible.has(id)) continue;
			stopCreationTask(task);
			tasks.delete(id);
		}
	});

	return null;
}

type TwapCancellationOutcome = Parameters<typeof updatePendingTradingActionFeedback>[2];
type ReadTwapCancellationOutcome = (final: boolean) => TwapCancellationOutcome | undefined;
type TwapHistorySnapshot = { env: string; user: string; entries: readonly TwapHistoryEntry[] } | undefined;

/**
 * The terminations one mounted host is settling, for its owner and network only: unmounting the host
 * or changing its identity disposes them, so a later host starts again from its own data.
 */
interface TwapCancellationTasks {
	env: string;
	owner: string | undefined;
	running: Set<string>;
	timers: Set<number>;
	disposed: boolean;
}

const TWAP_CANCELLATION_OUTCOME_WAIT_ATTEMPTS = TRADING_ACTION_CONFIRMATION_TIMEOUT_MS / TWAP_RECONCILIATION_RETRY_MS;

function scheduleTwapCancellationTask(tasks: TwapCancellationTasks, run: () => void, delay: number): void {
	const timer = window.setTimeout(() => {
		tasks.timers.delete(timer);
		if (!tasks.disposed) run();
	}, delay);
	tasks.timers.add(timer);
}

/**
 * A termination the exchange accepted ends as Terminated. Otherwise the TWAP may have finished on its
 * own, so its own entry in the history of the same owner and network decides. The history can arrive
 * after the active list, so the result waits for it, and stays neutral once the confirmation window
 * has passed without it.
 */
function readTwapCancellationOutcome(
	cancellation: PendingTwapCancellation,
	history: TwapHistorySnapshot,
	final: boolean,
): TwapCancellationOutcome | undefined {
	const entries = history?.env === cancellation.env && history.user === cancellation.owner ? history.entries : [];
	const ended = cancellation.accepted ? "terminated" : readTwapEnding(entries, cancellation.twapId);
	if (ended === "terminated") return { status: "success", message: msg`Terminated` };
	if (ended === "finished") return { status: "failed", message: msg`TWAP finished before it could be terminated.` };
	if (!ended && !final) return;
	return { status: "unconfirmed", message: msg`TWAP is no longer active. Check TWAP history before retrying.` };
}

function readTwapEnding(entries: readonly TwapHistoryEntry[], twapId: number): TwapLifecycleStatus | undefined {
	const latest = selectTwapLifecycle(
		entries
			.filter((entry) => entry.twapId === twapId)
			.map((entry) => ({ status: entry.status.status, time: entry.time })),
	);
	return latest && isTerminalTwapStatus(latest.status) ? latest.status : undefined;
}

async function confirmTwapCancellation(
	tasks: TwapCancellationTasks,
	cancellation: PendingTwapCancellation,
	readOutcome: ReadTwapCancellationOutcome,
	attempt = 1,
): Promise<void> {
	if (attempt === 1) {
		if (tasks.running.has(cancellation.id) || cancellation.env !== tasks.env || cancellation.owner !== tasks.owner) {
			return;
		}
		tasks.running.add(cancellation.id);
	}
	const current = findPendingTwapCancellation(cancellation);
	if (!current) {
		tasks.running.delete(cancellation.id);
		return;
	}
	const released = await releaseActiveTwapOrderAssetReservation(
		{ env: current.env, owner: current.owner, assetIds: [current.assetId] },
		current.twapId,
	);
	if (tasks.disposed) return;
	if (!findPendingTwapCancellation(cancellation)) {
		tasks.running.delete(cancellation.id);
		return;
	}
	if (released) {
		settleTwapCancellation(tasks, cancellation, readOutcome, 0);
		return;
	}
	if (attempt >= TWAP_CANCELLATION_RELEASE_MAX_ATTEMPTS) {
		tasks.running.delete(cancellation.id);
		return;
	}
	scheduleTwapCancellationTask(
		tasks,
		() => {
			const retriable = findPendingTwapCancellation(cancellation);
			if (!retriable) {
				tasks.running.delete(cancellation.id);
				return;
			}
			void confirmTwapCancellation(tasks, retriable, readOutcome, attempt + 1);
		},
		TWAP_RECONCILIATION_RETRY_MS * 2 ** (attempt - 1),
	);
}

function settleTwapCancellation(
	tasks: TwapCancellationTasks,
	cancellation: PendingTwapCancellation,
	readOutcome: ReadTwapCancellationOutcome,
	attempt: number,
): void {
	const latest = findPendingTwapCancellation(cancellation);
	const outcome = latest && readOutcome(attempt >= TWAP_CANCELLATION_OUTCOME_WAIT_ATTEMPTS);
	if (latest && !outcome) {
		scheduleTwapCancellationTask(
			tasks,
			() => settleTwapCancellation(tasks, cancellation, readOutcome, attempt + 1),
			TWAP_RECONCILIATION_RETRY_MS,
		);
		return;
	}
	tasks.running.delete(cancellation.id);
	if (!latest || !outcome) return;
	getPendingTradingActionActions().resolveTwapCancellation(latest.id);
	if (outcome.status === "unconfirmed" && outcome.message) {
		settleUnconfirmedTradingActionFeedback(latest, "twap-cancel", outcome.message);
	} else {
		updatePendingTradingActionFeedback(latest, "twap-cancel", outcome);
	}
}

function findPendingTwapCancellation(expected: PendingTwapCancellation): PendingTwapCancellation | null {
	const current = getPendingTradingActionSnapshot().twapCancellations.find((action) => action.id === expected.id);
	if (
		!current ||
		current.env !== expected.env ||
		current.owner !== expected.owner ||
		current.twapId !== expected.twapId ||
		current.assetId !== expected.assetId
	) {
		return null;
	}
	return current;
}

function markExpiredTwapCancellations(
	cancellations: ReturnType<typeof usePendingTwapCancellations>,
	now: number,
	monotonicNow: number,
): void {
	for (const cancellation of cancellations) {
		if (!getPendingTradingActionActions().expireTwapCancellationAwaiting(cancellation.id, now, monotonicNow)) continue;
		syncPendingTradingActionFeedback({ ...cancellation, phase: "unconfirmed" }, "twap-cancel");
	}
}

function markExpiredSubmissions(
	submissions: PendingTwapSubmission[],
	now: number,
	tasks: Map<string, CreationTask>,
): void {
	for (const submission of submissions) {
		if (now - submission.createdAt < TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS) continue;
		if (!getPendingTwapActions().owns(submission.id)) continue;
		const unconfirmed = getPendingTwapActions().markUnconfirmed(submission.id, now);
		if (!unconfirmed) continue;
		const task = tasks.get(submission.id);
		if (task) {
			stopCreationTask(task);
			tasks.delete(submission.id);
		}
		completeUnconfirmedTwapReconciliation(unconfirmed);
	}
}

function completeUnconfirmedTwapReconciliation(submission: PendingTwapSubmission): void {
	void runWithAvailableOrderAssetLocks(
		{ env: submission.env, owner: submission.user, assetIds: [submission.intent.assetId] },
		async (lease) => {
			const actions = getPendingTwapActions();
			if (
				actions.owns(submission.id) &&
				actions.readSubmission(submission.id)?.unconfirmedAt === submission.unconfirmedAt
			) {
				clearOrderAssetReservations(lease, submission.id);
			}
		},
	).catch(() => undefined);
	const error = orderReconciliationError("twap-status-unconfirmed");
	updateOrderQueueItem(ensureTwapSubmissionQueue(submission), { status: "unconfirmed", error });
}

function getLatestTwapHistoryCandidates(history: readonly TwapHistoryEntry[]): TwapCandidate[] {
	const eventsById = new Map<number, Array<{ entry: TwapHistoryEntry; status: TwapLifecycleStatus; time: number }>>();
	for (const entry of history) {
		if (typeof entry.twapId !== "number") continue;
		const event = { entry, status: entry.status.status, time: entry.time };
		const events = eventsById.get(entry.twapId);
		if (events) events.push(event);
		else eventsById.set(entry.twapId, [event]);
	}
	return Array.from(eventsById, ([twapId, events]) => {
		const latest = selectTwapLifecycle(events);
		const newestTime = Math.max(...events.map((event) => event.time));
		const { entry } =
			latest ?? events.find((event) => event.time === newestTime && isTerminalTwapStatus(event.status)) ?? events[0];
		return {
			twapId,
			state: entry.state,
			status: entry.status.status,
			error: entry.status.status === "error" ? entry.status.description : undefined,
			conflictingStatus: latest === null,
		};
	});
}

const NO_TWAP_IDS: ReadonlySet<number> = new Set();

function getEndedTwapIds(history: readonly TwapHistoryEntry[]): ReadonlySet<number> {
	return new Set(
		getLatestTwapHistoryCandidates(history)
			.filter((candidate) => candidate.conflictingStatus || isTerminalTwapStatus(candidate.status))
			.map((candidate) => candidate.twapId),
	);
}

interface ObservedTwapIds {
	active: Set<number>;
	history: Set<number>;
}

function observeTwapCandidates(
	submission: PendingTwapSubmission,
	candidates: TwapCandidate[],
	seen?: Set<number>,
): boolean {
	let found = false;
	for (const candidate of candidates) {
		if (submission.twapId !== undefined && candidate.twapId !== submission.twapId) continue;
		if (!matchesTwapIntent(submission.intent, candidate.state)) continue;
		found = true;
		seen?.add(candidate.twapId);
	}
	return found;
}

/**
 * A bound submission takes the evidence of its exact id, its fresh history before the active list, and
 * settles nothing when that evidence disagrees with the order, contradicts itself, or is only an active
 * row while history that is no longer fresh already shows the id ended. An unbound submission is never
 * matched; its candidates are counted only to detect ambiguity.
 */
function findMatchingCandidate(
	submission: PendingTwapSubmission,
	activeCandidates: TwapCandidate[],
	historyCandidates: TwapCandidate[],
	endedInUnavailableHistory: ReadonlySet<number>,
	idsSeenWhileUnreadable?: ObservedTwapIds,
): TwapCandidate | "ambiguous" | undefined {
	const { twapId } = submission;
	if (twapId !== undefined) {
		const candidate =
			historyCandidates.find((entry) => entry.twapId === twapId) ??
			(endedInUnavailableHistory.has(twapId) ? undefined : activeCandidates.find((entry) => entry.twapId === twapId));
		if (!candidate || candidate.conflictingStatus || !matchesTwapIntent(submission.intent, candidate.state)) return;
		return candidate;
	}
	const knownIds = new Set([...submission.activeBaseline.knownIds, ...submission.historyBaseline.knownIds]);
	const eligible = new Set<number>();
	function consider(id: number, baselineReady: boolean, candidate?: TwapCandidate) {
		if (!baselineReady || knownIds.has(id)) return;
		if (!candidate || matchesTwapIntent(submission.intent, candidate.state)) eligible.add(id);
	}
	if (idsSeenWhileUnreadable) {
		for (const id of idsSeenWhileUnreadable.active) consider(id, submission.activeBaseline.ready);
		for (const id of idsSeenWhileUnreadable.history) consider(id, submission.historyBaseline.ready);
	}
	for (const candidate of activeCandidates) consider(candidate.twapId, submission.activeBaseline.ready, candidate);
	for (const candidate of historyCandidates) consider(candidate.twapId, submission.historyBaseline.ready, candidate);
	if (eligible.size > 1) return "ambiguous";
}

interface CreationTask {
	controller: AbortController;
	retry?: number;
	waitingForStorage?: boolean;
	idsSeenWhileUnreadable?: ObservedTwapIds;
	twapId?: number;
	unconfirmedAt?: number;
}

function stopCreationTask(task: CreationTask): void {
	task.controller.abort();
	window.clearTimeout(task.retry);
}

interface CreationMatch {
	submission: PendingTwapSubmission;
	candidate: TwapCandidate;
}

type CreationRead = CreationMatch | "unavailable" | undefined;

/**
 * Settles one creation from its exact TWAP id. The asset lock can take as long as another tab holds
 * it, so the evidence is read again once the lock is held and only that read is written: an ending
 * that arrived meanwhile releases both reservations in the same lease and is reported instead of the
 * start, an ending that became contradictory writes nothing, and a TWAP read as ended before the lock
 * that reads as running under it writes nothing this round and is read again on the next one.
 */
async function coordinateTwapReconciliation(
	task: CreationTask,
	submission: PendingTwapSubmission,
	readMatch: () => CreationRead,
	finish: () => void,
): Promise<void> {
	const { signal } = task.controller;
	const identity = { env: submission.env, owner: submission.user, assetIds: [submission.intent.assetId] };
	const deadline = submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
	let endedBeforeLock = false;
	function currentMatch() {
		const now = Date.now();
		if (signal.aborted || now - submission.createdAt >= TWAP_RECONCILIATION_MAX_AGE_MS) return;
		if (task.unconfirmedAt === undefined && now >= deadline) return;
		const match = readMatch();
		if (match === "unavailable") return match;
		if (!match || match.submission.unconfirmedAt !== task.unconfirmedAt) return;
		if (task.twapId === undefined || match.candidate.twapId === task.twapId) return match;
	}

	async function settle(lease: OrderAssetLockLease) {
		const match = currentMatch();
		if (!match || match === "unavailable") return;
		const actions = getPendingTwapActions();
		const { candidate } = match;
		const active = !isTerminalTwapStatus(candidate.status);
		if (active && endedBeforeLock) return;
		if (!actions.recordTwapId(submission.id, candidate.twapId)) return;
		if (
			!reconcileTwapOrderAssetReservation(lease, {
				intent: match.submission.intent,
				pendingSubmissionId: submission.id,
				twapId: candidate.twapId,
				activeStartedAt: active ? candidate.state.timestamp : undefined,
			})
		)
			return;
		const completed = actions.resolve(submission.id);
		if (completed) completeTwapReconciliation(completed, candidate);
	}

	let remaining = currentMatch();
	if (remaining && remaining !== "unavailable") {
		task.waitingForStorage = false;
		task.twapId = remaining.candidate.twapId;
		endedBeforeLock = isTerminalTwapStatus(remaining.candidate.status);
		try {
			if (task.unconfirmedAt === undefined) await runWithOrderAssetLocks(identity, settle, signal);
			else await runWithAvailableOrderAssetLocks(identity, settle);
		} catch {
			if (signal.aborted) return finish();
		}
		remaining = currentMatch();
	}
	if (!remaining) return finish();
	task.waitingForStorage = remaining === "unavailable";
	task.retry = window.setTimeout(() => {
		void coordinateTwapReconciliation(task, submission, readMatch, finish);
	}, TWAP_RECONCILIATION_RETRY_MS);
}

function completeTwapReconciliation(submission: PendingTwapSubmission, candidate: TwapCandidate): void {
	const queueId = ensureTwapSubmissionQueue(submission);
	switch (candidate.status) {
		case "activated":
			updateOrderQueueItem(queueId, { status: "success", outcome: "twapStarted" });
			break;
		case "waitingForTrigger":
			updateOrderQueueItem(queueId, { status: "success", message: msg`TWAP waiting for trigger` });
			break;
		case "finished":
			updateOrderQueueItem(queueId, { status: "success", message: msg`TWAP finished` });
			break;
		case "terminated":
			updateOrderQueueItem(queueId, { status: "canceled", message: msg`TWAP terminated` });
			break;
		case "stopped":
			updateOrderQueueItem(queueId, { status: "canceled", message: msg`TWAP stopped` });
			break;
		case "error":
			updateOrderQueueItem(queueId, {
				status: "failed",
				error: candidate.error ?? orderReconciliationError("twap-order-rejected"),
			});
	}
}

function showTwapSubmissionUnconfirmed(submission: PendingTwapSubmission): void {
	if (submission.unconfirmedAt === undefined) return;
	const queueItem = getOrderQueueItem(submission.queueId ?? `reconcile-${submission.id}`);
	if (!queueItem || (queueItem.status !== "pending" && queueItem.status !== "confirming")) return;
	updateOrderQueueItem(queueItem.id, {
		status: "unconfirmed",
		error: orderReconciliationError("twap-status-unconfirmed"),
	});
}

function ensureTwapSubmissionQueue(submission: PendingTwapSubmission): string {
	const id = submission.queueId ?? `reconcile-${submission.id}`;
	if (getOrderQueueItem(id)) return id;
	return addOrderQueueItem({
		id,
		owner: submission.user,
		env: submission.env,
		operation: "order",
		market: submission.intent.coin,
		side: submission.intent.side === "B" ? "buy" : "sell",
		size: submission.intent.size,
		orderType: "twap",
		status: submission.unconfirmedAt === undefined ? "confirming" : "unconfirmed",
		error: submission.unconfirmedAt === undefined ? undefined : orderReconciliationError("twap-status-unconfirmed"),
	});
}

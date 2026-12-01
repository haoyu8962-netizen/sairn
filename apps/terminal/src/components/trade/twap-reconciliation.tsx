import { msg } from "@lingui/core/macro";
import { useEffect, useRef } from "react";
import { HL_ALL_DEXS } from "@/config/app";
import { matchesTwapIntent, TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS, type TwapStateLike } from "@/domain/trade/twap";
import { useHyperliquid, useSubscription } from "@/lib/hyperliquid";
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

interface TwapCandidate {
	twapId: number;
	state: TwapStateLike & { timestamp: number };
	status: "activated" | "waitingForTrigger" | "terminated" | "finished" | "stopped" | "error";
	error?: string;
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
	useEffect(() => {
		const user = address?.toLowerCase();
		getPendingTwapActions().serve(user ? { env, user } : null);
		return () => getPendingTwapActions().serve(null);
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
		const now = Date.now();
		markExpiredSubmissions(eligible, now);
		getPendingTwapActions().prune(now);

		const nextDeadline = Math.min(
			...eligible
				.map((submission) => submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS)
				.filter((deadline) => deadline > now),
		);
		if (!Number.isFinite(nextDeadline)) return;

		const timer = window.setTimeout(() => {
			const checkedAt = Date.now();
			markExpiredSubmissions(eligible, checkedAt);
			getPendingTwapActions().prune(checkedAt);
		}, nextDeadline - now);
		return () => window.clearTimeout(timer);
	}, [activeSubmissionIds, submissions]);

	useEffect(() => {
		if (!address || submissions.length === 0) return;

		const owner = address.toLowerCase();
		const activeCandidates: TwapCandidate[] =
			activeTwaps?.user?.toLowerCase() === owner && activeTwapsStatus === "active" && !activeTwapsStale
				? activeTwaps.states.map(([twapId, state]) => ({ twapId, state, status: "activated" }))
				: [];
		const historyCandidates: TwapCandidate[] =
			twapHistory?.user?.toLowerCase() === owner && historyStatus === "active" && !historyStale
				? twapHistory.history.flatMap((entry) => {
						if (typeof entry.twapId !== "number") return [];
						return [
							{
								twapId: entry.twapId,
								state: entry.state,
								status: entry.status.status,
								error: entry.status.status === "error" ? entry.status.description : undefined,
							},
						];
					})
				: [];

		for (const submission of submissions) {
			if (
				submission.env !== env ||
				submission.user !== address.toLowerCase() ||
				activeSubmissionIds.has(submission.id)
			) {
				continue;
			}

			const latest = getPendingTwapActions().readSubmission(submission.id);
			if (!latest) continue;
			const candidate = findMatchingCandidate(latest, activeCandidates, historyCandidates);
			if (candidate === "ambiguous") {
				getPendingTwapActions().disableIntentMatching(submission.id);
				continue;
			}
			if (!candidate || !getPendingTwapActions().canUseTwapId(latest, candidate.twapId)) continue;
			getPendingTwapActions().markActive(submission.id);
			void coordinateTwapReconciliation(latest, candidate);
		}
	}, [
		activeSubmissionIds,
		activeTwaps,
		activeTwapsStatus,
		activeTwapsStale,
		address,
		env,
		historyStale,
		historyStatus,
		submissions,
		twapHistory,
	]);

	return null;
}

type TwapCancellationOutcome = Parameters<typeof updatePendingTradingActionFeedback>[2];
type ReadTwapCancellationOutcome = (final: boolean) => TwapCancellationOutcome | undefined;
type TwapHistorySnapshot =
	| { env: string; user: string; entries: ReadonlyArray<{ twapId?: number; status: { status: string } }> }
	| undefined;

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

const TWAP_ENDED_STATUSES: ReadonlySet<string> = new Set(["terminated", "finished", "stopped", "error"]);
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
	const ended = cancellation.accepted
		? "terminated"
		: entries.find((entry) => entry.twapId === cancellation.twapId && TWAP_ENDED_STATUSES.has(entry.status.status))
				?.status.status;
	if (ended === "terminated") return { status: "success", message: msg`Terminated` };
	if (ended === "finished") return { status: "failed", message: msg`TWAP finished before it could be terminated.` };
	if (!ended && !final) return;
	return { status: "unconfirmed", message: msg`TWAP is no longer active. Check TWAP history before retrying.` };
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

function markExpiredSubmissions(submissions: PendingTwapSubmission[], now: number): void {
	for (const submission of submissions) {
		if (now - submission.createdAt < TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS) continue;
		const unconfirmed = getPendingTwapActions().markUnconfirmed(submission.id, now);
		if (unconfirmed) completeUnconfirmedTwapReconciliation(unconfirmed);
	}
}

function completeUnconfirmedTwapReconciliation(submission: PendingTwapSubmission): void {
	void reconcileTwapOrderAssetReservation({
		identity: { env: submission.env, owner: submission.user, assetIds: [submission.intent.assetId] },
		intent: submission.intent,
		pendingSubmissionId: submission.id,
	});
	const error = orderReconciliationError("twap-status-unconfirmed");
	updateOrderQueueItem(ensureTwapSubmissionQueue(submission), { status: "unconfirmed", error });
}

function findMatchingCandidate(
	submission: PendingTwapSubmission,
	activeCandidates: TwapCandidate[],
	historyCandidates: TwapCandidate[],
): TwapCandidate | "ambiguous" | undefined {
	const knownIds = new Set([...submission.activeBaseline.knownIds, ...submission.historyBaseline.knownIds]);
	const eligible = new Map<number, TwapCandidate>();
	function consider(candidate: TwapCandidate, baselineReady: boolean) {
		const matchesId =
			submission.twapId === undefined
				? baselineReady && !knownIds.has(candidate.twapId)
				: submission.twapId === candidate.twapId;
		if (matchesId && matchesTwapIntent(submission.intent, candidate.state)) eligible.set(candidate.twapId, candidate);
	}
	for (const candidate of activeCandidates) consider(candidate, submission.activeBaseline.ready);
	for (const candidate of historyCandidates) consider(candidate, submission.historyBaseline.ready);
	if (eligible.size > 1) return "ambiguous";
	return eligible.values().next().value;
}

async function coordinateTwapReconciliation(
	submission: PendingTwapSubmission,
	candidate: TwapCandidate,
): Promise<void> {
	const coordinated = await reconcileTwapOrderAssetReservation({
		identity: { env: submission.env, owner: submission.user, assetIds: [submission.intent.assetId] },
		intent: submission.intent,
		pendingSubmissionId: submission.id,
		claimCandidate: () => {
			const actions = getPendingTwapActions();
			const latest = actions.readSubmission(submission.id);
			if (!latest || latest.twapId !== submission.twapId) return false;
			if (latest.twapId === undefined && !latest.activeBaseline.ready && !latest.historyBaseline.ready) return false;
			return actions.recordTwapId(submission.id, candidate.twapId);
		},
		active:
			candidate.status === "activated" || candidate.status === "waitingForTrigger"
				? { twapId: candidate.twapId, startedAt: candidate.state.timestamp }
				: undefined,
	});
	if (!coordinated) {
		window.setTimeout(() => getPendingTwapActions().clearActive(submission.id), TWAP_RECONCILIATION_RETRY_MS);
		return;
	}

	const completed = getPendingTwapActions().resolve(submission.id);
	if (!completed) {
		getPendingTwapActions().clearActive(submission.id);
		return;
	}
	completeTwapReconciliation(completed, candidate);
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

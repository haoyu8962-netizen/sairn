import { t } from "@lingui/core/macro";
import { LEGAL_STATUS_STALE_TIME_MS } from "@sairn/hl-react/legal";
import { infoKey } from "@sairn/hl-react/query/info";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
	FORCED_REVIEW_ACTIVATION_DELAY_MS,
	type ForcedOrderReview,
	matchesForcedReviewIdentity,
	type OrderReviewIdentity,
} from "@/domain/trade/forced-order-review";
import type { OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { getSkipOrderConfirmation, useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import type { OrderSubmitOutcome } from "./use-order-submit";

export interface PendingOrderConfirmation<T> {
	input: T;
	draft: OrderConfirmationDraft;
	forcedReview?: ForcedOrderReview;
}

export interface OrderSubmitRequestOptions {
	forcedReview?: ForcedOrderReview;
	/**
	 * Called once when the request ends without the user dismissing the review: after the
	 * submission settles, or with `handedOff: false` when a gate rejects it at the request or at
	 * the confirming press.
	 */
	onSettled?: (outcome: OrderSubmitOutcome) => void;
}

export interface UseOrderConfirmationOptions<T> {
	/** Resolves to an `OrderSubmitOutcome` when the submitter reports one; anything else counts as handed off. */
	execute: (input: T) => Promise<unknown>;
	canExecute: (input: T) => boolean;
	/** The account and network the submission would use now; a forced review fails closed without it. */
	getReviewIdentity?: () => OrderReviewIdentity | null;
}

export interface UseOrderConfirmationResult<T> {
	pending: PendingOrderConfirmation<T> | null;
	isConfirming: boolean;
	isConfirmingAgentDraft: boolean;
	dontShowAgain: boolean;
	setDontShowAgain: (next: boolean) => void;
	requestSubmit: (input: T, draft: OrderConfirmationDraft, options?: OrderSubmitRequestOptions) => Promise<void>;
	confirm: () => Promise<void>;
	cancel: () => void;
	isActivationLocked: () => boolean;
	/**
	 * Restarts a forced review's activation delay. Called when trading becomes ready while it is open
	 * (after Enable), so a press meant for Enable cannot land on the confirm control that replaces it.
	 */
	restartActivationLock: () => void;
}

/**
 * The single interception point between an order-entry surface and its submitter.
 * A saved preference skips presentation only. The review window is an unbounded human pause,
 * so `canExecute` re-asserts the request-path gates (region, connection, availability, validation,
 * live mark price) before the order is replayed, and the surface re-derives its live execution
 * price at confirm time so the exchange guard still compares two prices from the same instant.
 * Confirming closes the review first and executes in the background: the submitter reports the
 * outcome through its notifications, and a second request is ignored until it settles.
 * Opening a review re-reads a legal answer older than half its lifetime, so an ordinary reading time
 * does not outlast it; the answer at confirm time still decides.
 * A forced review (an order the user did not type) always opens, never offers or stores the
 * preference, ignores presses for its first second (and again for a second after trading becomes
 * ready), accepts only the press that belongs to the review still open, and fails closed when the
 * account or network it shows is no longer the one the submission would use.
 */
export function useOrderConfirmation<T>({
	execute,
	canExecute,
	getReviewIdentity,
}: UseOrderConfirmationOptions<T>): UseOrderConfirmationResult<T> {
	const queryClient = useQueryClient();
	const { setSkipOrderConfirmation } = useGlobalSettingsActions();
	const [pending, setPending] = useState<PendingOrderConfirmation<T> | null>(null);
	const [dontShowAgain, setDontShowAgain] = useState(false);
	const [confirming, setConfirming] = useState<ForcedOrderReview["source"] | "manual" | null>(null);
	const isConfirming = confirming !== null;
	const confirmingRef = useRef(false);
	const onSettledRef = useRef<OrderSubmitRequestOptions["onSettled"]>(undefined);
	const pendingRef = useRef<PendingOrderConfirmation<T> | null>(null);
	const activationLockStartedAtRef = useRef<number | null>(null);

	function isReviewIdentityCurrent(forcedReview: ForcedOrderReview | undefined) {
		if (!forcedReview) return true;
		return matchesForcedReviewIdentity(forcedReview, getReviewIdentity?.());
	}

	async function run(input: T, onSettled: OrderSubmitRequestOptions["onSettled"]) {
		let outcome: OrderSubmitOutcome = { handedOff: true };
		try {
			const result = await execute(input);
			if (isOrderSubmitOutcome(result)) outcome = result;
		} finally {
			onSettled?.(outcome);
		}
	}

	async function requestSubmit(input: T, draft: OrderConfirmationDraft, options: OrderSubmitRequestOptions = {}) {
		if (confirmingRef.current) return;
		const { forcedReview, onSettled } = options;
		if (!canExecute(input) || !isReviewIdentityCurrent(forcedReview)) {
			rejectChangedOrder();
			onSettled?.({ handedOff: false });
			return;
		}
		if (!forcedReview && getSkipOrderConfirmation()) {
			confirmingRef.current = true;
			try {
				await run(input, onSettled);
			} finally {
				confirmingRef.current = false;
			}
			return;
		}
		setDontShowAgain(false);
		onSettledRef.current = onSettled;
		const next: PendingOrderConfirmation<T> = forcedReview ? { input, draft, forcedReview } : { input, draft };
		pendingRef.current = next;
		activationLockStartedAtRef.current = forcedReview ? Date.now() : null;
		setPending(next);
		refreshLegalStatus();
	}

	function refreshLegalStatus() {
		const identity = getReviewIdentity?.();
		if (!identity) return;
		void queryClient.refetchQueries(
			{
				queryKey: infoKey(
					"legalCheck",
					{ user: identity.accountAddress.toLowerCase() as `0x${string}` },
					identity.network,
				),
				type: "active",
				predicate: (query) => query.isStaleByTime(LEGAL_STATUS_STALE_TIME_MS / 2),
			},
			{ cancelRefetch: false },
		);
	}

	function isActivationLocked() {
		const startedAt = activationLockStartedAtRef.current;
		if (!pendingRef.current?.forcedReview || startedAt === null) return false;
		return Date.now() - startedAt < FORCED_REVIEW_ACTIVATION_DELAY_MS;
	}

	function restartActivationLock() {
		if (pendingRef.current?.forcedReview) activationLockStartedAtRef.current = Date.now();
	}

	async function confirm() {
		if (!pending || confirmingRef.current) return;
		if (pending.forcedReview && (pendingRef.current !== pending || isActivationLocked())) return;
		const { input, forcedReview } = pending;
		const onSettled = onSettledRef.current;
		if (!canExecute(input) || !isReviewIdentityCurrent(forcedReview)) {
			rejectChangedOrder();
			onSettled?.({ handedOff: false });
			return;
		}
		if (dontShowAgain && !forcedReview) setSkipOrderConfirmation(true);
		confirmingRef.current = true;
		setConfirming(forcedReview?.source ?? "manual");
		clearPending();
		try {
			await run(input, onSettled);
		} finally {
			confirmingRef.current = false;
			setConfirming(null);
		}
	}

	function cancel() {
		if (isConfirming) return;
		clearPending();
	}

	function clearPending() {
		setDontShowAgain(false);
		onSettledRef.current = undefined;
		pendingRef.current = null;
		activationLockStartedAtRef.current = null;
		setPending(null);
	}

	function rejectChangedOrder() {
		clearPending();
		toast.error(t`Order conditions changed before it was confirmed. Review the order and submit it again.`);
	}

	return {
		pending,
		isConfirming,
		isConfirmingAgentDraft: confirming === "ai-draft",
		dontShowAgain,
		setDontShowAgain,
		requestSubmit,
		confirm,
		cancel,
		isActivationLocked,
		restartActivationLock,
	};
}

function isOrderSubmitOutcome(value: unknown): value is OrderSubmitOutcome {
	return typeof value === "object" && value !== null && typeof (value as OrderSubmitOutcome).handedOff === "boolean";
}

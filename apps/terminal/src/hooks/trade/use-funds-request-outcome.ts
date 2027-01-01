import { useEffect, useLayoutEffect, useRef } from "react";
import { getGlobalModalOpening } from "@/stores/use-global-modal-store";

export interface FundsRequestAttempt {
	readonly scope: string;
	readonly opening: string | null;
	readonly close: () => void;
	started: boolean;
}

interface FundsRequestSettlement {
	/** The dialog that submitted the request is no longer mounted. */
	unmounted: boolean;
	/** The request reached the SDK, so its result is owed to the account that sent it, whatever is on screen now. */
	reports: boolean;
	/** The dialog is still mounted for the account that sent the request. */
	sameAccount: boolean;
	/** A started request whose opening is still on screen for the same account, also when its submission is stale. */
	closes: boolean;
}

/**
 * Who reports a funds request after the SDK call has started. A dialog can lose its request before the answer
 * arrives: the legal gate replaces the page's dialogs, the user navigates, or the account mode changes. Its
 * outcome is still owed to the account that sent it, so an attempt records the account scope (network and
 * owner) and the modal opening at the click, and `useExchange`'s `onRequestStart` marks it started.
 *
 * - `reports` is true for every started request. Whether another account, or none, is in front is not decided here:
 *   `accountOutcomeToast` with `waitsForAccount` shows the notice to its own account only, when it is back.
 * - `closes` is true only while the same opening is still shown to the same account.
 *   The Send, Transfer and Withdraw dialogs also close while the submission is current, whatever `closes` says: a
 *   dialog of the same kind opened again over a mounted one is closed with the old result (operator decision of
 *   2026-11-23, docs/confirmation-surfaces.md).
 * - A dialog that unmounts with a started request ends its opening in the store at once. A dialog mounted after
 *   that is a new opening, which the late answer does not close.
 *
 * Nothing here runs before the SDK call: an attempt that has not started keeps the dialog's own rules, and the
 * execution guards still fail it closed when the dialog unmounts.
 */
export function useFundsRequestOutcome(scope: string) {
	const scopeRef = useRef(scope);
	const mountedRef = useRef(false);
	const startedRef = useRef(new Set<FundsRequestAttempt>());
	useLayoutEffect(() => {
		scopeRef.current = scope;
	}, [scope]);
	useEffect(() => {
		const started = startedRef.current;
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			for (const attempt of started) {
				if (attempt.opening !== null && attempt.opening === getGlobalModalOpening()) attempt.close();
			}
		};
	}, []);

	function begin(close: () => void): FundsRequestAttempt {
		return { scope, opening: getGlobalModalOpening(), close, started: false };
	}

	function markStarted(attempt: FundsRequestAttempt | undefined): void {
		if (!attempt) return;
		attempt.started = true;
		startedRef.current.add(attempt);
	}

	function settle(attempt: FundsRequestAttempt): FundsRequestSettlement {
		startedRef.current.delete(attempt);
		const unmounted = !mountedRef.current;
		const sameScope = !unmounted && scopeRef.current === attempt.scope;
		return {
			unmounted,
			reports: attempt.started,
			sameAccount: sameScope,
			closes: attempt.started && sameScope && attempt.opening === getGlobalModalOpening(),
		};
	}

	return { begin, markStarted, settle };
}

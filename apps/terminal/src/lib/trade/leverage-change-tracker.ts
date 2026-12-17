/**
 * Leverage changes this page sent whose outcome is still open, kept outside React so that a layout
 * switch or a panel remount cannot forget one. While one is open, no reading of the exchange's
 * settings can be trusted to last until an order is sent.
 */

/** A signed action expires 15 seconds after signing (ADR 0045); after that an unanswered change cannot land. */
export const LEVERAGE_CHANGE_SETTLE_MS = 15_000;

interface OpenChanges {
	inFlight: number;
	/** `performance.now()` until which an unanswered change may still be applied. */
	unansweredUntil: number;
}

export interface LeverageChangeHandle {
	/** The SDK call that signs and sends the change started: from here a failure may still have applied it. */
	markSent: () => void;
	succeed: () => void;
	fail: (error: unknown) => void;
}

const changes = new Map<string, OpenChanges>();
let startedChanges = 0;

function isExplicitRejection(error: unknown): boolean {
	return error instanceof Error && error.name === "ApiRequestError";
}

export function beginLeverageChange(key: string): LeverageChangeHandle {
	startedChanges += 1;
	const open = changes.get(key) ?? { inFlight: 0, unansweredUntil: 0 };
	changes.set(key, open);
	open.inFlight += 1;
	let sent = false;
	let ended = false;

	function end(unanswered: boolean) {
		if (ended) return;
		ended = true;
		open.inFlight -= 1;
		if (unanswered) open.unansweredUntil = performance.now() + LEVERAGE_CHANGE_SETTLE_MS;
		hasOpenLeverageChange(key);
	}

	return {
		markSent: () => {
			sent = true;
		},
		succeed: () => end(false),
		fail: (error) => end(sent && !isExplicitRejection(error)),
	};
}

/**
 * How many leverage changes this page has started, for any account or market. An answer about the
 * current settings that was requested at one count says nothing once the count has moved, even when
 * the change has already succeeded and is no longer open.
 */
export function getLeverageChangeCount(): number {
	return startedChanges;
}

export function hasOpenLeverageChange(key: string): boolean {
	const open = changes.get(key);
	if (!open) return false;
	if (open.inFlight > 0 || performance.now() < open.unansweredUntil) return true;
	changes.delete(key);
	return false;
}

export function resetLeverageChangesForTests(): void {
	changes.clear();
}

import type { MarginMode } from "@/lib/trade/margin-mode";

/**
 * Leverage changes this page sent whose outcome is still open, kept outside React so that a layout
 * switch or a panel remount cannot forget one. While one is open, no reading of the exchange's
 * settings can be trusted to last until an order is sent.
 */

/** A signed action expires 15 seconds after signing (ADR 0045); after that an unanswered change cannot land. */
export const LEVERAGE_CHANGE_SETTLE_MS = 15_000;

export interface LeverageChangeSettings {
	mode: MarginMode;
	leverage: number;
}

interface OpenChange {
	/** What the change sets; `undefined` when its sender did not say, which counts as anything. */
	settings: LeverageChangeSettings | undefined;
	sent: boolean;
	/** `performance.now()` until which the change may still be applied. */
	openUntil: number;
}

export interface LeverageChangeHandle {
	/** The SDK call that signs and sends the change started: from here a failure may still have applied it. */
	markSent: () => void;
	succeed: () => void;
	fail: (error: unknown) => void;
}

const changes = new Map<string, Set<OpenChange>>();
let startedChanges = 0;

function isExplicitRejection(error: unknown): boolean {
	return error instanceof Error && error.name === "ApiRequestError";
}

function getOpenChanges(key: string): readonly OpenChange[] {
	const open = changes.get(key);
	if (!open) return [];
	for (const change of open) if (performance.now() >= change.openUntil) open.delete(change);
	if (open.size === 0) changes.delete(key);
	return [...open];
}

export function beginLeverageChange(key: string, settings?: LeverageChangeSettings): LeverageChangeHandle {
	startedChanges += 1;
	const change: OpenChange = { settings, sent: false, openUntil: Number.POSITIVE_INFINITY };
	const open = changes.get(key) ?? new Set();
	changes.set(key, open.add(change));
	let ended = false;

	function end(unanswered: boolean) {
		if (ended) return;
		ended = true;
		change.openUntil = unanswered ? performance.now() + LEVERAGE_CHANGE_SETTLE_MS : Number.NEGATIVE_INFINITY;
		getOpenChanges(key);
	}

	return {
		markSent: () => {
			change.sent = true;
		},
		succeed: () => end(false),
		fail: (error) => end(change.sent && !isExplicitRejection(error)),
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
	return getOpenChanges(key).length > 0;
}

/**
 * Whether a change this page sent has no answer yet and may still be applied with settings `keeps` does not
 * accept: an answer about the current settings does not hold while one is out.
 */
export function hasUnansweredLeverageChange(
	key: string,
	keeps: (settings: LeverageChangeSettings) => boolean,
): boolean {
	return getOpenChanges(key).some((change) => change.sent && !(change.settings && keeps(change.settings)));
}

export function resetLeverageChangesForTests(): void {
	changes.clear();
}

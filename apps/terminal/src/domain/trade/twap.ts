import Big from "big.js";
import { TWAP_MINUTES_MAX } from "@/config/trade";
import type { SubscriptionStatus } from "@/lib/hyperliquid";
import { toBig } from "@/lib/trade/numbers";

export const TWAP_RECONCILIATION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS = 2 * 60 * 1000;
export const TWAP_ACTIVE_RESERVATION_MAX_AGE_MS = TWAP_MINUTES_MAX * 60 * 1000;

export type TwapViewState = "disconnected" | "loading" | "error" | "stale" | "ready";

interface TwapViewStateInput {
	isConnected: boolean;
	status: SubscriptionStatus;
	hasData: boolean;
	isStale: boolean;
}

export interface TwapIntent {
	assetId: number;
	coin: string;
	side: "B" | "A";
	size: string;
	minutes: number;
	reduceOnly: boolean;
	randomize: boolean;
	stopPx?: string | null;
	trigger?: TwapTrigger | null;
}

export interface TwapTrigger {
	px: string;
	above: boolean;
}

export interface TwapStateLike {
	coin: string;
	side: "B" | "A";
	sz: string;
	minutes: number;
	reduceOnly: boolean;
	randomize: boolean;
	stopPx?: string | null;
	trigger?: TwapTrigger | null;
}

export function getTwapViewState(input: TwapViewStateInput): TwapViewState {
	if (!input.isConnected) return "disconnected";
	if (!input.hasData) return input.status === "error" ? "error" : "loading";
	if (input.status === "error" || input.isStale) return "stale";
	if (input.status !== "active") return "loading";
	return "ready";
}

export function matchesTwapIntent(intent: TwapIntent, state: TwapStateLike): boolean {
	return (
		intent.coin === state.coin &&
		intent.side === state.side &&
		intent.minutes === state.minutes &&
		intent.reduceOnly === state.reduceOnly &&
		intent.randomize === state.randomize &&
		areEqualNullableDecimals(intent.stopPx, state.stopPx) &&
		matchesTrigger(intent.trigger, state.trigger) &&
		areEqualDecimals(intent.size, state.sz)
	);
}

function areEqualNullableDecimals(left: string | null | undefined, right: string | null | undefined): boolean {
	if (left == null || right == null) return left == null && right == null;
	return areEqualDecimals(left, right);
}

function matchesTrigger(left: TwapTrigger | null | undefined, right: TwapTrigger | null | undefined): boolean {
	if (left == null || right == null) return left == null && right == null;
	return left.above === right.above && areEqualDecimals(left.px, right.px);
}

function areEqualDecimals(left: string, right: string): boolean {
	try {
		return new Big(left).eq(right);
	} catch {
		return false;
	}
}

export type TwapLifecycleStatus = "activated" | "waitingForTrigger" | "terminated" | "finished" | "stopped" | "error";

const TWAP_TERMINAL_STATUSES: ReadonlySet<TwapLifecycleStatus> = new Set([
	"terminated",
	"finished",
	"stopped",
	"error",
]);

export function isTerminalTwapStatus(status: string): boolean {
	return TWAP_TERMINAL_STATUSES.has(status as TwapLifecycleStatus);
}

/** One piece of evidence about a TWAP: a history event (with its time in seconds) or an active-list entry (without). */
export interface TwapLifecycleEvidence {
	status: TwapLifecycleStatus;
	time?: number;
}

/**
 * The current state of one TWAP from every piece of evidence about it. The newest history event
 * wins; within the same second an ending beats a running status; endings that disagree within the
 * same second leave the state unknown (null). The active list, which can lag, counts only without any
 * history event.
 */
export function selectTwapLifecycle<T extends TwapLifecycleEvidence>(evidence: readonly T[]): T | null {
	const events = evidence.filter((entry) => entry.time !== undefined);
	if (events.length === 0) return evidence[0] ?? null;
	const newest = Math.max(...events.map((entry) => entry.time ?? 0));
	const latest = events.filter((entry) => entry.time === newest);
	const endings = latest.filter((entry) => isTerminalTwapStatus(entry.status));
	if (new Set(endings.map((entry) => entry.status)).size > 1) return null;
	return endings[0] ?? latest.find((entry) => entry.status === "activated") ?? latest[0];
}

export type TwapActivation = { kind: "waiting"; trigger: TwapTrigger } | { kind: "running"; startedAt: number | null };

interface TwapActivationEvent {
	twapId?: number;
	time: number;
	status: { status: TwapLifecycleStatus };
}

/**
 * Whether a listed TWAP still waits for its trigger price, and when its running time began. The active list does not
 * say so: it shows a waiting TWAP like a running one, and its `timestamp` may be the creation time. An executed size
 * proves it runs; otherwise its own history decides, and without any it waits. `startedAt` is null for a running
 * trigger TWAP whose activation event is not known.
 */
export function getTwapActivation(
	twapId: number,
	state: Pick<TwapStateLike, "trigger"> & { executedSz: string; timestamp: number },
	history: readonly TwapActivationEvent[] | undefined,
): TwapActivation {
	if (!state.trigger) return { kind: "running", startedAt: state.timestamp };
	const events = (history ?? [])
		.filter((event) => event.twapId === twapId)
		.map((event) => ({ status: event.status.status, time: event.time }));
	const isWaiting = events.length === 0 || selectTwapLifecycle(events)?.status === "waitingForTrigger";
	if (isWaiting && !toBig(state.executedSz)?.gt(0)) return { kind: "waiting", trigger: state.trigger };
	const activatedAt = events.filter((event) => event.status === "activated").map((event) => event.time * 1000);
	return {
		kind: "running",
		startedAt: activatedAt.length > 0 ? Math.max(state.timestamp, Math.min(...activatedAt)) : null,
	};
}

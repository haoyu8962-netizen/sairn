import { describe, expect, it } from "vitest";
import {
	getTwapActivation,
	getTwapViewState,
	matchesTwapIntent,
	type TwapIntent,
	type TwapLifecycleStatus,
	type TwapStateLike,
} from "@/domain/trade/twap";

const intent: TwapIntent = {
	assetId: 7,
	coin: "xyz:GOLD",
	side: "B",
	size: "1.25",
	minutes: 30,
	reduceOnly: false,
	randomize: true,
	stopPx: null,
	trigger: null,
};

const state: TwapStateLike = {
	coin: "xyz:GOLD",
	side: "B",
	sz: "1.2500",
	minutes: 30,
	reduceOnly: false,
	randomize: true,
	stopPx: null,
	trigger: null,
};

describe("TWAP domain state", () => {
	it("distinguishes initial failures from stale snapshots", () => {
		expect(getTwapViewState({ isConnected: false, status: "error", hasData: false, isStale: false })).toBe(
			"disconnected",
		);
		expect(getTwapViewState({ isConnected: true, status: "subscribing", hasData: false, isStale: false })).toBe(
			"loading",
		);
		expect(getTwapViewState({ isConnected: true, status: "error", hasData: false, isStale: false })).toBe("error");
		expect(getTwapViewState({ isConnected: true, status: "error", hasData: true, isStale: false })).toBe("stale");
		expect(getTwapViewState({ isConnected: true, status: "active", hasData: true, isStale: true })).toBe("stale");
		expect(getTwapViewState({ isConnected: true, status: "active", hasData: true, isStale: false })).toBe("ready");
		expect(getTwapViewState({ isConnected: true, status: "subscribing", hasData: true, isStale: false })).toBe(
			"loading",
		);
		expect(getTwapViewState({ isConnected: true, status: "idle", hasData: true, isStale: false })).toBe("loading");
	});

	it("matches a TWAP using every exchange field while comparing size numerically", () => {
		expect(matchesTwapIntent(intent, state)).toBe(true);
		expect(matchesTwapIntent(intent, { ...state, coin: "GOLD" })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, side: "A" })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, sz: "1.26" })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, minutes: 60 })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, reduceOnly: true })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, randomize: false })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, stopPx: "100" })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, trigger: { px: "90", above: false } })).toBe(false);
		expect(matchesTwapIntent(intent, { ...state, sz: "invalid" })).toBe(false);
	});

	it("matches trigger and stop prices numerically without losing the trigger direction", () => {
		const conditionalIntent = { ...intent, stopPx: "80.0", trigger: { px: "100.00", above: true } };
		const conditionalState = { ...state, stopPx: "80", trigger: { px: "100", above: true } };

		expect(matchesTwapIntent(conditionalIntent, conditionalState)).toBe(true);
		expect(matchesTwapIntent(conditionalIntent, { ...conditionalState, stopPx: "81" })).toBe(false);
		expect(
			matchesTwapIntent(conditionalIntent, {
				...conditionalState,
				trigger: { ...conditionalState.trigger, above: false },
			}),
		).toBe(false);
	});
});

describe("TWAP activation", () => {
	const trigger = { px: "60000", above: false };
	const waiting = { kind: "waiting", trigger };
	const listed = { trigger, executedSz: "0.0", timestamp: 1_000_500 };

	function event(status: TwapLifecycleStatus, time: number, twapId = 42) {
		return { twapId, time, status: { status } };
	}

	function current(...events: ReturnType<typeof event>[]) {
		return { events, isCurrent: true };
	}

	function notCurrent(...events: ReturnType<typeof event>[]) {
		return { events, isCurrent: false };
	}

	it("waits while a current history does not say the trigger was hit", () => {
		expect(getTwapActivation(42, listed, current())).toEqual(waiting);
		expect(getTwapActivation(42, listed, current(event("waitingForTrigger", 1_000)))).toEqual(waiting);
		expect(getTwapActivation(42, listed, current(event("activated", 1_000, 7)))).toEqual(waiting);
	});

	it("does not say that it waits while the history is missing or no longer current", () => {
		const unknown = { kind: "unknown" };
		expect(getTwapActivation(42, listed, { events: undefined, isCurrent: false })).toEqual(unknown);
		expect(getTwapActivation(42, listed, notCurrent())).toEqual(unknown);
		expect(getTwapActivation(42, listed, notCurrent(event("waitingForTrigger", 1_000)))).toEqual(unknown);
		expect(getTwapActivation(42, listed, notCurrent(event("activated", 4_000)))).toEqual({
			kind: "running",
			startedAt: 4_000_000,
		});
	});

	it("starts at the activation event, also when it shares its second with the waiting one", () => {
		const running = { kind: "running", startedAt: 4_000_000 };
		expect(
			getTwapActivation(42, listed, current(event("activated", 4_000), event("waitingForTrigger", 1_000))),
		).toEqual(running);
		expect(
			getTwapActivation(42, listed, current(event("waitingForTrigger", 4_000), event("activated", 4_000))),
		).toEqual(running);
		expect(getTwapActivation(42, listed, current(event("activated", 1_000)))).toEqual({
			kind: "running",
			startedAt: listed.timestamp,
		});
	});

	it("runs once any size is executed, whatever the history still says, without guessing its start", () => {
		const executed = { ...listed, executedSz: "0.001" };
		const unknownStart = { kind: "running", startedAt: null };
		expect(getTwapActivation(42, executed, { events: undefined, isCurrent: false })).toEqual(unknownStart);
		expect(getTwapActivation(42, executed, current(event("waitingForTrigger", 1_000)))).toEqual(unknownStart);
	});

	it("does not call an ended TWAP waiting while the active list still names it", () => {
		expect(
			getTwapActivation(42, listed, current(event("terminated", 2_000), event("waitingForTrigger", 1_000))),
		).toEqual({ kind: "ended" });
	});

	it("keeps what was confirmed before its event left the history", () => {
		const confirmed = (facts: { activatedAt?: number; hasEnded: boolean }) => ({
			...current(event("finished", 9_000, 7)),
			confirmed: new Map([[42, facts]]),
		});
		expect(getTwapActivation(42, listed, confirmed({ activatedAt: 4_000_000, hasEnded: false }))).toEqual({
			kind: "running",
			startedAt: 4_000_000,
		});
		expect(getTwapActivation(42, listed, confirmed({ activatedAt: 4_000_000, hasEnded: true }))).toEqual({
			kind: "ended",
		});
		expect(getTwapActivation(7, listed, { ...confirmed({ hasEnded: true }), events: [] })).toEqual(waiting);
	});

	it("keeps the listed time of a TWAP without a trigger", () => {
		expect(getTwapActivation(42, { ...listed, trigger: null }, current(event("activated", 4_000)))).toEqual({
			kind: "running",
			startedAt: listed.timestamp,
		});
	});
});

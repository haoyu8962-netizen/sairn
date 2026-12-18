import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	beginLeverageChange,
	hasOpenLeverageChange,
	LEVERAGE_CHANGE_SETTLE_MS,
	resetLeverageChangesForTests,
} from "@/lib/trade/leverage-change-tracker";

const KEY = "mainnet:0x1111111111111111111111111111111111111111:perp:0:BTC";

function send() {
	const handle = beginLeverageChange(KEY);
	handle.markSent();
	return handle;
}

describe("leverage change tracker", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetLeverageChangesForTests();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("is open while a change is in flight, for its own account and market only", () => {
		expect(hasOpenLeverageChange(KEY)).toBe(false);
		const first = send();
		const second = send();
		expect(hasOpenLeverageChange(KEY)).toBe(true);
		expect(hasOpenLeverageChange("testnet:other")).toBe(false);
		first.succeed();
		first.succeed();
		expect(hasOpenLeverageChange(KEY)).toBe(true);
		second.succeed();
		expect(hasOpenLeverageChange(KEY)).toBe(false);
	});

	it("stays open after an unanswered change until the action has expired, whatever succeeds later", () => {
		send().fail(new Error("connection lost"));
		vi.advanceTimersByTime(1_000);
		send().succeed();
		vi.advanceTimersByTime(LEVERAGE_CHANGE_SETTLE_MS - 1_001);
		expect(hasOpenLeverageChange(KEY)).toBe(true);
		vi.advanceTimersByTime(1);
		expect(hasOpenLeverageChange(KEY)).toBe(false);
	});

	it.each([-3_600_000, 3_600_000])("does not follow a system clock that jumps by %d ms", (jump) => {
		send().fail(new Error("connection lost"));
		vi.setSystemTime(Date.now() + jump);
		expect(hasOpenLeverageChange(KEY)).toBe(true);
		vi.advanceTimersByTime(LEVERAGE_CHANGE_SETTLE_MS);
		expect(hasOpenLeverageChange(KEY)).toBe(false);
	});

	it("closes at once after an explicit rejection or a change stopped before it was sent", () => {
		send().fail(Object.assign(new Error("rejected"), { name: "ApiRequestError" }));
		expect(hasOpenLeverageChange(KEY)).toBe(false);
		beginLeverageChange(KEY).fail(new Error("guard"));
		expect(hasOpenLeverageChange(KEY)).toBe(false);
	});
});

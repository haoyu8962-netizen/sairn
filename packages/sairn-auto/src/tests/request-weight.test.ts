import { describe, expect, it } from "vitest";
import { RequestWeight, weightOf } from "../hyperliquid/request-weight.ts";
import { ManualClock } from "../testing/manual-clock.ts";
import { START } from "./harness.ts";

describe("what was asked in the last minute", () => {
	it("counts each question as the exchange does", () => {
		const weights = { l2Book: 2, orderStatus: 2, exchangeStatus: 2, userRole: 60, legalCheck: 20, spotMeta: 20 };
		for (const [type, weight] of Object.entries(weights)) expect(weightOf(type)).toBe(weight);
		for (const type of ["clearinghouseState", "spotClearinghouseState"]) expect(weightOf(type)).toBe(2);
	});

	it("leaves room below 750 and says when there is room again", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		expect(weight.waitForCapacity()).toBe(0);
		weight.add(400);
		clock.advance(10_000);
		weight.add(350);
		expect(weight.waitForCapacity()).toBe(0);
		clock.advance(5_000);
		weight.addFills(1);
		expect(weight.waitForCapacity()).toBe(45_000);
		clock.advance(44_999);
		expect(weight.waitForCapacity()).toBe(1);
		clock.advance(1);
		expect(weight.waitForCapacity()).toBe(0);
	});

	it("waits for as many of them as it takes", () => {
		const clock = new ManualClock(START);
		const weight = new RequestWeight(clock);
		for (let index = 0; index < 5; index += 1) {
			weight.add(300);
			clock.advance(1_000);
		}
		expect(weight.waitForCapacity()).toBe(57_000);
		weight.addFills(2_000);
		weight.add(100);
		expect(weight.waitForCapacity()).toBe(58_000);
	});
});

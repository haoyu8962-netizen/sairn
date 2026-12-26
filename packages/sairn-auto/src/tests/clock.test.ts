import { describe, expect, it } from "vitest";
import { ExchangeClock, momentOf, systemClock } from "../clock.ts";
import { withDeadline } from "../deadline.ts";
import { ManualClock } from "../testing/manual-clock.ts";

const EXCHANGE = 1_800_000_000_000;

function sampled(): { local: ManualClock; exchange: ExchangeClock } {
	const local = new ManualClock(1_700_000_000_000);
	const exchange = new ExchangeClock(local);
	expect(exchange.record(EXCHANGE, momentOf(local))).toBe(true);
	return { local, exchange };
}

describe("the exchange's time", () => {
	it("runs on from the sample, whatever this computer's date is", () => {
		const { local, exchange } = sampled();
		local.advance(1_234.5);
		expect(exchange.now()).toBe(EXCHANGE + 1_234);
	});

	it("is unknown without a sample and once the sample is over a minute old", () => {
		expect(new ExchangeClock(new ManualClock(0)).now()).toBeNull();
		const { local, exchange } = sampled();
		local.advance(60_000);
		expect(exchange.now()).toBe(EXCHANGE + 60_000);
		local.advance(1);
		expect(exchange.now()).toBeNull();
	});

	it("is unknown when the two local clocks moved apart by more than a second", () => {
		for (const shift of [1_001, -1_001]) {
			const { local, exchange } = sampled();
			local.shiftWall(shift);
			expect(exchange.now()).toBeNull();
		}
		const { local, exchange } = sampled();
		local.shiftWall(1_000);
		expect(exchange.now()).toBe(EXCHANGE);
	});

	it("keeps the last good sample when a new one took too long, jumped or makes no sense", () => {
		const { local, exchange } = sampled();
		const slow = momentOf(local);
		local.advance(2_001);
		expect(exchange.record(EXCHANGE + 99_999, slow)).toBe(false);
		const jumped = momentOf(local);
		local.shiftWall(-1_500);
		expect(exchange.record(EXCHANGE + 99_999, jumped)).toBe(false);
		local.shiftWall(1_500);
		for (const value of [Number.NaN, 0, -1, 1.5, Number.POSITIVE_INFINITY]) {
			expect(exchange.record(value, momentOf(local))).toBe(false);
		}
		expect(exchange.now()).toBe(EXCHANGE + 2_001);
	});
});

describe("a deadline", () => {
	it("passes the answer or the failure on and leaves no timer behind", async () => {
		const local = new ManualClock(0);
		await expect(withDeadline(local, 10, async () => "yes")).resolves.toBe("yes");
		await expect(
			withDeadline(local, 10, () => {
				throw new Error("at once");
			}),
		).rejects.toThrow("at once");
		expect(local.pendingTimers).toBe(0);
	});

	it("ends and aborts what takes longer", async () => {
		const local = new ManualClock(0);
		let signal: AbortSignal | null = null;
		const waiting = withDeadline(local, 10, (given) => {
			signal = given;
			return new Promise(() => undefined);
		});
		local.advance(9);
		expect(signal).toMatchObject({ aborted: false });
		local.advance(1);
		await expect(waiting).rejects.toThrow("within 10 ms");
		expect(signal).toMatchObject({ aborted: true });
	});

	it("works with this computer's own timer", async () => {
		await expect(withDeadline(systemClock, 5, () => new Promise(() => undefined))).rejects.toThrow("within 5 ms");
		expect(Math.abs(systemClock.wallNow() - Date.now())).toBeLessThan(1_000);
	});
});

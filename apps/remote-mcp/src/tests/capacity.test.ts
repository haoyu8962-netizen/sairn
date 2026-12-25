import { describe, expect, test } from "vitest";
import { type Load, simulate } from "./capacity-model.ts";

const DEPLOYMENT = new URL("../../../../deploy/remote-mcp/config.mjs", import.meta.url).href;
const { FUNCTION_SETTINGS } = (await import(DEPLOYMENT)) as { FUNCTION_SETTINGS: { reservedConcurrency: number } };
const concurrency = FUNCTION_SETTINGS.reservedConcurrency;

const MINUTE = 60_000;
/** One address of the internet for all instances: how many there are is up to AWS, so no more is relied on. */
const OFFICIAL: Load["upstream"] = { kind: "official", addresses: 1 };

/** The capacity that ADR 0071 states, in the model. It is no measurement of the address that is online. */
describe("people who look at their account and have an order drafted", () => {
	test("a thousand within a minute, with a source that answers 125 requests a second", async () => {
		const upstream = { kind: "source", requestsPerSecond: 125 } as const;
		const outcome = await simulate({ people: 1_000, withinMs: MINUTE, concurrency, upstream });
		expect(outcome.otherFailures).toEqual([]);
		expect(outcome.linked).toBeGreaterThanOrEqual(990);
		expect(outcome.busiestSecond).toBeLessThanOrEqual(125);
		expect(outcome.busiest).toBeLessThanOrEqual(concurrency / 2);
	}, 60_000);

	test("five hundred within a minute, with a source that answers 50 requests a second", async () => {
		const upstream = { kind: "source", requestsPerSecond: 50 } as const;
		const outcome = await simulate({ people: 500, withinMs: MINUTE, concurrency, upstream });
		expect(outcome.linked).toBeGreaterThanOrEqual(495);
	}, 60_000);

	test("a hundred and fifty within five minutes, from one address at the official interface", async () => {
		const outcome = await simulate({ people: 150, withinMs: 5 * MINUTE, concurrency, upstream: OFFICIAL });
		expect(outcome.linked).toBe(150);
	}, 60_000);

	test("more than a source answers costs those it turns away, and nobody else", async () => {
		const upstream = { kind: "source", requestsPerSecond: 50 } as const;
		const outcome = await simulate({ people: 1_000, withinMs: MINUTE, concurrency, upstream });
		expect(outcome.otherFailures).toEqual([]);
		expect(outcome.refusedByLambda).toBe(0);
		expect(outcome.linked).toBeGreaterThanOrEqual(800);
	}, 60_000);

	test("the model turns people away where the limits are", async () => {
		const crowd = await simulate({ people: 300, withinMs: MINUTE, concurrency, upstream: OFFICIAL });
		expect(crowd.refusedUpstream).toBeGreaterThan(150);
		const upstream = { kind: "source", requestsPerSecond: 125 } as const;
		const rush = await simulate({ people: 300, withinMs: 100, concurrency: 20, upstream });
		expect(rush.refusedByLambda).toBeGreaterThan(150);
	}, 60_000);
});

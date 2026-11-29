import type { InfoClient, UserFundingResponse, UserTwapSliceFillsResponse } from "@nktkas/hyperliquid";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchFundingHistoryWindow } from "@/hooks/trade/use-funding-history";
import {
	clearHistoryWalkPacersForTests,
	createHistoryWalkPacer,
	getHistoryWalkPacer,
	HISTORY_WALK_WEIGHT_PER_MINUTE,
	requestPacedBaseWeightPage,
	requestPacedItemWeightedPage,
} from "@/lib/trade/history-walk-pacer";
import { getItemWeightedInfoRequestWeight, INFO_REST_WEIGHT_LIMIT_PER_MINUTE } from "@/lib/trade/info-weight-pacer";
import { fetchUserTwapSliceFillHistory } from "@/lib/trade/user-fills";

const ADDRESS = "0x1111111111111111111111111111111111111111" as const;
const START_TIME = 1_700_000_000_000;
const FUNDING_PAGE_SIZE = 500;
const TWAP_PAGE_SIZE = 2_000;

interface RecordedRequest {
	time: number;
	weight: number;
}

function createPacingClock() {
	let time = 0;
	const waits: number[] = [];
	return {
		now: () => time,
		wait: async (delayMs: number, _signal: AbortSignal) => {
			waits.push(delayMs);
			time += delayMs;
		},
		waits,
	};
}

function createRestFunding(time: number): UserFundingResponse[number] {
	return {
		delta: { coin: "BTC", fundingRate: "0.0001", nSamples: null, szi: "1", type: "funding", usdc: "0.1" },
		hash: `0x${time.toString(16).padStart(64, "0")}`,
		time,
	};
}

function createSliceFill(id: number, time: number): UserTwapSliceFillsResponse[number] {
	return {
		fill: {
			closedPnl: "0.0",
			coin: "BTC",
			crossed: true,
			dir: "Open Long",
			fee: "0.01",
			feeToken: "USDC",
			hash: `0x${"0".repeat(64)}`,
			oid: id,
			px: "63000",
			side: "B",
			startPosition: "0.0",
			sz: "0.01",
			tid: id,
			time,
			twapId: null,
		},
		twapId: 7,
	};
}

function serveFundingWindow(count: number, clock: { now: () => number }, requests: RecordedRequest[]) {
	const entries = Array.from({ length: count }, (_, index) => createRestFunding(START_TIME + index + 1));
	const userFunding = vi.fn(async ({ endTime, startTime }: { endTime: number; startTime: number }) => {
		const page = entries
			.filter((entry) => entry.time >= startTime && entry.time <= endTime)
			.slice(0, FUNDING_PAGE_SIZE);
		requests.push({ time: clock.now(), weight: getItemWeightedInfoRequestWeight(page.length) });
		return page;
	});
	return { info: { userFunding } as unknown as InfoClient, userFunding };
}

function getLargestWindowWeight(requests: readonly RecordedRequest[]): number {
	let largest = 0;
	for (const request of requests) {
		const windowWeight = requests
			.filter((other) => other.time > request.time - 60_000 && other.time <= request.time)
			.reduce((sum, other) => sum + other.weight, 0);
		largest = Math.max(largest, windowWeight);
	}
	return largest;
}

describe("history walk pacing", () => {
	afterEach(() => {
		clearHistoryWalkPacersForTests();
	});

	it("keeps the shared history budget below the per-IP REST limit", () => {
		expect(HISTORY_WALK_WEIGHT_PER_MINUTE).toBe((INFO_REST_WEIGHT_LIMIT_PER_MINUTE * 3) / 5);
	});

	it("paces a funding window so no minute spends more than the shared history budget", async () => {
		const clock = createPacingClock();
		const requests: RecordedRequest[] = [];
		const { info, userFunding } = serveFundingWindow(15_000, clock, requests);

		const fundings = await fetchFundingHistoryWindow(
			info,
			ADDRESS,
			START_TIME,
			START_TIME + 1_000_000,
			new AbortController().signal,
			createHistoryWalkPacer(clock),
		);

		expect(userFunding).toHaveBeenCalledTimes(31);
		expect(getLargestWindowWeight(requests)).toBeLessThanOrEqual(HISTORY_WALK_WEIGHT_PER_MINUTE);
		expect(requests.filter((request) => request.time === 0)).toHaveLength(16);
		expect(clock.waits.length).toBeGreaterThan(0);
		expect(fundings).toHaveLength(15_000);
		expect(fundings[0]?.time).toBe(START_TIME + 15_000);
		expect(fundings.at(-1)?.time).toBe(START_TIME + 1);
	});

	it("lets a funding window and a TWAP export that share one pacer spend the budget together", async () => {
		const clock = createPacingClock();
		const pacer = createHistoryWalkPacer(clock);
		const requests: RecordedRequest[] = [];
		const { info } = serveFundingWindow(15_000, clock, requests);
		const sliceFills = Array.from({ length: 12_001 }, (_, index) => createSliceFill(index + 1, index + 1));
		const requestTwapPage = vi.fn(async (startTime: number, endTime: number, _signal: AbortSignal) => {
			const page = sliceFills
				.filter((entry) => entry.fill.time >= startTime && entry.fill.time <= endTime)
				.slice(0, TWAP_PAGE_SIZE);
			requests.push({ time: clock.now(), weight: getItemWeightedInfoRequestWeight(page.length) });
			return page;
		});

		await Promise.all([
			fetchFundingHistoryWindow(info, ADDRESS, START_TIME, START_TIME + 1_000_000, new AbortController().signal, pacer),
			fetchUserTwapSliceFillHistory(requestTwapPage, {
				endTime: 1_000_000,
				pacer,
				signal: new AbortController().signal,
			}),
		]);

		expect(requestTwapPage).toHaveBeenCalledTimes(8);
		// The check is not a reservation: two walks may both pass it before either records, so the
		// window can exceed the budget by at most one page of the largest walk.
		expect(getLargestWindowWeight(requests)).toBeLessThanOrEqual(
			HISTORY_WALK_WEIGHT_PER_MINUTE + getItemWeightedInfoRequestWeight(TWAP_PAGE_SIZE),
		);
	});

	it("records a returned page at its item-weighted cost and any other attempt at the reserve", async () => {
		const pacer = {
			acquire: vi.fn(async (_signal: AbortSignal, _reserveWeight?: number) => {}),
			record: vi.fn((_weight: number) => {}),
		};
		const signal = new AbortController().signal;

		await requestPacedItemWeightedPage(pacer, FUNDING_PAGE_SIZE, async () => Array.from({ length: 21 }), signal);
		await expect(
			requestPacedItemWeightedPage(
				pacer,
				FUNDING_PAGE_SIZE,
				async () => {
					throw new Error("rate limited");
				},
				signal,
			),
		).rejects.toThrow("rate limited");

		expect(pacer.acquire.mock.calls).toEqual([
			[signal, 45],
			[signal, 45],
		]);
		expect(pacer.record.mock.calls).toEqual([[22], [45]]);
	});

	it("checks and records an endpoint that is not item-weighted at the base Info weight, whatever it returns", async () => {
		const pacer = {
			acquire: vi.fn(async (_signal: AbortSignal, _reserveWeight?: number) => {}),
			record: vi.fn((_weight: number) => {}),
		};
		const signal = new AbortController().signal;

		await requestPacedBaseWeightPage(pacer, async () => Array.from({ length: 2_000 }), signal);
		await expect(
			requestPacedBaseWeightPage(
				pacer,
				async () => {
					throw new Error("rate limited");
				},
				signal,
			),
		).rejects.toThrow("rate limited");

		expect(pacer.acquire.mock.calls).toEqual([
			[signal, 20],
			[signal, 20],
		]);
		expect(pacer.record.mock.calls).toEqual([[20], [20]]);
	});

	it("shares one history pacer per network for the life of the tab", () => {
		const mainnetPacer = getHistoryWalkPacer("mainnet");

		expect(getHistoryWalkPacer("mainnet")).toBe(mainnetPacer);
		expect(getHistoryWalkPacer("testnet")).not.toBe(mainnetPacer);
	});
});

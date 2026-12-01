import type { InfoClient } from "@nktkas/hyperliquid";
import { describe, expect, it, vi } from "vitest";
import { fetchRecentAccountLedgerUpdates } from "@/hooks/trade/use-account-ledger";
import { HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, requestPacedItemWeightedPage } from "@/lib/trade/history-walk-pacer";
import { createInfoWeightPacer, getItemWeightedInfoRequestWeight } from "@/lib/trade/info-weight-pacer";
import { fetchMarketFundingHistory, MARKET_FUNDING_HISTORY_PAGE_LIMIT } from "@/lib/trade/market-funding-history";

const USER = "0x1111111111111111111111111111111111111111" as const;

function createClock() {
	let time = 0;
	const waits: number[] = [];
	return {
		now: () => time,
		wait: vi.fn(async (delayMs: number, _signal: AbortSignal) => {
			waits.push(delayMs);
			time += delayMs;
		}),
		waits,
	};
}

function createSpyPacer() {
	return {
		acquire: vi.fn(async (_signal: AbortSignal, _reserve?: number) => {}),
		record: vi.fn((_weight: number) => {}),
	};
}

function fundingRow(time: number) {
	return { coin: "BTC", fundingRate: "0.0000125", premium: "0.0001", time };
}

describe("history-page-reads-share-rest-budget", () => {
	it("reserves weight when a request is let through, so a concurrent request waits for it", async () => {
		const clock = createClock();
		const pacer = createInfoWeightPacer({ ...clock, reserveWeight: 60, weightPerWindow: 100 });
		const signal = new AbortController().signal;

		await Promise.all([pacer.reserve(signal, 60), pacer.reserve(signal, 60)]);

		expect(clock.waits).toEqual([60_000]);
	});

	it("settles a reservation at the weight the response actually cost", async () => {
		const clock = createClock();
		const pacer = createInfoWeightPacer({ ...clock, reserveWeight: 60, weightPerWindow: 100 });
		const signal = new AbortController().signal;

		const reservation = await pacer.reserve(signal, 60);
		reservation.settle(20);
		await pacer.reserve(signal, 60);

		expect(clock.waits).toEqual([]);
	});

	it("settles each reservation by its own handle, whatever order the responses arrive in", async () => {
		const clock = createClock();
		const pacer = createInfoWeightPacer({ ...clock, reserveWeight: 120, weightPerWindow: 720 });
		const signal = new AbortController().signal;
		pacer.record(580);
		const fills = await pacer.reserve(signal, 120);
		const ledger = await pacer.reserve(signal, 20);

		ledger.settle(20);
		await pacer.reserve(signal, 100);
		expect(clock.waits).toEqual([60_000]);

		fills.settle(120);
	});

	it("releases only its own reservation when a request is cancelled before it is sent", async () => {
		const clock = createClock();
		const pacer = createInfoWeightPacer({ ...clock, reserveWeight: 120, weightPerWindow: 140 });
		const signal = new AbortController().signal;
		await pacer.reserve(signal, 120);
		const cancelled = await pacer.reserve(signal, 20);

		cancelled.release();
		cancelled.release();
		await pacer.reserve(signal, 20);
		expect(clock.waits).toEqual([]);
		await pacer.reserve(signal, 1);
		expect(clock.waits).toEqual([60_000]);
	});

	it("releases a reservation whose request was cancelled before it was sent", async () => {
		const clock = createClock();
		const pacer = createInfoWeightPacer({ ...clock, reserveWeight: 45, weightPerWindow: 45 });
		const controller = new AbortController();
		controller.abort();
		const request = vi.fn(async () => [] as unknown[]);

		await expect(requestPacedItemWeightedPage(pacer, 500, request, controller.signal)).rejects.toMatchObject({
			name: "AbortError",
		});
		await pacer.reserve(new AbortController().signal, 45);

		expect(request).not.toHaveBeenCalled();
		expect(clock.waits).toEqual([]);
	});

	it("paces every market funding page, retry included, through the history pacer", async () => {
		const pacer = createSpyPacer();
		const rateLimited = Object.assign(new Error("rate limited"), {
			response: { headers: { get: () => null }, status: 429 },
		});
		const fundingHistory = vi
			.fn()
			.mockRejectedValueOnce(rateLimited)
			.mockResolvedValueOnce([fundingRow(1_000), fundingRow(2_000)]);
		const wait = vi.fn(async (_delayMs: number, _signal: AbortSignal) => {});

		const rows = await fetchMarketFundingHistory({
			coin: "BTC",
			info: { fundingHistory } as unknown as Pick<InfoClient, "fundingHistory">,
			now: 3_000,
			pacer,
			range: "1d",
			signal: new AbortController().signal,
			wait,
		});

		expect(rows).toHaveLength(2);
		expect(pacer.acquire.mock.calls.map((call) => call[1])).toEqual([
			getItemWeightedInfoRequestWeight(MARKET_FUNDING_HISTORY_PAGE_LIMIT),
			getItemWeightedInfoRequestWeight(MARKET_FUNDING_HISTORY_PAGE_LIMIT),
		]);
		expect(pacer.record.mock.calls).toEqual([
			[getItemWeightedInfoRequestWeight(MARKET_FUNDING_HISTORY_PAGE_LIMIT)],
			[getItemWeightedInfoRequestWeight(2)],
		]);
		expect(wait).toHaveBeenCalledWith(HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, expect.anything());
	});

	it("paces every ordinary account ledger page at the base Info weight", async () => {
		const pacer = createSpyPacer();
		const userNonFundingLedgerUpdates = vi.fn().mockResolvedValue([]);

		await fetchRecentAccountLedgerUpdates(
			{ userNonFundingLedgerUpdates } as unknown as InfoClient,
			USER,
			new AbortController().signal,
			pacer,
		);

		expect(userNonFundingLedgerUpdates).toHaveBeenCalledTimes(1);
		expect(pacer.acquire.mock.calls.map((call) => call[1])).toEqual([20]);
		expect(pacer.record.mock.calls).toEqual([[20]]);
	});
});

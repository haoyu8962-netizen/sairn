import type { HistoricalOrdersResponse, TwapHistoryResponse } from "@nktkas/hyperliquid";
import { describe, expect, it } from "vitest";
import {
	buildOrderHistoryEntries,
	getOrderHistoryStatusCategory,
	getOrderHistoryTriggerPrice,
	getTwapAverageFillPrice,
	getTwapHistoryDurationMs,
	getTwapHistoryTimeMs,
	isValidTwapHistoryItem,
	mergeTwapHistoryEventSources,
	mergeTwapHistorySources,
} from "@/lib/trade/order-history";

function createOrderEntry(): HistoricalOrdersResponse[number] {
	return {
		order: {
			children: [],
			cloid: null,
			coin: "BTC",
			isPositionTpsl: false,
			isTrigger: false,
			limitPx: "63000",
			oid: 42,
			orderType: "Limit",
			origSz: "0.01",
			reduceOnly: false,
			side: "B",
			sz: "0",
			tif: "Gtc",
			timestamp: 1_700_000_000_000,
			triggerCondition: "N/A",
			triggerPx: "0",
		},
		status: "filled",
		statusTimestamp: 1_700_000_002_000,
	};
}

function createTwapEntry(overrides: Partial<TwapHistoryResponse[number]> = {}): TwapHistoryResponse[number] {
	return {
		state: {
			coin: "ETH",
			executedNtl: "700",
			executedSz: "0.2",
			minutes: 10,
			randomize: false,
			reduceOnly: true,
			side: "A",
			stopPx: null,
			sz: "0.5",
			timestamp: 1_700_000_001_000,
			trigger: { above: false, px: "3400" },
			user: "0x1111111111111111111111111111111111111111",
		},
		status: { status: "activated" },
		time: 1_700_000_003,
		twapId: 7,
		...overrides,
	};
}

describe("order history normalization", () => {
	it("combines ordinary and TWAP histories in update order", () => {
		const twap = createTwapEntry();
		const entries = buildOrderHistoryEntries([createOrderEntry()], [twap]);

		expect(entries.map((entry) => entry.kind)).toEqual(["twap", "order"]);
		expect(entries[0]).toMatchObject({
			coin: "ETH",
			key: "twap:7",
			reduceOnly: true,
			type: "twap",
			updatedAt: 1_700_000_003_000,
		});
		expect(getTwapHistoryTimeMs(twap)).toBe(1_700_000_003_000);
		expect(getOrderHistoryStatusCategory(entries[0] as (typeof entries)[number])).toBe("open");
		expect(getOrderHistoryTriggerPrice(entries[0] as (typeof entries)[number])).toBe("3400");
	});

	it("replaces a REST TWAP status with its newer realtime lifecycle event", () => {
		const active = createTwapEntry();
		const finished = createTwapEntry({ status: { status: "finished" }, time: 1_700_000_004 });

		expect(mergeTwapHistorySources([active], [finished])).toEqual([finished]);
		const [entry] = buildOrderHistoryEntries([], [finished]);
		expect(entry && getOrderHistoryStatusCategory(entry)).toBe("filled");
	});

	it("twap_reconciliation_keeps_latest_terminal_event: keeps an ending over a running status of the same second", () => {
		const active = createTwapEntry({ time: 1_700_000_004 });
		const terminated = createTwapEntry({ status: { status: "terminated" }, time: 1_700_000_004 });

		expect(mergeTwapHistorySources([terminated], [active])).toEqual([terminated]);
		expect(mergeTwapHistorySources([active], [terminated])).toEqual([terminated]);
		expect(mergeTwapHistorySources([terminated], [createTwapEntry({ time: 1_700_000_005 })])).toEqual([
			createTwapEntry({ time: 1_700_000_005 }),
		]);
	});

	it("preserves lifecycle events and reports planned or elapsed runtime", () => {
		const state = { ...createTwapEntry().state, trigger: null };
		const active = createTwapEntry({ state });
		const finished = createTwapEntry({ state, status: { status: "finished" }, time: 1_700_000_004 });

		expect(mergeTwapHistoryEventSources([active], [active, finished])).toEqual([finished, active]);
		expect(getTwapHistoryDurationMs(active, new Map())).toBe(600_000);
		expect(getTwapHistoryDurationMs(finished, new Map())).toBe(3_000);
	});

	it("measures an ended trigger TWAP from its activation and not from its creation", () => {
		const ended = createTwapEntry({ status: { status: "finished" }, time: 1_700_004_500 });

		expect(getTwapHistoryDurationMs(ended, new Map([[7, 1_700_002_700_000]]))).toBe(30 * 60_000);
		expect(getTwapHistoryDurationMs(ended, new Map([[7, 1_700_000_000_000]]))).toBe(4_499_000);
		expect(getTwapHistoryDurationMs(ended, new Map([[8, 1_700_002_700_000]]))).toBeNull();
		expect(getTwapHistoryDurationMs({ ...ended, twapId: undefined }, new Map([[7, 1_700_002_700_000]]))).toBeNull();
	});

	it("keeps the planned running time of a TWAP that waits for its trigger", () => {
		const waiting = createTwapEntry({ status: { status: "waitingForTrigger" } });
		expect(getTwapHistoryDurationMs(waiting, new Map())).toBe(600_000);
	});

	it("computes TWAP average execution price with decimal arithmetic", () => {
		expect(getTwapAverageFillPrice(createTwapEntry())).toBe("3500");
		expect(
			getTwapAverageFillPrice(createTwapEntry({ state: { ...createTwapEntry().state, executedSz: "0" } })),
		).toBeNull();
	});

	it("rejects unsupported TWAP lifecycle statuses", () => {
		expect(isValidTwapHistoryItem(createTwapEntry())).toBe(true);
		expect(isValidTwapHistoryItem(createTwapEntry({ status: { status: "paused" } as never }))).toBe(false);
		expect(isValidTwapHistoryItem(createTwapEntry({ time: Number.MAX_SAFE_INTEGER }))).toBe(false);
	});
});

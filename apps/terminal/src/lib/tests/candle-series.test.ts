import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCandleSeries } from "@/lib/chart/candle-series";
import type { Bar } from "@/types/charting_library";

const MINUTE_MS = 60_000;
const START = Date.UTC(2026, 11, 1, 10);

function bar(minute: number, close: number, volume: number): Bar {
	return { time: START + minute * MINUTE_MS, open: 100, high: close + 5, low: 95, close, volume };
}

// The library keeps its own list: a bar with the newest time replaces it, a newer one is appended, an older one is
// refused. The exchange answers with what it knew when the request was sent.
function setup(seen?: Parameters<typeof createCandleSeries>[0]["seen"]) {
	const exchange = new Map<number, Bar>();
	const library: Bar[] = [];
	const requests: Array<{ from: number; answer: () => Promise<void>; fail: () => Promise<void> }> = [];
	const state = { canRequest: true };
	const onReload = vi.fn();
	const onBar = vi.fn((next: Bar) => {
		const newest = library.at(-1);
		if (newest && next.time < newest.time) throw new Error("time order violation");
		if (newest?.time === next.time) library.pop();
		library.push({ ...next });
		Object.assign(next, { time: 0, close: -1, volume: Number.MAX_VALUE });
	});
	const fetchFrom = vi.fn((from: number) => {
		const snapshot = [...exchange.values()]
			.filter((item) => item.time >= from)
			.sort((a, b) => a.time - b.time)
			.map((item) => ({ ...item }));
		return new Promise<Bar[]>((resolve, reject) => {
			const settle = async (finish: () => void) => {
				finish();
				await vi.advanceTimersByTimeAsync(0);
			};
			requests.push({
				from,
				answer: () => settle(() => resolve(snapshot)),
				fail: () => settle(() => reject(new Error("network down"))),
			});
		});
	});
	const series = createCandleSeries({ canRequest: () => state.canRequest, fetchFrom, seen });
	return {
		exchange: (...bars: Bar[]) => {
			for (const item of bars) exchange.set(item.time, item);
		},
		exchanges: exchange,
		fetchFrom,
		library,
		load: (...bars: Bar[]) => {
			library.push(...bars.map((item) => ({ ...item })));
			const newest = bars.at(-1);
			series.load(newest && { ...newest }, Date.now());
		},
		onBar,
		onReload,
		open: () => series.open(onBar, onReload),
		requests,
		series,
		state,
	};
}

describe("candle series", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: START });
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("needs no request when a frame confirms the newest loaded bar", () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();

		chart.series.push(bar(0, 102, 2));
		chart.series.push(bar(0, 103, 3));
		chart.series.push(bar(1, 104, 1));
		chart.series.push(bar(2, 105, 1));

		expect(chart.library).toEqual([bar(0, 103, 3), bar(1, 104, 1), bar(2, 105, 1)]);
		expect(chart.fetchFrom).not.toHaveBeenCalled();
		expect(chart.onReload).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("fills in the final values of a bar that closed before the first frame", async () => {
		const chart = setup();
		chart.load(bar(-1, 99, 9), bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));

		chart.series.push(bar(1, 110, 1));
		chart.series.push(bar(1, 111, 2));

		expect(chart.library).toEqual([bar(-1, 99, 9), bar(0, 101, 1)]);
		expect(chart.requests.map((request) => request.from)).toEqual([START]);

		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(-1, 99, 9), bar(0, 109, 8), bar(1, 111, 2)]);
		expect(chart.onBar.mock.calls).toHaveLength(3);

		chart.series.push(bar(2, 112, 1));
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.library.at(-1)).toEqual(bar(2, 112, 1));
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		expect(chart.onReload).not.toHaveBeenCalled();
	});

	it("fills in every bar between the history and a first frame several bars later", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 7), bar(2, 120, 6), bar(3, 130, 1));

		chart.series.push(bar(3, 130, 1));
		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 7), bar(2, 120, 6), bar(3, 130, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it("keeps checking the newest bar after the repair, because the snapshot is older than the frame", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		chart.exchange(bar(1, 119, 9), bar(2, 120, 1));

		chart.series.push(bar(2, 120, 1));
		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 119, 9), bar(2, 120, 1)]);
		expect(chart.requests.map((request) => request.from)).toEqual([START, START + MINUTE_MS]);
	});

	it("ignores an older bar and a bar of the same time with less volume", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 5));
		chart.open();

		chart.series.push(bar(0, 90, 4));
		chart.series.push(bar(-1, 80, 50));
		expect(chart.library).toEqual([bar(0, 101, 5)]);
		expect(chart.onBar).not.toHaveBeenCalled();

		chart.series.push(bar(0, 102, 5));
		chart.series.push(bar(1, 103, 3));
		chart.series.push(bar(0, 70, 60));
		expect(chart.library).toEqual([bar(0, 102, 5), bar(1, 103, 3)]);

		chart.exchange(bar(1, 60, 2), bar(2, 104, 1));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([bar(0, 102, 5), bar(1, 103, 3), bar(2, 104, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it("asks again after one second while the server is behind the stream", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 105, 4));

		chart.series.push(bar(1, 110, 1));
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([bar(0, 105, 4)]);

		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		await vi.advanceTimersByTimeAsync(999);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);

		chart.series.push(bar(1, 112, 3));
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 112, 3)]);
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
		expect(chart.onReload).not.toHaveBeenCalled();
	});

	it("waits longer before each repeat while the server stays behind the stream", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 105, 4));
		chart.series.push(bar(1, 110, 1));

		for (const [index, delayMs] of [1_000, 2_000, 4_000, 5_000, 5_000].entries()) {
			await chart.requests[index]?.answer();
			await vi.advanceTimersByTimeAsync(delayMs - 1);
			expect(chart.fetchFrom).toHaveBeenCalledTimes(index + 1);
			await vi.advanceTimersByTimeAsync(1);
			expect(chart.fetchFrom).toHaveBeenCalledTimes(index + 2);
		}

		chart.series.interrupt();
		chart.exchange(bar(0, 109, 8), bar(1, 112, 3));
		chart.series.interrupt();
		await chart.requests[7]?.answer();
		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 112, 3)]);

		chart.series.push(bar(2, 120, 1));
		await chart.requests[8]?.answer();
		await vi.advanceTimersByTimeAsync(999);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(9);
		await vi.advanceTimersByTimeAsync(1);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(10);
	});

	it("asks again after one second when the answer does not hold the newest loaded bar yet", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.interrupt();
		await chart.requests[0]?.answer();

		chart.exchange(bar(0, 109, 8));
		await vi.advanceTimersByTimeAsync(1_000);
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8)]);
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
	});

	it("asks again five seconds after a failed request and keeps the loaded bars meanwhile", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.push(bar(1, 110, 1));
		await chart.requests[0]?.fail();

		await vi.advanceTimersByTimeAsync(4_999);
		chart.series.resume();
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		expect(chart.library).toEqual([bar(0, 101, 1)]);

		await vi.advanceTimersByTimeAsync(1);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("sends nothing while requests are not allowed and exactly one request once they are", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.state.canRequest = false;

		chart.series.interrupt();
		chart.series.push(bar(1, 110, 1));
		chart.series.resume();
		await vi.advanceTimersByTimeAsync(10 * MINUTE_MS);
		expect(chart.fetchFrom).not.toHaveBeenCalled();
		expect(chart.library).toEqual([bar(0, 101, 1)]);

		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.state.canRequest = true;
		chart.series.resume();
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		await chart.requests[0]?.answer();
		chart.series.resume();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it("waits for a resume when requests stop being allowed before a retry is due", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.interrupt();
		await chart.requests[0]?.fail();
		chart.state.canRequest = false;
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		expect(vi.getTimerCount()).toBe(0);

		chart.exchange(bar(0, 109, 8));
		chart.state.canRequest = true;
		chart.series.resume();
		await chart.requests[1]?.answer();
		expect(chart.library).toEqual([bar(0, 109, 8)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
	});

	it("withdraws the confirmation when the stream is interrupted", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.push(bar(0, 105, 4));

		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.interrupt();
		chart.series.push(bar(1, 110, 1));
		expect(chart.library).toEqual([bar(0, 105, 4)]);
		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		expect(chart.requests.map((request) => request.from)).toEqual([START]);
	});

	it("repairs a load that the stream was interrupted in, before its chart has opened", async () => {
		const chart = setup();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.interrupt();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.push(bar(1, 110, 1));

		expect(chart.requests.map((request) => request.from)).toEqual([START]);
		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
	});

	it("does not take a frame from before the interruption as a confirmation", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.push(bar(1, 110, 1));
		chart.series.interrupt();
		await chart.requests[1]?.answer();
		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);

		chart.exchange(bar(1, 119, 9), bar(2, 120, 1));
		chart.series.push(bar(2, 120, 1));
		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		await chart.requests[2]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 119, 9), bar(2, 120, 1)]);
		expect(chart.requests).toHaveLength(3);
	});

	it("waits for the newest bar the stream ever showed when a second interruption finds the server behind", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 105, 4));
		chart.series.interrupt();
		chart.series.push(bar(1, 110, 1));
		chart.series.interrupt();
		await chart.requests[1]?.answer();
		expect(chart.library).toEqual([bar(0, 105, 4)]);

		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		await vi.advanceTimersByTimeAsync(1_000);
		await chart.requests[2]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(3);
	});

	it("drops an answer from before an interruption that came while requests were not allowed", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 105, 4));
		chart.series.interrupt();
		chart.state.canRequest = false;
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([bar(0, 101, 1)]);

		chart.state.canRequest = true;
		chart.series.resume();
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
	});

	it("sends no second request when it is resumed while one is under way", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 8));
		chart.series.interrupt();
		chart.series.resume();
		chart.series.resume();
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8)]);
	});

	it("drops the answer of a request that a second interruption replaced", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(1, 110, 1));
		chart.series.interrupt();
		chart.exchange(bar(0, 109, 8), bar(1, 111, 2));
		chart.series.interrupt();

		await chart.requests[0]?.answer();
		expect(chart.onReload).not.toHaveBeenCalled();
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 111, 2)]);
		expect(chart.onReload).not.toHaveBeenCalled();
		expect(chart.fetchFrom).toHaveBeenCalledTimes(2);
	});

	it("ends the repair when a frame confirms the newest bar before the answer", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.interrupt();

		chart.series.push(bar(0, 109, 8));
		chart.series.push(bar(1, 110, 1));
		await chart.requests[0]?.fail();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.library).toEqual([bar(0, 109, 8), bar(1, 110, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it("appends 500 missed bars and reloads once for more", async () => {
		const missed = (count: number) => Array.from({ length: count }, (_, index) => bar(index, 101, 9));
		const inPlace = setup();
		inPlace.load(bar(0, 101, 1));
		inPlace.open();
		inPlace.exchange(...missed(500));
		inPlace.series.interrupt();
		await inPlace.requests[0]?.answer();
		expect(inPlace.library).toEqual(missed(500));
		expect(inPlace.onReload).not.toHaveBeenCalled();

		const reloaded = setup();
		reloaded.load(bar(0, 101, 1));
		reloaded.open();
		reloaded.exchange(...missed(501));
		vi.setSystemTime(START + 500 * MINUTE_MS);
		reloaded.series.interrupt();
		await reloaded.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(reloaded.onReload).toHaveBeenCalledOnce();
		expect(reloaded.library).toEqual([bar(0, 101, 1)]);
		expect(reloaded.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it("asks for a reload only while requests are allowed, because the chart on screen has to follow it", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(...Array.from({ length: 501 }, (_, index) => bar(index, 101, 9)));
		vi.setSystemTime(START + 501 * MINUTE_MS);
		chart.series.interrupt();
		chart.state.canRequest = false;
		await chart.requests[0]?.answer();
		chart.series.push(bar(500, 102, 10));
		chart.series.push(bar(501, 103, 1));
		chart.series.interrupt();
		chart.series.resume();
		expect(chart.onReload).not.toHaveBeenCalled();
		expect(chart.library).toEqual([bar(0, 101, 1)]);

		chart.state.canRequest = true;
		chart.series.resume();
		expect(chart.onReload).toHaveBeenCalledOnce();
		chart.series.close();
		chart.series.resume();

		expect(chart.onReload).toHaveBeenCalledOnce();
		expect(chart.requests).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("reloads once a series without its load that is opened while another event lets it reload", async () => {
		const chart = setup();
		chart.series.reloadOnceOpen();
		chart.open();
		expect(chart.onReload).not.toHaveBeenCalled();
		chart.series.resume();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.onReload).toHaveBeenCalledOnce();
		expect(chart.fetchFrom).not.toHaveBeenCalled();
	});

	it("reloads once when the exchange no longer has the newest loaded bar", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(1, 110, 1), bar(2, 120, 1));
		vi.setSystemTime(START + 2 * MINUTE_MS);
		chart.series.push(bar(2, 120, 1));
		await chart.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.onReload).toHaveBeenCalledOnce();
		expect(chart.library).toEqual([bar(0, 101, 1)]);
		expect(chart.fetchFrom).toHaveBeenCalledTimes(1);
	});

	it.each([
		[5_000, 0],
		[5_001, 1],
	])("opened %i ms after its history was requested, sends %i requests", async (elapsedMs, requestCount) => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.exchange(bar(0, 109, 8), bar(1, 110, 1));
		await vi.advanceTimersByTimeAsync(elapsedMs);
		chart.open();
		await chart.requests[0]?.answer();

		expect(chart.fetchFrom).toHaveBeenCalledTimes(requestCount);
		expect(chart.library).toEqual(requestCount === 0 ? [bar(0, 101, 1)] : [bar(0, 109, 8), bar(1, 110, 1)]);
	});

	it("repairs from the newest loaded bar after older history was added", () => {
		const chart = setup();
		chart.series.load(bar(5, 101, 1), Date.now());
		chart.series.load(bar(0, 90, 50), Date.now());
		chart.open();
		chart.series.interrupt();

		expect(chart.requests.map((request) => request.from)).toEqual([START + 5 * MINUTE_MS]);
	});

	it("shows the stream at once before the first load has come back", () => {
		const chart = setup();
		chart.open();
		chart.series.push(bar(0, 101, 1));
		chart.series.push(bar(1, 102, 1));

		expect(chart.library).toEqual([bar(0, 101, 1), bar(1, 102, 1)]);
		expect(chart.fetchFrom).not.toHaveBeenCalled();
	});

	it("asks for a series without history from the start once after an interruption", async () => {
		const chart = setup();
		chart.load();
		chart.open();
		chart.state.canRequest = false;
		chart.series.interrupt();
		chart.exchange(bar(1, 101, 1), bar(3, 103, 1));
		chart.state.canRequest = true;
		chart.series.resume();
		chart.series.resume();
		await chart.requests[0]?.answer();
		chart.series.push(bar(4, 104, 1));

		expect(chart.requests.map((request) => request.from)).toEqual([0, START + 3 * MINUTE_MS]);
		expect(chart.library).toEqual([bar(1, 101, 1), bar(3, 103, 1)]);
		expect(chart.onReload).not.toHaveBeenCalled();
	});

	it("shows a market without history from its first candle, whichever frame it hears first", async () => {
		const chart = setup();
		chart.load();
		chart.open();
		chart.exchange(bar(1, 101, 1), bar(2, 102, 1));
		chart.series.push(bar(2, 102, 1));
		chart.series.push(bar(2, 104, 3));
		expect(chart.library).toEqual([]);

		await chart.requests[0]?.answer();
		chart.series.push(bar(3, 110, 1));

		expect(chart.requests.map((request) => request.from)).toEqual([0]);
		expect(chart.library).toEqual([bar(1, 101, 1), bar(2, 104, 3), bar(3, 110, 1)]);
		expect(chart.onReload).not.toHaveBeenCalled();
	});

	it("keeps the candles of an interrupted empty series when a later candle arrives first", async () => {
		const chart = setup();
		chart.load();
		chart.open();
		chart.state.canRequest = false;
		chart.series.interrupt();
		chart.series.push(bar(2, 102, 1));
		chart.exchange(bar(1, 101, 1), bar(2, 102, 1));
		chart.state.canRequest = true;
		chart.series.resume();
		await chart.requests[0]?.answer();

		expect(chart.requests.map((request) => request.from)).toEqual([0]);
		expect(chart.library).toEqual([bar(1, 101, 1), bar(2, 102, 1)]);
	});

	it("waits longer each time while a market that trades still has an empty snapshot", async () => {
		const chart = setup();
		chart.load();
		chart.open();
		const askedAt: number[] = [];
		chart.fetchFrom.mockImplementation(() => {
			askedAt.push((Date.now() - START) / 1_000);
			return Promise.resolve(askedAt.length === 6 ? [bar(0, 101, 1)] : []);
		});
		for (let second = 0; second < 30; second += 1) {
			chart.series.push(bar(0, 101, 1));
			await vi.advanceTimersByTimeAsync(1_000);
		}

		expect(askedAt).toEqual([0, 1, 3, 7, 12, 17]);
		expect(chart.library).toEqual([bar(0, 101, 1)]);
		expect(chart.onReload).not.toHaveBeenCalled();
	});

	it("asks once when a market without history took long to load and still has no trade", async () => {
		const chart = setup();
		chart.series.load(undefined, START - 14_000);
		chart.open();
		await chart.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		chart.series.resume();

		expect(chart.requests.map((request) => request.from)).toEqual([0]);
		expect(chart.library).toEqual([]);
		expect(chart.onReload).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("asks at once when an empty history was remembered instead of requested", async () => {
		const chart = setup();
		chart.series.load(undefined, 0);
		chart.exchange(bar(0, 101, 1), bar(1, 102, 1));
		chart.open();
		chart.series.push(bar(1, 102, 1));
		await chart.requests[0]?.answer();

		expect(chart.requests.map((request) => request.from)).toEqual([0]);
		expect(chart.library).toEqual([bar(0, 101, 1), bar(1, 102, 1)]);
	});

	it("drops the late answer of an empty market's request after a newer interruption or a close", async () => {
		const chart = setup();
		chart.load();
		chart.open();
		chart.series.push(bar(1, 101, 1));
		chart.exchange(bar(0, 100, 1), bar(1, 101, 1));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([]);

		await chart.requests[1]?.answer();
		expect(chart.library).toEqual([bar(0, 100, 1), bar(1, 101, 1)]);
		expect(vi.getTimerCount()).toBe(0);

		const closed = setup();
		closed.load();
		closed.open();
		closed.exchange(bar(0, 100, 1));
		closed.series.push(bar(0, 100, 1));
		closed.series.close();
		await closed.requests[0]?.answer();
		expect(closed.library).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("reloads once when a market without history has gained more candles than a repair may add", async () => {
		const chart = setup();
		chart.load();
		chart.onReload.mockImplementation(chart.series.close);
		chart.open();
		chart.exchange(...Array.from({ length: 501 }, (_, index) => bar(index, 101, 1)));
		vi.setSystemTime(START + 500 * MINUTE_MS);
		chart.series.push(bar(500, 101, 1));
		await chart.requests[0]?.answer();

		expect(chart.onReload).toHaveBeenCalledOnce();
		expect(chart.library).toEqual([]);
		expect(chart.requests).toHaveLength(1);
	});

	// A reload ends before one minute after the device's present and may leave no more than the repair of its last bars.
	it.each([
		["missed more than 500 bars", 1, 0, MINUTE_MS],
		["misses more bars than the exchange returns", 1, 1, 720 * MINUTE_MS],
		["was empty", 0, 0, MINUTE_MS],
	])(
		"adds the bars in place only when a reload would end before them on a slow device and the chart %s",
		async (...row) => {
			const [, loaded, firstKept, inPlaceFromMs] = row;
			const missed = Array.from({ length: 721 }, (_, index) => bar(index, 101, 9)).slice(firstKept);
			for (const [behindMs, isReloaded] of [
				[0, true],
				[inPlaceFromMs - 1, true],
				[inPlaceFromMs, false],
				[6_000 * MINUTE_MS, false],
			] as const) {
				vi.setSystemTime(START + 720 * MINUTE_MS - behindMs);
				const chart = setup();
				chart.load(...(loaded ? [bar(0, 101, 1)] : []));
				chart.open();
				chart.exchange(...missed);
				chart.series.push(bar(720, 101, 9));
				await chart.requests[0]?.answer();
				chart.series.push(bar(721, 110, 1));
				await vi.advanceTimersByTimeAsync(MINUTE_MS);

				expect(chart.onReload).toHaveBeenCalledTimes(isReloaded ? 1 : 0);
				if (isReloaded) continue;
				expect(chart.library).toEqual([...(firstKept ? [bar(0, 101, 1)] : []), ...missed, bar(721, 110, 1)]);
				expect(chart.requests).toHaveLength(1);
			}
		},
	);

	it.each(["a frame", "a snapshot", "a snapshot that arrives after it was closed"])(
		"repairs a load that ends before a bar the exchange has shown an earlier series in %s",
		async (source) => {
			const seen = {};
			const earlier = setup(seen);
			earlier.load(bar(0, 101, 1));
			earlier.open();
			earlier.exchange(bar(0, 101, 1), bar(1, 110, 1), bar(2, 120, 1));
			if (source === "a frame") earlier.series.push(bar(2, 120, 1));
			else earlier.series.interrupt();
			if (source === "a snapshot") await earlier.requests[0]?.answer();
			earlier.series.close();
			if (source === "a snapshot that arrives after it was closed") await earlier.requests[0]?.answer();

			const chart = setup(seen);
			chart.exchange(bar(0, 101, 1), bar(1, 110, 1), bar(2, 120, 1));
			chart.load(bar(0, 101, 1));
			chart.open();
			await chart.requests[0]?.answer();
			expect(chart.library).toEqual([bar(0, 101, 1), bar(1, 110, 1), bar(2, 120, 1)]);

			const empty = setup(seen);
			empty.exchange(bar(1, 110, 1), bar(2, 120, 1));
			empty.load();
			empty.open();
			await empty.requests[0]?.answer();
			expect(empty.library).toEqual([bar(1, 110, 1), bar(2, 120, 1)]);

			const current = setup(seen);
			current.load(bar(2, 120, 1));
			current.open();
			expect(current.fetchFrom).not.toHaveBeenCalled();
		},
	);

	it.each([
		["had one bar", 1],
		["was empty", 0],
	])("repairs an open chart that %s when the answer to an earlier series shows a newer bar", async (_state, loaded) => {
		const seen = {};
		const candles = [bar(0, 101, 1), bar(1, 110, 1), bar(2, 120, 1)];
		const earlier = setup(seen);
		earlier.exchange(...candles);
		earlier.load(...candles.slice(0, loaded));
		earlier.open();
		earlier.series.interrupt();
		earlier.series.close();

		const chart = setup(seen);
		chart.exchange(...candles);
		chart.load(...candles.slice(0, loaded));
		chart.open();
		expect(chart.requests).toHaveLength(0);
		chart.state.canRequest = false;
		await earlier.requests[0]?.answer();
		expect(chart.requests).toHaveLength(0);
		chart.state.canRequest = true;
		chart.series.resume();
		chart.series.resume();
		expect(chart.requests).toHaveLength(1);
		await chart.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.library).toEqual(candles);
		expect(chart.requests).toHaveLength(1);
		chart.series.resume();
		expect(chart.requests).toHaveLength(1);
	});

	it("repairs a chart whose first repair answers last and shows a bar the second one lacked", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 101, 1), bar(1, 110, 1));
		chart.series.interrupt();
		chart.exchanges.delete(bar(1, 0, 0).time);
		chart.series.interrupt();
		chart.exchange(bar(1, 110, 1));
		await chart.requests[1]?.answer();
		expect(chart.library).toEqual([bar(0, 101, 1)]);

		await chart.requests[0]?.answer();
		await chart.requests[2]?.answer();
		expect(chart.library).toEqual([bar(0, 101, 1), bar(1, 110, 1)]);
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		expect(chart.requests).toHaveLength(3);
	});

	it("keeps the order of the bars when a frame follows the late answer of an earlier series", async () => {
		const seen = {};
		const earlier = setup(seen);
		earlier.exchange(bar(0, 101, 1), bar(1, 110, 1));
		earlier.load(bar(0, 101, 1));
		earlier.open();
		earlier.series.interrupt();
		earlier.series.close();

		const chart = setup(seen);
		chart.exchange(bar(0, 105, 2), bar(1, 110, 1));
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.push(bar(0, 102, 1));
		await earlier.requests[0]?.answer();
		chart.series.push(bar(1, 111, 2));
		expect(chart.library).toEqual([bar(0, 102, 1)]);
		await chart.requests[0]?.answer();

		expect(chart.library).toEqual([bar(0, 105, 2), bar(1, 111, 2)]);
		expect(chart.requests).toHaveLength(1);
	});

	it("asks nothing when the late answer of an earlier series shows nothing newer", async () => {
		const seen = {};
		const earlier = setup(seen);
		earlier.exchange(bar(0, 101, 1));
		earlier.load(bar(0, 101, 1));
		earlier.open();
		earlier.series.interrupt();
		earlier.series.close();
		const chart = setup(seen);
		chart.load(bar(0, 101, 1));
		chart.open();
		await earlier.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.fetchFrom).not.toHaveBeenCalled();
	});

	// The server answers with an older reading of the newest candle than the stream has already shown.
	it.each(["in a frame", "in an answer that a second interruption voided"])(
		"keeps the newest candle %s when a second interruption finds the server behind and nothing trades any more",
		async (source) => {
			for (const answersInOrder of [true, false]) {
				const chart = setup();
				chart.load(bar(0, 101, 1));
				chart.open();
				chart.exchange(bar(0, 105, 4), bar(1, 102, 1));
				if (source === "in a frame") chart.series.push(bar(1, 109, 2));
				else {
					chart.exchange(bar(1, 109, 2));
					chart.series.interrupt();
					chart.exchange(bar(1, 102, 1));
				}
				chart.series.interrupt();
				chart.series.push(bar(1, 102, 1));
				for (const index of answersInOrder ? [0, 1] : [1, 0]) await chart.requests[index]?.answer();
				await chart.requests[2]?.answer();
				await vi.advanceTimersByTimeAsync(MINUTE_MS);
				chart.series.resume();

				expect(chart.library).toEqual([bar(0, 105, 4), bar(1, 109, 2)]);
				expect(chart.requests.length).toBeLessThanOrEqual(3);
				expect(vi.getTimerCount()).toBe(0);
				chart.series.push(bar(1, 110, 3));
				chart.series.push(bar(1, 103, 1));
				expect(chart.library.at(-1)).toEqual(bar(1, 103, 1));
			}
		},
	);

	it.each([
		["a frame", "one bar"],
		["a frame", "no bar"],
		["a late answer", "one bar"],
		["a late answer", "no bar"],
	])("shows the newest candle as %s gave it to an earlier series when the load has %s", async (source, loaded) => {
		const seen = {};
		const earlier = setup(seen);
		earlier.exchange(bar(0, 109, 2));
		earlier.load(bar(0, 101, 1));
		earlier.open();
		earlier.series.interrupt();
		if (source === "a frame") earlier.series.push(bar(0, 109, 2));
		earlier.series.close();

		const chart = setup(seen);
		chart.exchange(bar(0, 101, 1));
		chart.load(...(loaded === "one bar" ? [bar(0, 101, 1)] : []));
		chart.open();
		await earlier.requests[0]?.answer();
		await chart.requests[0]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		chart.series.resume();

		expect(chart.library).toEqual([bar(0, 109, 2)]);
		expect(chart.requests).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("asks once after an interruption in a busy market, where every answer is a little newer than the last frame", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 103, 3));
		chart.series.interrupt();
		const shown: unknown[] = [];
		for (let volume = 2; volume < 40; volume += 2) {
			chart.exchange(bar(0, 103 + volume, volume + 3));
			chart.series.push(bar(0, 100 + volume, volume));
			await chart.requests.at(-1)?.answer();
			shown.push(chart.library.at(-1)?.volume);
		}
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.requests).toHaveLength(1);
		expect(shown.slice(0, 3)).toEqual([3, 4, 6]);
		expect(chart.library).toEqual([bar(0, 138, 38)]);
	});

	it("takes a candle that opened during the repair from the answer when the frames of the last one still arrive", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 105, 4), bar(1, 106, 1));
		chart.series.interrupt();
		chart.series.push(bar(0, 102, 2));
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([bar(0, 105, 4), bar(1, 106, 1)]);
		chart.series.push(bar(0, 103, 3));
		chart.series.push(bar(0, 105, 4));
		chart.series.push(bar(1, 106, 1));
		chart.series.push(bar(2, 107, 1));
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.library).toEqual([bar(0, 105, 4), bar(1, 106, 1), bar(2, 107, 1)]);
		expect(chart.requests).toHaveLength(1);
	});

	it("keeps what the stream corrected downwards through an interruption and a new load", async () => {
		const seen = {};
		const chart = setup(seen);
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.push(bar(0, 109, 5));
		chart.series.push(bar(0, 104, 4));
		chart.exchange(bar(0, 104, 4));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		expect(chart.library).toEqual([bar(0, 104, 4)]);
		chart.series.close();

		const next = setup(seen);
		next.load(bar(0, 104, 4));
		next.open();
		expect(next.library).toEqual([bar(0, 104, 4)]);
		expect(next.fetchFrom).not.toHaveBeenCalled();
	});

	it.each(["open", "opened again"])(
		"keeps what the stream corrected downwards in a chart that is %s when an answer asked for before arrives late",
		async (state) => {
			const seen = {};
			const earlier = setup(seen);
			earlier.load(bar(0, 101, 1));
			earlier.open();
			earlier.exchange(bar(0, 109, 5));
			earlier.series.interrupt();
			earlier.series.push(bar(0, 109, 5));
			earlier.series.push(bar(0, 104, 4));
			earlier.exchange(bar(0, 104, 4));
			let chart = earlier;
			if (state === "opened again") {
				earlier.series.close();
				chart = setup(seen);
				chart.exchange(bar(0, 104, 4));
				chart.load(bar(0, 104, 4));
				chart.open();
			}
			await earlier.requests[0]?.answer();
			await chart.requests.at(-1)?.answer();
			await vi.advanceTimersByTimeAsync(MINUTE_MS);
			chart.series.resume();

			expect(chart.library).toEqual([bar(0, 104, 4)]);
			expect(earlier.requests).toHaveLength(1);
			expect(vi.getTimerCount()).toBe(0);
		},
	);

	it("takes a newer candle from an answer asked for before the stream corrected the last one downwards", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.exchange(bar(0, 109, 5), bar(1, 110, 1));
		chart.series.interrupt();
		chart.series.push(bar(0, 109, 5));
		chart.series.push(bar(0, 104, 4));
		chart.exchange(bar(0, 104, 4));
		await chart.requests[0]?.answer();
		await chart.requests[1]?.answer();

		expect(chart.library).toEqual([bar(0, 104, 4), bar(1, 110, 1)]);
		expect(chart.requests).toHaveLength(2);
	});

	it("takes trades after a downward correction from an answer asked for since, also from one that came to nothing", async () => {
		const chart = setup();
		chart.load(bar(0, 101, 1));
		chart.open();
		chart.series.push(bar(0, 109, 5));
		chart.series.push(bar(0, 104, 4));
		chart.exchange(bar(0, 111, 6));
		chart.series.interrupt();
		chart.exchange(bar(0, 104, 4));
		chart.series.interrupt();
		await chart.requests[0]?.answer();
		await chart.requests[1]?.answer();
		await vi.advanceTimersByTimeAsync(MINUTE_MS);

		expect(chart.library).toEqual([bar(0, 111, 6)]);
		expect(chart.requests).toHaveLength(2);
	});

	it.each([0, 1, 3])(
		"goes on after the library throws on candle %i, as an indicator without its own data does",
		async (failing) => {
			const error = new Error("BarSet has no value at index -1");
			const reportError = vi.fn();
			vi.stubGlobal("reportError", reportError);
			const chart = setup();
			const add = chart.onBar.getMockImplementation();
			chart.onBar.mockImplementation((next) => {
				const { time } = next;
				add?.(next);
				if (time === bar(failing, 0, 0).time) throw error;
			});
			chart.load();
			chart.open();
			const candles = [bar(0, 101, 1), bar(1, 110, 1), bar(2, 120, 1)];
			chart.exchange(...candles);

			chart.series.push(bar(2, 120, 1));
			await chart.requests[0]?.answer();
			chart.series.push(bar(3, 130, 1));
			chart.series.push(bar(4, 140, 1));
			await vi.advanceTimersByTimeAsync(MINUTE_MS);

			expect(chart.library).toEqual([...candles, bar(3, 130, 1), bar(4, 140, 1)]);
			expect(chart.requests).toHaveLength(1);
			expect(chart.onReload).not.toHaveBeenCalled();
			expect(reportError).toHaveBeenCalledExactlyOnceWith(error);
		},
	);

	it("takes every frame after the confirmation, also one that corrects the volume down", () => {
		const chart = setup();
		chart.load(bar(0, 101, 5));
		chart.open();
		chart.series.push(bar(0, 102, 9));
		chart.series.push(bar(0, 100, 7));

		expect(chart.library).toEqual([bar(0, 100, 7)]);
	});

	it("drops a late answer after close and leaves no timer", async () => {
		const answered = setup();
		answered.load(bar(0, 101, 1));
		answered.open();
		answered.exchange(bar(0, 109, 8), bar(1, 110, 1));
		answered.series.interrupt();
		answered.series.close();
		await answered.requests[0]?.answer();
		expect(answered.onBar).not.toHaveBeenCalled();

		const replaced = setup();
		replaced.load(bar(0, 101, 1));
		replaced.open();
		replaced.exchange(bar(1, 110, 1));
		replaced.series.interrupt();
		replaced.series.close();
		await replaced.requests[0]?.answer();
		expect(replaced.onReload).not.toHaveBeenCalled();

		const failed = setup();
		failed.load(bar(0, 101, 1));
		failed.open();
		failed.series.interrupt();
		failed.series.close();
		await failed.requests[0]?.fail();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("cancels a waiting retry on close", async () => {
		const failed = setup();
		failed.load(bar(0, 101, 1));
		failed.open();
		failed.series.interrupt();
		await failed.requests[0]?.fail();
		const behind = setup();
		behind.load(bar(0, 101, 1));
		behind.open();
		behind.series.push(bar(1, 110, 1));
		await behind.requests[0]?.answer();
		expect(vi.getTimerCount()).toBe(2);

		failed.series.close();
		behind.series.close();

		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(MINUTE_MS);
		failed.series.resume();
		behind.series.resume();
		expect(failed.fetchFrom).toHaveBeenCalledTimes(1);
		expect(behind.fetchFrom).toHaveBeenCalledTimes(1);
	});
});

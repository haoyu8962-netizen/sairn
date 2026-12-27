// @vitest-environment jsdom

import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { readTradingRegionVerdict } from "@/lib/geo/trading-region";

const mocks = vi.hoisted(() => ({ getGeo: vi.fn() }));

vi.mock("@/lib/geo/get-geo", () => ({ getGeo: mocks.getGeo }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ALLOWED = { country: "GB", proxy: false, tradeRestricted: false };

let geo: ReturnType<typeof useGeoRestriction>;
let renderAgain: () => void;

function Probe() {
	geo = useGeoRestriction();
	const [, setCount] = useState(0);
	renderAgain = () => setCount((count) => count + 1);
	return null;
}

function advance(ms: number) {
	return act(() => vi.advanceTimersByTimeAsync(ms));
}

describe("useGeoRestriction after a failed region check", () => {
	let queryClient: QueryClient;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers({ now: 1_800_000_000_000 });
		focusManager.setFocused(true);
		mocks.getGeo.mockReset();
		queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
		root = createRoot(document.createElement("div"));
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		focusManager.setFocused(undefined);
		vi.useRealTimers();
	});

	async function render() {
		act(() => root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe))));
		await advance(50);
	}

	it("asks again by itself, stays blocked until an answer arrives and then stops asking", async () => {
		mocks.getGeo.mockRejectedValue(new Error("geo unavailable"));
		await render();
		expect(geo).toMatchObject({ actionsBlocked: true, isError: true });

		await advance(6_100);
		expect(mocks.getGeo).toHaveBeenCalledTimes(4);
		expect(geo).toMatchObject({ actionsBlocked: true, isResolved: false });
		expect(readTradingRegionVerdict(queryClient).actionsBlocked).toBe(true);

		mocks.getGeo.mockResolvedValue(ALLOWED);
		await advance(12_100);
		expect(geo).toMatchObject({ actionsBlocked: false, isError: false, isResolved: true });

		const settled = mocks.getGeo.mock.calls.length;
		await advance(3_600_000);
		expect(mocks.getGeo).toHaveBeenCalledTimes(settled);
	});

	it("asks again after a later check failed on a page that already had an answer", async () => {
		mocks.getGeo.mockResolvedValue(ALLOWED);
		await render();
		mocks.getGeo.mockRejectedValue(new Error("geo refresh unavailable"));
		await act(async () => {
			await Promise.all([geo.retry(), vi.advanceTimersByTimeAsync(50)]);
		});
		expect(geo).toMatchObject({ actionsBlocked: true, isError: true });

		mocks.getGeo.mockResolvedValue(ALLOWED);
		await advance(6_100);
		expect(geo).toMatchObject({ actionsBlocked: false, isError: false });
	});

	it("backs off to one check a minute and does not restart the wait when the form renders", async () => {
		mocks.getGeo.mockRejectedValue(new Error("geo unavailable"));
		await render();
		for (let step = 0; step < 100; step += 1) {
			act(() => renderAgain());
			await advance(100);
		}
		expect(mocks.getGeo).toHaveBeenCalledTimes(4);

		await advance(300_000);
		const before = mocks.getGeo.mock.calls.length;
		await advance(600_000);
		const checks = (mocks.getGeo.mock.calls.length - before) / 2;
		expect(checks).toBeGreaterThanOrEqual(9);
		expect(checks).toBeLessThanOrEqual(13);
	});

	it("asks nothing while the page is hidden", async () => {
		mocks.getGeo.mockRejectedValue(new Error("geo unavailable"));
		await render();
		const before = mocks.getGeo.mock.calls.length;
		focusManager.setFocused(false);
		await advance(600_000);
		expect(mocks.getGeo).toHaveBeenCalledTimes(before);
	});
});

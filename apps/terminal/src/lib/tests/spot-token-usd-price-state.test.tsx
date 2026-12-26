/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSpotTokenUsdPriceState } from "@/hooks/trade/use-spot-token-usd-prices";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let spotMeta: unknown;

const HYPE_MARKET = { name: "@107", tokensInfo: [{ name: "HYPE" }, { name: "USDC" }] };

const mocks = vi.hoisted(() => ({
	markets: { spot: [] as unknown[], isLoading: false, error: null as Error | null },
	subscription: {
		data: { "@107": { markPx: "30", midPx: "30" } } as unknown,
		status: "active",
		isStale: false,
	},
	fastAvailable: true,
	allMids: { data: undefined as unknown, status: "idle", isStale: false },
	useSubscription: vi.fn(),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({ ...mocks.markets, catalogQueries: { spotMeta: { data: spotMeta } } }),
	useSubscription: (...args: unknown[]) => {
		mocks.useSubscription(...args);
		return mocks.allMids;
	},
}));

vi.mock("@/lib/hyperliquid/hooks/use-fast-market-prices", () => ({
	useFastMarketPrices: () => ({ ...mocks.subscription, isAvailable: mocks.fastAvailable }),
}));

let state: ReturnType<typeof useSpotTokenUsdPriceState> | null = null;

function Probe({ enabled = true }: { enabled?: boolean }) {
	state = useSpotTokenUsdPriceState(enabled);
	return null;
}

describe("spot token USD price state", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		spotMeta = { tokens: [], universe: [] };
		mocks.markets = { spot: [], isLoading: false, error: null };
		mocks.subscription = { data: { "@107": { markPx: "30", midPx: "30" } }, status: "active", isStale: false };
		mocks.fastAvailable = true;
		mocks.allMids = { data: undefined, status: "idle", isStale: false };
		mocks.useSubscription.mockClear();
		container = document.createElement("div");
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		state = null;
	});

	it("counts prices as current only once the spot catalog that resolves them has loaded", () => {
		mocks.markets = { spot: [], isLoading: true, error: null };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("loading");

		mocks.markets = { spot: [], isLoading: false, error: new Error("spotMeta failed") };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("error");

		mocks.markets = { spot: [], isLoading: false, error: null };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("success");
	});

	it("P1-1 rejects malformed successful spot metadata", () => {
		spotMeta = { tokens: [], universe: [{ name: "@107", tokens: [1, 0] }] };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("error");
	});

	it("keeps the price stream's own state while the stream is not current", () => {
		mocks.subscription = { data: undefined, status: "subscribing", isStale: false };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("loading");

		mocks.subscription = { data: { "@107": { markPx: "30", midPx: "30" } }, status: "active", isStale: true };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("stale");

		mocks.subscription = { data: { "@107": { markPx: "30", midPx: "30" } }, status: "error", isStale: false };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("error");
	});

	it("reads the page's fast prices without subscribing to allMids", () => {
		mocks.markets = { spot: [HYPE_MARKET], isLoading: false, error: null };
		mocks.subscription = { data: { "@107": { markPx: "29", midPx: null } }, status: "active", isStale: false };
		act(() => root.render(<Probe />));

		expect(state).toMatchObject({ status: "success", prices: { HYPE: "29" } });
		expect(mocks.useSubscription).toHaveBeenCalledWith("allMids", { dex: "ALL_DEXS" }, { enabled: false });
	});

	it("reads only allMids when the browser or the connection cannot use the fast stream", () => {
		mocks.markets = { spot: [HYPE_MARKET], isLoading: false, error: null };
		mocks.fastAvailable = false;
		mocks.allMids = { data: undefined, status: "active", isStale: false };
		act(() => root.render(<Probe />));
		expect(state).toEqual({ prices: {}, status: "loading" });
		expect(mocks.useSubscription).toHaveBeenCalledWith("allMids", { dex: "ALL_DEXS" }, { enabled: true });

		mocks.allMids = { data: { mids: { "@107": "31" } }, status: "active", isStale: false };
		act(() => root.render(<Probe />));
		expect(state).toMatchObject({ status: "success", prices: { HYPE: "31" } });
	});

	it.each([
		["error", false, "error"],
		["active", true, "stale"],
		["subscribing", false, "loading"],
	])("does not count retained fallback prices as current (%s, stale %s)", (status, isStale, expected) => {
		mocks.fastAvailable = false;
		mocks.allMids = { data: { mids: { "@107": "31" } }, status, isStale };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe(expected);
	});

	it("waits for the spot catalog on the fallback stream too", () => {
		mocks.fastAvailable = false;
		mocks.allMids = { data: { mids: { "@107": "31" } }, status: "active", isStale: false };
		mocks.markets = { spot: [], isLoading: true, error: null };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("loading");

		mocks.markets = { spot: [], isLoading: false, error: new Error("spotMeta failed") };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("error");

		mocks.markets = { spot: [], isLoading: false, error: null };
		spotMeta = { tokens: [], universe: [{ name: "@107", tokens: [1, 0] }] };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("error");
	});

	it("subscribes to nothing without an account", () => {
		mocks.fastAvailable = false;
		act(() => root.render(<Probe enabled={false} />));
		expect(mocks.useSubscription).toHaveBeenCalledWith("allMids", { dex: "ALL_DEXS" }, { enabled: false });
	});

	it("does not take a frame without any price for a complete snapshot", () => {
		mocks.subscription = { data: {}, status: "active", isStale: false };
		act(() => root.render(<Probe />));
		expect(state?.status).toBe("loading");
	});
});

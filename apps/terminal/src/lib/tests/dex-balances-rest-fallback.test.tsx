// @vitest-environment jsdom

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDexBalances } from "@/hooks/trade/use-account-balances";

/** The REST answer behind a DEX that the all-DEX snapshot lacks, on the real TanStack Query. */

const OWNER = "0x1111111111111111111111111111111111111111";

const state = vi.hoisted(() => ({
	snapshotDexes: [""],
	fetchDex: vi.fn(),
}));

function dexState(accountValue: string) {
	const summary = { accountValue, totalNtlPos: "0", totalRawUsd: accountValue, totalMarginUsed: "0" };
	return { marginSummary: summary, crossMarginSummary: summary, withdrawable: accountValue, assetPositions: [] };
}

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true, isResolving: false }),
}));
vi.mock("@/lib/hyperliquid/hooks/useMarketsInfo", () => ({ useSelectedMarketInfo: () => ({ data: undefined }) }));
vi.mock("@/lib/hyperliquid", () => ({
	getAccountLedgerRefreshKey: () => undefined,
	useInfo: (method: string, params: { dex?: string }, options: Record<string, unknown>) =>
		useQuery({
			...options,
			retry: false,
			queryKey: [method, params.dex ?? ""],
			queryFn: () => (method === "userAbstraction" ? "disabled" : state.fetchDex(params.dex ?? "")),
		}),
	useSubscription: (method: string) => ({
		data:
			method === "allDexsClearinghouseState"
				? { user: OWNER, clearinghouseStates: state.snapshotDexes.map((dex) => [dex, dexState("10")]) }
				: method === "spotState"
					? { user: OWNER, spotState: { balances: [] } }
					: undefined,
		isStale: false,
		status: "active",
		lastMessageAt: 1,
	}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("a DEX balance that only the REST answer holds", () => {
	let container: HTMLDivElement;
	let root: Root;
	let client: QueryClient;
	let balances: ReturnType<typeof useDexBalances>;

	function Probe() {
		balances = useDexBalances("xyz");
		return null;
	}

	async function render() {
		await act(async () =>
			root.render(
				<QueryClientProvider client={client}>
					<Probe />
				</QueryClientProvider>,
			),
		);
		await advance(0);
	}

	async function advance(ms: number) {
		await act(async () => vi.advanceTimersByTimeAsync(ms));
	}

	beforeEach(() => {
		vi.useFakeTimers({ now: 1_800_000_000_000 });
		state.snapshotDexes = [""];
		state.fetchDex.mockReset().mockImplementation(async () => dexState("25"));
		client = new QueryClient();
		container = document.createElement("div");
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		client.clear();
		vi.useRealTimers();
	});

	it("stays current while its requests keep succeeding, and dates the value by the answer", async () => {
		await render();
		for (let elapsed = 0; elapsed < 120_000; elapsed += 5_000) {
			expect(balances).toMatchObject({
				hasError: false,
				isDataStale: false,
				isLoading: false,
				perpStateStatus: "success",
				withdrawable: "25",
			});
			await advance(5_000);
		}
		expect(Date.now() - (balances.perpStateReceivedAt ?? 0)).toBeLessThanOrEqual(10_000);
	});

	it("is an error once a refetch fails, although the old value is still cached", async () => {
		await render();
		state.fetchDex.mockImplementation(async () => {
			throw new Error("offline");
		});
		await advance(10_100);
		expect(client.getQueryState(["clearinghouseState", "xyz"])).toMatchObject({ status: "error" });
		expect(client.getQueryData(["clearinghouseState", "xyz"])).toBeDefined();
		expect(balances).toMatchObject({ hasError: true, perpStateStatus: "error" });
		expect(balances.snapshotAvailability).toMatchObject({ hasError: false, perpStateStatus: "success" });

		state.fetchDex.mockImplementation(async () => dexState("30"));
		await advance(10_100);
		expect(balances).toMatchObject({ hasError: false, perpStateStatus: "success", withdrawable: "30" });
	});

	it("is stale while a request that never answers leaves an old value", async () => {
		await render();
		state.fetchDex.mockImplementation(() => new Promise(() => {}));
		await advance(30_100);
		expect(balances).toMatchObject({ isDataStale: true, isPerpStateStale: true, perpStateStatus: "stale" });
	});

	it("does not poll, fail or age a DEX that the snapshot holds", async () => {
		state.snapshotDexes = ["", "xyz"];
		await render();
		state.fetchDex.mockClear();
		await advance(120_000);
		expect(state.fetchDex).not.toHaveBeenCalled();
		client
			.getQueryCache()
			.find({ queryKey: ["clearinghouseState", "xyz"] })
			?.setState({ status: "error" });
		await advance(0);
		expect(balances).toMatchObject({ hasError: false, isDataStale: false, perpStateReceivedAt: 1, withdrawable: "10" });
	});
});

// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBalanceRowDisplayAvailable } from "@/domain/trade/balances";
import { useBalanceRows } from "@/hooks/trade/use-balance-rows";

const mocks = vi.hoisted(() => ({
	activeAssetData: {
		availableToTrade: ["800.000000000000000001", "700.125"] as [string, string],
	},
	activeAssetStatus: "success" as "idle" | "loading" | "success" | "stale" | "error",
	accountAbstraction: "unifiedAccount" as string | null,
	dex: "xyz",
	hasError: false,
	isConnected: true,
	isDataStale: false,
	isLoading: false,
	market: {
		kind: "builderPerp" as const,
		name: "xyz:GOOGL",
		quoteToken: { name: "USDC" },
	} as { kind: "builderPerp"; name: string; quoteToken: { name: string } } | { kind: "spot"; name: string } | undefined,
	side: "buy" as "buy" | "sell",
	prices: {} as Record<string, string>,
	priceStatus: "success" as "loading" | "success" | "stale" | "error",
	spotBalances: [] as unknown[],
	spotStateStatus: "success" as "idle" | "loading" | "success" | "stale" | "error",
	perpStateStatus: "success" as "idle" | "loading" | "success" | "stale" | "error",
	mainDexValue: "0",
}));

function dexSummary(accountValue: string, totalMarginUsed: string) {
	return { accountValue, totalMarginUsed, totalNtlPos: "0", totalRawUsd: accountValue };
}

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({ builderPerp: [{ dex: "xyz", quoteToken: { name: "USDC" } }] }),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isConnected: mocks.isConnected }),
}));

vi.mock("@/stores/use-order-entry-store", () => ({
	useOrderSide: () => mocks.side,
}));

vi.mock("@/hooks/trade/use-active-asset-data", () => ({
	useActiveAssetData: () => ({
		data: mocks.activeAssetData,
		market: mocks.market,
		status: mocks.activeAssetStatus,
	}),
}));

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: (value: string | null) =>
		value === "disabled" || value === "unifiedAccount" || value === "portfolioMargin",
	useSelectedDexBalances: () => ({
		dex: mocks.dex,
		allDexClearinghouseStates: [
			[
				"",
				{
					marginSummary: dexSummary(mocks.mainDexValue, "0"),
					crossMarginSummary: dexSummary(mocks.mainDexValue, "0"),
					withdrawable: mocks.mainDexValue,
				},
			],
			[
				"xyz",
				{
					marginSummary: dexSummary("15.332055", "14.083869"),
					crossMarginSummary: dexSummary("15.332055", "14.083869"),
					withdrawable: "0",
				},
			],
		],
		marginSummary: { accountValue: "15.332055", totalMarginUsed: "14.083869", totalRawUsd: "15.332055" },
		perpSummary: { accountValue: "15.332055", totalMarginUsed: "14.083869" },
		spotBalances: mocks.spotBalances,
		spotAvailableAfterMaintenance: [[0, "1.248186"]],
		accountAbstraction: mocks.accountAbstraction,
		withdrawable: "0",
		spotStateStatus: mocks.spotStateStatus,
		perpStateStatus: mocks.perpStateStatus,
		isDataStale: mocks.isDataStale,
		isLoading: mocks.isLoading,
		hasError: mocks.hasError,
		hasOwnerBalanceSnapshots: true,
		snapshotAvailability: {
			perpStateStatus: mocks.perpStateStatus,
			isDataStale: mocks.isDataStale,
			isLoading: mocks.isLoading,
			hasError: mocks.hasError,
		},
	}),
}));

vi.mock("@/hooks/trade/use-spot-token-usd-prices", () => ({
	useSpotTokenUsdPriceState: () => ({ prices: mocks.prices, status: mocks.priceStatus }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const USDC_BALANCE = { coin: "USDC", token: 0, total: "15.332055", hold: "15.332055", entryNtl: "0" };

let hookValue: ReturnType<typeof useBalanceRows> | null = null;

function Probe() {
	hookValue = useBalanceRows();
	return null;
}

describe("useBalanceRows", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		hookValue = null;
		mocks.activeAssetData = { availableToTrade: ["800.000000000000000001", "700.125"] };
		mocks.activeAssetStatus = "success";
		mocks.accountAbstraction = "unifiedAccount";
		mocks.dex = "xyz";
		mocks.hasError = false;
		mocks.isConnected = true;
		mocks.isDataStale = false;
		mocks.isLoading = false;
		mocks.market = { kind: "builderPerp", name: "xyz:GOOGL", quoteToken: { name: "USDC" } };
		mocks.side = "buy";
		mocks.prices = { USDC: "1" };
		mocks.priceStatus = "success";
		mocks.spotBalances = [USDC_BALANCE];
		mocks.spotStateStatus = "success";
		mocks.perpStateStatus = "success";
		mocks.mainDexValue = "0";
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		hookValue = null;
	});

	function renderHook() {
		act(() => root.render(createElement(Probe)));
		if (!hookValue) throw new Error("Expected balance rows hook value");
		return hookValue;
	}

	function firstPerpRow(result: ReturnType<typeof useBalanceRows>) {
		const row = result.perpBalances[0];
		if (!row) throw new Error("Expected a perp balance row");
		return row;
	}

	it("uses the same directional trade capacity as order entry while preserving transfer limits", () => {
		let result = renderHook();
		expect(result.perpBalances[0]).toMatchObject({
			total: "15.332055",
			available: "0",
			transferable: "0",
			tradeAvailable: "800.000000000000000001",
		});
		expect(getBalanceRowDisplayAvailable(firstPerpRow(result))).toBe("800.000000000000000001");

		mocks.side = "sell";
		result = renderHook();
		expect(getBalanceRowDisplayAvailable(firstPerpRow(result))).toBe("700.125");
	});

	it.each(["loading", "stale", "error"] as const)(
		"leaves the value of an unpriced token unknown while the prices are %s",
		(status) => {
			mocks.spotBalances = [USDC_BALANCE, { coin: "PURR", token: 1, total: "10", hold: "0", entryNtl: "30" }];
			mocks.priceStatus = status;
			expect(renderHook().spotBalanceRows).toMatchObject([{ asset: "PURR", total: "10", usdValue: null }]);

			mocks.priceStatus = "success";
			expect(renderHook().spotBalanceRows).toMatchObject([{ asset: "PURR", total: "10", usdValue: "0" }]);
		},
	);

	it("values a shared quote balance other than USDC by the same price state", () => {
		mocks.market = { kind: "builderPerp", name: "xyz:GOOGL", quoteToken: { name: "USDH" } };
		mocks.spotBalances = [{ coin: "USDH", token: 2, total: "10", hold: "0", entryNtl: "10" }];
		const values = () => {
			const { perpBalances, spotBalanceRows } = renderHook();
			expect(spotBalanceRows).toEqual([]);
			return perpBalances.map((row) => [row.asset, row.usdValue]);
		};

		for (const status of ["loading", "stale", "error"] as const) {
			mocks.priceStatus = status;
			expect(values()).toEqual([["USDH", null]]);
		}
		mocks.priceStatus = "success";
		expect(values()).toEqual([["USDH", "0"]]);
		mocks.prices = { USDH: "0.5" };
		mocks.priceStatus = "stale";
		expect(values()).toEqual([["USDH", "5"]]);
	});

	it("shows unavailable instead of falling back to a different balance field while the market feed is pending", () => {
		mocks.activeAssetStatus = "loading";
		const result = renderHook();

		expect(result.perpBalances[0]?.tradeAvailable).toBeNull();
		expect(getBalanceRowDisplayAvailable(firstPerpRow(result))).toBeNull();
	});

	it("does not expose a different availability field while the selected market is unresolved", () => {
		mocks.market = undefined;
		const result = renderHook();

		expect(firstPerpRow(result).tradeAvailable).toBeNull();
		expect(getBalanceRowDisplayAvailable(firstPerpRow(result))).toBeNull();
	});

	it("keeps a separate HIP-3 balance apart from the main DEX balance that funds actions move", () => {
		mocks.accountAbstraction = "disabled";
		mocks.mainDexValue = "42.5";
		const result = renderHook();

		expect(result.perpBalances).toMatchObject([
			{ dex: "", total: "42.5", transferable: "42.5" },
			{ dex: "xyz", total: "15.332055", tradeAvailable: "800.000000000000000001", transferable: "0" },
		]);
		expect(result.perpBalances[0]?.tradeAvailable).toBeUndefined();
		expect(result.perpFundsActionsEnabled).toBe(true);
		expect(result.internalTransfersEnabled).toBe(true);
	});

	it.each([
		["stale", false, false],
		["loading", true, false],
		["error", false, true],
	] as const)("fails closed for %s account data while preserving cached rows", (status, isLoading, hasError) => {
		mocks.perpStateStatus = status;
		mocks.isDataStale = status === "stale";
		mocks.isLoading = isLoading;
		mocks.hasError = hasError;
		const result = renderHook();

		expect(result.perpBalances).toHaveLength(1);
		expect(result.accountDataReady).toBe(false);
		expect(result.internalTransfersEnabled).toBe(false);
		expect(result.perpFundsActionsEnabled).toBe(false);
	});
});

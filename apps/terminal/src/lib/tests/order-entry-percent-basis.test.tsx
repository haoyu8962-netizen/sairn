// @vitest-environment jsdom
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid/hooks/useMarketsInfo";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	accountAbstraction: "unifiedAccount" as "unifiedAccount" | "portfolioMargin",
	maxTradeSzs: [0.31, 0.31] as [number, number],
	setSize: vi.fn(),
	setSizeSelection: vi.fn(),
	spotBalances: [] as unknown[],
	spotAvailableAfterMaintenance: null as [number, string][] | null,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x00000000000000000000000000000000000000aa", isConnected: true }),
}));

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: () => true,
	useDefaultDexBalances: () => ({
		accountAbstraction: testState.accountAbstraction,
		isLoading: false,
		spotBalances: testState.spotBalances,
		spotAvailableAfterMaintenance: testState.spotAvailableAfterMaintenance,
		spotStateStatus: "success",
		spotStateReceivedAt: 1,
		perpsAtOpenInterestCap: [],
	}),
}));

vi.mock("@/hooks/trade/use-asset-leverage", () => ({
	useAssetLeverage: () => ({
		transactionIdentity: "Mainnet:0",
		displayLeverage: 10,
		currentLeverage: 10,
		pendingLeverage: null,
		committedLeverage: null,
		maxLeverage: 50,
		setPendingLeverage: vi.fn(),
		resetPending: vi.fn(),
		maxTradeSzs: testState.maxTradeSzs,
		maxTradeSzsRaw: [String(testState.maxTradeSzs[0]), String(testState.maxTradeSzs[1])],
		availableToTrade: [2.69, 2.69],
		marginMode: "cross",
		hasPosition: false,
		positionStateReady: true,
		switchMarginMode: vi.fn(),
		applyMarginAndLeverage: vi.fn(),
		isUpdating: false,
		updateError: null,
		isSwitchingMode: false,
		switchModeError: null,
		isOnlyIsolated: false,
		allowsCrossMargin: true,
		allowsIsolatedMarginRemoval: false,
		subscriptionStatus: "success",
		subscriptionReceivedAt: 1,
	}),
}));

vi.mock("@/stores/use-order-entry-store", () => ({
	useOrderEntryActions: () => ({
		setSize: testState.setSize,
		setSizeSelection: testState.setSizeSelection,
		setSizeMode: vi.fn(),
	}),
	useOrderSizeSource: () => null,
	useOrderType: () => "market",
}));

import { assertEntryOrderExecutionAllowed } from "@/domain/trade/order/entry-execution-guard";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";

const HYPE_MARKET = {
	kind: "perp",
	name: "HYPE",
	pairName: "HYPE-USDC",
	assetId: 7,
	szDecimals: 2,
} as UnifiedMarketInfo;

type OrderEntry = ReturnType<typeof useOrderEntryData>;

const PURR_MARKET = {
	kind: "spot",
	name: "PURR/USDC",
	pairName: "PURR/USDC",
	assetId: 10_000,
	szDecimals: 0,
	tokensInfo: [{ name: "PURR" }, { name: "USDC" }],
	markPriceStatus: "success",
} as UnifiedMarketInfo;

describe("order entry percent basis during a slider gesture", () => {
	let root: Root;
	let container: HTMLDivElement;
	let latest: OrderEntry | null;

	function Probe({
		markPx,
		sizeMode,
		market,
		side,
	}: {
		markPx: number;
		sizeMode: "base" | "quote";
		market: UnifiedMarketInfo;
		side: "buy" | "sell";
	}) {
		latest = useOrderEntryData({
			market,
			side,
			markPx,
			sizeMode,
			sizeInput: "",
			marketOrderSizing: null,
		});
		return null;
	}

	function render(
		markPx = 86.88,
		sizeMode: "base" | "quote" = "base",
		market = HYPE_MARKET,
		side: "buy" | "sell" = "buy",
	) {
		act(() => root.render(createElement(Probe, { markPx, sizeMode, market, side })));
		if (!latest) throw new Error("hook not captured");
		return latest;
	}

	function sendSpotOrder(entry: OrderEntry, side: "buy" | "sell", price: string, size: string) {
		assertEntryOrderExecutionAllowed(
			{
				orders: [{ a: 10_000, b: side === "buy", p: price, s: size, r: false, t: { limit: { tif: "Gtc" } } }],
				grouping: "na",
			},
			{
				active: true,
				assetId: PURR_MARKET.assetId,
				szDecimals: PURR_MARKET.szDecimals,
				availabilityStatus: "success",
				availabilityReceivedAt: 1,
				availabilityMaxAgeMs: 60_000,
				availability: entry.executionAvailability,
				positionStateReady: true,
				positionReceivedAt: 1,
				positionSignedSize: undefined,
				markPriceStatus: "success",
				markPx: price,
				markPriceReceivedAt: 1,
				executionReferencePx: price,
				executionPriceReceivedAt: 1,
				slippageBps: 0,
				openInterestCapped: false,
			},
			2,
		);
	}

	beforeEach(() => {
		latest = null;
		testState.accountAbstraction = "unifiedAccount";
		testState.maxTradeSzs = [0.31, 0.31];
		testState.spotBalances = [];
		testState.spotAvailableAfterMaintenance = null;
		testState.setSize.mockClear();
		testState.setSizeSelection.mockClear();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("keeps the same quantity for the same percentage while the maximum ticks during a gesture", () => {
		let entry = render();
		expect(entry.maxSize).toBe(0.31);
		act(() => entry.beginSizePercentGesture());
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("0.23");

		testState.maxTradeSzs = [0.33, 0.33];
		entry = render();
		expect(entry.maxSize).toBe(0.33);
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("0.23");

		act(() => entry.endSizePercentGesture());
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("0.25");
	});

	it("keeps the quote amount of a percentage steady during a gesture and leaves its base size to the live price", () => {
		let entry = render(86.88, "quote");
		act(() => entry.beginSizePercentGesture());
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("20.73");

		entry = render(90, "quote");
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("20.73");
		expect(testState.setSizeSelection).not.toHaveBeenCalled();

		act(() => entry.endSizePercentGesture());
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("21.48");
	});

	it("uses the live maximum outside a gesture", () => {
		let entry = render();
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("0.23");

		testState.maxTradeSzs = [0.33, 0.33];
		entry = render();
		act(() => entry.applySizePercent(77));
		expect(testState.setSize).toHaveBeenLastCalledWith("0.25");
	});

	it("offers a spot buy only the balance that margin and orders do not hold", () => {
		testState.spotBalances = [{ coin: "USDC", token: 0, total: "488.239063", hold: "388.239063", entryNtl: "0" }];
		testState.spotAvailableAfterMaintenance = [[0, "363.646903"]];

		const entry = render(0.5, "base", PURR_MARKET);

		expect(entry.availableBalance).toBe(100);
		expect(entry.maxSize).toBe(200);
		expect(entry.executionAvailability).toEqual({ kind: "spot", baseAvailable: "0", quoteAvailable: "100" });

		act(() => entry.applySizePercent(100));
		expect(testState.setSize).toHaveBeenLastCalledWith("200");
		expect(() => sendSpotOrder(entry, "buy", "0.5", "200")).not.toThrow();
		expect(() => sendSpotOrder(entry, "buy", "0.5", "201")).toThrow("Trading availability changed");
	});

	it("offers a spot sell only the tokens that open orders do not hold", () => {
		testState.spotBalances = [{ coin: "PURR", token: 1, total: "1000", hold: "900", entryNtl: "0" }];
		testState.spotAvailableAfterMaintenance = [[1, "700"]];

		const entry = render(25, "base", PURR_MARKET, "sell");

		expect(entry.availableBalance).toBe(100);
		act(() => entry.applySizePercent(100));
		expect(testState.setSize).toHaveBeenLastCalledWith("100");
		expect(() => sendSpotOrder(entry, "sell", "25", "100")).not.toThrow();
		expect(() => sendSpotOrder(entry, "sell", "25", "101")).toThrow("Trading availability changed");
	});

	it("lets a portfolio margin sell repay its debt, and refuses that maximum after the price rises", () => {
		testState.accountAbstraction = "portfolioMargin";
		testState.spotBalances = [
			{ coin: "PURR", token: 1, total: "1000", hold: "900", entryNtl: "0", supplied: "800" },
			{ coin: "USDC", token: 0, total: "-5000", hold: "-5000", entryNtl: "0", borrowed: "5000" },
		];

		let entry = render(25, "base", PURR_MARKET, "sell");
		expect(entry.maxSize).toBe(204);
		act(() => entry.applySizePercent(100));
		expect(testState.setSize).toHaveBeenLastCalledWith("204");
		expect(() => sendSpotOrder(entry, "sell", "25", "204")).not.toThrow();

		entry = render(25.2, "base", PURR_MARKET, "sell");
		expect(entry.availableBalance).toBeLessThan(204);
		expect(() => sendSpotOrder(entry, "sell", "25.2", "204")).toThrow("Trading availability changed");

		entry = render(25, "base", { ...PURR_MARKET, markPriceStatus: "stale" }, "sell");
		expect(entry.maxSize).toBe(100);
		expect(() => sendSpotOrder(entry, "sell", "25", "101")).toThrow("Trading availability changed");
	});
});

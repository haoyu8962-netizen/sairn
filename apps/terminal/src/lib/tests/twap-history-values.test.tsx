/** @vitest-environment jsdom */

import type { TwapHistoryResponse } from "@nktkas/hyperliquid";
import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

// The real TWAP history and fill lists on the real hooks and the real market catalog, which leaves out delisted
// HIP-3 markets; only the transport hooks of @/lib/hyperliquid are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const LISTED = "xyz:LIVE";
const DELISTED = "xyz:GONE";

const mocks = vi.hoisted(() => ({ data: [] as unknown, markets: undefined as unknown }));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useInfo: () => ({ data: mocks.data, error: null, fetchStatus: "idle", isError: false, refetch: () => {} }),
	useMarkets: () => mocks.markets,
	useSubscription: () => ({ data: undefined, error: undefined, isStale: false, status: "active" }),
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ setActiveTab: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => "en-US",
}));

import { MobileTwapHistoryList } from "@/components/trade/mobile/mobile-twap-history-list";
import { TwapHistoryTable } from "@/components/trade/positions/twap-history-table";
import { createMarkets } from "@/lib/hyperliquid/markets/use-markets";

function createToken(index: number, name: string) {
	return {
		deployerTradingFeeShare: "0.0",
		evmContract: null,
		fullName: null,
		index,
		isCanonical: true,
		name,
		szDecimals: 2,
		tokenId: `0x${String(index).padStart(32, "0")}`,
		weiDecimals: 8,
	};
}

function createAsset(name: string, isDelisted = false) {
	return { marginTableId: 10, maxLeverage: 10, name, szDecimals: 5, ...(isDelisted ? { isDelisted } : null) };
}

function createCatalog() {
	const main = { collateralToken: 0, marginTables: [], universe: [createAsset("BTC")] };
	const dex = { collateralToken: 268, marginTables: [], universe: [createAsset(LISTED), createAsset(DELISTED, true)] };
	return createMarkets({
		allPerpMetas: [main, dex],
		env: "Mainnet",
		error: null,
		isLoading: false,
		perpDexs: [null, { deployer: OWNER, fullName: "xyz", name: "xyz" }],
		perpMeta: main,
		spotMeta: { tokens: [createToken(0, "USDC"), createToken(268, "USDT0")], universe: [] },
	} as unknown as Parameters<typeof createMarkets>[0]);
}

function createHistory(
	state: Partial<TwapHistoryResponse[number]["state"]>,
	status: TwapHistoryResponse[number]["status"] = { status: "finished" },
): TwapHistoryResponse {
	return [
		{
			state: {
				coin: "BTC",
				executedNtl: "180000",
				executedSz: "3",
				minutes: 10,
				randomize: false,
				reduceOnly: false,
				side: "B",
				stopPx: null,
				sz: "10",
				timestamp: 1_000_000,
				trigger: null,
				user: OWNER,
				...state,
			},
			status,
			time: 2_000,
			twapId: 7,
		},
	];
}

const HISTORY_LISTS = [
	["desktop", TwapHistoryTable],
	["phone", MobileTwapHistoryList],
] as const;

describe("TWAP history values", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.markets = createCatalog();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function render(List: ComponentType, data: unknown): string {
		mocks.data = data;
		act(() => root.render(<List />));
		return container.textContent ?? "";
	}

	function getLabelledSpan(label: string): HTMLSpanElement | undefined {
		return Array.from(container.querySelectorAll("span")).find((span) => span.textContent === label);
	}

	describe.each(HISTORY_LISTS)("%s history", (_name, List) => {
		it.each([
			{ executedSz: "3", sz: "10", label: "Partially filled" },
			{ executedSz: "9.99999", sz: "10", label: "Partially filled" },
			{ executedSz: "0", sz: "10", label: "Finished" },
			{ executedSz: "0.0", sz: "10", label: "Finished" },
			{ executedSz: "unreadable", sz: "10", label: "Finished" },
		])("a finished TWAP that executed $executedSz of $sz reads $label, not Filled", ({ executedSz, sz, label }) => {
			const text = render(List, createHistory({ executedSz, sz }));

			expect(text).not.toContain("Filled");
			expect(getLabelledSpan(label)?.className).toContain("text-market-close-muted");
			expect(getLabelledSpan(label)?.className).not.toContain("text-market-close-success");
		});

		it.each([
			["10", "10"],
			["10", "10.0"],
			["10.00001", "10"],
		])("a finished TWAP that executed %s of %s reads Filled in the success colour", (executedSz, sz) => {
			render(List, createHistory({ executedSz, sz }));

			expect(getLabelledSpan("Filled")?.className).toContain("text-market-close-success");
			expect(getLabelledSpan("Filled")?.className).not.toContain("text-market-close-muted");
		});

		it.each([
			["activated", "Running"],
			["terminated", "Canceled"],
		] as const)("a partly executed TWAP that is %s still reads %s", (status, label) => {
			const text = render(List, createHistory({}, { status }));

			expect(getLabelledSpan(label)?.className).toContain("text-market-close-muted");
			expect(text).not.toContain("Partially filled");
		});
	});
});

/** @vitest-environment jsdom */

import type { TwapHistoryResponse, UserFillsResponse } from "@nktkas/hyperliquid";
import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

// The real TWAP history, fill and running lists on the real hooks and the real market catalog, which leaves out delisted
// HIP-3 markets; only the transport hooks of @/lib/hyperliquid are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const LISTED = "xyz:LIVE";
const DELISTED = "xyz:GONE";

const mocks = vi.hoisted(() => ({ data: [] as unknown, markets: undefined as unknown, running: [] as unknown }));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useInfo: () => ({ data: mocks.data, error: null, fetchStatus: "idle", isError: false, refetch: () => {} }),
	useMarkets: () => mocks.markets,
	useSubscription: (method: string) => ({
		data: method === "twapStates" ? { states: mocks.running } : undefined,
		error: undefined,
		isStale: false,
		status: "active",
	}),
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));

vi.mock("@/hooks/trade/use-twap-cancel", () => ({
	useTwapCancel: () => ({ cancelTwap: vi.fn(), cancellingTwapId: null, feedback: null }),
}));

vi.mock("@/hooks/trade/use-twap-fill-history-csv", () => ({
	useTwapFillHistoryCsv: () => ({ exportCsv: vi.fn(), isExporting: false }),
}));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ setActiveTab: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => "en-US",
}));

import { MobileTwapFillHistoryList } from "@/components/trade/mobile/mobile-twap-fill-history-list";
import { MobileTwapHistoryList } from "@/components/trade/mobile/mobile-twap-history-list";
import { MobileTwapTab } from "@/components/trade/mobile/mobile-twap-tab";
import { TwapFillHistoryTable } from "@/components/trade/positions/twap-fill-history-table";
import { TwapHistoryTable } from "@/components/trade/positions/twap-history-table";
import { TwapTab } from "@/components/trade/positions/twap-tab";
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

function createFill(coin: string, sz = "0.00001"): UserFillsResponse[number] {
	return {
		closedPnl: "1",
		coin,
		crossed: true,
		dir: "Open Long",
		fee: "0.01",
		feeToken: "USDT0",
		hash: `0x${"0".repeat(64)}`,
		oid: 7,
		px: "2000000",
		side: "B",
		startPosition: "0",
		sz,
		tid: 7,
		time: 2_000_000,
		twapId: 7,
	};
}

const HISTORY_LISTS = [
	["desktop", TwapHistoryTable],
	["phone", MobileTwapHistoryList],
] as const;
const FILL_LISTS = [
	["desktop", TwapFillHistoryTable],
	["phone", MobileTwapFillHistoryList],
] as const;
const RUNNING_LISTS = [
	["desktop", TwapTab],
	["phone", MobileTwapTab],
] as const;

describe("TWAP history values", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.running = [];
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

	function hasElementReading(text: string): boolean {
		return Array.from(container.querySelectorAll("td, div")).some((element) => element.textContent === text);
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

		describe("total run time of a TWAP with a trigger", () => {
			const CREATED = 1_700_000_000;
			const MINUTE = 60;

			function createEvent(status: "activated" | "finished" | "terminated" | "waitingForTrigger", minute: number) {
				const [entry] = createHistory(
					{ minutes: 30, timestamp: CREATED * 1000, trigger: { px: "60000", above: false } },
					{ status },
				);
				return { ...entry, time: CREATED + minute * MINUTE } as TwapHistoryResponse[number];
			}

			function getNewestRunTime() {
				const row = container.querySelector("tbody tr, article");
				const label = Array.from(row?.querySelectorAll("div") ?? []).find(
					(element) => element.textContent === "Total Run Time",
				);
				return (label?.nextElementSibling ?? row?.querySelectorAll("td")[5])?.textContent;
			}

			it("leaves out the wait", () => {
				render(List, [createEvent("finished", 75), createEvent("activated", 45), createEvent("waitingForTrigger", 0)]);
				expect(getNewestRunTime()).toBe("00:30:00");
			});

			it.each([
				["was terminated while it waited", [createEvent("terminated", 20), createEvent("waitingForTrigger", 0)]],
				["has no known activation", [createEvent("finished", 75)]],
			])("is a placeholder when it %s", (_case, events) => {
				render(List, events);
				expect(getNewestRunTime()).toBe("-");
			});
		});

		it("still measures a TWAP without a trigger from its listed time", () => {
			expect(render(List, createHistory({}))).toContain("00:16:40");
		});

		it("keeps the exact sizes of a delisted market", () => {
			const text = render(
				List,
				createHistory({ coin: DELISTED, executedNtl: "240", executedSz: "0.00012", sz: "0.00034" }),
			);

			expect(text).toContain(`0.00012 ${DELISTED}`);
			expect(text).toContain(`0.00034 ${DELISTED}`);
		});

		it("pads the sizes of a listed market to its size decimals", () => {
			const text = render(List, createHistory({ coin: LISTED }));

			expect(text).toContain("3.00000 LIVE");
			expect(text).toContain("10.00000 LIVE");
		});
	});

	describe.each(FILL_LISTS)("%s fill history", (_name, List) => {
		it("shows a delisted HIP-3 fill with its exact size and no guessed quote token", () => {
			const text = render(List, [{ fill: createFill(DELISTED), twapId: 7 }]);

			expect(text).toContain(`0.00001 ${DELISTED}`);
			expect(hasElementReading("20.00")).toBe(true);
			expect(text).not.toContain("USDC");
		});

		it("names the collateral of a listed HIP-3 market in the trade value", () => {
			const text = render(List, [{ fill: createFill(LISTED, "0.0001"), twapId: 7 }]);

			expect(text).toContain("0.00010 LIVE");
			expect(hasElementReading("200.00 USDT")).toBe(true);
			expect(text).not.toContain("USDC");
		});

		it("keeps USDC for a main-DEX perp, listed or not", () => {
			expect(render(List, [{ fill: createFill("BTC"), twapId: 7 }])).toContain("20.00 USDC");
			expect(render(List, [{ fill: createFill("RETIRED"), twapId: 7 }])).toContain("20.00 USDC");
		});
	});

	describe.each(RUNNING_LISTS)("%s running TWAPs", (_name, List) => {
		function renderRunning(state: Partial<TwapHistoryResponse[number]["state"]>) {
			mocks.running = createHistory({ executedNtl: "0.000149988", ...state }).map((entry) => [
				entry.twapId,
				entry.state,
			]);
			return render(List, []);
		}

		it("keeps the exact sizes and price of a market missing from the catalog", () => {
			const text = renderRunning({ coin: DELISTED, executedSz: "0.00012", sz: "0.00034" });

			expect(text).toContain(`0.00012 / 0.00034 ${DELISTED}`);
			expect(text).toContain("$1.2499");
		});

		it("pads the sizes of a listed market to its size decimals", () => {
			expect(renderRunning({ coin: LISTED })).toContain("3.00000 / 10.00000 LIVE");
		});
	});
});

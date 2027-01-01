/** @vitest-environment jsdom */

import type { UserFillsResponse } from "@nktkas/hyperliquid";
import { act, type ComponentType, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const MARKET = {
	kind: "spot",
	pairName: "BTC/USDC",
	shortName: "BTC",
	szDecimals: 5,
	tokensInfo: [{ name: "UBTC" }, { name: "USDC" }],
};

const mocks = vi.hoisted(() => ({ fills: [] as UserFillsResponse, isMobile: false, numberFormat: "en-US" }));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children?: ReactNode }) => <a href="/">{children}</a>,
}));
vi.mock("@/components/trade/components/asset-badge", () => ({
	AssetBadge: ({ coin }: { coin: string }) => <span>{coin}</span>,
}));
vi.mock("@/components/trade/header/top-nav", () => ({ TopNav: () => null }));
vi.mock("@/components/trade/mobile/mobile-header", () => ({ MobileHeader: () => null }));
vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ setActiveTab: vi.fn() }),
}));
vi.mock("@/components/trade/testnet-banner", () => ({ TestnetBanner: () => null }));
vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/trade/use-history-csv-export", () => ({
	useUserFillsCsvExport: () => ({ exportCsv: vi.fn(), isExporting: false }),
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/hooks/trade/use-trade-history", () => ({
	useTradeHistory: () => ({
		error: null,
		fills: mocks.fills,
		isOffline: false,
		isRefreshing: false,
		reachedLimit: false,
		refresh: vi.fn(),
		status: "ready",
	}),
}));
vi.mock("@/hooks/trade/use-twap-fill-history-csv", () => ({
	useTwapFillHistoryCsv: () => ({ exportCsv: vi.fn(), isExporting: false }),
}));
vi.mock("@/hooks/trade/use-twap-slice-fills", () => ({
	useTwapSliceFills: () => ({
		canConfirmEmpty: true,
		fills: mocks.fills,
		hasMore: false,
		isConnected: true,
		isRealtimeDegraded: false,
		loadMore: vi.fn(),
		retryRealtime: vi.fn(),
		status: "ready",
	}),
}));
vi.mock("@/hooks/trade/use-user-fills", () => ({
	useUserFills: () => ({
		bufferedFills: mocks.fills,
		error: null,
		fills: mocks.fills,
		isConnected: true,
		isOffline: false,
		isStale: false,
		status: "ready",
	}),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mocks.isMobile, useOnlineStatus: () => true }));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	getExplorerTxUrl: () => "https://example.com/tx",
	useMarkets: () => ({
		getMarket: () => MARKET,
		getSzDecimals: () => MARKET.szDecimals,
		getTokenDisplayName: (name: string) => (name === "UBTC" ? "BTC" : name),
	}),
}));
vi.mock("@/lib/lazy", () => ({ createLazyComponent: () => () => null }));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => mocks.numberFormat,
	useIsTestnet: () => false,
}));

import { MobileHistoryTab } from "@/components/trade/mobile/mobile-history-tab";
import { MobileTwapFillHistoryList } from "@/components/trade/mobile/mobile-twap-fill-history-list";
import { HistoryTab } from "@/components/trade/positions/history-tab";
import { TwapFillHistoryTable } from "@/components/trade/positions/twap-fill-history-table";
import { TradeHistoryPage } from "@/components/trade-history/trade-history-page";

function TradeHistory() {
	return <TradeHistoryPage address={OWNER} />;
}

const SURFACES: ReadonlyArray<[string, ComponentType, boolean, boolean]> = [
	["the trade history page's table", TradeHistory, false, false],
	["the trade history page's phone cards", TradeHistory, true, false],
	["the desktop trade history tab", HistoryTab, false, false],
	["the phone trade history tab", MobileHistoryTab, true, false],
	["the desktop TWAP fills", TwapFillHistoryTable, false, true],
	["the phone TWAP fills", MobileTwapFillHistoryList, true, true],
];

function createFill(fee: string, feeToken: string, twapId: number | null): UserFillsResponse[number] {
	return {
		closedPnl: "0",
		coin: "@142",
		crossed: true,
		dir: "Buy",
		fee,
		feeToken,
		hash: `0x${"ab".repeat(32)}`,
		oid: 1,
		px: "100000",
		side: "B",
		startPosition: "0",
		sz: "0.005",
		tid: 1,
		time: 1_800_000_000_000,
		twapId,
	};
}

describe.each(SURFACES)("the fee of a fill in %s", (_name, Surface, isMobile, isTwap) => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.isMobile = isMobile;
		mocks.numberFormat = "en-US";
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function renderFee(fee: string, feeToken: string): string | null | undefined {
		mocks.fills = [createFill(fee, feeToken, isTwap ? 7 : null)];
		act(() => root.render(<Surface />));
		for (const toggle of container.querySelectorAll<HTMLButtonElement>('article button[aria-expanded="false"]')) {
			act(() => toggle.click());
		}
		const column = Array.from(container.querySelectorAll("th")).findIndex((head) => head.textContent === "Fee");
		if (column >= 0 && !isMobile) return container.querySelectorAll("tbody td")[column]?.textContent;
		const label = Array.from(container.querySelectorAll("article *")).find(
			(element) => element.children.length === 0 && element.textContent === "Fee",
		);
		return label?.nextElementSibling?.textContent;
	}

	it.each([
		["a $500 spot buy", "0.0000035", "0.0000035 BTC"],
		["a $10 spot buy", "0.00000007", "0.00000007 BTC"],
		["a fee with all ten decimals of UBTC", "0.0000035123", "0.0000035123 BTC"],
		["a fee just under the fifth decimal", "0.0000099", "0.0000099 BTC"],
		["the smallest fee five decimals can show", "0.00001", "0.00001 BTC"],
		["a $2,100 spot buy", "0.000015", "0.000015 BTC"],
		["a $5,000 spot buy", "0.000035", "0.000035 BTC"],
		["a fee just under 0.001", "0.0009999", "0.0009999 BTC"],
		["a rebate", "-0.0000035", "-0.0000035 BTC"],
		["a rebate above the fifth decimal", "-0.000015", "-0.000015 BTC"],
	])("keeps the exchange's digits for a fee below 0.001: %s", (_case, fee, expected) => {
		expect(renderFee(fee, "UBTC")).toBe(expected);
	});

	it.each([
		["a fee of 0.001", "0.001", "0.00100 BTC"],
		["a larger fee", "0.0012345678", "0.00123 BTC"],
		["a larger rebate", "-0.0012", "-0.00120 BTC"],
		["no fee", "0", "0.00000 BTC"],
		["no fee with decimals", "0.0", "0.00000 BTC"],
	])("keeps five decimals for %s", (_case, fee, expected) => {
		expect(renderFee(fee, "UBTC")).toBe(expected);
	});

	it("keeps the digits of a tiny quote-token fee as well", () => {
		expect(renderFee("0.000004", "USDC")).toBe("0.000004 USDC");
	});

	it("writes a large fee in full", () => {
		expect(renderFee("12345.678901", "USDC")).toBe("12,345.67890 USDC");
	});

	it("writes a small fee with the decimal sign of the number-format setting", () => {
		mocks.numberFormat = "de-DE";
		expect(renderFee("0.0000035", "UBTC")).toBe("0,0000035 BTC");
	});
});

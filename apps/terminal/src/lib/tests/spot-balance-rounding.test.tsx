// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
	formatLocale: "en-US",
	orderEntry: null as unknown,
	perpRows: [] as unknown[],
	spotRows: [] as unknown[],
	szDecimals: 0,
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => state.formatLocale,
}));
vi.mock("@/hooks/trade/use-order-entry-data", () => ({ useOrderEntryData: () => state.orderEntry }));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isConnected: true, hasWalletAccess: true, sessionMode: "wallet" }),
}));
vi.mock("@/lib/hyperliquid", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid")>()),
	useSelectedMarketInfo: () => ({ data: MARKET }),
}));
vi.mock("@/components/trade/components/trade-size-slider", () => ({ TradeSizeSlider: () => null }));
vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin, hideName }: { coin: string; hideName?: boolean }) => (hideName ? null : <span>{coin}</span>),
}));
vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/use-geo-restriction", () => ({ useGeoRestriction: () => ({ actionsBlocked: false }) }));
vi.mock("@/hooks/trade/use-balance-rows", () => ({
	useBalanceRows: () => ({
		accountAbstraction: "unifiedAccount",
		accountDataReady: true,
		accountModeReady: true,
		accountModeSetup: "not-applicable",
		balances: [...state.perpRows, ...state.spotRows],
		hasError: false,
		internalTransfersEnabled: false,
		isConnected: true,
		isDataStale: false,
		isLoading: false,
		perpBalances: state.perpRows,
		perpFundsActionsEnabled: true,
		showBalanceAccountType: false,
		spotBalanceRows: state.spotRows,
	}),
}));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, path: "external" }),
}));
vi.mock("@/hooks/trade/use-funds-action-availability", () => ({
	useFundsActionAvailability: () => ({
		assertFreshGeoAllowed: vi.fn(),
		internalTransfer: { available: true },
		withdrawal: { available: true },
	}),
}));
vi.mock("@/lib/hyperliquid/markets/use-spot-tokens", () => ({
	useSpotTokens: () => ({ getToken: () => ({ szDecimals: state.szDecimals }) }),
}));
vi.mock("@/components/trade/positions/send-modal", () => ({ SendModal: () => null }));
vi.mock("@/components/trade/positions/transfer-modal", () => ({ TransferModal: () => null }));

import { TokenSelectorDropdown } from "@/components/trade/components/token-selector-dropdown";
import { MobileBalancesTab } from "@/components/trade/mobile/mobile-balances-tab";
import { BalancesTab } from "@/components/trade/positions/balances-tab";
import { TradeFormFields } from "@/components/trade/tradebox/trade-form-fields";
import { type BalanceRow, getSpotBalanceRows } from "@/domain/trade/balances";
import { deriveOrderEntry } from "@/domain/trade/order/derive";
import { getNumberFormatters } from "@/lib/format";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { formatBalanceAmount, formatDebtAmount } from "@/lib/trade/balance-format";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { createI18nRoot } from "./harness/react";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const MARKET = {
	assetId: 10000,
	kind: "spot",
	markPx: "20",
	midPx: "20",
	markPriceStatus: "success",
	name: "PURR/USDC",
	pairName: "PURR/USDC",
	quoteToken: { name: "USDC" },
	szDecimals: 0,
	tokensInfo: [{ name: "PURR" }, { name: "USDC" }],
};

function deriveSpotEntry(side: "buy" | "sell", purr: string, usdc: string, szDecimals: number, hold = "0") {
	const spotBalances = [
		{ coin: "PURR", token: 1, total: purr, hold, entryNtl: "1" },
		{ coin: "USDC", token: 0, total: usdc, hold, entryNtl: "0" },
	] as never;
	state.szDecimals = szDecimals;
	state.spotRows = getSpotBalanceRows(spotBalances, "unifiedAccount", { PURR: "20" });
	const derived = deriveOrderEntry({
		isConnected: true,
		market: { ...MARKET, szDecimals } as never,
		side,
		conversionPrice: 20,
		markPx: 20,
		sizeMode: "base",
		sizeInput: "",
		spotBalances,
		accountAbstraction: "unifiedAccount",
		maxTradeSzs: null,
		availableToTrade: null,
		marketOrderSizing: null,
	});
	state.orderEntry = {
		...derived,
		leverage: 1,
		hasAvailabilityError: false,
		isAvailabilityBlocked: false,
		isAvailabilityLoading: false,
		isAvailabilityStale: false,
		isBalanceAvailabilityBlocked: false,
	};
	return derived;
}

describe("held and available balances never read above the real balance", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		state.formatLocale = "en-US";
		state.perpRows = [];
		state.spotRows = [];
		container = document.body.appendChild(document.createElement("div"));
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function renderTables() {
		act(() =>
			root.render(
				<>
					<section data-testid="desktop">
						<BalancesTab />
					</section>
					<section data-testid="phone">
						<MobileBalancesTab />
					</section>
				</>,
			),
		);
		const cells = [...container.querySelectorAll('[data-testid="desktop"] tbody tr td')].map(
			(cell) => cell.textContent,
		);
		const phone = [...container.querySelectorAll('[data-testid="phone"] article div')].find(
			(node) => node.children.length === 0 && node.textContent?.startsWith("Available"),
		);
		return { total: cells[1], available: cells[2], phone: phone?.textContent };
	}

	function renderFormAvailable(side: "buy" | "sell") {
		let actions!: ReturnType<typeof useOrderEntryActions>;
		function Form() {
			actions = useOrderEntryActions();
			return (
				<TradeFormFields
					orderEntryData={state.orderEntry as never}
					visibleValidationErrors={[]}
					price={20}
					positionSize={0}
					swapTargetToken={null}
					onSizeModeToggle={vi.fn()}
					onSizePercentApply={vi.fn()}
					onSwapClick={vi.fn()}
				/>
			);
		}
		act(() => root.render(<Form />));
		act(() => actions.setSide(side));
		return container.querySelector('button[title="Use max available balance"]')?.textContent;
	}

	it.each([
		{ balance: "9.993", szDecimals: 0, shown: "9" },
		{ balance: "0.6", szDecimals: 0, shown: "0" },
		{ balance: "0.999996", szDecimals: 5, shown: "0.99999" },
		{ balance: "1234567.899", szDecimals: 2, shown: "1,234,567.89" },
		{ balance: "10", szDecimals: 0, shown: "10" },
		{ balance: "1.00001", szDecimals: 5, shown: "1.00001" },
		{ balance: "12.5", szDecimals: 2, shown: "12.50" },
	])("balances tabs show $balance at $szDecimals decimals as $shown", ({ balance, szDecimals, shown }) => {
		deriveSpotEntry("sell", balance, "0", szDecimals);
		expect(renderTables()).toEqual({ total: shown, available: shown, phone: `Available ${shown}` });
	});

	it("the order form shows the base balance a sell can use, in line with its maximum size", () => {
		const { maxSize } = deriveSpotEntry("sell", "9.993", "0", 0);
		expect(maxSize).toBe(9);
		expect(renderFormAvailable("sell")).toBe("9 PURR");
	});

	it("the order form shows the quote balance a buy can use with its two decimals", () => {
		deriveSpotEntry("buy", "0", "99.996", 0);
		expect(renderFormAvailable("buy")).toBe("99.99 USDC");
		deriveSpotEntry("buy", "0", "99.99", 0);
		expect(renderFormAvailable("buy")).toBe("99.99 USDC");
	});

	it("keeps an available balance beyond double precision exact from the account data to the order form", () => {
		deriveSpotEntry("sell", "200000001", "0", 0, "0.00000001");
		expect(renderFormAvailable("sell")).toBe("200,000,000 PURR");
		deriveSpotEntry("buy", "0", "200000001", 0, "0.00000001");
		expect(renderFormAvailable("buy")).toBe("200,000,000.99 USDC");
	});

	it.each([
		["buy", "200,000,000.99 USDC"],
		["sell", "300,000,000.99 USDC"],
	] as const)("shows the exact amount a perp %s can use", (side, shown) => {
		const derived = deriveOrderEntry({
			isConnected: true,
			market: { assetId: 0, kind: "perp", name: "BTC", pairName: "BTC-USDC", szDecimals: 5 } as never,
			side,
			conversionPrice: 20,
			markPx: 20,
			sizeMode: "base",
			sizeInput: "",
			spotBalances: [],
			accountAbstraction: "unifiedAccount",
			maxTradeSzs: [10, 10],
			availableToTrade: ["200000000.99999999", "300000000.99999999"],
			marketOrderSizing: null,
		});
		state.orderEntry = { ...derived, leverage: 1, isBalanceAvailabilityBlocked: false };
		expect(renderFormAvailable(side)).toBe(shown);
	});

	it.each([
		{ tradeAvailable: null, available: "—" },
		{ tradeAvailable: "99.996", available: "99.99" },
		{ tradeAvailable: "99.99", available: "99.99" },
	])("the collateral row shows $tradeAvailable available to trade as $available", ({ tradeAvailable, available }) => {
		const row: BalanceRow = {
			asset: "USDC",
			type: "perp",
			available: "250.5",
			transferable: "250.5",
			tradeAvailable,
			inOrder: "0",
			total: "299.996",
			usdValue: "299.996",
			entryNtl: "0",
		};
		state.perpRows = [row];
		expect(renderTables()).toEqual({ total: "299.99", available, phone: `Available ${available}` });
	});

	it("writes the balances with the number-format separators and follows a change", () => {
		deriveSpotEntry("sell", "1234.567", "0", 2);
		expect(renderTables().total).toBe("1,234.56");
		state.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(renderTables()).toEqual({ total: "1.234,56", available: "1.234,56", phone: "Available 1.234,56" });
	});

	it("the swap token list cuts a balance off at four decimals", async () => {
		act(() =>
			root.render(
				<TokenSelectorDropdown
					tokens={[{ name: "PURR", displayName: "PURR" } as never]}
					selectedToken="PURR"
					onSelect={vi.fn()}
					getBalance={() => "0.99999"}
				/>,
			),
		);
		const trigger = container.querySelector<HTMLElement>('button, [role="button"]');
		await act(async () => trigger?.click());
		const item = document.querySelector('[role^="menuitem"]');
		expect(item?.textContent).toContain("0.9999");
		expect(item?.textContent).not.toContain("1.0000");
	});
});

describe("formatBalanceAmount", () => {
	const numberFormat = getNumberFormatters();

	it("never shows a debt smaller than it is", () => {
		expect(formatBalanceAmount("-9.991", { decimals: 2 }, numberFormat)).toBe("-10.00");
		expect(formatBalanceAmount("-9.99", { decimals: 2 }, numberFormat)).toBe("-9.99");
	});

	it("keeps every digit of a balance beyond double precision", () => {
		expect(formatBalanceAmount("100000000000.123459", { decimals: 5, symbol: "PURR" }, numberFormat)).toBe(
			"100,000,000,000.12345 PURR",
		);
		expect(formatBalanceAmount("0.00000009", { decimals: 7 }, numberFormat)).toBe("0.0000000");
	});

	it.each([null, undefined, "", "abc", Number.NaN])("returns the placeholder for %s", (value) => {
		expect(formatBalanceAmount(value, { decimals: 2, symbol: "USDC" }, numberFormat)).toBe("-");
	});
});

describe("formatDebtAmount", () => {
	const numberFormat = getNumberFormatters();

	it.each([
		{ value: "10.004", shown: "10.01 USDC" },
		{ value: "10.01", shown: "10.01 USDC" },
		{ value: "0.00000001", shown: "0.01 USDC" },
		{ value: "0", shown: "0.00 USDC" },
		{ value: undefined, shown: "-" },
	])("shows a debt of $value as $shown", ({ value, shown }) => {
		expect(formatDebtAmount(value, { decimals: 2, symbol: "USDC" }, numberFormat)).toBe(shown);
	});
});

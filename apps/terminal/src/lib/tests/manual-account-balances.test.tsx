// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileBalancesTab } from "@/components/trade/mobile/mobile-balances-tab";
import { BalancesTab } from "@/components/trade/positions/balances-tab";
import { PositionsPanel } from "@/components/trade/positions/positions-panel";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const MAIN_MARKET = { kind: "perp", name: "BTC" };
const XYZ_MARKET = { kind: "builderPerp", name: "xyz:TSLA", dex: "xyz", quoteToken: { index: 0, name: "USDC" } };
const KM_MARKET = { kind: "builderPerp", name: "km:US500", dex: "km", quoteToken: { index: 360, name: "USDH" } };
const EMPTY_MESSAGE = "No balances found. Deposit funds to start trading.";

const state = vi.hoisted(() => ({
	builderPerp: [] as unknown[],
	dexEntries: undefined as unknown[] | undefined,
	dexValues: {} as Record<string, string>,
	hideSmall: false,
	market: undefined as unknown,
	mode: "disabled",
	prices: {} as Record<string, string>,
	priceStatus: "success",
	restData: undefined as unknown,
	restIsStale: false,
	restStatus: "success" as "success" | "pending" | "error",
	restValues: {} as Record<string, string>,
	spotBalances: [] as unknown[],
	spotState: undefined as unknown,
	tradeAvailable: "0",
}));

function dexState(accountValue: string) {
	const summary = { accountValue, totalNtlPos: "0", totalRawUsd: accountValue, totalMarginUsed: "0" };
	return {
		marginSummary: summary,
		crossMarginSummary: summary,
		crossMaintenanceMarginUsed: "0",
		withdrawable: accountValue,
		assetPositions: [],
		time: 1,
	};
}

vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin }: { coin: string }) => <span>{coin}</span>,
}));
vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: OWNER,
		isConnected: true,
		isResolving: false,
		hasWalletAccess: true,
		sessionMode: "wallet",
	}),
}));
vi.mock("@/lib/hyperliquid", () => ({
	getAccountLedgerRefreshKey: () => undefined,
	useInfo: (method: string, params?: { dex?: string }) => {
		if (method === "userAbstraction") return { status: "success", data: state.mode };
		if (method === "clearinghouseState" && state.restData !== undefined)
			return { status: state.restStatus, data: state.restData, isStale: state.restIsStale, dataUpdatedAt: 1 };
		const restValue = state.restValues[params?.dex ?? ""];
		if (method !== "clearinghouseState" || restValue === undefined)
			return { status: state.restStatus, data: undefined, isStale: true, dataUpdatedAt: 0 };
		return { status: state.restStatus, data: dexState(restValue), isStale: state.restIsStale, dataUpdatedAt: 1 };
	},
	useMarkets: () => ({
		builderPerp: state.builderPerp,
		getMarket: () => undefined,
		getToken: () => ({ index: 0 }),
	}),
	useSelectedMarketInfo: () => ({ data: state.market }),
	useUserPositions: () => ({ positions: [], isLoading: false, hasError: false, isStale: false }),
	useSubscription: (method: string) => ({
		data:
			method === "allDexsClearinghouseState"
				? {
						user: OWNER,
						clearinghouseStates:
							state.dexEntries ?? Object.entries(state.dexValues).map(([dex, value]) => [dex, dexState(value)]),
					}
				: method === "spotState"
					? { user: OWNER, spotState: state.spotState ?? { balances: state.spotBalances } }
					: undefined,
		isStale: false,
		status: "active",
		lastMessageAt: 1,
	}),
}));
vi.mock("@/lib/hyperliquid/hooks/useMarketsInfo", () => ({ useSelectedMarketInfo: () => ({ data: state.market }) }));
vi.mock("@/hooks/trade/use-active-asset-data", () => ({
	useActiveAssetData: () => ({
		data: { availableToTrade: [state.tradeAvailable, state.tradeAvailable] },
		market: state.market,
		status: "success",
	}),
}));
vi.mock("@/hooks/trade/use-spot-token-usd-prices", () => ({
	useSpotTokenUsdPriceState: () => ({ prices: state.prices, status: state.priceStatus }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({ useGeoRestriction: () => ({ actionsBlocked: false }) }));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, path: "external", reason: null }),
}));
vi.mock("@/hooks/trade/use-funds-action-availability", () => ({
	useFundsActionAvailability: () => ({
		internalTransfer: { available: true, reason: null, unavailableReason: null },
		withdrawal: { available: true, reason: null, unavailableReason: null },
	}),
}));
vi.mock("@/lib/hyperliquid/markets/use-spot-tokens", () => ({ useSpotTokens: () => ({ getToken: () => undefined }) }));
vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: vi.fn() }),
	useSwapModalActions: () => ({ open: vi.fn() }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	useHideSmallBalances: () => state.hideSmall,
	usePositionsActiveTab: () => "balances",
}));
vi.mock("@/components/trade/positions/send-modal", () => ({ SendModal: () => null }));
vi.mock("@/components/trade/positions/transfer-modal", () => ({ TransferModal: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function resetState() {
	state.builderPerp = [XYZ_MARKET, KM_MARKET];
	state.dexEntries = undefined;
	state.dexValues = { "": "10000", xyz: "0", km: "0" };
	state.hideSmall = false;
	state.market = XYZ_MARKET;
	state.mode = "disabled";
	state.prices = {};
	state.priceStatus = "success";
	state.restData = undefined;
	state.restIsStale = false;
	state.restStatus = "success";
	state.restValues = {};
	state.spotBalances = [];
	state.spotState = undefined;
	state.tradeAvailable = "0";
}

/** Successful answers that hold no readable balance, so they prove nothing empty. */
const UNREADABLE_ANSWERS: { answer: string; arrange: () => void }[] = [
	{
		answer: "a null REST answer for the selected DEX",
		arrange: () => {
			state.dexValues = { "": "0" };
			state.restData = null;
		},
	},
	{
		answer: "a REST answer without summaries for the selected DEX",
		arrange: () => {
			state.dexValues = { "": "0" };
			state.restData = {};
		},
	},
	{
		answer: "a REST answer with an unreadable amount for the selected DEX",
		arrange: () => {
			state.dexValues = { "": "0" };
			state.restData = dexState("unknown");
		},
	},
	{
		answer: "a spot state without balances",
		arrange: () => {
			state.dexValues = { "": "0", xyz: "0" };
			state.spotState = {};
		},
	},
	{
		answer: "a main DEX entry without summaries",
		arrange: () => {
			state.dexEntries = [
				["", {}],
				["xyz", dexState("0")],
			];
		},
	},
	{
		answer: "two entries for one DEX",
		arrange: () => {
			state.dexEntries = [
				["", dexState("0")],
				["xyz", dexState("25")],
				["xyz", dexState("25")],
			];
		},
	},
];

describe.each([
	{ surface: "desktop", Tab: BalancesTab, rowSelector: "tbody tr", mainActions: ["To Spot", "Send", "Withdraw"] },
	{ surface: "phone", Tab: MobileBalancesTab, rowSelector: "article", mainActions: ["Transfer"] },
])("$surface Balances of a Manual account", ({ surface, Tab, rowSelector, mainActions }) => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		resetState();
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function renderRows() {
		act(() => root.render(<Tab />));
		return [...container.querySelectorAll(rowSelector)].map((row) => ({
			text: row.textContent ?? "",
			actions: [...row.querySelectorAll("button")].map((button) => button.textContent?.trim()),
		}));
	}

	it("lists the main DEX balance on a main DEX market", () => {
		state.market = MAIN_MARKET;
		const rows = renderRows();
		expect(rows).toHaveLength(1);
		expect(rows[0].text).toContain("USDCTrading");
		expect(rows[0].text).toMatch(/\$10(,000|(\.00)?K)/);
		expect(rows[0].actions).toEqual(mainActions);
	});

	it("keeps the main DEX balance and its actions when a HIP-3 market is selected", () => {
		const rows = renderRows();
		expect(container.textContent).not.toContain(EMPTY_MESSAGE);
		expect(rows).toHaveLength(1);
		expect(rows[0].text).toContain("USDCTrading");
		expect(rows[0].text).toMatch(/\$10(,000|(\.00)?K)/);
		expect(rows[0].actions).toEqual(mainActions);
	});

	it("lists every funded DEX under its own name and offers funds actions only for the main DEX", () => {
		state.dexValues = { "": "10000", xyz: "25", km: "40" };
		state.prices = { USDH: "0.5" };
		state.tradeAvailable = "75";
		const rows = renderRows();
		expect(rows).toHaveLength(3);

		expect(rows[0].text).toContain("USDCTrading");
		expect(rows[0].text).toContain("10,000.00");
		expect(rows[1].text).toContain("USDCxyz");
		expect(rows[1].text).toContain("75.00");
		expect(rows[1].text).toContain("$25.00");
		expect(rows[2].text).toContain("USDHkm");
		expect(rows[2].text).toContain("40.00");
		expect(rows[2].text).toContain("$20.00");
		expect(rows.map((row) => row.actions)).toEqual([mainActions, [], []]);
	});

	it("lists the same rows whichever market is selected", () => {
		state.dexValues = { "": "10000", xyz: "25", km: "40" };
		state.prices = { USDH: "0.5" };
		state.tradeAvailable = "1";
		const names = [MAIN_MARKET, XYZ_MARKET, KM_MARKET].map((market) => {
			state.market = market;
			return renderRows().map((row) => /^(USD[CH])(Trading|xyz|km)/.exec(row.text)?.[0]);
		});
		expect(names).toEqual(Array(3).fill(["USDCTrading", "USDCxyz", "USDHkm"]));
	});

	it("leaves the value of a DEX unknown until its collateral has a price or a name", () => {
		state.dexValues = { "": "0", xyz: "0", km: "40", new: "7" };
		state.priceStatus = "loading";
		const rows = renderRows();
		expect(rows).toHaveLength(2);
		expect(rows[0].text).toContain("USDHkm");
		expect(rows[1].text).toContain("—new");
		for (const row of rows) expect(row.text).not.toContain("$");
	});

	it("does not call the account empty from a snapshot without the main DEX", () => {
		state.dexValues = { xyz: "0", km: "0" };
		expect(renderRows()).toEqual([]);
		expect(container.textContent).not.toContain(EMPTY_MESSAGE);
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it("waits for the main DEX in the snapshot with a main DEX market selected too", () => {
		state.market = MAIN_MARKET;
		state.dexValues = { xyz: "0", km: "0" };
		state.restValues = { "": "0" };
		expect(renderRows()).toEqual([]);
		expect(container.textContent).not.toContain(EMPTY_MESSAGE);
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it.each([
		{ answer: "failed to refresh", restStatus: "error", restIsStale: true },
		{ answer: "is out of date", restStatus: "success", restIsStale: true },
	] as const)("neither lists nor calls empty a selected DEX whose cached REST answer $answer", (rest) => {
		state.dexValues = { "": "0" };
		state.restStatus = rest.restStatus;
		state.restIsStale = rest.restIsStale;
		for (const cached of ["0", "25"]) {
			state.restValues = { xyz: cached };
			expect(renderRows()).toEqual([]);
			expect(container.textContent).not.toContain(EMPTY_MESSAGE);
		}
	});

	it("ignores a failed REST answer about a DEX the snapshot holds", () => {
		state.dexValues = { "": "0", xyz: "0" };
		state.restValues = { xyz: "25" };
		state.restStatus = "error";
		state.restIsStale = true;
		expect(renderRows()).toEqual([]);
		expect(container.textContent).toContain(EMPTY_MESSAGE);
	});

	it.each(UNREADABLE_ANSWERS)("neither lists nor calls empty an account with $answer", ({ arrange }) => {
		arrange();
		expect(renderRows()).toEqual([]);
		expect(container.textContent).not.toContain(EMPTY_MESSAGE);
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it("calls an account empty when a valid REST answer completes the zero balances", () => {
		state.dexValues = { "": "0" };
		state.restValues = { xyz: "0" };
		expect(renderRows()).toEqual([]);
		expect(container.textContent).toContain(EMPTY_MESSAGE);
	});

	it.each(
		(["unifiedAccount", "portfolioMargin"] as const).flatMap((mode) =>
			[
				{ mode, answer: "failed to refresh", restStatus: "error", restIsStale: true, restValues: { xyz: "25" } },
				{ mode, answer: "is out of date", restStatus: "success", restIsStale: true, restValues: { xyz: "25" } },
				{ mode, answer: "failed", restStatus: "error", restIsStale: true, restValues: {} },
				{ mode, answer: "is pending", restStatus: "pending", restIsStale: true, restValues: {} },
			].map((entry) => ({ ...entry, restStatus: entry.restStatus as typeof state.restStatus })),
		),
	)("keeps the shared $mode balance while the selected DEX's REST answer $answer", (entry) => {
		state.mode = entry.mode;
		state.dexValues = { "": "0" };
		state.restStatus = entry.restStatus;
		state.restIsStale = entry.restIsStale;
		state.restValues = entry.restValues;
		state.spotBalances = [{ coin: "USDC", token: 0, total: "500", hold: "0", entryNtl: "0" }];
		const rows = renderRows();
		expect(rows).toHaveLength(1);
		expect(rows[0].text).toContain("$500.00");
	});

	it("still calls an account with nothing on any DEX empty", () => {
		state.dexValues = { "": "0", xyz: "0", km: "0.0" };
		expect(renderRows()).toEqual([]);
		expect(container.textContent).toContain(EMPTY_MESSAGE);
	});

	it("keeps one shared row in unified mode", () => {
		state.mode = "unifiedAccount";
		state.dexValues = { "": "100", xyz: "200", km: "300" };
		state.spotBalances = [{ coin: "USDC", token: 0, total: "500", hold: "0", entryNtl: "0" }];
		const rows = renderRows();
		expect(rows).toHaveLength(1);
		expect(rows[0].text).toContain("$500.00");
		expect(rows[0].text).not.toMatch(/Trading|xyz|km/);
	});

	it("hides a small DEX balance by its USD value where Hide small exists", () => {
		state.hideSmall = true;
		state.dexValues = { "": "10000", xyz: "6", km: "6" };
		state.prices = { USDH: "0.5" };
		const names = renderRows().map((row) => /^USD[CH](Trading|xyz|km)/.exec(row.text)?.[1]);
		expect(names).toEqual(surface === "desktop" ? ["Trading", "xyz"] : ["Trading", "xyz", "km"]);
	});
});

const PENDING_LIST = '[data-slot="passive-data-placeholder"]';

describe("desktop Balances count of a Manual account", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		resetState();
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	async function renderPanel() {
		await act(async () => root.render(<PositionsPanel />));
		await vi.waitFor(() => expect(container.querySelector(`tbody tr, ${PENDING_LIST}`)).not.toBeNull());
		return {
			label: container.querySelector('[data-positions-tab="balances"]')?.textContent,
			rows: container.querySelectorAll("tbody tr").length,
			pending: container.querySelector(PENDING_LIST) !== null,
		};
	}

	it("counts the selected DEX that only the REST answer knows, as the list does", async () => {
		state.dexValues = { "": "10000" };
		state.restValues = { xyz: "25" };
		expect(await renderPanel()).toEqual({ label: "Balances(2)", rows: 2, pending: false });
	});

	it("counts a selected DEX that holds nothing but can trade, as the list does", async () => {
		state.dexValues = { "": "10000", xyz: "0" };
		state.tradeAvailable = "12";
		expect(await renderPanel()).toEqual({ label: "Balances(2)", rows: 2, pending: false });
	});

	it.each([
		{ selected: "a HIP-3", market: XYZ_MARKET },
		{ selected: "the main DEX", market: MAIN_MARKET },
	])("shows no count while the snapshot lacks the main DEX with $selected market selected", async ({ market }) => {
		state.market = market;
		state.dexValues = { xyz: "25" };
		state.restValues = { "": "10000" };
		expect(await renderPanel()).toMatchObject({ label: "Balances", pending: true });
	});

	it.each([
		{ answer: "failed to refresh", restStatus: "error" },
		{ answer: "is out of date", restStatus: "success" },
	] as const)("shows no count while the cached REST answer for the selected DEX $answer", async ({ restStatus }) => {
		state.dexValues = { "": "10000" };
		state.restValues = { xyz: "25" };
		state.restStatus = restStatus;
		state.restIsStale = true;
		expect(await renderPanel()).toMatchObject({ label: "Balances", pending: true });
	});

	it.each(["pending", "error"] as const)(
		"shows no count while the list waits for a selected DEX whose REST answer is %s",
		async (restStatus) => {
			state.dexValues = { "": "10000" };
			state.restStatus = restStatus;
			expect(await renderPanel()).toMatchObject({ label: "Balances", pending: true });
		},
	);

	it.each(UNREADABLE_ANSWERS)("shows no count for an account with $answer", async ({ arrange }) => {
		arrange();
		expect(await renderPanel()).toMatchObject({ label: "Balances", pending: true });
	});

	it("counts the same rows whichever market is selected", async () => {
		state.dexValues = { "": "10000", xyz: "25", km: "40" };
		state.spotBalances = [{ coin: "USDC", token: 0, total: "500", hold: "0", entryNtl: "0" }];
		for (const market of [MAIN_MARKET, XYZ_MARKET, KM_MARKET]) {
			state.market = market;
			expect(await renderPanel()).toEqual({ label: "Balances(4)", rows: 4, pending: false });
		}
	});
});

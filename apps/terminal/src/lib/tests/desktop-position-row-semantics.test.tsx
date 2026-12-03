// @vitest-environment jsdom

import { i18n, type Messages } from "@lingui/core";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePositionCard } from "@/components/trade/mobile/mobile-position-card";
import { PositionRow } from "@/components/trade/positions/position-row";
import type { Position } from "@/lib/hyperliquid";
import type { Markets } from "@/lib/hyperliquid/markets";
import type { TpSlOrderInfo } from "@/lib/trade/open-orders";
import { type CatalogEntry, getCatalogMessageId, loadCatalogMessages } from "./harness/catalog-messages";
import { createI18nRoot } from "./harness/react";

const formatLocale = vi.hoisted(() => ({ value: "en-US" }));
const catalog = vi.hoisted(() => ({ markets: undefined as unknown }));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => formatLocale.value,
}));

vi.mock("@/lib/hyperliquid/markets/use-markets", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid/markets/use-markets")>()),
	useMarkets: () => catalog.markets,
}));

const btc: Position = {
	dex: "",
	coin: "BTC",
	szi: "1234.5",
	entryPx: "60000",
	positionValue: "74070000",
	unrealizedPnl: "1234567.5",
	returnOnEquity: "0.1",
	liquidationPx: "50000",
	marginUsed: "7407000",
	maxLeverage: 20,
	leverage: { type: "isolated", value: 10, rawUsd: "-100" },
	cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "-1234.5" },
};

const eth: Position = {
	...btc,
	coin: "ETH",
	szi: "-2",
	entryPx: "3000",
	positionValue: "6000",
	unrealizedPnl: "-12",
	returnOnEquity: "-0.01",
	liquidationPx: "3500",
	marginUsed: "1200",
	leverage: { type: "cross", value: 5 },
};

const listedMarkets = {
	getMarket: (coin: string) => ({
		kind: "perp",
		name: coin,
		shortName: coin,
		pairName: `${coin}-USDC`,
		assetId: coin === "BTC" ? 0 : 1,
		szDecimals: coin === "BTC" ? 5 : 4,
	}),
	getToken: () => undefined,
} as unknown as Markets;

const unlistedMarkets = { getMarket: () => undefined, getToken: () => undefined } as unknown as Markets;

const xyzCxmt: Position = {
	...btc,
	dex: "xyz",
	coin: "xyz:CXMT",
	szi: "205.9",
	entryPx: "7.79995",
	positionValue: "1559.84",
	unrealizedPnl: "46.18",
	liquidationPx: "6.27304",
	marginUsed: "137.19",
};

const flxCxmt: Position = { ...xyzCxmt, dex: "flx", coin: "flx:CXMT", szi: "12.5", unrealizedPnl: "-3.2" };

const sameBaseMarkets = {
	getMarket: (coin: string) => ({
		kind: "builderPerp",
		name: coin,
		dex: coin.split(":")[0],
		shortName: "CXMT",
		pairName: "CXMT-USDC",
		assetId: coin.startsWith("xyz:") ? 120_031 : 140_007,
		szDecimals: 1,
		marginMode: "noCross",
		quoteToken: { displayName: "USDC" },
	}),
	getToken: () => undefined,
} as unknown as Markets;

const TP_SL: TpSlOrderInfo = { tpPrice: "70000", slPrice: "55000" };

function rowProps(position: Position, overrides: Partial<Parameters<typeof PositionRow>[0]> = {}) {
	return {
		position,
		env: "Mainnet" as const,
		isDataStale: false,
		markets: listedMarkets,
		markPx: position.coin === "BTC" ? "62000" : "3100",
		markPriceStatus: "success" as const,
		tpSlInfo: undefined,
		isRowClosing: false,
		isEven: false,
		pnlMode: "roe" as const,
		onMarketClose: vi.fn(),
		onShare: vi.fn(),
		onLimitClose: vi.fn(),
		onReverse: vi.fn(),
		reverseBlocked: false,
		onOpenTpSl: vi.fn(),
		onAdjustMargin: vi.fn(),
		onSelectMarket: vi.fn(),
		...overrides,
	};
}

function describedText(element: Element | null | undefined): string {
	const ids = element?.getAttribute("aria-describedby")?.split(/\s+/).filter(Boolean) ?? [];
	return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

function visibleMarketLabel(button: Element): string {
	return (button.textContent ?? "").replace(describedText(button), "").trim();
}

describe("desktop position row semantics", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		formatLocale.value = "en-US";
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		formatLocale.value = "en-US";
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	function renderRows(...rows: ReturnType<typeof rowProps>[]) {
		catalog.markets = rows[0]?.markets;
		act(() => {
			root.render(
				createElement(
					"table",
					null,
					createElement(
						"tbody",
						null,
						rows.map((props) => createElement(PositionRow, { key: props.position.coin, ...props })),
					),
				),
			);
		});
	}

	function button(label: string): HTMLButtonElement {
		const found = container.querySelector<HTMLButtonElement>(`button[aria-label=${JSON.stringify(label)}]`);
		if (!found) throw new Error(`Missing button named ${label}`);
		return found;
	}

	function switchButtons(): Element[] {
		return [...container.querySelectorAll("tbody th button[aria-label]")].filter((node) =>
			node.getAttribute("aria-label")?.startsWith("Switch to "),
		);
	}

	function cellOf(row: Element, index: number): Element {
		const cell = row.children[index];
		if (!cell) throw new Error(`Missing cell ${index}`);
		return cell;
	}

	it("makes the market cell the row header and names every row action after its market", () => {
		renderRows(rowProps(btc, { tpSlInfo: TP_SL }), rowProps(eth));

		const rows = [...container.querySelectorAll("tbody tr")];
		expect(rows).toHaveLength(2);
		for (const [row, coin] of [
			[rows[0], "BTC"],
			[rows[1], "ETH"],
		] as const) {
			const header = row.firstElementChild;
			expect(header?.tagName).toBe("TH");
			expect(header?.getAttribute("scope")).toBe("row");
			expect(header?.textContent).toContain(coin);
			expect(row.children).toHaveLength(11);
		}

		for (const label of [
			"Limit Close BTC",
			"Market Close BTC",
			"Reverse BTC position",
			"Edit TP/SL for BTC",
			"Adjust isolated margin for BTC",
			"Share PNL for BTC",
			"Limit Close ETH",
			"Market Close ETH",
			"Reverse ETH position",
			"Add TP/SL for ETH",
			"Share PNL for ETH",
		]) {
			expect(button(label)).toBeInstanceOf(HTMLButtonElement);
		}
		expect(button("Limit Close BTC").textContent).toBe("Limit");
		expect(button("Market Close BTC").textContent).toBe("Market");
		expect(button("Reverse BTC position").textContent).toBe("Reverse");

		const names = [...container.querySelectorAll("tbody button[aria-label]")].map((node) =>
			node.getAttribute("aria-label"),
		);
		expect(new Set(names).size).toBe(names.length);

		renderRows(rowProps(btc, { isTpSlReady: false }));
		expect(button("TP/SL for BTC")).toBeInstanceOf(HTMLButtonElement);
	});

	it("keeps two deployers' positions on the same base apart in every row action name", () => {
		const onShare = vi.fn();
		renderRows(
			rowProps(xyzCxmt, { markets: sameBaseMarkets, markPx: "7.9", onShare }),
			rowProps(flxCxmt, { markets: sameBaseMarkets, markPx: "7.9", onShare }),
		);

		const rows = [...container.querySelectorAll("tbody tr")];
		const rowNames = rows.map((row) =>
			[...row.querySelectorAll("button[aria-label]")].map((node) => node.getAttribute("aria-label") ?? ""),
		);
		expect(rowNames[0]).toEqual(
			expect.arrayContaining([
				"Switch to CXMT (xyz) market, long position",
				"Share PNL for CXMT (xyz)",
				"Add TP/SL for CXMT (xyz)",
				"Adjust isolated margin for CXMT (xyz)",
				"Limit Close CXMT (xyz)",
				"Market Close CXMT (xyz)",
				"Reverse CXMT (xyz) position",
			]),
		);
		expect(rowNames[1]).toEqual(
			expect.arrayContaining(["Switch to CXMT (flx) market, long position", "Market Close CXMT (flx)"]),
		);
		const names = rowNames.flat();
		expect(names).toHaveLength(14);
		expect(new Set(names).size).toBe(names.length);
		const switches = switchButtons();
		expect(switches.map(visibleMarketLabel)).toEqual(["CXMT", "CXMT"]);
		for (const node of switches) expect(node.getAttribute("aria-label")).toContain(visibleMarketLabel(node));

		act(() => button("Share PNL for CXMT (flx)").click());
		expect(onShare).toHaveBeenCalledWith(expect.objectContaining({ coin: "flx:CXMT", symbol: "CXMT-USDC" }));
	});

	it("names an unlisted HIP-3 market as its market pill shows it, with the deployer", () => {
		renderRows(
			rowProps(xyzCxmt, { markets: unlistedMarkets, markPx: "7.9" }),
			rowProps(flxCxmt, { markets: unlistedMarkets, markPx: "7.9" }),
		);

		const switches = switchButtons();
		expect(switches.map(visibleMarketLabel)).toEqual(["xyz:CXMT", "flx:CXMT"]);
		for (const node of switches) expect(node.getAttribute("aria-label")).toContain(visibleMarketLabel(node));
		for (const label of [
			"Switch to xyz:CXMT (xyz) market, long position",
			"Market Close xyz:CXMT (xyz)",
			"Adjust isolated margin for xyz:CXMT (xyz)",
			"Switch to flx:CXMT (flx) market, long position",
			"Reverse flx:CXMT (flx) position",
		]) {
			expect(button(label)).toBeInstanceOf(HTMLButtonElement);
		}
		const names = [...container.querySelectorAll("tbody button[aria-label]")].map((node) =>
			node.getAttribute("aria-label"),
		);
		expect(names).toHaveLength(14);
		expect(new Set(names).size).toBe(names.length);
	});

	it("names the desktop row actions from their own catalog context", () => {
		const entries: CatalogEntry[] = [
			["Limit Close {displayName}", "Position row action"],
			["Market Close {displayName}", "Position row action"],
			["Reverse {displayName} position", "Position row action"],
			["Adjust isolated margin for {displayName}", ""],
		];
		act(() => i18n.loadAndActivate({ locale: "zh", messages: loadCatalogMessages("zh", entries) }));
		renderRows(rowProps(btc));

		expect(button("限价平仓 BTC")).toBeInstanceOf(HTMLButtonElement);
		expect(button("市价平仓 BTC")).toBeInstanceOf(HTMLButtonElement);
		expect(button("反手 BTC 仓位")).toBeInstanceOf(HTMLButtonElement);
		expect(button("调整 BTC 的逐仓保证金")).toBeInstanceOf(HTMLButtonElement);
	});

	it("describes the desktop and phone market buttons with the position's direction and leverage", () => {
		renderRows(rowProps(btc));
		const desktopMarket = button("Switch to BTC market, long position");
		expect(describedText(desktopMarket)).toContain("Long");
		expect(describedText(desktopMarket)).toContain("10x");

		act(() => root.render(createElement(MobilePositionCard, rowProps(eth))));
		const phoneMarket = container.querySelector('button[aria-label$=" market, short position"]');
		expect(describedText(phoneMarket)).toContain("Short");
		expect(describedText(phoneMarket)).toContain("5x");
	});

	it("translates the TP and SL labels and the TP/SL description", () => {
		const messages: Messages = {
			[getCatalogMessageId(["TP", "Position take-profit price label"])]: "止盈",
			[getCatalogMessageId(["SL", "Position stop-loss price label"])]: "止损",
			[getCatalogMessageId(["TP {tpDisplay} SL {slDisplay}", ""])]: "止盈 {tpDisplay} 止损 {slDisplay}",
		};
		act(() => i18n.loadAndActivate({ locale: "zh", messages }));
		renderRows(rowProps(btc, { tpSlInfo: { tpPrice: "6.5", slPrice: "8.1" } }));

		const tpSl = button("Edit TP/SL for BTC");
		const labels = [...tpSl.querySelectorAll(".text-market-close-subtle")].map((node) => node.textContent);
		expect(labels).toEqual(["止盈", "止损"]);
		expect(tpSl.textContent).not.toMatch(/\b(?:TP|SL)\b/u);
		expect(describedText(tpSl)).toMatch(/^止盈 6\.5\d* 止损 8\.1\d*$/u);
	});

	it("isolates every formatted value of the row from the right-to-left paragraph", () => {
		formatLocale.value = "fr-FR";
		act(() => i18n.loadAndActivate({ locale: "ar", messages: {} }));
		renderRows(rowProps(btc, { tpSlInfo: TP_SL }));

		const row = container.querySelector("tbody tr");
		if (!row) throw new Error("Missing position row");
		const isolated = (index: number) =>
			[...cellOf(row, index).querySelectorAll('bdi[dir="ltr"]')].map((node) => node.textContent ?? "");
		const titled = (index: number) => cellOf(row, index).querySelector("[title]")?.getAttribute("title") ?? "";

		expect(titled(1)).toMatch(/\s/u);
		for (const index of [1, 2, 3, 4, 6]) {
			const values = isolated(index);
			expect(values, `cell ${index}`).toHaveLength(1);
			expect(titled(index).startsWith(values[0] ?? "")).toBe(true);
			expect(values[0]).toMatch(/\d/u);
		}
		const pnl = isolated(5);
		expect(pnl).toHaveLength(2);
		expect(titled(5)).toBe(`${pnl[0]} (${pnl[1]})`);
		expect(isolated(7)).toHaveLength(2);
		expect(isolated(7).every((value) => /\d/u.test(value))).toBe(true);
		expect(isolated(8)).toHaveLength(1);
		expect(isolated(8)[0]).toMatch(/\d/u);
		expect(isolated(9)).toHaveLength(1);
		expect(isolated(9)[0]).toMatch(/\d/u);
		for (const index of [1, 2, 3, 4, 6, 9]) {
			const value = isolated(index)[0] ?? "";
			expect(cellOf(row, index).textContent).toContain(value);
		}
	});

	it("shows exact protocol digits instead of guessed decimals while the market metadata is missing", () => {
		const unlisted: Position = {
			...eth,
			coin: "LOWCOIN",
			szi: "-0.00012",
			entryPx: "0.012345",
			liquidationPx: "0.009876",
		};
		renderRows(
			rowProps(unlisted, {
				markets: unlistedMarkets,
				markPx: "0.0123",
				tpSlInfo: { tpPrice: "0.0151" },
			}),
		);
		const row = container.querySelector("tbody tr");
		if (!row) throw new Error("Missing position row");

		expect(cellOf(row, 1).textContent).toBe("0.00012 LOWCOIN");
		expect(cellOf(row, 3).textContent).toBe("0.012345");
		expect(cellOf(row, 4).textContent).toBe("0.0123");
		expect(cellOf(row, 6).textContent).toBe("0.009876");
		expect(cellOf(row, 7).textContent).toContain("0.0151");
		expect(button("Share PNL for LOWCOIN").disabled).toBe(true);
	});
});

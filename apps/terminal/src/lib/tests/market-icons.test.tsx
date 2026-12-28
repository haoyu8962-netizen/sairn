/** @vitest-environment jsdom */

import type { MetaResponse, PerpDexsResponse, SpotMetaResponse } from "@nktkas/hyperliquid";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetDisplay } from "@/components/trade/components/asset-display";
import { MARKET_ICON_PLATES, SHARED_HIP3_ICON_MARKETS } from "@/config/market-icons";
import { getIconUrlFromMarketName, getMarketIconPlate, getSharedIconUrl } from "@/domain/market";
import { useMarkets } from "@/lib/hyperliquid/markets/use-markets";
import { createI18nRoot } from "./harness/react";

const BASE = "https://app.hyperliquid.xyz/coins";

vi.mock("@/lib/hyperliquid/markets/use-markets", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/hyperliquid/markets/use-markets")>();
	const meta = (names: string[]) =>
		({
			universe: names.map((name) => ({ name, szDecimals: 0, maxLeverage: 5 })),
			marginTables: [],
			collateralToken: 0,
		}) as unknown as MetaResponse;
	const token = (name: string, index: number) => ({
		name,
		index,
		szDecimals: 2,
		weiDecimals: 6,
		tokenId: `0x${index.toString(16).padStart(32, "0")}`,
		isCanonical: false,
		evmContract: null,
		fullName: null,
		deployerTradingFeeShare: "0",
	});
	const main = meta(["ETH", "S", "kPEPE", "BTC"]);
	const catalog = actual.createMarkets({
		env: "Mainnet",
		perpMeta: main,
		spotMeta: {
			tokens: [token("USDC", 0), token("LZCC", 1255), token("kTOKEN", 7)],
			universe: [
				{ name: "@1121", tokens: [1255, 0], index: 1121, isCanonical: false },
				{ name: "@7", tokens: [7, 0], index: 7, isCanonical: false },
			],
		} as SpotMetaResponse,
		allPerpMetas: [main, meta(["io:NVDA", "io:ANTH", "io:ETH", "io:SMH"])],
		perpDexs: [null, { name: "io" }] as unknown as PerpDexsResponse,
		isLoading: false,
		error: null,
	});
	return { ...actual, useMarkets: () => catalog };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("market icon URLs", () => {
	it("files a thousand-unit perp under its underlying, as the official terminal does", () => {
		for (const name of ["PEPE", "SHIB", "BONK", "LUNC", "FLOKI", "NEIRO"]) {
			expect(getIconUrlFromMarketName(`k${name}`, "perp")).toBe(`${BASE}/${name}.svg`);
		}
	});

	it("keeps dex prefixes that start with k and spot names whole", () => {
		expect(getIconUrlFromMarketName("km:US500", "builderPerp")).toBe(`${BASE}/km:US500.svg`);
		expect(getIconUrlFromMarketName("kz:KSPI", "builderPerp")).toBe(`${BASE}/kz:KSPI.svg`);
		expect(getIconUrlFromMarketName("KAITO", "perp")).toBe(`${BASE}/KAITO.svg`);
		expect(getIconUrlFromMarketName("kTOKEN", "spot")).toBe(`${BASE}/kTOKEN_spot.svg`);
	});

	it("gives the catalog's markets those URLs", () => {
		const { getMarket } = useMarkets();
		expect(getMarket("kPEPE")?.iconUrl).toBe(`${BASE}/PEPE.svg`);
		expect(getMarket("@1121")).toMatchObject({ pairName: "CC/USDC", iconUrl: `${BASE}/CC_spot.svg` });
		expect(getMarket("@7")?.iconUrl).toBe(`${BASE}/kTOKEN_spot.svg`);
	});
});

describe("shared HIP-3 icons", () => {
	it("pairs each market with one on another dex that has its own icon", () => {
		for (const [market, donor] of SHARED_HIP3_ICON_MARKETS) {
			expect(donor.split(":")[0], market).not.toBe(market.split(":")[0]);
			expect(SHARED_HIP3_ICON_MARKETS.has(donor), donor).toBe(false);
			expect(getSharedIconUrl(market)).toBe(`${BASE}/${donor}.svg`);
		}
	});

	it("shares nothing by ticker alone", () => {
		expect(getSharedIconUrl("para:SMH")).toBeUndefined();
		expect(getSharedIconUrl("io:STX")).toBeUndefined();
		expect(getSharedIconUrl("NVDA")).toBeUndefined();
	});
});

describe("market icon plates", () => {
	it("reads the plate from the icon file, not from the market", () => {
		expect(getMarketIconPlate(`${BASE}/ETH.svg`)).toBe("light");
		expect(getMarketIconPlate(`${BASE}/ETH_spot.svg`)).toBe("light");
		expect(getMarketIconPlate(`${BASE}/S.svg`)).toBe("dark");
		expect(getMarketIconPlate(`${BASE}/BTC.svg`)).toBeUndefined();
		expect(getMarketIconPlate("/coins/ETH.svg")).toBeUndefined();
	});

	it("holds the official terminal's 26 white and 16 dark entries", () => {
		const plates = [...MARKET_ICON_PLATES.values()];
		expect(plates.filter((plate) => plate === "light")).toHaveLength(26);
		expect(plates.filter((plate) => plate === "dark")).toHaveLength(16);
	});
});

describe("asset display icons", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function render(coin: string) {
		act(() => root.render(<AssetDisplay coin={coin} hideName />));
	}

	function icon() {
		const image = container.querySelector("img");
		return image && { src: image.getAttribute("src"), plate: image.className.match(/bg-\S+/)?.[0] };
	}

	function failIcon() {
		act(() => {
			container.querySelector("img")?.dispatchEvent(new Event("error"));
		});
	}

	it("draws the plate its icon file needs", () => {
		render("ETH");
		expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: "bg-market-icon-plate-light" });
		render("S");
		expect(icon()).toEqual({ src: `${BASE}/S.svg`, plate: "bg-market-icon-plate-dark" });
		render("BTC");
		expect(icon()).toEqual({ src: `${BASE}/BTC.svg`, plate: undefined });
	});

	it("tries a market's own icon before the shared one, then shows letters", () => {
		render("io:NVDA");
		expect(icon()?.src).toBe(`${BASE}/io:NVDA.svg`);
		failIcon();
		expect(icon()?.src).toBe(`${BASE}/xyz:NVDA.svg`);
		failIcon();
		expect(icon()?.src).toBe(`${BASE}/NVDA.svg`);
		failIcon();
		expect(icon()).toBeNull();
		expect(container.textContent).toBe("NV");
	});

	it("changes the plate with the icon when it falls back to another file", () => {
		render("io:ETH");
		expect(icon()).toEqual({ src: `${BASE}/io:ETH.svg`, plate: undefined });
		failIcon();
		expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: "bg-market-icon-plate-light" });
		failIcon();
		expect(container.querySelector("[class*='market-icon-plate']")).toBeNull();
	});
});

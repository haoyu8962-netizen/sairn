/** @vitest-environment jsdom */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { MetaResponse, PerpDexsResponse, SpotMetaResponse } from "@nktkas/hyperliquid";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetDisplay } from "@/components/trade/components/asset-display";
import {
	LOCAL_MARKET_ICONS,
	MARKET_ICON_PLATES,
	SHARED_HIP3_ICON_MARKETS,
	SHARED_SPOT_TOKEN_ICONS,
} from "@/config/market-icons";
import {
	getIconUrlFromMarketName,
	getLocalIconUrl,
	getMarketIconPlate,
	getSharedIconUrl,
	getSharedSpotIconUrl,
	getTickerDiscText,
} from "@/domain/market";
import { useMarkets } from "@/lib/hyperliquid/markets/use-markets";
import { createI18nRoot } from "./harness/react";

const BASE = "https://app.hyperliquid.xyz/coins";

/** The reviewed pairs of docs/market-icons.md, written out apart from the map under test so that a changed entry fails. */
const REVIEWED_SHARED_ICONS = [
	"io:AAPL xyz:AAPL",
	"io:AMD xyz:AMD",
	"io:ANDURIL xyz:ANDURIL",
	"io:CRCL xyz:CRCL",
	"io:DRAM xyz:DRAM",
	"io:EWY xyz:EWY",
	"io:GOOGL xyz:GOOGL",
	"io:INTC xyz:INTC",
	"io:KLSH xyz:KALSHI",
	"io:KRAK xyz:KRAKEN",
	"io:META xyz:META",
	"io:MSFT xyz:MSFT",
	"io:MU xyz:MU",
	"io:NVDA xyz:NVDA",
	"io:POLY xyz:POLY",
	"io:SKHX xyz:SKHX",
	"io:SOXL xyz:SOXL",
	"io:SOXS xyz:SOXS",
	"io:TCNT xyz:TENCENT",
	"io:TSLA xyz:TSLA",
	"io:U xyz:U",
	"para:ANTH xyz:ANT",
	"para:CRWD xyz:CRWD",
	"para:DRV DRV_spot",
	"para:MELI xyz:MELI",
	"para:SMCI xyz:SMCI",
	"para:TREAD TREAD_spot",
	"para:TTWO xyz:TTWO",
	"xyz:AVGO para:AVGO",
	"xyz:COPPER flx:COPPER",
	"xyz:OPENAI io:OAI",
	"xyz:XBI vntl:BIOTECH",
];

/** The reviewed spot tokens, written out the same way: name, token id, the icon file of what it wraps. */
const REVIEWED_SPOT_TOKENS = [
	["XMR2", "0x5f0c311fab64ce729122ed14d39c7332", "XMR"],
	["HXMR", "0x700beac50c950503f401d218e52014e7", "XMR"],
	["ZXMR", "0x8d791fd4abb0e197e0c4a718fddd64d3", "XMR"],
	["XMRN", "0x31df97a61018272e68e73cbb8ddfe9de", "XMR"],
	["FXRP", "0x7624bce759ceb7eb1579fb18839d5fa6", "XRP"],
	["CFX0", "0x0ca8f537b3278090678f07d4d3b1fd98", "CFX"],
	["UWLD", "0x571aa6d5261fb8f28e21a9cdb2e1c646", "WLD"],
	["UMEGA", "0xc99926509a189b40651055a15d3be621", "MEGA"],
	["USPYX", "0xc0fe8a28e4fbcfb7c6cb298c8ae0f206", "SPYX_spot"],
	["SNDKX", "0xd6fc84b5c7f00265d3e588e9ee51461d", "xyz:SNDK"],
	["SPCXX", "0x4df2209d38900d02e1608942cf7700a6", "xyz:SPCX"],
	["TSLAX", "0x4706026f1122523ec826f7f5b4c9b1a0", "xyz:TSLA"],
	["AAPLX", "0xc7fe8485e778ce51cf9df81a1c84bfea", "xyz:AAPL"],
	["CRCLX", "0xaa7154840546392c529f4aaa40fb292b", "xyz:CRCL"],
	["CRCL", "0x8b92defb1901e6be9384d365c4f306a4", "xyz:CRCL"],
	["GOOGL", "0xba48f5724be19bf0b127bb4c7fbeb9db", "xyz:GOOGL"],
	["AAPL", "0xec340db435d4d90899e97655cb8e71f5", "xyz:AAPL"],
	["BNB1", "0xf574f3e097a19ad8f184141d669d2514", "BNB"],
	["HOOD", "0xe101753dcfea619a512111d3ae54a592", "xyz:HOOD"],
	["AMZN", "0xd35b9bc1770c7bdda96f65cf0f76d4d5", "xyz:AMZN"],
	["META", "0x555659a2a856d42399cdde096eb998e9", "xyz:META"],
	["MSFT", "0xf5559ee90ac19c61eb6379eb3b3dade8", "xyz:MSFT"],
	["ORCL", "0x92de6e7ea04b168f6acc93d18f3becce", "xyz:ORCL"],
	["AVGO", "0xeba4707b8cce42965026c6863faca7d4", "para:AVGO"],
	["MU", "0x5e28c011d22a86d0787301fc8512fb00", "xyz:MU"],
	["SPCX", "0x7d12581c6783aed7cd320d5460077063", "xyz:SPCX"],
] as const;

/** The reviewed local icons kept as plain shapes on a disc: tickers, one drawing and vector marks, by file. */
const REVIEWED_LOCAL_DRAWINGS = {
	"accenture.svg": ["xyz:ACN"],
	"bloom-energy.svg": ["xyz:BE"],
	"boeing.svg": ["io:BA"],
	"bviv.svg": ["mkts:BVIV"],
	"diamante.svg": ["0xfceb959c37154cc4ddd404de41da9467"],
	"ewt.svg": ["xyz:EWT"],
	"flare.svg": ["0x41b511438587b456ca47322b97a27fb7"],
	"gdx.svg": ["para:GDX"],
	"hyperliquid-strategies.svg": ["xyz:PURRDAT"],
	"igv.svg": ["para:IGV"],
	"kstr.svg": ["xyz:KSTR"],
	"lockheed-martin.svg": ["io:LMT"],
	"natural-gas.svg": ["xyz:NATGAS"],
	"nvdl.svg": ["io:NVDL"],
	"smh.svg": ["para:SMH"],
	"urnm.svg": ["xyz:URNM"],
	"us10y.svg": ["para:10Y"],
	"us2y.svg": ["para:2Y"],
	"us30y.svg": ["para:30Y"],
	"uvxy.svg": ["io:UVXY"],
};

/** Projects' and companies' own icons kept as pictures, by file: the market, or the spot token's id. */
const REVIEWED_PROJECT_ICONS = {
	"applovin.webp": "xyz:APP",
	"arm.webp": "xyz:ARM",
	"cipher-digital.webp": "para:CIFR",
	"constitutiondao.webp": "PEOPLE",
	"ebay.webp": "xyz:EBAY",
	"gigadevice.webp": "xyz:GIGADEV",
	"heyanon.webp": "0x5b56ac883c628df1fe24d463b3ac82ac",
	"hybra.webp": "0xa2fbfbcf015a5f5d766bf3b469063be8",
	"hybridge.webp": "0xc196d2b7598991bd0425fc959bc1a40f",
	"hyperwave.webp": "0x0a036982bc089f1f9da1a664a698948d",
	"ionq.webp": "io:IONQ",
	"kite.webp": "0x1ea14af5f4e13431ceda398ec7823441",
	"kittenswap.webp": "0x3bd699153fef2806ffe90f3175d916db",
	"lisk.svg": "0x772eafcad4949799f23ad7098081094e",
	"moderna.webp": "xyz:MRNA",
	"mog.webp": "0xe839668425f85cc7d6ed2fb1edee3e88",
	"nanobyte.webp": "0xf716f4785831c07d7b7001fa34ab4db9",
	"pearl.webp": "io:PRL",
	"qualcomm.webp": "xyz:QCOM",
	"robostrategy.webp": "xyz:BOT",
	"shein.webp": "xyz:SHEIN",
	"smartbird.webp": "xyz:BIRD",
	"sofi.webp": "para:SOFI",
	"usduc.webp": "0xc263817e2b4140ee3f6d94e036bcf4a7",
	"variational.webp": "para:VAR",
	"xiaomi.webp": "io:XIAOMI",
};

const LOCAL_ICON_DIR = resolve(__dirname, "../../../public/coins");

/** The official terminal's icon backgrounds, in the order of its bundle of 2026-12-28 (`config-Q6dDRcUb.js`). */
const OFFICIAL_ICON_BACKGROUNDS = {
	light:
		"2Z 2Z_spot ETC ETH_spot ETH UNIBOT BIGTIME NEAR ADA ONDO DYM AR ATEHUN_spot DEPIN_spot XRP WLD CFX GALA XLM HWTR_spot FUND_spot MEGA xyz:AMZN hyna:XRP hyna:ETH io:ANTH",
	dark: "AXL_spot GAS IO LAUNCH_spot LIQD_spot NTRN PIP_spot QUANT_spot S SAGA SOPH STABLE STABLE_spot STAR_spot XPL XPL_spot",
	/** Files that bring their own background, so this terminal gives them none. */
	leftOut: "FET ZEN",
};

vi.mock("@/lib/hyperliquid/markets/use-markets", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/hyperliquid/markets/use-markets")>();
	const meta = (names: string[]) =>
		({
			universe: names.map((name) => ({ name, szDecimals: 0, maxLeverage: 5 })),
			marginTables: [],
			collateralToken: 0,
		}) as unknown as MetaResponse;
	const token = (name: string, index: number, tokenId = `0x${index.toString(16).padStart(32, "0")}`) => ({
		name,
		index,
		szDecimals: 2,
		weiDecimals: 6,
		tokenId,
		isCanonical: false,
		evmContract: null,
		fullName: null,
		deployerTradingFeeShare: "0",
	});
	const main = meta(["ETH", "S", "kPEPE", "BTC", "ZXMR"]);
	const catalog = actual.createMarkets({
		env: "Mainnet",
		perpMeta: main,
		spotMeta: {
			tokens: [
				token("USDC", 0),
				token("LZCC", 1255),
				token("kTOKEN", 7),
				token("XMR2", 1400),
				token("ZXMR", 1500, "0x8d791fd4abb0e197e0c4a718fddd64d3"),
				token("XMR2", 1333, "0x5f0c311fab64ce729122ed14d39c7332"),
				token("XMR1", 404),
				token("BRIDGE", 1600, "0xc196d2b7598991bd0425fc959bc1a40f"),
				token("BRIDGE", 1601),
				token("AAPL", 413, "0xec340db435d4d90899e97655cb8e71f5"),
			],
			universe: [
				{ name: "@1121", tokens: [1255, 0], index: 1121, isCanonical: false },
				{ name: "@7", tokens: [7, 0], index: 7, isCanonical: false },
				{ name: "@1189", tokens: [1333, 0], index: 1189, isCanonical: false },
				{ name: "@1400", tokens: [1400, 0], index: 1400, isCanonical: false },
				{ name: "@260", tokens: [404, 0], index: 260, isCanonical: false },
				{ name: "@219", tokens: [1600, 0], index: 219, isCanonical: false },
				{ name: "@1601", tokens: [1601, 0], index: 1601, isCanonical: false },
				{ name: "@268", tokens: [413, 0], index: 268, isCanonical: false },
			],
		} as SpotMetaResponse,
		allPerpMetas: [main, meta(["io:NVDA", "io:ANTH", "io:ETH", "io:SMH", "io:kETH"]), meta(["xyz:NATGAS"])],
		perpDexs: [null, { name: "io" }, { name: "xyz" }] as unknown as PerpDexsResponse,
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
		expect(getIconUrlFromMarketName("KNETIQ:kHYPE", "builderPerp")).toBe(`${BASE}/KNETIQ:kHYPE.svg`);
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
	it("holds exactly the reviewed pairs", () => {
		expect([...SHARED_HIP3_ICON_MARKETS].map((pair) => pair.join(" "))).toEqual(REVIEWED_SHARED_ICONS);
	});

	it("pairs each market with another source file, of another dex or of a spot token", () => {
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

describe("shared spot icons", () => {
	it("holds exactly the reviewed token ids", () => {
		expect([...SHARED_SPOT_TOKEN_ICONS]).toEqual(REVIEWED_SPOT_TOKENS.map(([, tokenId, coin]) => [tokenId, coin]));
	});

	it("goes by the token id, never by a name", () => {
		expect(getSharedSpotIconUrl("0x5f0c311fab64ce729122ed14d39c7332")).toBe(`${BASE}/XMR.svg`);
		expect(getSharedSpotIconUrl("XMR2")).toBeUndefined();
	});
});

describe("local icons", () => {
	it("holds exactly the reviewed markets, and every file it keeps is used", () => {
		const reviewed = { ...REVIEWED_LOCAL_DRAWINGS, ...REVIEWED_PROJECT_ICONS };
		const markets = Object.entries(reviewed).flatMap(([file, names]) => [names].flat().map((name) => [name, file]));
		expect(Object.fromEntries(LOCAL_MARKET_ICONS)).toEqual(Object.fromEntries(markets));
		expect(readdirSync(LOCAL_ICON_DIR).sort()).toEqual(
			["USDC.svg", "web3icons-LICENSE.txt", ...Object.keys(reviewed)].sort(),
		);
		expect(getLocalIconUrl("xyz:NATGAS")).toBe("/coins/natural-gas.svg");
	});

	it("keeps every project icon small", () => {
		for (const file of Object.keys(REVIEWED_PROJECT_ICONS)) {
			expect(statSync(resolve(LOCAL_ICON_DIR, file)).size, file).toBeLessThan(5_000);
		}
	});

	it("keeps scripts and outside references out of every SVG", () => {
		for (const file of readdirSync(LOCAL_ICON_DIR).filter((name) => name.endsWith(".svg"))) {
			const source = readFileSync(resolve(LOCAL_ICON_DIR, file), "utf8");
			const svg = new DOMParser().parseFromString(source, "image/svg+xml");
			expect(svg.documentElement.localName, file).toBe("svg");
			expect(source, file).not.toMatch(/<(script|foreignObject|image|use|style)|\son\w+=|href=|url\((?!#)/i);
		}
	});

	it("never doubles a shared icon", () => {
		expect(
			[...LOCAL_MARKET_ICONS.keys()].filter(
				(key) => SHARED_HIP3_ICON_MARKETS.has(key) || SHARED_SPOT_TOKEN_ICONS.has(key),
			),
		).toEqual([]);
	});

	it("draws each of its own SVGs as one full disc of plain shapes", () => {
		for (const file of Object.keys(REVIEWED_LOCAL_DRAWINGS)) {
			const svg = new DOMParser().parseFromString(readFileSync(resolve(LOCAL_ICON_DIR, file), "utf8"), "image/svg+xml");
			const elements = [...svg.querySelectorAll("*")];
			const attributes = new Set(elements.flatMap((element) => element.getAttributeNames()));
			expect(elements[0].getAttribute("viewBox"), file).toBe("0 0 56 56");
			expect(elements[1].outerHTML, file).toMatch(/<circle[^>]* cx="28" cy="28" r="28" fill="#[0-9a-f]{6}"/);
			expect(
				elements.filter(({ localName }) => !["svg", "g", "circle", "path"].includes(localName)),
				file,
			).toEqual([]);
			expect(
				[...attributes].filter((name) => !/^(xmlns|viewBox|cx|cy|r|d|fill|stroke|stroke-width|transform)$/.test(name)),
				file,
			).toEqual([]);
		}
	});
});

describe("ticker discs", () => {
	it("draws up to four characters whole, and two of a longer ticker", () => {
		expect(["U", "FI", "PRL", "IONQ", "AAPLX", "PEAR-71", "kX", ""].map((ticker) => getTickerDiscText(ticker))).toEqual(
			[
				{ text: "U", fontSize: 30 },
				{ text: "FI", fontSize: 25 },
				{ text: "PRL", fontSize: 22 },
				{ text: "IONQ", fontSize: 15 },
				{ text: "AA", fontSize: 25 },
				{ text: "PE", fontSize: 25 },
				{ text: "KX", fontSize: 25 },
				{ text: "", fontSize: 30 },
			],
		);
	});

	it("draws wide characters smaller, so a ticker stays inside the disc", () => {
		expect(["WWB", "MGW", "WWWW", "HHH", "代币名", "@@@"].map((ticker) => getTickerDiscText(ticker).fontSize)).toEqual([
			18, 19, 12, 22, 16, 16,
		]);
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

	it("copies the official terminal's backgrounds except the ones it documents as left out", () => {
		const { light, dark, leftOut } = OFFICIAL_ICON_BACKGROUNDS;
		const plate = (icons: string, value: string) => icons.split(" ").map((icon) => [icon, value]);
		expect(Object.fromEntries(MARKET_ICON_PLATES)).toEqual(
			Object.fromEntries([...plate(light, "light"), ...plate(dark, "dark")]),
		);
		expect(leftOut.split(" ").filter((icon) => MARKET_ICON_PLATES.has(icon))).toEqual([]);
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

	function render(coin: string, isToken = false) {
		act(() => root.render(<AssetDisplay coin={coin} isToken={isToken} hideName />));
	}

	function icon() {
		const image = container.querySelector("img");
		return image && { src: image.getAttribute("src"), plate: image.className.match(/bg-\S+/)?.[0] };
	}

	function disc() {
		const drawing = container.querySelector("svg[role='img']");
		return drawing && { label: drawing.getAttribute("aria-label"), text: drawing.textContent };
	}

	function settleIcon(outcome: "load" | "error") {
		act(() => {
			container.querySelector("img")?.dispatchEvent(new Event(outcome));
		});
	}

	it("draws the plate its icon file needs once that file has loaded", () => {
		render("ETH");
		expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: undefined });
		settleIcon("load");
		expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: "bg-market-icon-plate-light" });
		render("S");
		expect(icon()).toEqual({ src: `${BASE}/S.svg`, plate: undefined });
		settleIcon("load");
		expect(icon()).toEqual({ src: `${BASE}/S.svg`, plate: "bg-market-icon-plate-dark" });
		render("BTC");
		settleIcon("load");
		expect(icon()).toEqual({ src: `${BASE}/BTC.svg`, plate: undefined });
	});

	it("waits for the file again when an icon comes back after another icon or after the disc", () => {
		const loadEth = () => {
			render("ETH");
			expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: undefined });
			settleIcon("load");
			expect(icon()?.plate).toBe("bg-market-icon-plate-light");
		};
		loadEth();
		render("BTC");
		settleIcon("load");
		loadEth();
		render("io:SMH");
		settleIcon("error");
		settleIcon("error");
		expect(icon()).toBeNull();
		loadEth();
	});

	it("tries a market's own icon before the shared one, then draws its ticker", () => {
		render("io:NVDA");
		expect(icon()?.src).toBe(`${BASE}/io:NVDA.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/xyz:NVDA.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/NVDA.svg`);
		settleIcon("error");
		expect(icon()).toBeNull();
		expect(disc()).toEqual({ label: "NVDA", text: "NVDA" });
	});

	it("names the disc by the market's ticker, whatever the name beside it", () => {
		render("@260");
		settleIcon("error");
		expect(disc()).toEqual({ label: "XMR1/USDC", text: "XMR1" });
		render("para:ANDURIL");
		settleIcon("error");
		settleIcon("error");
		expect(disc()).toEqual({ label: "para:ANDURIL", text: "AN" });
	});

	it("asks for the icon again when the network returns, only after every file failed", () => {
		render("io:SMH");
		settleIcon("error");
		act(() => window.dispatchEvent(new Event("online")));
		expect(icon()?.src).toBe(`${BASE}/SMH.svg`);
		settleIcon("error");
		expect(disc()?.text).toBe("SMH");
		act(() => window.dispatchEvent(new Event("online")));
		expect(icon()?.src).toBe(`${BASE}/io:SMH.svg`);
		settleIcon("load");
		act(() => window.dispatchEvent(new Event("online")));
		expect(icon()?.src).toBe(`${BASE}/io:SMH.svg`);
		expect(disc()).toBeNull();
	});

	it("draws a wrapped coin's icon for a reviewed token only", () => {
		render("@1189");
		expect(icon()?.src).toBe(`${BASE}/XMR2_spot.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/XMR.svg`);
		render("@260");
		expect(icon()?.src).toBe(`${BASE}/XMR1_spot.svg`);
		settleIcon("error");
		expect(icon()).toBeNull();
		render("ZXMR", true);
		expect(icon()?.src).toBe(`${BASE}/ZXMR_spot.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/XMR.svg`);
	});

	it("draws a project's icon and a company's icon for the reviewed token id only", () => {
		render("@219");
		settleIcon("error");
		expect(icon()?.src).toBe("/coins/hybridge.webp");
		render("@1601");
		settleIcon("error");
		expect(icon()).toBeNull();
		render("@268");
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/xyz:AAPL.svg`);
	});

	it("borrows nothing for another token of the same name", () => {
		render("@1400");
		expect(icon()?.src).toBe(`${BASE}/XMR2_spot.svg`);
		settleIcon("error");
		expect(icon()).toBeNull();
	});

	it("draws the local icon only after the market's own, and before the bare ticker", () => {
		render("xyz:NATGAS");
		expect(icon()?.src).toBe(`${BASE}/xyz:NATGAS.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe("/coins/natural-gas.svg");
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/NATGAS.svg`);
	});

	it("never reads a HIP-3 k name as a thousand units of the main-dex coin", () => {
		render("io:kETH");
		expect(icon()?.src).toBe(`${BASE}/io:kETH.svg`);
		settleIcon("error");
		expect(icon()?.src).toBe(`${BASE}/kETH.svg`);
		settleIcon("error");
		expect(icon()).toBeNull();
	});

	it("changes the plate with the icon when it falls back to another file", () => {
		render("io:ETH");
		expect(icon()).toEqual({ src: `${BASE}/io:ETH.svg`, plate: undefined });
		settleIcon("error");
		settleIcon("load");
		expect(icon()).toEqual({ src: `${BASE}/ETH.svg`, plate: "bg-market-icon-plate-light" });
		settleIcon("error");
		expect(container.querySelector("[class*='market-icon-plate']")).toBeNull();
	});
});

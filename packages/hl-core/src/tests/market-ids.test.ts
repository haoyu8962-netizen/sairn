import { describe, expect, it } from "vitest";
import { buildMarketDirectory, formatMarketId, parseMarketId, resolveMarket } from "../market-ids.ts";
import { isDraftMarket, matchDraftMarket, type OrderDraft } from "../order-link.ts";
import { MAINNET_PERP_META, MAINNET_SPOT_META, TESTNET_SPOT_META } from "./fixtures.ts";

const mainnet = buildMarketDirectory("mainnet", MAINNET_PERP_META, MAINNET_SPOT_META);
const testnet = buildMarketDirectory(
	"testnet",
	{ collateralToken: 0, universe: [{ name: "BTC", szDecimals: 5 }] },
	TESTNET_SPOT_META,
);

function entry(directory: typeof mainnet, id: string) {
	const entries = directory.byId.get(id);
	if (entries?.length !== 1) throw new Error(`expected one ${id}`);
	return entries[0];
}

describe("market IDs", () => {
	it("parses and formats the two forms, normalising only the kind", () => {
		expect(parseMarketId("perp:BTC")).toEqual({ kind: "perp", base: "BTC", quote: "USDC" });
		expect(parseMarketId("PERP:kPEPE")).toEqual({ kind: "perp", base: "kPEPE", quote: "USDC" });
		expect(parseMarketId("spot:BTC/USDC")).toEqual({ kind: "spot", base: "BTC", quote: "USDC" });
		expect(formatMarketId({ kind: "spot", base: "PUMP-26", quote: "USDC" })).toBe("spot:PUMP-26/USDC");
		for (const bad of [
			"BTC",
			"perp:",
			"perp:BTC/USDC",
			"spot:BTC",
			"spot:BTC/USDC/X",
			"spot:/USDC",
			"perp:B TC",
			"perp:a&b",
			"fx:BTC",
		]) {
			expect(parseMarketId(bad), bad).toBeNull();
		}
	});

	it("keeps display name, protocol coin and asset ID together", () => {
		expect(entry(mainnet, "perp:BTC")).toEqual({
			id: "perp:BTC",
			kind: "perp",
			assetId: 0,
			coin: "BTC",
			base: "BTC",
			quote: "USDC",
			quoteToken: 0,
			szDecimals: 5,
			maxLeverage: 40,
		});
		expect(entry(mainnet, "perp:HYPE")).toMatchObject({ assetId: 4, onlyIsolated: true });
		expect(entry(mainnet, "spot:BTC/USDC")).toEqual({
			id: "spot:BTC/USDC",
			kind: "spot",
			assetId: 10142,
			coin: "@142",
			base: "BTC",
			quote: "USDC",
			quoteToken: 0,
			szDecimals: 5,
		});
		expect(entry(mainnet, "spot:PURR/USDC")).toMatchObject({ assetId: 10000, coin: "PURR/USDC" });
		expect(entry(mainnet, "spot:BTC/HYPE")).toMatchObject({ assetId: 10503 });
		expect(entry(testnet, "spot:BTC/USDC")).toMatchObject({ assetId: 11054, coin: "@1054" });
		expect(entry(testnet, "spot:UBTC/USDC")).toMatchObject({ assetId: 11200 });
	});

	it("leaves delisted perps out and suffixes a token that copies a table name", () => {
		expect(mainnet.byId.has("perp:OLD")).toBe(false);
		expect(mainnet.byAssetId.has(2)).toBe(false);
		expect(entry(mainnet, "spot:BTC-900/USDC")).toMatchObject({ assetId: 10500, coin: "@500" });
	});

	it("resolves full IDs, pairs and bare names", () => {
		expect(resolveMarket(mainnet, "perp:BTC")).toMatchObject({ status: "found", market: { id: "perp:BTC" } });
		expect(resolveMarket(mainnet, " perp:btc ")).toMatchObject({ status: "found", market: { id: "perp:BTC" } });
		expect(resolveMarket(mainnet, "spot:btc/usdc")).toMatchObject({ status: "found", market: { id: "spot:BTC/USDC" } });
		expect(resolveMarket(mainnet, "ETH/USDC")).toMatchObject({ status: "found", market: { id: "spot:ETH/USDC" } });
		expect(resolveMarket(mainnet, "kpepe")).toMatchObject({ status: "found", market: { id: "perp:kPEPE" } });
		const btc = resolveMarket(mainnet, "BTC");
		expect(btc.status).toBe("ambiguous");
		expect(btc.status === "ambiguous" && btc.candidates.map((market) => market.id)).toEqual([
			"perp:BTC",
			"spot:BTC/USDC",
			"spot:BTC/HYPE",
		]);
	});

	it("reports two spot pairs that show the same name as ambiguous", () => {
		expect(mainnet.byId.get("spot:TWIN/USDC")).toHaveLength(2);
		expect(resolveMarket(mainnet, "spot:TWIN/USDC").status).toBe("ambiguous");
	});

	it("suggests markets for an unknown name, protocol coins included", () => {
		const unknown = resolveMarket(mainnet, "spot:BT/USDC");
		expect(unknown.status).toBe("not-found");
		expect(unknown.status === "not-found" && unknown.suggestions.map((market) => market.id)).toEqual([
			"perp:BTC",
			"spot:BTC/USDC",
			"spot:BTC-900/USDC",
			"spot:BTC/HYPE",
		]);
		const coin = resolveMarket(mainnet, "@142");
		expect(coin.status === "not-found" && coin.suggestions.map((market) => market.id)).toEqual(["spot:BTC/USDC"]);
		expect(resolveMarket(mainnet, "UBTC")).toEqual({ status: "not-found", suggestions: [] });
	});
});

describe("draft markets", () => {
	it("allows every listed main-DEX USDC perp and the pinned spot pairs", () => {
		for (const id of ["perp:BTC", "perp:ETH", "perp:kPEPE", "perp:HYPE"]) {
			expect(isDraftMarket("mainnet", entry(mainnet, id)), id).toBe(true);
		}
		for (const id of ["spot:BTC/USDC", "spot:ETH/USDC", "spot:SOL/USDC", "spot:HYPE/USDC"]) {
			expect(isDraftMarket("mainnet", entry(mainnet, id)), id).toBe(true);
			expect(isDraftMarket("testnet", entry(testnet, id)), `testnet ${id}`).toBe(true);
		}
	});

	it("refuses other spot pairs, copied names and the other network's pair", () => {
		for (const id of ["spot:PURR/USDC", "spot:BTC-900/USDC", "spot:BTC/HYPE"]) {
			expect(isDraftMarket("mainnet", entry(mainnet, id)), id).toBe(false);
		}
		expect(isDraftMarket("testnet", entry(mainnet, "spot:BTC/USDC"))).toBe(false);
		expect(isDraftMarket("mainnet", entry(testnet, "spot:BTC/USDC"))).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "spot:BTC/USDC"), coin: "@143" })).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "spot:BTC/USDC"), id: "constructor" })).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "perp:BTC"), quote: "USDE" })).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "perp:BTC"), quoteToken: 5 })).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "perp:BTC"), quoteToken: undefined })).toBe(false);
		expect(isDraftMarket("mainnet", { ...entry(mainnet, "spot:BTC/USDC"), quoteToken: 5 })).toBe(false);
	});

	it("reads the perp quote from the collateral token index, never from a name", () => {
		const usdcCopy = {
			...MAINNET_SPOT_META,
			tokens: [...MAINNET_SPOT_META.tokens, { name: "USDC", index: 5, szDecimals: 8 }],
		};
		const cases = [
			{ label: "missing", collateralToken: undefined, quote: "unknown", quoteToken: undefined },
			{ label: "unknown 999", collateralToken: 999, quote: "token-999", quoteToken: 999 },
			{ label: "a token named USDC at 5", collateralToken: 5, quote: "USDC-5", quoteToken: 5 },
			{ label: "a known other token", collateralToken: 150, quote: "HYPE", quoteToken: 150 },
		];
		for (const { label, collateralToken, quote, quoteToken } of cases) {
			const directory = buildMarketDirectory("mainnet", { ...MAINNET_PERP_META, collateralToken }, usdcCopy);
			const btc = entry(directory, "perp:BTC");
			expect(btc.quote, label).toBe(quote);
			expect(btc.quoteToken, label).toBe(quoteToken);
			expect(isDraftMarket("mainnet", btc), label).toBe(false);
			const draft: OrderDraft = {
				network: "mainnet",
				market: "perp:BTC",
				assetId: 0,
				side: "buy",
				type: "market",
				reduceOnly: false,
				notional: "20",
				expiresAt: 1,
				id: "0x53410100a1b2c3d4e5f60718293a4b5c",
			};
			expect(matchDraftMarket(directory, draft), label).toBeNull();
			expect(resolveMarket(directory, "perp:BTC"), label).toMatchObject({ status: "found" });
		}
		const withUsdc = buildMarketDirectory("mainnet", MAINNET_PERP_META, usdcCopy);
		expect(entry(withUsdc, "perp:BTC")).toMatchObject({ quote: "USDC", quoteToken: 0 });
	});

	it.each(["USDC", "usdc", "Usdc"])("reads a %s at another index as a different quote", (name) => {
		const copied = buildMarketDirectory("mainnet", MAINNET_PERP_META, {
			tokens: [...MAINNET_SPOT_META.tokens, { name, index: 5, szDecimals: 8 }],
			universe: [
				...MAINNET_SPOT_META.universe.filter((pair) => pair.index !== 142),
				{ name: "@142", index: 142, tokens: [197, 5] },
			],
		});
		const pair = copied.byAssetId.get(10142);
		expect(pair).toMatchObject({ id: `spot:BTC/${name}-5`, quote: `${name}-5`, quoteToken: 5 });
		expect(pair && isDraftMarket("mainnet", pair)).toBe(false);
		expect(copied.byId.has("spot:BTC/USDC")).toBe(false);
		for (const query of ["spot:BTC/USDC", "BTC/USDC", "btc/usdc"]) {
			expect(resolveMarket(copied, query).status, query).toBe("not-found");
		}
	});

	it("matches a draft only when its market, asset ID and network agree", () => {
		const draft: OrderDraft = {
			network: "mainnet",
			market: "spot:BTC/USDC",
			assetId: 10142,
			side: "buy",
			type: "market",
			reduceOnly: false,
			notional: "20",
			expiresAt: 1,
			id: "0x53410100a1b2c3d4e5f60718293a4b5c",
		};
		expect(matchDraftMarket(mainnet, draft)?.id).toBe("spot:BTC/USDC");
		expect(matchDraftMarket(mainnet, { ...draft, assetId: 10151 })).toBeNull();
		expect(matchDraftMarket(mainnet, { ...draft, market: "spot:BTC-900/USDC", assetId: 10500 })).toBeNull();
		expect(matchDraftMarket(testnet, draft)).toBeNull();
		expect(matchDraftMarket(mainnet, { ...draft, market: "perp:BTC", assetId: 0 })?.id).toBe("perp:BTC");
		expect(matchDraftMarket(mainnet, { ...draft, market: "perp:OLD", assetId: 2 })).toBeNull();
	});
});

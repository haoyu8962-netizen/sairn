import { describe, expect, it } from "vitest";
import { SMALL_BALANCE_THRESHOLD_USD } from "@/config/trade";
import {
	accountOverviewNeedsTokenUsdPrices,
	addSpotMarketPriceAliases,
	type BalanceRow,
	filterBalanceRowsByUsdValue,
	getAccountBalanceSummary,
	getAccountEquityValue,
	getAvailableFromTotals,
	getBalanceRowDisplayAvailable,
	getManualPerpBalanceRows,
	getPerpBalanceRows,
	getPerpRiskSummaryUsdValue,
	getPerpRiskSummaryValue,
	getSpotAccountValueUsdValue,
	getSpotBalanceData,
	getSpotBalanceRows,
	getSpotSellAvailableValue,
	getSpotTransferable,
	getSpotTransferableValue,
	getTokenAmountUsdValue,
	getUnifiedAccountMarginRatioValue,
	isQuoteBalanceSharedWithPerps,
	type PerpDexAccount,
} from "@/domain/trade/balances";
import type { SpotBalance } from "@/hooks/trade/use-account-balances";

const usdcBalance: SpotBalance = {
	coin: "USDC",
	token: 0,
	total: "8105.34686269",
	hold: "3140.833333",
	entryNtl: "0",
};

const settledSpotUsdcBalance: SpotBalance = {
	coin: "USDC",
	token: 0,
	total: "567.680532",
	hold: "0",
	entryNtl: "0",
};

const outcomeBalance: SpotBalance = {
	coin: "+42",
	total: "2",
	hold: "0.5",
	entryNtl: "17.25",
};

describe("trade balances", () => {
	it("takes the hold off the total for spendable funds", () => {
		expect(getAvailableFromTotals("41.17419", "41.17419")).toBe(0);
		expect(getAvailableFromTotals("41.17419", "21.17419")).toBe(20);
	});

	it("uses total minus hold for spot balances that can be spent or transferred", () => {
		expect(getSpotTransferableValue(usdcBalance)).toBe("4964.51352969");
		expect(getSpotTransferable(usdcBalance)).toBeCloseTo(4964.51352969);
	});

	it("does not allow a fully held spot balance to leave the account", () => {
		const fullyHeld: SpotBalance = { coin: "USDC", token: 0, total: "488.239063", hold: "488.239063", entryNtl: "0" };

		expect(getSpotTransferableValue(fullyHeld)).toBe("0");
		expect(getSpotTransferable(fullyHeld)).toBe(0);
	});

	it("uses total minus hold in balance rows", () => {
		const rows = getSpotBalanceRows([usdcBalance], "disabled");

		expect(rows).toEqual([
			expect.objectContaining({
				asset: "USDC",
				available: "4964.51352969",
				total: "8105.34686269",
			}),
		]);
	});

	it("keeps perps account equity and spot token balances in separate row groups", () => {
		const perpRows = getPerpBalanceRows(
			{
				accountValue: "1620.34",
				totalMarginUsed: "1564.34",
			},
			undefined,
			"disabled",
		);
		const spotRows = getSpotBalanceRows([usdcBalance], "disabled");

		expect(perpRows).toEqual([
			expect.objectContaining({
				asset: "USDC",
				type: "perp",
				available: "56",
				total: "1620.34",
			}),
		]);
		expect(spotRows).toHaveLength(1);
		expect(spotRows[0]).toMatchObject({
			asset: "USDC",
			type: "spot",
			available: "4964.51352969",
			total: "8105.34686269",
		});
	});

	it("classifies shared USDC as perps collateral in unified account mode", () => {
		const perpRows = getPerpBalanceRows(
			{
				accountValue: "1620.34",
				totalMarginUsed: "1564.34",
			},
			[usdcBalance],
			"unifiedAccount",
		);
		const spotRows = getSpotBalanceRows([usdcBalance], "unifiedAccount");

		expect(perpRows).toEqual([
			expect.objectContaining({
				asset: "USDC",
				type: "perp",
				available: "4964.51352969",
				total: "8105.34686269",
			}),
		]);
		expect(spotRows).toEqual([]);
	});

	it("shows selected-market trade capacity without treating it as transferable funds", () => {
		const fullyHeld: SpotBalance = {
			coin: "USDC",
			token: 0,
			total: "15.332055",
			hold: "15.332055",
			entryNtl: "0",
		};
		const [row] = getPerpBalanceRows(
			{ accountValue: "15.332055", totalMarginUsed: "14.083869" },
			[fullyHeld],
			"unifiedAccount",
			"0",
			{ tradeAvailable: "800.000000000000000001" },
		);

		expect(row).toMatchObject({
			asset: "USDC",
			total: "15.332055",
			available: "0",
			transferable: "0",
			tradeAvailable: "800.000000000000000001",
		});
		if (!row) throw new Error("Expected a shared collateral row");
		expect(getBalanceRowDisplayAvailable(row)).toBe("800.000000000000000001");
	});

	it("uses the selected standard DEX total account value while keeping withdrawal capacity separate", () => {
		const [row] = getPerpBalanceRows(
			{ accountValue: "13104.510288", totalMarginUsed: "4" },
			undefined,
			"disabled",
			"3",
			{
				marginSummary: {
					accountValue: "13109.482328",
					totalMarginUsed: "4",
					totalNtlPos: "100.02765",
					totalRawUsd: "13009.454678",
				},
				tradeAvailable: "700.125",
			},
		);

		expect(row).toMatchObject({
			total: "13109.482328",
			available: "3",
			transferable: "3",
			tradeAvailable: "700.125",
		});
		if (!row) throw new Error("Expected a standard perp balance row");
		expect(getBalanceRowDisplayAvailable(row)).toBe("700.125");
	});

	it("uses the selected HIP-3 collateral token without duplicating its shared Spot row", () => {
		const hypeCollateral: SpotBalance = {
			coin: "HYPE",
			token: 150,
			total: "9.5",
			hold: "1.5",
			entryNtl: "0",
		};
		const perpRows = getPerpBalanceRows(null, [hypeCollateral], "portfolioMargin", "0", {
			quoteToken: "HYPE",
			tokenUsdPrices: { HYPE: "30" },
			tradeAvailable: "80",
		});
		const spotRows = getSpotBalanceRows([hypeCollateral], "portfolioMargin", undefined, "HYPE");

		expect(perpRows[0]).toMatchObject({ asset: "HYPE", total: "9.5", usdValue: "285", tradeAvailable: "80" });
		expect(spotRows).toEqual([]);
	});

	it("only treats unified account and portfolio margin as shared balance modes", () => {
		expect(isQuoteBalanceSharedWithPerps("unifiedAccount")).toBe(true);
		expect(isQuoteBalanceSharedWithPerps("portfolioMargin")).toBe(true);
		expect(isQuoteBalanceSharedWithPerps("dexAbstraction")).toBe(false);
		expect(isQuoteBalanceSharedWithPerps("disabled")).toBe(false);
		expect(isQuoteBalanceSharedWithPerps(null)).toBe(false);
	});

	it("uses spot clearinghouse USDC for unified account equity and available", () => {
		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance],
		});

		expect(summary.usesSpotStateForPerps).toBe(true);
		expect(summary.accountEquity).toBeCloseTo(567.680532);
		expect(summary.available).toBeCloseTo(567.680532);
		expect(summary.withdrawable).toBeCloseTo(567.680532);
		expect(summary.perpAccountValue).toBe(0);
		expect(summary.perpWithdrawable).toBe(0);
	});

	it("can keep builder perp dex balances isolated from unified spot balances", () => {
		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance],
			allowSpotStateForPerps: false,
		});

		expect(summary.usesSpotStateForPerps).toBe(false);
		expect(summary.accountEquity).toBe(0);
		expect(summary.available).toBe(0);
		expect(summary.withdrawable).toBe(0);
		expect(summary.spotUsdcAvailable).toBeCloseTo(567.680532);
		expect(summary.hasSpotFundsWhenPerpWithdrawableZero).toBe(true);
	});

	it("reports the unheld unified balance as both available and withdrawable", () => {
		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [usdcBalance],
		});

		expect(summary.available).toBeCloseTo(4964.51352969);
		expect(summary.withdrawable).toBeCloseTo(4964.51352969);
		expect(summary.spotUsdcWithdrawable).toBeCloseTo(4964.51352969);
	});

	it("reports zero unified available and withdrawable when the L1 holds the full unified margin", () => {
		const fullyHeld: SpotBalance = { coin: "USDC", token: 0, total: "488.239063", hold: "488.239063", entryNtl: "0" };
		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [fullyHeld],
		});

		expect(summary.withdrawable).toBe(0);
		expect(summary.available).toBe(0);
	});

	it("keeps standard accounts separate and fails closed for unresolved modes", () => {
		const standard = getAccountBalanceSummary({
			accountAbstraction: "disabled",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance],
		});
		const unknown = getAccountBalanceSummary({
			accountAbstraction: "default",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance],
		});

		expect(standard.usesSpotStateForPerps).toBe(false);
		expect(standard.isAvailable).toBe(true);
		expect(standard.mode).toBe("separate");
		expect(standard.accountEquity).toBe(0);
		expect(standard.available).toBe(0);
		expect(standard.spotUsdcAvailable).toBeCloseTo(567.680532);
		expect(standard.hasSpotFundsWhenPerpWithdrawableZero).toBe(true);
		expect(unknown.usesSpotStateForPerps).toBe(false);
		expect(unknown.isAvailable).toBe(false);
		expect(unknown.mode).toBe("unavailable");
		expect(unknown.accountEquity).toBe(0);
		expect(unknown.available).toBe(0);
		expect(unknown.withdrawable).toBe(0);
		expect(unknown.spotUsdcAvailable).toBe(0);
		expect(unknown.hasSpotFundsWhenPerpWithdrawableZero).toBe(false);
		expect(getPerpBalanceRows({ accountValue: "10" }, undefined, "dexAbstraction")).toEqual([]);
		expect(getSpotBalanceRows([settledSpotUsdcBalance], "unknown")).toEqual([]);
	});

	it("values every DEX of a Manual account in its own collateral and gives trade capacity to the selected one", () => {
		const account = (dex: string, accountValue: string, withdrawable: string): PerpDexAccount => ({
			dex,
			marginSummary: { accountValue, totalMarginUsed: "0", totalNtlPos: "0", totalRawUsd: accountValue },
			perpSummary: { accountValue, totalMarginUsed: "0", totalNtlPos: "0" },
			withdrawable,
		});
		const rows = getManualPerpBalanceRows({
			accounts: [
				account("", "10000", "9000"),
				account("xyz", "0", "0"),
				account("flx", "0.0", "0"),
				account("km", "40", "30"),
				account("hyna", "7", "7"),
				account("new", "3", "3"),
			],
			collateralTokenByDex: new Map([
				["", "USDC"],
				["xyz", "USDC"],
				["flx", "USDH"],
				["km", "USDH"],
				["hyna", "USDE"],
			]),
			selectedDex: "xyz",
			tokenUsdPrices: { USDH: "0.5" },
			tradeAvailable: "12",
		});

		expect(
			rows.map((row) => [row.dex, row.asset, row.total, getBalanceRowDisplayAvailable(row), row.usdValue]),
		).toEqual([
			["", "USDC", "10000", "9000", "10000"],
			["xyz", "USDC", "0", "12", "0"],
			["km", "USDH", "40", "30", "20"],
			["hyna", "USDE", "7", "7", "0"],
			["new", "—", "3", "3", null],
		]);
	});

	it("uses the API withdrawable for perp available and derives the open-order hold", () => {
		const perpRows = getPerpBalanceRows(
			{ accountValue: "1620.34", totalMarginUsed: "1564.34", totalNtlPos: "7821.7" },
			undefined,
			"disabled",
			"40",
		);

		expect(perpRows).toEqual([
			expect.objectContaining({
				asset: "USDC",
				type: "perp",
				available: "40",
				inOrder: "16",
				total: "1620.34",
			}),
		]);
	});

	it("does not report the 10% transfer floor as an open-order hold above 10x leverage", () => {
		const perpRows = getPerpBalanceRows(
			{ accountValue: "60", totalMarginUsed: "50", totalNtlPos: "1000" },
			undefined,
			"disabled",
			"0",
		);

		expect(perpRows[0]).toMatchObject({ available: "0", inOrder: "0" });

		const withOrders = getPerpBalanceRows(
			{ accountValue: "200", totalMarginUsed: "50", totalNtlPos: "1000" },
			undefined,
			"disabled",
			"70",
		);

		expect(withOrders[0]).toMatchObject({ available: "70", inOrder: "30" });
	});

	it("values non-USDC spot balances at the current mid price and an unpriced one at zero, never at entry notional", () => {
		const hypeBalance: SpotBalance = { coin: "HYPE", token: 150, total: "10", hold: "0", entryNtl: "200" };

		const pricedRows = getSpotBalanceRows([hypeBalance], "disabled", { HYPE: "30" });
		expect(pricedRows[0]).toMatchObject({ asset: "HYPE", usdValue: "300", entryNtl: "200" });

		const unpricedRows = getSpotBalanceRows([hypeBalance], "disabled");
		expect(unpricedRows[0]).toMatchObject({ asset: "HYPE", usdValue: "0", entryNtl: "200" });
		for (const price of ["0", "-1", "not a price"]) {
			const rows = getSpotBalanceRows([hypeBalance], "disabled", { HYPE: price });
			expect(rows[0]).toMatchObject({ asset: "HYPE", usdValue: "0", entryNtl: "200" });
		}

		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance, hypeBalance],
			tokenUsdPrices: { HYPE: "30" },
		});
		expect(summary.accountEquity).toBeCloseTo(867.680532);
		expect(
			getAccountEquityValue({
				accountAbstraction: "unifiedAccount",
				marginSummary: null,
				perpSummary: null,
				spotBalances: [settledSpotUsdcBalance, hypeBalance],
				tokenUsdPrices: { HYPE: "30" },
			}),
		).toBe("867.680532");
	});

	it("aggregates cross-DEX risk values without floating-point loss", () => {
		const summary = getPerpRiskSummaryValue([
			{
				marginSummary: { totalNtlPos: "9007199254740992.1", totalMarginUsed: "0.000000000000000001" } as never,
				crossMaintenanceMarginUsed: "0.02",
				assetPositions: [{ position: { unrealizedPnl: "0.1" } }] as never,
			},
			{
				marginSummary: { totalNtlPos: "-9007199254740992", totalMarginUsed: "0.000000000000000002" } as never,
				crossMaintenanceMarginUsed: "0.03",
				assetPositions: [{ position: { unrealizedPnl: "-0.025" } }] as never,
			},
		]);

		expect(summary).toEqual({
			totalNtlPos: "0.1",
			totalMarginUsed: "3e-18",
			crossMaintenanceMarginUsed: "0.05",
			unrealizedPnl: "0.075",
		});
	});

	it("converts each perp DEX from its collateral token before aggregating risk", () => {
		const summary = getPerpRiskSummaryUsdValue(
			[
				{
					collateralToken: "USDC",
					marginSummary: { totalNtlPos: "100", totalMarginUsed: "10" } as never,
					crossMaintenanceMarginUsed: "5",
					assetPositions: [{ position: { unrealizedPnl: "2" } }] as never,
				},
				{
					collateralToken: "HYPE",
					marginSummary: { totalNtlPos: "10", totalMarginUsed: "1" } as never,
					crossMaintenanceMarginUsed: "0.5",
					assetPositions: [{ position: { unrealizedPnl: "-0.25" } }] as never,
				},
			],
			{ HYPE: "30" },
		);

		expect(summary).toEqual({
			totalNtlPos: "400",
			totalMarginUsed: "40",
			crossMaintenanceMarginUsed: "20",
			unrealizedPnl: "-5.5",
		});
	});

	it("counts an unpriced token as zero, never at entry notional, and fails closed without a price snapshot", () => {
		const hypeBalance: SpotBalance = { coin: "HYPE", token: 150, total: "10", hold: "0", entryNtl: "200" };

		expect(getSpotAccountValueUsdValue([settledSpotUsdcBalance, hypeBalance], { HYPE: "30" })).toBe("867.680532");
		expect(getSpotAccountValueUsdValue([settledSpotUsdcBalance, hypeBalance])).toBeNull();
		expect(getSpotAccountValueUsdValue([settledSpotUsdcBalance, hypeBalance], {})).toBe("567.680532");
		expect(getTokenAmountUsdValue("10", "HYPE", { HYPE: "30" })).toBe("300");
		expect(getTokenAmountUsdValue("10", "HYPE", {})).toBeNull();
		expect(
			getPerpRiskSummaryUsdValue(
				[
					{
						collateralToken: "UNKNOWN",
						marginSummary: { totalNtlPos: "1", totalMarginUsed: "0" } as never,
					},
				],
				{},
			),
		).toBeNull();
	});

	it("requires the price stream only when non-USDC account values actually need conversion", () => {
		const hypeBalance: SpotBalance = { coin: "HYPE", token: 150, total: "10", hold: "0", entryNtl: "200" };
		const hypeRisk = {
			collateralToken: "HYPE",
			marginSummary: { totalNtlPos: "1", totalMarginUsed: "0" } as never,
			crossMaintenanceMarginUsed: "0",
		};

		expect(
			accountOverviewNeedsTokenUsdPrices({
				accountValues: [{ token: "USDC", value: "100" }],
				spotBalances: [settledSpotUsdcBalance],
			}),
		).toBe(false);
		expect(accountOverviewNeedsTokenUsdPrices({ spotBalances: [{ ...hypeBalance, total: "0" }] })).toBe(false);
		expect(accountOverviewNeedsTokenUsdPrices({ spotBalances: [hypeBalance] })).toBe(true);
		expect(accountOverviewNeedsTokenUsdPrices({ perpRiskStates: [hypeRisk] })).toBe(true);
	});

	it("computes the official unified-account ratio per collateral token", () => {
		const ratio = getUnifiedAccountMarginRatioValue({
			states: [
				{
					dex: "",
					crossMaintenanceMarginUsed: "20",
					assetPositions: [
						{ position: { leverage: { type: "cross" }, marginUsed: "10" } },
						{ position: { leverage: { type: "isolated" }, marginUsed: "100" } },
					] as never,
				},
				{
					dex: "cash",
					crossMaintenanceMarginUsed: "15",
					assetPositions: [{ position: { leverage: { type: "isolated" }, marginUsed: "50" } }] as never,
				},
			],
			collaterals: [
				{ dex: "", token: 0 },
				{ dex: "cash", token: 1 },
			],
			spotBalances: [
				{ coin: "USDC", token: 0, total: "1100", hold: "0", entryNtl: "0" },
				{ coin: "USDT", token: 1, total: "200", hold: "0", entryNtl: "0" },
			],
		});

		// USDC: 20 / (1100 - 100); USDT: 15 / (200 - 50). The maximum is 10%.
		expect(ratio).toBe("0.1");
	});

	it("fails closed when unified collateral metadata or available collateral is missing", () => {
		const state = { dex: "cash", crossMaintenanceMarginUsed: "1", assetPositions: [] };
		expect(getUnifiedAccountMarginRatioValue({ states: [state], collaterals: [], spotBalances: [] })).toBeNull();
		expect(
			getUnifiedAccountMarginRatioValue({
				states: [state],
				collaterals: [{ dex: "cash", token: 1 }],
				spotBalances: [{ coin: "USDT", token: 1, total: "0", hold: "0", entryNtl: "0" }],
			}),
		).toBeNull();
	});

	it("maps canonical spot mids back to raw balance token names", () => {
		const spotMarkets = [
			{
				kind: "spot",
				name: "@142",
				tokensInfo: [{ name: "UBTC" }, { name: "USDC" }],
			},
			{
				kind: "spot",
				name: "@107",
				tokensInfo: [{ name: "HYPE" }, { name: "USDC" }],
			},
		] as never;
		const prices = addSpotMarketPriceAliases({ HYPE: "31", "@107": "30", "@142": "50000" }, spotMarkets);
		const rows = getSpotBalanceRows(
			[
				{ coin: "UBTC", token: 1, total: "0.1", hold: "0", entryNtl: "4000" },
				{ coin: "HYPE", token: 150, total: "10", hold: "0", entryNtl: "200" },
			],
			"disabled",
			prices,
		);

		expect(rows[0]?.usdValue).toBe("5000");
		expect(rows[1]?.usdValue).toBe("300");
	});

	it("converts non-USDC spot quote mids through their USDC market without floating-point loss", () => {
		const spotMarkets = [
			{
				kind: "spot",
				name: "@301",
				tokensInfo: [{ name: "AXL" }, { name: "USDH" }],
			},
			{
				kind: "spot",
				name: "@150",
				tokensInfo: [{ name: "USDH" }, { name: "USDC" }],
			},
		] as never;

		const prices = addSpotMarketPriceAliases({ "@301": "0.057843", "@150": "0.99555" }, spotMarkets);

		expect(prices?.USDH).toBe("0.99555");
		expect(prices?.AXL).toBe("0.05758559865");
	});

	it("prefers a direct USDC spot price over an indirect quote route", () => {
		const spotMarkets = [
			{
				kind: "spot",
				name: "@301",
				tokensInfo: [{ name: "AXL" }, { name: "USDH" }],
			},
			{
				kind: "spot",
				name: "@302",
				tokensInfo: [{ name: "AXL" }, { name: "USDC" }],
			},
			{
				kind: "spot",
				name: "@150",
				tokensInfo: [{ name: "USDH" }, { name: "USDC" }],
			},
		] as never;

		const prices = addSpotMarketPriceAliases({ "@301": "0.057843", "@302": "0.058", "@150": "0.99555" }, spotMarkets);

		expect(prices?.AXL).toBe("0.058");
	});

	it("does not label a quote-denominated mid as USD when no quote conversion exists", () => {
		const spotMarkets = [
			{
				kind: "spot",
				name: "@301",
				tokensInfo: [{ name: "AXL" }, { name: "UNKNOWN" }],
			},
		] as never;

		const prices = addSpotMarketPriceAliases({ "@301": "0.057843" }, spotMarkets);

		expect(prices?.AXL).toBeUndefined();
	});

	it("does not use a same-named perp mid as an unresolved spot token USD price", () => {
		const spotMarkets = [
			{
				kind: "spot",
				name: "@301",
				tokensInfo: [{ name: "AXL" }, { name: "UNKNOWN" }],
			},
		] as never;

		const prices = addSpotMarketPriceAliases({ AXL: "2.5", "@301": "0.057843" }, spotMarkets);
		const rows = getSpotBalanceRows(
			[{ coin: "AXL", token: 301, total: "10", hold: "0", entryNtl: "0.5" }],
			"disabled",
			prices,
		);

		expect(prices?.AXL).toBeUndefined();
		expect(rows[0]?.usdValue).toBe("0");
	});

	it("keeps outcome-market balances in account value and display rows", () => {
		const rows = getSpotBalanceRows([outcomeBalance], "disabled", { "+42": "8.625" });

		expect(rows).toEqual([
			expect.objectContaining({
				asset: "+42",
				available: "1.5",
				total: "2",
				usdValue: "17.25",
			}),
		]);
		expect(getSpotBalanceRows([outcomeBalance], "disabled")[0]?.usdValue).toBe("0");

		const summary = getAccountBalanceSummary({
			accountAbstraction: "unifiedAccount",
			marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
			perpSummary: { accountValue: "0", totalMarginUsed: "0" },
			withdrawable: "0",
			spotBalances: [settledSpotUsdcBalance, outcomeBalance],
			tokenUsdPrices: { "+42": "8.625" },
		});

		expect(summary.accountEquity).toBeCloseTo(584.930532);
		expect(
			getAccountBalanceSummary({
				accountAbstraction: "unifiedAccount",
				marginSummary: { accountValue: "0", totalMarginUsed: "0", totalRawUsd: "0" } as never,
				perpSummary: { accountValue: "0", totalMarginUsed: "0" },
				withdrawable: "0",
				spotBalances: [settledSpotUsdcBalance, outcomeBalance],
			}).accountEquity,
		).toBeCloseTo(567.680532);
	});

	it("uses total minus hold for spot order-entry balances", () => {
		const data = getSpotBalanceData([usdcBalance], {
			kind: "spot",
			tokensInfo: [{ name: "PURR" }, { name: "USDC" }],
		} as never);

		expect(data.quoteAvailable).toBeCloseTo(4964.51352969);
	});

	describe("spot sells under portfolio margin", () => {
		const base = {
			coin: "HYPE",
			token: 150,
			total: "1000",
			hold: "900",
			entryNtl: "0",
			supplied: "800",
		} as SpotBalance;
		const quote = {
			coin: "USDC",
			token: 0,
			total: "-5000",
			hold: "-5000",
			entryNtl: "0",
			borrowed: "5000",
		} as SpotBalance;

		it("allows the debt's worth of supplied tokens when that is more than total minus hold", () => {
			const input = { accountAbstraction: "portfolioMargin", baseBalance: base, quoteBalance: quote } as const;

			expect(getSpotSellAvailableValue({ ...input, price: 25 })).toBe("204");
			expect(getSpotSellAvailableValue({ ...input, price: 5 })).toBe("800");
			expect(getSpotSellAvailableValue({ ...input, price: 100 })).toBe("100");
		});

		it("keeps an exact lot when the price does not divide the debt evenly", () => {
			const available = getSpotSellAvailableValue({
				accountAbstraction: "portfolioMargin",
				baseBalance: { ...base, total: "100", hold: "99", supplied: "100" } as SpotBalance,
				quoteBalance: { ...quote, borrowed: "100" } as SpotBalance,
				price: 3,
			});

			expect(available).toBe("34");
		});

		it("keeps total minus hold in every other mode and without a price or a debt", () => {
			const input = { baseBalance: base, quoteBalance: quote, price: 25 };

			expect(getSpotSellAvailableValue({ ...input, accountAbstraction: "unifiedAccount" })).toBe("100");
			expect(getSpotSellAvailableValue({ ...input, accountAbstraction: "disabled" })).toBe("100");
			expect(getSpotSellAvailableValue({ ...input, accountAbstraction: "portfolioMargin", price: 0 })).toBe("100");
			expect(
				getSpotSellAvailableValue({ ...input, accountAbstraction: "portfolioMargin", quoteBalance: usdcBalance }),
			).toBe("100");
		});
	});
});

describe("hide small balances", () => {
	function row(asset: string, usdValue: string | null): BalanceRow {
		return {
			asset,
			type: "spot",
			available: "1",
			transferable: "1",
			inOrder: "0",
			total: "1",
			usdValue,
			entryNtl: "0",
		};
	}

	it("hides rows under $5 except HYPE, as the official terminal does", () => {
		const rows = [row("PURR", "4.99"), row("UBTC", "5"), row("HYPE", "0.5"), row("USDC", "12")];

		expect(SMALL_BALANCE_THRESHOLD_USD).toBe(5);
		expect(filterBalanceRowsByUsdValue(rows, SMALL_BALANCE_THRESHOLD_USD).map((item) => item.asset)).toEqual([
			"UBTC",
			"HYPE",
			"USDC",
		]);
	});

	it("keeps a row whose value is not known yet", () => {
		expect(filterBalanceRowsByUsdValue([row("PURR", null)], SMALL_BALANCE_THRESHOLD_USD)).toHaveLength(1);
	});

	it("leaves the value of an unpriced token unknown until the prices are complete", () => {
		const purr = { coin: "PURR", token: 1, total: "10", hold: "0", entryNtl: "30" };
		const hype = { coin: "HYPE", token: 150, total: "2", hold: "0", entryNtl: "30" };
		const values = (ready: boolean) =>
			getSpotBalanceRows([purr, hype], "disabled", { HYPE: "30" }, undefined, ready).map((item) => [
				item.asset,
				item.usdValue,
			]);

		expect(values(false)).toEqual([
			["HYPE", "60"],
			["PURR", null],
		]);
		expect(values(true)).toEqual([
			["HYPE", "60"],
			["PURR", "0"],
		]);
	});
});

describe("outcome token prices", () => {
	it("prices an outcome balance +N at the mid of its outcome market #N, as the official terminal does", () => {
		const prices = addSpotMarketPriceAliases({ "#1230": "0.6", "@107": "30" }, []);

		expect(prices?.["+1230"]).toBe("0.6");
		expect(
			getSpotAccountValueUsdValue(
				[
					{ coin: "USDC", token: 0, total: "100", hold: "0", entryNtl: "0" },
					{ coin: "+1230", token: 100_001_230, total: "10", hold: "0", entryNtl: "9" },
				],
				prices,
			),
		).toBe("106");
	});
});

it("P1-1 leaves balances with only a same-named perp mid unpriced", () => {
	const prices = addSpotMarketPriceAliases({ AXL: "2.5" }, []);
	expect(getSpotAccountValueUsdValue([{ coin: "AXL", token: 1, total: "10", hold: "0", entryNtl: "30" }], prices)).toBe(
		"0",
	);
});

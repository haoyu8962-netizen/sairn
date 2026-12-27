import type { OrderParameters } from "@nktkas/hyperliquid";
import Big from "big.js";
import { describe, expect, it } from "vitest";
import {
	assertSpotSwapExecutionAllowed,
	SpotSwapExecutionError,
	type SpotSwapExecutionState,
} from "@/domain/trade/spot-swap-execution-guard";
import { buildSwapQuote } from "@/domain/trade/swap";

const SPOT_ASSET_ID = 10_001;

function quote(overrides: Partial<Parameters<typeof buildSwapQuote>[0]> = {}) {
	return buildSwapQuote({
		amount: "51",
		isBuying: true,
		bids: [{ px: "0.0005", sz: "1000000" }],
		asks: [
			{ px: "0.00051", sz: "1000" },
			{ px: "0.00052", sz: "1000000" },
		],
		assetId: SPOT_ASSET_ID,
		szDecimals: 3,
		slippageBps: 100,
		takerFeeRate: 0.0007,
		builderFeeTenthsBps: 10,
		isStablePair: false,
		...overrides,
	});
}

function limitOrder(p: string, s: string, b = true): OrderParameters["orders"][number] {
	return { a: SPOT_ASSET_ID, b, p, s, r: false, t: { limit: { tif: "FrontendMarket" } } };
}

function state(order: OrderParameters["orders"][number], overrides: Partial<SpotSwapExecutionState> = {}) {
	return {
		active: true,
		accountDataReady: true,
		tradeRestricted: false,
		tradingActionsBlocked: false,
		assetId: SPOT_ASSET_ID,
		marketName: "@1",
		bookCoin: "@1",
		bookStatus: "active",
		bookIsStale: false,
		bookReceivedAt: 1_000,
		bookMonotonicReceivedAt: performance.now(),
		balanceReceivedAt: 1_000,
		currentBalance: "1000",
		requiredInput: "51",
		expectedOrder: order,
		...overrides,
	} satisfies SpotSwapExecutionState;
}

function rejectionReason(run: () => void): string | null {
	try {
		run();
	} catch (error) {
		if (error instanceof SpotSwapExecutionError) return error.reason;
		throw error;
	}
	return null;
}

describe("spot-swap-respects-signed-slippage-bound", () => {
	it("quantizes a buy bound down to the tick before sizing the depth and the maximum debit", () => {
		const result = quote();

		expect(result).toMatchObject({
			limitPrice: "0.00051",
			orderSize: "100000",
			maxInput: "51",
			isPartial: true,
			filledInput: "0.51",
		});
		expect(new Big(result?.limitPrice ?? "0").times(result?.orderSize ?? "0").toString()).toBe(result?.maxInput);
	});

	it("quantizes a sell bound up to the tick so the signed price never sells below the tolerance", () => {
		const result = quote({
			amount: "100000",
			isBuying: false,
			bids: [{ px: "0.00051", sz: "1000000" }],
			asks: [{ px: "0.00052", sz: "1000000" }],
			referencePrice: "0.00051",
		});

		expect(result).toMatchObject({ limitPrice: "0.00051", orderSize: "100000", maxInput: "100000" });
	});

	it("keeps a bound that is already on the tick", () => {
		expect(
			quote({
				amount: "10",
				asks: [{ px: "1", sz: "20" }],
				szDecimals: 2,
			})?.limitPrice,
		).toBe("1.01");
	});

	it("offers no quote when the bound has no positive price on the tick", () => {
		expect(quote({ asks: [{ px: "0.000001", sz: "100000000" }] })).toBeNull();
		expect(quote({ assetId: SPOT_ASSET_ID, szDecimals: -1 })).toBeNull();
	});

	it("refuses a buy whose signed price times size exceeds the confirmed maximum debit", () => {
		const worse = limitOrder("0.00052", "100000");

		expect(
			rejectionReason(() => assertSpotSwapExecutionAllowed({ orders: [worse], grouping: "na" }, state(worse), 1_001)),
		).toBe("quote-changed");
	});

	it("refuses a buy whose signed debit exceeds the current balance even when it matches the quote", () => {
		const order = limitOrder("0.00051", "100000");

		expect(
			rejectionReason(() =>
				assertSpotSwapExecutionAllowed(
					{ orders: [order], grouping: "na" },
					state(order, { currentBalance: "50.99", requiredInput: "51" }),
					1_001,
				),
			),
		).toBe("balance-changed");
	});

	it("refuses a sell whose signed size exceeds the confirmed input", () => {
		const order = limitOrder("0.00051", "100001", false);

		expect(
			rejectionReason(() =>
				assertSpotSwapExecutionAllowed(
					{ orders: [order], grouping: "na" },
					state(order, { requiredInput: "100000", currentBalance: "200000" }),
					1_001,
				),
			),
		).toBe("quote-changed");
	});

	it("accepts the exact quantized buy and a legitimate partial fill at the bound", () => {
		const order = limitOrder("0.00051", "100000");

		expect(
			rejectionReason(() => assertSpotSwapExecutionAllowed({ orders: [order], grouping: "na" }, state(order), 1_001)),
		).toBeNull();
	});
});

import Big from "big.js";
import { describe, expect, it } from "vitest";
import { deriveOrderEntry } from "@/domain/trade/order/derive";
import { getOrderEntryQuoteCostForSize, getOrderEntryValueForSize } from "@/domain/trade/order/entry-limit-price";
import { capSizeToQuoteAmount } from "@/domain/trade/order/size";
import { buildOrderConfirmationRows, type OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { buildOrderPlan, type EntryOrderIntent } from "@/domain/trade/order-intent";
import { createScaleOrderLevelPlan } from "@/domain/trade/orders";
import { scaleQuoteBudgetValidator } from "@/lib/errors/definitions/scale";
import type { NumberFormatters } from "@/lib/format";

function scaleIntent(overrides: Partial<EntryOrderIntent> = {}): EntryOrderIntent {
	return {
		kind: "entry",
		assetId: 0,
		side: "buy",
		orderType: "scale",
		sizeValue: "2",
		szDecimals: 2,
		markPx: 100,
		price: 100,
		slippageBps: 0,
		reduceOnly: false,
		tif: "Gtc",
		limitPriceInput: "",
		triggerPriceInput: "",
		scaleStartPriceInput: "99",
		scaleEndPriceInput: "100.01",
		scaleLevelsNum: 2,
		scaleSkewInput: "1",
		tpSlEnabled: false,
		canUseTpSl: false,
		tpPriceNum: null,
		slPriceNum: null,
		...overrides,
	};
}

const plainNumbers = {
	formatPrice: (value: number) => String(value),
	formatToken: (value: string) => value,
	formatNumber: (value: number) => String(value),
} as unknown as NumberFormatters;

function confirmedScaleBounds(intent: EntryOrderIntent): [string, string] {
	const draft = {
		assetId: intent.assetId,
		marketLabel: "TEST",
		marketKind: "perp",
		isLeveraged: false,
		side: intent.side,
		orderType: "scale",
		tif: "Gtc",
		baseToken: "TEST",
		szDecimals: intent.szDecimals,
		sizeValue: Number(intent.sizeValue),
		orderValue: 0,
		limitPrice: null,
		triggerPrice: null,
		scaleStartPrice: Number(intent.scaleStartPriceInput),
		scaleEndPrice: Number(intent.scaleEndPriceInput),
		scaleLevels: intent.scaleLevelsNum,
		scaleSkew: 1,
		twapMinutes: null,
		twapRandomize: false,
		twapTriggerPrice: null,
		twapStopPrice: null,
		tpSlEnabled: false,
		tpPrice: null,
		slPrice: null,
		reduceOnly: false,
		leverage: null,
		marginMode: "cross",
		marginRequired: null,
		feeQuote: {} as never,
		liqPrice: null,
		liqWarning: false,
		slippagePercent: 0,
	} satisfies OrderConfirmationDraft;
	const rows = buildOrderConfirmationRows(draft, plainNumbers, (message) => String(message), "en");
	const value = (key: string) => rows.find((row) => row.key === key)?.value ?? "";
	return [value("scaleStart"), value("scaleEnd")];
}

describe("scale_bounds_match_confirmed_and_signed_prices (A-02)", () => {
	it.each([
		["off-tick end", { scaleStartPriceInput: "99", scaleEndPriceInput: "100.006" }],
		["off-tick start below a power of ten", { scaleStartPriceInput: "99.9999", scaleEndPriceInput: "101" }],
		[
			"a sell whose start rounds half up in floating point",
			{ side: "sell" as const, scaleStartPriceInput: "100.004999999999999", scaleEndPriceInput: "101" },
		],
	])("signs nothing for an %s", (_label, overrides) => {
		const plan = buildOrderPlan(scaleIntent(overrides));

		expect(plan.orders).toEqual([]);
		expect(plan.errors).toEqual(["Scale prices must be on the tick"]);
		expect(createScaleOrderLevelPlan({ ...scaleIntent(overrides), scaleSkew: "1" }).issues).toContain("off-tick-price");
	});

	it.each([
		["buy ascending", { scaleStartPriceInput: "99", scaleEndPriceInput: "100.01", scaleLevelsNum: 2 }],
		["buy descending", { scaleStartPriceInput: "100.01", scaleEndPriceInput: "99", scaleLevelsNum: 3 }],
		[
			"sell ascending",
			{ side: "sell" as const, scaleStartPriceInput: "99.995", scaleEndPriceInput: "100.07", scaleLevelsNum: 4 },
		],
		[
			"sell descending across a power of ten",
			{
				side: "sell" as const,
				scaleStartPriceInput: "1000.5",
				scaleEndPriceInput: "998.13",
				scaleLevelsNum: 5,
				sizeValue: "5",
			},
		],
	])("keeps every signed level of a %s plan inside the confirmed range", (_label, overrides) => {
		const intent = scaleIntent(overrides);
		const plan = buildOrderPlan(intent);
		const prices = plan.orders.map((order) => Big(order.p));
		const start = Big(intent.scaleStartPriceInput);
		const end = Big(intent.scaleEndPriceInput);
		const [low, high] = start.lt(end) ? [start, end] : [end, start];

		expect(plan.errors).toEqual([]);
		expect(prices.length).toBe(intent.scaleLevelsNum);
		for (const price of prices) expect(price.gte(low) && price.lte(high)).toBe(true);
		expect(prices[0].eq(start)).toBe(true);
		expect(prices.at(-1)?.eq(end)).toBe(true);
		const [confirmedStart, confirmedEnd] = confirmedScaleBounds(intent);
		expect(Big(confirmedStart).eq(prices[0])).toBe(true);
		expect(Big(confirmedEnd).eq(prices.at(-1) ?? 0)).toBe(true);
	});
});

describe("scale_quote_budget_rejects_when_no_valid_plan_fits (A-01)", () => {
	const spotScale = {
		orderType: "scale" as const,
		assetId: 10_001,
		szDecimals: 0,
		limitPriceInput: "",
		scaleStartPriceInput: "100",
		scaleEndPriceInput: "75",
		scaleLevelsNum: 2,
		scaleSkewInput: "4",
	};
	const valueForSize = (size: string) => getOrderEntryQuoteCostForSize(spotScale, size);

	it("rejects a 240 amount whose only splittable size costs 250, and keeps 250", () => {
		expect(valueForSize("3")).toBe("250");
		expect(valueForSize("2")).toBeUndefined();
		expect(valueForSize("1")).toBeUndefined();

		expect(capSizeToQuoteAmount("3", "240", 0, valueForSize)).toBeNull();
		expect(capSizeToQuoteAmount("3", "250", 0, valueForSize)).toBe("3");
	});

	it("skips sizes that cannot be split and keeps searching below them", () => {
		const costs: Record<string, number | undefined> = { "5": 260, "4": undefined, "3": 240 };
		expect(capSizeToQuoteAmount("5", "250", 0, (size) => costs[size])).toBe("3");
	});

	it("verifies every candidate when a larger size costs less than a smaller one", () => {
		const wide = {
			...spotScale,
			scaleStartPriceInput: "10",
			scaleEndPriceInput: "100",
			scaleLevelsNum: 3,
			scaleSkewInput: "0.1",
		};
		const costForSize = (size: string) => getOrderEntryQuoteCostForSize(wide, size);
		expect(costForSize("25")).toBe("790");
		expect(costForSize("26")).toBe("755");

		expect(capSizeToQuoteAmount("26", "760", 0, costForSize)).toBe("26");
		expect(capSizeToQuoteAmount("27", "760", 0, costForSize)).toBe("26");
	});

	it("skips a size within the amount whose split has a level below the minimum value", () => {
		const small = {
			...spotScale,
			scaleStartPriceInput: "1",
			scaleEndPriceInput: "2",
			scaleLevelsNum: 3,
			scaleSkewInput: "0.25",
		};
		const costForSize = (size: string) => getOrderEntryQuoteCostForSize(small, size);
		expect(costForSize("35")).toBeUndefined();
		expect(costForSize("34")).toBe("44.5");

		expect(capSizeToQuoteAmount("36", "46.80", 0, costForSize)).toBe("34");
	});

	it("compares the exact level cost, which a floating-point value would round under the amount", () => {
		const fine = {
			...spotScale,
			szDecimals: 7,
			scaleStartPriceInput: "8192.1",
			scaleEndPriceInput: "8192.2",
			scaleSkewInput: "1",
		};
		const costForSize = (size: string) => getOrderEntryQuoteCostForSize(fine, size);
		const size = "16400.0483414";
		expect(costForSize(size)).toBe("134351656.02000001");
		expect(Number(costForSize(size))).toBe(134351656.02);

		expect(capSizeToQuoteAmount(size, "134351656.02", 7, costForSize)).toBe("16400.0483413");
	});

	it("never raises a size converted from an amount filled in from a base size", () => {
		const even = {
			...spotScale,
			scaleStartPriceInput: "10",
			scaleEndPriceInput: "70",
			scaleLevelsNum: 4,
			scaleSkewInput: "1",
		};
		const costForSize = (size: string) => getOrderEntryQuoteCostForSize(even, size);
		expect(costForSize("5")).toBe("170");
		expect(costForSize("6")).toBe("200");

		expect(capSizeToQuoteAmount("5", "200.00", 0, costForSize)).toBe("5");
	});

	it("fails closed when the bounded search ends without a fitting size", () => {
		expect(capSizeToQuoteAmount("301", "100", 0, (size) => Number(size))).toBeNull();
	});

	it("keeps the converted size when no candidate can be priced, leaving the range validators to explain", () => {
		expect(capSizeToQuoteAmount("3", "240", 0, () => undefined)).toBe("3");
	});
});

describe("scale quote budget reaches the order form (A-01)", () => {
	const spotScale = {
		orderType: "scale" as const,
		assetId: 10_001,
		szDecimals: 0,
		limitPriceInput: "",
		scaleStartPriceInput: "100",
		scaleEndPriceInput: "75",
		scaleLevelsNum: 2,
		scaleSkewInput: "4",
	};
	function derive(sizeInput: string, sizeMode: "base" | "quote" = "quote") {
		return deriveOrderEntry({
			isConnected: true,
			market: { kind: "spot", name: "@1", pairName: "TEST/USDC", szDecimals: 0, assetId: 10_001 } as never,
			side: "buy",
			conversionPrice: 80,
			orderValueForSize: (size) => getOrderEntryValueForSize(spotScale, size),
			quoteCostForSize: (size) => getOrderEntryQuoteCostForSize(spotScale, size),
			sizeMode,
			sizeInput,
			spotBalances: [],
			maxTradeSzs: null,
			availableToTrade: null,
			marketOrderSizing: null,
		});
	}

	it("flags an amount no lot split fits and keeps the bound for submission", () => {
		expect(derive("240")).toMatchObject({ exceedsQuoteAmount: true, quoteAmountLimit: "240" });
		expect(derive("250")).toMatchObject({ exceedsQuoteAmount: false, quoteAmountLimit: "250", sizeForOrder: "3" });
		expect(derive("3", "base")).toMatchObject({ exceedsQuoteAmount: false, quoteAmountLimit: undefined });
	});

	it("blocks submission with an explicit message only for scale orders", () => {
		const translate = (message: unknown) => String((message as { message?: string }).message ?? message);
		expect(scaleQuoteBudgetValidator.validate({ scaleOrder: true, exceedsQuoteAmount: true } as never)).toBe(false);
		expect(scaleQuoteBudgetValidator.validate({ scaleOrder: false, exceedsQuoteAmount: true } as never)).toBe(true);
		expect(scaleQuoteBudgetValidator.validate({ scaleOrder: true, exceedsQuoteAmount: false } as never)).toBe(true);
		expect(scaleQuoteBudgetValidator.getMessage({} as never, translate as never)).toContain(
			"Order value exceeds the amount entered",
		);
	});
});

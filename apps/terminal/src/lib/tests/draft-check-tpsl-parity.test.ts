import { checkOrderDraft, type DraftCheckInput } from "@sairn/hl-core/draft-check";
import type { MarketEntry } from "@sairn/hl-core/market-ids";
import { describe, expect, it } from "vitest";
import type { OrderType } from "@/config/trade";
import { getOrderPrice } from "@/domain/trade/order/price";
import { getTpSlPriceErrors } from "@/domain/trade/tpsl-price-validation";
import { toNumber, toNumberOrZero } from "@/lib/trade/numbers";

const MARKETS: MarketEntry[] = [
	{ id: "perp:BTC", kind: "perp", assetId: 0, coin: "BTC", base: "BTC", quote: "USDC", quoteToken: 0, szDecimals: 5 },
	{
		id: "perp:kPEPE",
		kind: "perp",
		assetId: 7,
		coin: "kPEPE",
		base: "kPEPE",
		quote: "USDC",
		quoteToken: 0,
		szDecimals: 0,
	},
];

const REFERENCES: Record<string, { mark: string; mid: string | null }[]> = {
	"perp:BTC": [
		{ mark: "60000", mid: "61000" },
		{ mark: "61000", mid: "60000.4" },
		{ mark: "59000", mid: "59999.6" },
		{ mark: "60000", mid: null },
		{ mark: "60000.5", mid: null },
		{ mark: "60000", mid: "0.06" },
	],
	"perp:kPEPE": [
		{ mark: "0.012345", mid: "0.0123456" },
		{ mark: "0.0123", mid: null },
		{ mark: "0.01234", mid: "0.012349" },
	],
};

const TARGETS: Record<string, string[]> = {
	"perp:BTC": ["59000", "59999", "60000", "60001", "60500", "61000", "61001"],
	"perp:kPEPE": ["0.0123", "0.01234", "0.012345", "0.012346", "0.01235", "0.0124"],
};

/**
 * What the order form decides for the same inputs: `trade-panel.tsx` and `mobile-trade-view.tsx` take the reference
 * from `getOrderPrice` with `toNumber(midPx) ?? markPx` as the execution reference, and flag a wrong side with
 * `getTpSlPriceErrors`.
 */
function formErrors(
	market: MarketEntry,
	orderType: OrderType,
	reference: { mark: string; mid: string | null },
	limitPrice: string,
	side: "buy" | "sell",
	target: string,
) {
	const executionReferencePx = toNumber(reference.mid) ?? toNumberOrZero(reference.mark);
	const price = getOrderPrice(orderType, executionReferencePx, limitPrice, "", "", "");
	return getTpSlPriceErrors({
		assetId: market.assetId,
		szDecimals: market.szDecimals,
		referencePrice: price,
		tpPrice: target,
		slPrice: target,
		side,
	});
}

function draftErrors(input: DraftCheckInput) {
	const issues = checkOrderDraft(input);
	const wrong = (field: string) => issues.some((issue) => issue.code === "tpsl-wrong-side" && issue.field === field);
	return { tp: wrong("takeProfit"), sl: wrong("stopLoss") };
}

describe("draft TP/SL side check against the order form", () => {
	it("reaches the same conclusion for market and limit drafts on both sides", () => {
		let compared = 0;
		for (const market of MARKETS) {
			for (const reference of REFERENCES[market.id]) {
				for (const side of ["buy", "sell"] as const) {
					for (const target of TARGETS[market.id]) {
						const marketInput: DraftCheckInput = {
							market,
							side,
							type: "market",
							size: "1000000",
							reduceOnly: false,
							reference,
							takeProfit: target,
							stopLoss: target,
						};
						const label = `${market.id} market ${side} ${JSON.stringify(reference)} ${target}`;
						expect(draftErrors(marketInput), label).toEqual(formErrors(market, "market", reference, "", side, target));

						const limitPrice = reference.mark;
						const limitInput: DraftCheckInput = { ...marketInput, type: "limit", limitPrice };
						expect(draftErrors(limitInput), `${label} limit`).toEqual(
							formErrors(market, "limit", reference, limitPrice, side, target),
						);
						compared += 2;
					}
				}
			}
		}
		expect(compared).toBeGreaterThan(100);
	});
});

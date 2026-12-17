import { describe, expect, it } from "vitest";
import { getMarketMatchTier } from "@/lib/search/market-selector";
import type { MatchType } from "@/lib/search/types";

function tier(field: string, type: MatchType) {
	return getMarketMatchTier({ matches: [{ field, type, value: "", score: 1 }] });
}

describe("getMarketMatchTier", () => {
	it("puts the market itself first, then names that start with the query and full descriptions", () => {
		for (const field of ["baseCoin", "pairName", "name", "baseTokenName", "annotationDisplayName"]) {
			expect(tier(field, "exact"), field).toBe(0);
			expect(tier(field, "prefix"), field).toBe(1);
		}
		expect(tier("baseTokenFullName", "exact")).toBe(1);
		expect(tier("annotationKeywords", "exact")).toBe(1);
	});

	it("keeps quote-token, dex and partial hits in one group and typo guesses last", () => {
		expect(tier("quoteTokenName", "exact")).toBe(2);
		expect(tier("dex", "exact")).toBe(2);
		expect(tier("pairName", "suffix")).toBe(2);
		expect(tier("baseTokenFullName", "prefix")).toBe(2);
		expect(tier("baseCoin", "contains")).toBe(2);
		expect(tier("baseCoin", "fuzzy")).toBe(3);
		expect(getMarketMatchTier({ matches: [] })).toBe(3);
	});
});

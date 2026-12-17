import { describe, expect, it } from "vitest";
import { convertQuoteToSize } from "../rounding.ts";

describe("convertQuoteToSize", () => {
	it("divides by the price and floors to the size decimals", () => {
		expect(convertQuoteToSize("100", "30000", 5)).toBe("0.00333");
		expect(convertQuoteToSize("99.99", "3", 0)).toBe("33");
		expect(convertQuoteToSize("10", "0.0001", 2)).toBe("100000");
	});

	it("returns 0 for an amount or price that is not positive or not a number", () => {
		expect(convertQuoteToSize("0", "100", 2)).toBe("0");
		expect(convertQuoteToSize("100", "0", 2)).toBe("0");
		expect(convertQuoteToSize("abc", "100", 2)).toBe("0");
		expect(convertQuoteToSize("100", null, 2)).toBe("0");
	});
});

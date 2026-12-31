import { describe, expect, it } from "vitest";
import { isUnknownOrderResponse, ORDER_STATUSES, orderStatusGroup } from "../order-status.ts";

describe("an exchange order status", () => {
	it("only accepts an unambiguous no-record response", () => {
		const absent = { status: "unknownOid" };
		expect(isUnknownOrderResponse(absent)).toBe(true);
		for (const value of [
			null,
			undefined,
			"unknownOid",
			[],
			{},
			Object.create(absent),
			{ ...absent, order: null },
			{ ...absent, error: "retry" },
		]) {
			expect(isUnknownOrderResponse(value)).toBe(false);
		}
	});

	it("leaves triggered and unfamiliar statuses unresolved regardless of their suffix", () => {
		expect(new Set(ORDER_STATUSES).size).toBe(ORDER_STATUSES.length);
		for (const status of [null, "triggered", "newRejected", "newCanceled", "FILLED", "open "]) {
			expect(orderStatusGroup(status)).toBe("other");
		}
		for (const status of ORDER_STATUSES) {
			if (status !== "triggered") expect(orderStatusGroup(status)).not.toBe("other");
		}
	});
});

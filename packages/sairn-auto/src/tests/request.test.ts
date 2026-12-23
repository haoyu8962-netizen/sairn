import { describe, expect, it } from "vitest";
import { RefusedError } from "../refusal.ts";
import { digestOf, readOrderRequest } from "../request.ts";

const BUY = { requestId: "a", market: "spot:BTC/USDC", side: "buy", notional: "100" };

function refusedDetail(input: unknown): Readonly<Record<string, string>> | undefined {
	try {
		readOrderRequest(input);
	} catch (error) {
		if (error instanceof RefusedError && error.refusal.code === "INVALID_REQUEST") return error.refusal.detail;
		throw error;
	}
	return undefined;
}

describe("reading an order request", () => {
	it("writes decimals plainly", () => {
		expect(readOrderRequest({ ...BUY, notional: "1.0e2", limitPrice: "095000.10" })).toEqual({
			requestId: "a",
			market: "spot:BTC/USDC",
			side: "buy",
			amount: { unit: "notional", value: "100" },
			limitPrice: "95000.1",
		});
	});

	it.each([
		["request", undefined],
		["request", [BUY]],
		["requestId", { ...BUY, requestId: undefined }],
		["requestId", { ...BUY, requestId: "" }],
		["requestId", { ...BUY, requestId: "a b" }],
		["requestId", { ...BUY, requestId: "a\n" }],
		["requestId", { ...BUY, requestId: "-a" }],
		["requestId", { ...BUY, requestId: "a".repeat(65) }],
		["market", { ...BUY, market: 1 }],
		["market", { ...BUY, market: "x".repeat(65) }],
		["side", { ...BUY, side: "long" }],
		["size", { ...BUY, size: "1" }],
		["size", { ...BUY, notional: undefined }],
		["notional", { ...BUY, side: "sell" }],
		["notional", { ...BUY, notional: 100 }],
		["notional", { ...BUY, notional: "0" }],
		["notional", { ...BUY, notional: "-1" }],
		["notional", { ...BUY, notional: "1e999" }],
		["size", { ...BUY, notional: undefined, size: "Infinity" }],
		["limitPrice", { ...BUY, limitPrice: null }],
		["limitPrice", { ...BUY, limitPrice: "0" }],
		["reduceOnly", { ...BUY, reduceOnly: true }],
	])("refuses a wrong %s", (field, input) => {
		expect(refusedDetail(input)?.field).toBe(field);
	});

	it.each([
		["no-amount", { ...BUY, notional: undefined }],
		["no-amount", { ...BUY, side: "sell", notional: undefined }],
		["two-amounts", { ...BUY, size: "1" }],
		["sell-by-notional", { ...BUY, side: "sell" }],
		["sell-by-notional", { ...BUY, side: "sell", size: "1" }],
		[undefined, { ...BUY, notional: "0" }],
	])("says what is wrong with the amount: %s", (reason, input) => {
		expect(refusedDetail(input)?.reason).toBe(reason);
	});
});

describe("the digest of a request", () => {
	const digest = (change: object) => digestOf(readOrderRequest({ ...BUY, ...change }));

	it("is the same for the same order, however it is written", () => {
		expect(digest({ notional: "100.00", requestId: "b" })).toBe(digest({}));
	});

	it("differs in every other way", () => {
		const digests = [
			digest({}),
			digest({ notional: "101" }),
			digest({ market: "spot:ETH/USDC" }),
			digest({ limitPrice: "95000" }),
			digest({ notional: undefined, size: "100" }),
			digest({ notional: undefined, size: "100", side: "sell" }),
		];
		expect(new Set(digests).size).toBe(digests.length);
	});
});

import { describe, expect, it } from "vitest";
import type { FoundOrder, PlaceAnswer } from "../exchange-port.ts";
import type { SendingRecord } from "../journal/records.ts";
import { judgeAnswer, judgeLookup } from "../settlement.ts";

const BUY: SendingRecord = {
	requestId: "x",
	digest: "0".repeat(64),
	cloid: `0x53410200${"0".repeat(24)}`,
	attempt: 1,
	market: "spot:BTC/USDC",
	assetId: 11054,
	coin: "@1054",
	side: "buy",
	size: "0.001",
	limitPrice: "95950",
	notional: "95.95",
	mark: "95000",
	book: "95000",
	sentAt: 1,
	expiresAfter: 2,
};
const SELL: SendingRecord = { ...BUY, side: "sell", limitPrice: "92150" };

describe("the answer to a send", () => {
	const filled = (change: object): PlaceAnswer => ({
		kind: "filled",
		oid: 7,
		filledSize: "0.001",
		averagePrice: "95000",
		...change,
	});

	it("counts as executed when the fill can be true", () => {
		expect(judgeAnswer(BUY, filled({}))).toMatchObject({ type: "executed", data: { oid: 7, by: "response" } });
		expect(judgeAnswer(BUY, filled({ filledSize: "0.0001", averagePrice: "95950" })).type).toBe("executed");
		expect(judgeAnswer(SELL, filled({ averagePrice: "92150" })).type).toBe("executed");
	});

	it.each([
		["more than ordered", BUY, { filledSize: "0.0011" }],
		["nothing", BUY, { filledSize: "0" }],
		["a negative size", BUY, { filledSize: "-0.001" }],
		["not a number", BUY, { filledSize: "all" }],
		["no price", BUY, { averagePrice: "0" }],
		["a buy above its limit", BUY, { averagePrice: "95950.1" }],
		["a sell below its limit", SELL, { averagePrice: "92149.9" }],
		["no order ID", BUY, { oid: undefined }],
		["a negative order ID", BUY, { oid: -1 }],
	])("is unknown when it reports %s", (_, order, change) => {
		expect(judgeAnswer(order, filled(change))).toMatchObject({ type: "unknown", data: { reason: "impossible-fill" } });
	});

	it("is unknown when its kind is", () => {
		expect(judgeAnswer(BUY, { kind: "resting" } as unknown as PlaceAnswer).type).toBe("unknown");
	});

	it("shortens a long reason", () => {
		const { data } = judgeAnswer(BUY, { kind: "rejected", reason: "x".repeat(5_000) });
		expect("reason" in data && data.reason).toHaveLength(301);
	});
});

describe("a later lookup", () => {
	const found = (order: SendingRecord, change: Partial<FoundOrder>) =>
		judgeLookup(order, {
			kind: "found",
			order: {
				oid: 7,
				coin: order.coin,
				side: order.side,
				limitPrice: `${order.limitPrice}.0`,
				originalSize: `${order.size}0`,
				state: "filled",
				filledSize: "0.001",
				averagePrice: "95000",
				...change,
			},
		});

	it("settles final states", () => {
		expect(found(BUY, {})).toMatchObject({ type: "executed", data: { by: "lookup", filledSize: "0.001" } });
		expect(found(BUY, { state: "canceled", filledSize: "0.0004" })).toMatchObject({ type: "executed" });
		expect(found(BUY, { state: "canceled", filledSize: "0.0" })).toMatchObject({ type: "rejected" });
		expect(found(BUY, { state: "rejected", filledSize: null })).toMatchObject({ type: "rejected" });
		expect(found(BUY, { state: "rejected", filledSize: "0" })).toMatchObject({ type: "rejected" });
	});

	it("takes a fill of unknown size for a fill", () => {
		for (const state of ["filled", "canceled"] as const) {
			expect(found(BUY, { state, filledSize: null, averagePrice: "95000" })).toMatchObject({
				type: "executed",
				data: { filledSize: null, averagePrice: null },
			});
		}
		expect(found(BUY, { averagePrice: null })).toMatchObject({ data: { filledSize: "0.001", averagePrice: null } });
	});

	it("does not settle anything else", () => {
		expect(judgeLookup(BUY, { kind: "absent" })).toBe("absent");
		expect(found(BUY, { state: "open", filledSize: "0" })).toBe("not-final");
		expect(found(BUY, { state: "other" })).toBe("not-final");
		expect(found(BUY, { state: "rejected", filledSize: "0.001" })).toBe("contradiction");
		expect(found(BUY, { filledSize: "0.002" })).toBe("contradiction");
		expect(found(BUY, { filledSize: "0" })).toBe("contradiction");
	});

	it.each<Partial<FoundOrder>>([
		{ coin: "@1137" },
		{ side: "sell" },
		{ limitPrice: "95951" },
		{ limitPrice: "?" },
		{ originalSize: "0.002" },
		{ oid: Number.NaN },
	])("does not take another order for this one: %o", (change) => {
		expect(found(BUY, change)).toBe("contradiction");
	});
});

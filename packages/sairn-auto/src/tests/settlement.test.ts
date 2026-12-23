import { describe, expect, it } from "vitest";
import type { FoundOrder, OrderLookup, PlaceAnswer } from "../exchange-port.ts";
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
	sizeDecimals: 5,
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
		expect(judgeAnswer(BUY, filled({ filledSize: "0.00001", averagePrice: "95950" })).type).toBe("executed");
		expect(judgeAnswer(SELL, filled({ averagePrice: "92150" })).type).toBe("executed");
	});

	it.each([
		["more than ordered", BUY, { filledSize: "0.0011" }],
		["nothing", BUY, { filledSize: "0" }],
		["less than the market can trade", BUY, { filledSize: "0.000001" }],
		["more decimals than the market has", SELL, { filledSize: "0.000999" }],
		["a negative size", BUY, { filledSize: "-0.001" }],
		["not a number", BUY, { filledSize: "all" }],
		["no size", BUY, { filledSize: null }],
		["no price", BUY, { averagePrice: "0" }],
		["a buy above its limit", BUY, { averagePrice: "95950.1" }],
		["a sell below its limit", SELL, { averagePrice: "92149.9" }],
		["no order ID", BUY, { oid: undefined }],
		["a negative order ID", BUY, { oid: -1 }],
	])("is unknown when it reports %s", (_, order, change) => {
		expect(judgeAnswer(order, filled(change))).toMatchObject({ type: "unknown", data: { reason: "impossible-fill" } });
	});

	it.each([
		["a rejection with a fill", { kind: "rejected", reason: "", filledSize: "0.001" }],
		["a rejection with an order ID", { kind: "rejected", reason: "", oid: 7 }],
		["an order that was not sent but has a price", { kind: "not-sent", reason: "", averagePrice: "95000" }],
		["an order that was not sent but has a field nobody knows", { kind: "not-sent", reason: "", status: "resting" }],
		["a fill with a reason", { ...filled({}), reason: "Insufficient balance" }],
	])("is unknown when it contradicts itself: %s", (_, answer) => {
		expect(judgeAnswer(BUY, answer as PlaceAnswer)).toMatchObject({
			type: "unknown",
			data: { reason: "contradictory-answer" },
		});
	});

	it("is not contradicted by a field that says nothing", () => {
		const answer = { kind: "rejected", reason: "no", oid: null, filledSize: undefined };
		expect(judgeAnswer(BUY, answer as PlaceAnswer)).toMatchObject({ type: "rejected", data: { reason: "no" } });
	});

	it("is unknown when its kind is", () => {
		expect(judgeAnswer(BUY, { kind: "resting" } as unknown as PlaceAnswer).type).toBe("unknown");
	});

	it("is kept in plain notation, so that everything can calculate with it later", () => {
		expect(judgeAnswer(BUY, filled({ filledSize: " 1.0e-3 ", averagePrice: "095000.00\n" })).data).toMatchObject({
			filledSize: "0.001",
			averagePrice: "95000",
		});
	});

	it.each<[string, unknown, string]>([
		["long", "x".repeat(5_000), `${"x".repeat(300)}…`],
		["that redraws the screen", "a\u001b[2J\nb\u202ec\u2028d\u0007", "a [2J b c d "],
		["that is no text", { toString: null }, "unspecified"],
	])("makes one short line of a reason %s", (_, reason, line) => {
		const { data } = judgeAnswer(BUY, { kind: "rejected", reason: reason as string });
		expect("reason" in data && data.reason).toBe(line);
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
				averagePrice: null,
				...change,
			},
		});

	it("settles final states", () => {
		expect(found(BUY, {})).toMatchObject({ type: "executed", data: { by: "lookup", filledSize: "0.001" } });
		expect(found(BUY, { filledSize: "0.0010", averagePrice: "95000.0" })).toMatchObject({
			data: { filledSize: "0.001", averagePrice: "95000" },
		});
		expect(found(BUY, { state: "canceled", filledSize: "0.0004" })).toMatchObject({ type: "executed" });
		expect(found(BUY, { state: "canceled", filledSize: "0.0" })).toMatchObject({ type: "rejected" });
		expect(found(BUY, { state: "rejected", filledSize: null })).toMatchObject({ type: "rejected" });
		expect(found(BUY, { state: "rejected", filledSize: "0" })).toMatchObject({ type: "rejected" });
	});

	it("takes a filled order of unknown size for a fill", () => {
		expect(found(BUY, { filledSize: null })).toMatchObject({
			type: "executed",
			data: { filledSize: null, averagePrice: null },
		});
		expect(found(BUY, { filledSize: null, averagePrice: "95000.0" })).toMatchObject({
			type: "executed",
			data: { filledSize: null, averagePrice: "95000" },
		});
		expect(found(BUY, {})).toMatchObject({ data: { filledSize: "0.001", averagePrice: null } });
	});

	it("takes a filled order for as much as was filled: the exchange calls a partial fill filled too", () => {
		expect(found(BUY, { filledSize: "0.00040" })).toMatchObject({ type: "executed", data: { filledSize: "0.0004" } });
	});

	it.each<Partial<FoundOrder>>([
		{ state: "open", filledSize: "0" },
		{ state: "open", filledSize: "0.001", averagePrice: "95000" },
		{ state: "other", filledSize: null },
		{ state: "rejected", filledSize: "0.001" },
		{ state: "rejected", filledSize: null, averagePrice: "95000" },
		{ state: "rejected", filledSize: "0", averagePrice: "95000" },
		{ state: "canceled", filledSize: null },
		{ state: "canceled", filledSize: "0", averagePrice: "95000" },
		{ state: "canceled", filledSize: "?" },
		{ filledSize: "0.002" },
		{ filledSize: "0" },
		{ filledSize: "0.000001" },
		{ state: "canceled", filledSize: "0.000001" },
		{ averagePrice: "95950.1" },
		{ filledSize: null, averagePrice: "95950.1" },
		{ filledSize: null, averagePrice: "0" },
		{ filledSize: null, averagePrice: "?" },
	])("does not settle %o", (change) => {
		expect(found(BUY, change)).toBe("inconclusive");
	});

	it("does not take an answer it does not know for an answer", () => {
		expect(judgeLookup(BUY, { kind: "absent" })).toBe("absent");
		expect(judgeLookup(BUY, { status: "order" } as unknown as OrderLookup)).toBe("inconclusive");
		expect(judgeLookup(BUY, { kind: "absent", order: {} } as unknown as OrderLookup)).toBe("inconclusive");
	});

	it.each<Partial<FoundOrder>>([
		{ coin: "@1137" },
		{ side: "sell" },
		{ limitPrice: "95951" },
		{ limitPrice: "?" },
		{ originalSize: "0.002" },
		{ oid: Number.NaN },
	])("does not take another order for this one: %o", (change) => {
		expect(found(BUY, change)).toBe("inconclusive");
	});
});

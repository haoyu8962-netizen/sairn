import { describe, expect, it } from "vitest";
import type { FoundOrder } from "../exchange-port.ts";
import type { SendingRecord } from "../journal/records.ts";
import { judgeAnswer, judgeLookup, readLookup } from "../settlement.ts";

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
	const filled = (change: object) => ({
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
		["no price", BUY, { averagePrice: "0" }],
		["a buy above its limit", BUY, { averagePrice: "95950.1" }],
		["a sell below its limit", SELL, { averagePrice: "92149.9" }],
	])("is unknown when it reports %s", (_, order, change) => {
		expect(judgeAnswer(order, filled(change))).toMatchObject({ type: "unknown", data: { reason: "impossible-fill" } });
	});

	const FILL = { oid: 7, filledSize: "0.001", averagePrice: "95000" };

	it.each<[string, unknown]>([
		["a rejection with a fill", { kind: "rejected", reason: "", filledSize: "0.001" }],
		["a rejection with an order ID", { kind: "rejected", reason: "", oid: 7 }],
		["a rejection with a field that says nothing", { kind: "rejected", reason: "", oid: null }],
		["a rejection whose reason is a fill", { kind: "rejected", reason: FILL }],
		["a rejection without a reason", { kind: "rejected" }],
		["an order that was not sent but has a price", { kind: "not-sent", reason: "", averagePrice: "95000" }],
		["an order that was not sent but has a field nobody knows", { kind: "not-sent", reason: "", status: "resting" }],
		["an order that was not sent, with a list for a reason", { kind: "not-sent", reason: ["no connection"] }],
		["an order that was not sent, without a reason", { kind: "not-sent", reason: null }],
		["an unknown outcome with a number for a reason", { kind: "unknown", reason: 5 }],
		["a fill with a reason", { ...filled({}), reason: "Insufficient balance" }],
		["a fill without a size", filled({ filledSize: null })],
		["a fill with a number for a size", filled({ filledSize: 0.001 })],
		["a fill without a price", { kind: "filled", oid: 7, filledSize: "0.001" }],
		["a fill with a number for a price", filled({ averagePrice: 95_000 })],
		["a fill without an order ID", filled({ oid: undefined })],
		["a fill with a negative order ID", filled({ oid: -1 })],
		["a fill with half an order ID", filled({ oid: 7.5 })],
		["a fill with a text for an order ID", filled({ oid: "7" })],
		["a kind nobody knows", { kind: "resting", reason: "" }],
		["the name of something else", { kind: "toString", reason: "" }],
		["a kind in a list", { kind: ["rejected"], reason: "" }],
		[
			"a kind that cannot be read",
			{
				kind: {
					toString() {
						throw new Error("unreadable");
					},
				},
			},
		],
		["fields that are only inherited", Object.create({ kind: "rejected", reason: "" })],
		["nothing", null],
		["no answer", undefined],
		["a text", "rejected"],
	])("is unknown when it is not exactly one of the answers there are: %s", (_, answer) => {
		expect(judgeAnswer(BUY, answer)).toMatchObject({ type: "unknown", data: { reason: "unreadable-answer" } });
	});

	it("is what it says when it is one of them", () => {
		expect(judgeAnswer(BUY, { kind: "rejected", reason: "no" })).toMatchObject({ type: "rejected" });
		expect(judgeAnswer(BUY, { kind: "not-sent", reason: "no" })).toMatchObject({ type: "not-sent" });
		expect(judgeAnswer(BUY, { kind: "unknown", reason: "lost" })).toMatchObject({ data: { reason: "lost" } });
	});

	it("is kept in plain notation, so that everything can calculate with it later", () => {
		expect(judgeAnswer(BUY, filled({ filledSize: " 1.0e-3 ", averagePrice: "095000.00\n" })).data).toMatchObject({
			filledSize: "0.001",
			averagePrice: "95000",
		});
	});

	it.each<[string, string, string]>([
		["long", "x".repeat(5_000), `${"x".repeat(300)}…`],
		["that redraws the screen", "a\u001b[2J\nb\u202ec\u2028d\u0007", "a [2J b c d "],
	])("makes one short line of a reason %s", (_, reason, line) => {
		const { data } = judgeAnswer(BUY, { kind: "rejected", reason });
		expect("reason" in data && data.reason).toBe(line);
	});
});

describe("a later lookup", () => {
	const lookupOf = (order: SendingRecord, change: object) => ({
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
	const found = (order: SendingRecord, change: Partial<FoundOrder>) => judgeLookup(order, lookupOf(order, change));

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
		{ state: "canceled", filledSize: BUY.size },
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
		const fill = { oid: 7, filledSize: "0.001", averagePrice: "95000" };
		for (const answer of [
			null,
			undefined,
			"absent",
			{ status: "order" },
			{ kind: "absent", order: {} },
			{ kind: "absent", order: null },
			{ kind: "absent", ...fill },
			{ kind: "absent", status: "filled" },
			{ kind: "found" },
			{ kind: "found", order: null },
			{ kind: "found", order: undefined },
			{ kind: "found", order: fill },
		]) {
			expect(readLookup(answer)).toBeNull();
			expect(judgeLookup(BUY, answer)).toBe("inconclusive");
		}
	});

	it.each<Record<string, unknown>>([
		{ oid: "7" },
		{ oid: -1 },
		{ coin: 1054 },
		{ side: "Buy" },
		{ limitPrice: 95_950 },
		{ originalSize: 0.001 },
		{ state: "resting" },
		{ filledSize: 0.001 },
		{ filledSize: undefined },
		{ averagePrice: 95_000 },
		{ averagePrice: undefined },
		{ fee: "1" },
	])("does not take an order that is described like %o for one", (change) => {
		expect(readLookup(lookupOf(BUY, {}))).not.toBeNull();
		expect(readLookup(lookupOf(BUY, change))).toBeNull();
		expect(found(BUY, change as Partial<FoundOrder>)).toBe("inconclusive");
		const rejected = { state: "rejected", filledSize: "0", ...change } as Partial<FoundOrder>;
		expect(found(BUY, rejected)).toBe("inconclusive");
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

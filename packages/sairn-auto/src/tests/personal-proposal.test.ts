import Big from "big.js";
import { describe, expect, it } from "vitest";
import { minimumEntry, readProposal } from "../mcp/personal-proposal.ts";
import { readIntent } from "../personal/contract.ts";
import { solFixture } from "./personal-fixture.ts";

const market = "perp:SOL";
const snapshot = { market, sizeDecimals: 2, quote: { mark: "60.559", bid: "60.558", ask: "60.559" } };
const long = { market, minimumFor: "open_long" };
function entry(request: Record<string, unknown>, data: Record<string, unknown> = snapshot) {
	const proposal = readProposal(request);
	if (!proposal) throw new Error("proposal expected");
	return minimumEntry(proposal, data);
}

describe("agent proposed minimum perpetual entries", () => {
	it.each([
		{ action: "open_long", limitPrice: "60.861", stopLoss: "59.954" },
		{ action: "open_short", limitPrice: "60.256", stopLoss: "61.164" },
	])(
		"proposes a concrete $action and verifies the next smaller lot against the executor",
		async ({ action, limitPrice, stopLoss }) => {
			const draft = entry({ market, minimumFor: action, stopDistanceBps: 100 });
			expect(draft).toEqual({ market, action, size: "0.22", limitPrice, stopLoss });
			const f = solFixture();
			Object.assign(f, snapshot.quote);
			const intent = { ...draft, requestId: "sample" };
			expect(readIntent(intent)).toEqual(intent);
			expect((await f.send("preview_order", { ...intent, size: "0.21" })).data.code).toBe("STOP_MIN");
			expect((await f.send("preview_order", intent)).data.state).toBe("not_submitted");
			expect(f.submitted).toHaveLength(0);
		},
	);
	it("keeps explicit buy and sell bounds even if the default IOC would permit worse prices", () => {
		const buy = { ...long, stopDistanceBps: 100, limitPrice: "60.70" };
		const sell = { ...buy, minimumFor: "open_short", limitPrice: "60.50" };
		expect(entry(buy)).toMatchObject({ limitPrice: "60.7", size: "0.22" });
		expect(entry(sell)).toMatchObject({ limitPrice: "60.5", size: "0.22" });
		expect(() => entry({ ...buy, limitPrice: "60.558" })).toThrow(expect.objectContaining({ code: "NOT_MARKETABLE" }));
		expect(() => entry({ ...sell, limitPrice: "60.559" })).toThrow(expect.objectContaining({ code: "NOT_MARKETABLE" }));
		expect(() => entry({ ...sell, limitPrice: "60.5601" })).toThrow(expect.objectContaining({ code: "PRICE_TICK" }));
	});
	it("retains an explicit trigger and never moves it for a smaller amount", () => {
		expect(entry({ ...long, stopLoss: "59.091" })).toMatchObject({ size: "0.22", stopLoss: "59.091" });
		expect(entry({ ...long, stopLoss: "59.09" })).toMatchObject({ size: "0.23", stopLoss: "59.09" });
		expect(() => entry({ ...long, stopLoss: "59.0901" })).toThrow(expect.objectContaining({ code: "PRICE_TICK" }));
		expect(() => entry({ ...long, stopLoss: "60.559" })).toThrow(expect.objectContaining({ code: "TRIGGER_SIDE" }));
		expect(() => entry({ ...long, stopLoss: "60.558" })).toThrow(expect.objectContaining({ code: "STOP_DISTANCE" }));
		expect(() => entry({ ...long, stopDistanceBps: 2000 })).toThrow(expect.objectContaining({ code: "STOP_DISTANCE" }));
	});
	it("increments an exact lot only when needed and rounds the stop toward the mark on each side", () => {
		for (const [name, decimals, mark, bid, ask] of [
			["perp:BTC", 5, "100000", "99999", "100000"],
			["perp:ETH", 4, "3001.2", "3001.1", "3001.3"],
			["perp:SOL", 2, "60.559", "60.558", "60.559"],
			["perp:HYPE", 2, "0.8922", "0.8921", "0.8923"],
			["perp:SOL", 0, "10.003", "10.002", "10.004"],
		] as const) {
			for (const minimumFor of ["open_long", "open_short"]) {
				const book = { market: name, sizeDecimals: decimals, quote: { mark, bid, ask } };
				const p = entry({ market: name, minimumFor, stopDistanceBps: 75 }, book);
				const size = Big(p.size);
				const prior = size.minus(Big(10).pow(-decimals));
				expect(size.times(p.stopLoss).gte(13) && size.times(p.limitPrice).gte(10)).toBe(true);
				expect(prior.times(p.stopLoss).lt(13) || prior.times(p.limitPrice).lt(10)).toBe(true);
				expect(Big(p.stopLoss).minus(mark).abs().lte(Big(mark).times("0.0075"))).toBe(true);
			}
		}
		const exact = { market, sizeDecimals: 2, quote: { mark: "51", bid: "50.99", ask: "51" } };
		expect(entry({ ...long, stopLoss: "50" }, exact).size).toBe("0.26");
	});
	it("does not infer a missing direction, amount or stop, or take instructions from a quote", () => {
		expect(readProposal({ market })).toBeUndefined();
		for (const invalid of [
			long,
			{ ...long, stopLoss: "0" },
			{ market, stopDistanceBps: 100 },
			{ market, limitPrice: "60.6" },
			{ ...long, stopLoss: "59", limitPrice: "0" },
			{ ...long, stopDistanceBps: 1, stopLoss: "55" },
			{ ...long, minimumFor: "sell_spot", stopDistanceBps: 10 },
			{ ...long, market: "spot:SOL/USDC", stopLoss: "50" },
			{ ...long, stopLoss: "50", size: "1" },
			...[0, 2001, 0.5, NaN, "100", null].map((stopDistanceBps) => ({ ...long, stopDistanceBps })),
		])
			expect(() => readProposal(invalid)).toThrow();
		for (const invalid of [
			{ market: "perp:ETH" },
			{ sizeDecimals: 7 },
			{ sizeDecimals: -1 },
			{ quote: null },
			{ quote: { ...snapshot.quote, ask: "1" } },
			{ quote: { ...snapshot.quote, mark: "1e5" } },
			{ quote: { ...snapshot.quote, mark: "0" } },
			{ quote: { ...snapshot.quote, ask: "63" } },
		])
			expect(() => entry({ ...long, stopDistanceBps: 100 }, { ...snapshot, ...invalid })).toThrow();
		const concrete = entry({ ...long, stopDistanceBps: 100 });
		expect(() => readIntent({ ...concrete, requestId: "check", stopDistanceBps: 100 })).toThrow();
		expect(() => readIntent({ market, action: "open_long", size: concrete.size, requestId: "check" })).toThrow(
			expect.objectContaining({ code: "STOP_REQUIRED" }),
		);
	});
});

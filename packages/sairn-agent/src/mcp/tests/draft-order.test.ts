import { buildMarketDirectory } from "@sairn/hl-core/market-ids";
import { decodeOrderFragment, matchDraftMarket, ORDER_LINK_PATH } from "@sairn/hl-core/order-link";
import { getFrontendMarketOrderPrice } from "@sairn/hl-core/rounding";
import { describe, expect, test } from "vitest";
import {
	ACCOUNT,
	APP_ORIGIN,
	callError,
	callOk,
	connect,
	NOW,
	PRICES_EXPIRE_MS,
	perpContext,
	perpSnapshot,
	spotSnapshot,
} from "./harness.ts";

function directory() {
	const [perpMeta] = perpSnapshot() as unknown as [Parameters<typeof buildMarketDirectory>[1]];
	const [spotMeta] = spotSnapshot() as unknown as [Parameters<typeof buildMarketDirectory>[2]];
	return buildMarketDirectory("mainnet", perpMeta, spotMeta);
}

function readLink(confirmUrl: string) {
	const url = new URL(confirmUrl);
	expect(url.origin).toBe(APP_ORIGIN);
	expect(url.pathname).toBe(ORDER_LINK_PATH);
	expect(url.search).toBe("");
	const decoded = decodeOrderFragment(url.hash, { now: NOW });
	if (!decoded.ok) throw new Error(`link does not decode: ${decoded.code}`);
	return decoded.draft;
}

describe("draft_order", () => {
	test("a perp limit draft links to exactly the market, side, amount and price asked for", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "limit",
			size: "0.01",
			limitPrice: "94000",
			takeProfitPrice: "99000",
			stopLossPrice: "90000",
			account: ACCOUNT.toUpperCase().replace("0X", "0x"),
		});
		expect(structured).toMatchObject({
			status: "not_submitted",
			market: "perp:BTC",
			kind: "perp",
			assetId: 0,
			side: "buy",
			type: "limit",
			timeInForce: "gtc",
			size: "0.01",
			limitPrice: "94000",
			account: "0x1111...1111",
		});
		expect(String(structured?.summary)).toContain("not submitted");
		const draft = readLink(String(structured?.confirmUrl));
		expect(draft).toMatchObject({
			network: "mainnet",
			account: ACCOUNT,
			market: "perp:BTC",
			assetId: 0,
			side: "buy",
			type: "limit",
			tif: "Gtc",
			size: "0.01",
			limitPrice: "94000",
			takeProfit: "99000",
			stopLoss: "90000",
			reduceOnly: false,
			id: structured?.draftId,
		});
		expect(draft.expiresAt).toBe(Math.floor(NOW / 1000) + 600);
		expect(structured?.expiresAt).toBe(new Date((Math.floor(NOW / 1000) + 600) * 1000).toISOString());
		expect(matchDraftMarket(directory(), draft)?.id).toBe("perp:BTC");
		expect(structured?.estimate).toMatchObject({
			isEstimate: true,
			referenceMark: "95000",
			referenceMid: "95001",
			size: "0.01",
			notionalUsdc: "940",
			worstPrice: "94000",
			feeUsdc: "0.423",
		});
		await session.close();
	});

	test("a market draft by notional carries no price or time in force, and estimates the worst price", async () => {
		const session = await connect();
		const { structured } = await callOk(session, "draft_order", {
			market: "spot:BTC/USDC",
			side: "sell",
			type: "market",
			notional: "100",
			timeInForce: "alo",
		});
		const draft = readLink(String(structured?.confirmUrl));
		expect(draft).toMatchObject({
			market: "spot:BTC/USDC",
			assetId: 10142,
			side: "sell",
			type: "market",
			notional: "100",
		});
		expect(draft.limitPrice).toBeUndefined();
		expect(draft.tif).toBeUndefined();
		expect(draft.account).toBeUndefined();
		expect(structured).toMatchObject({ account: null, timeInForce: null, size: null, notional: "100" });
		expect(structured?.estimate).toMatchObject({ referenceMark: "95100", referenceMid: "95101", worstPrice: "92724" });
		const warnings = structured?.warnings as string[];
		expect(warnings.some((warning) => warning.includes("timeInForce was ignored"))).toBe(true);
		expect(warnings.some((warning) => warning.includes("No account was given"))).toBe(true);
		await session.close();
	});

	test("a market draft never presents its default-slippage price as the bound the page applies", async () => {
		const session = await connect();
		const args = { market: "perp:BTC", side: "buy", type: "market", size: "0.001" };
		const { structured } = await callOk(session, "draft_order", args);
		const estimate = structured?.estimate as { worstPrice: string; worstPriceBasis: string };
		const pageBound = (slippageBps: string) =>
			getFrontendMarketOrderPrice({ assetId: 0, side: "buy", szDecimals: 5, markPx: "95001", slippageBps });
		expect(estimate.worstPrice).toBe(pageBound("250"));
		expect(Number(pageBound("500"))).toBeGreaterThan(Number(estimate.worstPrice));
		expect(estimate.worstPriceBasis).toContain("default 2.5% slippage");
		expect(estimate.worstPriceBasis).toContain("The user's own slippage setting may differ");
		expect(String(structured?.summary)).toContain(
			`estimated worst price ${estimate.worstPrice} at Sairn's default 2.5% slippage`,
		);
		const warning = (structured?.warnings as string[]).find((line) => line.includes(estimate.worstPrice));
		expect(warning).toContain("The user's own slippage setting may allow a worse one");
		const limit = await callOk(session, "draft_order", { ...args, type: "limit", limitPrice: "94000" });
		expect(limit.structured?.estimate).toMatchObject({ worstPrice: "94000", worstPriceBasis: "The limit price." });
		await session.close();
	});

	test("every draft gets a new ID", async () => {
		let next = 0;
		const session = await connect({ handler: { randomBytes: (length) => new Uint8Array(length).fill(next++) } });
		const args = { market: "perp:ETH", side: "buy", type: "market", size: "0.01" };
		const first = await callOk(session, "draft_order", args);
		const second = await callOk(session, "draft_order", args);
		expect(first.structured?.draftId).not.toBe(second.structured?.draftId);
		expect(String(first.structured?.draftId)).toMatch(/^0x53410100[0-9a-f]{24}$/);
		await session.close();
	});

	test("a price off the tick is refused with a valid example and no link", async () => {
		const session = await connect();
		const error = await callError(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "limit",
			size: "0.01",
			limitPrice: "94000.5",
		});
		expect(error.code).toBe("INVALID_ARGUMENT");
		expect(error.message).toContain("94000");
		expect(error.issues).toEqual([expect.objectContaining({ issue: "price-off-tick", example: "94000" })]);
		expect(JSON.stringify(error)).not.toContain(ORDER_LINK_PATH);
		await session.close();
	});

	test.each([
		["buy", "96000", "95950"],
		["sell", "94000", "94050"],
	])("a %s limit beyond 1%% on the losing side is PRICE_DEVIATION with the bound", async (side, limitPrice, bound) => {
		const session = await connect();
		const error = await callError(session, "draft_order", {
			market: "perp:BTC",
			side,
			type: "limit",
			size: "0.01",
			limitPrice,
		});
		expect(error.code).toBe("PRICE_DEVIATION");
		expect(error.message).toContain(bound);
		await session.close();
	});

	test("a limit on the winning side passes, and the 3% exit bound applies to reduce-only", async () => {
		const session = await connect();
		await callOk(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "limit",
			size: "0.01",
			limitPrice: "80000",
		});
		await callOk(session, "draft_order", {
			market: "perp:BTC",
			side: "sell",
			type: "limit",
			size: "0.01",
			limitPrice: "93000",
			reduceOnly: true,
		});
		await session.close();
	});

	test("below 10 USDC is MIN_NOTIONAL, also for reduce-only", async () => {
		const session = await connect();
		expect(
			(await callError(session, "draft_order", { market: "perp:ETH", side: "buy", type: "market", size: "0.002" }))
				.code,
		).toBe("MIN_NOTIONAL");
		expect(
			(
				await callError(session, "draft_order", {
					market: "perp:ETH",
					side: "sell",
					type: "market",
					notional: "5",
					reduceOnly: true,
				})
			).code,
		).toBe("MIN_NOTIONAL");
		await session.close();
	});

	test("a market outside the draft list is MARKET_NOT_ALLOWED and is never swapped for another", async () => {
		const session = await connect();
		const error = await callError(session, "draft_order", {
			market: "spot:PURR/USDC",
			side: "buy",
			type: "market",
			notional: "20",
		});
		expect(error.code).toBe("MARKET_NOT_ALLOWED");
		expect(error.next).toContain("Do not switch");
		await session.close();
	});

	test("a bare name is AMBIGUOUS_MARKET with both candidates, an unknown one MARKET_NOT_FOUND", async () => {
		const session = await connect();
		const ambiguous = await callError(session, "draft_order", {
			market: "BTC",
			side: "buy",
			type: "market",
			size: "0.01",
		});
		expect(ambiguous.code).toBe("AMBIGUOUS_MARKET");
		expect((ambiguous.candidates as { market: string }[]).map((candidate) => candidate.market).sort()).toEqual([
			"perp:BTC",
			"spot:BTC/USDC",
		]);
		const missing = await callError(session, "draft_order", {
			market: "perp:NOPE",
			side: "buy",
			type: "market",
			size: "1",
		});
		expect(missing.code).toBe("MARKET_NOT_FOUND");
		const delisted = await callError(session, "draft_order", {
			market: "perp:OLD",
			side: "buy",
			type: "market",
			size: "100",
		});
		expect(delisted.code).toBe("MARKET_NOT_FOUND");
		await session.close();
	});

	test("size and notional together, neither, or a limit price on a market order are INVALID_ARGUMENT", async () => {
		const session = await connect();
		const base = { market: "perp:BTC", side: "buy" };
		const cases = [
			{ ...base, type: "market", size: "0.01", notional: "100" },
			{ ...base, type: "market" },
			{ ...base, type: "market", size: "0.01", limitPrice: "95000" },
			{ ...base, type: "limit", size: "0.01" },
			{ ...base, type: "market", size: "1e-3" },
			{ ...base, type: "market", size: "-1" },
			{ ...base, type: "market", size: "0.000001" },
			{ ...base, side: "long", type: "market", size: "0.01" },
		];
		for (const args of cases) expect((await callError(session, "draft_order", args)).code).toBe("INVALID_ARGUMENT");
		expect(session.info.count("metaAndAssetCtxs")).toBeLessThanOrEqual(2);
		await session.close();
	});

	test("take-profit on the wrong side, or on spot, is refused", async () => {
		const session = await connect();
		const wrongSide = await callError(session, "draft_order", {
			market: "perp:BTC",
			side: "sell",
			type: "market",
			size: "0.01",
			takeProfitPrice: "99000",
		});
		expect(wrongSide.code).toBe("INVALID_ARGUMENT");
		expect(wrongSide.issues).toEqual([expect.objectContaining({ issue: "tpsl-wrong-side", field: "takeProfit" })]);
		const spot = await callError(session, "draft_order", {
			market: "spot:BTC/USDC",
			side: "buy",
			type: "market",
			size: "0.001",
			stopLossPrice: "90000",
		});
		expect(spot.code).toBe("INVALID_ARGUMENT");
		await session.close();
	});

	test("a mark price of zero is UPSTREAM_INVALID, never a draft priced at zero", async () => {
		const session = await connect({
			routes: { metaAndAssetCtxs: () => perpSnapshot({ BTC: perpContext({ markPx: "0", midPx: null }) }) },
		});
		const error = await callError(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "market",
			size: "0.01",
		});
		expect(error.code).toBe("UPSTREAM_INVALID");
		expect(JSON.stringify(error)).not.toContain(ORDER_LINK_PATH);
		await session.close();
	});

	test("the reference prices are fetched for the draft, not taken from a minute-old market list", async () => {
		let mark = "95000";
		const session = await connect({
			routes: { metaAndAssetCtxs: () => perpSnapshot({ BTC: perpContext({ markPx: mark, midPx: mark }) }) },
		});
		await callOk(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "limit",
			size: "0.01",
			limitPrice: "95500",
		});
		mark = "90000";
		session.clock.now += PRICES_EXPIRE_MS;
		expect(
			(
				await callError(session, "draft_order", {
					market: "perp:BTC",
					side: "buy",
					type: "limit",
					size: "0.01",
					limitPrice: "95500",
				})
			).code,
		).toBe("PRICE_DEVIATION");
		await session.close();
	});

	test("a broken random source is INTERNAL_ERROR without internal details or a link", async () => {
		const session = await connect({ handler: { randomBytes: () => new Uint8Array(3) } });
		const error = await callError(session, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "market",
			size: "0.01",
		});
		expect(error.code).toBe("INTERNAL_ERROR");
		expect(JSON.stringify(error)).not.toMatch(/random bytes|RangeError|agents\/order/);
		await session.close();
	});
});

describe("draft price bases", () => {
	test("explains an extreme mark/mid spread without changing the link or reading depth", async () => {
		const session = await connect({
			routes: { spotMetaAndAssetCtxs: () => spotSnapshot({ "@142": { markPx: "130000", midPx: "73500" } }) },
		});
		const args = { market: "spot:BTC/USDC", side: "buy", type: "market", notional: "100" };
		const { structured } = await callOk(session, "draft_order", args);
		expect(readLink(String(structured?.confirmUrl))).toMatchObject(args);
		expect(structured?.estimate).toMatchObject({
			conversionPrice: "130000",
			conversionPriceBasis: "mark",
			averagePrice: "73500",
			averagePriceBasis: "mid",
			size: "0.00076",
			notionalUsdc: "55.86",
			worstPrice: "75337",
		});
		const summary = String(structured?.summary);
		for (const phrase of ["100 USDC", "mark price 130000", "0.00076", "mid price 73500", "55.86 USDC"])
			expect(summary).toContain(phrase);
		const warnings = (structured?.warnings as string[]).join(" ");
		expect(warnings).toContain("may not fill");
		expect(warnings).toContain("one device");
		expect(warnings).toContain("Order Value uses the mark price");
		expect(warnings).not.toContain("differ slightly");
		expect(session.info.requests.map(({ body }) => body.type).sort()).toEqual([
			"metaAndAssetCtxs",
			"spotMetaAndAssetCtxs",
		]);
		await session.close();
	});

	test("warns that a USDC market amount can be exceeded when the mid is above the mark", async () => {
		const session = await connect({
			routes: { spotMetaAndAssetCtxs: () => spotSnapshot({ "@107": { markPx: "30", midPx: "33" } }) },
		});
		const args = { market: "spot:HYPE/USDC", side: "buy", type: "market", notional: "100" };
		const { structured } = await callOk(session, "draft_order", args);
		expect(structured?.estimate).toMatchObject({ size: "3.33", notionalUsdc: "109.89" });
		expect((structured?.warnings as string[]).join(" ")).toContain("may exceed the USDC amount");
		expect(readLink(String(structured?.confirmUrl))).toMatchObject(args);
		await session.close();
	});

	test("distinguishes limit conversion, explicit size and missing mid", async () => {
		const session = await connect({
			routes: { metaAndAssetCtxs: () => perpSnapshot({ BTC: perpContext({ midPx: null }) }) },
		});
		const args = { market: "perp:BTC", side: "sell", type: "market", size: "0.001" };
		const { structured } = await callOk(session, "draft_order", args);
		expect(structured?.estimate).toMatchObject({
			conversionPrice: null,
			conversionPriceBasis: null,
			averagePriceBasis: "mark",
			averagePrice: "95000",
		});
		expect(String(structured?.summary)).not.toContain("rounded down");
		expect((structured?.warnings as string[]).join(" ")).not.toContain("mid price");
		await session.close();
		const priced = await connect();
		const limit = await callOk(priced, "draft_order", {
			market: "perp:BTC",
			side: "buy",
			type: "limit",
			notional: "100",
			limitPrice: "94000",
		});
		expect(limit.structured?.estimate).toMatchObject({
			conversionPrice: "94000",
			conversionPriceBasis: "limit",
			averagePriceBasis: "limit",
			averagePrice: "94000",
		});
		expect((limit.structured?.warnings as string[]).join(" ")).toContain("one device");
		await priced.close();
	});
});

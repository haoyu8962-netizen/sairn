import { describe, expect, it } from "vitest";
import * as limits from "../limits.ts";

const { hardLimits, readLimits } = limits;

describe("hard limits", () => {
	it("are the operator's decisions, written out here so that changing one takes two edits", () => {
		const values = Object.fromEntries(Object.entries(limits).filter(([, value]) => typeof value !== "function"));
		expect(values).toEqual({
			HARD_MAX_ORDER_USD: "1000",
			HARD_MAX_DAILY_BUY_USD: "3000",
			HARD_MAX_DAILY_BUY_ORDERS: 50,
			HARD_MAX_DAILY_BUY_SENDS: 200,
			MIN_BUY_USD: "12",
			MIN_SELL_USD: "10",
			BUY_PRICE_BAND: "0.01",
			SELL_PRICE_BAND: "0.03",
			USAGE_WINDOW_MS: 86_400_000,
			MIN_BUY_INTERVAL_MS: 5_000,
			MIN_REQUEST_BUDGET: 1_000,
			SNAPSHOT_MAX_AGE_MS: 5_000,
			PREPARATION_MAX_AGE_MS: 20_000,
			CLOCK_SAMPLE_MAX_AGE_MS: 60_000,
			CLOCK_SAMPLE_MAX_ROUND_TRIP_MS: 2_000,
			CLOCK_MAX_DIVERGENCE_MS: 1_000,
			ACTION_LIFETIME_MS: 15_000,
			ACTION_MIN_REMAINING_MS: 5_000,
			ACTION_SETTLE_MARGIN_MS: 5_000,
			SEND_TIMEOUT_MS: 20_000,
			SETTLE_TIMEOUT_MS: 2_000,
			READ_TIMEOUT_MS: 5_000,
			NO_BUY_BEFORE_EXPIRY_MS: 86_400_000,
		});
	});

	it("list the four spot markets on both networks", () => {
		const markets = ["spot:BTC/USDC", "spot:ETH/USDC", "spot:SOL/USDC", "spot:HYPE/USDC"];
		expect(hardLimits("mainnet").markets).toEqual(markets);
		expect(hardLimits("testnet").markets).toEqual(markets);
	});
});

describe("local settings", () => {
	it("are the hard limits without a file or with an empty one", () => {
		expect(readLimits("testnet", null)).toEqual(hardLimits("testnet"));
		expect(readLimits("testnet", "{}")).toEqual(hardLimits("testnet"));
	});

	it("can lower every limit, down to nothing", () => {
		const text = JSON.stringify({
			maxOrderUsd: "50.50",
			maxDailyBuyUsd: "1e2",
			maxDailyBuyOrders: 0,
			maxDailyBuySends: 200,
			markets: ["spot:ETH/USDC"],
		});
		expect(readLimits("testnet", text)).toEqual({
			maxOrderUsd: "50.5",
			maxDailyBuyUsd: "100",
			maxDailyBuyOrders: 0,
			maxDailyBuySends: 200,
			markets: ["spot:ETH/USDC"],
		});
		expect(readLimits("testnet", '{"markets":[]}').markets).toEqual([]);
	});

	it.each([
		["", "not-json"],
		["[]", "not-an-object"],
		["null", "not-an-object"],
		['{"maxOrderUSD":"5"}', "unknown-key: maxOrderUSD"],
		['{"maxOrderUsd":5}', "invalid-value: maxOrderUsd"],
		['{"maxOrderUsd":"0"}', "invalid-value: maxOrderUsd"],
		['{"maxOrderUsd":"-5"}', "invalid-value: maxOrderUsd"],
		['{"maxOrderUsd":"99.995"}', "invalid-value: maxOrderUsd"],
		['{"maxOrderUsd":"20","maxDailyBuyUsd":"100","maxOrderUsd":"1000"}', "repeated-key"],
		['{"markets":[],"markets" : ["spot:ETH/USDC"]}', "repeated-key"],
		['{"maxOrderUsd":"1000.01"}', "above-hard-limit: maxOrderUsd"],
		['{"maxDailyBuyUsd":"3000.01"}', "above-hard-limit: maxDailyBuyUsd"],
		['{"maxDailyBuyOrders":51}', "above-hard-limit: maxDailyBuyOrders"],
		['{"maxDailyBuyOrders":1.5}', "invalid-value: maxDailyBuyOrders"],
		['{"maxDailyBuySends":-1}', "invalid-value: maxDailyBuySends"],
		['{"markets":"spot:BTC/USDC"}', "invalid-value: markets"],
		['{"markets":["spot:PURR/USDC"]}', "above-hard-limit: markets"],
	])("refuses %s", (text, message) => {
		expect(() => readLimits("testnet", text)).toThrow(message);
	});
});

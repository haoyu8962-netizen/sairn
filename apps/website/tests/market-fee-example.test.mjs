// The market page fee example (work package D deliverable 4, plan R8): a 1,000 US dollar order at the base tier,
// taker and maker, item by item. Checked twice: against a table computed by hand, and against an independent
// recomputation with exact fractions of BigInt (no Big.js, no shared helper), over growth mode on and off, several
// deployer fee scales, the main dex, and builder fees of 0, 10 and 25 tenths of a basis point. A TWAP order pays no
// builder fee and has no maker price: the terminal estimates it at the taker rate (order-fee-quote.ts), so the example
// and every dictionary give the taker protocol fee only.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALE_CODES } from "../src/i18n/locales.ts";
import { placeholders } from "../src/i18n/ui.ts";
import { marketsDictionary } from "../src/lib/markets/dictionary.ts";
import {
	builderRateFromTenths,
	computeFeeExample,
	FEE_EXAMPLE_NOTIONAL_USD,
	formatFactor,
	formatRatePercent,
	formatUsd,
} from "../src/lib/markets/fee-example.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TERMINAL_BUILDER_TENTHS = Number(
	/\bf:\s*(\d+)\s*,/.exec(readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/config/hyperliquid.ts"), "utf8"))?.[1],
);

// Computed by hand: 1000 × base rate (0.045% taker, 0.015% maker) × growth (0.1 when on) × deployer multiplier
// (1 + s below 1, else 2s; 1 without a scale or on the main dex), plus 1000 × builder rate.
const HAND_TABLE = [
	{
		name: "main dex",
		market: { hip3: false, growthMode: false, deployerFeeScale: null },
		taker: { rate: "0.00045", fee: "0.45", total: "0.55" },
		maker: { rate: "0.00015", fee: "0.15", total: "0.25" },
		factors: ["1", "1"],
	},
	{
		name: "main dex ignores a growth flag",
		market: { hip3: false, growthMode: true, deployerFeeScale: "1.0" },
		taker: { rate: "0.00045", fee: "0.45", total: "0.55" },
		maker: { rate: "0.00015", fee: "0.15", total: "0.25" },
		factors: ["1", "1"],
	},
	{
		name: "HIP-3, growth mode on, scale 1.0",
		market: { hip3: true, growthMode: true, deployerFeeScale: "1.0" },
		taker: { rate: "0.00009", fee: "0.09", total: "0.19" },
		maker: { rate: "0.00003", fee: "0.03", total: "0.13" },
		factors: ["0.1", "2"],
	},
	{
		name: "HIP-3, growth mode off, scale 1.0",
		market: { hip3: true, growthMode: false, deployerFeeScale: "1.0" },
		taker: { rate: "0.0009", fee: "0.9", total: "1" },
		maker: { rate: "0.0003", fee: "0.3", total: "0.4" },
		factors: ["1", "2"],
	},
	{
		name: "HIP-3, growth mode off, scale 0.5",
		market: { hip3: true, growthMode: false, deployerFeeScale: "0.5" },
		taker: { rate: "0.000675", fee: "0.675", total: "0.775" },
		maker: { rate: "0.000225", fee: "0.225", total: "0.325" },
		factors: ["1", "1.5"],
	},
	{
		name: "HIP-3, growth mode on, scale 0.25",
		market: { hip3: true, growthMode: true, deployerFeeScale: "0.25" },
		taker: { rate: "0.00005625", fee: "0.05625", total: "0.15625" },
		maker: { rate: "0.00001875", fee: "0.01875", total: "0.11875" },
		factors: ["0.1", "1.25"],
	},
	{
		name: "HIP-3, growth mode on, no scale",
		market: { hip3: true, growthMode: true, deployerFeeScale: null },
		taker: { rate: "0.000045", fee: "0.045", total: "0.145" },
		maker: { rate: "0.000015", fee: "0.015", total: "0.115" },
		factors: ["0.1", "1"],
	},
	{
		name: "HIP-3, growth mode off, scale 2",
		market: { hip3: true, growthMode: false, deployerFeeScale: "2" },
		taker: { rate: "0.0018", fee: "1.8", total: "1.9" },
		maker: { rate: "0.0006", fee: "0.6", total: "0.7" },
		factors: ["1", "4"],
	},
	{
		name: "HIP-3, negative scale counts as none",
		market: { hip3: true, growthMode: false, deployerFeeScale: "-1" },
		taker: { rate: "0.00045", fee: "0.45", total: "0.55" },
		maker: { rate: "0.00015", fee: "0.15", total: "0.25" },
		factors: ["1", "1"],
	},
];

test("the builder fee is the terminal's, 10 tenths of a basis point, and the table above assumes it", () => {
	assert.equal(TERMINAL_BUILDER_TENTHS, 10);
	assert.equal(builderRateFromTenths(TERMINAL_BUILDER_TENTHS).toFixed(), "0.0001");
	assert.equal(FEE_EXAMPLE_NOTIONAL_USD, "1000");
});

test("the terminal estimates a TWAP order at the taker rate, which the example follows", () => {
	const quote = readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/domain/trade/order-fee-quote.ts"), "utf8");
	assert.match(quote, /const canBePostOnly = input\.orderType === "limit" \|\| input\.orderType === "scale";/);
	assert.match(quote, /return canBePostOnly && input\.tif === "Alo" \? input\.makerRate : input\.takerRate;/);
});

test("every row of the hand-computed table, taker and maker; the TWAP line is the taker protocol fee only", () => {
	for (const row of HAND_TABLE) {
		const example = computeFeeExample(row.market);
		const [taker, maker] = example.rows;
		assert.equal(example.tier, "base");
		assert.equal(example.notionalUsd, "1000");
		for (const [actual, expected, side] of [
			[taker, row.taker, "taker"],
			[maker, row.maker, "maker"],
		]) {
			const where = `${row.name}, ${side}`;
			assert.equal(actual.side, side, where);
			assert.equal(actual.protocolRate, expected.rate, `${where}: protocol rate`);
			assert.equal(actual.protocolFee, expected.fee, `${where}: protocol fee`);
			assert.equal(actual.builderFee, "0.1", `${where}: builder fee`);
			assert.equal(actual.totalFee, expected.total, `${where}: total`);
			assert.equal("twapTotalFee" in actual, false, `${where}: no TWAP figure per side`);
			assert.deepEqual([actual.growthModeFactor, actual.deployerFactor], row.factors, `${where}: factors`);
		}
		assert.deepEqual(example.twap, { side: "taker", protocolFee: row.taker.fee, builderFee: "0" }, `${row.name}: TWAP`);
	}
});

test("every dictionary's TWAP sentence names the taker figure only, with no maker figure", () => {
	for (const locale of LOCALE_CODES) {
		const dictionary = marketsDictionary(locale);
		const twap = dictionary["fees.twap"];
		assert.deepEqual(placeholders(twap), ["taker"], locale);
		assert.equal(twap.includes(dictionary["fees.maker"]), false, `${locale}: ${twap}`);
		assert.doesNotMatch(twap, /maker/i, locale);
	}
});

test("a builder fee of 0 or 25 tenths of a basis point changes the builder line and the totals only", () => {
	const market = { hip3: true, growthMode: true, deployerFeeScale: "1.0" };
	const none = computeFeeExample(market, { builderFeeTenthsBps: 0 });
	assert.deepEqual(none.rows.map((row) => [row.builderFee, row.totalFee]), [
		["0", "0.09"],
		["0", "0.03"],
	]);
	assert.equal(none.twap.protocolFee, "0.09");
	const higher = computeFeeExample(market, { builderFeeTenthsBps: 25 });
	assert.deepEqual(higher.rows.map((row) => [row.builderRate, row.builderFee, row.totalFee]), [
		["0.00025", "0.25", "0.34"],
		["0.00025", "0.25", "0.28"],
	]);
	assert.deepEqual(higher.twap, { side: "taker", protocolFee: "0.09", builderFee: "0" }, "the builder fee never reaches TWAP");
	assert.equal(computeFeeExample(market, { builderFeeTenthsBps: -5 }).rows[0].builderFee, "0", "a negative builder fee counts as none");
	assert.throws(() => computeFeeExample(market, { notionalUsd: "0" }), /positive notional/);
});

// An independent recomputation: decimals as exact fractions of BigInt, written without the module under test.
function fraction(decimal) {
	const [whole, part = ""] = decimal.split(".");
	const denominator = 10n ** BigInt(part.length);
	return { n: BigInt(whole + part), d: denominator };
}
const times = (a, b) => ({ n: a.n * b.n, d: a.d * b.d });
const plus = (a, b) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
function deployerMultiplier(scale) {
	if (scale === null || !/^\d+(?:\.\d+)?$/.test(scale)) return { n: 1n, d: 1n };
	const s = fraction(scale);
	return s.n < s.d ? { n: s.n + s.d, d: s.d } : { n: 2n * s.n, d: s.d };
}
function decimalOf({ n, d }) {
	let digits = 0;
	let scaled = n;
	while (scaled % d !== 0n) {
		scaled *= 10n;
		digits += 1;
		assert.ok(digits < 40, "the fraction does not terminate");
	}
	const value = (scaled / d).toString().padStart(digits + 1, "0");
	const whole = value.slice(0, value.length - digits);
	const part = value.slice(value.length - digits).replace(/0+$/, "");
	return part === "" ? whole : `${whole}.${part}`;
}
function recompute(market, builderTenths) {
	const notional = fraction("1000");
	const growth = market.hip3 && market.growthMode ? fraction("0.1") : fraction("1");
	const multiplier = market.hip3 ? deployerMultiplier(market.deployerFeeScale) : fraction("1");
	const builder = { n: BigInt(builderTenths), d: 100000n };
	const rows = ["0.00045", "0.00015"].map((base) => {
		const rate = times(times(fraction(base), growth), multiplier);
		const protocol = times(notional, rate);
		const builderFee = times(notional, builder);
		return {
			protocolRate: decimalOf(rate),
			protocolFee: decimalOf(protocol),
			builderFee: decimalOf(builderFee),
			totalFee: decimalOf(plus(protocol, builderFee)),
			totalRate: decimalOf(plus(rate, builder)),
		};
	});
	// TWAP: the taker rate on the notional, without the builder rate.
	const twap = decimalOf(times(notional, times(times(fraction("0.00045"), growth), multiplier)));
	return { rows, twap };
}

test("an independent BigInt recomputation agrees on every combination", () => {
	const scales = [null, "-1", "0", "0.1", "0.25", "0.5", "0.999", "1", "1.0", "1.5", "2", "not a number"];
	let cases = 0;
	for (const hip3 of [false, true]) {
		for (const growthMode of [false, true]) {
			for (const deployerFeeScale of scales) {
				for (const builderTenths of [0, 10, 25]) {
					const market = { hip3, growthMode, deployerFeeScale };
					const example = computeFeeExample(market, { builderFeeTenthsBps: builderTenths });
					const actual = example.rows.map((row) => ({
						protocolRate: row.protocolRate,
						protocolFee: row.protocolFee,
						builderFee: row.builderFee,
						totalFee: row.totalFee,
						totalRate: row.totalRate,
					}));
					const expected = recompute(market, builderTenths);
					assert.deepEqual(actual, expected.rows, JSON.stringify({ market, builderTenths }));
					assert.equal(example.twap.protocolFee, expected.twap, JSON.stringify({ market, builderTenths, twap: true }));
					cases += 1;
				}
			}
		}
	}
	assert.equal(cases, 2 * 2 * scales.length * 3);
});

test("amounts keep every exact digit, rates are percentages and factors read as multipliers", () => {
	assert.equal(formatUsd("0.05625"), "$0.05625");
	assert.equal(formatUsd("0.1"), "$0.10");
	assert.equal(formatUsd("1"), "$1.00");
	assert.equal(formatUsd("1000", 0), "$1,000");
	assert.equal(formatUsd("2962630285", 0), "$2,962,630,285");
	assert.equal(formatRatePercent("0.00009"), "0.009%");
	assert.equal(formatRatePercent("0.00005625"), "0.005625%");
	assert.equal(formatRatePercent("0.0001"), "0.01%");
	assert.equal(formatFactor("0.1"), "×0.1");
	assert.equal(formatFactor("2"), "×2");
});

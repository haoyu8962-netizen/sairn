// The fee example of a market page (plan R8): what a 1,000 US dollar order costs on one market at Hyperliquid's base
// tier, taker and maker, item by item. The protocol fee follows the terminal's applyMarketFeeScale
// (apps/terminal/src/domain/trade/fees.ts): a HIP-3 market's base rate is scaled by 0.1 in growth mode, then by the
// deployer fee multiplier; a main-dex perp pays the base rate. The builder fee comes from the terminal's builder config
// (tenths of a basis point, order-fee-quote.ts) and applies to perp orders, not to TWAP orders, whose action has no
// builder field. A TWAP order has no maker price: its suborders execute against the book, and the terminal estimates
// it at the taker rate (resolveEstimatedProtocolRate in order-fee-quote.ts), so the example gives one TWAP figure, the
// taker protocol fee. Every value is an exact decimal string computed with Big.js; the views format them.

import Big from "big.js";
import { DEFAULT_BUILDER_CONFIG } from "../../../../terminal/src/config/hyperliquid.ts";
import { HYPERLIQUID_BASE_PERP_RATE, hip3DeployerFeeScale } from "./fees.ts";

export const FEE_EXAMPLE_NOTIONAL_USD = "1000";
const GROWTH_MODE_FACTOR = "0.1";
const TENTHS_OF_BASIS_POINT_PER_RATE = 100_000;

export interface FeeExampleMarket {
	/** HIP-3 markets take the growth-mode and deployer factors; main-dex perps do not. */
	hip3: boolean;
	growthMode: boolean;
	deployerFeeScale: string | null;
}

export interface FeeExampleRow {
	side: "taker" | "maker";
	/** Hyperliquid's base-tier rate for the side, as a fraction. */
	baseRate: string;
	/** 0.1 for a HIP-3 market in growth mode, else 1. */
	growthModeFactor: string;
	/** The deployer fee multiplier of a HIP-3 market (1 + s below 1, else 2s), 1 on the main dex. */
	deployerFactor: string;
	protocolRate: string;
	protocolFee: string;
	builderRate: string;
	builderFee: string;
	totalRate: string;
	totalFee: string;
}

export interface FeeExample {
	notionalUsd: string;
	tier: "base";
	hip3: boolean;
	growthMode: boolean;
	deployerFeeScale: string | null;
	rows: readonly [FeeExampleRow, FeeExampleRow];
	/** A TWAP order of the same size: the taker protocol fee, no builder fee, no maker figure. */
	twap: { side: "taker"; protocolFee: string; builderFee: "0" };
}

function exact(value: Big): string {
	return value.toFixed();
}

/** Builder fee rate from tenths of a basis point: 10 → 0.0001. Negative or unparseable values count as 0. */
export function builderRateFromTenths(tenths: number | string): Big {
	let parsed: Big;
	try {
		parsed = new Big(tenths);
	} catch {
		return new Big(0);
	}
	return parsed.lt(0) ? new Big(0) : parsed.div(TENTHS_OF_BASIS_POINT_PER_RATE);
}

export function computeFeeExample(
	market: FeeExampleMarket,
	options: { notionalUsd?: string; builderFeeTenthsBps?: number | string } = {},
): FeeExample {
	const notional = new Big(options.notionalUsd ?? FEE_EXAMPLE_NOTIONAL_USD);
	if (notional.lte(0)) throw new Error("the fee example needs a positive notional");
	const builderRate = builderRateFromTenths(options.builderFeeTenthsBps ?? DEFAULT_BUILDER_CONFIG.f);
	const growthModeFactor = new Big(market.hip3 && market.growthMode ? GROWTH_MODE_FACTOR : "1");
	const deployerFactor = market.hip3 ? hip3DeployerFeeScale(market.deployerFeeScale) : new Big(1);
	const row = (side: "taker" | "maker"): FeeExampleRow => {
		const baseRate = new Big(HYPERLIQUID_BASE_PERP_RATE[side]);
		const protocolRate = baseRate.times(growthModeFactor).times(deployerFactor);
		const protocolFee = notional.times(protocolRate);
		const builderFee = notional.times(builderRate);
		return {
			side,
			baseRate: exact(baseRate),
			growthModeFactor: exact(growthModeFactor),
			deployerFactor: exact(deployerFactor),
			protocolRate: exact(protocolRate),
			protocolFee: exact(protocolFee),
			builderRate: exact(builderRate),
			builderFee: exact(builderFee),
			totalRate: exact(protocolRate.plus(builderRate)),
			totalFee: exact(protocolFee.plus(builderFee)),
		};
	};
	const taker = row("taker");
	return {
		notionalUsd: exact(notional),
		tier: "base",
		hip3: market.hip3,
		growthMode: market.hip3 && market.growthMode,
		deployerFeeScale: market.hip3 ? market.deployerFeeScale : null,
		rows: [taker, row("maker")],
		twap: { side: "taker", protocolFee: taker.protocolFee, builderFee: "0" },
	};
}

/** A fraction as a percentage with its exact digits: 0.00009 → "0.009%". */
export function formatRatePercent(rate: string): string {
	const percent = new Big(rate).times(100).toFixed();
	return `${percent}%`;
}

/**
 * A dollar amount with at least `minDecimals` decimals and every exact digit after them: 0.05625 → "$0.05625",
 * 0.1 → "$0.10", 1000 with 0 → "$1,000".
 */
export function formatUsd(amount: string, minDecimals = 2): string {
	const [whole = "0", fraction = ""] = new Big(amount).toFixed().split(".");
	const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	const digits = fraction.padEnd(minDecimals, "0");
	return digits === "" ? `$${grouped}` : `$${grouped}.${digits}`;
}

/** A multiplier as written next to a rate: "×0.1", "×2". */
export function formatFactor(factor: string): string {
	return `×${new Big(factor).toFixed()}`;
}

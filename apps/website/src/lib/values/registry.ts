// The value-token registry (shared contract §4.2, §4.4): every `{{value:<id>}}` a page may use, what it means, where
// its raw value is read from, and whether it is volatile. Work package C maintains it; D and E ask C for new ids.
// The list of ids, with meaning and source, is also in apps/website/docs/content-format.md (keep both in step).
//
// A raw value is never formatted for a language: numbers are canonical decimal strings (canonical.ts), everything
// else is the original string. Pages format it with format.ts; fingerprints hash it with fingerprint.ts.

import Big from "big.js";
import { BRAND_NAME, LEGAL_ENTITY } from "../../config/brand.ts";
import { builderFeeRate, HYPERLIQUID_BASE_PERP_RATE, hip3ProtocolFeeRate } from "../markets/fees.ts";
import type { MarketStructureSnapshot } from "../markets/rules.ts";

/** A raw, unformatted value: numbers as decimal strings, everything else as the original string. */
export type RawValue = string;

/** What a value is read from. Brand and fee values come from their config modules; market values from `snapshot`. */
export interface ValueSource {
	snapshot: unknown;
}

/**
 * How a page shows the value: `text` as written, `percent` a fraction shown as a percentage, `integer` and `decimal`
 * plain numbers, `usd` a dollar amount in compact form, `date` an ISO 8601 time shown as a UTC day.
 */
export type ValueKind = "text" | "percent" | "integer" | "decimal" | "usd" | "date";

/** Kinds whose raw value is a number, written canonically (canonical.ts). */
export const NUMERIC_KINDS: readonly ValueKind[] = ["percent", "integer", "decimal", "usd"];

export interface ValueDefinition {
	/** Token id: lowercase segments of `a-z0-9` (inner hyphens allowed) separated by dots, e.g. `fee.taker.base`. */
	id: string;
	/** Volatile values (24h volume) are left out of `valuesHash` (§6). */
	volatile: boolean;
	kind: ValueKind;
	/** What the number or text is, in one sentence. */
	meaning: string;
	/** Where `read` takes it from. */
	source: string;
	read: (source: ValueSource) => RawValue;
}

export const VALUE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;

function snapshotOf(source: ValueSource): MarketStructureSnapshot {
	const snapshot = source.snapshot as Partial<MarketStructureSnapshot> | null | undefined;
	if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot.dexes)) {
		throw new Error("the market snapshot has no dexes list");
	}
	if (typeof snapshot.fetchedAt !== "string" || Number.isNaN(Date.parse(snapshot.fetchedAt))) {
		throw new Error("the market snapshot has no valid fetchedAt");
	}
	return snapshot as MarketStructureSnapshot;
}

function marketsOf(source: ValueSource) {
	return snapshotOf(source).dexes.flatMap((dex) => dex.markets);
}

export const VALUE_DEFINITIONS: readonly ValueDefinition[] = [
	{
		id: "brand.name",
		volatile: false,
		kind: "text",
		meaning: "The product's display name.",
		source: "brand/brand.json name.display, through src/config/brand.ts (BRAND_NAME)",
		read: () => BRAND_NAME,
	},
	{
		id: "brand.legal-entity",
		volatile: false,
		kind: "text",
		meaning: "The legal entity that operates the website and the terminal.",
		source: "brand/brand.json name.legalEntity, through src/config/brand.ts (LEGAL_ENTITY)",
		read: () => LEGAL_ENTITY,
	},
	{
		id: "fee.taker.base",
		volatile: false,
		kind: "percent",
		meaning: "Hyperliquid's base-tier perpetual taker rate, before any builder fee (a fraction: 0.00045 is 0.045%).",
		source: "src/lib/markets/fees.ts HYPERLIQUID_BASE_PERP_RATE.taker",
		read: () => HYPERLIQUID_BASE_PERP_RATE.taker,
	},
	{
		id: "fee.maker.base",
		volatile: false,
		kind: "percent",
		meaning: "Hyperliquid's base-tier perpetual maker rate, before any builder fee (a fraction).",
		source: "src/lib/markets/fees.ts HYPERLIQUID_BASE_PERP_RATE.maker",
		read: () => HYPERLIQUID_BASE_PERP_RATE.maker,
	},
	{
		id: "fee.builder",
		volatile: false,
		kind: "percent",
		meaning:
			"The terminal's builder fee on perp orders and spot sells; TWAP orders and spot buys carry none (a fraction).",
		source: "apps/terminal/src/config/hyperliquid.ts DEFAULT_BUILDER_CONFIG.f, through builderFeeRate() in fees.ts",
		read: () => builderFeeRate().toString(),
	},
	{
		id: "fee.taker.with-builder",
		volatile: false,
		kind: "percent",
		meaning: "Base-tier taker rate plus the builder fee: a main-dex perp taker order through the terminal (a fraction).",
		source: "fee.taker.base + fee.builder (fees.ts)",
		read: () => new Big(HYPERLIQUID_BASE_PERP_RATE.taker).plus(builderFeeRate()).toString(),
	},
	{
		id: "fee.maker.with-builder",
		volatile: false,
		kind: "percent",
		meaning: "Base-tier maker rate plus the builder fee: a main-dex perp maker order through the terminal (a fraction).",
		source: "fee.maker.base + fee.builder (fees.ts)",
		read: () => new Big(HYPERLIQUID_BASE_PERP_RATE.maker).plus(builderFeeRate()).toString(),
	},
	{
		id: "fee.growth-mode.scale",
		volatile: false,
		kind: "decimal",
		meaning: "Factor applied to the protocol fees of a HIP-3 market in growth mode (0.1 is a tenth of the rate).",
		source: "hip3ProtocolFeeRate() in src/lib/markets/fees.ts, applied to a rate of 1 with growth mode on",
		read: () => hip3ProtocolFeeRate("1", { growthMode: true, deployerFeeScale: null }).toString(),
	},
	{
		id: "markets.hip3-deployers",
		volatile: false,
		kind: "integer",
		meaning: "Number of HIP-3 dexes (deployers) in the market snapshot.",
		source: "src/data/market-structure.json: dexes whose dex is not the main dex",
		read: (source) => String(snapshotOf(source).dexes.filter((dex) => dex.dex !== "").length),
	},
	{
		id: "markets.perps",
		volatile: true,
		kind: "integer",
		meaning: "Number of listed perpetual markets across the main dex and every HIP-3 dex in the snapshot.",
		source: "src/data/market-structure.json: markets of every dex",
		read: (source) => String(marketsOf(source).length),
	},
	{
		id: "markets.volume-24h",
		volatile: true,
		kind: "usd",
		meaning: "24-hour notional volume in USD, summed over every listed perpetual market in the snapshot.",
		source: "src/data/market-structure.json: sum of dayNtlVlm",
		read: (source) =>
			marketsOf(source)
				.reduce((sum, market) => sum.plus(new Big(market.dayNtlVlm)), new Big(0))
				.toString(),
	},
	{
		id: "snapshot.fetched-at",
		volatile: true,
		kind: "date",
		meaning: "When the market snapshot was taken (ISO 8601, UTC); pages show the day.",
		source: "src/data/market-structure.json fetchedAt",
		read: (source) => snapshotOf(source).fetchedAt,
	},
];

const BY_ID = new Map(VALUE_DEFINITIONS.map((definition) => [definition.id, definition]));

export function hasValue(id: string): boolean {
	return BY_ID.has(id);
}

/** The definition of a token id; throws on an unknown id, so a build that uses one fails. */
export function getValueDefinition(id: string): ValueDefinition {
	const definition = BY_ID.get(id);
	if (!definition) throw new Error(`unknown value token "${id}"`);
	return definition;
}

/** The raw value of a token id; throws on an unknown id. */
export function readValue(id: string, source: ValueSource): RawValue {
	return getValueDefinition(id).read(source);
}

export function listValueIds(): string[] {
	return VALUE_DEFINITIONS.map((definition) => definition.id).sort();
}

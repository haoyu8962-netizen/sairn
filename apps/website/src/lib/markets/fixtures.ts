// Fixture markets of work package D, used only while the fixture switch is on (WEBSITE_FIXTURES=1): a fixture dex
// added to the snapshot, its registry entries, batches, a migration, market Q&A and ledger records. Every key, coin
// and name carries "fixture", so nothing collides with a real market and a normal build shows none of it. The fee
// scale 0.25 occurs nowhere in the real snapshot, so no fixture shares a signature with a real market.
//
// What the fixtures cover: a stock with Q&A in en and ja (live in both, and in ar without Q&A, so the fixture build
// renders a right-to-left market page and directory); a second stock that differs from it only in
// name and volume (no page); a Pre-IPO contract with unit and settlement (live); an index (live); a main-dex perp
// (live); a stock published and then gone from the snapshot (market-missing); a contract registered but pending
// (eligible, no ledger); a contract withdrawn before its first release; a contract in a batch that stays closed;
// an old contract converted into the first stock, with notices in en and ja, none in fr, where the new contract's
// batch is closed, and none in ko in a build, where the new page is still pending (migration-target-unavailable);
// and an old contract whose English URL was withdrawn.

import type { MarketBatch } from "../../config/market-batches.ts";
import type { MarketMigration } from "../../config/market-migrations.ts";
import type { MarketRegistryEntry } from "../../config/market-registry.ts";
import type { LocaleCode } from "../../i18n/locales.ts";
import type { Ledger, LedgerRecord } from "../publication/types.ts";
import type { MarketQaFile } from "./catalog.ts";
import type { SnapshotDex, SnapshotMarket } from "./rules.ts";
import type { PreIpoTermsInput } from "./terms.ts";

export const FIXTURE_DEX = "fixturedex";
export const FIXTURE_DOCS_URL = "https://fixture.invalid/docs";
const FIXTURE_SOURCE = "https://fixture.invalid/specification";
const READ_ON = "2026-11-28";

function listing(name: string, overrides: Partial<SnapshotMarket> = {}): SnapshotMarket {
	return {
		coin: `${FIXTURE_DEX}:${name}`,
		category: "stocks",
		displayName: name,
		szDecimals: 2,
		onlyIsolated: true,
		growthMode: true,
		deployerFeeScale: "0.25",
		dayNtlVlm: "1000000",
		...overrides,
	};
}

export const FIXTURE_COINS = {
	stock: `${FIXTURE_DEX}:STOCKA`,
	twin: `${FIXTURE_DEX}:STOCKB`,
	preIpo: `${FIXTURE_DEX}:PREIPO`,
	index: `${FIXTURE_DEX}:INDEX`,
	main: "FIXTUREMAIN",
	gone: `${FIXTURE_DEX}:GONE`,
	pending: `${FIXTURE_DEX}:PENDING`,
	withdrawn: `${FIXTURE_DEX}:WITHDRAWN`,
	closed: `${FIXTURE_DEX}:CLOSED`,
	old: `${FIXTURE_DEX}:OLDCO`,
	oldWithdrawn: `${FIXTURE_DEX}:OLDGONE`,
} as const;

export const FIXTURE_SNAPSHOT_DEX: SnapshotDex = {
	dex: FIXTURE_DEX,
	fullName: "Fixture Deployer",
	markets: [
		listing("STOCKA", { dayNtlVlm: "5000000" }),
		listing("STOCKB", { dayNtlVlm: "7000000" }),
		listing("PREIPO", { category: "preipo", onlyIsolated: false, growthMode: false }),
		listing("INDEX", { category: "indices", growthMode: false, onlyIsolated: false }),
		listing("PENDING", { category: "commodities" }),
		listing("WITHDRAWN", { category: "fx" }),
		listing("CLOSED", { category: "fx", growthMode: false }),
	],
};

/** Appended to the main dex of the snapshot: isolated-only, so it does not share BTC's signature. */
export const FIXTURE_MAIN_LISTING: SnapshotMarket = {
	coin: FIXTURE_COINS.main,
	category: "crypto",
	displayName: null,
	szDecimals: 3,
	onlyIsolated: true,
	growthMode: false,
	deployerFeeScale: null,
	dayNtlVlm: "3000000",
};

const FIXTURE_BATCH = 101;
const FIXTURE_CLOSED_BATCH = 102;
/** The old contracts' batch is also open for fr, where the new contract's batch is not. */
const FIXTURE_OLD_BATCH = 103;

export const FIXTURE_BATCHES: readonly MarketBatch[] = [
	{
		batch: FIXTURE_BATCH,
		scope: "fixture markets",
		openings: [{ locales: ["en", "ja", "zh-Hant", "ko", "ar"], on: "2026-11-01", basis: "fixture opening" }],
	},
	{ batch: FIXTURE_CLOSED_BATCH, scope: "fixture markets in a closed batch", openings: [] },
	{
		batch: FIXTURE_OLD_BATCH,
		scope: "converted fixture contracts",
		openings: [{ locales: ["en", "ja", "ko", "fr"], on: "2026-11-01", basis: "fixture opening" }],
	},
];

function entry(coin: string, name: string, extra: Partial<MarketRegistryEntry> = {}): MarketRegistryEntry {
	return {
		coin,
		name,
		referent: `${name}, a fixture referent`,
		sourceUrl: FIXTURE_SOURCE,
		readOn: READ_ON,
		unit: { code: "usd-per-share" },
		batch: FIXTURE_BATCH,
		...extra,
	};
}

export const FIXTURE_REGISTRY: readonly MarketRegistryEntry[] = [
	entry(FIXTURE_COINS.stock, "Fixture Stock A"),
	entry(FIXTURE_COINS.twin, "Fixture Stock B"),
	entry(FIXTURE_COINS.preIpo, "Fixture Pre-IPO Company", { unit: undefined }),
	entry(FIXTURE_COINS.index, "Fixture Index", { unit: { code: "index-points", currency: "USD" } }),
	entry(FIXTURE_COINS.main, "Fixture Main", { referent: "FIXTUREMAIN", unit: undefined }),
	entry(FIXTURE_COINS.gone, "Fixture Gone"),
	entry(FIXTURE_COINS.pending, "Fixture Pending", { unit: { code: "usd-per-barrel" } }),
	entry(FIXTURE_COINS.withdrawn, "Fixture Withdrawn", { unit: { code: "usd-per-euro" } }),
	entry(FIXTURE_COINS.closed, "Fixture Closed", { unit: { code: "usd-per-pound" }, batch: FIXTURE_CLOSED_BATCH }),
	entry(FIXTURE_COINS.old, "Fixture Old Company", { batch: FIXTURE_OLD_BATCH }),
	entry(FIXTURE_COINS.oldWithdrawn, "Fixture Old Gone", { batch: FIXTURE_OLD_BATCH }),
];

/** The fixture Pre-IPO contract's unit and settlement, in the shape of PRE_IPO_TERMS (src/config/deployers.ts). */
export const FIXTURE_PRE_IPO_TERMS: readonly PreIpoTermsInput[] = [
	{
		coin: FIXTURE_COINS.preIpo,
		valuationPerPriceUsd: "1000000000",
		unitSource: { url: FIXTURE_SOURCE },
		scheduledSettlement: "2030-01-01",
		settlementSource: { url: FIXTURE_SOURCE },
		earlySettlementOnNotice: false,
		earlySettlementSource: { url: FIXTURE_SOURCE },
	},
];

export const FIXTURE_MIGRATIONS: readonly MarketMigration[] = [
	{ from: FIXTURE_COINS.old, to: FIXTURE_COINS.stock, on: "2026-11-20", sourceUrl: FIXTURE_SOURCE, readOn: READ_ON, fromCategory: "stocks" },
	{ from: FIXTURE_COINS.oldWithdrawn, to: FIXTURE_COINS.stock, on: "2026-11-20", sourceUrl: FIXTURE_SOURCE, readOn: READ_ON, fromCategory: "stocks" },
];

function qaFile(locale: LocaleCode, revision: number): MarketQaFile {
	return {
		market: FIXTURE_COINS.stock,
		locale,
		revision,
		...(locale === "en" ? {} : { translatedFrom: 1 }),
		rules: [],
		claims: [],
		items: [
			{
				group: "underlying:fixture stock a/hyperliquid.head",
				anchor: "qa-fixture-what-is",
				q: `Fixture question (${locale})`,
				a: `Fixture answer (${locale}).`,
			},
		],
	};
}

/** Market Q&A of the fixtures: English revision 1, Japanese revision 2. */
export const FIXTURE_QA: readonly MarketQaFile[] = [qaFile("en", 1), qaFile("ja", 2)];

const PUBLISHED = "2026-11-21T06:00:00Z";
const WITHDRAWN = "2026-11-24T06:00:00Z";
const live: LedgerRecord = { publishedAt: PUBLISHED, factsHash: "0f1e2d3c4b5a", modifiedAt: null };

export const FIXTURE_MARKET_LEDGER: Ledger = {
	"markets/fixturedex-stocka": { en: live, ja: live, ar: live },
	"markets/fixturedex-preipo": { en: live },
	"markets/fixturedex-index": { en: live },
	"markets/fixturemain": { en: live },
	"markets/fixturedex-gone": { en: live },
	"markets/fixturedex-withdrawn": { en: { withdrawn: WITHDRAWN } },
	"markets/fixturedex-oldco": { en: live, ja: live, ko: live, fr: live },
	"markets/fixturedex-oldgone": { en: { ...live, withdrawn: WITHDRAWN }, ja: live },
};

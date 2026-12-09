// The site's market catalog input: the committed snapshot, the market registry, the batches and the migrations, and
// with the fixture switch on, work package D's fixture markets on top (fixtures.ts). Market Q&A comes from work
// package C's market-qa collection (shared contract §5), which only the Astro build can read: the build passes the
// collection's files (site-qa.ts, which also caches the catalog), node tests pass the same files read from disk
// (tests/market-qa-files.mjs). Each file's revision counts in the factsHash of its own locale (contract §6).
// Importing this module runs the snapshot checks of structure.ts (a featured market delisted or recategorized fails).

import { getHip3DeployerDocumentationUrl } from "../../../../terminal/src/config/hip3-deployers.ts";
import { DEPLOYER_NAMES, PRE_IPO_DOCS, PRE_IPO_TERMS } from "../../config/deployers.ts";
import { FEATURED_MARKETS } from "../../config/featured-markets.ts";
import { MARKET_BATCHES } from "../../config/market-batches.ts";
import { MARKET_MIGRATIONS } from "../../config/market-migrations.ts";
import { MARKET_REGISTRY } from "../../config/market-registry.ts";
import type { CatalogInput, MarketQaFile } from "./catalog.ts";
import {
	FIXTURE_BATCHES,
	FIXTURE_DEPLOYER_NAMES,
	FIXTURE_DEX,
	FIXTURE_DOCS_URL,
	FIXTURE_MAIN_LISTING,
	FIXTURE_MIGRATIONS,
	FIXTURE_PRE_IPO_TERMS,
	FIXTURE_REGISTRY,
	FIXTURE_SNAPSHOT_DEX,
} from "./fixtures.ts";
import { marketQaLookup } from "./qa.ts";
import { MAIN_DEX, type MarketStructureSnapshot } from "./rules.ts";
import { MARKET_STRUCTURE } from "./structure.ts";

const KNOWN_PRE_IPO = [
	...new Set([
		...FEATURED_MARKETS.filter((market) => market.category === "preipo").map((market) => market.coin),
		...PRE_IPO_TERMS.map((terms) => terms.coin),
		...PRE_IPO_DOCS.map((docs) => docs.coin),
	]),
];

/**
 * The catalog input of a build with the fixture switch at `fixtures`, over the market-qa files of that build (the
 * collection's entries: fixture files only while the switch is on). Required, so no caller can leave Q&A out.
 */
export function siteCatalogInput(fixtures: boolean, qaFiles: readonly MarketQaFile[]): CatalogInput {
	if (!Array.isArray(qaFiles)) throw new Error("siteCatalogInput() needs the market-qa files of the build (site-qa.ts, or tests/market-qa-files.mjs)");
	const qa = marketQaLookup(qaFiles);
	const base: CatalogInput = {
		snapshot: MARKET_STRUCTURE,
		registry: MARKET_REGISTRY,
		batches: MARKET_BATCHES,
		migrations: MARKET_MIGRATIONS,
		qa,
		qaFiles,
		// C's value source (src/lib/learn/collections.ts VALUE_SOURCE): the committed snapshot, also in a fixture build.
		values: { snapshot: MARKET_STRUCTURE },
		deployerNames: DEPLOYER_NAMES,
		docsUrlFor: getHip3DeployerDocumentationUrl,
		knownPreIpoCoins: KNOWN_PRE_IPO,
		preIpoTerms: PRE_IPO_TERMS,
		preIpoDocs: PRE_IPO_DOCS,
	};
	if (!fixtures) return base;
	const snapshot: MarketStructureSnapshot = {
		...MARKET_STRUCTURE,
		dexes: [
			...MARKET_STRUCTURE.dexes.map((dex) =>
				dex.dex === MAIN_DEX ? { ...dex, markets: [...dex.markets, FIXTURE_MAIN_LISTING] } : dex,
			),
			FIXTURE_SNAPSHOT_DEX,
		],
	};
	return {
		...base,
		snapshot,
		registry: [...MARKET_REGISTRY, ...FIXTURE_REGISTRY],
		fixtureCoins: FIXTURE_REGISTRY.map((entry) => entry.coin),
		batches: [...MARKET_BATCHES, ...FIXTURE_BATCHES],
		migrations: [...MARKET_MIGRATIONS, ...FIXTURE_MIGRATIONS],
		deployerNames: { ...DEPLOYER_NAMES, ...FIXTURE_DEPLOYER_NAMES },
		preIpoTerms: [...PRE_IPO_TERMS, ...FIXTURE_PRE_IPO_TERMS],
		docsUrlFor: (dex) => (dex === FIXTURE_DEX ? FIXTURE_DOCS_URL : getHip3DeployerDocumentationUrl(dex)),
	};
}

// The site's market catalog: the committed snapshot, the market registry, the batches and the migrations, and with the
// fixture switch on, work package D's fixture markets on top (fixtures.ts). Market Q&A is not wired yet: the market-qa
// collection belongs to work package C, so every lookup is null and factsHash counts the Q&A revision as null.
// Importing this module runs the snapshot checks of structure.ts (a featured market delisted or recategorized fails).

import { getHip3DeployerDocumentationUrl } from "../../../../terminal/src/config/hip3-deployers.ts";
import { PRE_IPO_DOCS, PRE_IPO_TERMS } from "../../config/deployers.ts";
import { FEATURED_MARKETS } from "../../config/featured-markets.ts";
import { MARKET_BATCHES } from "../../config/market-batches.ts";
import { MARKET_MIGRATIONS } from "../../config/market-migrations.ts";
import { MARKET_REGISTRY } from "../../config/market-registry.ts";
import { buildMarketCatalog, type CatalogInput, type MarketCatalog } from "./catalog.ts";
import {
	FIXTURE_BATCHES,
	FIXTURE_DEX,
	FIXTURE_DOCS_URL,
	FIXTURE_MAIN_LISTING,
	FIXTURE_MIGRATIONS,
	FIXTURE_PRE_IPO_TERMS,
	FIXTURE_QA,
	FIXTURE_REGISTRY,
	FIXTURE_SNAPSHOT_DEX,
} from "./fixtures.ts";
import { MAIN_DEX, type MarketStructureSnapshot } from "./rules.ts";
import { MARKET_STRUCTURE } from "./structure.ts";

const KNOWN_PRE_IPO = [
	...new Set([
		...FEATURED_MARKETS.filter((market) => market.category === "preipo").map((market) => market.coin),
		...PRE_IPO_TERMS.map((terms) => terms.coin),
		...PRE_IPO_DOCS.map((docs) => docs.coin),
	]),
];

export function siteCatalogInput(fixtures: boolean): CatalogInput {
	const base: CatalogInput = {
		snapshot: MARKET_STRUCTURE,
		registry: MARKET_REGISTRY,
		batches: MARKET_BATCHES,
		migrations: MARKET_MIGRATIONS,
		qa: () => null,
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
		batches: [...MARKET_BATCHES, ...FIXTURE_BATCHES],
		migrations: [...MARKET_MIGRATIONS, ...FIXTURE_MIGRATIONS],
		preIpoTerms: [...PRE_IPO_TERMS, ...FIXTURE_PRE_IPO_TERMS],
		qa: (coin, locale) => FIXTURE_QA.find((file) => file.market === coin && file.locale === locale) ?? null,
		docsUrlFor: (dex) => (dex === FIXTURE_DEX ? FIXTURE_DOCS_URL : getHip3DeployerDocumentationUrl(dex)),
	};
}

const cache = new Map<boolean, MarketCatalog>();

/** The catalog of this build, with or without the fixture markets; built once per switch value. */
export function getSiteCatalog(fixtures: boolean): MarketCatalog {
	let catalog = cache.get(fixtures);
	if (!catalog) {
		catalog = buildMarketCatalog(siteCatalogInput(fixtures));
		cache.set(fixtures, catalog);
	}
	return catalog;
}

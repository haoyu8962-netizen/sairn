// Market pages (work package D): every contract of the market registry in every locale, with its eligibility
// (registered, the single-page conditions, its batch open for the locale, still in the snapshot), factsHash, coin,
// declared intents, batchOpen and, for a converted contract, migratedTo. The provider never reads the ledger. It also
// declares the market directory, the seven category pages, the deployer comparison and one page per HIP-3 deployer;
// the registry decides whether they are generated. With the fixture switch on, the directory pages also count the
// fixture markets of providers/markets-fixtures.ts as children.

import { CATEGORY_SLUGS, type MarketCatalog } from "../../markets/catalog.ts";
import { FIXTURE_DEX, FIXTURE_MARKET_LEDGER } from "../../markets/fixtures.ts";
import { MAIN_DEX } from "../../markets/rules.ts";
import { marketTitle } from "../../markets/views.ts";
import type { DerivedDeclaration, PageProvider, ProvidedPage, ProviderContext } from "../types.ts";


/** The catalog of a build by its fixture switch: the site's (site-qa.ts), or one a test builds from its own input. */
export type CatalogSource = (fixtures: boolean) => MarketCatalog | Promise<MarketCatalog>;

/**
 * The site's catalogs, over the market-qa collection. site-qa.ts reads astro:content, so it is imported only when a
 * build resolves the registry; node tests pass catalog sources of their own (tests/market-providers.mjs).
 */
export const siteCatalogs: CatalogSource = async (fixtures) => (await import("../../markets/site-qa.ts")).getSiteCatalog(fixtures);

/**
 * The market pages of one of the two providers: the fixture provider's are the catalog's fixture markets (the ones
 * the fixture overlay adds, CatalogMarket.fixture), the real provider's every other market. Told by where the market
 * comes from, never by the word "fixture" in its key: a real contract FIXTUREX is the real provider's (review of the
 * integration branch, 2026-11-29, D minor 2).
 */
export async function marketPages(context: ProviderContext, fixtures: boolean, catalogs: CatalogSource = siteCatalogs): Promise<ProvidedPage[]> {
	const catalog = await catalogs(context.fixtures);
	return catalog.pages(context.now, marketTitle).filter((page) => catalog.byKey.get(page.key)?.fixture === fixtures);
}

/** The directory pages of the market pages, from the catalog of this build. */
export function marketDirectories(catalog: MarketCatalog): DerivedDeclaration[] {
	const own = (page: ProvidedPage) => page.type === "market" && catalog.byKey.has(page.key);
	const categoryOf = (page: ProvidedPage) => catalog.byKey.get(page.key)?.categorySlug ?? null;
	const dexOf = (page: ProvidedPage) => catalog.byKey.get(page.key)?.deployer?.dex ?? MAIN_DEX;
	return [
		{ key: "markets", path: "/markets/", title: "Markets", includes: own },
		...CATEGORY_SLUGS.map((slug) => ({
			key: `markets/category/${slug}`,
			path: `/markets/category/${slug}/`,
			title: slug,
			includes: (page: ProvidedPage) => own(page) && categoryOf(page) === slug,
		})),
		{
			key: "markets/deployers",
			path: "/markets/deployers/",
			title: "Deployers",
			includes: (page) => own(page) && dexOf(page) !== MAIN_DEX,
		},
		...catalog.deployers.map((deployer) => ({
			key: `markets/deployers/${deployer.dex}`,
			path: `/markets/deployers/${deployer.dex}/`,
			title: deployer.fullName,
			includes: (page: ProvidedPage) => own(page) && dexOf(page) === deployer.dex,
		})),
	];
}

/** The market provider over a catalog source; the site's is `provider` below, tests pass catalogs of their own input. */
export function createMarketProvider(catalogs: CatalogSource = siteCatalogs): PageProvider {
	return {
		id: "markets",
		pages: (context) => marketPages(context, false, catalogs),
		derived: async (context) => {
			const catalog = await catalogs(context.fixtures);
			if (!context.fixtures && catalog.deployers.some((deployer) => deployer.dex === FIXTURE_DEX)) {
				throw new Error("the fixture deployer is in the catalog with the fixture switch off");
			}
			return marketDirectories(catalog);
		},
	};
}

/** Work package D's fixture market pages over a catalog source (providers/markets-fixtures.ts is the site's). */
export function createMarketFixtureProvider(catalogs: CatalogSource = siteCatalogs): PageProvider {
	return {
		id: "markets-fixtures",
		fixture: true,
		pages: (context) => marketPages(context, true, catalogs),
		ledger: FIXTURE_MARKET_LEDGER,
	};
}

export const provider: PageProvider = createMarketProvider();

// Market pages (work package D): every contract of the market registry in every locale, with its eligibility
// (registered, the single-page conditions, its batch open for the locale, still in the snapshot), factsHash, coin,
// declared intents, batchOpen and, for a converted contract, migratedTo. The provider never reads the ledger. It also
// declares the market directory, the seven category pages, the deployer comparison and one page per HIP-3 deployer;
// the registry decides whether they are generated. With the fixture switch on, the directory pages also count the
// fixture markets of providers/markets-fixtures.ts as children.

import { CATEGORY_SLUGS, type MarketCatalog } from "../../markets/catalog.ts";
import { FIXTURE_DEX, FIXTURE_MARKET_LEDGER } from "../../markets/fixtures.ts";
import { MAIN_DEX } from "../../markets/rules.ts";
import { getSiteCatalog } from "../../markets/site-catalog.ts";
import { marketTitle } from "../../markets/views.ts";
import type { DerivedDeclaration, PageProvider, ProvidedPage, ProviderContext } from "../types.ts";

/** Whether a registered market belongs to the fixtures (its coin is on the fixture dex or carries FIXTURE). */
export function isFixtureMarketKey(key: string): boolean {
	return key.includes("fixture");
}

/** The catalog of a build by its fixture switch: the site's (site-catalog.ts), or one a test builds from its own input. */
export type CatalogSource = (fixtures: boolean) => MarketCatalog;

export function marketPages(context: ProviderContext, fixtures: boolean, catalogs: CatalogSource = getSiteCatalog): ProvidedPage[] {
	return catalogs(context.fixtures)
		.pages(context.now, marketTitle)
		.filter((page) => isFixtureMarketKey(page.key) === fixtures);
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
export function createMarketProvider(catalogs: CatalogSource = getSiteCatalog): PageProvider {
	return {
		id: "markets",
		pages: (context) => marketPages(context, false, catalogs),
		derived: (context) => {
			const catalog = catalogs(context.fixtures);
			if (!context.fixtures && catalog.deployers.some((deployer) => deployer.dex === FIXTURE_DEX)) {
				throw new Error("the fixture deployer is in the catalog with the fixture switch off");
			}
			return marketDirectories(catalog);
		},
	};
}

/** Work package D's fixture market pages over a catalog source (providers/markets-fixtures.ts is the site's). */
export function createMarketFixtureProvider(catalogs: CatalogSource = getSiteCatalog): PageProvider {
	return {
		id: "markets-fixtures",
		fixture: true,
		pages: (context) => marketPages(context, true, catalogs),
		ledger: FIXTURE_MARKET_LEDGER,
	};
}

export const provider: PageProvider = createMarketProvider();

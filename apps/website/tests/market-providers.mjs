// Work package D's page providers for node tests: the providers of providers/markets.ts and
// providers/markets-fixtures.ts only, over the site's catalog built from the market-qa files on disk
// (market-qa-files.mjs). The market tests resolve the registry from these, not from every provider site.ts
// discovers: other work packages' providers may read astro:* modules (work package C's read its content collections),
// which node cannot load (ERR_UNSUPPORTED_ESM_URL_SCHEME), and the market pages and directories depend on no other
// provider's pages. The site's own provider objects read the collection through site-qa.ts (astro:content), so they
// are rebuilt here with the same factories and a node catalog source. Ledger records of other providers' pages are
// ignored by the registry, so the committed ledger is passed as it is.

import { createMarketFixtureProvider, createMarketProvider } from "../src/lib/publication/providers/markets.ts";
import { testSiteCatalog } from "./market-qa-files.mjs";

export const MARKET_PROVIDER_FILES = ["markets.ts", "markets-fixtures.ts"];

export function loadMarketProviders() {
	return [createMarketProvider(testSiteCatalog), createMarketFixtureProvider(testSiteCatalog)];
}

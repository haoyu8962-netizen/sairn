// Work package D's page providers for node tests: providers/markets.ts and providers/markets-fixtures.ts only. The
// market tests resolve the registry from these, not from every provider site.ts discovers: other work packages'
// providers may read astro:* modules (work package C's read its content collections), which node cannot load
// (ERR_UNSUPPORTED_ESM_URL_SCHEME), and the market pages and directories depend on no other provider's pages.
// Ledger records of other providers' pages are ignored by the registry, so the committed ledger is passed as it is.

import { provider as marketFixtures } from "../src/lib/publication/providers/markets-fixtures.ts";
import { provider as markets } from "../src/lib/publication/providers/markets.ts";

export const MARKET_PROVIDER_FILES = ["markets.ts", "markets-fixtures.ts"];

export function loadMarketProviders() {
	return [markets, marketFixtures];
}

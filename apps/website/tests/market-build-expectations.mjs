// What the fixture build of tests/market-pages-build.test.mjs should contain under /markets/, computed the way the
// build computes it: work package D's providers (market-providers.mjs), the ledger the build reads, the fixture
// switch on. Before this
// helper the test resolved its own registry with an empty ledger, so a normal first release (a ledger record for
// markets/btc) made the build differ from the expectation. The build test passes the committed ledger; the provider
// tests pass ledgers of their own to show the expectation follows them.

import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";
import { distFile } from "../src/lib/publication/paths.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { loadMarketProviders } from "./market-providers.mjs";

export async function fixtureBuildPublication(ledger, fixtures = true) {
	return resolvePublication({ providers: loadMarketProviders(), ledger, mode: "build", fixtures });
}

/** The market pages, notices and market directories a publication generates. */
export function ownMarketPages(publication, fixtures = true) {
	const catalog = buildMarketCatalog(siteCatalogInput(fixtures));
	return publication
		.generatedPages()
		.filter((page) => (page.type === "market" && catalog.byKey.has(page.key)) || (page.type === "derived" && page.key.startsWith("markets")));
}

export function expectedMarketFiles(publication, fixtures = true) {
	return ownMarketPages(publication, fixtures)
		.map((page) => distFile(page.path))
		.sort();
}

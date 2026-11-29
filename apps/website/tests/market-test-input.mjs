// Inputs of their own for the market tests that assert states (which page is pending, which batch is closed, which
// contract shares a signature): the committed registry and snapshot with the batch openings and migrations pinned
// here, so opening a batch, adding a migration or a market leaving the snapshot in a reviewed commit changes no
// expectation of these tests (tests/market-config-changes.test.mjs runs them against such commits). Tests of the
// committed configuration itself read src/config/ directly and check rules, not today's values.

import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { FIXTURE_BATCHES, FIXTURE_MIGRATIONS } from "../src/lib/markets/fixtures.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";
import { createMarketFixtureProvider, createMarketProvider } from "../src/lib/publication/providers/markets.ts";

/** Batch 1 open for English from 2026-11-28, batch 2 closed: the state the tests describe. */
export const TEST_BATCHES = [
	{ batch: 1, scope: "batch 1 of the tests", openings: [{ locales: ["en"], on: "2026-11-28", basis: "pinned by the tests" }] },
	{ batch: 2, scope: "batch 2 of the tests", openings: [] },
];

/** The site's catalog input with the tests' batches and no migration but the fixtures'. */
export function pinnedInput(fixtures = false, change = {}) {
	const input = siteCatalogInput(fixtures);
	return {
		...input,
		batches: fixtures ? [...TEST_BATCHES, ...FIXTURE_BATCHES] : TEST_BATCHES,
		migrations: fixtures ? FIXTURE_MIGRATIONS : [],
		...change,
	};
}

export function pinnedCatalog(fixtures = false, change = {}) {
	return buildMarketCatalog(pinnedInput(fixtures, change));
}

/** The market providers over pinned catalogs, built once per fixture switch value. */
export function pinnedProviders(change = {}) {
	const cache = new Map();
	const catalogs = (fixtures) => {
		if (!cache.has(fixtures)) cache.set(fixtures, pinnedCatalog(fixtures, change));
		return cache.get(fixtures);
	};
	return [createMarketProvider(catalogs), createMarketFixtureProvider(catalogs)];
}

/** The plain text of a list of text parts (dictionary.ts marketsParts). */
export function partsText(parts) {
	return parts.map((part) => ("text" in part ? part.text : part.value)).join("");
}

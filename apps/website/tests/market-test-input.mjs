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

/**
 * The snapshot rows of the non-featured contracts the state tests name, frozen from the snapshot fetched
 * 2026-11-28T09:58:01Z. Featured markets must stay in the committed snapshot (structure.ts), these need not: a
 * snapshot refresh after xyz:TSM or xyz:BABA is delisted, or after their volume or fee settings change, would
 * otherwise change these tests' expectations (gate of 2026-11-29). They replace the committed rows or are added back.
 */
export const PINNED_LISTINGS = {
	xyz: [
		{ coin: "xyz:TSM", category: "stocks", displayName: "TSM", szDecimals: 3, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "2583147" },
		{ coin: "xyz:BABA", category: "stocks", displayName: "BABA", szDecimals: 3, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "811707" },
	],
};

function pinnedSnapshot(snapshot) {
	return {
		...snapshot,
		dexes: snapshot.dexes.map((dex) => {
			const pinned = PINNED_LISTINGS[dex.dex];
			if (!pinned) return dex;
			const byCoin = new Map(pinned.map((listing) => [listing.coin, listing]));
			const present = new Set(dex.markets.map((listing) => listing.coin));
			return {
				...dex,
				markets: [
					...dex.markets.map((listing) => byCoin.get(listing.coin) ?? listing),
					...pinned.filter((listing) => !present.has(listing.coin)),
				],
			};
		}),
	};
}

/** The snapshot row a state test reads for a contract, from the pinned snapshot. */
export function pinnedListing(coin, fixtures = false) {
	for (const dex of pinnedSnapshot(siteCatalogInput(fixtures).snapshot).dexes) {
		const listing = dex.markets.find((market) => market.coin === coin);
		if (listing) return listing;
	}
	return null;
}

/** The site's catalog input with the tests' batches, no migration but the fixtures', and the pinned snapshot rows. */
export function pinnedInput(fixtures = false, change = {}) {
	const input = siteCatalogInput(fixtures);
	return {
		...input,
		snapshot: pinnedSnapshot(input.snapshot),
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

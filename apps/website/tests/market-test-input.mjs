// Inputs of their own for the market tests that assert states (which page is pending, which batch is closed, which
// contract shares a signature): the committed registry and snapshot with the batch openings and migrations pinned
// here, so opening a batch, adding a migration or a market leaving the snapshot in a reviewed commit changes no
// expectation of these tests (tests/market-config-changes.test.mjs runs them against such commits). Tests of the
// committed configuration itself read src/config/ directly and check rules, not today's values.

import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { FIXTURE_BATCHES, FIXTURE_MIGRATIONS } from "../src/lib/markets/fixtures.ts";
import { testCatalogInput } from "./market-qa-files.mjs";
import { createMarketFixtureProvider, createMarketProvider } from "../src/lib/publication/providers/markets.ts";

/** Batch 1 open for English from 2026-11-28, batch 2 closed: the state the tests describe. */
export const TEST_BATCHES = [
	{ batch: 1, scope: "batch 1 of the tests", openings: [{ locales: ["en"], on: "2026-11-28", basis: "pinned by the tests" }] },
	{ batch: 2, scope: "batch 2 of the tests", openings: [] },
];

/**
 * The snapshot rows of the contracts the state tests name, frozen from the snapshot fetched 2026-11-28T09:58:01Z: the
 * featured markets and the non-featured xyz:TSM and xyz:BABA. Featured markets must stay in the committed snapshot
 * (structure.ts), the others need not; but a snapshot refresh may change any of their fee settings, margin modes,
 * size decimals or volumes, and the state tests' expectations (which page shares which signature, which fee totals)
 * would change with it (gates of 2026-11-29, tests/market-config-changes.test.mjs). They replace the committed rows
 * or are added back.
 */
export const PINNED_LISTINGS = {
	"": [
		{ coin: "BTC", category: "crypto", displayName: null, szDecimals: 5, onlyIsolated: false, growthMode: false, deployerFeeScale: null, dayNtlVlm: "2962630285" },
		{ coin: "ETH", category: "crypto", displayName: null, szDecimals: 4, onlyIsolated: false, growthMode: false, deployerFeeScale: null, dayNtlVlm: "731351566" },
	],
	xyz: [
		{ coin: "xyz:XYZ100", category: "indices", displayName: "XYZ100", szDecimals: 4, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "327481721" },
		{ coin: "xyz:SNDK", category: "stocks", displayName: "SNDK", szDecimals: 3, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "116264118" },
		{ coin: "xyz:SKHX", category: "stocks", displayName: "SKHYNIX", szDecimals: 3, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "170812777" },
		{ coin: "xyz:JPY", category: "fx", displayName: "USDJPY", szDecimals: 2, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "1039523" },
		{ coin: "xyz:CL", category: "commodities", displayName: "WTIOIL", szDecimals: 3, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "49445039" },
		{ coin: "xyz:BRENTOIL", category: "commodities", displayName: "BRENTOIL", szDecimals: 2, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "68525083" },
		{ coin: "xyz:TSM", category: "stocks", displayName: "TSM", szDecimals: 3, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "2583147" },
		{ coin: "xyz:BABA", category: "stocks", displayName: "BABA", szDecimals: 3, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "811707" },
	],
	io: [
		{ coin: "io:OAI", category: "preipo", displayName: "OPENAI", szDecimals: 3, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "1030220" },
		{ coin: "io:ANTH", category: "preipo", displayName: "ANT", szDecimals: 3, onlyIsolated: false, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "14759307" },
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
	for (const dex of pinnedSnapshot(testCatalogInput(fixtures).snapshot).dexes) {
		const listing = dex.markets.find((market) => market.coin === coin);
		if (listing) return listing;
	}
	return null;
}

/** The site's catalog input with the tests' batches and their contracts, no migration but the fixtures', and the pinned snapshot rows. */
export function pinnedInput(fixtures = false, change = {}) {
	const input = testCatalogInput(fixtures);
	return {
		...input,
		snapshot: pinnedSnapshot(input.snapshot),
		// The contracts of batches 1 and 2 (and of the fixture batches): the states these tests describe. A batch a
		// reviewed commit adds (batch 3, or a test's synthetic one: market-config-copy.mjs) is not theirs.
		registry: input.registry.filter((entry) => [...TEST_BATCHES, ...(fixtures ? FIXTURE_BATCHES : [])].some((batch) => batch.batch === entry.batch)),
		batches: fixtures ? [...TEST_BATCHES, ...FIXTURE_BATCHES] : TEST_BATCHES,
		migrations: fixtures ? FIXTURE_MIGRATIONS : [],
		...change,
	};
}

/**
 * io:ANTH as batch 1 and deployers.ts had it until the exchange reclassified it from preipo to stocks on 2026-12-08: a
 * Pre-IPO entry right after io:OAI whose terms the registry holds (preIpoTermsHeld) while PRE_IPO_TERMS still gives it
 * a unit and a settlement. The pinned snapshot keeps its preipo row, so the state tests read the held-terms rule on it.
 */
export function heldPreIpoChange(fixtures = false) {
	const input = pinnedInput(fixtures);
	const held = {
		coin: "io:ANTH",
		name: "Anthropic",
		referent: "Anthropic PBC",
		sourceUrl: "https://docs.entropy.io/asset-directory/equity-assets",
		readOn: "2026-11-28",
		preIpoTermsHeld:
			"EntropyIO's equity assets page (2026-11-28) quotes it on the share price, while PRE_IPO_TERMS (2026-10-25) gives an implied-valuation unit; the owner decides which holds",
		batch: 1,
	};
	const oai = input.registry.findIndex((entry) => entry.coin === "io:OAI");
	const oaiTerms = input.preIpoTerms.find((terms) => terms.coin === "io:OAI");
	return {
		registry: [...input.registry.slice(0, oai + 1), held, ...input.registry.slice(oai + 1)],
		preIpoTerms: [...input.preIpoTerms, { ...oaiTerms, coin: "io:ANTH", scheduledSettlement: "2028-08-18" }],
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

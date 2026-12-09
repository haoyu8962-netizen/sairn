// The market catalog as the Astro build sees it: siteCatalogInput() over the entries of work package C's market-qa
// collection (src/content/market-qa/, plus the fixture directory while the fixture switch is on; shared contract §5).
// Only the build imports this module (astro:content): the market provider loads it lazily, the market routes
// directly; node tests build the catalog from the same files read from disk (tests/market-qa-files.mjs).

import { getCollection } from "astro:content";
import { isFixtureFile } from "../learn/files.ts";
import { buildMarketCatalog, type MarketCatalog, type MarketQaFile } from "./catalog.ts";
import { siteCatalogInput } from "./site-catalog.ts";

let entries: Promise<{ id: string; filePath?: string; data: MarketQaFile }[]> | undefined;

/**
 * The market-qa files of this build; fixture files only when `fixtures` (the loader reads them only then too). Each
 * keeps its collection id and path (`source`), which buildMarketCatalog checks against its market and locale.
 */
export async function marketQaFiles(fixtures: boolean): Promise<MarketQaFile[]> {
	entries ??= getCollection("market-qa") as unknown as Promise<{ id: string; filePath?: string; data: MarketQaFile }[]>;
	return (await entries)
		.filter((entry) => fixtures || !isFixtureFile(entry.filePath))
		.map((entry) => ({ ...entry.data, source: { id: entry.id, filePath: entry.filePath ?? `market-qa/${entry.id}.json` } }));
}

const catalogs = new Map<boolean, Promise<MarketCatalog>>();

/** The catalog of this build, with or without the fixture markets; built once per switch value. */
export function getSiteCatalog(fixtures: boolean): Promise<MarketCatalog> {
	let catalog = catalogs.get(fixtures);
	if (!catalog) {
		catalog = marketQaFiles(fixtures).then((files) => buildMarketCatalog(siteCatalogInput(fixtures, files)));
		catalogs.set(fixtures, catalog);
	}
	return catalog;
}

// The market-qa files a build reads (work package C's collection, shared contract §5), read from disk for node tests,
// which cannot load astro:content: the same directories as the collection's loader (src/lib/learn/files.ts
// contentBases: src/content/market-qa/, and the fixture directory only with the fixture switch on), each file
// checked by the collection's own schema. tests/market-qa-wiring.test.mjs shows the build renders these files.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { contentBases } from "../src/lib/learn/files.ts";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function jsonFiles(directory) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return jsonFiles(path);
		return entry.name.endsWith(".json") ? [path] : [];
	});
}

/** The market-qa files of a build with the fixture switch at `fixtures`, parsed by the collection's schema. */
export function marketQaFilesOnDisk(fixtures, { websiteRoot = WEBSITE_ROOT, env = {} } = {}) {
	const switches = fixtures ? { ...env, WEBSITE_FIXTURES: "1" } : { ...env, WEBSITE_FIXTURES: undefined };
	return contentBases("market-qa", switches).flatMap((base) =>
		jsonFiles(resolve(websiteRoot, base))
			.sort()
			.map((file) => {
				const parsed = marketQaSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
				if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);
				// The collection's id and path (src/lib/learn/files.ts idWithoutExtension), as site-qa.ts passes them.
				const id = relative(resolve(websiteRoot, base), file).split(sep).join("/").replace(/\.json$/, "");
				return { ...parsed.data, source: { id, filePath: relative(websiteRoot, file).split(sep).join("/") } };
			}),
	);
}

/** siteCatalogInput() over the market-qa files on disk, as the build of that switch value reads them. */
export function testCatalogInput(fixtures) {
	return siteCatalogInput(fixtures, marketQaFilesOnDisk(fixtures));
}

const catalogs = new Map();

/** The site's catalog for node tests (what site-qa.ts builds inside Astro), once per switch value. */
export function testSiteCatalog(fixtures) {
	if (!catalogs.has(fixtures)) catalogs.set(fixtures, buildMarketCatalog(testCatalogInput(fixtures)));
	return catalogs.get(fixtures);
}

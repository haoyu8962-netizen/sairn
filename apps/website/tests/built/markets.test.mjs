// The market pages in the ordinary build (`astro build` → dist/, without WEBSITE_FIXTURES): no fixture market, page
// or text of work package D reaches dist/, the files under /markets/ are exactly the market pages and directories the
// registry generates from the committed ledger, and every one of them keeps the copy rules (markets-html-rules.mjs).

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ledgerJson from "../../src/data/publish-ledger.json" with { type: "json" };
import { buildMarketCatalog } from "../../src/lib/markets/catalog.ts";
import { FIXTURE_COINS, FIXTURE_DEX, FIXTURE_SNAPSHOT_DEX } from "../../src/lib/markets/fixtures.ts";
import { testCatalogInput } from "../market-qa-files.mjs";
import { parseLedger, preflightEnabled } from "../../src/lib/publication/ledger.ts";
import { distFile } from "../../src/lib/publication/paths.ts";
import { resolvePublication } from "../../src/lib/publication/registry.ts";
import { allRuleProblems, marketFacts } from "../markets-html-rules.mjs";
import { loadMarketProviders } from "../market-providers.mjs";
import { parseHtml } from "./html.mjs";

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist");
assert.ok(existsSync(join(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");
const FILES = listFiles(DIST).map((file) => relative(DIST, file));

// No test by the word "fixture" or by a fixture's names and texts (review of the integration branch, 2026-11-30, B
// important 1): a real article or contract may carry any of them (learn/testing-fixture, FIXTUREX). D's fixture
// provider says which pages are fixtures, by its flag: no file of dist/, of any kind, lies at or below one of them.
test("no file of the ordinary build lies at or below a page of D's fixture provider", async () => {
	const publication = await resolvePublication({ providers: loadMarketProviders(), ledger: parseLedger(ledgerJson, { preflight: preflightEnabled() }), mode: "build", fixtures: true });
	const fixturePaths = [...new Set(publication.pages.filter((page) => page.fixture).map((page) => page.path))];
	assert.ok(fixturePaths.length > 5, "D's fixture provider reports its pages");
	assert.ok(fixturePaths.every((path) => path !== "/" && path.endsWith("/") && !/^\/(?:[a-z-]+\/)?markets\/$/.test(path)), "no directory page of the real markets is a fixture's");
	const hits = FILES.map((file) => `/${file.split("\\").join("/")}`).filter((path) => fixturePaths.some((fixture) => path.startsWith(fixture)));
	assert.deepEqual(hits, []);
});

test("the files under /markets/ are the market pages the registry generates from the committed ledger, and keep the rules", async () => {
	const publication = await resolvePublication({
		// Work package D's providers (market-providers.mjs): the pages under /markets/ are theirs alone.
		providers: loadMarketProviders(),
		ledger: parseLedger(ledgerJson, { preflight: preflightEnabled() }),
		mode: "build",
	});
	const catalog = buildMarketCatalog(testCatalogInput(false));
	const generated = publication
		.generatedPages()
		.filter((page) => page.type === "market" || (page.type === "derived" && page.key.startsWith("markets")));
	// Only a locale prefix may come before markets/: /blog/notes/markets/prices/ is a blog post (round 3 re-check).
	const built = FILES.filter((file) => /^(?:[a-z]{2}(?:-[a-z]{4})?\/)?markets\/.*\.html$/.test(file)).sort();
	assert.deepEqual(built, generated.map((page) => distFile(page.path)).sort());
	const { snapshot, migrations } = testCatalogInput(false);
	const markets = marketFacts(snapshot.dexes, migrations);
	for (const page of generated) {
		const document = parseHtml(readFileSync(join(DIST, distFile(page.path)), "utf8"));
		const name = catalog.byKey.get(page.key)?.entry.name;
		assert.deepEqual(allRuleProblems(document, { locale: page.locale, markets, name, migrations }), [], page.path);
	}
});

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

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
import { siteCatalogInput } from "../../src/lib/markets/site-catalog.ts";
import { parseLedger } from "../../src/lib/publication/ledger.ts";
import { distFile } from "../../src/lib/publication/paths.ts";
import { provider as existingProvider } from "../../src/lib/publication/providers/existing.ts";
import { provider as homeProvider } from "../../src/lib/publication/providers/home.ts";
import { provider as marketProvider } from "../../src/lib/publication/providers/markets.ts";
import { resolvePublication } from "../../src/lib/publication/registry.ts";
import { allRuleProblems } from "../markets-html-rules.mjs";
import { parseHtml } from "./html.mjs";

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist");
assert.ok(existsSync(join(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");
const FILES = listFiles(DIST).map((file) => relative(DIST, file));

const FIXTURE_TEXT = [
	FIXTURE_DEX,
	FIXTURE_SNAPSHOT_DEX.fullName,
	FIXTURE_COINS.main,
	...FIXTURE_SNAPSHOT_DEX.markets.map((market) => market.coin),
	"Fixture Stock A",
	"fixture.invalid",
];

test("the ordinary build carries no fixture market page, path or text", () => {
	assert.deepEqual(FILES.filter((file) => /fixture/i.test(file)), []);
	const hits = [];
	for (const file of FILES.filter((name) => /\.(?:html|xml|json|txt|js|css)$/.test(name))) {
		const text = readFileSync(join(DIST, file), "utf8");
		for (const token of FIXTURE_TEXT) if (text.includes(token)) hits.push(`${file}: ${token}`);
	}
	assert.deepEqual(hits, []);
});

test("the files under /markets/ are the market pages the registry generates from the committed ledger, and keep the rules", async () => {
	const publication = await resolvePublication({
		providers: [existingProvider, homeProvider, marketProvider],
		ledger: parseLedger(ledgerJson),
		mode: "build",
	});
	const catalog = buildMarketCatalog(siteCatalogInput(false));
	const generated = publication
		.generatedPages()
		.filter((page) => page.type === "market" || (page.type === "derived" && page.key.startsWith("markets")));
	const built = FILES.filter((file) => /(?:^|\/)markets\/.*\.html$/.test(file)).sort();
	assert.deepEqual(built, generated.map((page) => distFile(page.path)).sort());
	const deployers = Object.fromEntries(catalog.deployers.map((deployer) => [deployer.dex, deployer.fullName]));
	for (const page of generated.filter((entry) => entry.status !== "notice")) {
		const document = parseHtml(readFileSync(join(DIST, distFile(page.path)), "utf8"));
		const name = catalog.byKey.get(page.key)?.entry.name;
		assert.deepEqual(allRuleProblems(document, { locale: page.locale, deployers, name }), [], page.path);
	}
});

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

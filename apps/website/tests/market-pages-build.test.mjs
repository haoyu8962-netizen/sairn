// The market templates in a real `astro build` with the fixture switch on (WEBSITE_FIXTURES=1), into a temporary
// directory; the repository's dist/ is not touched. Checks the generated market pages, directories and notices, the
// copy rules on every one of them, and that each rule check fails on a mutated page (work package D acceptance 1,
// 2, 6, 7, 9, 10 and 11). The expected files come from the providers and the ledger the build itself reads
// (market-build-expectations.mjs). Astro's telemetry is off for this build; nothing leaves the machine.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import ledgerJson from "../src/data/publish-ledger.json" with { type: "json" };
import { formatIsoDate } from "../src/config/copy.ts";
import { PRE_IPO_DOCS, PRE_IPO_TERMS } from "../src/config/deployers.ts";
import { MARKET_REGISTRY } from "../src/config/market-registry.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { FIXTURE_COINS, FIXTURE_DEX, FIXTURE_PRE_IPO_TERMS, FIXTURE_SNAPSHOT_DEX } from "../src/lib/markets/fixtures.ts";
import { testCatalogInput } from "./market-qa-files.mjs";
import { parseLedger } from "../src/lib/publication/ledger.ts";
import { B_FIXTURE_PROVIDERS } from "../src/lib/publication/navigation.ts";
import { distFile } from "../src/lib/publication/paths.ts";
import { byName, findAll, hasAttr, normalizedText, parseHtml } from "./built/html.mjs";
import { expectedMarketFiles, fixtureBuildPublication, ownMarketPages } from "./market-build-expectations.mjs";
import {
	allRuleProblems,
	closedPricingProblems,
	deployerProblems,
	leverageProblems,
	marketFacts,
	pageGroupProblems,
	RULE_SENTENCES,
	riskProblems,
	sharesProblems,
} from "./markets-html-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Inside the website's git-ignored .astro/: Astro writes its prerender bundle next to an outDir within the working
// directory and to the shared .astro/.prerender otherwise, where the plan builds of tests/publication-plan.test.mjs,
// which run at the same time, write theirs.
mkdirSync(join(WEBSITE_ROOT, ".astro"), { recursive: true });
const OUT = mkdtempSync(join(WEBSITE_ROOT, ".astro", "market-pages-"));
// The release manifests of this build (published.json, objects.json; work package B's release-files integration)
// go to a temporary directory of their own, outside OUT, never to apps/website/.release/, where the ordinary build
// and B's dist tests read theirs.
const RELEASE_DIR = mkdtempSync(join(tmpdir(), "market-pages-release-"));
// Its own content cache too (integration, 2026-11-29): with the shared node_modules/.astro, the plan builds of
// tests/publication-plan.test.mjs, running at the same time without the fixture switch, rewrote the content layer's
// data store under this build, and once the page came out without the fixture Q&A of the market-qa collection.
const CACHE_DIR = mkdtempSync(join(tmpdir(), "market-pages-cache-"));
after(() => {
	rmSync(OUT, { recursive: true, force: true });
	rmSync(RELEASE_DIR, { recursive: true, force: true });
	rmSync(CACHE_DIR, { recursive: true, force: true });
});

function build(outDir, env) {
	const script = `const { build } = await import("astro"); await build({ root: ${JSON.stringify(WEBSITE_ROOT)}, outDir: ${JSON.stringify(outDir)}, cacheDir: ${JSON.stringify(CACHE_DIR)}, logLevel: "error" }); process.exit(0);`;
	const clean = { ...process.env };
	for (const name of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE", "WEBSITE_RELEASE_DIR", "NODE_TEST_CONTEXT"]) delete clean[name];
	const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
		cwd: WEBSITE_ROOT,
		env: { ...clean, ASTRO_TELEMETRY_DISABLED: "1", WEBSITE_RELEASE_DIR: RELEASE_DIR, ...env },
		encoding: "utf8",
	});
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
}

try {
	build(OUT, { WEBSITE_FIXTURES: "1" });
} catch (error) {
	// A failed build throws while the file loads, before node:test runs the after() hook: clean up here.
	rmSync(OUT, { recursive: true, force: true });
	rmSync(RELEASE_DIR, { recursive: true, force: true });
	rmSync(CACHE_DIR, { recursive: true, force: true });
	throw error;
}

// The same providers and the same committed ledger as the build (site.ts).
const PUBLICATION = await fixtureBuildPublication(parseLedger(ledgerJson));
const OWN = ownMarketPages(PUBLICATION);
const SNAPSHOT_DEXES = testCatalogInput(true).snapshot.dexes;
const MIGRATIONS = testCatalogInput(true).migrations;
// The static deployer table of the fixture build (DEPLOYER_NAMES with the fixture deployer): the notices name their
// old contracts' deployer from it only (shared contract §2, 2026-11-30).
const DEPLOYER_TABLE = testCatalogInput(true).deployerNames;
const MARKETS = marketFacts(SNAPSHOT_DEXES, MIGRATIONS, DEPLOYER_TABLE);
const EN = RULE_SENTENCES.en;
const read = (path) => readFileSync(join(OUT, distFile(path)), "utf8");
const page = (path) => parseHtml(read(path));
const keyOf = (coin) => `markets/${coin.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
const pathOf = (coin, prefix = "") => `${prefix}/${keyOf(coin)}/`;
const options = (locale = "en", name = undefined) => ({ locale, markets: MARKETS, name, migrations: MIGRATIONS });
// The unit and settlement a Pre-IPO row or page should show, from the configuration (not from today's values).
const usd = (amount) => `US$${BigInt(amount).toLocaleString("en-US")}`;
const valuationText = (terms) => `A price of US$1 stands for ${usd(terms.valuationPerPriceUsd)} of the company's implied valuation`;

function mutate(path, from, to) {
	const html = read(path);
	assert.ok(html.includes(from), `${path} does not contain ${from}`);
	return parseHtml(html.replace(from, to));
}

/** The HTML without the element whose start tag begins at `start` (no element of the same name nested inside). */
function withoutElementAt(html, start) {
	const name = /^<([a-z0-9]+)/.exec(html.slice(start))[1];
	const close = html.indexOf(`</${name}>`, start);
	assert.ok(start >= 0 && close > start);
	return html.slice(0, start) + html.slice(close + name.length + 3);
}

/** The HTML without the first element carrying `attribute` after `from`. */
function withoutMarkedElement(html, attribute, from = 0) {
	const at = html.indexOf(attribute, from);
	assert.ok(at > 0, `no ${attribute} after ${from}`);
	return withoutElementAt(html, html.lastIndexOf("<", at));
}

const ltrTexts = (root) => findAll(root, (element) => element.name === "bdi" && element.attrs.dir === "ltr").map(normalizedText);

test("the fixture build writes its release manifests to a temporary directory, outside its output and .release/", () => {
	// Merge seam with work package B (its release-files integration reads WEBSITE_RELEASE_DIR): a fixture build that
	// wrote apps/website/.release/published.json would race B's dist tests, which read the ordinary build's.
	for (const inside of [OUT, join(WEBSITE_ROOT, ".release"), join(WEBSITE_ROOT, "dist")]) {
		assert.ok(!`${RELEASE_DIR}/`.startsWith(`${inside}/`), `${RELEASE_DIR} lies in ${inside}`);
	}
	assert.ok(existsSync(RELEASE_DIR));
});

test("every generated market page, notice and market directory page is built, and nothing else under /markets/", () => {
	assert.ok(OWN.length >= 15);
	for (const entry of OWN) assert.ok(existsSync(join(OUT, distFile(entry.path))), `${entry.path} is missing`);
	const underMarkets = listFiles(OUT)
		.map((file) => relative(OUT, file))
		.filter((file) => /^(?:[a-z]{2}(?:-[a-z]{4})?\/)?markets\//.test(file) && file.endsWith(".html")); // a locale prefix only (round 3 re-check)
	// Work package B's fixture provider reports market pages too (markets/fixture-alpha, the notice markets/fixture-old),
	// which B's fixture route renders and marks with their provider; they are not D's to expect (integration).
	const bProvider = (file) => B_FIXTURE_PROVIDERS.includes(findAll(parseHtml(readFileSync(join(OUT, file), "utf8")), byName("main"))[0]?.attrs["data-fixture-provider"]);
	const built = underMarkets.filter((file) => !bProvider(file));
	assert.ok(underMarkets.length > built.length, "B's fixture market pages are built next to D's");
	assert.deepEqual(built.sort(), expectedMarketFiles(PUBLICATION));
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.twin)))), false, "a market only its name and volume set apart has no page");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.pending)))), false, "a pending page is not built");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.gone)))), false, "a market gone from the snapshot is suppressed");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.old, "/fr")))), false, "no notice where the target is unavailable");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.oldWithdrawn)))), false, "no notice on a withdrawn old URL");
});

test("the copy rules hold on every built market page, notice and directory page", () => {
	for (const entry of OWN) {
		const market = siteCatalogMarketName(entry.key);
		const problems = allRuleProblems(page(entry.path), options(entry.locale, market));
		assert.deepEqual(problems, [], entry.path);
	}
});

test("the stock page: deployer, own margin mode and fees, not shares, closed pricing, Q&A and a localized terminal link", () => {
	const document = page(pathOf(FIXTURE_COINS.stock));
	const main = findAll(document, byName("main"))[0];
	const text = normalizedText(main);
	assert.match(normalizedText(findAll(document, byName("h1"))[0]), /by Fixture Deployer$/);
	assert.ok(text.includes(`Fixture Deployer deploys and runs this market. ${EN.notReviewedTail}`));
	const listing = FIXTURE_SNAPSHOT_DEX.markets.find((market) => market.coin === FIXTURE_COINS.stock);
	const isolated = findAll(main, (element) => element.attrs["data-fact"] === "Isolated margin only")[0];
	assert.match(normalizedText(isolated), listing.onlyIsolated ? /^Yes$/ : /^No$/);
	// One row per side; the totals of scale 0.25 with growth mode.
	const rows = findAll(main, hasAttr("data-fee-side"));
	assert.deepEqual(rows.map((row) => row.attrs["data-fee-side"]), ["taker", "maker"]);
	assert.equal(ltrTexts(rows[0]).at(-1), "$0.15625");
	assert.equal(ltrTexts(rows[1]).at(-1), "$0.11875");
	// TWAP: the taker protocol fee only, isolated left to right.
	const twap = findAll(main, hasAttr("data-twap"))[0];
	assert.deepEqual(ltrTexts(twap), ["$0.05625"]);
	assert.doesNotMatch(normalizedText(twap), /maker|\$0\.01875/i);
	assert.ok(findAll(main, hasAttr("data-not-shares")).length >= 3, "overview, what-it-is and the fact table");
	assert.equal(findAll(main, hasAttr("data-closed-pricing")).length, 1);
	assert.equal(findAll(main, hasAttr("data-not-ipo")).length, 0);
	// The Q&A comes from the market-qa collection (C's, contract §5): the fixture file's question and answer, as written.
	const qa = findAll(main, (element) => element.attrs.id === "qa-fixture-what-is")[0];
	const qaFile = JSON.parse(readFileSync(join(WEBSITE_ROOT, "tests/fixtures/content/market-qa/fixturedex-stocka/en.json"), "utf8"));
	assert.equal(normalizedText(qa), `${qaFile.items[0].q} ${qaFile.items[0].a}`);
	const jaMain = findAll(page(pathOf(FIXTURE_COINS.stock, "/ja")), byName("main"))[0];
	const jaLink = findAll(jaMain, (element) => element.name === "a" && /utm_source=website/.test(element.attrs.href ?? ""))[0];
	const url = new URL(jaLink.attrs.href);
	assert.equal(url.pathname, `/trade/${FIXTURE_COINS.stock}`);
	assert.deepEqual([url.searchParams.get("lang"), url.searchParams.get("utm_campaign")], ["ja", "ja_markets"]);
	const schemas = findAll(document, (element) => element.name === "script" && element.attrs.type === "application/ld+json").map(
		(script) => JSON.parse(script.children[0].value)["@type"],
	);
	assert.deepEqual(schemas, ["WebPage", "BreadcrumbList"], "no FAQPage for the Q&A");
	assert.ok(text.includes("Data as of"), "the snapshot time instead of a publication date");
	assert.doesNotMatch(text, /Published/);
});

test("the main-dex page has no deployer, not-shares or closed-pricing block; the Pre-IPO page adds its IPO and unit lines", () => {
	const main = findAll(page(pathOf(FIXTURE_COINS.main)), byName("main"))[0];
	for (const marker of ["data-not-reviewed", "data-not-shares", "data-closed-pricing", "data-not-ipo"]) {
		assert.equal(findAll(main, hasAttr(marker)).length, 0, marker);
	}
	assert.equal(findAll(main, (element) => element.attrs.id === "how-it-works").length, 0);
	assert.doesNotMatch(normalizedText(main), /Deployer/);
	const preIpo = findAll(page(pathOf(FIXTURE_COINS.preIpo)), byName("main"))[0];
	const overview = findAll(preIpo, (element) => element.attrs.id === "overview")[0];
	assert.equal(normalizedText(findAll(overview, hasAttr("data-not-ipo"))[0]), EN.notIpo, "in the first paragraph's block");
	assert.equal(findAll(preIpo, hasAttr("data-not-ipo")).length, 3, "overview, what-it-is and the fact table");
	const [fixtureTerms] = FIXTURE_PRE_IPO_TERMS;
	assert.equal(normalizedText(findAll(preIpo, hasAttr("data-unit"))[0]), valuationText(fixtureTerms));
	assert.equal(
		normalizedText(findAll(preIpo, hasAttr("data-settlement"))[0]),
		`If the company has not listed by ${formatIsoDate(fixtureTerms.scheduledSettlement)}, the contract is cash-settled`,
	);
	// The amounts sit whole in left-to-right isolates: US$1 and US$1,000,000,000, not "US$" outside the isolate.
	assert.deepEqual(ltrTexts(findAll(preIpo, hasAttr("data-unit"))[0]), ["US$1", usd(fixtureTerms.valuationPerPriceUsd)]);
});

test("Pre-IPO rows show the unit and the scheduled settlement deployers.ts configures, and nothing it does not", () => {
	const rows = findAll(page("/markets/"), hasAttr("data-market-row"));
	const row = (coin) => rows.find((entry) => entry.attrs["data-market-coin"] === coin);
	const field = (coin, attribute) => findAll(row(coin), hasAttr(attribute)).map(normalizedText);
	const held = new Set(MARKET_REGISTRY.filter((entry) => entry.preIpoTermsHeld).map((entry) => entry.coin));
	// Every configured contract still listed, whatever its date and valuation are by now (review of 2026-11-29).
	const configured = PRE_IPO_TERMS.filter((terms) => MARKETS.get(terms.coin)?.listed);
	assert.ok(configured.some((terms) => !held.has(terms.coin)), "a configured Pre-IPO contract whose terms the pages use");
	for (const terms of configured) {
		if (held.has(terms.coin)) {
			assert.deepEqual([field(terms.coin, "data-unit"), field(terms.coin, "data-settlement")], [[], []], `${terms.coin} is held until the owner decides`);
			continue;
		}
		assert.deepEqual(field(terms.coin, "data-unit"), [valuationText(terms)], terms.coin);
		assert.deepEqual(field(terms.coin, "data-settlement"), [`Scheduled settlement: ${formatIsoDate(terms.scheduledSettlement)}`], terms.coin);
	}
	for (const docs of PRE_IPO_DOCS.filter((entry) => entry.quotedPerShare && MARKETS.get(entry.coin)?.listed)) {
		assert.deepEqual(field(docs.coin, "data-unit"), ["Quoted per share of the company"], docs.coin);
		assert.deepEqual(field(docs.coin, "data-settlement"), [], `${docs.coin}: no settlement date without a source`);
	}
});

test("every answer's anchor exists on the built page and its block has content", () => {
	for (const entry of OWN.filter((candidate) => candidate.type === "market" && candidate.status === "live")) {
		const document = page(entry.path);
		assert.ok(entry.answers.length >= 3, entry.path);
		for (const answer of entry.answers) {
			const target = findAll(document, (element) => element.attrs.id === answer.anchor)[0];
			assert.ok(target, `${entry.path}: no #${answer.anchor}`);
			const heading = findAll(target, (element) => /^h[1-3]$/.test(element.name))[0];
			assert.ok(normalizedText(target).length > normalizedText(heading ?? target).length, `${entry.path}: #${answer.anchor} is empty`);
		}
	}
});

test("the migration notice: 200, noindex, the deployer and not-reviewed, a link to the new page, listed as a notice", () => {
	for (const locale of ["en", "ja"]) {
		const prefix = locale === "en" ? "" : `/${locale}`;
		const document = page(pathOf(FIXTURE_COINS.old, prefix));
		const robots = findAll(document, (element) => element.name === "meta" && element.attrs.name === "robots")[0];
		assert.match(robots.attrs.content, /\bnoindex\b/);
		assert.equal(findAll(document, (element) => element.name === "link" && element.attrs.rel === "canonical").length, 0);
		const target = findAll(document, hasAttr("data-notice-target"))[0];
		assert.equal(target.attrs.href, pathOf(FIXTURE_COINS.stock, prefix));
		const text = normalizedText(findAll(document, byName("main"))[0]);
		assert.ok(text.includes(FIXTURE_SNAPSHOT_DEX.fullName) && text.includes(RULE_SENTENCES[locale].notReviewedTail), locale);
	}
	assert.equal(PUBLICATION.indexablePages().some((entry) => entry.key === keyOf(FIXTURE_COINS.old)), false);
	assert.deepEqual(
		PUBLICATION.notices().filter((entry) => entry.key === keyOf(FIXTURE_COINS.old)).map((entry) => entry.locale),
		["en", "ja"],
	);
});

test("the directory lists every listed market, links own pages and deep-links the rest into the terminal", () => {
	const document = page("/markets/");
	const rows = findAll(document, hasAttr("data-market-row"));
	const listed = SNAPSHOT_DEXES.flatMap((dex) => dex.markets.map((market) => market.coin));
	assert.deepEqual(rows.map((row) => row.attrs["data-market-coin"]).sort(), [...listed].sort());
	for (const row of rows) {
		const coin = row.attrs["data-market-coin"];
		const link = findAll(row, byName("a"))[0];
		if (PUBLICATION.isGenerated(keyOf(coin), "en")) assert.equal(link.attrs.href, pathOf(coin), coin);
		else assert.equal(new URL(link.attrs.href).pathname, `/trade/${coin}`, coin);
	}
	// One card per category that has a listed market, in the display order (rules.ts CATEGORY_CARD_ORDER): the main
	// dex under crypto, HIP-3 markets under their category, HIP-3 crypto and uncategorized markets under none. A
	// category whose markets all leave the snapshot has no card (review of 2026-11-29: three rates markets delisted).
	const order = ["crypto", "stocks", "indices", "commodities", "fx", "pre-ipo", "rates"];
	const present = new Set(
		SNAPSHOT_DEXES.flatMap((dex) =>
			dex.markets.map((market) => (dex.dex === "" ? "crypto" : market.category === "preipo" ? "pre-ipo" : market.category === "crypto" ? null : market.category)),
		),
	);
	const cards = findAll(document, hasAttr("data-category-card")).map((card) => card.attrs["data-category-card"]);
	assert.deepEqual(cards, order.filter((slug) => present.has(slug)));
	const directory = findAll(document, hasAttr("data-market-directory"))[0];
	assert.equal(findAll(directory, byName("nav")).length, 0, "the top-level directory has no extra location trail");
	const schemas = findAll(document, (element) => element.name === "script" && element.attrs.type === "application/ld+json").map(
		(script) => JSON.parse(script.children[0].value),
	);
	assert.deepEqual(schemas.map((schema) => schema["@type"]), ["CollectionPage", "ItemList"]);
	const categoryLinks = findAll(directory, hasAttr("data-category-card")).flatMap((card) => findAll(card, byName("a")));
	assert.deepEqual(schemas[1].itemListElement.map((entry) => [entry.name, new URL(entry.url).pathname]), categoryLinks.map((link) => [normalizedText(link), link.attrs.href]));
});

// The deployer comparison, recounted from the snapshot with an independent multiplier (1 + s below 1, else 2s; 1
// without a scale), each cell compared whole.
function comparisonProblems(document) {
	const dexes = SNAPSHOT_DEXES.filter((dex) => dex.dex !== "");
	const rows = findAll(document, hasAttr("data-deployer-row"));
	const problems = [];
	if (rows.map((row) => row.attrs["data-deployer-row"]).join() !== dexes.map((dex) => dex.dex).join()) problems.push("rows");
	const multiplier = (scale) => {
		if (scale === null || !/^\d+(?:\.\d+)?$/.test(scale)) return "1";
		const s = Number(scale);
		return String(s < 1 ? Math.round((1 + s) * 1e6) / 1e6 : Math.round(2 * s * 1e6) / 1e6);
	};
	for (const row of rows) {
		const dex = dexes.find((entry) => entry.dex === row.attrs["data-deployer-row"]);
		if (!dex) continue;
		const cellOf = (name) => findAll(row, (element) => element.attrs["data-stat"] === name)[0];
		// The scales cell holds one line per scale; the others one text.
		const stat = (name) =>
			name === "scales"
				? findAll(cellOf(name), (element) => element.name === "span" && !hasAttr("data-fee-factor")(element)).map(normalizedText).join(" | ")
				: normalizedText(cellOf(name));
		const total = dex.markets.length;
		const isolated = dex.markets.filter((market) => market.onlyIsolated).length;
		const growth = dex.markets.filter((market) => market.growthMode).length;
		const percent = (count) => `${(Math.round((count * 1000) / total) / 10).toFixed(1)}%`;
		const scales = new Map();
		for (const market of dex.markets) scales.set(market.deployerFeeScale, (scales.get(market.deployerFeeScale) ?? 0) + 1);
		const expected = {
			markets: String(total),
			isolated: `${isolated} of ${total} (${percent(isolated)})`,
			growth: `${growth} of ${total} (${percent(growth)})`,
			scales: [...scales].map(([scale, count]) => `${scale ?? "none"}, multiplier ×${multiplier(scale)}, on ${count}`).join(" | "),
		};
		for (const [name, value] of Object.entries(expected)) {
			if (stat(name) !== value) problems.push(`${dex.dex} ${name}: "${stat(name)}", expected "${value}"`);
		}
		if (!normalizedText(row).includes(dex.fullName)) problems.push(`${dex.dex}: no full name`);
		// Every number and share sits in a left-to-right isolate.
		for (const name of ["markets", "isolated", "growth", "scales"]) {
			const isolatedText = ltrTexts(cellOf(name)).join(" ");
			for (const number of stat(name).match(/×?\d+(?:[.,]\d+)*%?/g) ?? []) {
				if (!isolatedText.includes(number)) problems.push(`${dex.dex} ${name}: ${number} is not isolated`);
			}
		}
	}
	return problems;
}

test("every number of the deployer comparison equals a recount of the snapshot, isolated left to right", () => {
	assert.deepEqual(comparisonProblems(page("/markets/deployers/")), []);
});

// Mutations: each rule check must fail on a page changed the way the rule forbids.
test("R1 fails without a row's deployer or its statement, a card without its statement block, a page or notice without it", () => {
	const directory = read("/markets/");
	const rowStart = directory.indexOf(`data-market-coin="${FIXTURE_COINS.stock}"`);
	// The row's deployer name removed.
	const withoutName = directory.slice(0, rowStart) + directory.slice(rowStart).replace(` ${FIXTURE_SNAPSHOT_DEX.fullName} <span data-row-statements`, " <span data-row-statements");
	assert.match(deployerProblems(parseHtml(withoutName), options()).join("\n"), /the row of fixturedex:STOCKA does not name Fixture Deployer/);
	// The row's own statement removed, the name kept.
	assert.match(deployerProblems(parseHtml(withoutMarkedElement(directory, "data-not-reviewed", rowStart)), options()).join("\n"), /the row of fixturedex:STOCKA names Fixture Deployer without/);
	// The group's statement removed.
	const groupStart = directory.indexOf(`id="stocks-${FIXTURE_DEX}"`);
	assert.match(deployerProblems(parseHtml(withoutMarkedElement(directory, "data-not-reviewed", groupStart)), options()).join("\n"), /the group stocks-fixturedex/);
	// The category card's whole statement paragraph not rendered (MarketDirectory.astro), names and all.
	const card = directory.indexOf('data-category-card="pre-ipo"');
	assert.match(deployerProblems(parseHtml(withoutMarkedElement(directory, "data-not-reviewed", card)), options()).join("\n"), /the category card pre-ipo does not name/);
	// Only the statement removed from the card, the names kept.
	const cardSentence = directory.indexOf(EN.notReviewedTail, card);
	const cardWithoutTail = directory.slice(0, cardSentence) + directory.slice(cardSentence + EN.notReviewedTail.length);
	assert.match(deployerProblems(parseHtml(cardWithoutTail), options()).join("\n"), /the category card pre-ipo names .* without/);
	// The market page's overview statement removed.
	const stock = read(pathOf(FIXTURE_COINS.stock));
	assert.match(deployerProblems(parseHtml(withoutMarkedElement(stock, "data-not-reviewed")), options()).join("\n"), /the overview names Fixture Deployer without/);
	assert.deepEqual(deployerProblems(page(pathOf(FIXTURE_COINS.stock)), options()), []);
	// The notice: the statement removed from the new contract's block, then from the old contract's block; a block
	// removed; the check given no migration for the notice.
	const notice = read(pathOf(FIXTURE_COINS.old));
	assert.deepEqual(deployerProblems(parseHtml(notice), options()), []);
	const newBlock = notice.indexOf(`data-notice-contract="${FIXTURE_COINS.stock}"`);
	const oldBlock = notice.indexOf(`data-notice-contract="${FIXTURE_COINS.old}"`);
	assert.match(
		deployerProblems(parseHtml(withoutMarkedElement(notice, "data-not-reviewed", newBlock)), options()).join("\n"),
		/the migration notice's block of fixturedex:STOCKA does not name Fixture Deployer/,
	);
	assert.match(
		deployerProblems(parseHtml(withoutMarkedElement(notice, "data-not-reviewed", oldBlock)), options()).join("\n"),
		/the migration notice's block of fixturedex:OLDCO does not name Fixture Deployer/,
	);
	assert.match(deployerProblems(parseHtml(withoutElementAt(notice, notice.lastIndexOf("<section", oldBlock))), options()).join("\n"), /no block for the old contract fixturedex:OLDCO/);
	assert.match(deployerProblems(parseHtml(notice), { ...options(), migrations: [] }).join("\n"), /has no migration in the configuration/);
});

test("R1 on category cards counts listed markets only, not the old contract of a migration that left the snapshot", () => {
	// Review of 2026-11-29, round 3: EntropyIO's stocks all delisted, its Pre-IPO kept, io:SNDK → xyz:SNDK converted:
	// the stocks card rightly named only the deployers still listed, and the check reported EntropyIO. Here a deployer
	// still listed with a crypto market only (no card of its own) had a stock converted into the fixture stock.
	const dexes = [...SNAPSHOT_DEXES, { dex: "zzold", fullName: "Zzold Labs", markets: [{ coin: "zzold:COIN", category: "crypto" }] }];
	const migrations = [...MIGRATIONS, { from: "zzold:OLDSTOCK", to: FIXTURE_COINS.stock, on: "2026-11-20", sourceUrl: "https://zzold.invalid/x", readOn: "2026-11-20", fromCategory: "stocks" }];
	const table = { ...DEPLOYER_TABLE, zzold: "Zzold Labs" };
	const facts = marketFacts(dexes, migrations, table);
	assert.deepEqual([facts.get("zzold:OLDSTOCK").listed, facts.get("zzold:OLDSTOCK").deployer], [false, "Zzold Labs"]);
	const directory = page("/markets/");
	assert.deepEqual(deployerProblems(directory, { ...options(), markets: facts, migrations }), []);
	// Listed in stocks, the card must name it.
	const listed = marketFacts([...SNAPSHOT_DEXES, { ...dexes.at(-1), markets: [{ coin: "zzold:OLDSTOCK", category: "stocks" }] }], migrations, table);
	assert.match(deployerProblems(directory, { ...options(), markets: listed, migrations }).join("\n"), /the category card stocks does not name Zzold Labs/);
});

test("R2 fails when not-shares leaves a block that describes the company's contract, or loses half of its sentence", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const html = read(path);
	const name = "Fixture Stock A";
	const marker = `<p data-not-shares class="mt-2 text-sm text-fg-muted">${EN.notShares}</p>`;
	assert.ok(html.includes(marker));
	const moved = html.replace(marker, "").replace('<h2 id="fees-title"', `${marker}<h2 id="fees-title"`);
	assert.match(sharesProblems(parseHtml(moved), options("en", name)).join("\n"), /what-it-is does not say/);
	// The dictionary's overview sentence cut to its first half: the expectation is written in the test, so it fails.
	const shortened = mutate(path, EN.overviewNotShares, "It tracks a reference price.");
	assert.match(sharesProblems(shortened, options("en", name)).join("\n"), /the overview does not say/);
	// The fact table's statement removed.
	const facts = html.indexOf('id="facts"');
	assert.match(sharesProblems(parseHtml(withoutMarkedElement(html, "data-not-shares", facts)), options("en", name)).join("\n"), /the fact table does not say/);
	// A stock row without its statement.
	const directory = read("/markets/");
	const row = directory.indexOf(`data-market-coin="${FIXTURE_COINS.stock}"`);
	assert.match(sharesProblems(parseHtml(withoutMarkedElement(directory, "data-not-shares", row)), options()).join("\n"), /the row of fixturedex:STOCKA does not say/);
	// Pre-IPO: the first paragraph without not-an-IPO-allocation, and a Pre-IPO row without it.
	const preIpo = read(pathOf(FIXTURE_COINS.preIpo));
	assert.match(sharesProblems(parseHtml(withoutMarkedElement(preIpo, "data-not-ipo")), options("en", "Fixture Pre-IPO Company")).join("\n"), /the overview of a Pre-IPO page/);
	const oai = directory.indexOf('data-market-coin="io:OAI"');
	assert.match(sharesProblems(parseHtml(withoutMarkedElement(directory, "data-not-ipo", oai)), options()).join("\n"), /the row of io:OAI does not say "Not an IPO/);
	// A notice: each contract's block says not a share (review of 2026-11-29: the old notice carried no R2 at all).
	const notice = read(pathOf(FIXTURE_COINS.old));
	assert.deepEqual(sharesProblems(parseHtml(notice), options()), []);
	for (const coin of [FIXTURE_COINS.stock, FIXTURE_COINS.old]) {
		const block = notice.indexOf(`data-notice-contract="${coin}"`);
		assert.match(
			sharesProblems(parseHtml(withoutMarkedElement(notice, "data-not-shares", block)), options()).join("\n"),
			new RegExp(`R2: the migration notice's block of ${coin} does not say "Not a share`),
			coin,
		);
	}
	// The checks do not read the markets dictionaries.
	assert.doesNotMatch(readFileSync(join(WEBSITE_ROOT, "tests/markets-html-rules.mjs"), "utf8"), /i18n\/ui\/markets|ui", "markets|"markets", /);
});

test("R4 fails on a 24/7 claim, however marked up, without the closed-market note; R5 on a leverage multiple in any form", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const fees = '<h2 id="fees-title"';
	const claims = [
		"<p>Trade 24/7.</p>",
		"<p>Trade 24/<b>7</b>.</p>",
		"<p>Trade <span>around</span> the clock.</p>",
		// Review of 2026-11-29: these passed the first version.
		"<p>Trade 24 hours a day, seven days a week.</p>",
		"<p>Round-the-clock trading.</p>",
		"<p>Trade round the clock.</p>",
		"<p>Trading 24x7.</p>",
		"<p>The market never closes.</p>",
		// Review of 2026-11-29, round 3: this passed the second version.
		"<p>Trade all day, every day.</p>",
		"<p>Trade day and night.</p>",
		"<p>Open 24 hours, 7 days.</p>",
	];
	for (const claim of claims) {
		assert.match(closedPricingProblems(mutate(path, fees, `${claim}${fees}`), options()).join("\n"), /R4: the block fees/, claim);
	}
	assert.deepEqual(closedPricingProblems(page(path), options()), []);
	for (const claim of [
		"Trade with 20x leverage.",
		"Trade with leverage of 20 times your margin.",
		"Up to 20-fold exposure.",
		"Trade with 2<b>0</b>x leverage.",
		// Review of 2026-11-29: ×20 passed the first version.
		"Trade with ×20 leverage.",
		"Trade with 20× leverage.",
		'Trade with <bdi dir="ltr">×20</bdi> leverage.',
		// Review of 2026-11-29, round 3: this passed the second version.
		"25×. Trade with leverage.",
		"Up to 25x.",
	]) {
		assert.match(leverageProblems(mutate(path, fees, `<p>${claim}</p>${fees}`)).join("\n"), /R5/, claim);
	}
	// The fee multipliers are allowed only as the whole isolate of a marked cell: a leverage claim in such a cell fails.
	const html = read(path);
	const factor = html.indexOf("data-fee-factor");
	assert.ok(factor > 0, "the stock page's fee table marks its multiplier cells");
	const cell = html.indexOf('<bdi dir="ltr">', factor);
	const inCell = html.slice(0, cell) + '<bdi dir="ltr">×20 leverage</bdi>' + html.slice(html.indexOf("</bdi>", cell) + 6);
	assert.match(leverageProblems(parseHtml(inCell)).join("\n"), /R5: "×20"/);
	// Review of 2026-11-29, round 3: the multiplier as the whole isolate, with a leverage word beside it in the cell.
	const besideCell = html.slice(0, cell) + '<bdi dir="ltr">×20</bdi> leverage' + html.slice(html.indexOf("</bdi>", cell) + 6);
	assert.match(leverageProblems(parseHtml(besideCell)).join("\n"), /R5: "×20"/);
	// The same beside a multiplier of the deployer comparison.
	const comparison = read("/markets/deployers/");
	const scale = comparison.indexOf("<span data-fee-factor>");
	assert.ok(scale > 0, "the comparison marks each scale's multiplier");
	const end = comparison.indexOf("</span>", scale) + "</span>".length;
	const besideScale = `${comparison.slice(0, scale)}<span data-fee-factor><bdi dir="ltr">×20</bdi> leverage</span>${comparison.slice(end)}`;
	assert.match(leverageProblems(parseHtml(besideScale)).join("\n"), /R5: "×20"/);
	// The fee factors themselves pass (×0.1 of growth mode, ×2 of a deployer scale).
	const factors = findAll(page(path), hasAttr("data-fee-factor")).map((element) => normalizedText(element));
	assert.ok(factors.length > 0 && factors.every((text) => /^×\d+(?:\.\d+)?$/.test(text)), factors.join(", "));
	assert.match(leverageProblems(mutate(path, "data-fee-factor", "data-fee-unmarked")).join("\n"), /R5: "×/, "an unmarked multiplier cell");
	assert.deepEqual(leverageProblems(page("/markets/deployers/")), [], "the comparison's multipliers sit in marked cells");
	assert.match(leverageProblems(mutate(path, "Contract facts", "Contract facts with cross margin")).join("\n"), /R5/);
	assert.deepEqual(leverageProblems(page(path)), []);
});

test("R6 fails without the risk sentence, outside any group, or with the group moved off the page's main element", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const risk = EN.risk;
	assert.match(riskProblems(mutate(path, risk, ""), options()).join("\n"), /no risk sentence/);
	assert.match(riskProblems(mutate("/markets/", risk, ""), options()).join("\n"), /no risk sentence/);
	assert.match(riskProblems(mutate(path, "data-cta-group", "data-cta-gone"), options()).join("\n"), /outside any \[data-cta-group\]/);
	// The group moved from <main> (MarketPage.astro) to the button's container: the link still sits with the risk
	// sentence, but the page-level group of contract §12 is gone.
	const html = read(path).replace("<main id=\"main\" data-cta-group ", "<main id=\"main\" ").replace('<div class="mt-6 flex flex-col items-start gap-3">', '<div data-cta-group class="mt-6 flex flex-col items-start gap-3">');
	assert.deepEqual(riskProblems(parseHtml(html), options()), [], "the per-link check alone accepts it");
	assert.match(pageGroupProblems(parseHtml(html)).join("\n"), /<main> of a market page or directory does not carry data-cta-group/);
	assert.match(pageGroupProblems(mutate("/markets/", "<section id=\"categories\"", "<section data-cta-group id=\"categories\"")).join("\n"), /carry their own data-cta-group/);
	assert.deepEqual(pageGroupProblems(page(path)), []);
	assert.deepEqual(pageGroupProblems(page("/markets/")), []);
});

test("R8: a multiplier written by hand on the deployer comparison fails the recount", () => {
	const html = read("/markets/deployers/");
	const two = 'multiplier <span data-fee-factor><bdi dir="ltr">×2</bdi></span>';
	assert.ok(html.includes(two));
	assert.match(comparisonProblems(parseHtml(html.replace(two, two.replace("×2", "×9")))).join("\n"), /scales: .*×9.*expected .*×2/);
	assert.match(comparisonProblems(parseHtml(html.replace(/(data-stat="isolated"[^>]*>)<bdi dir="ltr">(\d+)<\/bdi>/, "$1$2"))).join("\n"), /is not isolated/);
});

// R10: copy-contract.test.mjs run on a copy of the tree. The whole module tree it depends on is copied (the website's
// src/, scripts/ and tests/, brand/brand.json and the terminal config it reads), so it runs with the test as it is now
// and with work package F's, which imports its rules from ../scripts/content-rules/english.mjs.
function copyWebsiteTree(fromWebsite, toRoot) {
	const website = join(toRoot, "apps/website");
	for (const directory of ["src", "scripts", "tests"]) {
		if (existsSync(join(fromWebsite, directory))) cpSync(join(fromWebsite, directory), join(website, directory), { recursive: true });
	}
	mkdirSync(join(toRoot, "brand"), { recursive: true });
	cpSync(join(fromWebsite, "../../brand/brand.json"), join(toRoot, "brand/brand.json"));
	mkdirSync(join(toRoot, "apps/terminal/src/config"), { recursive: true });
	cpSync(join(fromWebsite, "../terminal/src/config/hyperliquid.ts"), join(toRoot, "apps/terminal/src/config/hyperliquid.ts"));
	return website;
}

function runR10(website) {
	// Without NODE_TEST_CONTEXT, which would make the inner run report to this one instead of exiting with its result.
	const env = { ...process.env };
	delete env.NODE_TEST_CONTEXT;
	return spawnSync(process.execPath, ["--test", "--test-name-pattern=R10", join(website, "tests/copy-contract.test.mjs")], { encoding: "utf8", env });
}

function r10Mutation(fromWebsite) {
	const root = mkdtempSync(join(tmpdir(), "market-r10-"));
	try {
		const website = copyWebsiteTree(fromWebsite, root);
		const before = runR10(website);
		const template = join(website, "src/components/MarketPage.astro");
		writeFileSync(template, readFileSync(template, "utf8").replace("<MarketQa", "<p>xyz:TSM</p>\n\t<MarketQa"));
		return { before, after: runR10(website) };
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test("R10 fails when a market template writes a dex-prefixed contract code by hand", () => {
	const { before, after } = r10Mutation(WEBSITE_ROOT);
	assert.equal(before.status, 0, `the copied tree passes R10 before the mutation\n${before.stdout}${before.stderr}`);
	assert.notEqual(after.status, 0);
	assert.match(after.stdout, /src\/components\/MarketPage\.astro: \\?"xyz:T/);
});

test("R10's copy runs work package F's layout, where copy-contract.test.mjs imports its rules from ../scripts/content-rules/", () => {
	// Since the integration F's layout is the tree itself (the test above copies it); this one shows the copy is
	// needed: the test file alone cannot load its rules module.
	const testFile = join(WEBSITE_ROOT, "tests/copy-contract.test.mjs");
	assert.match(readFileSync(testFile, "utf8"), /from "\.\.\/scripts\/content-rules\/english\.mjs"/);
	const single = mkdtempSync(join(tmpdir(), "market-r10-single-"));
	try {
		const lone = join(single, "apps/website");
		cpSync(join(WEBSITE_ROOT, "src"), join(lone, "src"), { recursive: true });
		mkdirSync(join(lone, "tests"), { recursive: true });
		cpSync(testFile, join(lone, "tests/copy-contract.test.mjs"));
		mkdirSync(join(single, "brand"), { recursive: true });
		cpSync(join(WEBSITE_ROOT, "../../brand/brand.json"), join(single, "brand/brand.json"));
		const lonely = runR10(lone);
		assert.notEqual(lonely.status, 0);
		assert.match(`${lonely.stdout}${lonely.stderr}`, /ERR_MODULE_NOT_FOUND|Cannot find module/);
	} finally {
		rmSync(single, { recursive: true, force: true });
	}
});

function siteCatalogMarketName(key) {
	const coin = [...MARKETS.keys()].find((candidate) => keyOf(candidate) === key);
	if (coin === undefined) return undefined;
	const catalog = testCatalogInput(true).registry.find((entry) => entry.coin === coin);
	return catalog?.name;
}

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

// The integration branch's first rework (review of 2026-11-29, int-d.md important 1, 2, 4, 5; int-c.md important 5),
// on the built fixture pages: the Q&A's value tokens render as their values, and a market-qa file out of place, for
// an unregistered market or with other anchors than the current English revision fails the build, naming the file.

test("the Q&A's value tokens render as their registered values, isolated, and nothing of the token is left", () => {
	const jaMain = findAll(page(pathOf(FIXTURE_COINS.stock, "/ja")), byName("main"))[0];
	const qa = findAll(jaMain, (element) => element.attrs.id === "qa-fixture-what-is")[0];
	// The reviewer's answer, in D's Japanese fixture file: 基礎手数料は {{value:fee.taker.base}} です。
	assert.match(normalizedText(qa), /基礎手数料は 0\.045% です。$/);
	assert.deepEqual(ltrTexts(qa), ["0.045%"]);
	assert.doesNotMatch(read(pathOf(FIXTURE_COINS.stock, "/ja")), /\{\{value:/);
	// The value counts in the page's fingerprint: the plan's factsHash is the catalog's, which hashes it.
	const catalog = buildMarketCatalog(testCatalogInput(true));
	const withoutToken = buildMarketCatalog({
		...testCatalogInput(true),
		qaFiles: undefined,
		qa: (coin, locale) => {
			const file = testCatalogInput(true).qa(coin, locale);
			return file && coin === FIXTURE_COINS.stock && locale === "ja" ? { ...file, items: file.items.map((item) => ({ ...item, a: item.a.replace(/ 基礎手数料は .*$/, "") })) } : file;
		},
	});
	assert.notEqual(catalog.factsHash(FIXTURE_COINS.stock, "ja"), withoutToken.factsHash(FIXTURE_COINS.stock, "ja"));
});

/** A build of a changed copy of the fixture content (WEBSITE_FIXTURE_CONTENT), expected to fail: its status and output. */
/** A build of a changed copy of the fixture content; `inspect(out)` reads its pages before they are removed. */
function brokenBuild(name, change, inspect = undefined) {
	const content = mkdtempSync(join(tmpdir(), `market-qa-${name}-`));
	const out = mkdtempSync(join(WEBSITE_ROOT, ".astro", `market-qa-${name}-`));
	const cache = mkdtempSync(join(tmpdir(), `market-qa-${name}-cache-`));
	try {
		cpSync(join(WEBSITE_ROOT, "tests/fixtures/content"), content, { recursive: true });
		change(join(content, "market-qa"));
		const script = `const { build } = await import("astro"); await build({ root: ${JSON.stringify(WEBSITE_ROOT)}, outDir: ${JSON.stringify(out)}, cacheDir: ${JSON.stringify(cache)}, logLevel: "error" }); process.exit(0);`;
		const clean = { ...process.env };
		for (const variable of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE", "WEBSITE_RELEASE_DIR", "NODE_TEST_CONTEXT"]) delete clean[variable];
		const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
			cwd: WEBSITE_ROOT,
			env: { ...clean, ASTRO_TELEMETRY_DISABLED: "1", WEBSITE_RELEASE_DIR: join(cache, "release"), WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_CONTENT: content },
			encoding: "utf8",
		});
		const output = `${result.stdout}\n${result.stderr}`;
		if (inspect) inspect(out, { status: result.status, output });
		return { status: result.status, output };
	} finally {
		for (const directory of [content, out, cache]) rmSync(directory, { recursive: true, force: true });
	}
}

const editQa = (path, edit) => writeFileSync(path, `${JSON.stringify(edit(JSON.parse(readFileSync(path, "utf8"))), null, "\t")}\n`);

test("a market-qa file in another market's directory, or for a market the registry does not list, fails the build", () => {
	const result = brokenBuild("place", (root) => {
		// The reviewer's inputs: the English file under not-<market>/en.json, and one named de.json with locale en.
		mkdirSync(join(root, "not-stocka"));
		writeFileSync(join(root, "not-stocka/en.json"), readFileSync(join(root, "fixturedex-stocka/en.json")));
		rmSync(join(root, "fixturedex-stocka/en.json"));
		mkdirSync(join(root, "fixturedex-index"));
		writeFileSync(join(root, "fixturedex-index/de.json"), JSON.stringify({ market: "fixturedex:INDEX", locale: "en", revision: 1, rules: [], claims: [], items: [{ group: "index.what", anchor: "qa-index", q: "What?", a: "An index." }] }));
		// ATOM: in the snapshot, not in the registry.
		mkdirSync(join(root, "atom"));
		writeFileSync(join(root, "atom/en.json"), JSON.stringify({ market: "ATOM", locale: "en", revision: 1, rules: [], claims: [], items: [{ group: "atom.what", anchor: "qa-what-atom", q: "What is ATOM?", a: "A market." }] }));
	});
	assert.notEqual(result.status, 0, "the build succeeded");
	assert.match(result.output, /market-qa\/not-stocka\/en\.json: the Q&A of fixturedex:STOCKA belongs in market-qa\/fixturedex-stocka\/, not market-qa\/not-stocka\//);
	assert.match(result.output, /market-qa\/fixturedex-index\/de\.json: a en file is named en\.json, not de\.json/);
	assert.match(result.output, /market-qa\/atom\/en\.json: market ATOM is not in the market registry/);
});

test("a translation of the current English Q&A with other anchors fails the build", () => {
	const result = brokenBuild("anchors", (root) => {
		// The reviewer's input: English revision 1, Japanese translatedFrom 1, the anchor changed.
		editQa(join(root, "fixturedex-stocka/ja.json"), (data) => ({ ...data, items: data.items.map((item) => ({ ...item, anchor: "qa-review-different" })) }));
	});
	assert.notEqual(result.status, 0, "the build succeeded");
	assert.match(result.output, /market-qa\/fixturedex-stocka\/ja\.json: anchors \[qa-review-different\] differ from the English Q&A's \[qa-fixture-what-is\]/);
});

test("R4 and R5 on the built stock page: a header's 24/7 claim, every minute of every day, and leverage:25X. in the fees", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const fees = '<h2 id="fees-title"';
	// The reviewer's input: a header of its own inside <main>, the closed-market note left in how-it-works.
	const main = read(path).match(/<main\b[^>]*>/)[0];
	assert.match(closedPricingProblems(mutate(path, main, `${main}<header><p>Trade 24/7</p></header>`), options()).join("\n"), /R4: the block header/);
	assert.match(closedPricingProblems(mutate(path, fees, `<p>Trade every minute of every day.</p>${fees}`), options()).join("\n"), /R4: the block fees/);
	// And on xyz:SKHX's kind of fee section: a code-shaped multiple that is no contract.
	assert.match(leverageProblems(mutate(path, fees, `<p>leverage:25X.</p>${fees}`), options()).join("\n"), /R5: "25X"/);
	assert.deepEqual(leverageProblems(page(path), options()), []);
});

// The integration branch's second rework (review of 2026-11-30, int2-d.md important 3, 4, 5 and minor 1), on the built
// fixture pages and in a build of a changed copy of the fixture content.

test("Q&A anchors whose derived ids collide and a Q&A without visible text fail the build", () => {
	const result = brokenBuild("ids", (root) => {
		// The reviewer's inputs: qa-review-btc next to qa-review-btc-title (two id="qa-review-btc-title" on the page),
		// and qa-invisible whose question and answer are a zero-width space; and an answer that is only &#8203;, which
		// the page decodes to the same invisible character (merge of round 2).
		editQa(join(root, "fixturedex-stocka/en.json"), (data) => ({
			...data,
			items: [
				...data.items,
				{ group: "review.one", anchor: "qa-review-btc", q: "First question?", a: "First answer." },
				{ group: "review.two", anchor: "qa-review-btc-title", q: "Second question?", a: "Second answer." },
				{ group: "review.three", anchor: "qa-invisible", q: "​", a: "​" },
				{ group: "review.five", anchor: "qa-invisible-reference", q: "Visible?", a: "&#8203;" },
			],
		}));
	});
	assert.notEqual(result.status, 0, "the build succeeded");
	assert.match(result.output, /fixturedex-stocka\/en\.json: id "qa-review-btc-title" would be written twice on the page \(the heading of qa-review-btc, the section of qa-review-btc-title\)/);
	assert.match(result.output, /fixturedex-stocka\/en\.json: the question of qa-invisible has no visible text/);
	assert.match(result.output, /fixturedex-stocka\/en\.json: the answer of qa-invisible has no visible text/);
	assert.match(result.output, /fixturedex-stocka\/en\.json: the answer of qa-invisible-reference has no visible text/);
});

// Integration round 3 (C important 3): the collection's schema judges raw HTML as an article's body is judged (C's
// rawHtmlIn(): an HTML node of the Markdown tree Sätteri parses). The reviewer's HTML block fails the build on the
// schema's message; <x-café> is text in CommonMark and shows as written (next test).
test("a Q&A answer that opens an HTML block fails the build", () => {
	const result = brokenBuild("tag", (root) => {
		editQa(join(root, "fixturedex-stocka/en.json"), (data) => ({
			...data,
			items: [...data.items, { group: "review.four", anchor: "qa-block", q: "What is it?", a: "<div title==value>" }],
		}));
	});
	assert.notEqual(result.status, 0, "the build succeeded");
	assert.match(result.output, /market-qa → fixturedex-stocka\/en\*\* data does not match collection schema/);
	assert.match(result.output, /raw HTML "<div title==value>": questions and answers are plain text/);
});

// Merge of round 2: C's splitTokens() now hands D's template decoded text (round 2, C important 4), and D's catalog
// takes CommonMark's complete-tag definition from C (no `<` + letter rule of its own): "A &copy; B &amp; C." shows
// as "A © B & C.", escaped once, and "x <y and y stays positive." builds and shows as written.
test("a built Q&A shows character references decoded once and an unclosed `<y` as text", () => {
	let html = null;
	const result = brokenBuild(
		"text",
		(root) => {
			// In every language of the market, so a translation of the current English revision keeps its anchors.
			for (const name of readdirSync(join(root, "fixturedex-stocka"))) {
				editQa(join(root, "fixturedex-stocka", name), (data) => ({
					...data,
					items: [
						...data.items,
						{ group: "review.copy", anchor: "qa-review-copy", q: "Which signs?", a: "A &copy; B &amp; C." },
						{ group: "review.less", anchor: "qa-review-less", q: "Is it plain text?", a: "x <y and y stays positive." },
						// Integration round 3 (C important 3): text in CommonMark, so text on the page.
						{ group: "review.cafe", anchor: "qa-review-cafe", q: "Is it a tag?", a: "A perpetual. <x-café>Note</x-café>" },
						{ group: "review.tokyo", anchor: "qa-review-tokyo", q: "Is it a tag?", a: "A perpetual. <x-東京>Note</x-東京>" },
						{ group: "review.compare", anchor: "qa-review-compare", q: "Is it a tag?", a: "x <y ≤ z > w" },
						{ group: "review.japanese", anchor: "qa-review-japanese", q: "Is it a tag?", a: "Compare <日本語>." },
					],
				}));
			}
		},
		(out, { status }) => {
			if (status === 0) html = readFileSync(join(out, distFile(pathOf(FIXTURE_COINS.stock))), "utf8");
		},
	);
	assert.equal(result.status, 0, result.output);
	const document = parseHtml(html);
	const answer = (id) => {
		const section = findAll(document, (element) => element.attrs?.id === id)[0];
		assert.ok(section, `${id} is on the page`);
		return normalizedText(findAll(section, byName("p"))[0]);
	};
	assert.equal(answer("qa-review-copy"), "A © B & C.");
	assert.ok(html.includes("A © B &amp; C."), "the ampersand is escaped exactly once in the HTML");
	assert.equal(answer("qa-review-less"), "x <y and y stays positive.");
	assert.ok(html.includes("x &lt;y and y stays positive."), "the less-than sign is escaped once");
	for (const [id, text] of [
		["qa-review-cafe", "A perpetual. <x-café>Note</x-café>"],
		["qa-review-tokyo", "A perpetual. <x-東京>Note</x-東京>"],
		["qa-review-compare", "x <y ≤ z > w"],
		["qa-review-japanese", "Compare <日本語>."],
	]) {
		assert.equal(answer(id), text, `${id} shows as written`);
		assert.ok(html.includes(text.replaceAll("<", "&lt;").replaceAll(">", "&gt;")) || html.includes(text.replaceAll("<", "&lt;")), `${id}: escaped, no element`);
	}
	assert.equal(findAll(document, (element) => element.name === "x-café" || element.name === "x-東京" || element.name === "日本語").length, 0, "no element is made");
});

test("every id of a built market page is unique, the Q&A's derived ids included", () => {
	for (const entry of OWN) {
		const ids = findAll(page(entry.path), (element) => element.attrs?.id !== undefined).map((element) => element.attrs.id);
		const repeated = ids.filter((id, index) => ids.indexOf(id) !== index);
		assert.deepEqual(repeated, [], entry.path);
	}
	assert.ok(OWN.length > 3);
});

test("R4 on the built stock page: <p>24/7 trading</p> right after the fee heading; R5: leverage:×25. in the fees", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const html = read(path);
	const heading = html.indexOf('<h2 id="fees-title"');
	assert.ok(heading > 0, "the fee heading");
	const close = html.indexOf("</h2>", heading) + "</h2>".length;
	const after = (insert) => parseHtml(`${html.slice(0, close)}${insert}${html.slice(close)}`);
	// The reviewer's input: the closed-market note stays in how-it-works; the fee section's own text claims 24/7.
	assert.match(closedPricingProblems(after("<p>24/7 trading</p>"), options()).join("\n"), /R4: the block fees claims 24\/7 trading/);
	assert.match(closedPricingProblems(after("<p>Trade 24/7</p>"), options()).join("\n"), /R4: the block fees/);
	// The reviewer's input: a multiplication sign right after a colon, then the other punctuation around it.
	for (const [text, expected] of [
		["leverage:×25.", "×25"],
		["leverage: ×25.", "×25"],
		["leverage;×25", "×25"],
		["(×25)", "×25"],
		["leverage:25×.", "25×"],
		["leverage:x25.", "x25"],
		["leverage-x25", "x25"],
		["leverage:25x.", "25x"],
	]) {
		assert.match(leverageProblems(after(`<p>${text}</p>`), options()).join("\n"), new RegExp(`R5: "${expected}"`), text);
	}
	assert.deepEqual(closedPricingProblems(page(path), options()), []);
	assert.deepEqual(leverageProblems(page(path), options()), []);
});

// Work package D on the integration branch, first rework (review of 2026-11-29, int-d.md): each input of the review
// that does not need a build. The built inputs are in tests/market-pages-build.test.mjs (Q&A, R4, R5 on the fixture
// pages) and tests/market-first-release.test.mjs (the first market released, ordinary build).
//   - important 3: a deployer that has left the snapshot with its last contract keeps its full name and the
//     not-reviewed statement on the migration notice, from the static deployer table; without an entry there the
//     configuration check fails;
//   - important 4: R5 blanks only real contract codes, so "leverage:25X." is reported again, as D's 0f476bc3 did;
//   - important 5: R4 holds the claim to its own block, a <header> in <main> included; "every minute of every day";
//   - minor 2: a real contract FIXTUREX is the real provider's, not the fixture provider's;
//   - blocker: the directory's table link is the one terminal link that may be no .btn, and only where it belongs.

import assert from "node:assert/strict";
import test from "node:test";
import { BRAND_NAME } from "../src/config/brand.ts";
import { DEPLOYER_NAMES } from "../src/config/deployers.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { noticeView } from "../src/lib/markets/views.ts";
import { createMarketFixtureProvider, createMarketProvider } from "../src/lib/publication/providers/markets.ts";
import { directoryLinkProblem } from "./built/button-rules.mjs";
import { findAll, parseHtml } from "./built/html.mjs";
import { testCatalogInput } from "./market-qa-files.mjs";
import { closedPricingProblems, deployerProblems, leverageProblems, marketFacts, RULE_SENTENCES } from "./markets-html-rules.mjs";

const NOW = new Date("2026-11-29T00:00:00Z");
const COMMON = (key, params = {}) => ({ "risk.sentence": RULE_SENTENCES.en.risk, "date.dataAsOf": `Data as of ${params.time}` })[key];
const viewContext = (catalog, locale = "en") => ({ locale, catalog, isGenerated: () => true, common: COMMON });

// The reviewer's premise (int-d.md, important 3): a deployer with one stock, Zzsyn Markets, whose last contract leaves
// the snapshot and migrates to xyz:SNDK with fromCategory "stocks".
const ZZSYN = { dex: "zzsyn", fullName: "Zzsyn Markets" };
const OLD = "zzsyn:SYN1";
const MIGRATION = { from: OLD, to: "xyz:SNDK", on: "2026-11-20", sourceUrl: "https://docs.zzsyn.invalid/x", readOn: "2026-11-20", fromCategory: "stocks" };

function zzsynInput(deployerNames) {
	const input = testCatalogInput(false);
	const entry = { coin: OLD, name: "Zzsyn One", referent: "Zzsyn One Inc.", sourceUrl: "https://docs.zzsyn.invalid/s", readOn: "2026-11-20", unit: { code: "usd-per-share" }, batch: 1 };
	return { ...input, registry: [...input.registry, entry], migrations: [...input.migrations, MIGRATION], deployerNames };
}

test("a migration notice names the deployer that left the snapshot, from the static deployer table, with the statement", () => {
	const catalog = buildMarketCatalog(zzsynInput({ ...DEPLOYER_NAMES, [ZZSYN.dex]: ZZSYN.fullName }));
	assert.equal(catalog.byCoin.get(OLD).listing, null, "the old contract has left the snapshot");
	const view = noticeView(viewContext(catalog), "markets/zzsyn-syn1", "markets/xyz-sndk");
	const old = view.contracts.find((contract) => contract.role === "old");
	assert.equal(old.deployer, ZZSYN.fullName);
	assert.equal(old.notReviewed, `${ZZSYN.fullName} deploys and runs this market. ${BRAND_NAME} is the interface and does not review these markets.`);
	assert.equal(old.notShares, "Not a share; gives no ownership.");
	assert.ok(view.textParts.some((part) => "param" in part && part.param === "deployer" && part.value === ZZSYN.fullName), "the notice's sentence names it");
	// The rule check knows the name from the same table: the old contract's block must carry it with the statement.
	const markets = marketFacts(testCatalogInput(false).snapshot.dexes, [MIGRATION], { ...DEPLOYER_NAMES, [ZZSYN.dex]: ZZSYN.fullName });
	assert.equal(markets.get(OLD).deployer, ZZSYN.fullName);
	const notice = (oldBlock) =>
		parseHtml(
			`<main data-migration-notice data-market-coin="${OLD}"><section data-notice-contract="xyz:SNDK">XYZ deploys and runs this market. ${RULE_SENTENCES.en.notReviewedTail} Not a share; gives no ownership.</section><section data-notice-contract="${OLD}">${oldBlock}</section></main>`,
		);
	assert.deepEqual(deployerProblems(notice(`${old.notReviewed} ${old.notShares}`), { locale: "en", markets, migrations: [MIGRATION] }), []);
	// The reviewer's built notice: the old side with the code and the not-shares statement only.
	assert.match(deployerProblems(notice(`${OLD} Not a share; gives no ownership.`), { locale: "en", markets, migrations: [MIGRATION] }).join("\n"), /R1: the migration notice's block of zzsyn:SYN1 does not name Zzsyn Markets/);
});

test("a migration from a deployer neither the snapshot nor the static deployer table knows fails the configuration check", () => {
	assert.throws(() => buildMarketCatalog(zzsynInput(DEPLOYER_NAMES)), /migration zzsyn:SYN1 → xyz:SNDK: deployer zzsyn is neither in the snapshot nor in the static deployer table/);
	// The table and the snapshot agree on every listed deployer; a name that differs fails too.
	const snapshotNames = Object.fromEntries(testCatalogInput(false).snapshot.dexes.filter((dex) => dex.dex !== "").map((dex) => [dex.dex, dex.fullName]));
	for (const [dex, name] of Object.entries(DEPLOYER_NAMES)) if (snapshotNames[dex]) assert.equal(name, snapshotNames[dex], dex);
	assert.throws(() => buildMarketCatalog({ ...testCatalogInput(false), deployerNames: { ...DEPLOYER_NAMES, xyz: "XYZ Labs" } }), /deployer xyz: the snapshot names it "XYZ", the static deployer table "XYZ Labs"/);
	// The site's input passes the table.
	assert.deepEqual(testCatalogInput(false).deployerNames, DEPLOYER_NAMES);
});

const feesPage = (fees) =>
	parseHtml(`<main data-market-page data-market-coin="xyz:SKHX" data-cta-group><section id="fees"><h2 id="fees-title">Fees</h2>${fees}</section></main>`);

test("R5 blanks only real contract codes: leverage:25X. is a multiple again", () => {
	// The reviewer's input on xyz:SKHX's fee section: the integration's check blanked it as a contract code.
	assert.match(leverageProblems(feesPage("<p>leverage:25X.</p>")).join("\n"), /R5: "25X"/);
	assert.match(leverageProblems(feesPage("<p>max:25X</p>")).join("\n"), /R5/);
	// A code of the snapshot and a code with a known deployer's prefix stay names: no multiple read into them.
	assert.deepEqual(leverageProblems(feesPage('<p>NIFTY 50 <bdi dir="ltr">xyz:NIFTY</bdi> XYZ</p>'), { locale: "ja" }), []);
	assert.deepEqual(leverageProblems(feesPage("<p>xyz:XYZ100 and xyz:SKHX</p>")), []);
	// A code a caller's markets know (a fixture dex) is a name too.
	const markets = marketFacts([{ dex: "fixturedex", fullName: "Fixture Deployer", markets: [{ coin: "fixturedex:25X", category: "stocks" }] }]);
	assert.match(leverageProblems(feesPage("<p>fixturedex:25X</p>")).join("\n"), /R5: "25X"/, "unknown without the caller's markets");
	assert.deepEqual(leverageProblems(feesPage("<p>fixturedex:25X</p>"), { markets }), []);
});

test("R4: a 24/7 claim needs the closed-market note in its own block, not elsewhere in <main>", () => {
	const note = RULE_SENTENCES.en.closedPricing;
	const page = (header) =>
		parseHtml(`<main data-market-page data-cta-group>${header}<section id="how-it-works"><h2>How it works</h2><p data-closed-pricing>${note}</p></section><section id="fees"><h2 id="fees-title">Fees</h2></section></main>`);
	// The reviewer's input: a header of its own in <main>, the note left in how-it-works.
	assert.match(closedPricingProblems(page("<header><p>Trade 24/7</p></header>"), { locale: "en" }).join("\n"), /R4: the block header claims 24\/7 trading/);
	// A claim right in <main> is <main>'s, whose own text has no note.
	assert.match(closedPricingProblems(page("<p>Trade 24/7</p>"), { locale: "en" }).join("\n"), /R4: the block main/);
	// In the block of the note it passes; across a sibling section it does not.
	const inBlock = parseHtml(`<main data-cta-group><section id="how-it-works"><p>Trade 24/7.</p><p>${note}</p></section></main>`);
	assert.deepEqual(closedPricingProblems(inBlock, { locale: "en" }), []);
	const sibling = parseHtml(`<main data-cta-group><section id="fees"><p>Trade 24/7.</p></section><section id="how-it-works"><p>${note}</p></section></main>`);
	assert.match(closedPricingProblems(sibling, { locale: "en" }).join("\n"), /R4: the block fees/);
	// A nested block does not lend its note to the block around it.
	const nested = parseHtml(`<main data-cta-group><section id="fees"><p>Trade 24/7.</p><section id="inner"><p>${note}</p></section></section></main>`);
	assert.match(closedPricingProblems(nested, { locale: "en" }).join("\n"), /R4: the block fees/);
	// The reviewer's second input, in the fee section.
	const minute = parseHtml(`<main data-cta-group><section id="fees"><p>Trade every minute of every day.</p></section></main>`);
	assert.match(closedPricingProblems(minute, { locale: "en" }).join("\n"), /R4: the block fees/);
	// Markup inside one block still reads as one claim.
	const marked = parseHtml(`<main data-cta-group><header><p>Trade 24/<b>7</b></p></header></main>`);
	assert.match(closedPricingProblems(marked, { locale: "en" }).join("\n"), /R4: the block header/);
});

test("a real contract FIXTUREX is the real market provider's page; the fixture provider reports only the overlay's markets", async () => {
	// The reviewer's input: a main-dex market FIXTUREX with a valid registry entry and snapshot row.
	const input = testCatalogInput(false);
	const listing = { coin: "FIXTUREX", category: "crypto", displayName: null, szDecimals: 2, onlyIsolated: true, growthMode: false, deployerFeeScale: "7", dayNtlVlm: "1000" };
	const snapshot = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => (dex.dex === "" ? { ...dex, markets: [...dex.markets, listing] } : dex)) };
	const entry = { coin: "FIXTUREX", name: "Fixturex", referent: "FIXTUREX", sourceUrl: "https://example.invalid/fixturex", readOn: "2026-11-28", batch: 1 };
	const catalog = buildMarketCatalog({ ...input, snapshot, registry: [...input.registry, entry] });
	assert.equal(catalog.eligibility("FIXTUREX", "en", NOW).eligible, true, "English meets the single-page conditions");
	const context = { mode: "plan", now: NOW, fixtures: false };
	const real = await createMarketProvider(() => catalog).pages(context);
	assert.equal(real.filter((page) => page.key === "markets/fixturex").length, 10, "the real provider reports it in all ten locales");
	assert.equal((await createMarketFixtureProvider(() => catalog).pages(context)).length, 0, "no fixture market in an ordinary catalog");
	// With the fixture overlay, the fixture provider reports exactly the overlay's markets.
	const fixtures = buildMarketCatalog(testCatalogInput(true));
	const fixturePages = await createMarketFixtureProvider(() => fixtures).pages({ ...context, fixtures: true });
	assert.deepEqual([...new Set(fixturePages.map((page) => page.coin))].sort(), [...testCatalogInput(true).fixtureCoins].sort());
	const realPages = await createMarketProvider(() => fixtures).pages({ ...context, fixtures: true });
	assert.equal(realPages.some((page) => testCatalogInput(true).fixtureCoins.includes(page.coin)), false);
});

test("the directory's table link is exempt from the button rules only in a market row of a directory's table", () => {
	const href = "https://app.example.invalid/trade/ETH?utm_source=website&utm_content=directory_eth";
	const row = (link) =>
		findAll(parseHtml(`<main data-market-directory data-cta-group><table><tbody><tr data-market-row data-market-coin="ETH"><td>${link}</td></tr></tbody></table></main>`), (element) => element.name === "a")[0];
	assert.equal(directoryLinkProblem(row(`<a href="${href}" data-directory-link>Open in terminal</a>`)), null);
	// A real call to action never carries the marker, so it stays held to .btn: a link without it is no exemption.
	assert.equal(directoryLinkProblem(row(`<a href="${href}">Open in terminal</a>`)), null, "no marker, no exemption: the button rules apply");
	const outside = findAll(parseHtml(`<main data-market-page><section><a href="${href}" data-directory-link>Trade</a></section></main>`), (element) => element.name === "a")[0];
	assert.match(directoryLinkProblem(outside), /outside a market row of a market directory's table/);
	assert.match(directoryLinkProblem(row(`<a href="${href.replace("directory_eth", "hero_market")}" data-directory-link>Trade</a>`)), /slot hero_market, not directory_eth of its row/);
	assert.match(directoryLinkProblem(row(`<a href="${href}" data-directory-link data-own-page>Open</a>`)), /data-directory-link and data-own-page/);
});

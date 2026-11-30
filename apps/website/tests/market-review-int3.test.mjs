// Work package D (with B important 4) on the integration branch, third rework (reviews of 2026-11-30, int3-d.md and
// int3-b.md; shared contract §2 as the coordinating session changed it on 2026-11-30):
//   - B important 4 and D important 2: a migration's old contract names its deployer from the static deployer table
//     (src/config/deployers.ts) only: the configuration check fails without an entry there even while the snapshot
//     lists the dex, and the built-page rule takes the name from the table only; once the old contract has left the
//     snapshot, fromCategory missing or null fails the configuration check, and the rule reports a notice of an old
//     contract without a category; a stock's notice carries R2's "not a share, no ownership";
//   - D important 5: R4 reads only what a reader sees (scripts/content-rules/visible.mjs): a hidden closed-market note
//     is no disclosure.
// Every input of the two reviews is here; the copy build of D important 2's combined input runs the real build.

import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { DEPLOYER_NAMES } from "../src/config/deployers.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { noticeView } from "../src/lib/markets/views.ts";
import { parseHtml } from "./built/html.mjs";
import { addMigration, buildCopy, copyOfWebsite, delist, edit, openBatch, release, run } from "./market-config-copy.mjs";
import { testCatalogInput } from "./market-qa-files.mjs";
import { closedPricingProblems, deployerProblems, marketFacts, RULE_SENTENCES, sharesProblems } from "./markets-html-rules.mjs";

const EN = RULE_SENTENCES.en;
const COMMON = (key, params = {}) => ({ "risk.sentence": EN.risk, "date.dataAsOf": `Data as of ${params.time}` })[key];
const viewContext = (catalog, locale = "en") => ({ locale, catalog, isGenerated: () => true, common: COMMON });
const WITHOUT_XYZ = Object.fromEntries(Object.entries(DEPLOYER_NAMES).filter(([dex]) => dex !== "xyz"));
const migration = (from, to, fromCategory) => ({ from, to, on: "2026-11-20", sourceUrl: "https://docs.trade.xyz/review", readOn: "2026-11-20", ...(fromCategory === undefined ? {} : { fromCategory }) });

/** The site's catalog input with `coins` left out of the snapshot (each dex keeps its other markets) and `changes`. */
function input({ delisted = [], migrations = [], deployerNames = DEPLOYER_NAMES } = {}) {
	const base = testCatalogInput(false);
	const snapshot = { ...base.snapshot, dexes: base.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.filter((market) => !delisted.includes(market.coin)) })) };
	for (const coin of delisted) assert.ok(base.snapshot.dexes.some((dex) => dex.markets.some((market) => market.coin === coin)), `${coin} is listed before`);
	assert.ok(snapshot.dexes.find((dex) => dex.dex === "xyz").markets.length > 0, "xyz keeps other markets");
	return { ...base, snapshot, migrations: [...base.migrations, ...migrations], deployerNames };
}

/** A migration notice of `from` → `to`: each contract's block with the sentences given. */
const notice = (from, to, oldBlock, newBlock = `XYZ deploys and runs this market. ${EN.notReviewedTail} ${EN.rowNotShares}`) =>
	parseHtml(
		`<main data-migration-notice data-market-coin="${from}"><section data-notice-contract="${to}">${newBlock}</section><section data-notice-contract="${from}">${oldBlock}</section></main>`,
	);

test("B important 4: xyz:TSM → xyz:SNDK with xyz:TSM delisted and xyz taken out of the static table fails the configuration check", () => {
	// The reviewer's input (int3-b.md): the old contract out of the snapshot, xyz's other contracts kept, xyz deleted
	// from DEPLOYER_NAMES. The snapshot still names XYZ; it does not stand in for the table.
	const tsm = migration("xyz:TSM", "xyz:SNDK", "stocks");
	assert.throws(() => buildMarketCatalog(input({ delisted: ["xyz:TSM"], migrations: [tsm], deployerNames: WITHOUT_XYZ })), /migration xyz:TSM → xyz:SNDK: deployer xyz is not in the static deployer table/);
	// The same while xyz:TSM is still listed.
	assert.throws(() => buildMarketCatalog(input({ migrations: [tsm], deployerNames: WITHOUT_XYZ })), /deployer xyz is not in the static deployer table/);
	// The table's entry restores it, and the notice names XYZ from the table.
	const catalog = buildMarketCatalog(input({ delisted: ["xyz:TSM"], migrations: [tsm] }));
	assert.equal(catalog.historicDeployer("xyz:TSM")?.fullName, "XYZ");
	const old = noticeView(viewContext(catalog), "markets/xyz-tsm", "markets/xyz-sndk").contracts.find((contract) => contract.role === "old");
	assert.deepEqual([old.deployer, old.notShares], ["XYZ", EN.rowNotShares]);
});

test("B important 4: the built-page rule names the old contract's deployer from the static table only", () => {
	const tsm = migration("xyz:TSM", "xyz:SNDK", "stocks");
	const delistedDexes = input({ delisted: ["xyz:TSM"] }).snapshot.dexes;
	// The reviewer saw the rule take "XYZ" from the snapshot with xyz deleted from the table.
	const without = marketFacts(delistedDexes, [tsm], WITHOUT_XYZ);
	assert.equal(without.get("xyz:TSM").noticeDeployer, null);
	assert.equal(without.get("xyz:TSM").deployer, null);
	const html = notice("xyz:TSM", "xyz:SNDK", `XYZ deploys and runs this market. ${EN.notReviewedTail} ${EN.rowNotShares}`);
	assert.match(deployerProblems(html, { locale: "en", markets: without, migrations: [tsm] }).join("\n"), /R1: the dex of xyz:TSM is not in the static deployer table/);
	// Still listed: the snapshot's name is the market rows', not the notice's.
	const listed = marketFacts(testCatalogInput(false).snapshot.dexes, [tsm], WITHOUT_XYZ);
	assert.deepEqual([listed.get("xyz:TSM").deployer, listed.get("xyz:TSM").noticeDeployer], ["XYZ", null]);
	assert.match(deployerProblems(html, { locale: "en", markets: listed, migrations: [tsm] }).join("\n"), /R1: the dex of xyz:TSM is not in the static deployer table/);
	// With the table's entry the same notice passes, and a notice without the old side's name fails.
	const facts = marketFacts(delistedDexes, [tsm]);
	assert.equal(facts.get("xyz:TSM").noticeDeployer, "XYZ");
	assert.deepEqual(deployerProblems(html, { locale: "en", markets: facts, migrations: [tsm] }), []);
	assert.match(deployerProblems(notice("xyz:TSM", "xyz:SNDK", EN.rowNotShares), { locale: "en", markets: facts, migrations: [tsm] }).join("\n"), /R1: the migration notice's block of xyz:TSM does not name XYZ/);
});

test("D important 2: xyz:MSTR → xyz:CL with xyz:MSTR delisted fails without xyz in the table, with fromCategory null, and with both", () => {
	// The reviewer's three inputs (int3-d.md): xyz:MSTR out of the snapshot, XYZ's other markets kept.
	const cases = [
		["xyz deleted from the static table", migration("xyz:MSTR", "xyz:CL", "stocks"), WITHOUT_XYZ, /deployer xyz is not in the static deployer table/],
		["fromCategory: null", migration("xyz:MSTR", "xyz:CL", null), DEPLOYER_NAMES, /xyz:MSTR has left the snapshot and the migration's fromCategory is null/],
		["both", migration("xyz:MSTR", "xyz:CL", null), WITHOUT_XYZ, /deployer xyz is not in the static deployer table|fromCategory is null/],
		["fromCategory left out", migration("xyz:MSTR", "xyz:CL"), DEPLOYER_NAMES, /fromCategory is missing/],
	];
	for (const [label, entry, deployerNames, expected] of cases) {
		assert.throws(() => buildMarketCatalog(input({ delisted: ["xyz:MSTR"], migrations: [entry], deployerNames })), expected, label);
	}
	// While xyz:MSTR is listed, null and a missing field take the snapshot's category.
	for (const entry of [migration("xyz:MSTR", "xyz:CL", null), migration("xyz:MSTR", "xyz:CL")]) {
		const catalog = buildMarketCatalog(input({ migrations: [entry] }));
		const old = noticeView(viewContext(catalog), "markets/xyz-mstr", "markets/xyz-cl").contracts.find((contract) => contract.role === "old");
		assert.deepEqual([old.deployer, old.notShares], ["XYZ", EN.rowNotShares], JSON.stringify(entry));
	}
	// Delisted with the category written: the stock's notice says "not a share, no ownership".
	const catalog = buildMarketCatalog(input({ delisted: ["xyz:MSTR"], migrations: [migration("xyz:MSTR", "xyz:CL", "stocks")] }));
	const old = noticeView(viewContext(catalog), "markets/xyz-mstr", "markets/xyz-cl").contracts.find((contract) => contract.role === "old");
	assert.deepEqual([old.deployer, old.notShares], ["XYZ", EN.rowNotShares]);
});

test("D important 2: the built-page rule reports a stock's notice without R2, and an old contract that left the snapshot without a category", () => {
	const dexes = input({ delisted: ["xyz:MSTR"] }).snapshot.dexes;
	const withoutR2 = `XYZ deploys and runs this market. ${EN.notReviewedTail}`;
	const newBlock = `XYZ deploys and runs this market. ${EN.notReviewedTail}`;
	// The reviewer's built notice: both mutations, the old side without "not a share". The rule returned nothing.
	const both = migration("xyz:MSTR", "xyz:CL", null);
	const problems = sharesProblems(notice("xyz:MSTR", "xyz:CL", withoutR2, newBlock), { locale: "en", markets: marketFacts(dexes, [both], WITHOUT_XYZ), migrations: [both] }).join("\n");
	assert.match(problems, /R2: xyz:MSTR has left the snapshot and its migration records no category/);
	assert.match(deployerProblems(notice("xyz:MSTR", "xyz:CL", withoutR2, newBlock), { locale: "en", markets: marketFacts(dexes, [both], WITHOUT_XYZ), migrations: [both] }).join("\n"), /R1: the dex of xyz:MSTR is not in the static deployer table/);
	// With the category recorded, the missing statement itself is reported, and the full notice passes.
	const stocks = migration("xyz:MSTR", "xyz:CL", "stocks");
	const markets = marketFacts(dexes, [stocks]);
	assert.match(sharesProblems(notice("xyz:MSTR", "xyz:CL", withoutR2, newBlock), { locale: "en", markets, migrations: [stocks] }).join("\n"), /R2: the migration notice's block of xyz:MSTR does not say "Not a share; gives no ownership\."/);
	assert.deepEqual(sharesProblems(notice("xyz:MSTR", "xyz:CL", `${withoutR2} ${EN.rowNotShares}`, newBlock), { locale: "en", markets, migrations: [stocks] }), []);
});

test("D important 2, built: the combined input fails the ordinary build of a copy before any notice page is written", async () => {
	// The reviewer's built input: xyz:MSTR (batch 2, opened for English) and xyz:CL released in English, xyz:MSTR
	// delisted (XYZ keeps its other markets), migrated to xyz:CL with fromCategory null, xyz deleted from
	// DEPLOYER_NAMES. The build used to exit 0 with a notice page whose old side lacked "not a share, no ownership".
	const { root, website } = copyOfWebsite();
	try {
		await openBatch(website, 2, ["en"]);
		await release(website, ["xyz:MSTR", "xyz:CL"]);
		delist(website, ["xyz:MSTR"]);
		addMigration(website, "xyz:MSTR", "xyz:CL", null);
		edit(website, "src/config/deployers.ts", (source) => source.replace('\txyz: "XYZ",\n', ""));
		const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website, root);
		assert.notEqual(build.status, 0, build.output.slice(-2000));
		assert.match(build.output, /migration xyz:MSTR → xyz:CL: (?:deployer xyz is not in the static deployer table|xyz:MSTR has left the snapshot and the migration's fromCategory is null)/);
		// The table's entry back and the category written: the same copy builds.
		edit(website, "src/config/deployers.ts", (source) => source.replace("export const DEPLOYER_NAMES: Readonly<Record<string, string>> = {\n", 'export const DEPLOYER_NAMES: Readonly<Record<string, string>> = {\n\txyz: "XYZ",\n'));
		edit(website, "src/config/market-migrations.ts", (source) => source.replace('"fromCategory":null', '"fromCategory":"stocks"'));
		await buildCopy(root, website);
		const page = parseHtml(readFileSync(join(website, "dist/markets/xyz-mstr/index.html"), "utf8"));
		const migrations = [migration("xyz:MSTR", "xyz:CL", "stocks")];
		const markets = marketFacts(input({ delisted: ["xyz:MSTR"] }).snapshot.dexes, migrations);
		assert.deepEqual([...deployerProblems(page, { locale: "en", markets, migrations }), ...sharesProblems(page, { locale: "en", markets, migrations })], []);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const feesPage = (fees, howItWorks = "") =>
	parseHtml(
		`<main data-market-page data-market-coin="xyz:SKHX" data-cta-group><section id="how-it-works">${howItWorks}</section><section id="fees" aria-labelledby="fees-title"><h2 id="fees-title">Fees</h2>${fees}</section></main>`,
	);

test("D important 5: R4 does not count a hidden closed-market note as disclosure", () => {
	// The reviewer's input: "Trade ２４／７." in the fee section, the standard note only in a hidden paragraph there.
	const claim = "<p>Trade ２４／７.</p>";
	assert.match(closedPricingProblems(feesPage(`${claim}<p hidden data-closed-pricing>${EN.closedPricing}</p>`), { locale: "en" }).join("\n"), /R4: the block fees claims 24\/7 trading/);
	// The same kind: every other way visible.mjs hides an element, and a note inside a closed <details> (not its summary).
	for (const hidden of [
		`<p aria-hidden="true">${EN.closedPricing}</p>`,
		`<p class="note sr-only">${EN.closedPricing}</p>`,
		`<template><p>${EN.closedPricing}</p></template>`,
		`<noscript><p>${EN.closedPricing}</p></noscript>`,
		`<div hidden><span>${EN.closedPricing}</span></div>`,
		`<p><span aria-hidden="true">${EN.closedPricing}</span></p>`,
	]) {
		assert.match(closedPricingProblems(feesPage(`${claim}${hidden}`), { locale: "en" }).join("\n"), /R4: the block fees/, hidden);
	}
	// A <details> is a block of its own: the claim in its summary, the note in its body, shown only while open.
	const details = (open) => feesPage(`<details${open ? " open" : ""}><summary>Trade 24/7.</summary><p>${EN.closedPricing}</p></details>`);
	assert.match(closedPricingProblems(details(false), { locale: "en" }).join("\n"), /R4: the block details claims 24\/7 trading/);
	assert.deepEqual(closedPricingProblems(details(true), { locale: "en" }), []);
	// Shown notes still count: a plain paragraph, the summary of a closed <details>, an inline style (the content
	// security policy blocks inline styles, so visible.mjs does not read them).
	for (const shown of [
		`<p data-closed-pricing>${EN.closedPricing}</p>`,
		`<p style="display:none">${EN.closedPricing}</p>`,
	]) {
		assert.deepEqual(closedPricingProblems(feesPage(`${claim}${shown}`), { locale: "en" }), [], shown);
	}
	assert.deepEqual(closedPricingProblems(feesPage(`<details><summary>Trade 24/7. ${EN.closedPricing}</summary><p>More</p></details>`), { locale: "en" }), []);
	// A claim nobody sees is no claim: a hidden section, or a hidden paragraph, with no note anywhere.
	assert.deepEqual(closedPricingProblems(feesPage("<p hidden>Trade 24/7.</p>"), { locale: "en" }), []);
	assert.deepEqual(closedPricingProblems(parseHtml('<main data-market-page><section id="x" hidden><p>Trade 24/7.</p></section></main>'), { locale: "en" }), []);
});

test("round 3 check, D minor 3: a statement R1 or R2 requires does not count when the reader cannot see it", () => {
	const dexes = input({ delisted: ["xyz:MSTR"] }).snapshot.dexes;
	const stocks = migration("xyz:MSTR", "xyz:CL", "stocks");
	const markets = marketFacts(dexes, [stocks]);
	const newBlock = `XYZ deploys and runs this market. ${EN.notReviewedTail}`;
	const shown = `XYZ deploys and runs this market. ${EN.notReviewedTail}`;
	// The reviewer's input: the stock's R2 statement only inside <p hidden> on the old side.
	for (const hidden of [`<p hidden>${EN.rowNotShares}</p>`, `<p aria-hidden="true">${EN.rowNotShares}</p>`, `<span class="sr-only">${EN.rowNotShares}</span>`]) {
		const html = notice("xyz:MSTR", "xyz:CL", `${shown} ${hidden}`, newBlock);
		assert.match(sharesProblems(html, { locale: "en", markets, migrations: [stocks] }).join("\n"), /R2: the migration notice's block of xyz:MSTR does not say/, hidden);
	}
	// The not-reviewed statement hidden next to the deployer's name is R1.
	const hiddenR1 = notice("xyz:MSTR", "xyz:CL", `XYZ deploys and runs this market. <p hidden>${EN.notReviewedTail}</p> ${EN.rowNotShares}`, newBlock);
	assert.match(deployerProblems(hiddenR1, { locale: "en", markets, migrations: [stocks] }).join("\n"), /R1:/);
	// The same attributes on an ancestor of the whole statement (round 3 re-check).
	for (const wrap of [(text) => `<div hidden><p>${text}</p></div>`, (text) => `<div aria-hidden="true"><p>${text}</p></div>`, (text) => `<div class="sr-only"><p>${text}</p></div>`]) {
		const html = notice("xyz:MSTR", "xyz:CL", `${shown} ${wrap(EN.rowNotShares)}`, newBlock);
		assert.match(sharesProblems(html, { locale: "en", markets, migrations: [stocks] }).join("\n"), /R2: the migration notice's block of xyz:MSTR does not say/, wrap("…"));
		// And on an ancestor of the old contract's whole block.
		const block = parseHtml(`<main data-migration-notice data-market-coin="xyz:MSTR"><section data-notice-contract="xyz:CL">${newBlock}</section>${wrap(`</p><section data-notice-contract="xyz:MSTR">${shown} ${EN.rowNotShares}</section><p>`)}</main>`);
		assert.match(sharesProblems(block, { locale: "en", markets, migrations: [stocks] }).join("\n"), /R2: the migration notice's block of xyz:MSTR does not say/, `block: ${wrap("…")}`);
		assert.match(deployerProblems(block, { locale: "en", markets, migrations: [stocks] }).join("\n"), /R1:/, `block R1: ${wrap("…")}`);
	}
	// Shown, both pass.
	assert.deepEqual(sharesProblems(notice("xyz:MSTR", "xyz:CL", `${shown} <p>${EN.rowNotShares}</p>`, newBlock), { locale: "en", markets, migrations: [stocks] }), []);
});

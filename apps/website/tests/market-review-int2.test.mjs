// Work package D on the integration branch, second rework (review of 2026-11-30, int2-d.md and int2-b.md minor 4): each
// input of the review that does not need a build. The built inputs are in tests/market-pages-build.test.mjs (the
// colliding anchors, the invisible Q&A and <x-café> in a fixture build; R4 and R5 on the built stock page).
//   - important 3: the ids the template derives from the Q&A anchors are unique on the page, and a question or an
//     answer without visible text fails, so neither reaches published.json's answers;
//   - important 4: R4 reads a heading and the paragraph after it apart ("<p>24/7 trading</p>" after the fee heading);
//   - important 5: R5 reports a multiplication sign with a number, whatever punctuation stands before it;
//   - minor 1: a `<` followed by a letter of any script is a tag in Q&A text (<x-café>; changed in integration round 3:
//     CommonMark's ASCII tag names, so <x-café> is text);
//   - B minor 4: the static deployer table is read by its own entries only (constructor:SYN1).
// The R10 input (a hard-coded ISO date in a string) is in tests/market-template-source.test.mjs, next to its check.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DEPLOYER_NAMES } from "../src/config/deployers.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
// As a namespace, so that on a commit before this rework each test fails on its own assertion, not the whole file.
import * as qa from "../src/lib/markets/qa.ts";
import { parseHtml } from "./built/html.mjs";
import { testCatalogInput } from "./market-qa-files.mjs";
import { closedPricingProblems, leverageProblems, marketFacts, RULE_SENTENCES } from "./markets-html-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function qaFile(market, locale, items) {
	const slug = market.toLowerCase().replace(/[^a-z0-9]+/g, "-");
	return {
		source: { id: `${slug}/${locale}`, filePath: `src/content/market-qa/${slug}/${locale}.json` },
		market,
		locale,
		revision: 1,
		rules: [],
		claims: [],
		items,
	};
}

const catalogOf = (files) => buildMarketCatalog({ ...testCatalogInput(false), qa: qa.marketQaLookup(files), qaFiles: files });
const failure = (files) => {
	try {
		catalogOf(files);
	} catch (error) {
		return error.message;
	}
	return null;
};
const item = (anchor, q = "Is this a review?", a = "A review answer.") => ({ group: `btc.${anchor}`, anchor, q, a });

test("D important 3: anchors whose derived ids collide on the page fail the build, naming both writers", () => {
	// The reviewer's input: qa-review-btc and qa-review-btc-title in BTC's English file.
	const message = failure([qaFile("BTC", "en", [item("qa-review-btc"), item("qa-review-btc-title")])]);
	assert.match(message, /market-qa\/btc\/en\.json: id "qa-review-btc-title" would be written twice on the page \(the heading of qa-review-btc, the section of qa-review-btc-title\)/);
	// The same pair the other way round, and an anchor that is the heading id of the block.
	assert.match(failure([qaFile("BTC", "en", [item("qa-x-title"), item("qa-x")])]), /id "qa-x-title" would be written twice/);
	// Distinct anchors build, and the template writes exactly qaItemIds() and QA_BLOCK_IDS.
	const catalog = catalogOf([qaFile("BTC", "en", [item("qa-review-btc"), item("qa-review-other")])]);
	assert.deepEqual(catalog.answers("BTC", "en").filter((answer) => answer.anchor.startsWith("qa-")).map((answer) => answer.anchor), ["qa-review-btc", "qa-review-other"]);
	assert.deepEqual(qa.qaItemIds?.("qa-review-btc"), { section: "qa-review-btc", title: "qa-review-btc-title" });
	const template = readFileSync(join(WEBSITE_ROOT, "src/components/MarketQa.astro"), "utf8");
	assert.deepEqual([...template.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]), [...(qa.QA_BLOCK_IDS ?? [])]);
	assert.deepEqual([...template.matchAll(/\bid=\{([^}]+)\}/g)].map((match) => match[1]), ["qaItemIds(item.anchor).section", "qaItemIds(item.anchor).title"]);
	assert.doesNotMatch(template, /-title`/, "no id built by hand next to qaItemIds()");
});

test("D important 3: a question or an answer without visible text fails the build and never reaches the answers", () => {
	// The reviewer's input: qa-invisible with q and a both U+200B.
	const message = failure([qaFile("BTC", "en", [item("qa-review-btc"), item("qa-invisible", "​", "​")])]);
	assert.match(message, /market-qa\/btc\/en\.json: the question of qa-invisible has no visible text/);
	assert.match(message, /market-qa\/btc\/en\.json: the answer of qa-invisible has no visible text/);
	// Other unseen characters: spaces of every kind, soft hyphen, bidi marks, a word joiner, a control.
	for (const unseen of [" ", "  ", "­", "‎‏", "⁠", "\u0007", "﻿"]) {
		assert.equal(qa.hasVisibleText?.(unseen), false, JSON.stringify(unseen));
		assert.match(failure([qaFile("BTC", "en", [item("qa-blank", "Visible?", unseen)])]), /the answer of qa-blank has no visible text/, JSON.stringify(unseen));
	}
	// A value token alone shows its value; any letter or digit is visible.
	assert.equal(qa.hasVisibleText?.("{{value:fee.taker.base}}"), true);
	assert.equal(qa.hasVisibleText?.("​A"), true);
	assert.equal(failure([qaFile("BTC", "en", [item("qa-fee", "Fee?", "{{value:fee.taker.base}}")])]), null);
});

// Integration round 3 (C important 3): a question or an answer is raw HTML by CommonMark's judgment, an article's (C's
// rawHtmlIn()); a tag name is ASCII there, so <x-café>, <é> and <日本> are text the page prints as written. D's catalog
// reads C's RAW_HTML_IN_QA, now CommonMark's pattern, until the merge has it call rawHtmlIn().
test("D minor 1, changed in round 3: only a CommonMark tag is a tag in a question or an answer", () => {
	// The reviewer's input of round 2: "A perpetual. <x-café>Note</x-café>", text since round 3.
	assert.equal(failure([qaFile("BTC", "en", [item("qa-cafe", "What is it?", "A perpetual. <x-café>Note</x-café>")])]), null);
	for (const text of ["<é>", "</é>", "<ü-x>", "<日本>"]) assert.equal(failure([qaFile("BTC", "en", [item("qa-tag", `Q ${text}`, "A.")])]), null, text);
	for (const tag of ["<x-cafe>", "<b>", "<br/>"]) {
		assert.match(failure([qaFile("BTC", "en", [item("qa-tag", `Q ${tag}`, "A.")])]) ?? "", /the question of qa-tag holds HTML/, tag);
	}
	// Not a tag: a comparison and a heart.
	for (const text of ["a < b", "<3", "1 <= 2"]) assert.equal(failure([qaFile("BTC", "en", [item("qa-plain", "Q?", text)])]), null, text);
});

const feesPage = (fees) =>
	parseHtml(
		`<main data-market-page data-market-coin="xyz:SKHX" data-cta-group><section id="how-it-works"><p data-closed-pricing>${RULE_SENTENCES.en.closedPricing}</p></section><section id="fees" aria-labelledby="fees-title"><h2 id="fees-title">Fees</h2>${fees}</section></main>`,
	);

test("D important 4: R4 reads the heading and the paragraph after it apart", () => {
	// The reviewer's input: <p>24/7 trading</p> right after the fee heading, the note left in how-it-works.
	assert.match(closedPricingProblems(feesPage("<p>24/7 trading</p>"), { locale: "en" }).join("\n"), /R4: the block fees claims 24\/7 trading/);
	// The same claim after any other block element of F's list, and the claim inside its own paragraph.
	for (const before of ["<h3>Note</h3>", "<div>Fees</div>", "<li>Fees</li>", "<dt>Fees</dt>", "<td>Fees</td>", "<p>Fees</p>"]) {
		assert.match(closedPricingProblems(feesPage(`${before}<p>24/7 trading</p>`), { locale: "en" }).join("\n"), /R4: the block fees/, before);
	}
	// Inline markup still joins: "2<b>4</b>/7" is one claim, and a fee section without a claim passes.
	assert.match(closedPricingProblems(feesPage("<p>2<b>4</b>/7 trading</p>"), { locale: "en" }).join("\n"), /R4: the block fees/);
	assert.deepEqual(closedPricingProblems(feesPage("<p>Fees are per trade.</p>"), { locale: "en" }), []);
});

test("D important 5: R5 reports a multiplication sign with a number whatever stands before it", () => {
	// The reviewer's input, then the same sign after other punctuation, a letter, a digit and with the number first.
	for (const [text, expected] of [
		["leverage:×25.", "×25"],
		["leverage: ×25.", "×25"],
		["leverage,×25", "×25"],
		["leverage/×25", "×25"],
		["leverage-×25", "×25"],
		["leverage.×25", "×25"],
		["leverage×25", "×25"],
		["2×25", "2×"],
		["25×leverage", "25×"],
		["leverage:25×.", "25×"],
		["leverage:x25.", "x25"],
		["leverage/x25", "x25"],
		["leverage-x25.", "x25"],
		["leverage:25x.", "25x"],
		["leverage:25X.", "25X"],
	]) {
		assert.match(leverageProblems(feesPage(`<p>${text}</p>`)).join("\n"), new RegExp(`R5: "${expected}"`), text);
	}
	// The letter x inside a word or a number is no multiple; the fee factor cell and real codes stay exempt.
	for (const text of ["max25 orders", "0x25ab", "25xl size", "xyz:SKHX", '<span data-fee-factor="">×0.1</span>']) {
		assert.deepEqual(leverageProblems(feesPage(`<p>${text}</p>`)), [], text);
	}
});

test("B minor 4: an inherited property of the static deployer table is no deployer's name", () => {
	// The reviewer's input: a migration from constructor:SYN1, which has left the snapshot, with no table entry.
	const input = testCatalogInput(false);
	const entry = { coin: "constructor:SYN1", name: "Syn One", referent: "Syn One Inc.", sourceUrl: "https://docs.syn.invalid/s", readOn: "2026-11-20", unit: { code: "usd-per-share" }, batch: 1 };
	const migration = { from: "constructor:SYN1", to: "xyz:SNDK", on: "2026-11-20", sourceUrl: "https://docs.syn.invalid/x", readOn: "2026-11-20", fromCategory: "stocks" };
	assert.throws(
		() => buildMarketCatalog({ ...input, registry: [...input.registry, entry], migrations: [...input.migrations, migration], deployerNames: DEPLOYER_NAMES }),
		/migration constructor:SYN1 → xyz:SNDK: deployer constructor is neither in the snapshot nor in the static deployer table/,
	);
	// The rule check's lookup reads own entries only too.
	const markets = marketFacts(input.snapshot.dexes, [migration], DEPLOYER_NAMES);
	assert.equal(markets.get("constructor:SYN1").deployer, null);
	for (const name of ["toString", "hasOwnProperty", "__proto__", "valueOf"]) {
		assert.equal(marketFacts(input.snapshot.dexes, [{ ...migration, from: `${name}:SYN1` }], DEPLOYER_NAMES).get(`${name}:SYN1`).deployer, null, name);
	}
	// A real entry of the table still names the deployer.
	assert.equal(marketFacts(input.snapshot.dexes, [{ ...migration, from: "zzsyn:SYN1" }], { ...DEPLOYER_NAMES, zzsyn: "Zzsyn Markets" }).get("zzsyn:SYN1").deployer, "Zzsyn Markets");
});

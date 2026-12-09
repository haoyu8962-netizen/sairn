// The checks of the market-qa files that need the registry or another file (src/lib/markets/qa.ts, run by
// buildMarketCatalog), and the value tokens of a question or an answer (review of the integration branch, 2026-11-29:
// D important 1 and 2, C important 5). Each input of the review is a case here: the English BTC file under
// market-qa/not-btc/en.json, an English file named de.json, a Japanese translation of the current English revision
// with the anchor qa-review-different, a file for ATOM (in the snapshot, not in the registry), and the Japanese answer
// "基礎手数料は {{value:fee.taker.base}} です。", which the page showed as written.

import assert from "node:assert/strict";
import test from "node:test";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { marketQaLookup, partsText } from "../src/lib/markets/qa.ts";
import { formatValue } from "../src/lib/values/format.ts";
import { readValue } from "../src/lib/values/registry.ts";
import { testCatalogInput } from "./market-qa-files.mjs";

const FEE = formatValue("fee.taker.base", readValue("fee.taker.base", { snapshot: null }), "ja");

function qaFile(market, locale, { dir = market.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name = locale === "zh-Hans" ? "zh-hans" : locale, revision = 1, translatedFrom, items } = {}) {
	return {
		source: { id: `${dir}/${name}`, filePath: `src/content/market-qa/${dir}/${name}.json` },
		market,
		locale,
		revision,
		...(locale === "en" ? {} : { translatedFrom: translatedFrom ?? 1 }),
		rules: [],
		claims: [],
		items: items ?? [{ group: "btc.review", anchor: "qa-review-btc", q: "Is this a review?", a: "A review answer." }],
	};
}

function catalogOf(files, change = {}) {
	return buildMarketCatalog({ ...testCatalogInput(false), qa: marketQaLookup(files), qaFiles: files, ...change });
}

const failure = (files) => {
	try {
		catalogOf(files);
	} catch (error) {
		return error.message;
	}
	return null;
};

test("a Q&A file outside the directory of its market's slug fails the build and names the file", () => {
	// The reviewer's input: BTC's English file moved to market-qa/not-btc/en.json rendered on the BTC page.
	assert.match(failure([qaFile("BTC", "en", { dir: "not-btc" })]), /src\/content\/market-qa\/not-btc\/en\.json: the Q&A of BTC belongs in market-qa\/btc\/, not market-qa\/not-btc\//);
	// And market-qa/not-btc/de.json with locale en: the directory and the file name both.
	const message = failure([qaFile("BTC", "en", { dir: "not-btc", name: "de" })]);
	assert.match(message, /not-btc\/de\.json: the Q&A of BTC belongs in market-qa\/btc\//);
	assert.match(message, /not-btc\/de\.json: a en file is named en\.json, not de\.json/);
	// A file one level too deep, or at the top.
	assert.match(failure([{ ...qaFile("BTC", "en"), source: { id: "btc/extra/en", filePath: "src/content/market-qa/btc/extra/en.json" } }]), /btc\/extra\/en\.json: must be market-qa\/<market slug>\/<locale file>\.json/);
	// In place, it builds and renders.
	const catalog = catalogOf([qaFile("BTC", "en")]);
	assert.deepEqual(catalog.qaItems("BTC", "en").map((item) => item.anchor), ["qa-review-btc"]);
});

test("a Q&A file for a market the registry does not list fails the build", () => {
	// The reviewer's input: ATOM is in the snapshot and not in the registry; its Q&A vanished without a word.
	assert.match(failure([qaFile("ATOM", "en", { items: [{ group: "atom.what", anchor: "qa-what-atom", q: "What is ATOM?", a: "A market." }] })]), /market-qa\/atom\/en\.json: market ATOM is not in the market registry/);
	// So does one for a contract nobody lists anywhere.
	assert.match(failure([qaFile("xyz:NOPE", "en")]), /market xyz:NOPE is not in the market registry/);
});

test("a translation of the current English revision has exactly its anchors; an older one keeps its own", () => {
	const english = qaFile("BTC", "en");
	const different = qaFile("BTC", "ja", { items: [{ group: "btc.review", anchor: "qa-review-different", q: "質問", a: "回答。" }] });
	// The reviewer's input: English revision 1, Japanese translatedFrom 1 with the anchor qa-review-different.
	assert.match(failure([english, different]), /market-qa\/btc\/ja\.json: anchors \[qa-review-different\] differ from the English Q&A's \[qa-review-btc\]/);
	// An extra anchor fails as well.
	const extra = qaFile("BTC", "ja", { items: [...english.items, { group: "btc.more", anchor: "qa-more", q: "質問", a: "回答。" }] });
	assert.match(failure([english, extra]), /anchors \[qa-more, qa-review-btc\] differ/);
	// The same anchors pass.
	assert.equal(failure([english, qaFile("BTC", "ja", { items: [{ ...english.items[0], q: "質問", a: "回答。" }] })]), null);
	// An older translation (English now at revision 2) keeps its own anchors until it is retranslated (contract §5).
	const catalog = catalogOf([qaFile("BTC", "en", { revision: 2 }), different]);
	assert.deepEqual(catalog.qaItems("BTC", "ja").map((item) => item.anchor), ["qa-review-different"]);
	// A translation without the English file, or from a revision the English file does not have yet, fails.
	assert.match(failure([different]), /market-qa\/btc\/ja\.json: a translation of BTC without the English Q&A/);
	assert.match(failure([english, qaFile("BTC", "ja", { translatedFrom: 2 })]), /translatedFrom 2 is above the English Q&A's revision 1/);
});

test("value tokens of a question or an answer render as their registered values and count in the page's factsHash", () => {
	const english = qaFile("BTC", "en", { items: [{ group: "btc.fee", anchor: "qa-fee", q: "What is the base fee?", a: "The base taker fee is {{value:fee.taker.base}}." }] });
	// The reviewer's input, in Japanese.
	const japanese = qaFile("BTC", "ja", { items: [{ group: "btc.fee", anchor: "qa-fee", q: "手数料は？", a: "基礎手数料は {{value:fee.taker.base}} です。" }] });
	const catalog = catalogOf([english, japanese]);
	const [item] = catalog.qaItems("BTC", "ja");
	assert.equal(FEE, "0.045%");
	assert.equal(partsText(item.aParts), "基礎手数料は 0.045% です。");
	// The number is a parameter, which MarketTextParts isolates left to right; the source text stays as written.
	assert.deepEqual(item.aParts, [{ text: "基礎手数料は " }, { param: "value", value: "0.045%" }, { text: " です。" }]);
	assert.equal(item.a, "基礎手数料は {{value:fee.taker.base}} です。");
	// A text value is plain text.
	const brand = catalogOf([qaFile("BTC", "en", { items: [{ group: "btc.brand", anchor: "qa-brand", q: "Who is {{value:brand.name}}?", a: "An interface." }] })]);
	assert.equal(brand.qaItems("BTC", "en")[0].qParts.every((part) => "text" in part), true);
	assert.doesNotMatch(partsText(brand.qaItems("BTC", "en")[0].qParts), /\{\{/);
	// An unregistered id fails the build with the file.
	assert.match(failure([qaFile("BTC", "en", { items: [{ group: "btc.fee", anchor: "qa-fee", q: "Fee?", a: "It is {{value:fee.no-such}}." }] })]), /market-qa\/btc\/en\.json: value token "fee\.no-such" is not registered/);
	// The non-volatile values the page shows count in its factsHash; volatile ones do not (C's valuesHash).
	const deployers = () => qaFile("BTC", "en", { items: [{ group: "btc.dexes", anchor: "qa-dexes", q: "How many?", a: "{{value:markets.hip3-deployers}} deployers; {{value:markets.perps}} perpetuals." }] });
	const input = testCatalogInput(false);
	const hashWith = (snapshot) => catalogOf([deployers()], { values: { snapshot } }).factsHash("BTC", "en");
	const base = hashWith(input.snapshot);
	const fewerDeployers = { ...input.snapshot, dexes: input.snapshot.dexes.filter((dex, index) => dex.dex === "" || index !== input.snapshot.dexes.length - 1) };
	assert.notEqual(hashWith(fewerDeployers), base, "a different deployer count is a different page");
	const fewerPerps = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => (dex.dex === "" ? { ...dex, markets: dex.markets.slice(0, -1) } : dex)) };
	assert.equal(hashWith(fewerPerps), base, "the perpetual count is volatile and does not count");
	// The fee the answer shows is in the hash: the same file without the token hashes otherwise.
	assert.notEqual(catalogOf([english]).factsHash("BTC", "en"), catalogOf([qaFile("BTC", "en")]).factsHash("BTC", "en"));
});

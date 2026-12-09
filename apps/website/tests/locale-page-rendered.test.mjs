// The built-page rules (tests/built/page-rules.mjs) on the inputs of the last review of round 2 (work package F,
// third round, 2026-11-29): visibility by the one definition the content checker uses (no style attribute is read,
// integration round 1), a malformed Terms anchor reported instead of thrown, English left in a Spanish, French or German
// sentence, and the page type taken from the published manifest (tests/built/page-types.mjs), not from markers.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { EXISTING_PAGES } from "../src/lib/publication/providers/existing.ts";
import { parseHtml } from "./built/html.mjs";
import { dictionarySentenceProblems, expectedNotice, noticeLanguageProblems, restrictedNoticeProblems, riskSentenceProblems } from "./built/page-rules.mjs";
import { pageTypes, riskMode } from "./built/page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/pages", name), "utf8");
const RISK = { en: "Perpetuals use leverage; you can lose all of your margin.", ar: "العقود الدائمة تستخدم الرافعة المالية، وقد تخسر كل الهامش." };
const EN_NOTICE = { "restricted.footer": "Not available in the US or other restricted locations listed in the {termsLink}.", "restricted.termsLink": "Terms of Use" };
const risk = (html, locale, marketPage) => riskSentenceProblems(parseHtml(html), { locale, riskSentence: RISK[locale], marketPage });
const notice = (html) => restrictedNoticeProblems(parseHtml(html), { locale: "en", anchor: "22-restricted-persons", notice: expectedNotice(EN_NOTICE) });

test("a style attribute neither hides nor shows a risk sentence: the CSP blocks inline styles (important 5; integration round 1, decision 5)", () => {
	const html = read("en.html");
	// Under the pages' content security policy (no 'unsafe-inline' in style-src) a browser applies none of these, so
	// the sentence is seen: the review's cascade cases (opacity:0!important;opacity:1 and the reverse) cannot differ.
	for (const style of ["opacity:0", "opacity: 0.0 !important", "OPACITY:0%", "visibility:hidden", "opacity:0!important;opacity:1", "opacity:1!important;opacity:0", "display:none"]) {
		assert.deepEqual(risk(html.replace(`<p>${RISK.en}</p>`, `<p style="${style}">${RISK.en}</p>`), "en", false), [], style);
	}
	assert.deepEqual(risk(html.replace(`<p>${RISK.en}</p>`, `<div style="visibility:hidden"><p>${RISK.en}</p></div>`), "en", false), []);
	// `hidden` hides, whatever a style attribute says.
	assert.ok(risk(html.replace(`<p>${RISK.en}</p>`, `<p hidden style="display:block">${RISK.en}</p>`), "en", false).some((problem) => problem.includes("shows no en risk sentence")));
	const market = read("ar-market.html").replace(`<p>${RISK.ar}</p>`, `<p hidden>${RISK.ar}</p>`);
	assert.ok(risk(market, "ar", true).some((problem) => problem.includes("shows no ar risk sentence")));
});

test("a closed <details> nested in an open one hides the risk sentence (round 2 table, item 4)", () => {
	const html = read("en.html").replace(`<p>${RISK.en}</p>`, `<details open><summary>Risk</summary><details><summary>More</summary><p>${RISK.en}</p></details></details>`);
	assert.ok(risk(html, "en", false).some((problem) => problem.includes("shows no en risk sentence")));
});

test("a Terms link with a tab before a protocol-relative address leaves the site; a malformed anchor is an R7 problem, not a crash (round 2 table, item 4; minor)", () => {
	const html = read("en.html");
	const tabbed = html.replace('href="/terms/#22-restricted-persons"', 'href="&#9;//example.invalid/terms/#22-restricted-persons"');
	assert.ok(notice(tabbed).some((problem) => problem.includes("not the site's own Terms page")), JSON.stringify(notice(tabbed)));
	const malformed = html.replace('href="/terms/#22-restricted-persons"', 'href="/terms/#%E0%A4%A"');
	let problems;
	assert.doesNotThrow(() => {
		problems = notice(malformed);
	});
	assert.ok(problems.some((problem) => problem.includes("not valid percent-encoding")), JSON.stringify(problems));
});

test("Spanish, French and German sentences that are English without English function words fail; names in Latin script do not (important 5)", () => {
	const english = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
	const reworded = "Perpetual trading involves significant financial risks.";
	const own = {
		es: "Los perpetuos usan apalancamiento; puedes perder todo tu margen.",
		fr: "Les contrats perpétuels utilisent l’effet de levier ; vous pouvez perdre la totalité de votre marge.",
		de: "Perpetuals nutzen Hebelwirkung; Sie können Ihre gesamte Margin verlieren.",
	};
	const named = {
		es: "Hyperliquid ofrece mercados HIP-3 sobre BTC; puedes perder todo tu margen.",
		fr: "Hyperliquid propose des marchés HIP-3 sur BTC ; vous pouvez perdre votre marge.",
		de: "Hyperliquid bietet HIP-3-Märkte auf BTC; Sie können Ihre Margin verlieren.",
	};
	for (const locale of ["es", "fr", "de"]) {
		assert.deepEqual(dictionarySentenceProblems(locale, { "risk.sentence": own[locale] }, english), [], `${locale}: its own sentence`);
		const problems = dictionarySentenceProblems(locale, { "risk.sentence": reworded }, english);
		assert.ok(problems.some((problem) => problem.startsWith("risk.sentence: residual English")), `${locale}: ${problems.join("; ")}`);
		assert.ok(noticeLanguageProblems(reworded, locale).some((problem) => problem.startsWith("residual English")), locale);
		assert.deepEqual(dictionarySentenceProblems(locale, { "risk.sentence": named[locale] }, english), [], `${locale}: ${named[locale]}`);
	}
});

// --------------------------------------------------------------------------------------------------------------
// Page types from the published manifest

const MANIFEST = {
	pages: [
		{ key: "home", type: "existing", locale: "en", file: "index.html" },
		{ key: "terms", type: "existing", locale: "en", file: "terms/index.html" },
		{ key: "markets/xyz-tsm", type: "market", locale: "ja", file: "ja/markets/xyz-tsm/index.html" },
		{ key: "markets", type: "derived", locale: "en", file: "markets/index.html" },
		{ key: "markets/category/stocks", type: "derived", locale: "en", file: "markets/category/stocks/index.html" },
		{ key: "markets/deployers", type: "derived", locale: "en", file: "markets/deployers/index.html" },
		{ key: "markets/deployers/xyz", type: "derived", locale: "en", file: "markets/deployers/xyz/index.html" },
		{ key: "learn/what-is-hip-3", type: "learn", locale: "ar", file: "ar/learn/what-is-hip-3/index.html" },
	],
	notices: [{ key: "markets/xyz-old", locale: "en", file: "markets/xyz-old/index.html", target: "markets/xyz-new" }],
};

test("every built page takes its type, key and locale from published.json or the registry's existing pages, never from its path", () => {
	const files = [...MANIFEST.pages.map((page) => page.file), "markets/xyz-old/index.html", "404.html", "blog/index.html", "blog/first/index.html", "privacy/index.html"];
	const { types, problems } = pageTypes({ published: MANIFEST, htmlFiles: files, existingPages: EXISTING_PAGES });
	assert.deepEqual(problems, []);
	const mode = (file) => riskMode(types.get(file));
	assert.equal(types.get("ja/markets/xyz-tsm/index.html").locale, "ja");
	assert.equal(mode("ja/markets/xyz-tsm/index.html").marketPage, true);
	for (const file of ["markets/index.html", "markets/category/stocks/index.html", "markets/deployers/xyz/index.html"]) assert.equal(mode(file).marketPage, true, file);
	for (const file of ["markets/deployers/index.html", "markets/xyz-old/index.html", "ar/learn/what-is-hip-3/index.html", "index.html"]) assert.equal(mode(file).marketPage, false, file);
	assert.deepEqual(files.filter((file) => mode(file).legal).sort(), ["privacy/index.html", "terms/index.html"]);
	assert.equal(mode("index.html").sectionGroups, true);
	assert.equal(types.get("blog/first/index.html").key, "blog", "the blog's routes below it are its subtree");
	assert.equal(types.get("404.html").type, "existing");
	// A page no record lists is reported; so is a record whose file is not built.
	const stray = pageTypes({ published: MANIFEST, htmlFiles: [...files, "markets/xyz-new/index.html"].filter((file) => file !== "markets/index.html"), existingPages: EXISTING_PAGES });
	assert.deepEqual(stray.problems.sort(), [
		"markets/xyz-new/index.html: neither published.json nor the registry's existing pages list it, so its page type is unknown",
		"published.json lists markets/index.html (markets, en), which is not in dist/",
	]);
	// Before work package B step 2 the build writes no manifest: the existing pages come from the registry alone.
	const skeleton = pageTypes({ published: null, htmlFiles: ["index.html", "terms/index.html", "404.html"], existingPages: EXISTING_PAGES });
	assert.deepEqual(skeleton.problems, []);
});

test("a market page whose marker is swapped is still checked as a market page: its type comes from the manifest (merge seam with D)", () => {
	// Work package D's single-market structure with data-market-page swapped for data-deployer-comparison and the
	// call-to-action group moved from <main> into a <section> that carries a terminal link and the risk sentence.
	const swapped = read("ar-market.html")
		.replace("<main data-cta-group>", "<main data-deployer-comparison>")
		.replace('<section id="market">', '<section id="market" data-cta-group>')
		.replace("<p>صفحة سوق للاختبار فقط.</p>", `<p>صفحة سوق للاختبار فقط.</p><p>${RISK.ar}</p>`);
	const { types } = pageTypes({ published: MANIFEST, htmlFiles: MANIFEST.pages.map((page) => page.file), existingPages: [] });
	const { marketPage } = riskMode(types.get("ja/markets/xyz-tsm/index.html"));
	assert.ok(risk(swapped, "ar", marketPage).some((problem) => /page-level \[data-cta-group\] on its <main> \(found 0\)/.test(problem)));
	assert.deepEqual(risk(swapped, "ar", false), [], "the same page passes when it is taken for an ordinary page, as the marker made it before");
});

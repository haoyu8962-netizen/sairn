// The per-language page rules of tests/built/page-rules.mjs fail when they should (work package F, acceptance 7):
// fixture pages in English, Japanese and Arabic pass; without the risk sentence, without the notice, with the notice
// linking to another Terms section, outside a <p>, or still in English, the rule for that language fails. The risk
// sentences and notices in the Japanese and Arabic fixtures are test text only, not translations for the site.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseHtml } from "./built/html.mjs";
import { restrictedNoticeProblems, riskSentenceProblems, termsRestrictedAnchor } from "./built/page-rules.mjs";

const PAGES = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/pages");
const read = (name) => readFileSync(resolve(PAGES, name), "utf8");
const ANCHOR = termsRestrictedAnchor(parseHtml(read("terms.html")));
const RISK = {
	en: "Perpetuals use leverage; you can lose all of your margin.",
	ja: "無期限先物はレバレッジを使うため、証拠金をすべて失う可能性があります。",
	ar: "العقود الدائمة تستخدم الرافعة المالية، وقد تخسر كل الهامش.",
};
const CASES = [
	{ file: "en.html", locale: "en", marketPage: false },
	{ file: "ja.html", locale: "ja", marketPage: false },
	{ file: "ar-market.html", locale: "ar", marketPage: true },
];

const notice = (html, locale) => restrictedNoticeProblems(parseHtml(html), { locale, anchor: ANCHOR });
const risk = (html, locale, marketPage) => riskSentenceProblems(parseHtml(html), { locale, riskSentence: RISK[locale], marketPage });

test("the Terms fixture's §2.2 anchor is found by its heading, not by position", () => {
	assert.equal(ANCHOR, "22-restricted-persons");
	assert.throws(() => termsRestrictedAnchor(parseHtml(read("terms.html").replace("2.2. Restricted", "Restricted"))), /no single §2\.2 heading/);
});

test("the fixture pages pass both rules", () => {
	for (const { file, locale, marketPage } of CASES) {
		assert.deepEqual(notice(read(file), locale), [], file);
		assert.deepEqual(risk(read(file), locale, marketPage), [], file);
	}
});

test("deleting the risk sentence fails the risk rule of that language", () => {
	for (const { file, locale, marketPage } of CASES) {
		const html = read(file).replace(RISK[locale], "");
		assert.ok(risk(html, locale, marketPage).some((problem) => problem.includes(`no ${locale} risk sentence`)), file);
	}
});

test("another language's risk sentence does not count", () => {
	const html = read("ja.html").replace(RISK.ja, RISK.en);
	assert.ok(risk(html, "ja", false).some((problem) => problem.includes("no ja risk sentence")));
});

test("a terminal link outside any call-to-action group fails; a market page needs its page-level group", () => {
	const loose = read("en.html").replace("<div data-cta-group>", "<div>");
	assert.ok(risk(loose, "en", false).some((problem) => /neither sits in nor contains/.test(problem)));
	const market = read("ar-market.html").replace("<main data-cta-group>", "<main>");
	assert.ok(risk(market, "ar", true).some((problem) => /outside the page-level/.test(problem)));
	const header = read("en.html").replace("Open the terminal</a>", `Open the terminal</a><span>${RISK.en}</span>`);
	assert.ok(risk(header, "en", false).includes("the header carries the risk sentence"));
});

test("deleting the notice, linking it to another Terms section or moving it out of the footer fails", () => {
	for (const { file, locale } of CASES) {
		const html = read(file);
		const without = html.replace(/<p data-restricted-notice>[\s\S]*?<\/p>/, "");
		assert.deepEqual(notice(without, locale), ["no [data-restricted-notice] on the page"], file);
		const elsewhere = html.replace("/terms/#22-restricted-persons", "/terms/#23-no-evasion");
		assert.ok(notice(elsewhere, locale).some((problem) => problem.includes("not to §2.2 (#22-restricted-persons)")), file);
		const unlinked = html.replace(/<a href="\/terms\/#22-restricted-persons">([^<]*)<\/a>/, "$1");
		assert.ok(notice(unlinked, locale).some((problem) => problem.includes("does not link to the Terms")), file);
		const span = html.replace("<p data-restricted-notice>", "<div data-restricted-notice>").replace(/(<\/a>[^<]*)<\/p>(\s*<\/footer>)/, "$1</div>$2");
		assert.ok(notice(span, locale).some((problem) => problem.includes("not a <p>")), file);
		const outside = html.replace(/<footer>\s*(<p data-restricted-notice>[\s\S]*?<\/p>)\s*<\/footer>/, "$1<footer></footer>");
		assert.ok(notice(outside, locale).some((problem) => problem.includes("not in the shared footer")), file);
	}
});

test("a notice left in English on a translated page fails", () => {
	const english = /<p data-restricted-notice>[\s\S]*?<\/p>/.exec(read("en.html"))[0];
	for (const { file, locale } of CASES.filter((entry) => entry.locale !== "en")) {
		const html = read(file).replace(/<p data-restricted-notice>[\s\S]*?<\/p>/, english);
		assert.ok(notice(html, locale).some((problem) => problem.includes("still the English sentence")), file);
	}
	const japaneseInChinese = read("ja.html");
	assert.ok(notice(japaneseInChinese, "zh-Hans").some((problem) => problem.includes("kana")), "a Japanese notice on a Chinese page");
});

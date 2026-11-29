// The per-language page rules of tests/built/page-rules.mjs fail when they should (work package F, acceptance 7):
// fixture pages in English, Japanese and Arabic pass; without the risk sentence, without the notice, with the notice
// linking to another Terms section or off the site, outside a <p>, still in English or not the dictionary's sentence,
// the rule for that language fails. The risk sentences and notices in the Japanese and Arabic fixtures are test text
// only, not translations for the site. Also: every common dictionary's risk sentence and notice are in its own
// language, and the ordinary build's fixture check finds the bidi page wherever it lands.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALES } from "../src/i18n/locales.ts";
import { parseHtml } from "./built/html.mjs";
import {
	BIDI_FIXTURE_MARKERS,
	dictionarySentenceProblems,
	expectedNotice,
	fixtureLeaks,
	restrictedNoticeProblems,
	riskSentenceProblems,
	termsRestrictedAnchor,
} from "./built/page-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = resolve(WEBSITE_ROOT, "tests/fixtures/pages");
const COMMON = resolve(WEBSITE_ROOT, "src/i18n/ui/common");
const read = (name) => readFileSync(resolve(PAGES, name), "utf8");
const ANCHOR = termsRestrictedAnchor(parseHtml(read("terms.html")));
const RISK = {
	en: "Perpetuals use leverage; you can lose all of your margin.",
	ja: "無期限先物はレバレッジを使うため、証拠金をすべて失う可能性があります。",
	ar: "العقود الدائمة تستخدم الرافعة المالية، وقد تخسر كل الهامش.",
};
// The fixture pages' own dictionaries (test text, in the shape of work package B step 2's common keys).
const DICTIONARIES = {
	en: { "restricted.footer": "Not available in the US or other restricted locations listed in the {termsLink}.", "restricted.termsLink": "Terms of Use" },
	ja: { "restricted.footer": "米国およびその他の制限地域ではご利用いただけません。詳しくは{termsLink}をご覧ください。", "restricted.termsLink": "利用規約" },
	ar: { "restricted.footer": "غير متاح في الولايات المتحدة أو في المواقع المقيدة الأخرى المذكورة في {termsLink}.", "restricted.termsLink": "شروط الاستخدام" },
};
const CASES = [
	{ file: "en.html", locale: "en", marketPage: false },
	{ file: "ja.html", locale: "ja", marketPage: false },
	{ file: "ar-market.html", locale: "ar", marketPage: true },
];

const notice = (html, locale, dictionary = DICTIONARIES[locale]) =>
	restrictedNoticeProblems(parseHtml(html), { locale, anchor: ANCHOR, notice: expectedNotice(dictionary) });
const risk = (html, locale, marketPage, options = {}) => riskSentenceProblems(parseHtml(html), { locale, riskSentence: RISK[locale], marketPage, ...options });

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

test("a risk sentence a reader cannot see does not count", () => {
	for (const hide of ["<p hidden>", '<p aria-hidden="true">', '<p class="sr-only">', '<p style="display: none">']) {
		const html = read("en.html").replace(`<p>${RISK.en}</p>`, `${hide}${RISK.en}</p>`);
		assert.ok(risk(html, "en", false).some((problem) => problem.includes("shows no en risk sentence")), hide);
	}
	const market = read("ar-market.html").replace(`<p>${RISK.ar}</p>`, `<p hidden>${RISK.ar}</p>`);
	assert.ok(risk(market, "ar", true).some((problem) => problem.includes("shows no ar risk sentence")));
});

test("a terminal link outside any call-to-action group fails; a market page needs its page-level group", () => {
	const loose = read("en.html").replace("<div data-cta-group>", "<div>");
	assert.ok(risk(loose, "en", false).some((problem) => /sits outside any \[data-cta-group\]/.test(problem)));
	const market = read("ar-market.html").replace("<main data-cta-group>", "<main>");
	assert.ok(risk(market, "ar", true).some((problem) => /outside the page-level/.test(problem)));
	const header = read("en.html").replace("Open the terminal</a>", `Open the terminal</a><span>${RISK.en}</span>`);
	assert.ok(risk(header, "en", false).includes("the header carries the risk sentence"));
});

test("an empty group next to a loose link does not cover it (review round 1, item 9)", () => {
	// The terminal link leaves its group; an empty group stays behind in the same <section>.
	const html = read("en.html").replace(
		/<div data-cta-group>\s*(<a [^>]*>Trade<\/a>)\s*<p>[^<]*<\/p>\s*<\/div>/,
		"$1<div data-cta-group></div>",
	);
	assert.notEqual(html, read("en.html"));
	assert.ok(risk(html, "en", false).some((problem) => /sits outside any \[data-cta-group\]/.test(problem)), "an ordinary page");
	assert.ok(risk(html, "en", false, { sectionGroups: true }).some((problem) => /nor its <section> holds a group/.test(problem)), "the existing home page's rule");
});

test("a group on the <section> itself covers the links inside it (work package C's article block)", () => {
	const html = read("en.html")
		.replace('<section id="lead">', '<section id="lead" data-cta-group>')
		.replace("<div data-cta-group>", "<div>");
	assert.deepEqual(risk(html, "en", false), []);
	assert.deepEqual(risk(html, "en", false, { sectionGroups: true }), []);
});

test("a market page without its <main> group, split into two small groups, fails", () => {
	const html = read("ar-market.html")
		.replace("<main data-cta-group>", "<main>")
		.replace('<section id="market">', '<section id="market" data-cta-group>')
		.replace(`<p>${RISK.ar}</p>\n</main>`, `<div data-cta-group><a href="https://app.example.test/trade/?utm_source=website&amp;utm_content=second">تداول</a><p>${RISK.ar}</p></div></main>`)
		.replace("<p>صفحة سوق للاختبار فقط.</p>", `<p>صفحة سوق للاختبار فقط. ${RISK.ar}</p>`);
	assert.deepEqual(risk(html, "ar", false), [], "as an ordinary page both small groups are fine");
	assert.ok(risk(html, "ar", true).some((problem) => /page-level \[data-cta-group\] on its <main> \(found 0\)/.test(problem)));
});

test("deleting the notice, linking it to another Terms section or off the site, or moving it out of the footer fails", () => {
	for (const { file, locale } of CASES) {
		const html = read(file);
		const without = html.replace(/<p data-restricted-notice>[\s\S]*?<\/p>/, "");
		assert.deepEqual(notice(without, locale), ["no [data-restricted-notice] on the page"], file);
		const elsewhere = html.replace("/terms/#22-restricted-persons", "/terms/#23-no-evasion");
		assert.ok(notice(elsewhere, locale).some((problem) => problem.includes("not to §2.2 (#22-restricted-persons)")), file);
		const offSite = html.replace('href="/terms/#22-restricted-persons"', 'href="https://unrelated.invalid/terms/#22-restricted-persons"');
		assert.ok(notice(offSite, locale).some((problem) => problem.includes("not the site's own Terms page")), file);
		const unlinked = html.replace(/<a href="\/terms\/#22-restricted-persons">([^<]*)<\/a>/, "$1");
		assert.ok(notice(unlinked, locale).some((problem) => problem.includes("does not link to the Terms")), file);
		const span = html.replace("<p data-restricted-notice>", "<div data-restricted-notice>").replace(/(<\/a>[^<]*)<\/p>(\s*<\/footer>)/, "$1</div>$2");
		assert.ok(notice(span, locale).some((problem) => problem.includes("not a <p>")), file);
		const outside = html.replace(/<footer>\s*(<p data-restricted-notice>[\s\S]*?<\/p>)\s*<\/footer>/, "$1<footer></footer>");
		assert.ok(notice(outside, locale).some((problem) => problem.includes("not in the shared footer")), file);
	}
});

test("a notice that is not the dictionary's sentence fails, even in the right script (review round 1, item 9)", () => {
	const replaceNotice = (html, inner) => html.replace(/(<p data-restricted-notice>)[\s\S]*?(<\/p>)/, `$1${inner}$2`);
	const french = {
		"restricted.footer": "Non disponible aux États-Unis ni dans les autres lieux soumis à restriction énumérés dans les {termsLink}.",
		"restricted.termsLink": "Conditions d’utilisation",
	};
	const wrongFrench = replaceNotice(read("en.html"), 'Unavailable in the US and some other areas. <a href="/terms/#22-restricted-persons">Terms</a>');
	assert.ok(notice(wrongFrench, "fr", french).some((problem) => problem.includes("not the fr dictionary's sentence")));
	const rightFrench = replaceNotice(read("en.html"), 'Non disponible aux États-Unis ni dans les autres lieux soumis à restriction énumérés dans les <a href="/terms/#22-restricted-persons">Conditions d’utilisation</a>.');
	assert.deepEqual(notice(rightFrench, "fr", french), []);
	const fees = replaceNotice(read("ja.html"), '取引手数料については<a href="/terms/#22-restricted-persons">こちら</a>');
	const problems = notice(fees, "ja");
	assert.ok(problems.some((problem) => problem.includes("not the ja dictionary's sentence")), "kana alone do not make the notice");
	assert.ok(problems.some((problem) => problem.includes('the Terms link says "こちら", not "利用規約"')));
	assert.ok(notice(read("ja.html"), "ja", {}).some((problem) => problem.includes("has no restricted.notice")), "no dictionary sentence, no pass");
});

test("the skeleton's English footer opens with restricted.notice", () => {
	const skeleton = { "restricted.notice": "Not available in the US or other restricted locations." };
	assert.deepEqual(notice(read("en.html"), "en", skeleton), []);
	const other = read("en.html").replace("Not available in the US", "Unavailable in the US");
	assert.ok(notice(other, "en", skeleton).some((problem) => problem.includes("does not open with the en dictionary's")));
});

test("a notice left in English on a translated page fails", () => {
	const english = /<p data-restricted-notice>[\s\S]*?<\/p>/.exec(read("en.html"))[0];
	for (const { file, locale } of CASES.filter((entry) => entry.locale !== "en")) {
		const html = read(file).replace(/<p data-restricted-notice>[\s\S]*?<\/p>/, english);
		assert.ok(notice(html, locale).some((problem) => problem.includes("still the English sentence")), file);
	}
	const japaneseInChinese = read("ja.html");
	assert.ok(notice(japaneseInChinese, "zh-Hans", DICTIONARIES.ja).some((problem) => problem.includes("kana")), "a Japanese notice on a Chinese page");
});

test("every common dictionary's risk sentence and notice are written in its own language", () => {
	const english = JSON.parse(readFileSync(join(COMMON, "en.json"), "utf8"));
	const files = readdirSync(COMMON).filter((name) => name.endsWith(".json"));
	assert.ok(files.includes("en.json"));
	for (const name of files) {
		const locale = LOCALES.find((entry) => `${entry.file}.json` === name)?.code;
		assert.ok(locale, name);
		assert.deepEqual(dictionarySentenceProblems(locale, JSON.parse(readFileSync(join(COMMON, name), "utf8")), english), [], name);
	}
	// A Japanese dictionary whose risk sentence went back to English fails, whatever the page shows.
	const japanese = { "risk.sentence": english["risk.sentence"], "restricted.notice": "米国およびその他の制限対象地域ではご利用いただけません。" };
	assert.ok(dictionarySentenceProblems("ja", japanese, english).some((problem) => problem === "risk.sentence: still the English text"));
	assert.ok(dictionarySentenceProblems("ja", japanese, english).some((problem) => problem === "risk.sentence: Japanese text has no kana"));
	assert.deepEqual(dictionarySentenceProblems("ja", { ...japanese, "risk.sentence": RISK.ja }, english), []);
});

test("the ordinary build's fixture check finds the bidi page wherever it lands (review round 1, item 12)", () => {
	const source = readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/bidi/ar-mixed.astro"), "utf8");
	for (const marker of BIDI_FIXTURE_MARKERS) assert.ok(source.includes(marker), `${marker} is in the fixture page`);
	const sources = listFiles(resolve(WEBSITE_ROOT, "src"));
	for (const file of sources) {
		const text = readFileSync(file, "utf8");
		for (const marker of BIDI_FIXTURE_MARKERS) assert.ok(!text.includes(marker), `${relative(WEBSITE_ROOT, file)} carries the fixture's ${marker}`);
	}
	// The fixture rendered under /ar/bidi/, its data-fixture-page attribute removed.
	const rendered = '<html lang="ar" dir="rtl"><head><title>اختبار اتجاه النص</title></head><body><section data-variant="isolated"><span data-ltr-case="contract">xyz:TSM</span></section></body></html>';
	const files = { "ar/bidi/index.html": rendered, "index.html": "<html><body>home</body></html>" };
	const leaks = fixtureLeaks(Object.keys(files), (file) => files[file]);
	assert.ok(leaks.length > 0 && leaks.every((leak) => leak.startsWith("ar/bidi/index.html")), JSON.stringify(leaks));
	assert.deepEqual(fixtureLeaks(["index.html"], () => files["index.html"]), []);
});

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

// The built-page rules (tests/built/page-rules.mjs, tests/built/html.mjs) on the inputs of the Codex review of the
// integration branch (482a45a5, 2026-11-29), as integration round 1 changed them (decision 5): the Terms link of the
// restricted-location notice must itself be seen, a character reference out of range is U+FFFD and no exception, a
// style attribute is not read because the content security policy blocks inline styles, and a Spanish, French or
// German word that English writes too is no evidence of the language.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decodeEntities, parseHtml } from "./built/html.mjs";
import { expectedNotice, restrictedNoticeProblems, shortTextProblems } from "./built/page-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/pages", name), "utf8");
const EN_NOTICE = { "restricted.footer": "Not available in the US or other restricted locations listed in the {termsLink}.", "restricted.termsLink": "Terms of Use" };
const notice = (html) => restrictedNoticeProblems(parseHtml(html), { locale: "en", anchor: "22-restricted-persons", notice: expectedNotice(EN_NOTICE) });
const LINK = '<a href="/terms/#22-restricted-persons">Terms of Use</a>';

test("F important 3: a Terms link a reader cannot see is no link, even when the notice's text is right", () => {
	const html = read("en.html");
	assert.deepEqual(notice(html), []);
	const hidden = html.replace(LINK, `<span>Terms of Use</span><span hidden>${LINK}</span>`);
	assert.notEqual(hidden, html);
	const problems = notice(hidden);
	assert.ok(problems.some((problem) => /a link to the Terms is hidden/.test(problem)), JSON.stringify(problems));
	assert.ok(problems.some((problem) => /does not link to the Terms with a link a reader can see/.test(problem)), JSON.stringify(problems));
	const ariaHidden = html.replace(LINK, `<a aria-hidden="true" href="/terms/#22-restricted-persons">Terms of Use</a>`);
	assert.ok(notice(ariaHidden).length > 0, "an aria-hidden link is not seen either");
});

test("F minor 3: an out-of-range character reference in a built page is U+FFFD, not an exception", () => {
	const html = read("en.html").replace('href="/terms/#22-restricted-persons"', 'href="/terms/#&#99999999;"');
	let problems;
	assert.doesNotThrow(() => {
		problems = notice(html);
	});
	assert.ok(problems.some((problem) => /not to §2\.2/.test(problem)), JSON.stringify(problems));
	assert.equal(decodeEntities("a&#99999999;b&#x110000;c&#xD800;d&#0;e&#65;"), "a�b�c�d�eA");
});

test("decision 5: the premise that inline styles are blocked is the site's policy (no 'unsafe-inline' or 'unsafe-hashes' for styles)", () => {
	const config = readFileSync(join(WEBSITE_ROOT, "astro.config.mjs"), "utf8");
	const directives = config.slice(config.indexOf("const CSP_DIRECTIVES"), config.indexOf("];", config.indexOf("const CSP_DIRECTIVES")));
	assert.doesNotMatch(directives, /style-src|unsafe-inline|unsafe-hashes/, "astro.config.mjs writes no style directive of its own; Astro adds hashes only");
	assert.doesNotMatch(config, /styleDirective|unsafe-inline/);
});

test("F important 2: the short dictionary sentences are held to the same evidence rule", () => {
	for (const [locale, sentence] of Object.entries({ es: "No margin remains after severe losses.", fr: "Trading on margin magnifies potential losses.", de: "Trading in volatile markets magnifies losses." })) {
		assert.ok(shortTextProblems(locale, sentence).length > 0, `${locale}: ${sentence}`);
	}
	for (const [locale, sentence] of Object.entries({ es: "No hay margen después de pérdidas graves.", fr: "Le trading sur marge amplifie les pertes.", de: "Der Handel auf Margin vergrößert die Verluste." })) {
		assert.deepEqual(shortTextProblems(locale, sentence), [], `${locale}: ${sentence}`);
	}
});

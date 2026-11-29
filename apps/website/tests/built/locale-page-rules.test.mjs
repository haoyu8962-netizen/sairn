// Per-language rules on the built site (work package F, deliverables 3 and 4; shared contract §12). Every assertion
// holds for every page in dist/, whatever its language: today the build has English pages only, and the same tests
// cover the other languages as soon as their pages exist (B step 2, C, D). Also proves that an ordinary build carries
// no fixture page or fixture draft.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RISK_SENTENCE } from "../../src/config/copy.ts";
import { getLocale, localeOfPath } from "../../src/i18n/locales.ts";
import { findAll, hasAttr, parseHtml } from "./html.mjs";
import { expectedNotice, fixtureLeaks, isMarketDocument, MARKET_MAIN_MARKERS, mainCarries, OTHER_MARKETS_MAIN_MARKERS, restrictedNoticeProblems, riskSentenceProblems, termsRestrictedAnchor } from "./page-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const COMMON = resolve(WEBSITE_ROOT, "src/i18n/ui/common");

assert.ok(existsSync(resolve(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");

const FILES = listFiles(DIST).map((file) => relative(DIST, file));
const PAGES = FILES.filter((file) => file.endsWith(".html"));
// The legal pages render legal/*.md with its own terminal links and risk wording (plan R6): the existing exception.
const LEGAL = new Set(["terms/index.html", "privacy/index.html", "risk/index.html", "support/index.html"]);
const TERMS_ANCHOR = termsRestrictedAnchor(readPage("terms/index.html"));

/** The page's locale from its path: the first directory is a language directory, or it is English. */
function pageLocale(file) {
	return localeOfPath(`/${file}`);
}

/** `markets/…` after the language directory: where the market directory, category, deployer and market pages are built. */
function underMarkets(file, locale) {
	const segment = getLocale(locale).segment;
	const rest = segment ? file.slice(segment.length + 1) : file;
	return rest.startsWith("markets/");
}

function commonDictionary(locale) {
	const path = resolve(COMMON, `${getLocale(locale).file}.json`);
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

function riskSentence(locale) {
	return commonDictionary(locale)?.["risk.sentence"] ?? null;
}

test("the Terms §2.2 anchor the notices must link to is the restricted-persons section", () => {
	assert.equal(TERMS_ANCHOR, "22-restricted-persons");
	assert.equal(riskSentence("en"), RISK_SENTENCE, "the English dictionary's risk sentence is the one the pages print");
});

test("every page, in every language, has its dictionary's restricted-location notice linking to Terms §2.2 (R7)", () => {
	assert.ok(PAGES.length >= 7, "expected the home, legal, blog and 404 pages at least");
	for (const required of ["index.html", "404.html", "blog/index.html", ...LEGAL]) assert.ok(PAGES.includes(required), required);
	const problems = PAGES.flatMap((file) =>
		restrictedNoticeProblems(readPage(file), { locale: pageLocale(file), anchor: TERMS_ANCHOR, notice: expectedNotice(commonDictionary(pageLocale(file))) }).map(
			(problem) => `${file} (${pageLocale(file)}): ${problem}`,
		),
	);
	assert.deepEqual(problems, []);
});

test("every block that links into the terminal carries the risk sentence of its page's language (R6)", () => {
	let groups = 0;
	const problems = [];
	for (const file of PAGES) {
		const locale = pageLocale(file);
		const document = readPage(file);
		groups += findAll(document, hasAttr("data-cta-group")).length;
		for (const problem of riskSentenceProblems(document, {
			locale,
			riskSentence: riskSentence(locale),
			legal: LEGAL.has(file),
			// By the page's own market marker, not its path (review round 2, merge seam 9).
			marketPage: isMarketDocument(document),
			// The existing English home page keeps site.test.mjs's rule for its hero market buttons (see page-rules.mjs).
			sectionGroups: file === "index.html",
		})) {
			problems.push(`${file} (${locale}): ${problem}`);
		}
	}
	assert.ok(groups >= 5, "expected the home page's call-to-action groups");
	assert.deepEqual(problems, []);
});

test("every language that has pages in the build has a risk sentence in its dictionary", () => {
	const locales = new Set(PAGES.map(pageLocale));
	for (const locale of locales) assert.ok(riskSentence(locale), `${locale} pages are built but common/${getLocale(locale).file}.json has no risk.sentence`);
	assert.ok(locales.has("en"), "the English pages are built");
});

test("an ordinary build carries no fixture page, fixture draft or fixture marker", () => {
	assert.notEqual(process.env.WEBSITE_FIXTURES, "1", "test:dist checks the ordinary build");
	assert.deepEqual(
		fixtureLeaks(FILES, (file) => readFileSync(resolve(DIST, file), "utf8")),
		[],
		"fixture keys, paths and drafts carry the word fixture; the bidi page carries its own markers wherever it lands",
	);
	assert.ok(!existsSync(resolve(DIST, "ar/fixtures")), "the Arabic mixed-direction page is built only with WEBSITE_FIXTURES=1");
	// In an ordinary build every page under markets/ is one of work package D's pages and says which on its <main>:
	// a market page, the directory or a listing (R6's page-level group), or the deployer comparison or a migration
	// notice (ordinary pages). So the R6 test above, which finds market pages by their marker, cannot miss one.
	const known = [...MARKET_MAIN_MARKERS, ...OTHER_MARKETS_MAIN_MARKERS];
	const unmarked = PAGES.filter((file) => underMarkets(file, pageLocale(file)) && !mainCarries(readPage(file), known));
	assert.deepEqual(unmarked, [], `pages under markets/ without one of ${known.join(", ")} on their <main>`);
});

function readPage(page) {
	return parseHtml(readFileSync(resolve(DIST, page), "utf8"));
}

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

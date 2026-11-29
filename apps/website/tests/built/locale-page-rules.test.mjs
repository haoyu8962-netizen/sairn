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
import { MARKET_REGISTRY } from "../../src/config/market-registry.ts";
import { getLocale } from "../../src/i18n/locales.ts";
import { marketSlug } from "../../src/lib/publication/paths.ts";
import { EXISTING_PAGES } from "../../src/lib/publication/providers/existing.ts";
import { findAll, hasAttr, parseHtml } from "./html.mjs";
import { expectedNotice, fixtureLeaks, isMarketDocument, restrictedNoticeProblems, riskSentenceProblems, termsRestrictedAnchor } from "./page-rules.mjs";
import { pageTypes, readPublished, riskMode } from "./page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const COMMON = resolve(WEBSITE_ROOT, "src/i18n/ui/common");

assert.ok(existsSync(resolve(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");

const FILES = listFiles(DIST).map((file) => relative(DIST, file));
const PAGES = FILES.filter((file) => file.endsWith(".html"));
// Every page's type, key and locale from the registry's records (published.json, then the existing pages' table),
// never from its path or its markup (2026-11-29, third round).
const TYPED = pageTypes({ published: readPublished(WEBSITE_ROOT), htmlFiles: PAGES, existingPages: EXISTING_PAGES });
const LEGAL = new Set(PAGES.filter((file) => TYPED.types.has(file) && riskMode(TYPED.types.get(file)).legal));
const TERMS_ANCHOR = termsRestrictedAnchor(readPage("terms/index.html"));

/** The page's locale, as the registry records it. */
function pageLocale(file) {
	return TYPED.types.get(file)?.locale ?? "en";
}

function commonDictionary(locale) {
	const path = resolve(COMMON, `${getLocale(locale).file}.json`);
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

function riskSentence(locale) {
	return commonDictionary(locale)?.["risk.sentence"] ?? null;
}

// The visibility rules (scripts/content-rules/visible.mjs) read no style attribute because a browser applies none on
// these pages: their content security policy lists only hashes after 'self' in style-src, with no 'unsafe-inline' or
// 'unsafe-hashes' and no style-src-attr (integration round 1, decision 5). If that ever changes, this test fails and
// the visibility rules must read inline styles again.
test("the premise of the visibility rules: no page lets an inline style attribute apply", () => {
	for (const file of PAGES) {
		const metas = findAll(readPage(file), (element) => element.name === "meta" && element.attrs["http-equiv"] === "content-security-policy");
		assert.equal(metas.length, 1, `${file}: one CSP meta`);
		const directives = Object.fromEntries(
			metas[0].attrs.content
				.split(";")
				.map((part) => part.trim().split(/\s+/))
				.filter((part) => part[0])
				.map(([name, ...values]) => [name, values]),
		);
		const styles = directives["style-src"] ?? directives["default-src"];
		assert.ok(styles, `${file}: a style-src or default-src`);
		assert.ok(!styles.includes("'unsafe-inline'") && !styles.includes("'unsafe-hashes'"), `${file}: style-src ${styles.join(" ")}`);
		assert.ok(!("style-src-attr" in directives) && !("style-src-elem" in directives), `${file}: no style-src-attr or style-src-elem`);
	}
});

test("every built page has a page type from published.json or the registry's existing pages", () => {
	assert.deepEqual(TYPED.problems, []);
	assert.deepEqual([...LEGAL].sort(), ["privacy/index.html", "risk/index.html", "support/index.html", "terms/index.html"]);
});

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
		// By the page type the registry records (published.json), not by a marker on the page or its path.
		const mode = riskMode(TYPED.types.get(file) ?? { type: "unknown", key: file });
		for (const problem of riskSentenceProblems(document, {
			locale,
			riskSentence: riskSentence(locale),
			legal: mode.legal,
			marketPage: mode.marketPage,
			// The existing English home page keeps site.test.mjs's rule for its hero market buttons (see page-rules.mjs).
			sectionGroups: mode.sectionGroups,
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

/**
 * The real pages of published.json (pages and notices) for fixtureLeaks: an article or a term whose source directory
 * is under src/content/, and a market page of a market in the committed registry (its code is a name the page shows).
 * Fixture pages come from tests/fixtures/ and D's fixture overlay, so none of them is listed here.
 */
function realPublishedPages() {
	const published = readPublished(WEBSITE_ROOT);
	if (!published) return [];
	const markets = new Map(MARKET_REGISTRY.map((entry) => [`markets/${marketSlug(entry.coin)}`, entry.coin]));
	return [...published.pages, ...published.notices].flatMap((entry) => {
		const [type, slug, ...rest] = (entry.key ?? "").split("/");
		if ((type === "learn" || type === "glossary") && slug && rest.length === 0 && existsSync(resolve(WEBSITE_ROOT, "src/content", type, slug))) {
			return [{ file: entry.file, url: entry.url }];
		}
		if (markets.has(entry.key)) return [{ file: entry.file, url: entry.url, names: [markets.get(entry.key)] }];
		return [];
	});
}

test("an ordinary build carries no fixture page, fixture draft or fixture marker", () => {
	assert.notEqual(process.env.WEBSITE_FIXTURES, "1", "test:dist checks the ordinary build");
	assert.deepEqual(
		fixtureLeaks(FILES, (file) => readFileSync(resolve(DIST, file), "utf8"), { real: realPublishedPages() }),
		[],
		"fixture keys, paths and drafts carry the word fixture; the bidi page carries its own markers wherever it lands",
	);
	assert.ok(!existsSync(resolve(DIST, "ar/fixtures")), "the Arabic mixed-direction page is built only with WEBSITE_FIXTURES=1");
});

test("a page that carries work package D's page-level market marker is a page-level market page in the registry", () => {
	// The registry decides the type; the marker is only cross-checked, so a marker swapped for another one (review
	// round 2, merge seam: data-deployer-comparison on a market page) cannot move a page out of the page-level rule.
	const mismatched = PAGES.filter((file) => isMarketDocument(readPage(file)) && !riskMode(TYPED.types.get(file) ?? { type: "unknown", key: file }).marketPage);
	assert.deepEqual(mismatched, [], "pages with data-market-page, data-market-directory or data-market-listing that the registry does not type as market pages");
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

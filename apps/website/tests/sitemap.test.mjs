// The sitemap generator (src/lib/publication/sitemap.ts; shared contract §8) on the fixture providers, in node: the
// entries are the registry's generated, indexable pages, the format, lastmod, determinism, what a withdrawal does to
// the files and the index, and every error that must fail the build. tests/i18n-site-build.test.mjs checks the same
// rules on real builds.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { SITE_URL } from "../src/config/brand.ts";
import { injectSitemapFault, SITEMAP_FAULTS, sitemapFault } from "../src/lib/publication/fixture-faults.ts";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { FIXTURE_LEDGER, provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider, siteFixtureLedger } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import {
	buildSitemaps,
	escapeXml,
	MAX_SITEMAP_BYTES,
	MAX_SITEMAP_ENTRIES,
	SITEMAP_NAMESPACE,
	sitemapEntries,
	sitemapFileName,
} from "../src/lib/publication/sitemap.ts";

const withLedger = (provider, ledger) => ({ ...provider, ledger });
const SITE_FIXTURE_LEDGER = siteFixtureLedger({});

async function sitemapsOf({ fixtures = FIXTURE_LEDGER, site = SITE_FIXTURE_LEDGER, mode = "build" } = {}) {
	const publication = await resolvePublication({
		providers: [existingProvider, withLedger(fixtureProvider, fixtures), withLedger(siteFixtureProvider, site), homeProvider],
		ledger: {},
		mode,
		fixtures: true,
	});
	return { publication, sitemaps: buildSitemaps(sitemapEntries(publication, SITE_URL), SITE_URL) };
}

const { publication: BUILD, sitemaps: SITEMAPS } = await sitemapsOf();
const xml = (text) => new JSDOM(text, { contentType: "application/xml" }).window.document;
const locs = (text) => [...xml(text).getElementsByTagNameNS(SITEMAP_NAMESPACE, "loc")].map((element) => element.textContent);
const fileOf = (sitemaps, file) => sitemaps.files.find((entry) => entry.file === file);
const sha = (text) => createHash("sha256").update(text).digest("hex");

test("the entries are exactly the generated, indexable pages, the same set as the manifest's pages", () => {
	const fromRegistry = BUILD.indexablePages().map((page) => `${SITE_URL}${page.path}`).sort();
	const fromFiles = SITEMAPS.files.flatMap((file) => locs(file.xml)).sort();
	assert.deepEqual(fromFiles, fromRegistry);
	for (const absent of ["/blog/", "/404.html", "/markets/fixture-old/", "/ko/fixture-unlisted/", "/learn/fixture-withdrawn/", "/learn/fixture-expired/"]) {
		assert.equal(fromFiles.includes(`${SITE_URL}${absent}`), false, `${absent} is not in the sitemaps`);
	}
});

test("one file per locale with indexable pages, named from the locale table, listed in table order", () => {
	assert.deepEqual(SITEMAPS.files.map((file) => file.file), ["sitemap-en.xml", "sitemap-zh-hans.xml", "sitemap-es.xml", "sitemap-hi.xml", "sitemap-ar.xml"]);
	assert.equal(sitemapFileName("zh-Hant"), "sitemap-zh-hant.xml");
	assert.equal(SITEMAPS.index.file, "sitemap-index.xml");
	const index = xml(SITEMAPS.index.xml).documentElement;
	assert.deepEqual([index.localName, index.namespaceURI], ["sitemapindex", SITEMAP_NAMESPACE]);
	assert.deepEqual(locs(SITEMAPS.index.xml), SITEMAPS.files.map((file) => `${SITE_URL}/${file.file}`));
	assert.doesNotMatch(SITEMAPS.index.xml, /lastmod/, "the index writes no lastmod");
	for (const file of SITEMAPS.files) {
		const root = xml(file.xml).documentElement;
		assert.deepEqual([root.localName, root.namespaceURI], ["urlset", SITEMAP_NAMESPACE], file.file);
		assert.doesNotMatch(file.xml, /changefreq|priority|xhtml|hreflang/, file.file);
		assert.ok(locs(file.xml).every((loc) => loc.endsWith("/")), file.file);
		const sorted = [...locs(file.xml)].sort();
		assert.deepEqual(locs(file.xml), sorted, `${file.file} is sorted by URL`);
	}
});

test("German (no page) and Korean (only a page that is not indexable) have no file", async () => {
	assert.equal(fileOf(SITEMAPS, "sitemap-de.xml"), undefined);
	assert.equal(BUILD.pages.some((page) => page.locale === "de" && page.generated), false);
	assert.equal(fileOf(SITEMAPS, "sitemap-ko.xml"), undefined);
	assert.ok(BUILD.generatedPages().some((page) => page.locale === "ko" && !page.indexable), "ko has a generated page");
	// Japanese has only pending pages: none in the build, so no file; the plan would count them.
	assert.equal(fileOf(SITEMAPS, "sitemap-ja.xml"), undefined);
	const { sitemaps: plan } = await sitemapsOf({ mode: "plan" });
	assert.ok(fileOf(plan, "sitemap-ja.xml"));
});

test("lastmod is the ledger's modifiedAt, else publishedAt, as written; pages without a ledger have none", () => {
	const entries = Object.fromEntries(sitemapEntries(BUILD, SITE_URL).map((entry) => [entry.loc, entry.lastmod]));
	assert.equal(entries[`${SITE_URL}/learn/fixture-partial/`], "2026-11-25T06:00:00Z");
	assert.equal(entries[`${SITE_URL}/zh-hans/learn/fixture-partial/`], "2026-11-20T06:00:00Z");
	assert.equal(entries[`${SITE_URL}/glossary/fixture-rtl-term/`], "2026-11-26T06:00:00Z");
	assert.equal(entries[`${SITE_URL}/`], undefined, "existing pages");
	assert.equal(entries[`${SITE_URL}/zh-hans/`], undefined, "derived pages");
	assert.match(fileOf(SITEMAPS, "sitemap-en.xml").xml, /<url><loc>https:\/\/[^<]+\/learn\/fixture-partial\/<\/loc><lastmod>2026-11-25T06:00:00Z<\/lastmod><\/url>/);
});

test("equal input gives byte-equal files", async () => {
	const { sitemaps } = await sitemapsOf();
	assert.equal(sitemaps.index.xml, SITEMAPS.index.xml);
	assert.deepEqual(sitemaps.files, SITEMAPS.files);
});

test("withdrawing one page changes that locale's file and fingerprint, not the index; the last one takes both", async () => {
	const withdrawn = "2026-11-28T06:00:00Z";
	// ALPHA en is one of several indexable English pages: its file changes, the index stays.
	const { sitemaps: alpha } = await sitemapsOf({
		fixtures: { ...FIXTURE_LEDGER, "markets/fixture-alpha": { en: { ...FIXTURE_LEDGER["markets/fixture-alpha"].en, withdrawn } } },
	});
	assert.notEqual(sha(fileOf(alpha, "sitemap-en.xml").xml), sha(fileOf(SITEMAPS, "sitemap-en.xml").xml));
	assert.equal(locs(fileOf(alpha, "sitemap-en.xml").xml).includes(`${SITE_URL}/markets/fixture-alpha/`), false);
	assert.equal(alpha.index.xml, SITEMAPS.index.xml, "the index lists the same files and has no lastmod to move");
	for (const file of ["sitemap-zh-hans.xml", "sitemap-es.xml", "sitemap-hi.xml", "sitemap-ar.xml"]) {
		assert.equal(fileOf(alpha, file).xml, fileOf(SITEMAPS, file).xml, `${file} is untouched`);
	}
	// The Arabic term is the last indexable page of Arabic: its file and its index entry go together (with the home).
	const { sitemaps: arabic } = await sitemapsOf({
		site: { ...SITE_FIXTURE_LEDGER, "glossary/fixture-rtl-term": { ...SITE_FIXTURE_LEDGER["glossary/fixture-rtl-term"], ar: { ...SITE_FIXTURE_LEDGER["glossary/fixture-rtl-term"].ar, withdrawn } } },
	});
	assert.equal(fileOf(arabic, "sitemap-ar.xml"), undefined);
	assert.equal(locs(arabic.index.xml).includes(`${SITE_URL}/sitemap-ar.xml`), false);
	assert.deepEqual(arabic.files.map((file) => file.file), ["sitemap-en.xml", "sitemap-zh-hans.xml", "sitemap-es.xml", "sitemap-hi.xml"]);
});

test("a URL off the primary domain, without its trailing slash, listed twice or with a query fails", () => {
	const ok = sitemapEntries(BUILD, SITE_URL);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: "https://elsewhere.invalid/x/" }], SITE_URL), /not on the primary domain/);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: `${SITE_URL}.evil.invalid/x/` }], SITE_URL), /not on the primary domain/);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: `http://${new URL(SITE_URL).host}/x/` }], SITE_URL), /not on the primary domain/);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: `${SITE_URL}/no-slash` }], SITE_URL), /no trailing slash/);
	assert.throws(() => buildSitemaps([...ok, ok[0]], SITE_URL), /listed twice/);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: `${SITE_URL}/x/?a=1` }], SITE_URL), /query or fragment/);
	assert.throws(() => buildSitemaps([...ok, { locale: "en", loc: `${SITE_URL}/x/`, lastmod: "2026-11-28" }], SITE_URL), /not a ledger time/);
});

test("a file over the entry or byte limit fails; the limits are the contract's", () => {
	assert.equal(MAX_SITEMAP_ENTRIES, 45_000);
	assert.equal(MAX_SITEMAP_BYTES, 50 * 1024 * 1024);
	const ok = sitemapEntries(BUILD, SITE_URL);
	const english = ok.filter((entry) => entry.locale === "en").length;
	assert.doesNotThrow(() => buildSitemaps(ok, SITE_URL, { maxEntries: english }));
	assert.throws(() => buildSitemaps(ok, SITE_URL, { maxEntries: english - 1 }), /sitemap-en\.xml would list \d+ URLs, more than/);
	const bytes = Buffer.byteLength(fileOf(SITEMAPS, "sitemap-en.xml").xml);
	assert.doesNotThrow(() => buildSitemaps(ok, SITE_URL, { maxBytes: bytes }));
	assert.throws(() => buildSitemaps(ok, SITE_URL, { maxBytes: bytes - 1 }), /sitemap-en\.xml would be \d+ bytes, more than/);
});

test("the injected faults are the four failures, and each one fails at the real limits", () => {
	const ok = sitemapEntries(BUILD, SITE_URL);
	const messages = {
		"off-domain": /not on the primary domain/,
		duplicate: /listed twice/,
		"too-many": /would list 45001 URLs/,
		"too-large": /bytes, more than 52428800/,
	};
	assert.deepEqual([...SITEMAP_FAULTS], Object.keys(messages));
	for (const fault of SITEMAP_FAULTS) {
		const entries = injectSitemapFault(ok, fault, SITE_URL);
		if (fault === "too-large") assert.ok(entries.filter((entry) => entry.locale === "en").length <= MAX_SITEMAP_ENTRIES);
		assert.throws(() => buildSitemaps(entries, SITE_URL), messages[fault], fault);
	}
	assert.equal(sitemapFault({}), null);
	assert.equal(sitemapFault({ WEBSITE_FIXTURE_SITEMAP_FAULT: "duplicate" }), "duplicate");
	assert.throws(() => sitemapFault({ WEBSITE_FIXTURE_SITEMAP_FAULT: "other" }), /is not one of/);
	const source = readFileSync(new URL("../src/lib/publication/site-sitemaps.ts", import.meta.url), "utf8");
	assert.match(source, /const fault = fixturesEnabled\(\) \? sitemapFault\(\) : null;/, "faults only with the fixture switch on");
});

test("text is entity-escaped", () => {
	assert.equal(escapeXml(`a&b<c>"d'`), "a&amp;b&lt;c&gt;&quot;d&apos;");
});

test("the plugin is gone from the build configuration; robots.txt and the pages point at the index", () => {
	const config = readFileSync(new URL("../astro.config.mjs", import.meta.url), "utf8");
	assert.doesNotMatch(config, /@astrojs\/sitemap|sitemap\(/);
	assert.match(readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8"), /^Sitemap: https:\/\/[^/]+\/sitemap-index\.xml$/m);
	assert.match(readFileSync(new URL("../src/layouts/Base.astro", import.meta.url), "utf8"), /<link rel="sitemap" href="\/sitemap-index\.xml" \/>/);
});

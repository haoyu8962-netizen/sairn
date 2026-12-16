// The multilingual site end to end (work package B, step 2): real `astro build`s with the fixture switch on, into
// directories under .release/ (Git-ignored), checked against the contract. The fixtures cover every page status of
// shared contract §3, a right-to-left language (Arabic), a language with no page at all (German), a language with
// generated but no indexable pages (Korean) and a language whose pages are only pending (Japanese). Also: two equal
// builds give byte-equal sitemaps, and each injected sitemap fault fails the build with a non-zero exit code.
//
// Two fixture builds, so that C's and D's pages never break B's checks (review of 2026-11-29, item 1):
// - ISOLATED runs B's providers alone (WEBSITE_FIXTURE_PROVIDERS, src/lib/publication/source.ts). Every claim about
//   the whole site that only B's fixtures make true ("German has no page", the language homes, the sitemap files,
//   the 404 links) is checked here.
// - SHARED runs every provider, other work packages' fixture providers included. Here only the site-wide checks run
//   (every page against the contract, sitemaps = published.json = indexable pages, the object manifest = dist/) and
//   the checks of B's own pages, which are told apart by the provider B's fixture route writes on them.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { objectManifest, RELEASE_FILES } from "../integrations/release-files.mjs";
import { SITE_URL } from "../src/config/brand.ts";
import { commonText } from "../src/i18n/common.ts";
import { LOCALES, localeOfPath } from "../src/i18n/locales.ts";
import { B_FIXTURE_PROVIDERS, B_PROVIDERS } from "../src/lib/publication/navigation.ts";
import { byName, closest, findAll, hasAttr, normalizedText } from "./built/html.mjs";
import { childEnvironment } from "./child-environment.mjs";
import {
	checkCanonical,
	checkHreflang,
	checkInternalLinks,
	checkLanguageAndDirection,
	checkLanguageHomes,
	checkManifests,
	checkNoFixtures,
	checkRestrictedNotice,
	checkSitemaps,
	linkedLocales,
	loadSite,
} from "./i18n-site-checks.mjs";
import { bFixtureInventory } from "./fixture-inventory.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = join(WEBSITE_ROOT, "tests/site-build.mjs");
mkdirSync(join(WEBSITE_ROOT, ".release"), { recursive: true });
const WORK = mkdtempSync(join(WEBSITE_ROOT, ".release/i18n-site-test-"));
test.after(() => rmSync(WORK, { recursive: true, force: true }));

/** The caller's environment without any publication switch but WEBSITE_PREFLIGHT=1, plus `extra`. */
function environment(extra = {}) {
	return childEnvironment((name) => name.startsWith("WEBSITE_"), extra);
}

function build(name, extra = {}, prepare = () => {}) {
	const directory = join(WORK, name);
	prepare(directory);
	const distDir = join(directory, "dist");
	const releaseDir = join(directory, "release");
	const result = spawnSync(process.execPath, [BUILD, distDir, join(directory, "cache")], {
		cwd: WEBSITE_ROOT,
		env: environment({ WEBSITE_RELEASE_DIR: releaseDir, ...extra }),
		encoding: "utf8",
	});
	return { status: result.status, output: `${result.stdout}\n${result.stderr}`, distDir, releaseDir };
}

const ISOLATED_ENV = { WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_PROVIDERS: B_PROVIDERS.join(",") };
const first = build("fixtures", ISOLATED_ENV);
assert.equal(first.status, 0, first.output);
const SITE = loadSite({ distDir: first.distDir, releaseDir: first.releaseDir, siteUrl: SITE_URL });
const shared = build("fixtures-shared", { WEBSITE_FIXTURES: "1" });
assert.equal(shared.status, 0, shared.output);
const SHARED = loadSite({ distDir: shared.distDir, releaseDir: shared.releaseDir, siteUrl: SITE_URL });
const plain = build("plain");
assert.equal(plain.status, 0, plain.output);
const PLAIN = loadSite({ distDir: plain.distDir, releaseDir: plain.releaseDir, siteUrl: SITE_URL });
const page = (path, site = SITE) => {
	const found = site.page(path);
	assert.ok(found, `${path} is built`);
	return found;
};

/** The pages B's fixture route rendered, by the provider it writes on each: never another work package's page. */
const bFixturePaths = (site) =>
	site.pages.filter((entry) => B_FIXTURE_PROVIDERS.includes(entry.fixtureProvider)).map((entry) => entry.path).sort();

const B_FIXTURE_PATHS = [
	"/ar/glossary/fixture-rtl-term/",
	"/es/fixture-learn/",
	"/es/learn/fixture-partial/",
	"/fixture-learn/",
	"/glossary/fixture-rtl-term/",
	"/glossary/fixture-term/",
	"/hi/glossary/fixture-term/",
	"/ko/fixture-unlisted/",
	"/learn/fixture-partial/",
	"/markets/fixture-alpha/",
	"/markets/fixture-old/",
	"/zh-hans/fixture-learn/",
	"/zh-hans/learn/fixture-partial/",
];

test("the fixture build generates exactly the pages the registry says, in their languages", () => {
	assert.deepEqual(bFixturePaths(SITE), B_FIXTURE_PATHS);
	assert.deepEqual(bFixturePaths(SHARED), B_FIXTURE_PATHS, "the same pages of B's with every provider running");
	// Another work package's fixture page (C's c-fixtures, say) is rendered by its own template, which writes no
	// provider of B's: it does not change B's list, while a filter on "fixture" in the path would have taken it in.
	const foreign = { ...page("/learn/fixture-partial/"), path: "/learn/fixture-c-example/", file: "learn/fixture-c-example/index.html", fixtureProvider: null };
	const withForeign = { ...SITE, pages: [...SITE.pages, foreign] };
	assert.deepEqual(bFixturePaths(withForeign), B_FIXTURE_PATHS);
	assert.notDeepEqual(withForeign.pages.map((entry) => entry.path).filter((path) => path.includes("fixture")).sort(), B_FIXTURE_PATHS);
	// Withdrawn, suppressed, pending and never-published pages are not built; neither is an empty directory.
	for (const missing of [
		"/learn/fixture-withdrawn/",
		"/zh-hans/learn/fixture-withdrawn/",
		"/learn/fixture-expired/",
		"/ko/learn/fixture-expired/",
		"/fr/learn/fixture-partial/",
		"/ja/learn/fixture-partial/",
		"/markets/fixture-gamma/",
		"/markets/fixture-delta/",
		"/ja/markets/fixture-old/",
		"/fixture-empty/",
	]) {
		assert.equal(SITE.page(missing), undefined, `${missing} must not be built`);
	}
});

test("1: <html lang> is the language of the page's directory, and dir is rtl exactly for Arabic", () => {
	checkLanguageAndDirection(SITE);
	assert.equal(page("/ar/glossary/fixture-rtl-term/").dir, "rtl");
	assert.equal(page("/ar/").dir, "rtl");
	assert.ok(SITE.pages.filter((entry) => entry.dir === "rtl").length >= 2);
	// og:locale follows the page language too (checkLanguageAndDirection checks every page against its own table).
	assert.deepEqual(page("/ar/glossary/fixture-rtl-term/").ogLocale, ["ar_AR"]);
	assert.deepEqual(page("/zh-hans/learn/fixture-partial/").ogLocale, ["zh_CN"]);
	assert.deepEqual(page("/").ogLocale, ["en_US"]);
});

test("with every provider running, the whole site still meets the contract and B's pages are unchanged", () => {
	checkLanguageAndDirection(SHARED);
	checkHreflang(SHARED);
	checkCanonical(SHARED);
	checkSitemaps(SHARED);
	checkManifests(SHARED);
	checkInternalLinks(SHARED);
	checkRestrictedNotice(SHARED);
	for (const path of B_FIXTURE_PATHS) {
		assert.deepEqual(page(path, SHARED).alternates, page(path).alternates, `${path}: hreflang`);
		assert.deepEqual(page(path, SHARED).canonical, page(path).canonical, `${path}: canonical`);
		assert.equal(page(path, SHARED).robots, page(path).robots, `${path}: robots`);
	}
});

test("2: hreflang lists the generated versions of a group, itself included, mutual, with x-default for English", () => {
	assert.ok(checkHreflang(SITE) >= 8);
	assert.deepEqual(page("/zh-hans/learn/fixture-partial/").alternates, [
		{ hreflang: "en", href: `${SITE_URL}/learn/fixture-partial/` },
		{ hreflang: "zh-Hans", href: `${SITE_URL}/zh-hans/learn/fixture-partial/` },
		{ hreflang: "es", href: `${SITE_URL}/es/learn/fixture-partial/` },
		{ hreflang: "x-default", href: `${SITE_URL}/learn/fixture-partial/` },
	]);
	// Japanese is pending and French suppressed: not listed. The glossary term of en and hi lists both.
	assert.deepEqual(page("/hi/glossary/fixture-term/").alternates.map((link) => link.hreflang), ["en", "hi", "x-default"]);
	assert.deepEqual(page("/markets/fixture-old/").alternates, [], "a migration notice takes part in no group");
	assert.deepEqual(page("/").alternates, [], "the English home has no hreflang");
});

test("2: language homes carry only their own canonical URL; only generated ones exist", () => {
	assert.deepEqual(checkLanguageHomes(SITE).sort(), ["ar", "es", "hi", "zh-Hans"]);
	for (const segment of ["zh-hant", "ja", "fr", "ko", "de"]) assert.equal(SITE.page(`/${segment}/`), undefined, `/${segment}/`);
	assert.deepEqual(page("/zh-hans/").canonical, [`${SITE_URL}/zh-hans/`]);
});

test("3: canonical URLs point at the page itself; /blog/, 404, notices and the unlisted page stay noindex", () => {
	checkCanonical(SITE);
	for (const path of ["/blog/", "/404.html", "/markets/fixture-old/", "/ko/fixture-unlisted/"]) {
		assert.match(page(path).robots, /\bnoindex\b/, path);
	}
	const notFound = page("/404.html");
	assert.deepEqual(notFound.alternates, []);
	const main = findAll(notFound.document, byName("main"))[0];
	const homeLinks = findAll(main, (element) => element.name === "a" && element.attrs.hreflang).map((link) => link.attrs.href);
	assert.deepEqual(homeLinks, ["/zh-hans/", "/es/", "/hi/", "/ar/"], "404 links to the generated language homes only");
	assert.equal(page("/404.html").lang, "en", "404 stays an English page");
	// The only visible text the body gains is the links' own: the same body as the plain build's 404 without the
	// group of links, and the group's text is its links' text (review of 2026-11-29, item 7: no heading line).
	const homes = findAll(main, hasAttr("data-language-homes"));
	assert.equal(homes.length, 1);
	const linkText = findAll(homes[0], byName("a")).map((link) => normalizedText(link)).join("");
	assert.equal(normalizedText(homes[0]).replace(/\s+/g, ""), linkText.replace(/\s+/g, ""), "nothing but the links is visible");
	const textWithout = (node, skip) =>
		node.type === "text" ? node.value : skip(node) ? "" : (node.children ?? []).map((child) => textWithout(child, skip)).join("");
	const plainMain = findAll(PLAIN.page("/404.html").document, byName("main"))[0];
	// Both bodies without their group of language homes: the plain build has one too once a real home in another
	// language is published (the first Spanish article; integration round 3 re-check).
	const withoutHomes = (node) => textWithout(node, (element) => element.attrs?.["data-language-homes"] !== undefined).replace(/\s+/g, " ").trim();
	assert.equal(withoutHomes(main), withoutHomes(plainMain), "the rest of the body is the 404 body of a build without language homes");
	const plainHomes = PLAIN.published.pages.filter((entry) => entry.key === "home" && entry.locale !== "en").length;
	assert.equal(findAll(plainMain, hasAttr("data-language-homes")).length, plainHomes > 0 ? 1 : 0, "a group exactly when a language home is published");
});

test("3, 5: every page has the localized restricted notice; the footer's legal links lead to English and say so", () => {
	checkRestrictedNotice(SITE);
	const zh = page("/zh-hans/learn/fixture-partial/");
	const notice = findAll(zh.document, hasAttr("data-restricted-notice"))[0];
	assert.match(normalizedText(notice), /受限地区/);
	assert.equal(findAll(notice, byName("a"))[0].attrs.hreflang, "en");
	assert.equal(findAll(zh.document, hasAttr("data-legal-english")).length, 1, "translations say the English legal text prevails");
	assert.equal(findAll(page("/").document, hasAttr("data-legal-english")).length, 0, "the English footer does not");
	const footer = findAll(zh.document, byName("footer"))[0];
	for (const href of ["/terms/", "/privacy/", "/risk/", "/support/"]) {
		assert.ok(findAll(footer, (element) => element.name === "a" && element.attrs.href === href).length >= 1, `${href} in the zh-Hans footer`);
	}
});

test("4: the sitemaps are the index plus one file per language with indexable pages; de and ko have none", () => {
	const byFile = checkSitemaps(SITE);
	assert.deepEqual(Object.keys(byFile), ["sitemap-en.xml", "sitemap-zh-hans.xml", "sitemap-es.xml", "sitemap-hi.xml", "sitemap-ar.xml"]);
	assert.equal(SITE.files.includes("sitemap-de.xml"), false, "German has no page");
	assert.equal(SITE.files.includes("sitemap-ko.xml"), false, "Korean has only a page that is not indexable");
	// No numbered file but the old address, which serves the index (checkSitemaps).
	assert.equal(SITE.files.some((file) => file !== "sitemap-0.xml" && /^sitemap-\d+\.xml$|^sitemap-.*-\d+\.xml$/.test(file)), false, "no numbered file");
	const lastmod = (loc) => Object.values(byFile).flat().find((url) => url.loc === `${SITE_URL}${loc}`)?.lastmod;
	assert.equal(lastmod("/learn/fixture-partial/"), "2026-11-25T06:00:00Z", "modifiedAt when the ledger has one");
	assert.equal(lastmod("/zh-hans/learn/fixture-partial/"), "2026-11-20T06:00:00Z", "publishedAt otherwise");
	assert.equal(lastmod("/fixture-learn/"), null, "derived pages have no lastmod");
	assert.equal(lastmod("/"), null, "existing pages have no lastmod");
	const robots = readFileSync(join(SITE.distDir, "robots.txt"), "utf8");
	assert.match(robots, new RegExp(`^Sitemap: ${SITE_URL.replace(/\./g, "\\.")}/sitemap-index\\.xml$`, "m"));
});

test("4: the same input builds byte-equal sitemaps", () => {
	const second = build("fixtures-again", ISOLATED_ENV);
	assert.equal(second.status, 0, second.output);
	for (const file of SITE.files.filter((name) => /^sitemap-.*\.xml$/.test(name))) {
		assert.ok(
			readFileSync(join(second.distDir, file)).equals(readFileSync(join(SITE.distDir, file))),
			`${file} differs between two builds of the same input`,
		);
	}
});

test("4: an off-domain URL, a duplicate, too many entries and too many bytes each fail the build", () => {
	for (const [fault, message] of [
		["off-domain", /is not on the primary domain/],
		["duplicate", /is listed twice/],
		["too-many", /would list 45001 URLs, more than 45000/],
		["too-large", /bytes, more than 52428800/],
	]) {
		const result = build(`fault-${fault}`, { WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_SITEMAP_FAULT: fault });
		assert.notEqual(result.status, 0, `${fault}: the build must fail\n${result.output.slice(-2000)}`);
		assert.match(result.output, message, fault);
	}
});

test("without the fixture switch every fixture-only input is ignored, even an invalid one", () => {
	// The release script and CI never set them. WEBSITE_FIXTURE_SCALE=invalid used to throw while site.ts imported the
	// providers, in the normal build too (review of 2026-11-29, item 6); it is read only when the provider runs now.
	const ignored = build("fault-ignored", {
		WEBSITE_FIXTURE_SITEMAP_FAULT: "duplicate",
		WEBSITE_FIXTURE_SCALE: "invalid",
		WEBSITE_FIXTURE_CASE: "noindex-conflict",
		WEBSITE_FIXTURE_PROVIDERS: "no-such-provider",
	});
	assert.equal(ignored.status, 0, ignored.output);
	assert.equal(existsSync(join(ignored.distDir, "learn/fixture-partial/index.html")), false);
	// With the switch on, the same invalid scale fails: the input is checked where it is used.
	const invalid = build("scale-invalid", { WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_SCALE: "invalid" });
	assert.notEqual(invalid.status, 0, invalid.output.slice(-2000));
	assert.match(invalid.output, /WEBSITE_FIXTURE_SCALE="invalid" must be a whole number/);
});

test("2: a version the registry does not index is in nobody's hreflang and gives no x-default", () => {
	// Review of 2026-11-29, item 2: learn/fixture-partial (en) reported with indexable: false, its translations not.
	const result = build("english-noindex", { ...ISOLATED_ENV, WEBSITE_FIXTURE_CASE: "english-noindex" });
	assert.equal(result.status, 0, result.output);
	const site = loadSite({ distDir: result.distDir, releaseDir: result.releaseDir, siteUrl: SITE_URL });
	checkHreflang(site);
	checkCanonical(site);
	checkSitemaps(site);
	checkManifests(site);
	const english = page("/learn/fixture-partial/", site);
	assert.match(english.robots, /\bnoindex\b/);
	assert.deepEqual([english.canonical, english.alternates], [[], []]);
	for (const path of ["/zh-hans/learn/fixture-partial/", "/es/learn/fixture-partial/"]) {
		assert.deepEqual(page(path, site).alternates, [
			{ hreflang: "zh-Hans", href: `${SITE_URL}/zh-hans/learn/fixture-partial/` },
			{ hreflang: "es", href: `${SITE_URL}/es/learn/fixture-partial/` },
		], path);
	}
	const published = (locale) => site.published.pages.find((entry) => entry.key === "learn/fixture-partial" && entry.locale === locale);
	assert.equal(published("en"), undefined, "not in published.json");
	assert.deepEqual(published("es").alternates, ["zh-Hans", "es"]);
	// The switcher still leads readers to the English version: it is generated, only not indexed.
	const switcher = findAll(findAll(page("/zh-hans/learn/fixture-partial/", site).document, hasAttr("data-language-switcher"))[0], byName("a"));
	assert.ok(switcher.some((link) => link.attrs.href === "/learn/fixture-partial/" && link.attrs["data-language-link"] === "alternate"));
});

test("2: the registry alone decides indexing: a <Base noIndex> that contradicts it fails the build", () => {
	// Review of 2026-11-29, item 2: noIndex={true} on learn/fixture-partial (en), which the registry marks indexable.
	const result = build("noindex-conflict", { ...ISOLATED_ENV, WEBSITE_FIXTURE_CASE: "noindex-conflict" });
	assert.notEqual(result.status, 0, result.output.slice(-2000));
	assert.match(result.output, /page learn\/fixture-partial en is indexable in the registry, but the template passes noIndex=\{true\}/);
});

test("9: a new page's header names its page type: <Nav locale> without pageType fails the build", () => {
	// Review of 2026-11-29, item 3: without it every article or market page's header would say <locale>_home.
	const result = build("nav-without-page-type", { ...ISOLATED_ENV, WEBSITE_FIXTURE_CASE: "nav-without-page-type" });
	assert.notEqual(result.status, 0, result.output.slice(-2000));
	assert.match(result.output, /Nav: locale "[A-Za-z-]+" without pageType/);
});

test("7: a release directory inside dist/ fails the build instead of shipping an incomplete object manifest", () => {
	// Review of 2026-11-29, item 4: published.json would be an object of dist/, objects.json missing from its own list.
	const directory = join(WORK, "release-in-dist");
	const result = build("release-in-dist", { ...ISOLATED_ENV, WEBSITE_RELEASE_DIR: join(directory, "dist/.release") });
	assert.notEqual(result.status, 0, result.output.slice(-2000));
	assert.match(result.output, /lies inside dist\//);
	assert.equal(existsSync(join(directory, "dist/.release")), false, "nothing is written there");
});

test("5: a language without pages appears nowhere: no home, no directory, no switcher or 404 link", () => {
	const linked = linkedLocales(SITE);
	for (const locale of ["de", "ko", "fr", "zh-Hant", "ja"]) assert.equal(linked.has(locale), false, `${locale} is linked somewhere`);
	for (const locale of ["en", "zh-Hans", "es", "hi", "ar"]) assert.ok(linked.has(locale), `${locale} is linked`);
	assert.equal(SITE.pages.some((entry) => entry.path.startsWith("/de/")), false);
});

test("6: every internal link of the fixture build leads to a built file", () => {
	checkInternalLinks(SITE);
});

test("6: the header and footer link the directories of their language, and the switcher the language versions", () => {
	const nav = (path) => findAll(findAll(page(path).document, byName("header"))[0], byName("a")).map((link) => link.attrs.href);
	assert.ok(nav("/zh-hans/learn/fixture-partial/").includes("/zh-hans/fixture-learn/"), "zh-Hans header links its directory");
	assert.equal(nav("/hi/glossary/fixture-term/").some((href) => href.includes("fixture-learn")), false, "hi has no such directory");
	assert.equal(nav("/zh-hans/").includes("/zh-hans/"), true, "the logo leads to the language home");
	const switcher = (path) =>
		findAll(findAll(page(path).document, hasAttr("data-language-switcher"))[0], byName("a")).map((link) => [
			link.attrs.hreflang,
			link.attrs.href,
			link.attrs["data-language-link"],
		]);
	assert.deepEqual(switcher("/zh-hans/learn/fixture-partial/"), [
		["en", "/learn/fixture-partial/", "alternate"],
		["es", "/es/learn/fixture-partial/", "alternate"],
		["hi", "/hi/", "home"],
		["ar", "/ar/", "home"],
	]);
	assert.deepEqual(switcher("/").map(([lang, href]) => [lang, href]), [
		["zh-Hans", "/zh-hans/"],
		["es", "/es/"],
		["hi", "/hi/"],
		["ar", "/ar/"],
	], "the English home links every generated language home");
	// Plain links: no script or handler in the switcher, and its component reads no cookie or storage.
	for (const entry of SITE.pages) {
		for (const nav of findAll(entry.document, hasAttr("data-language-switcher"))) {
			assert.deepEqual(findAll(nav, (element) => element.name === "script" || Object.keys(element.attrs ?? {}).some((name) => name.startsWith("on"))), [], entry.file);
		}
	}
	const component = readFileSync(join(WEBSITE_ROOT, "src/components/LanguageLinks.astro"), "utf8");
	assert.doesNotMatch(component, /cookie|localStorage|sessionStorage|<script/i);
});

test("7: published.json and objects.json follow the contract; excluded pages carry their reason", () => {
	checkManifests(SITE);
	const reasons = Object.fromEntries(SITE.published.excluded.map((entry) => [`${entry.key} ${entry.locale}`, entry.reason]));
	assert.equal(reasons["learn/fixture-withdrawn en"], "withdrawn");
	assert.equal(reasons["learn/fixture-withdrawn zh-Hans"], "english-unavailable");
	assert.equal(reasons["learn/fixture-expired en"], "critical-fact-expired");
	assert.equal(reasons["learn/fixture-value-changed en"], "value-changed");
	assert.equal(reasons["learn/fixture-partial fr"], "stale-critical");
	assert.equal(reasons["markets/fixture-delta en"], "market-missing");
	assert.equal(reasons["markets/fixture-gamma en"], "withdrawn");
	assert.equal(reasons["markets/fixture-old ja"], "migration-target-unavailable");
	assert.equal(reasons["fixture-empty en"], "no-children");
	assert.equal(reasons["home de"], "no-children");
	assert.equal(reasons["home ko"], "no-children");
	assert.equal(reasons["learn/fixture-partial ja"], undefined, "a pending page has no ledger record and is not excluded");
	assert.deepEqual(SITE.published.notices, [
		{ key: "markets/fixture-old", locale: "en", url: `${SITE_URL}/markets/fixture-old/`, file: "markets/fixture-old/index.html", target: "markets/fixture-alpha" },
	]);
	const partial = SITE.published.pages.find((entry) => entry.key === "learn/fixture-partial" && entry.locale === "es");
	assert.deepEqual(
		[partial.stale, partial.revision, partial.translatedFrom, partial.alternates],
		[true, 1, 1, ["en", "zh-Hans", "es"]],
	);
	assert.ok(SITE.objects.objects.some((object) => object.path === "sitemap-ar.xml"));
});

test("9: terminal links carry utm_source=website, the campaign of language and page type, and lang from the table", () => {
	const checked = new Set();
	const types = new Set();
	const homes = new Set(LOCALES.filter((row) => row.segment).map((row) => `/${row.segment}/`));
	// The page type each page must name, from what the page is (its registry key), not from what the link says: a
	// header fixed to "home" fails on every article, term and market (review of 2026-11-29, item 8).
	const expectedType = (entry) => {
		if (homes.has(entry.path)) return "home";
		const key = findAll(entry.document, hasAttr("data-fixture-page"))[0].attrs["data-fixture-page"];
		if (key.startsWith("glossary/")) return "glossary";
		if (key.startsWith("markets/")) return "markets";
		return key.includes("learn") ? "learn" : "home";
	};
	for (const entry of SITE.pages.filter((candidate) => B_FIXTURE_PROVIDERS.includes(candidate.fixtureProvider) || homes.has(candidate.path))) {
		const locale = localeOfPath(entry.path);
		const row = LOCALES.find((candidate) => candidate.code === locale);
		const campaign = `${locale.toLowerCase()}_${expectedType(entry)}`;
		const links = findAll(entry.document, (element) => element.name === "a" && /[?&]utm_source=website\b/.test(element.attrs.href ?? ""));
		const header = findAll(findAll(entry.document, byName("header"))[0], (element) => links.includes(element));
		assert.equal(header.length, 1, `${entry.file}: the header has its terminal link`);
		if (homes.has(entry.path)) {
			assert.equal(links.length, 1, `${entry.file}: the header is the only terminal entry`);
			const main = findAll(entry.document, byName("main"))[0];
			assert.ok(findAll(main, byName("p")).some((paragraph) => normalizedText(paragraph) === commonText(locale, "risk.sentence")), `${entry.file}: shows the localized risk notice`);
		}
		for (const link of links) {
			const url = new URL(link.attrs.href);
			assert.equal(url.searchParams.get("utm_campaign"), campaign, `${entry.file}: ${link.attrs.href}`);
			assert.deepEqual(url.searchParams.getAll("lang"), row.terminalLang ? [row.terminalLang] : [], `${entry.file}: lang`);
		}
		checked.add(locale);
		types.add(expectedType(entry));
	}
	assert.deepEqual([...checked].sort(), ["ar", "en", "es", "hi", "ko", "zh-Hans"].sort());
	assert.deepEqual([...types].sort(), ["glossary", "home", "learn", "markets"]);
	const homeMain = findAll(page("/zh-hans/").document, byName("main"))[0];
	const browse = findAll(homeMain, byName("nav"))[0];
	assert.deepEqual(findAll(browse, byName("a")).map((link) => link.attrs.href), ["/zh-hans/fixture-learn/"]);
});

test("12: the left-to-right isolate wraps contract codes inside right-to-left pages too", () => {
	const market = page("/markets/fixture-alpha/");
	const coin = findAll(market.document, hasAttr("data-fixture-coin"))[0];
	const bdi = findAll(coin, byName("bdi"))[0];
	assert.equal(bdi?.attrs.dir, "ltr");
	assert.equal(closest(bdi, byName("p")), coin);
});

const EXISTING_PATHS = ["/", "/404.html", "/blog/", "/privacy/", "/risk/", "/support/", "/terms/"];

/**
 * What a build without the fixture switch must show whatever C and D add (review of 2026-11-29, item 1): the existing
 * pages and the English sitemap are there, no path is a fixture's. Other pages and sitemap files may come and go; the
 * site-wide checks (sitemaps = published.json = indexable pages) cover them.
 */
function checkPlainBuild(site) {
	const paths = site.pages.map((entry) => entry.path);
	for (const path of EXISTING_PATHS) assert.ok(paths.includes(path), `${path} is built`);
	const sitemaps = site.files.filter((file) => file.startsWith("sitemap"));
	for (const file of ["sitemap-en.xml", "sitemap-index.xml"]) assert.ok(sitemaps.includes(file), file);
}

test("without the fixture switch nothing of the fixtures reaches dist/", async () => {
	checkPlainBuild(PLAIN);
	checkNoFixtures(PLAIN, await bFixtureInventory());
	checkSitemaps(PLAIN);
	checkManifests(PLAIN);
	// C's and D's real pages will add to the normal build and must not fail this test: the same check passes on the
	// site with one more language's article and sitemap file (a fixed list of seven pages would not).
	const article = { ...PLAIN.page("/terms/"), path: "/ja/learn/some-article/", file: "ja/learn/some-article/index.html" };
	checkPlainBuild({ ...PLAIN, pages: [...PLAIN.pages, article], files: [...PLAIN.files, article.file, "sitemap-ja.xml"].sort() });
});

// The second rework of the review of 2026-11-29 (items 1–3), on real builds and on copies of the plain build.

test("7: a manifest path that is a symbolic link into dist/ fails the build; nothing leaks into dist/", () => {
	// Item 1, the reviewer's input: the release directory outside dist/, its published.json and objects.json links to
	// dist/leaked-published.json and dist/leaked-objects.json. The build used to exit 0 with both files in dist/.
	const result = build("release-links", ISOLATED_ENV, (directory) => {
		mkdirSync(join(directory, "release"), { recursive: true });
		symlinkSync(join(directory, "dist/leaked-published.json"), join(directory, "release/published.json"));
		symlinkSync(join(directory, "dist/leaked-objects.json"), join(directory, "release/objects.json"));
	});
	assert.notEqual(result.status, 0, result.output.slice(-2000));
	assert.match(result.output, /release\/published\.json is a symbolic link/);
	for (const leaked of ["leaked-published.json", "leaked-objects.json"]) {
		assert.equal(existsSync(join(result.distDir, leaked)), false, `${leaked} is not written`);
	}
	assert.ok(lstatSync(join(result.releaseDir, "objects.json")).isSymbolicLink(), "the links are left as they were, not written through");
});

test("2: a page rendered without its pageKey is still held to the registry: a contradicting noIndex fails", () => {
	// Item 2: the existing pages call Base without a key, so Base finds their registry page by URL. The same noIndex
	// on learn/fixture-partial (en), passed without the key, fails like the keyed case (tests/i18n-review-2 does /terms/).
	const result = build("noindex-without-key", { ...ISOLATED_ENV, WEBSITE_FIXTURE_CASE: "noindex-without-key" });
	assert.notEqual(result.status, 0, result.output.slice(-2000));
	assert.match(result.output, /page learn\/fixture-partial en is indexable in the registry, but the template passes noIndex=\{true\}/);
	// The existing pages build as before: their robots tag is the registry's indexable.
	for (const entry of PLAIN.pages.filter((candidate) => EXISTING_PATHS.includes(candidate.path))) {
		const indexable = !["/404.html", "/blog/"].includes(entry.path);
		assert.equal(entry.indexable, indexable, entry.path);
	}
});

/** A copy of the plain build (dist/ and the release directory), changed by `change(distDir, releaseDir)`, loaded. */
function plainVariant(name, change) {
	const directory = join(WORK, `variant-${name}`);
	cpSync(plain.distDir, join(directory, "dist"), { recursive: true });
	cpSync(plain.releaseDir, join(directory, "release"), { recursive: true });
	change(join(directory, "dist"), join(directory, "release"));
	return loadSite({ distDir: join(directory, "dist"), releaseDir: join(directory, "release"), siteUrl: SITE_URL });
}

const editJson = (file, edit) => writeFileSync(file, `${JSON.stringify(edit(JSON.parse(readFileSync(file, "utf8"))), null, "\t")}\n`);

test("3: a real page whose text says \"testing fixture\" passes the plain build's fixture check", async () => {
	// Item 3, the reviewer's input: an ordinary page /review-glossary/ (path, registry entry and provider all real
	// content) whose description reads "testing fixture", in dist/, the English sitemap and both manifests.
	const fixtures = await bFixtureInventory();
	const site = plainVariant("review-glossary", (distDir, releaseDir) => {
		const html = readFileSync(join(distDir, "terms/index.html"), "utf8").replace(
			/<meta name="description" content="[^"]*"/,
			'<meta name="description" content="How we review glossary entries before a testing fixture becomes a real term."',
		);
		mkdirSync(join(distDir, "review-glossary"));
		writeFileSync(join(distDir, "review-glossary/index.html"), html);
		const sitemap = join(distDir, "sitemap-en.xml");
		writeFileSync(sitemap, readFileSync(sitemap, "utf8").replace("</urlset>", `<url><loc>${SITE_URL}/review-glossary/</loc></url></urlset>`));
		editJson(join(releaseDir, "published.json"), (published) => ({
			...published,
			pages: [...published.pages, { ...published.pages.find((entry) => entry.key === "terms"), key: "review-glossary", url: `${SITE_URL}/review-glossary/`, file: "review-glossary/index.html" }],
		}));
		editJson(join(releaseDir, "objects.json"), (objects) => ({
			...objects,
			objects: [...objects.objects, { path: "review-glossary/index.html", bytes: html.length, md5: "0", cacheGroup: "html" }],
		}));
	});
	assert.match(readFileSync(join(site.distDir, "review-glossary/index.html"), "utf8"), /testing fixture/, "the word is there");
	checkNoFixtures(site, fixtures);
	checkPlainBuild(site);
});

test("3: a fixture page that does leak into the plain build still fails the check, with or without its markers", async () => {
	const fixtures = await bFixtureInventory();
	const leaked = readFileSync(join(first.distDir, "learn/fixture-partial/index.html"), "utf8");
	const unmarked = leaked.replace(/ data-fixture-(?:page|provider)="[^"]*"/g, "");
	assert.notEqual(unmarked, leaked);
	const cases = {
		// B's fixture page at its own path, as the fixture route writes it.
		"page-at-its-path": (distDir) => {
			mkdirSync(join(distDir, "learn/fixture-partial"), { recursive: true });
			writeFileSync(join(distDir, "learn/fixture-partial/index.html"), leaked);
		},
		// The same page without the route's markers: its path gives it away.
		"unmarked-page": (distDir) => {
			mkdirSync(join(distDir, "learn/fixture-partial"), { recursive: true });
			writeFileSync(join(distDir, "learn/fixture-partial/index.html"), unmarked);
		},
		// The fixture route's page at a path of its own: the markers give it away.
		"marked-page-elsewhere": (distDir) => {
			mkdirSync(join(distDir, "leaked"));
			writeFileSync(join(distDir, "leaked/index.html"), leaked);
		},
		// A fixture-only directory's file.
		"directory-file": (distDir) => {
			mkdirSync(join(distDir, "es/fixture-learn"), { recursive: true });
			writeFileSync(join(distDir, "es/fixture-learn/data.json"), "{}");
		},
		// A manifest entry or a sitemap URL of a fixture page, with no file.
		"published-entry": (_, releaseDir) =>
			editJson(join(releaseDir, "published.json"), (published) => ({ ...published, excluded: [...published.excluded, { key: "learn/fixture-withdrawn", locale: "en", reason: "withdrawn" }] })),
		"sitemap-url": (distDir) => {
			const sitemap = join(distDir, "sitemap-en.xml");
			writeFileSync(sitemap, readFileSync(sitemap, "utf8").replace("</urlset>", `<url><loc>${SITE_URL}/markets/fixture-alpha/</loc></url></urlset>`));
		},
	};
	for (const [name, change] of Object.entries(cases)) {
		const site = plainVariant(name, change);
		assert.throws(() => checkNoFixtures(site, fixtures), assert.AssertionError, name);
	}
});

// The third round of the review of 2026-11-29: the release directory compared by device and inode (blocker) and every
// HTML file of the plain build held to the registry's published pages (item 2).

/** `objects.json` of a changed copy recomputed from its dist/, as the build would write it (with the copy's generation). */
const recomputeObjects = (distDir, releaseDir) =>
	editJson(join(releaseDir, "objects.json"), ({ generation }) => ({ generation, ...objectManifest(distDir) }));

test("3: a fixture page without its markers, moved under /blog/ or elsewhere, fails the plain build's check", async () => {
	const fixtures = await bFixtureInventory();
	const fixtureMain = readFileSync(join(first.distDir, "learn/fixture-partial/index.html"), "utf8").match(/<main\b[\s\S]*<\/main>/)[0];
	const unmarkedMain = fixtureMain.replace(/ data-fixture-(?:page|provider)="[^"]*"/g, "");
	assert.notEqual(unmarkedMain, fixtureMain, "the markers were there");
	const blog = readFileSync(join(plain.distDir, "blog/index.html"), "utf8");
	assert.match(blog, /<meta name="robots" content="noindex, nofollow"/);
	const moved = (target, template) => (distDir, releaseDir) => {
		mkdirSync(join(distDir, dirname(target)), { recursive: true });
		writeFileSync(join(distDir, target), template.replace(/<main\b[\s\S]*<\/main>/, () => unmarkedMain));
		recomputeObjects(distDir, releaseDir);
	};
	const notFound = readFileSync(join(plain.distDir, "404.html"), "utf8");
	for (const [name, target, template] of [
		// The reviewer's input: the <main> of /learn/fixture-partial/ in a copy of /blog/ at /blog/review-note/, both
		// markers removed, the blog's noindex kept, objects.json recomputed. Passed every check before this round.
		["blog-review-note", "blog/review-note/index.html", blog],
		// The same kind: below a real indexable page's directory, keeping the noindex of the copy it came from.
		["support-old", "support/old/index.html", blog],
		// And a directory named like the 404 page, from a copy of it.
		["404-directory", "404/index.html", notFound],
	]) {
		const site = plainVariant(name, moved(target, template));
		assert.ok(readFileSync(join(site.distDir, target), "utf8").includes(unmarkedMain), `${name}: the fixture's <main> is there`);
		assert.doesNotMatch(readFileSync(join(site.distDir, target), "utf8"), /data-fixture-/, `${name}: without markers`);
		checkManifests(site);
		assert.throws(() => checkNoFixtures(site, fixtures), /every HTML file of dist\/ is a page or notice of published\.json/, name);
	}
	// A published.json entry cannot vouch for another file than its URL's.
	const vouched = plainVariant("vouched", (distDir, releaseDir) => {
		moved("blog/review-note/index.html", blog)(distDir, releaseDir);
		editJson(join(releaseDir, "published.json"), (published) => ({
			...published,
			pages: published.pages.map((entry) => (entry.key === "terms" ? { ...entry, file: "blog/review-note/index.html" } : entry)),
		}));
	});
	assert.throws(() => checkNoFixtures(vouched, fixtures), /file is the file of its URL/);
	// Second rework (2026-11-30, int2-b.md, B important 3, its last sentence): the fixture's <main> written over the
	// registered /blog/ page itself, objects.json recomputed. The static pages carry the SHA-256 the build recorded.
	const overlaid = plainVariant("blog-overlay", (distDir, releaseDir) => {
		writeFileSync(join(distDir, "blog/index.html"), blog.replace(/<main\b[\s\S]*<\/main>/, () => unmarkedMain));
		recomputeObjects(distDir, releaseDir);
	});
	assert.throws(() => checkManifests(overlaid), /blog\/index\.html: sha256/);
	// A static page the build did not record, or one moved out of the existing noindex pages, fails too.
	const unrecorded = plainVariant("blog-unrecorded", (_, releaseDir) =>
		editJson(join(releaseDir, "published.json"), (published) => ({ ...published, staticPages: published.staticPages.filter((entry) => entry.file !== "blog/index.html") })),
	);
	assert.throws(() => checkManifests(unrecorded), /\/blog\/: the existing noindex page is a static page of published\.json/);
	const elsewhere = plainVariant("static-elsewhere", (_, releaseDir) =>
		editJson(join(releaseDir, "published.json"), (published) => ({ ...published, staticPages: published.staticPages.map((entry) => (entry.file === "blog/index.html" ? { ...entry, file: "support/index.html" } : entry)) })),
	);
	assert.throws(() => checkManifests(elsewhere), /support\/index\.html: at or below \/blog\//);
	// The plain build itself passes, and its static pages (published.json `staticPages`, as Astro generated them) are
	// exactly what it writes beyond the pages and notices: no list fixed in a test (review of 2026-11-30, B important 2).
	checkNoFixtures(PLAIN, fixtures);
	checkStaticPageRoutes(PLAIN);
});

/**
 * The plain build's static pages by what the build registered (published.json `staticPages`, from Astro's routes),
 * never by a list of files fixed here: exactly the HTML files beyond the pages and notices; the 404 page and /blog/
 * once each; every other entry a post of the blog's collection (route /blog/[...slug], key blog, a file below blog/).
 * Integration branch, third rework, B important 1: the list fixed at the 404 page and /blog/ failed the source tests
 * once the first real post, src/content/blog/review-entry.md, was added.
 */
function checkStaticPageRoutes(site) {
	const listed = new Set([...site.published.pages, ...site.published.notices].map((entry) => entry.file));
	assert.deepEqual(site.pages.map((entry) => entry.file).filter((file) => !listed.has(file)), site.published.staticPages.map((entry) => entry.file));
	const posts = site.published.staticPages.filter((entry) => entry.route === "/blog/[...slug]");
	const others = site.published.staticPages.filter((entry) => entry.route !== "/blog/[...slug]");
	assert.deepEqual(others.map((entry) => `${entry.route} ${entry.file}`), ["/404 404.html", "/blog blog/index.html"]);
	for (const post of posts) {
		assert.equal(post.key, "blog", post.file);
		assert.match(post.file, /^blog\/(?:[^/]+\/)+index\.html$/, `${post.file}: a post's page below /blog/`);
	}
	return posts.map((post) => post.file);
}

test("B important 1 (third rework): the first real blog post passes the plain build's checks; the static pages follow the registration", async () => {
	const fixtures = await bFixtureInventory();
	// Whatever posts the source has: the check takes them from the registration, so it holds with none and with some.
	const existing = checkStaticPageRoutes(PLAIN);
	// The reviewer's input, as the build registers it: src/content/blog/review-entry.md gives /blog/review-entry/ (a
	// noindex page from the blog's template, here a copy of /blog/), listed by Astro under /blog/[...slug] with its
	// SHA-256; objects.json recomputed. The list fixed at the 404 page and /blog/ rejected this third entry. (Run in a
	// copy whose source already has that post, the reviewer's other address, /blog/field-notes/, is used instead.)
	// (A name no post of the source already uses, so the probe never overwrites one: round 3 check, B important 1.)
	let file = "blog/review-entry/index.html";
	for (let n = 2; existing.includes(file); n += 1) file = `blog/review-entry-${n}/index.html`;
	const blog = readFileSync(join(plain.distDir, "blog/index.html"), "utf8");
	const sha256 = (text) => createHash("sha256").update(text).digest("hex");
	const addPost = (distDir) => {
		mkdirSync(join(distDir, dirname(file)), { recursive: true });
		writeFileSync(join(distDir, file), blog);
	};
	const withPost = plainVariant("first-blog-post", (distDir, releaseDir) => {
		addPost(distDir);
		editJson(join(releaseDir, "published.json"), (published) => ({
			...published,
			staticPages: [...published.staticPages, { key: "blog", route: "/blog/[...slug]", file, sha256: sha256(blog) }].sort((a, b) => (a.file < b.file ? -1 : 1)),
		}));
		recomputeObjects(distDir, releaseDir);
	});
	checkManifests(withPost);
	checkNoFixtures(withPost, fixtures);
	assert.deepEqual(checkStaticPageRoutes(withPost), [...existing, file].sort());
	// Still refused: the post's file not registered by Astro, and a post entry with another page's key, and a missing 404.
	const unregistered = plainVariant("blog-post-unregistered", (distDir, releaseDir) => {
		addPost(distDir);
		recomputeObjects(distDir, releaseDir);
	});
	assert.throws(() => checkStaticPageRoutes(unregistered));
	assert.throws(() => checkNoFixtures(unregistered, fixtures), /every HTML file of dist\/ is a page or notice of published\.json/);
	const edit = (change) => ({ ...withPost, published: { ...withPost.published, staticPages: change(withPost.published.staticPages) } });
	assert.throws(() => checkStaticPageRoutes(edit((pages) => pages.map((entry) => (entry.file === file ? { ...entry, key: "404" } : entry)))), new RegExp(file.replace(/[/.]/g, "\\$&")));
	assert.throws(() => checkStaticPageRoutes(edit((pages) => pages.filter((entry) => entry.route !== "/404"))));
});

test("7: a release directory that is dist/ by another name, in other case or through a linked parent, fails the build", (t) => {
	// Blocker, the reviewer's input: the build writes dist/, WEBSITE_RELEASE_DIR names …/DIST. On a case-insensitive file
	// system (APFS here) that is dist/ itself; the build exited 0 with both manifests in dist/. On a case-sensitive one
	// …/DIST is another directory and the build must succeed: the check follows the file system, not the spelling.
	// The link lives outside the project, so that nothing scanning apps/website meets it.
	const links = mkdtempSync(join(tmpdir(), "release-alias-"));
	t.after(() => rmSync(links, { recursive: true, force: true }));
	const same = (a, b) => existsSync(a) && existsSync(b) && statSync(a).dev === statSync(b).dev && statSync(a).ino === statSync(b).ino;
	for (const [name, release, alias] of [
		["release-case-alias", join(WORK, "release-case-alias", "DIST"), join(WORK, "release-case-alias", "DIST")],
		// The same kind: the parent reached through a symbolic link, the last part in other case, a directory below it.
		["release-linked-case-alias", join(links, "via", "Dist", ".release"), join(links, "via", "Dist")],
	]) {
		const directory = join(WORK, name);
		const result = build(name, { ...ISOLATED_ENV, WEBSITE_RELEASE_DIR: release }, (path) => {
			mkdirSync(path, { recursive: true });
			if (name === "release-linked-case-alias") symlinkSync(path, join(links, "via"));
		});
		// Whether the name the build was given is dist/ on this file system: the case decides on APFS, not on ext4.
		const aliasIsDist = same(alias, join(directory, "dist"));
		if (aliasIsDist) {
			assert.notEqual(result.status, 0, `${name}: ${result.output.slice(-2000)}`);
			assert.match(result.output, /lies inside dist\//, name);
			for (const manifest of RELEASE_FILES) assert.equal(existsSync(join(directory, "dist", manifest)), false, `${name}: ${manifest} is not in dist/`);
			assert.equal(existsSync(join(directory, "dist", ".release")), false, name);
		} else {
			assert.equal(result.status, 0, `${name}: ${result.output.slice(-2000)}`);
			for (const manifest of RELEASE_FILES) assert.ok(existsSync(join(release, manifest)), `${name}: ${manifest} written`);
		}
	}
});

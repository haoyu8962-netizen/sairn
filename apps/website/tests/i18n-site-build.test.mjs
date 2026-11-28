// The multilingual site end to end (work package B, step 2): real `astro build`s with the fixture switch on, into
// directories under .release/ (Git-ignored), checked against the contract. The fixtures cover every page status of
// shared contract §3, a right-to-left language (Arabic), a language with no page at all (German), a language with
// generated but no indexable pages (Korean) and a language whose pages are only pending (Japanese). Also: two equal
// builds give byte-equal sitemaps, and each injected sitemap fault fails the build with a non-zero exit code.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "../src/config/brand.ts";
import { RISK_SENTENCE } from "../src/config/copy.ts";
import { LOCALES, localeOfPath } from "../src/i18n/locales.ts";
import { byName, closest, findAll, hasAttr, normalizedText } from "./built/html.mjs";
import {
	checkCanonical,
	checkHreflang,
	checkInternalLinks,
	checkLanguageAndDirection,
	checkLanguageHomes,
	checkManifests,
	checkRestrictedNotice,
	checkSitemaps,
	linkedLocales,
	loadSite,
} from "./i18n-site-checks.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = join(WEBSITE_ROOT, "tests/site-build.mjs");
mkdirSync(join(WEBSITE_ROOT, ".release"), { recursive: true });
const WORK = mkdtempSync(join(WEBSITE_ROOT, ".release/i18n-site-test-"));
test.after(() => rmSync(WORK, { recursive: true, force: true }));

/** The caller's environment without any publication switch, plus `extra`. */
function environment(extra = {}) {
	const env = { ...process.env };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_")) delete env[name];
	return { ...env, ...extra };
}

function build(name, extra = {}) {
	const directory = join(WORK, name);
	const distDir = join(directory, "dist");
	const releaseDir = join(directory, "release");
	const result = spawnSync(process.execPath, [BUILD, distDir, join(directory, "cache")], {
		cwd: WEBSITE_ROOT,
		env: environment({ WEBSITE_RELEASE_DIR: releaseDir, ...extra }),
		encoding: "utf8",
	});
	return { status: result.status, output: `${result.stdout}\n${result.stderr}`, distDir, releaseDir };
}

const first = build("fixtures", { WEBSITE_FIXTURES: "1" });
assert.equal(first.status, 0, first.output);
const SITE = loadSite({ distDir: first.distDir, releaseDir: first.releaseDir, siteUrl: SITE_URL });
const page = (path) => {
	const found = SITE.page(path);
	assert.ok(found, `${path} is built`);
	return found;
};

test("the fixture build generates exactly the pages the registry says, in their languages", () => {
	const fixturePaths = SITE.pages.map((entry) => entry.path).filter((path) => path.includes("fixture")).sort();
	assert.deepEqual(fixturePaths, [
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
	]);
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
	assert.equal(SITE.files.some((file) => /^sitemap-\d+\.xml$|^sitemap-.*-\d+\.xml$/.test(file)), false, "no numbered file");
	const lastmod = (loc) => Object.values(byFile).flat().find((url) => url.loc === `${SITE_URL}${loc}`)?.lastmod;
	assert.equal(lastmod("/learn/fixture-partial/"), "2026-11-25T06:00:00Z", "modifiedAt when the ledger has one");
	assert.equal(lastmod("/zh-hans/learn/fixture-partial/"), "2026-11-20T06:00:00Z", "publishedAt otherwise");
	assert.equal(lastmod("/fixture-learn/"), null, "derived pages have no lastmod");
	assert.equal(lastmod("/"), null, "existing pages have no lastmod");
	const robots = readFileSync(join(SITE.distDir, "robots.txt"), "utf8");
	assert.match(robots, new RegExp(`^Sitemap: ${SITE_URL.replace(/\./g, "\\.")}/sitemap-index\\.xml$`, "m"));
});

test("4: the same input builds byte-equal sitemaps", () => {
	const second = build("fixtures-again", { WEBSITE_FIXTURES: "1" });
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
	// Without the fixture switch the fault variable is ignored: the release script and CI never set either.
	const ignored = build("fault-ignored", { WEBSITE_FIXTURE_SITEMAP_FAULT: "duplicate" });
	assert.equal(ignored.status, 0, ignored.output);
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
	const homes = new Set(LOCALES.filter((row) => row.segment).map((row) => `/${row.segment}/`));
	for (const entry of SITE.pages.filter((candidate) => candidate.path.includes("fixture") || homes.has(candidate.path))) {
		const locale = localeOfPath(entry.path);
		const row = LOCALES.find((candidate) => candidate.code === locale);
		for (const link of findAll(entry.document, (element) => element.name === "a" && /[?&]utm_source=website\b/.test(element.attrs.href ?? ""))) {
			const url = new URL(link.attrs.href);
			assert.match(url.searchParams.get("utm_campaign"), new RegExp(`^${locale.toLowerCase()}_(?:home|learn|glossary|markets)$`), entry.file);
			assert.deepEqual(url.searchParams.getAll("lang"), row.terminalLang ? [row.terminalLang] : [], `${entry.file}: lang`);
			checked.add(locale);
		}
	}
	assert.deepEqual([...checked].sort(), ["ar", "en", "es", "hi", "ko", "zh-Hans"].sort());
	const home = page("/zh-hans/");
	const group = findAll(home.document, hasAttr("data-cta-group"))[0];
	const link = findAll(group, byName("a"))[0];
	assert.equal(new URL(link.attrs.href).searchParams.get("utm_campaign"), "zh-hans_home");
	assert.equal(new URL(link.attrs.href).searchParams.get("lang"), "zh");
	assert.match(normalizedText(group), /保证金/, "the language home's call to action carries its risk sentence");
	assert.equal(normalizedText(group).includes(RISK_SENTENCE), false, "in its own language");
});

test("12: the left-to-right isolate wraps contract codes inside right-to-left pages too", () => {
	const market = page("/markets/fixture-alpha/");
	const coin = findAll(market.document, hasAttr("data-fixture-coin"))[0];
	const bdi = findAll(coin, byName("bdi"))[0];
	assert.equal(bdi?.attrs.dir, "ltr");
	assert.equal(closest(bdi, byName("p")), coin);
});

test("without the fixture switch nothing of the fixtures reaches dist/", () => {
	const plain = build("plain");
	assert.equal(plain.status, 0, plain.output);
	const site = loadSite({ distDir: plain.distDir, releaseDir: plain.releaseDir, siteUrl: SITE_URL });
	assert.deepEqual(site.files.filter((file) => /fixture/i.test(file)), []);
	for (const file of site.files.filter((name) => /\.(?:html|xml|txt|json)$/.test(name))) {
		assert.doesNotMatch(readFileSync(join(plain.distDir, file), "utf8"), /fixture/i, file);
	}
	assert.doesNotMatch(JSON.stringify(site.published), /fixture/i);
	assert.deepEqual(
		site.pages.map((entry) => entry.path).sort(),
		["/", "/404.html", "/blog/", "/privacy/", "/risk/", "/support/", "/terms/"],
	);
	assert.deepEqual(
		site.files.filter((file) => file.startsWith("sitemap")),
		["sitemap-en.xml", "sitemap-index.xml"],
	);
});

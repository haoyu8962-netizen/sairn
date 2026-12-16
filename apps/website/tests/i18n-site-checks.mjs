// Checks of a built site against the multilingual contract (work package B, step 2: acceptance 1–9), shared by the
// fixture build (tests/i18n-site-build.test.mjs) and the normal build (tests/built/i18n-site.test.mjs). Each check
// reads only dist/ and the release files, never the registry, so it tests what the build actually wrote. The release
// files are read through readReleaseFiles() (integrations/release-files.mjs): a release directory that mixes two
// builds' generations fails loadSite() before any check reads it (shared contract §7, 2026-11-30).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { STATIC_ROUTES } from "../integrations/publication.mjs";
import { readReleaseFiles } from "../integrations/release-files.mjs";
import { LOCALES, localeOfPath } from "../src/i18n/locales.ts";
import { EXISTING_PAGES } from "../src/lib/publication/providers/existing.ts";
import { byName, findAll, hasAttr, normalizedText, parseHtml } from "./built/html.mjs";

export const SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";
export const RESTRICTED_ANCHOR = "/terms/#22-restricted-persons";

export function listFiles(directory) {
	const walk = (current) =>
		readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
			const path = join(current, entry.name);
			return entry.isDirectory() ? walk(path) : [relative(directory, path).split(sep).join("/")];
		});
	return walk(directory).sort();
}

/** Everything the checks read, parsed once. */
export function loadSite({ distDir, releaseDir, siteUrl }) {
	const files = listFiles(distDir);
	const pages = files
		.filter((file) => file.endsWith(".html"))
		.map((file) => {
			const html = readFileSync(join(distDir, file), "utf8");
			const document = parseHtml(html);
			const path = file === "404.html" ? "/404.html" : `/${file.slice(0, -"index.html".length)}`;
			const meta = (name) => findAll(document, (element) => element.name === "meta" && element.attrs.name === name)[0]?.attrs.content;
			const property = (name) => findAll(document, (element) => element.name === "meta" && element.attrs.property === name).map((element) => element.attrs.content);
			const links = (rel) => findAll(document, (element) => element.name === "link" && element.attrs.rel === rel);
			const html_ = findAll(document, byName("html"))[0];
			return {
				file,
				path,
				html,
				document,
				lang: html_?.attrs.lang,
				dir: html_?.attrs.dir,
				ogLocale: property("og:locale"),
				// Set by work package B's fixture route only (fixture-page.astro): the provider of the page it rendered.
				fixtureProvider: findAll(document, hasAttr("data-fixture-provider"))[0]?.attrs["data-fixture-provider"] ?? null,
				robots: meta("robots") ?? "",
				indexable: !/\bnoindex\b/.test(meta("robots") ?? ""),
				canonical: links("canonical").map((link) => link.attrs.href),
				alternates: links("alternate").map((link) => ({ hreflang: link.attrs.hreflang, href: link.attrs.href })),
				sitemapLinks: links("sitemap").map((link) => link.attrs.href),
			};
		});
	// One build's files or none: two generations, or a file missing beside the others, throw here.
	const release = readReleaseFiles(releaseDir);
	if (!release) throw new Error(`${releaseDir} holds no release files: run the build first`);
	return {
		distDir,
		siteUrl,
		files,
		pages,
		page: (path) => pages.find((page) => page.path === path),
		generation: release.generation,
		published: release.published,
		objects: release.objects,
		fixtures: release.fixtures,
	};
}

export function parseXml(xml) {
	const document = new JSDOM(xml, { contentType: "application/xml" }).window.document;
	assert.equal(document.getElementsByTagName("parsererror").length, 0, "the file parses as XML");
	return document;
}

/**
 * The old address of the site's one sitemap (the @astrojs/sitemap file before the locale sitemaps): kept, serving the
 * sitemap index byte for byte (src/pages/sitemap-0.xml.ts; shared contract §8, changed 2026-11-29).
 */
export const LEGACY_SITEMAP = "sitemap-0.xml";

/** The sitemap files of dist/: the index and the locale files with their `<url>` entries; the legacy alias apart. */
export function readSitemaps(site) {
	const names = site.files.filter((file) => /^sitemap[^/]*\.xml$/.test(file) && file !== LEGACY_SITEMAP);
	const parsed = Object.fromEntries(names.map((name) => [name, parseXml(readFileSync(join(site.distDir, name), "utf8"))]));
	return { names, parsed };
}

const localeOfLang = (lang) => LOCALES.find((locale) => locale.lang === lang)?.code;

/**
 * `og:locale` per locale, written out here rather than imported from src/lib/seo.ts, so that a wrong table there
 * fails: Open Graph's language_TERRITORY, English keeping the `en_US` the site always had.
 */
export const EXPECTED_OG_LOCALES = {
	en: "en_US",
	"zh-Hans": "zh_CN",
	"zh-Hant": "zh_TW",
	ja: "ja_JP",
	es: "es_ES",
	fr: "fr_FR",
	hi: "hi_IN",
	ar: "ar_AR",
	ko: "ko_KR",
	de: "de_DE",
};

export function checkLanguageAndDirection(site) {
	for (const page of site.pages) {
		const locale = localeOfPath(page.path);
		const row = LOCALES.find((entry) => entry.code === locale);
		assert.equal(page.lang, row.lang, `${page.file}: <html lang> is the language of its directory`);
		assert.equal(page.dir, row.code === "ar" ? "rtl" : "ltr", `${page.file}: dir is rtl exactly for Arabic`);
		assert.deepEqual(page.ogLocale, [EXPECTED_OG_LOCALES[locale]], `${page.file}: og:locale is the one of its language`);
	}
}

/** Pages that carry hreflang: each lists its group (itself included), the links are mutual and absolute. */
export function checkHreflang(site) {
	const origin = new URL(site.siteUrl).origin;
	const byUrl = new Map(site.pages.map((page) => [`${origin}${page.path}`, page]));
	let grouped = 0;
	for (const page of site.pages) {
		if (page.alternates.length === 0) continue;
		grouped += 1;
		assert.ok(page.indexable, `${page.file}: only indexable pages carry hreflang`);
		const self = `${origin}${page.path}`;
		const locales = page.alternates.filter((link) => link.hreflang !== "x-default");
		assert.ok(locales.some((link) => link.href === self), `${page.file}: lists itself`);
		const english = locales.find((link) => link.hreflang === "en");
		const xDefault = page.alternates.filter((link) => link.hreflang === "x-default");
		assert.deepEqual(xDefault.map((link) => link.href), english ? [english.href] : [], `${page.file}: x-default is the English version, when it exists`);
		assert.equal(new Set(locales.map((link) => link.hreflang)).size, locales.length, `${page.file}: one link per language`);
		for (const link of locales) {
			assert.ok(localeOfLang(link.hreflang), `${page.file}: hreflang ${link.hreflang} is a lang value of the locale table`);
			assert.match(link.href, new RegExp(`^${origin.replace(/[.]/g, "\\.")}/(?:[a-z0-9-]+/)*$`), `${page.file}: ${link.href}`);
			const other = byUrl.get(link.href);
			assert.ok(other, `${page.file}: ${link.href} is a page of the build`);
			assert.ok(other.indexable, `${page.file}: ${link.href} is indexable (a noindex version is in nobody's hreflang)`);
			assert.equal(localeOfLang(link.hreflang), localeOfPath(other.path), `${page.file}: ${link.href} is in ${link.hreflang}`);
			assert.deepEqual(
				[...other.alternates].sort((a, b) => a.hreflang.localeCompare(b.hreflang)),
				[...page.alternates].sort((a, b) => a.hreflang.localeCompare(b.hreflang)),
				`${link.href} lists the same group back`,
			);
		}
	}
	return grouped;
}

/** Indexable pages point their canonical URL at themselves; noindex pages have none. */
export function checkCanonical(site) {
	const origin = new URL(site.siteUrl).origin;
	for (const page of site.pages) {
		if (page.indexable) assert.deepEqual(page.canonical, [`${origin}${page.path}`], `${page.file}: canonical is itself`);
		else {
			assert.deepEqual(page.canonical, [], `${page.file}: a noindex page has no canonical URL`);
			assert.deepEqual(page.alternates, [], `${page.file}: a noindex page has no hreflang`);
		}
		assert.deepEqual(page.sitemapLinks, ["/sitemap-index.xml"], `${page.file}: <link rel="sitemap"> points at the index`);
	}
}

/** Language homes are canonical-only (contract §8). */
export function checkLanguageHomes(site) {
	const homes = site.pages.filter((page) => LOCALES.some((locale) => locale.segment && page.path === `/${locale.segment}/`));
	for (const home of homes) {
		assert.deepEqual(home.alternates, [], `${home.file}: a language home has no hreflang`);
		assert.ok(home.indexable, `${home.file}: a language home is indexable`);
	}
	return homes.map((home) => localeOfPath(home.path));
}

/**
 * The sitemaps: exactly the index plus one file per locale with indexable pages, each only that locale's pages;
 * their union equals published.json's `pages` and the indexable HTML of dist/. Returns the URLs per file.
 */
export function checkSitemaps(site) {
	const origin = new URL(site.siteUrl).origin;
	const { names, parsed } = readSitemaps(site);
	const indexableUrls = site.pages.filter((page) => page.indexable).map((page) => `${origin}${page.path}`).sort();
	const localesWithPages = LOCALES.filter((locale) => indexableUrls.some((url) => localeOfPath(new URL(url).pathname) === locale.code));
	const expectedFiles = localesWithPages.map((locale) => `sitemap-${locale.file}.xml`);
	assert.deepEqual([...names].sort(), ["sitemap-index.xml", ...expectedFiles].sort(), "the index plus one file per locale with indexable pages");
	// The old address serves the index itself, so whoever submitted it reaches every locale's file.
	assert.ok(site.files.includes(LEGACY_SITEMAP), `${LEGACY_SITEMAP} is still served`);
	assert.ok(
		readFileSync(join(site.distDir, LEGACY_SITEMAP)).equals(readFileSync(join(site.distDir, "sitemap-index.xml"))),
		`${LEGACY_SITEMAP} is the sitemap index, byte for byte`,
	);

	const index = parsed["sitemap-index.xml"].documentElement;
	assert.equal(index.localName, "sitemapindex");
	assert.equal(index.namespaceURI, SITEMAP_NAMESPACE);
	const listed = [...index.getElementsByTagNameNS(SITEMAP_NAMESPACE, "sitemap")].map((entry) => {
		const children = [...entry.children].map((child) => child.localName);
		assert.deepEqual(children, ["loc"], "the index writes <loc> only, no <lastmod>");
		return entry.textContent.trim();
	});
	assert.deepEqual(listed, expectedFiles.map((file) => `${origin}/${file}`), "the index lists the locale files in locale-table order");

	const byFile = {};
	const all = [];
	for (const file of expectedFiles) {
		const root = parsed[file].documentElement;
		assert.equal(root.localName, "urlset", file);
		assert.equal(root.namespaceURI, SITEMAP_NAMESPACE, file);
		const locale = localesWithPages[expectedFiles.indexOf(file)].code;
		const urls = [...root.getElementsByTagNameNS(SITEMAP_NAMESPACE, "url")].map((entry) => {
			const children = [...entry.children].map((child) => child.localName);
			assert.ok(["loc", "loc,lastmod"].includes(children.join(",")), `${file}: <url> has <loc> and an optional <lastmod> only`);
			const loc = entry.getElementsByTagNameNS(SITEMAP_NAMESPACE, "loc")[0].textContent;
			const lastmod = entry.getElementsByTagNameNS(SITEMAP_NAMESPACE, "lastmod")[0]?.textContent ?? null;
			assert.equal(localeOfPath(new URL(loc).pathname), locale, `${file}: ${loc} belongs to ${locale}`);
			return { loc, lastmod };
		});
		assert.deepEqual(urls.map((url) => url.loc), [...urls.map((url) => url.loc)].sort(), `${file}: sorted by URL`);
		assert.doesNotMatch(readFileSync(join(site.distDir, file), "utf8"), /changefreq|priority|xhtml:link|hreflang/, file);
		byFile[file] = urls;
		all.push(...urls.map((url) => url.loc));
	}
	assert.equal(new Set(all).size, all.length, "no URL appears twice");
	assert.deepEqual([...all].sort(), indexableUrls, "the sitemaps list exactly the indexable pages of dist/");
	assert.deepEqual(site.published.pages.map((page) => page.url).sort(), indexableUrls, "published.json pages = the indexable pages of dist/");

	const lastmods = Object.fromEntries(Object.values(byFile).flat().map((url) => [url.loc, url.lastmod]));
	for (const page of site.published.pages) {
		assert.equal(lastmods[page.url], page.modifiedAt ?? page.publishedAt ?? null, `${page.url}: lastmod is modifiedAt, else publishedAt`);
	}
	return byFile;
}

/** published.json against the contract format and dist/; objects.json against dist/. */
export function checkManifests(site) {
	const { published, objects, fixtures } = site;
	// One generation in all three files (loadSite() already refused a mix), 32 hexadecimal digits.
	assert.match(site.generation, /^[0-9a-f]{32}$/);
	assert.deepEqual(Object.keys(published), ["generation", "builtAt", "commit", "pages", "excluded", "notices", "staticPages"]);
	assert.deepEqual(Object.keys(fixtures), ["generation", "pages"]);
	assert.ok(Array.isArray(fixtures.pages), "fixture-pages.json lists the fixture providers' pages");
	assert.match(published.builtAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
	assert.ok(published.commit === null || /^[0-9a-f]{40}$/.test(published.commit));
	const keys = ["key", "type", "locale", "url", "file", "sha256", "publishedAt", "modifiedAt", "revision", "translatedFrom", "stale", "answers", "alternates"];
	const origin = new URL(site.siteUrl).origin;
	for (const page of published.pages) {
		assert.deepEqual(Object.keys(page), keys, page.url);
		// `alternates` is the same set the page's HTML lists in hreflang (x-default aside), from one registry query.
		const html = site.page(new URL(page.url).pathname);
		assert.ok(html, `${page.url}: published.json lists a page of the build`);
		assert.equal(page.url.startsWith(origin), true, page.url);
		const hreflang = html.alternates.filter((link) => link.hreflang !== "x-default").map((link) => localeOfLang(link.hreflang));
		assert.deepEqual([...page.alternates].sort(), [...hreflang].sort(), `${page.file}: published.json alternates = the page's hreflang`);
		assert.ok(["learn", "glossary", "market", "derived", "existing"].includes(page.type), page.url);
		const bytes = readFileSync(join(site.distDir, page.file));
		assert.equal(page.sha256, createHash("sha256").update(bytes).digest("hex"), `${page.file}: sha256`);
		for (const answer of page.answers) {
			const html = readFileSync(join(site.distDir, page.file), "utf8");
			assert.match(html, new RegExp(`id="${answer.anchor}"`), `${page.file}: answer anchor ${answer.anchor} exists`);
		}
	}
	for (const entry of published.excluded) {
		assert.deepEqual(Object.keys(entry), ["key", "locale", "reason"]);
		assert.equal(published.pages.some((page) => page.key === entry.key && page.locale === entry.locale), false, `${entry.key} ${entry.locale}`);
	}
	for (const notice of published.notices) {
		assert.deepEqual(Object.keys(notice), ["key", "locale", "url", "file", "target"]);
		const page = site.page(new URL(notice.url).pathname);
		assert.ok(page && !page.indexable, `${notice.url}: a notice page is built and noindex`);
	}
	checkStaticPages(site);

	assert.deepEqual(Object.keys(objects), ["generation", "objects"]);
	assert.deepEqual(objects.objects.map((object) => object.path), site.files, "objects.json lists exactly the files of dist/");
	for (const object of objects.objects) {
		assert.deepEqual(Object.keys(object), ["path", "bytes", "md5", "cacheGroup"]);
		assert.doesNotMatch(object.path, /^\//);
		const bytes = readFileSync(join(site.distDir, object.path));
		assert.equal(object.bytes, statSync(join(site.distDir, object.path)).size);
		assert.equal(object.md5, createHash("md5").update(bytes).digest("hex"), object.path);
		assert.equal(object.cacheGroup, object.path.startsWith("_astro/") ? "hashed" : object.path.endsWith(".html") ? "html" : "static", object.path);
	}
	assert.ok(objects.objects.some((object) => object.path === "sitemap-index.xml"), "the sitemap index is in the object manifest");
	assert.equal(site.files.includes("publication-manifest.json"), false, "the manifest data file is not left in dist/");
}

/** Every same-site link of every page leads to a file of dist/. */
export function checkInternalLinks(site) {
	const origin = new URL(site.siteUrl).origin;
	const files = new Set(site.files);
	const resolves = (path) => {
		const clean = decodeURIComponent(path);
		if (clean.endsWith("/")) return files.has(`${clean.slice(1)}index.html`);
		return files.has(clean.slice(1)) || files.has(`${clean.slice(1)}/index.html`);
	};
	const broken = [];
	for (const page of site.pages) {
		const hrefs = findAll(page.document, (element) => (element.name === "a" || element.name === "link") && element.attrs.href).map((element) => element.attrs.href);
		for (const href of hrefs) {
			if (/^(?:mailto:|#)/.test(href)) continue;
			const url = new URL(href, `${origin}${page.path}`);
			if (url.origin !== origin) continue;
			if (!resolves(url.pathname)) broken.push(`${page.file}: ${href}`);
		}
	}
	assert.deepEqual(broken, [], "every internal link leads to a built file");
}

/** Every page carries the restricted-location notice in a <p data-restricted-notice> linking to Terms §2.2. */
export function checkRestrictedNotice(site) {
	for (const page of site.pages) {
		const notices = findAll(page.document, hasAttr("data-restricted-notice"));
		assert.equal(notices.length, 1, `${page.file}: one restricted-location notice`);
		assert.equal(notices[0].name, "p", page.file);
		const links = findAll(notices[0], byName("a")).map((link) => link.attrs.href);
		assert.deepEqual(links, [RESTRICTED_ANCHOR], `${page.file}: the notice links to Terms §2.2`);
		assert.ok(normalizedText(notices[0]).length > 20, page.file);
	}
}

/** The locales that appear anywhere a reader can pick a language: switcher links, 404 links and header/footer. */
export function linkedLocales(site) {
	const seen = new Set();
	for (const page of site.pages) {
		for (const link of findAll(page.document, (element) => element.name === "a" && element.attrs.hreflang)) {
			seen.add(localeOfLang(link.attrs.hreflang));
		}
		for (const link of findAll(page.document, (element) => element.name === "a" && element.attrs.href?.startsWith("/"))) {
			seen.add(localeOfPath(link.attrs.href));
		}
	}
	return seen;
}

export function existsIn(site, file) {
	return existsSync(join(site.distDir, file));
}

/** The attributes B's fixture route writes on the pages it renders (src/lib/publication/fixture-page.astro). */
export const FIXTURE_MARKERS = ["data-fixture-provider", "data-fixture-page"];

/**
 * The static pages of published.json (`staticPages`, integrations/publication.mjs STATIC_ROUTES): the HTML files the
 * build writes outside the registry's pages, as Astro reported it generated them: the existing noindex pages (404,
 * /blog/) and the blog's posts below /blog/. Each names an existing noindex page of the registry (providers/
 * existing.ts) and a route of STATIC_ROUTES that belongs to it, lies at that page's file or (for a subtree, /blog/)
 * below its directory, is a noindex page of dist/ with the SHA-256 the build recorded, and is no page or notice of
 * published.json. The blog's posts are never derived from their source files here (review of the integration
 * branch, 2026-11-30, B important 2: the test's reading of the front matter and its fixed list of two files both
 * disagreed with what Astro built).
 */
export function checkStaticPages(site) {
	const { staticPages } = site.published;
	assert.ok(Array.isArray(staticPages), "published.json lists its static pages");
	const fileOf = (path) => (path.endsWith("/") ? `${path.slice(1)}index.html` : path.slice(1));
	const listed = new Set([...site.published.pages, ...site.published.notices].map((entry) => entry.file));
	const seen = new Set();
	for (const entry of staticPages) {
		assert.deepEqual(Object.keys(entry), ["key", "route", "file", "sha256"], entry.file);
		assert.equal(STATIC_ROUTES.get(entry.route), entry.key, `${entry.file}: the route ${entry.route} is a static route of ${entry.key}`);
		const existing = EXISTING_PAGES.find((page) => page.key === entry.key);
		assert.ok(existing && !existing.indexable, `${entry.file}: ${entry.key} is an existing noindex page of the registry`);
		const own = fileOf(existing.path);
		const below = existing.subtree === true && entry.file.startsWith(own.replace(/index\.html$/, "")) && entry.file.endsWith("/index.html");
		assert.ok(entry.file === own || below, `${entry.file}: at or below ${existing.path}`);
		assert.ok(!seen.has(entry.file), `${entry.file}: listed once`);
		seen.add(entry.file);
		assert.ok(!listed.has(entry.file), `${entry.file}: a static page is no page or notice of published.json`);
		const page = site.pages.find((candidate) => candidate.file === entry.file);
		assert.ok(page, `${entry.file}: a static page of published.json is built`);
		assert.equal(page.indexable, false, `${entry.file}: a static page is noindex`);
		assert.equal(entry.sha256, createHash("sha256").update(readFileSync(join(site.distDir, entry.file))).digest("hex"), `${entry.file}: sha256`);
	}
	for (const page of EXISTING_PAGES.filter((candidate) => !candidate.indexable)) {
		assert.ok(seen.has(fileOf(page.path)), `${page.path}: the existing noindex page is a static page of published.json`);
	}
}

/**
 * Every HTML file of dist/ is a page the registry published (review of 2026-11-29, third round, item 2): a page of
 * published.json's `pages`, a migration notice of its `notices`, or one of `staticFiles`, by default published.json's
 * `staticPages` (checkStaticPages()). Anything else fails, with or without the fixture markers, at any path, noindex or
 * not: a fixture page stripped of its markers and moved under /blog/ is one more HTML file nobody registered.
 */
export function checkRegisteredHtml(site, staticFiles = (site.published.staticPages ?? []).map((entry) => entry.file)) {
	const entries = [...site.published.pages, ...site.published.notices];
	// An entry names the file of its own URL, so no entry can vouch for some other file.
	const fileOf = (pathname) => (pathname.endsWith("/") ? `${pathname.slice(1)}index.html` : pathname.slice(1));
	for (const entry of entries) assert.equal(entry.file, fileOf(new URL(entry.url).pathname), `published.json ${entry.key} ${entry.locale}: file is the file of its URL`);
	const registered = new Set([...entries.map((entry) => entry.file), ...staticFiles]);
	const unregistered = site.pages.map((page) => page.file).filter((file) => !registered.has(file));
	assert.deepEqual(unregistered, [], "every HTML file of dist/ is a page or notice of published.json or a listed static page");
}

/**
 * A build without the fixture switch has nothing of the fixtures, told by structure, not by the word "fixture" in a
 * page's text, which a real article or term may contain (review of 2026-11-29, second rework, item 3):
 * - every HTML file of dist/ is registered (checkRegisteredHtml(), third round, item 2);
 * - no page carries a marker of B's fixture route;
 * - no file of dist/, no object of objects.json and no sitemap URL lies at or under the path of a page the fixture
 *   providers report to the registry (`fixtures`: their pages in every status and their derived directories, such as
 *   /fixture-learn/), and no entry of published.json (pages, excluded, notices) names one of those pages or paths.
 * `fixtures` is `[{ key, locale, path }]` from the registry (tests/fixture-inventory.mjs); it is the one input the
 * checks take from outside dist/ and the manifests.
 */
export function checkNoFixtures(site, fixtures) {
	assert.ok(fixtures.length > 0, "the fixture inventory is not empty");
	checkRegisteredHtml(site);
	const marked = site.pages.flatMap((page) =>
		findAll(page.document, (element) => FIXTURE_MARKERS.some((name) => element.attrs?.[name] !== undefined)).map(() => page.file),
	);
	assert.deepEqual([...new Set(marked)], [], "no page carries the fixture route's markers");
	const paths = [...new Set(fixtures.map((page) => page.path))];
	const fixturePathOf = (path) => paths.find((fixture) => path === fixture || (fixture.endsWith("/") && path.startsWith(fixture)));
	const leaks = (label, path) => (fixturePathOf(path) ? [`${label} ${path} (fixture ${fixturePathOf(path)})`] : []);
	const keys = new Set(fixtures.map((page) => `${page.key} ${page.locale}`));
	const { published } = site;
	const found = [
		...site.files.flatMap((file) => leaks("dist/", `/${file}`)),
		...site.objects.objects.flatMap((object) => leaks("objects.json", `/${object.path}`)),
		...[...published.pages, ...published.excluded, ...published.notices].flatMap((entry) => [
			...(keys.has(`${entry.key} ${entry.locale}`) ? [`published.json ${entry.key} ${entry.locale}`] : []),
			...(entry.url ? leaks("published.json", new URL(entry.url).pathname) : []),
		]),
	];
	const { parsed } = readSitemaps(site);
	for (const [file, document] of Object.entries(parsed)) {
		for (const loc of document.getElementsByTagNameNS(SITEMAP_NAMESPACE, "loc")) found.push(...leaks(file, new URL(loc.textContent.trim()).pathname));
	}
	assert.deepEqual(found, [], "no file, object, manifest entry or sitemap URL is a fixture page's");
}

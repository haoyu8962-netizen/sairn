// Work package B, step 2, in node: the navigation the header and footer draw from the registry (directories, the
// language switcher, the language homes), the release-manifest helpers, the common dictionaries the layout reads,
// the per-language font fallbacks and the logical-direction rule for the shared layout files.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cacheGroup, objectManifest, publishedManifest, releaseDirectory } from "../integrations/release-files.mjs";
import { RESTRICTED_SHORT, RISK_SENTENCE } from "../src/config/copy.ts";
import { autonym, commonDictionary, commonText, splitAround } from "../src/i18n/common.ts";
import { LOCALES } from "../src/i18n/locales.ts";
import { manifestData } from "../src/lib/publication/manifest.ts";
import { directoryLinks, languageHomes, languageLinks, normalizePath, pageAtPath } from "../src/lib/publication/navigation.ts";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";

const PROVIDERS = [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider];
const BUILD = await resolvePublication({ providers: PROVIDERS, ledger: {}, mode: "build", fixtures: true });
const PLAIN = await resolvePublication({ providers: PROVIDERS, ledger: {}, mode: "build", fixtures: false });
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the language switcher links the same page in each generated language, else that language's home, else nothing", () => {
	assert.deepEqual(languageLinks(BUILD, { key: "learn/fixture-partial", locale: "zh-Hans" }), [
		{ locale: "en", href: "/learn/fixture-partial/", kind: "alternate" },
		{ locale: "es", href: "/es/learn/fixture-partial/", kind: "alternate" },
		{ locale: "hi", href: "/hi/", kind: "home" },
		{ locale: "ar", href: "/ar/", kind: "home" },
	]);
	// From an English page without a group (the existing pages), the switcher is the list of language homes.
	assert.deepEqual(languageLinks(BUILD, { locale: "en" }).map((link) => link.href), ["/zh-hans/", "/es/", "/hi/", "/ar/"]);
	// A language home links the others' homes and the English home.
	assert.deepEqual(languageLinks(BUILD, { key: "home", locale: "ar" }).map((link) => link.href), ["/", "/zh-hans/", "/es/", "/hi/"]);
	for (const link of [...languageLinks(BUILD, { locale: "en" }), ...languageLinks(BUILD, { key: "home", locale: "hi" })]) {
		assert.ok(!["de", "ko", "fr", "ja", "zh-Hant"].includes(link.locale), `${link.locale} has no generated home`);
	}
	assert.deepEqual(languageLinks(PLAIN, { locale: "en" }), [], "a site with English only shows no switcher");
	assert.deepEqual(languageHomes(BUILD).map((home) => home.locale), ["zh-Hans", "es", "hi", "ar"]);
	assert.deepEqual(languageHomes(PLAIN), []);
});

test("the header and footer show a directory only where it is generated", async () => {
	assert.deepEqual(directoryLinks(BUILD, "zh-Hans"), [{ key: "fixture-learn", label: "nav.learn", href: "/zh-hans/fixture-learn/" }]);
	assert.deepEqual(directoryLinks(BUILD, "hi"), []);
	assert.deepEqual(directoryLinks(PLAIN, "en"), []);
	// C's learn directory, declared the way C declares it, shows once one of its children is generated.
	const learn = {
		id: "learn-directory-example",
		derived: () => [{ key: "learn", path: "/learn/", title: "Learn", includes: (page) => page.type === "learn" }],
	};
	const withLearn = await resolvePublication({ providers: [...PROVIDERS, learn], ledger: {}, mode: "build", fixtures: true });
	assert.deepEqual(directoryLinks(withLearn, "es").map((link) => link.href), ["/es/learn/", "/es/fixture-learn/"]);
	assert.deepEqual(directoryLinks(withLearn, "hi").map((link) => link.href), [], "hi has a glossary term, no article");
});

test("a page is found by its URL, with or without the trailing slash Astro hands to pages", () => {
	assert.equal(normalizePath("/zh-hans"), "/zh-hans/");
	assert.equal(normalizePath("/404"), "/404.html");
	assert.equal(normalizePath("/robots.txt"), "/robots.txt");
	assert.equal(pageAtPath(BUILD, "/es/learn/fixture-partial")?.key, "learn/fixture-partial");
	assert.equal(pageAtPath(BUILD, "/blog/some-post/"), undefined, "subtree routes have no entry of their own");
	assert.equal(pageAtPath(BUILD, "/404")?.key, "404");
});

test("resolved pages name their provider, and fixture pages say so (routes take their pages by provider)", () => {
	assert.equal(BUILD.get("learn/fixture-partial", "en").provider, "fixtures");
	assert.equal(BUILD.get("learn/fixture-partial", "en").fixture, true);
	assert.equal(BUILD.get("glossary/fixture-rtl-term", "ar").provider, "fixtures-site");
	assert.equal(BUILD.get("fixture-learn", "en").fixture, true, "a fixture declaration is a fixture page");
	assert.deepEqual([BUILD.get("home", "es").provider, BUILD.get("home", "es").fixture], ["language-home", false]);
	assert.deepEqual([BUILD.get("terms", "en").provider, BUILD.get("terms", "en").fixture], ["existing", false]);
});

test("the manifest data lists the indexable pages, the excluded ones and the notices (contract §7)", () => {
	const data = manifestData(BUILD);
	assert.deepEqual(data.pages.map((page) => `${page.key} ${page.locale}`), BUILD.indexablePages().map((page) => `${page.key} ${page.locale}`));
	const es = data.pages.find((page) => page.key === "learn/fixture-partial" && page.locale === "es");
	assert.deepEqual(es, {
		key: "learn/fixture-partial",
		type: "learn",
		locale: "es",
		path: "/es/learn/fixture-partial/",
		file: "es/learn/fixture-partial/index.html",
		publishedAt: "2026-11-20T06:00:00Z",
		modifiedAt: null,
		revision: 1,
		translatedFrom: 1,
		stale: true,
		answers: [{ group: "fixture-partial.what_is", anchor: "what-is-it" }],
		alternates: ["en", "zh-Hans", "es"],
	});
	assert.deepEqual(data.excluded, BUILD.excluded());
	assert.deepEqual(data.notices, [
		{ key: "markets/fixture-old", locale: "en", path: "/markets/fixture-old/", target: "markets/fixture-alpha", file: "markets/fixture-old/index.html" },
	]);
	assert.equal(data.pages.some((page) => page.path === "/ko/fixture-unlisted/" || page.key === "blog"), false);
});

test("the object manifest lists every file with bytes, MD5 and one of three cache groups", () => {
	assert.deepEqual(
		["_astro/Base.a1b2c3.css", "_astro/fonts/x.woff2", "index.html", "404.html", "sitemap-en.xml", "robots.txt", "version.json"].map(cacheGroup),
		["hashed", "hashed", "html", "html", "static", "static", "static"],
	);
	const dist = mkdtempSync(join(tmpdir(), "objects-"));
	try {
		mkdirSync(join(dist, "_astro"));
		mkdirSync(join(dist, "ja"));
		writeFileSync(join(dist, "_astro/a.css"), "a");
		writeFileSync(join(dist, "ja/index.html"), "<p>");
		writeFileSync(join(dist, "sitemap-index.xml"), "");
		assert.deepEqual(objectManifest(dist), {
			objects: [
				{ path: "_astro/a.css", bytes: 1, md5: "0cc175b9c0f1b6a831c399e269772661", cacheGroup: "hashed" },
				{ path: "ja/index.html", bytes: 3, md5: "4da1a46ec20cf93ee5c846a51e04f0ed", cacheGroup: "html" },
				{ path: "sitemap-index.xml", bytes: 0, md5: "d41d8cd98f00b204e9800998ecf8427e", cacheGroup: "static" },
			],
		});
		const data = { pages: [{ key: "home", type: "derived", locale: "ja", path: "/ja/", file: "ja/index.html", publishedAt: null, modifiedAt: null, revision: null, translatedFrom: null, stale: false, answers: [], alternates: [] }], excluded: [], notices: [] };
		const published = publishedManifest(data, { distDir: dist, siteUrl: "https://example.test", commit: null, builtAt: "2026-11-29T00:00:00Z" });
		assert.equal(published.pages[0].url, "https://example.test/ja/");
		assert.match(published.pages[0].sha256, /^[0-9a-f]{64}$/);
		assert.throws(
			() => publishedManifest({ ...data, pages: [{ ...data.pages[0], file: "ko/index.html" }] }, { distDir: dist, siteUrl: "https://example.test", commit: null, builtAt: "x" }),
			/is not in dist/,
		);
	} finally {
		rmSync(dist, { recursive: true, force: true });
	}
	assert.equal(releaseDirectory("/site", {}), "/site/.release");
	assert.equal(releaseDirectory("/site", { WEBSITE_RELEASE_DIR: "/tmp/x" }), "/tmp/x");
});

test("common exists in all ten languages; the English footer and risk texts are the ones the site always had", () => {
	for (const locale of LOCALES) assert.ok(commonDictionary(locale.code)["risk.sentence"], locale.code);
	assert.equal(commonText("en", "risk.sentence"), RISK_SENTENCE);
	const [before, after] = splitAround(commonText("en", "restricted.footer", { termsLink: "{termsLink}" }), "termsLink");
	assert.equal(`${before}${commonText("en", "restricted.termsLink")}${after}`, `${RESTRICTED_SHORT} listed in the Terms of Use.`);
	assert.equal(commonText("en", "restricted.notice"), `${RESTRICTED_SHORT}.`);
	assert.equal(commonText("en", "footer.tagline"), "The trading terminal for Hyperliquid. See the market clearly. Decide for yourself.");
	assert.match(commonText("ja", "home.intro"), /Sairn|\S/);
	assert.doesNotMatch(commonText("ja", "home.intro"), /\{brand\}/, "{brand} is filled with the brand name");
	for (const locale of LOCALES) {
		const [left, right] = splitAround(commonText(locale.code, "restricted.footer", { termsLink: "{termsLink}" }), "termsLink");
		assert.ok(`${left}${right}`.trim().length > 0, locale.code);
		splitAround(commonText(locale.code, "footer.built", { date: "{date}" }), "date");
	}
	assert.equal(autonym("ja"), "日本語");
	assert.equal(autonym("ar"), "العربية");
	assert.equal(autonym("de"), "Deutsch");
	assert.throws(() => splitAround("no slot", "termsLink"), /exactly once/);
});

test("the language-home intro reuses sentences of the English home page, which passed the copy rules there", () => {
	const english = JSON.parse(read("src/i18n/ui/common/en.json"));
	const account = read("src/components/AccountExecution.astro");
	assert.ok(read("src/components/Hero.astro").includes(english["home.title"]), "the hero's eyebrow");
	assert.ok(account.includes(english["home.intro"].replace("{brand}", "${BRAND_NAME}")), "the account block's first card");
	assert.ok(account.includes(english["home.interface"].replace("{brand}", "{BRAND_NAME}")), "the account block's lead");
});

test("per-language fallback fonts come from the system: :lang() lists, no web font, no new font source", () => {
	const css = read("src/styles/locale-fonts.css");
	for (const lang of ["zh-Hans", "zh-Hant", "ja", "ko", "ar", "hi"]) {
		assert.match(css, new RegExp(`:root:lang\\(${lang}\\) \\{\\n\\t--font-sans: var\\(--font-plex-sans\\), "`), lang);
	}
	assert.doesNotMatch(css, /@font-face|url\(|@import|https?:/);
	assert.match(read("src/layouts/Base.astro"), /^import "\.\.\/styles\/locale-fonts\.css";$/m);
	assert.doesNotMatch(read("astro.config.mjs"), /font-src 'self' [a-z]/, "the content security policy is unchanged");
});

// Physical-direction utilities flip wrongly in right-to-left pages; the shared layout uses logical ones (deliverable 12).
const PHYSICAL = /^-?(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-[tb][lr]|text-(?:left|right)|float-(?:left|right)|scroll-[mp][lr]|space-x-reverse)(?:-|$)/;
const SHARED_LAYOUT = [
	"src/layouts/Base.astro",
	"src/components/Nav.astro",
	"src/components/Footer.astro",
	"src/components/LanguageLinks.astro",
	"src/components/LanguageHomeLinks.astro",
	"src/components/Ltr.astro",
	"src/pages/[locale]/index.astro",
	"src/pages/404.astro",
	"src/lib/publication/fixture-page.astro",
];

test("the shared layout, the language homes and the switcher use logical direction utilities only", () => {
	const violations = [];
	for (const file of SHARED_LAYOUT) {
		const source = read(file);
		for (const [, classes] of source.matchAll(/class="([^"]*)"/g)) {
			for (const name of classes.split(/\s+/).map((token) => token.replace(/^[a-z0-9-]+:/g, "").replace(/^(?:[a-z0-9-]+:)+/, ""))) {
				if (PHYSICAL.test(name)) violations.push(`${file}: ${name}`);
			}
		}
	}
	assert.deepEqual(violations, []);
	assert.match(read("src/components/Ltr.astro"), /<bdi dir="ltr" class=\{className\}><slot \/><\/bdi>/);
});

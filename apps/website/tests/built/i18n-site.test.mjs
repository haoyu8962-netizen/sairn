// The normal build (`astro build` → dist/ and .release/) against the multilingual contract of work package B,
// step 2. The same checks run on a fixture build with many languages in tests/i18n-site-build.test.mjs; here they
// prove the real build: no fixture page or file, the registry's sitemaps instead of @astrojs/sitemap, and the two
// release manifests matching dist/.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "../../src/config/brand.ts";
import {
	checkCanonical,
	checkHreflang,
	checkInternalLinks,
	checkLanguageAndDirection,
	checkManifests,
	checkNoFixtures,
	checkRestrictedNotice,
	checkSitemaps,
	loadSite,
} from "../i18n-site-checks.mjs";
import { bFixtureInventory } from "../fixture-inventory.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const RELEASE = resolve(WEBSITE_ROOT, ".release");
assert.ok(existsSync(resolve(RELEASE, "objects.json")), ".release/objects.json is missing: run `astro build` before test:dist");
const SITE = loadSite({ distDir: DIST, releaseDir: RELEASE, siteUrl: SITE_URL });

test("the build has no fixture page, file or manifest entry", async () => {
	// By structure (review of 2026-11-29, second rework, item 3): a real page may say "fixture" in its text.
	checkNoFixtures(SITE, await bFixtureInventory());
});

test("every page declares its language and direction; English pages are lang en, dir ltr", () => {
	checkLanguageAndDirection(SITE);
	checkHreflang(SITE);
	checkCanonical(SITE);
});

test("the sitemaps come from the registry: the index and one fixed-name file per language; the old sitemap-0.xml serves the index", () => {
	checkSitemaps(SITE);
	// Review of the integration branch, 2026-11-29: the old @astrojs/sitemap address stays reachable, as the index.
	assert.ok(SITE.files.includes("sitemap-0.xml"), "the old sitemap address still answers");
	assert.match(readFileSync(resolve(DIST, "sitemap-0.xml"), "utf8"), /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
	assert.ok(SITE.files.includes("sitemap-index.xml"));
	for (const file of SITE.files.filter((name) => /^sitemap/.test(name))) assert.match(file, /^sitemap-(?:index|0|[a-z-]+)\.xml$/);
	// Not listed in the index: the index names the locale files only.
	assert.doesNotMatch(readFileSync(resolve(DIST, "sitemap-index.xml"), "utf8"), /sitemap-0\.xml/);
});

test("published.json and objects.json match dist/; the object manifest lists the sitemaps", () => {
	checkManifests(SITE);
	assert.ok(SITE.objects.objects.some((object) => object.path === "sitemap-en.xml"));
});

test("the ordinary build's three release files carry one generation, the fixture inventory with no page", () => {
	// Shared contract §7, 2026-11-30 (integration branch, third rework, B blocker): loadSite() read them through
	// readReleaseFiles(), which refuses two generations; an ordinary build writes the inventory instead of deleting it.
	assert.match(SITE.generation, /^[0-9a-f]{32}$/);
	for (const file of [SITE.published, SITE.objects, SITE.fixtures]) assert.equal(file.generation, SITE.generation);
	assert.deepEqual(SITE.fixtures.pages, []);
});

test("internal links resolve, and every page carries the restricted notice linking to Terms §2.2", () => {
	checkInternalLinks(SITE);
	checkRestrictedNotice(SITE);
});

test("each language's system fonts come before the generic families in the built CSS, and the rule beats @theme", () => {
	const css = SITE.files.filter((file) => file.endsWith(".css")).map((file) => readFileSync(resolve(DIST, file), "utf8")).join("\n");
	// Tailwind writes @theme's `--font-sans: var(--font-plex-sans)` inside @layer theme; the unlayered rules win.
	assert.match(css, /@layer theme\{:root,:host\{--font-sans:var\(--font-plex-sans\);/);
	assert.match(css, /(?:^|\})\s*:root\{--font-sans:var\(--font-plex-sans\), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif\}/m);
	for (const [lang, first] of [["zh-Hans", "PingFang SC"], ["zh-Hant", "PingFang TC"], ["ja", "Hiragino Sans"], ["ko", "Apple SD Gothic Neo"], ["ar", "Geeza Pro"], ["hi", "Kohinoor Devanagari"]]) {
		const rule = css.match(new RegExp(`:root:lang\\(${lang}\\)\\{--font-sans:([^}]+)\\}`))?.[1];
		assert.ok(rule, `${lang}: a rule of its own`);
		const names = rule.split(",").map((name) => name.trim());
		assert.deepEqual(names.slice(0, 2), ["var(--font-plex-sans)", `"${first}"`], lang);
		assert.ok(names.indexOf("system-ui") > names.indexOf(`"${first}"`), `${lang}: ${first} before system-ui`);
		assert.equal(names.at(-1), "sans-serif", lang);
	}
});

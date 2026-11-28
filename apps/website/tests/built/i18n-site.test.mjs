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
	checkRestrictedNotice,
	checkSitemaps,
	loadSite,
} from "../i18n-site-checks.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const RELEASE = resolve(WEBSITE_ROOT, ".release");
assert.ok(existsSync(resolve(RELEASE, "objects.json")), ".release/objects.json is missing: run `astro build` before test:dist");
const SITE = loadSite({ distDir: DIST, releaseDir: RELEASE, siteUrl: SITE_URL });

test("the build has no fixture page, file or manifest entry", () => {
	assert.deepEqual(SITE.files.filter((file) => /fixture/i.test(file)), []);
	for (const file of SITE.files.filter((name) => /\.(?:html|xml|txt|json)$/.test(name))) {
		assert.doesNotMatch(readFileSync(resolve(DIST, file), "utf8"), /fixture/i, file);
	}
	assert.doesNotMatch(JSON.stringify(SITE.published), /fixture/i);
	assert.doesNotMatch(JSON.stringify(SITE.objects), /fixture/i);
});

test("every page declares its language and direction; English pages are lang en, dir ltr", () => {
	checkLanguageAndDirection(SITE);
	checkHreflang(SITE);
	checkCanonical(SITE);
});

test("the sitemaps come from the registry: the index and one fixed-name file per language, nothing numbered", () => {
	checkSitemaps(SITE);
	assert.equal(SITE.files.includes("sitemap-0.xml"), false, "the @astrojs/sitemap file is gone");
	assert.ok(SITE.files.includes("sitemap-index.xml"));
	for (const file of SITE.files.filter((name) => /^sitemap/.test(name))) assert.match(file, /^sitemap-(?:index|[a-z-]+)\.xml$/);
});

test("published.json and objects.json match dist/; the object manifest lists the sitemaps", () => {
	checkManifests(SITE);
	assert.ok(SITE.objects.objects.some((object) => object.path === "sitemap-en.xml"));
});

test("internal links resolve, and every page carries the restricted notice linking to Terms §2.2", () => {
	checkInternalLinks(SITE);
	checkRestrictedNotice(SITE);
});

// The fixes of the review of 2026-11-29 (work package B, step 2, first rework), in node: indexing has one source,
// the registry's `indexable` (item 2); a new page's header names its page type (item 3); the release directory lies
// outside dist/ (item 4); the per-language system fonts come before the generic families (item 5); the fixture-only
// inputs are read only where they are used (item 6); a fixture build can run one work package's providers alone
// (item 1). tests/i18n-site-build.test.mjs checks the same on real builds.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { finishBuild, MANIFEST_ROUTE } from "../integrations/publication.mjs";
import { assertOutsideDist } from "../integrations/release-files.mjs";
import { FIXTURE_CASES, fixtureCase } from "../src/lib/publication/fixture-faults.ts";
import { registryNoIndex } from "../src/lib/publication/indexing.ts";
import { manifestData } from "../src/lib/publication/manifest.ts";
import { B_PROVIDERS, languageLinks } from "../src/lib/publication/navigation.ts";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { FIXTURE_PAGES, provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider, siteFixturePages } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { createPublicationSource, fixtureProviderIds, selectProviders } from "../src/lib/publication/source.ts";
import { headerTerminalUrl, terminalUrl } from "../src/lib/terminal-links.ts";

const PROVIDERS = [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const locales = (pages) => pages.map((page) => page.locale);

/** The fixtures with learn/fixture-partial (en) not indexable, as WEBSITE_FIXTURE_CASE=english-noindex reports it. */
const englishNoIndex = {
	...fixtureProvider,
	pages: () => FIXTURE_PAGES.map((page) => (page.key === "learn/fixture-partial" && page.locale === "en" ? { ...page, indexable: false } : page)),
};

test("2: hreflang takes only indexable versions, so a version that is not indexable is in no page's list", async () => {
	const normal = await resolvePublication({ providers: PROVIDERS, ledger: {}, mode: "build", fixtures: true });
	assert.deepEqual(locales(normal.alternates("learn/fixture-partial", "zh-Hans")), ["en", "zh-Hans", "es"]);

	const publication = await resolvePublication({ providers: [existingProvider, englishNoIndex, siteFixtureProvider, homeProvider], ledger: {}, mode: "build", fixtures: true });
	const english = publication.get("learn/fixture-partial", "en");
	assert.deepEqual([english.generated, english.indexable], [true, false]);
	for (const locale of ["zh-Hans", "es"]) {
		assert.deepEqual(locales(publication.alternates("learn/fixture-partial", locale)), ["zh-Hans", "es"], `${locale}: no en, so no x-default`);
	}
	assert.deepEqual(publication.alternates("learn/fixture-partial", "en"), [], "the noindex version lists nobody");
	// The manifest's `alternates` comes from the same query, so it agrees with the HTML.
	const es = manifestData(publication).pages.find((page) => page.key === "learn/fixture-partial" && page.locale === "es");
	assert.deepEqual(es.alternates, ["zh-Hans", "es"]);
	assert.equal(manifestData(publication).pages.some((page) => page.key === "learn/fixture-partial" && page.locale === "en"), false);
	// The language switcher is for readers: it still links the generated English version.
	assert.deepEqual(locales(publication.groupVersions("learn/fixture-partial", "zh-Hans")), ["en", "zh-Hans", "es"]);
	assert.deepEqual(languageLinks(publication, { key: "learn/fixture-partial", locale: "zh-Hans" })[0], { locale: "en", href: "/learn/fixture-partial/", kind: "alternate" });
	// A notice and a page outside any group take part in nothing.
	assert.deepEqual(publication.alternates("markets/fixture-old", "en"), []);
	assert.deepEqual(publication.groupVersions("markets/fixture-old", "en"), []);
});

test("2: WEBSITE_FIXTURE_CASE=english-noindex makes the fixtures report that version, and only in a fixture build", async () => {
	const previous = process.env.WEBSITE_FIXTURE_CASE;
	process.env.WEBSITE_FIXTURE_CASE = "english-noindex";
	try {
		const publication = await resolvePublication({ providers: PROVIDERS, ledger: {}, mode: "build", fixtures: true });
		assert.equal(publication.get("learn/fixture-partial", "en").indexable, false);
		const plain = await resolvePublication({ providers: PROVIDERS, ledger: {}, mode: "build", fixtures: false });
		assert.equal(plain.get("learn/fixture-partial", "en"), undefined);
	} finally {
		if (previous === undefined) delete process.env.WEBSITE_FIXTURE_CASE;
		else process.env.WEBSITE_FIXTURE_CASE = previous;
	}
	assert.deepEqual(FIXTURE_CASES, ["noindex-conflict", "noindex-without-key", "nav-without-page-type", "english-noindex"]);
	assert.equal(fixtureCase({}), null);
	assert.throws(() => fixtureCase({ WEBSITE_FIXTURE_CASE: "other" }), /is not one of/);
});

test("2: a template's noIndex may only repeat the registry; a contradiction throws", () => {
	const indexable = { key: "learn/x", locale: "en", indexable: true };
	const hidden = { key: "learn/x", locale: "en", indexable: false };
	assert.equal(registryNoIndex(indexable, undefined), false);
	assert.equal(registryNoIndex(indexable, false), false);
	assert.equal(registryNoIndex(hidden, undefined), true);
	assert.equal(registryNoIndex(hidden, true), true);
	assert.throws(() => registryNoIndex(indexable, true), /learn\/x en is indexable in the registry, but the template passes noIndex=\{true\}/);
	assert.throws(() => registryNoIndex(hidden, false), /is not indexable in the registry, but the template passes noIndex=\{false\}/);
	assert.match(read("src/layouts/Base.astro"), /noIndex: registryNoIndex\(page, seoOptions\.noIndex\)/);
});

test("3: the header's terminal link: unchanged without props, a new page must name its page type", () => {
	assert.equal(headerTerminalUrl(undefined, undefined), terminalUrl("/", "header"));
	assert.throws(() => headerTerminalUrl("ja", undefined), /Nav: locale "ja" without pageType/);
	assert.throws(() => headerTerminalUrl("en", undefined), /without pageType/, "English new pages too");
	for (const [locale, pageType] of [["zh-Hans", "learn"], ["ja", "glossary"], ["ar", "markets"], ["es", "home"]]) {
		assert.equal(headerTerminalUrl(locale, pageType), terminalUrl("/", "header", { locale, pageType }));
		assert.equal(new URL(headerTerminalUrl(locale, pageType)).searchParams.get("utm_campaign"), `${locale.toLowerCase()}_${pageType}`);
	}
	assert.equal(headerTerminalUrl(undefined, "learn"), terminalUrl("/", "header", { locale: "en", pageType: "learn" }));
	assert.match(read("src/components/Nav.astro"), /const terminalHref = headerTerminalUrl\(locale, pageType\);/);
	assert.match(read("src/pages/[locale]/index.astro"), /<Nav locale=\{locale\} pageType="home" \/>/);
});

test("4: the release directory must lie outside dist/; the hook fails before it writes anything", async () => {
	// Real directories: the check compares device and inode (review of 2026-11-29, third round), so dist/ must exist.
	const names = mkdtempSync(join(tmpdir(), "names-"));
	try {
		const siteDist = join(names, "site/dist");
		mkdirSync(siteDist, { recursive: true });
		mkdirSync(join(names, "site/dist-release"));
		for (const outside of ["site/.release", "elsewhere/release", "site/dist-release", "site/dist-release/x", "site/..dist"]) {
			assertOutsideDist(join(names, outside), siteDist);
		}
		for (const inside of ["site/dist", "site/dist/.release", "site/dist/..release", "site/dist/a/b"]) {
			assert.throws(() => assertOutsideDist(join(names, inside), siteDist), /lies inside dist\//, inside);
		}
		assert.throws(() => assertOutsideDist(join(names, "release"), join(names, "no-dist")), /does not exist/);
	} finally {
		rmSync(names, { recursive: true, force: true });
	}
	const dist = mkdtempSync(join(tmpdir(), "dist-"));
	try {
		writeFileSync(join(dist, MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [] }));
		await assert.rejects(
			finishBuild(dist, { directory: join(tmpdir(), "no-such-build-steps-directory"), env: { WEBSITE_RELEASE_DIR: join(dist, ".release") }, siteUrl: "https://example.test" }),
			/lies inside dist\//,
		);
		assert.equal(existsSync(join(dist, ".release")), false);
	} finally {
		rmSync(dist, { recursive: true, force: true });
	}
	// A release directory reached through a symbolic link into dist/ lies inside it as well; a link elsewhere does not.
	const site = mkdtempSync(join(tmpdir(), "site-"));
	try {
		mkdirSync(join(site, "dist"));
		mkdirSync(join(site, "elsewhere"));
		symlinkSync(join(site, "dist"), join(site, "into-dist"));
		symlinkSync(join(site, "elsewhere"), join(site, "out"));
		assert.throws(() => assertOutsideDist(join(site, "into-dist", "release"), join(site, "dist")), /lies inside dist\//);
		assert.throws(() => assertOutsideDist(join(site, "into-dist"), join(site, "dist")), /lies inside dist\//);
		assertOutsideDist(join(site, "out", "release"), join(site, "dist"));
		assertOutsideDist(join(site, "release"), join(site, "into-dist"));
		assert.throws(() => assertOutsideDist(join(site, "dist", "release"), join(site, "into-dist")), /lies inside dist\//);
	} finally {
		rmSync(site, { recursive: true, force: true });
	}
});

test("5: each language's system fonts come before the generic families; Plex Sans lists none of its own", () => {
	const config = read("astro.config.mjs");
	const sans = config.slice(config.indexOf('cssVariable: "--font-plex-sans"'), config.indexOf('cssVariable: "--font-plex-mono"'));
	assert.match(sans, /fallbacks: \["IBM Plex Sans"\],/, "no generic family inside --font-plex-sans");
	const css = read("src/styles/locale-fonts.css");
	const stacks = [...css.matchAll(/:root(?::lang\(([a-zA-Z-]+)\))? \{\n\t--font-sans: ([^;]+);/g)].map(([, lang, stack]) => [
		lang ?? "default",
		stack.split(",").map((name) => name.trim()),
	]);
	assert.deepEqual(stacks.map(([lang]) => lang), ["default", "zh-Hans", "zh-Hant", "ja", "ko", "ar", "hi"]);
	const GENERIC = ["ui-sans-serif", "system-ui", "-apple-system", "sans-serif"];
	for (const [lang, stack] of stacks) {
		assert.equal(stack[0], "var(--font-plex-sans)", lang);
		assert.equal(stack.at(-1), "sans-serif", `${lang}: ends with the generic family`);
		const firstGeneric = stack.findIndex((name) => GENERIC.includes(name));
		if (lang === "default") assert.equal(firstGeneric, 1, "English: Plex, then the stack it always had");
		else {
			assert.ok(firstGeneric > 1, `${lang}: system fonts first`);
			assert.ok(stack.slice(1, firstGeneric).every((name) => name.startsWith('"')), `${lang}: named system fonts before ${stack[firstGeneric]}`);
		}
	}
	assert.deepEqual(stacks[0][1], ["var(--font-plex-sans)", "ui-sans-serif", "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"]);
});

test("6: importing the site fixtures reads no fixture input: an invalid scale throws only when the provider runs", () => {
	const url = new URL("../src/lib/publication/providers/fixtures-site.ts", import.meta.url).href;
	const result = spawnSync(
		process.execPath,
		["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--input-type=module", "-e", `await import(${JSON.stringify(url)});`],
		{ env: { ...process.env, WEBSITE_FIXTURE_SCALE: "invalid" }, encoding: "utf8" },
	);
	assert.equal(result.status, 0, result.stderr);
	assert.throws(() => siteFixturePages({ WEBSITE_FIXTURE_SCALE: "invalid" }), /must be a whole number/);
	assert.equal(siteFixturePages({ WEBSITE_FIXTURE_SCALE: "20" }).length, 3 + 2 * 10);
});

test("1: a fixture build can run one work package's providers alone; without the switch every provider runs", async () => {
	const other = { id: "c-fixtures", fixture: true, pages: () => [] };
	const real = { id: "learn-articles", pages: () => [] };
	const all = [...PROVIDERS, other, real];
	const ids = (providers) => providers.map((provider) => provider.id);
	const only = { WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_PROVIDERS: B_PROVIDERS.join(",") };
	assert.deepEqual(ids(selectProviders(all, only)), ["existing", "fixtures", "fixtures-site", "language-home"]);
	assert.deepEqual(ids(selectProviders(all, { WEBSITE_FIXTURES: "1" })), ids(all));
	assert.deepEqual(ids(selectProviders(all, { WEBSITE_FIXTURE_PROVIDERS: "existing" })), ids(all), "ignored without the switch");
	assert.equal(fixtureProviderIds({ WEBSITE_FIXTURE_PROVIDERS: "x,,y" }), null, "not even parsed without the switch");
	assert.throws(() => selectProviders(all, { WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_PROVIDERS: "existing,nope" }), /names nope, which is no provider/);
	assert.throws(() => fixtureProviderIds({ WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_PROVIDERS: "x,,y" }), /empty provider id/);
	const source = createPublicationSource({ providers: () => all, ledger: () => ({}), env: only });
	const publication = await source.getPublication();
	assert.deepEqual([...new Set(publication.generatedPages().map((page) => page.provider))].sort(), [...B_PROVIDERS].sort());
});

test("3: the interface tells C and D to take their pages by page.provider and to give Nav a pageType", () => {
	const doc = read("docs/publication-interface.md");
	assert.doesNotMatch(doc, /\.filter\(\(page\) => page\.type === "learn" && page\.locale === "en"\)/, "the old example by type");
	assert.match(doc, /C_PROVIDERS\.includes\(page\.provider\)/);
	assert.doesNotMatch(read("src/lib/publication/types.ts"), /Routes of real page types take `!page\.fixture`/);
	assert.doesNotMatch(doc, /pageType \?\? "home"/);
});

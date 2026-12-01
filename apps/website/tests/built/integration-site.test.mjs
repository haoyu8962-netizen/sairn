// The second wave's merge seams on built sites (integration branch feat/site-wave2-integration, 2026-11-29):
//   b. the shared CSS has no utility that only a file outside src/ names (global.css scans src/ only);
//   f. market Q&A from the market-qa collection reaches the page, published.json and the plan's factsHash;
//   h. work package F's page rules (R7 notice, R6 risk sentence by the registry's page type, D's page-level marker)
//      hold on the merged fixture build, B's, C's, D's and F's fixtures together;
//   i. every page's <html lang dir> is the one of the locale the registry gives it, in the ordinary and the fixture build;
//   j. F's checker renders a draft the way C's build does: the same visible text, heading ids and links;
//   and, for B's review: an ordinary build's published.json names no fixture page, excluded entries included.
//
// Reads the ordinary build in dist/ (`astro build` before test:dist, as the other dist tests). Builds the whole site
// once more with WEBSITE_FIXTURES=1 and once in plan mode, into a directory of its own under the Git-ignored
// .release/ with its own release manifests and caches, so the other dist tests, which read
// apps/website/.release/published.json, never see these builds.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderMarkdown } from "../../scripts/content-rules/render.mjs";
import { splitFrontMatter } from "../../scripts/content-rules/frontmatter.mjs";
import { getLocale, LOCALES, localeOfPath } from "../../src/i18n/locales.ts";
import snapshot from "../../src/data/market-structure.json" with { type: "json" };
import { transformHtml } from "../../src/lib/learn/markdown.ts";
import { formatText, tokenOutput } from "../../src/lib/learn/pages.ts";
import { FIXTURE_COINS } from "../../src/lib/markets/fixtures.ts";
import { EXISTING_PAGES } from "../../src/lib/publication/providers/existing.ts";
import { readReleaseFiles } from "../../integrations/release-files.mjs";
import { SITE_URL } from "../../src/config/brand.ts";
import { fixtureEntriesIn } from "../fixture-inventory.mjs";
import { checkNoFixtures, loadSite as loadI18nSite } from "../i18n-site-checks.mjs";
import { testSiteCatalog } from "../market-qa-files.mjs";
import { launch, openPage, ORIGIN } from "./browser.mjs";
import { byName, findAll, hasAttr, normalizedText, parseHtml } from "./html.mjs";
import { expectedNotice, isMarketDocument, restrictedNoticeProblems, riskSentenceProblems, shownText, termsRestrictedAnchor } from "./page-rules.mjs";
import { fileOfPath, pageTypes, readPublished, riskMode } from "./page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const COMMON = resolve(WEBSITE_ROOT, "src/i18n/ui/common");
assert.ok(existsSync(resolve(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");

mkdirSync(join(WEBSITE_ROOT, ".release"), { recursive: true });
const WORK = mkdtempSync(join(WEBSITE_ROOT, ".release/integration-site-"));
after(() => rmSync(WORK, { recursive: true, force: true }));

/** The caller's environment without any publication switch, plus `extra`. */
function environment(extra) {
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT") delete env[name];
	return { ...env, ...extra };
}

function run(script, args, env) {
	return new Promise((done) => {
		const child = spawn(process.execPath, [script, ...args], { cwd: WEBSITE_ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

const FIXTURE = { dist: join(WORK, "fixtures/dist"), release: join(WORK, "fixtures/release"), cache: join(WORK, "fixtures/cache") };
const PLAN = { dist: join(WORK, "plan/dist"), release: join(WORK, "plan/release"), cache: join(WORK, "plan/cache"), file: join(WORK, "plan/plan.json") };
const [fixtureBuild, planBuild] = await Promise.all([
	run("tests/site-build.mjs", [FIXTURE.dist, FIXTURE.cache], environment({ WEBSITE_FIXTURES: "1", WEBSITE_RELEASE_DIR: FIXTURE.release })),
	run("tests/built/learn-build.mjs", [PLAN.dist, PLAN.cache, "--plan", PLAN.file], environment({ WEBSITE_FIXTURES: "1", WEBSITE_RELEASE_DIR: PLAN.release })),
]);
assert.equal(fixtureBuild.status, 0, `the fixture build failed:\n${fixtureBuild.output}`);
assert.equal(planBuild.status, 0, `the fixture plan build failed:\n${planBuild.output}`);
const FIXTURE_PLAN = JSON.parse(readFileSync(PLAN.file, "utf8"));

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

/**
 * A built site with every HTML page's key, type and locale from the registry: published.json (pages and notices) and
 * the existing pages' table first (page-types.mjs), then, for the pages that are generated but not indexed (B's
 * noindex fixtures), the plan entry whose key and locale give exactly that path. Never guessed from markup.
 */
function loadSite(distDir, releaseDir, plan = null) {
	const files = listFiles(distDir).map((file) => relative(distDir, file));
	const html = files.filter((file) => file.endsWith(".html"));
	const published = readPublished(WEBSITE_ROOT, { WEBSITE_RELEASE_DIR: releaseDir });
	const typed = pageTypes({ published, htmlFiles: html, existingPages: EXISTING_PAGES });
	const types = new Map(typed.types);
	const problems = [];
	for (const file of html) {
		if (types.has(file)) continue;
		const path = `/${file.replace(/index\.html$/, "")}`;
		const locale = localeOfPath(path);
		const segment = getLocale(locale).segment;
		const rest = segment === null ? path : path.slice(segment.length + 1);
		const key = rest === "/" ? "home" : rest.slice(1, -1);
		const entry = plan?.pages.find((candidate) => candidate.key === key && candidate.locale === locale);
		if (entry && ["live", "stale", "notice"].includes(entry.status)) types.set(file, { key, type: entry.type, locale, from: "plan" });
		else problems.push(`${file}: no registry record gives its page type`);
	}
	return { distDir, files, html, published, types, problems, read: (file) => parseHtml(readFileSync(join(distDir, file), "utf8")) };
}

const ORDINARY = loadSite(DIST, join(WEBSITE_ROOT, ".release"));
const MERGED = loadSite(FIXTURE.dist, FIXTURE.release, FIXTURE_PLAN);

test("readers can go from a Chinese article to its catalog and home using visible navigation without JavaScript", async () => {
	const browser = await launch();
	try {
		for (const width of [320, 390, 1280]) {
			const articlePath = "/zh-hans/learn/fixture-c-guide/";
			const { context, page } = await openPage(browser, articlePath, {
				distDir: FIXTURE.dist, viewport: { width, height: 844 }, javaScriptEnabled: false,
			});
			try {
				await page.goto(ORIGIN + articlePath);
				const header = page.locator("header nav");
				const home = header.getByRole("link", { name: "首页", exact: true });
				const section = header.locator('a[href="/zh-hans/learn/"]');
				for (const link of [home, section]) {
					const box = await link.boundingBox();
					assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 844, `visible navigation at ${width}px`);
				}
				assert.equal(await section.getAttribute("aria-current"), "location");
				await page.locator("main [data-catalog-return]").click();
				assert.equal(new URL(page.url()).pathname, "/zh-hans/learn/");
				assert.equal(await section.getAttribute("aria-current"), "page");
				await home.click();
				assert.equal(new URL(page.url()).pathname, "/zh-hans/");
				assert.equal(await home.getAttribute("aria-current"), "page");
			} finally {
				await context.close();
			}
		}
	} finally {
		await browser.close();
	}
});

test("a wide RTL market table scrolls inside the directory and keeps the site navigation within the phone viewport", async () => {
	const browser = await launch();
	try {
		const path = "/ar/markets/";
		const { context, page } = await openPage(browser, path, { distDir: FIXTURE.dist, viewport: { width: 320, height: 800 } });
		try {
			await page.goto(ORIGIN + path);
			assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
			assert.ok(await page.locator("table").first().evaluate(table => table.getBoundingClientRect().width > innerWidth));
		} finally {
			await context.close();
		}
	} finally {
		await browser.close();
	}
});

test("every page of both builds has a page type from the registry", () => {
	assert.deepEqual(ORDINARY.problems, []);
	assert.deepEqual(MERGED.problems, []);
	assert.deepEqual(
		ORDINARY.html.filter((file) => !ORDINARY.types.has(file)),
		[],
	);
	// The merged fixture build holds every work package's pages, in more than one language and direction.
	const kinds = new Set([...MERGED.types.values()].map((entry) => `${entry.type}:${entry.locale}`));
	for (const kind of ["existing:en", "learn:en", "learn:ja", "glossary:ar", "market:en", "market:ar", "derived:ar", "derived:ja"]) assert.ok(kinds.has(kind), kind);
});

test("i: every page's <html lang dir> is the one of its locale in the registry, in the ordinary and the fixture build", () => {
	for (const site of [ORDINARY, MERGED]) {
		const problems = [];
		for (const file of site.html) {
			const entry = site.types.get(file);
			if (!entry) continue;
			const row = LOCALES.find((locale) => locale.code === entry.locale);
			const root = findAll(site.read(file), byName("html"))[0];
			if (root?.attrs.lang !== row.lang) problems.push(`${file} (${entry.locale}): <html lang="${root?.attrs.lang}">, expected "${row.lang}"`);
			if (root?.attrs.dir !== row.direction) problems.push(`${file} (${entry.locale}): <html dir="${root?.attrs.dir}">, expected "${row.direction}"`);
		}
		assert.deepEqual(problems, [], site.distDir);
	}
	assert.ok([...MERGED.types.values()].some((entry) => entry.locale === "ar" && entry.type === "market"), "an Arabic market page is checked");
});

function commonDictionary(locale) {
	const path = resolve(COMMON, `${getLocale(locale).file}.json`);
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

test("h: F's page rules hold on the merged fixture build, by the page type the registry records", () => {
	const anchor = termsRestrictedAnchor(MERGED.read("terms/index.html"));
	assert.equal(anchor, "22-restricted-persons");
	const problems = [];
	let groups = 0;
	for (const file of MERGED.html) {
		const entry = MERGED.types.get(file);
		if (!entry) continue;
		const document = MERGED.read(file);
		const dictionary = commonDictionary(entry.locale);
		for (const problem of restrictedNoticeProblems(document, { locale: entry.locale, anchor, notice: expectedNotice(dictionary) })) problems.push(`${file} R7: ${problem}`);
		const mode = riskMode(entry);
		groups += findAll(document, hasAttr("data-cta-group")).length;
		for (const problem of riskSentenceProblems(document, {
			locale: entry.locale,
			riskSentence: dictionary?.["risk.sentence"] ?? null,
			legal: mode.legal,
			marketPage: mode.marketPage,
			sectionGroups: mode.sectionGroups,
		})) {
			problems.push(`${file} R6: ${problem}`);
		}
		if (isMarketDocument(document) && !mode.marketPage) problems.push(`${file}: carries D's page-level market marker, but the registry types it ${entry.type} ${entry.key}`);
	}
	assert.deepEqual(problems, []);
	assert.ok(groups >= 30, `expected the call-to-action groups of every work package's pages, found ${groups}`);
	const locales = new Set([...MERGED.types.values()].map((entry) => entry.locale));
	for (const locale of locales) assert.ok(commonDictionary(locale)?.["risk.sentence"], `${locale} pages are built but have no risk sentence`);
	assert.ok(locales.has("ar") && locales.has("ja") && locales.has("zh-Hans"));
});

test("f: the market Q&A of the market-qa collection is on the page, in published.json and in the plan's factsHash", () => {
	const key = `markets/${FIXTURE_COINS.stock.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
	for (const locale of ["en", "ja"]) {
		const file = JSON.parse(readFileSync(join(WEBSITE_ROOT, `tests/fixtures/content/market-qa/${key.slice("markets/".length)}/${locale}.json`), "utf8"));
		const path = fileOfPath(getLocale(locale).segment === null ? `/${key}/` : `/${getLocale(locale).segment}/${key}/`);
		const main = findAll(MERGED.read(path), byName("main"))[0];
		for (const item of file.items) {
			const section = findAll(main, (element) => element.attrs.id === item.anchor)[0];
			assert.ok(section, `${path}: the Q&A ${item.anchor} is rendered`);
			// With its value tokens as their values in this language (C's formatText), never the tokens themselves.
			const shown = (text) => formatText(text, locale, { snapshot });
			assert.equal(normalizedText(section), `${shown(item.q)} ${shown(item.a)}`, `${path}: the Q&A text is the collection file's`);
			assert.doesNotMatch(normalizedText(section), /\{\{/, path);
		}
		const page = MERGED.published.pages.find((entry) => entry.key === key && entry.locale === locale);
		assert.ok(page, `${key} (${locale}) is in published.json`);
		for (const item of file.items) assert.ok(page.answers.some((answer) => answer.group === item.group && answer.anchor === item.anchor), `${key} (${locale}) answers ${item.group}`);
		const planned = FIXTURE_PLAN.pages.find((entry) => entry.key === key && entry.locale === locale);
		assert.equal(planned.fingerprint, testSiteCatalog(true).factsHash(FIXTURE_COINS.stock, locale), `${key} (${locale}): the build's factsHash counts the Q&A revision as node does`);
	}
	// Arabic has no Q&A file: no Q&A section, no Q&A answer.
	const arabic = MERGED.published.pages.find((entry) => entry.key === key && entry.locale === "ar");
	assert.ok(arabic && !arabic.answers.some((answer) => answer.anchor?.startsWith("qa-")));
});

test("j: F's checker renders C's fixture article like the build: same visible text, heading ids and links", async () => {
	const file = join(WEBSITE_ROOT, "tests/fixtures/content/learn/fixture-c-guide/en.md");
	const source = readFileSync(file, "utf8");
	const { body, data } = splitFrontMatter(source);
	// The checker's renderer (the front matter and the file passed as the build passes them), then C's transformation
	// (anchors applied, value tokens replaced, the lead split off).
	const transformed = transformHtml(await renderMarkdown(body, { frontmatter: data, file }), tokenOutput("en", { snapshot }));
	const checker = parseHtml(`<div><p>${transformed.lead}</p>${transformed.rest}</div>`);
	// The built page's body: the prose block without what the template adds (key points, aliases).
	const built = MERGED.read("learn/fixture-c-guide/index.html");
	const prose = findAll(built, (element) => element.name === "div" && (element.attrs.class ?? "").split(/\s+/).includes("prose-body"))[0];
	assert.ok(prose, "the article's prose block");
	prose.children = prose.children.filter((child) => !(child.type === "element" && (hasAttr("data-key-points")(child) || hasAttr("data-aliases")(child))));
	assert.equal(shownText(prose), shownText(checker));
	const ids = (root) => findAll(root, (element) => ["h2", "h3"].includes(element.name)).map((element) => element.attrs.id ?? null);
	assert.deepEqual(ids(prose), ids(checker));
	assert.ok(ids(checker).includes("what-the-rate-is"));
	// Links: the checker's links are the build's, in order; the build adds only the term links of the first mentions
	// (src/lib/learn/terms.ts), which point at a term page or at the section a glossary pointer names.
	const links = (root) => findAll(root, (element) => element.name === "a").map((element) => element.attrs.href);
	const checkerLinks = links(checker);
	assert.ok(checkerLinks.includes("/risk/"), "the fixture has a reference link");
	const builtLinks = links(prose);
	const extra = [...builtLinks];
	for (const href of checkerLinks) {
		const at = extra.indexOf(href);
		assert.ok(at >= 0, `${href}: a link of the checker's rendering is missing from the built page`);
		extra.splice(at, 1);
	}
	assert.deepEqual(builtLinks.filter((href) => checkerLinks.includes(href)), checkerLinks, "in the same order");
	for (const href of extra) assert.match(href, /^\/(?:glossary\/[a-z0-9-]+\/|learn\/[a-z0-9-]+\/#[a-z0-9-]+)$/, `${href}: only term links are added`);
});

test("b: the shared CSS carries no utility that only a file outside src/ names", () => {
	// tests/fixtures/integration/tailwind-probe.html names a utility nothing under src/ uses.
	const probe = readFileSync(join(WEBSITE_ROOT, "tests/fixtures/integration/tailwind-probe.html"), "utf8");
	assert.match(probe, /min-w-\[12\.3456rem\]/);
	const css = ORDINARY.files.filter((file) => file.endsWith(".css")).map((file) => readFileSync(join(DIST, file), "utf8")).join("\n");
	assert.ok(css.length > 1000, "the built CSS");
	assert.doesNotMatch(css, /12\.3456rem/, "a class written in tests/ reached the built CSS");
});

/**
 * The pages every fixture provider reports or declares, as the merged fixture build wrote them (fixture-pages.json),
 * read with the build's other two release files: a mix of two generations throws (shared contract §7).
 */
const FIXTURE_INVENTORY = readReleaseFiles(FIXTURE.release).fixtures.pages;

test("an ordinary build's published.json names no fixture provider's page, excluded entries and notices included", () => {
	const published = ORDINARY.published;
	assert.ok(published, "the ordinary build wrote published.json");
	// Every fixture provider of B, C and D is in the inventory, by its own flag.
	const providers = new Set(FIXTURE_INVENTORY.map((page) => page.provider));
	for (const id of ["fixtures", "fixtures-site", "learn-fixtures", "markets-fixtures"]) assert.ok(providers.has(id), `${id} is in the fixture inventory`);
	assert.deepEqual(fixtureEntriesIn(published, FIXTURE_INVENTORY), []);
	// The fixture build's own manifest: the same check sees its fixture pages where they belong.
	assert.ok(fixtureEntriesIn(MERGED.published, FIXTURE_INVENTORY).some((entry) => entry.startsWith("learn/fixture-c-")));
	assert.ok(fixtureEntriesIn(MERGED.published, FIXTURE_INVENTORY).some((entry) => entry.startsWith("markets/fixturedex-stocka ")));
});

test("the fixture check of published.json goes by the providers' flag: a real key with \"fixture\" passes, any flagged provider's entry fails", () => {
	const empty = { pages: [], excluded: [], notices: [] };
	const real = (key) => ({ key, locale: "en", url: `https://example.invalid/${key}/`, file: `${key}/index.html` });
	// The reviewer's inputs (B important 1): two real articles whose keys carry the word.
	const published = { ...empty, pages: [real("learn/testing-fixture"), real("learn/test-fixtures-in-markets")] };
	assert.deepEqual(fixtureEntriesIn(published, FIXTURE_INVENTORY), []);
	// The partly closed item 4: a new provider marked fixture: true reports the withdrawn learn/withdrawn-note, and
	// that entry reaches an ordinary build's excluded list; and an excluded entry of a page C's fixture provider
	// reports, which B's own list (bFixtureInventory) does not cover. A key no provider reports is no fixture's.
	const inventory = [...FIXTURE_INVENTORY, { key: "learn/withdrawn-note", locale: "en", path: "/learn/withdrawn-note/", provider: "other-fixtures" }];
	const leaked = { ...empty, excluded: [{ key: "learn/withdrawn-note", locale: "en", reason: "withdrawn" }] };
	assert.deepEqual(fixtureEntriesIn(leaked, inventory), ["learn/withdrawn-note en: a fixture provider's page"]);
	const cPage = FIXTURE_INVENTORY.find((page) => page.provider === "learn-fixtures");
	assert.ok(cPage, "a page of C's fixture provider");
	assert.equal(fixtureEntriesIn({ ...empty, excluded: [{ key: cPage.key, locale: cPage.locale, reason: "withdrawn" }] }, FIXTURE_INVENTORY).length, 1);
});

// Review of the integration branch, 2026-11-30 (int2-b.md, B important 3): the all-provider fixture inventory held only
// published.json; now the ordinary build's files and objects.json are held to it too, every kind of file, by B's
// checkNoFixtures() (registered HTML, the fixture route's markers, every file, object, manifest entry and sitemap URL
// at or below a fixture provider's page), with every provider's pages instead of B's alone.
const ORDINARY_SITE = loadI18nSite({ distDir: DIST, releaseDir: join(WEBSITE_ROOT, ".release"), siteUrl: SITE_URL });

test("the ordinary build has no file, object, entry or sitemap URL at a page of any fixture provider (B, C and D)", () => {
	checkNoFixtures(ORDINARY_SITE, FIXTURE_INVENTORY);
	// C's and D's fixture pages are in the inventory, at their own paths.
	const paths = FIXTURE_INVENTORY.map((page) => page.path);
	assert.ok(paths.includes("/markets/fixturedex-stocka/"));
	assert.ok(paths.some((path) => path.startsWith("/learn/fixture-c-")));
});

test("a file of any kind at a fixture provider's page fails the ordinary build's check; a real path with the word passes", () => {
	const withFile = (path, content = "Directory snapshot.") => {
		const object = { path, bytes: content.length, md5: "0".repeat(32), cacheGroup: "static" };
		return { ...ORDINARY_SITE, files: [...ORDINARY_SITE.files, path].sort(), objects: { objects: [...ORDINARY_SITE.objects.objects, object] } };
	};
	// The reviewer's input: /markets/fixturedex-stocka/probe.txt reading "Directory snapshot.", objects.json recomputed.
	assert.throws(() => checkNoFixtures(withFile("markets/fixturedex-stocka/probe.txt"), FIXTURE_INVENTORY), /dist\/ \/markets\/fixturedex-stocka\/probe\.txt \(fixture \/markets\/fixturedex-stocka\/\)/);
	// The same kind for C's fixture article and B's fixture directory: a JSON file and an image.
	const cPath = FIXTURE_INVENTORY.find((page) => page.provider === "learn-fixtures").path;
	assert.throws(() => checkNoFixtures(withFile(`${cPath.slice(1)}data.json`), FIXTURE_INVENTORY), /objects\.json/);
	assert.throws(() => checkNoFixtures(withFile("fixture-learn/cover.png"), FIXTURE_INVENTORY), /fixture \/fixture-learn\//);
	// A real article's path with the word in it is no fixture's.
	checkNoFixtures(withFile("learn/testing-fixture/notes.txt"), FIXTURE_INVENTORY);
	checkNoFixtures(withFile("learn/hardware-fixture-c-alignment/notes.txt"), FIXTURE_INVENTORY);
});

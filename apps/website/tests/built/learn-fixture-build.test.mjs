// C's fixture articles and terms through real builds (wp-c acceptance 1–11): one `astro build` with the fixture
// switch on, whose HTML the structure, token, date, structured-data, term-link and directory checks read; one plan
// with the fixtures (built the way scripts/publication-plan.mjs builds it) for the statuses and reasons; and one build per broken copy of the fixtures, each of which must
// fail and name the file. Every build has its own output directory and content cache, so dist/ is not touched.
// These builds run in test:dist, one at a time: concurrent Astro builds of one project share .astro/ (the content
// asset modules), and test (tests/*.test.mjs) already builds for the plan tests in parallel files.
// The checks of <html lang>, alternates, localized header and footer and the terminal link's `lang` parameter belong
// to work package B's second step and are added after the merge.
// Only C's own pages are checked here: the article and term pages whose slug starts with `fixture-c-` (every C fixture
// does, and no other work package's does) and the two directory pages C's provider declares (`learn`, `glossary`,
// whose children are C's keys only). B's fixture pages under /learn/ and /glossary/ (fixture-partial,
// fixture-rtl-term…) are rendered by B's fixture route and checked by B's tests, as is the whole site's page set.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import brand from "../../../../brand/brand.json" with { type: "json" };
import { APP_URL, BRAND_NAME, SITE_URL } from "../../src/config/brand.ts";
import { RISK_PATH } from "../../src/config/copy.ts";
import { getLocale, localeOfPath } from "../../src/i18n/locales.ts";
import { formatValue } from "../../src/lib/values/format.ts";
import { readValue } from "../../src/lib/values/registry.ts";
import { readReleaseFiles } from "../../integrations/release-files.mjs";
import { childEnvironment } from "../child-environment.mjs";
import { engineInstalled, launch, openPage, ORIGIN } from "./browser.mjs";
import { byName, closest, findAll, hasAttr, normalizedText, parseHtml, walk } from "./html.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIXTURES = join(WEBSITE_ROOT, "tests/fixtures/content");
const RUNNER = join(WEBSITE_ROOT, "tests/built/learn-build.mjs");
const SNAPSHOT = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/data/market-structure.json"), "utf8"));
// Astro writes a build's prerender bundle next to its output only when the output is inside the working directory;
// otherwise every build shares .astro/.prerender. The outputs go under node_modules/ (ignored by git) so that these
// builds and the plan test's never meet; the broken fixture copies go to the system's temporary directory.
const WORK = mkdtempSync(join(WEBSITE_ROOT, "node_modules", ".learn-build-"));
const COPIES = mkdtempSync(join(tmpdir(), "learn-fixtures-"));
after(() => {
	rmSync(WORK, { recursive: true, force: true });
	rmSync(COPIES, { recursive: true, force: true });
});

function environment(extra) {
	const drop = ["WEBSITE_FIXTURES", "WEBSITE_PUBLICATION_MODE", "WEBSITE_FIXTURE_CONTENT", "WEBSITE_RELEASE_DIR"];
	return childEnvironment(drop, { ASTRO_TELEMETRY_DISABLED: "1", ...extra });
}

function run(args, env) {
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd: WEBSITE_ROOT, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

/** The environment of every build, by name: the release-directory check below reads it. */
const BUILD_ENVIRONMENTS = new Map();

// Each build writes the release files (published.json, objects.json; B's second step reads WEBSITE_RELEASE_DIR) to its
// own temporary directory, never to the default apps/website/.release/ that B's built tests read in parallel.
function build(name, extra, args = []) {
	const env = environment({ WEBSITE_FIXTURES: "1", WEBSITE_RELEASE_DIR: join(WORK, name, "release"), ...extra });
	BUILD_ENVIRONMENTS.set(name, env);
	return run([RUNNER, join(WORK, name, "dist"), join(WORK, name, "cache"), ...args], env);
}

/** A copy of the fixtures with some files changed; the build reads it through WEBSITE_FIXTURE_CONTENT. */
function changedCopy(name, changes) {
	const root = join(COPIES, name);
	cpSync(FIXTURES, root, { recursive: true });
	for (const { file, change } of changes) {
		const path = join(root, file);
		const before = readFileSync(path, "utf8");
		const after = change(before);
		if (after === before) throw new Error(`${name}: the change to ${file} did not apply`);
		writeFileSync(path, after);
	}
	return root;
}

function changesOf(entry) {
	return entry.changes ?? [{ file: entry.file, change: entry.change }];
}

const BROKEN = [
	{
		name: "h1-in-body",
		file: "learn/fixture-c-guide/en.md",
		change: (text) => text.replace("## What the rate is", "# A second title\n\n## What the rate is"),
		expect: /fixture-c-guide\/en\.md: the rendered body: an H1 in the body \("A second title"\)/,
	},
	{
		name: "answer-anchor",
		file: "learn/fixture-c-guide/en.md",
		change: (text) => text.replace("anchor: mark-price", "anchor: no-such-section"),
		expect: /fixture-c-guide\/en\.md: answers: anchor "no-such-section" \(fixture-c\.mark_price\) is not an H2 of the body/,
	},
	{
		name: "answer-empty",
		file: "learn/fixture-c-other/en.md",
		change: (text) => text.replace("Longs and shorts pay each other at a rate set every hour.", "### Only a subheading"),
		expect: /fixture-c-other\/en\.md: answers: section "funding" \(fixture-c\.funding\) has no content/,
	},
	{
		name: "unknown-token",
		file: "learn/fixture-c-guide/en.md",
		change: (text) => text.replace("{{value:fee.taker.base}}", "{{value:fee.taker.nope}}"),
		expect: /fixture-c-guide\/en\.md: value token "fee\.taker\.nope" is not registered/,
	},
	{
		name: "unknown-claim",
		file: "learn/fixture-c-guide/en.md",
		change: (text) => text.replace("claims: []", "claims: [C-unknown]"),
		expect: /feature claim "C-unknown" is not in src\/config\/feature-claims\.ts/,
	},
	{
		name: "qa-unknown-claim",
		file: "market-qa/fixturedex-pending/en.json",
		change: (text) => text.replace('"claims": []', '"claims": ["C-unknown"]'),
		expect: /fixturedex-pending\/en[\s\S]*feature claim "C-unknown" is not in src\/config\/feature-claims\.ts/,
	},
	{
		name: "translation-anchors",
		file: "learn/fixture-c-guide/ja.md",
		change: (text) => text.replace("{#added-later}", "{#renamed}"),
		expect: /fixture-c-guide\/ja\.md: anchors \[[^\]]*renamed[^\]]*\] differ from the English file's/,
	},
	{
		// A second H1 and an unanchored H2 inside quotes, and an H3 whose id repeats an explicit anchor: only the
		// rendered HTML shows them.
		name: "rendered-structure",
		file: "learn/fixture-c-other/en.md",
		change: (text) =>
			text
				.replace("target of a glossary pointer.\n", "target of a glossary pointer.\n\n> # A second H1\n\n> ## Unanchored H2\n")
				.replace("## Funding {#funding}\n\n", "## Funding {#funding}\n\n### Funding\n\n"),
		expect: [
			/fixture-c-other\/en\.md: the rendered body: an H1 in the body \("A second H1"\)/,
			/fixture-c-other\/en\.md: the rendered body: an H2 without an anchor \("Unanchored H2"\)/,
			/fixture-c-other\/en\.md: id "funding" is used twice on the page/,
		],
	},
	{
		name: "encoded-token",
		file: "glossary/fixture-c-twin/en.md",
		change: (text) => text.replace("The order form uses it.", "The order form uses it at &#123;&#123;value:fee.taker.base&#125;&#125;."),
		expect: /fixture-c-twin\/en\.md: value token "\{\{value:fee\.taker\.base\}\}" is written with character references or escapes/,
	},
	{
		name: "answer-comment-only",
		file: "learn/fixture-c-other/en.md",
		change: (text) => text.replace("Longs and shorts pay each other at a rate set every hour.", "### Funding\n\n<!-- Empty answer. -->"),
		// Since integration round 1 a comment is raw HTML, which fails the file before any section is read.
		expect: /fixture-c-other\/en\.md: the body holds raw HTML \(line \d+: "<!-- Empty answer\. -->"\)/,
	},
	{
		// The cross-file part (qa-other is not an anchor of the English file) is D's provider's; the token is C's.
		name: "qa-unknown-token",
		file: "market-qa/fixturedex-pending/ja.json",
		change: (text) => {
			const data = JSON.parse(text);
			data.items[0] = { ...data.items[0], anchor: "qa-other", a: "{{value:fee.no-such}} 5%." };
			return `${JSON.stringify(data, null, "\t")}\n`;
		},
		expect: /fixturedex-pending\/ja[\s\S]*value token "fee\.no-such" is not registered/,
	},
	{
		// Codex review round 2, #1 and #6 on the English-only term: an explicit anchor that takes the template's `main`
		// and an H2 inside a list item. The raw HTML parts of this round 2 input (an id written in a <div>, a token in a
		// comment) are raw HTML since integration round 1: see int-r1-raw-html-term.
		name: "round2-term-structure",
		file: "glossary/fixture-c-twin/en.md",
		change: (text) => `${text}\n## Main example {#main}\n\nAn example.\n\n- List item\n\n  ## Nested {#nested}\n`,
		expect: [
			/fixture-c-twin\/en\.md: id "main" is used twice on the page/,
			/fixture-c-twin\/en\.md: the rendered body: an H2 inside a list \("Nested"\)/,
		],
	},
	{
		// Integration round 1, decision 1: the raw HTML of the earlier reviews' inputs fails the term's rendering, every
		// line named (an id that takes the template's `trade`, a token in a comment, ids repeated once tokens have their
		// values, an H2 inside a <div>).
		name: "int-r1-raw-html-term",
		file: "glossary/fixture-c-twin/en.md",
		change: (text) =>
			`${text}\n<div id="tra&#100;e">A raw block.</div>\n\n<!-- {{value:fee.taker.base}} -->\n\n<div id="{{value:fee.taker.base}}">A</div>\n\n<div>\n\n## Nested in HTML {#inside-html}\n\n</div>\n`,
		expect: [/fixture-c-twin\/en\.md: the body holds raw HTML \(line \d+: "<div id=\\"tra&#100;e\\">A raw block\.<\/div>"; line \d+: "<!-- \{\{value:fee\.taker\.base\}\} -->"/, /RawHtmlError/],
	},
	{
		// Integration round 1, decision 1: an attribute, an inline tag and comments in an article fail it.
		name: "int-r1-raw-html-article",
		file: "learn/fixture-c-guide/en.md",
		change: (text) =>
			text.replace(
				"The rate is a share of the order value.",
				'<span title="Compare > mark price">label</span> precedes the mark price. The funding *rate<!-- editorial -->* is paid every hour.\n\n<!-- Example markup: <h1>An example heading</h1> -->\n\n<textarea>mark price</textarea>\n\nThe rate is a share of the order value.',
			),
		expect: [/fixture-c-guide\/en\.md: the body holds raw HTML \(line \d+: "<span title=\\"Compare > mark price\\">"/, /"<textarea>mark price<\/textarea>"/],
	},
	{
		// The rendering fixes of 2026-12-19: a body image whose file is in neither public/ nor the fixtures' public/.
		name: "image-missing",
		file: "learn/fixture-c-guide/zh-hans.md",
		change: (text) => text.replace("/learn-images/fixture-c-fee-breakdown.png", "/learn-images/fixture-c-missing.png"),
		expect: /fixture-c-guide\/zh-hans\.md: image "\/learn-images\/fixture-c-missing\.png": no such file under public\/ \(public\/learn-images\/fixture-c-missing\.png\)/,
	},
	{
		// 2026-12-22: an article picks one of the two risk sentences the dictionaries have (risk-sentence.ts).
		name: "risk-sentence-value",
		file: "learn/fixture-c-guide/zh-hans.md",
		change: (text) => text.replace("riskSentence: spot\n", "riskSentence: margin\n"),
		expect: [/fixture-c-guide\/zh-hans/, /riskSentence/, /"perpetuals"/],
	},
	{
		// And every language of a page picks the same one: without the field the German page would print the
		// perpetuals sentence beside the other languages' spot sentence.
		name: "risk-sentence-mismatch",
		file: "learn/fixture-c-guide/de.md",
		change: (text) => text.replace("riskSentence: spot\n", ""),
		expect: /fixture-c-guide\/de\.md: riskSentence perpetuals differs from another learn\/fixture-c-guide file's; every file of a page prints the same risk sentence/,
	},
	{
		// Codex review round 2, #3: an answer whose only text is a soft hyphen.
		name: "round2-unseen-answer",
		file: "learn/fixture-c-other/en.md",
		change: (text) => text.replace("Longs and shorts pay each other at a rate set every hour.", "&shy;"),
		expect: /fixture-c-other\/en\.md: answers: section "funding" \(fixture-c\.funding\) has no content/,
	},
	{
		// Codex review round 3, #2: a first paragraph with only a soft hyphen. Its other inputs (ids in <div>s, a hidden
		// answer, an H2 inside a <div>) are raw HTML since integration round 1 (int-r1-raw-html-term).
		name: "round3-final-html",
		file: "glossary/fixture-c-twin/en.md",
		change: (text) => text.replace("The twin term shares its slug with an article.\n\n##", "&shy;\n\n##"),
		expect: [/fixture-c-twin\/en\.md: the rendered body: the first paragraph has no visible text/],
		unexpected: /differ from the English file's/,
	},
];

// Copies that must still build. stale-pointer: the English article gains a section in revision 2 (no critical change)
// and the pointer moves to it; the Japanese translation stays at revision 1, so it is stale but generated, without
// that section.
const VARIANTS = [
	{
		name: "stale-pointer",
		changes: [
			{
				file: "learn/fixture-c-other/en.md",
				change: (text) =>
					text
						.replace("revision: 1\n", "revision: 2\n")
						.replace("## Where to see it {#where}", "## New section {#new-section}\n\nA section the Japanese file does not have yet.\n\n## Where to see it {#where}"),
			},
			{ file: "facts/learn/fixture-c-other.json", change: (text) => text.replace('"revision": 1,', '"revision": 2,') },
			{ file: "glossary-pointers/fixture-c-funding-rate.json", change: (text) => text.replace('"anchor": "funding"', '"anchor": "new-section"') },
		],
	},
	{
		// Codex review round 2, #2 and #5: an address with %7B%7B is legal; the first mention, written
		// `funding&nbsp;*rate*`, is the one linked. (The comments of the round 2 input are raw HTML since integration
		// round 1: int-r1-raw-html-article.)
		name: "round2-readable",
		file: "learn/fixture-c-guide/en.md",
		change: (text) =>
			text.replace(
				"The funding rate is a different payment between longs and shorts.",
				"The funding&nbsp;*rate* is a different payment between longs and shorts; the funding rate is paid every hour.\n\n[Braces as data](/blog/?q=%7B%7B)",
			),
	},
	{
		// Codex review round 3, #3 and #4: the first mention after other text, and one across emphasis. The span with a
		// title and the comments of the round 3 input are raw HTML since integration round 1 (int-r1-raw-html-article).
		name: "round3-readable",
		file: "learn/fixture-c-guide/en.md",
		change: (text) =>
			text.replace(
				"The rate is a share of the order value. It is charged when an order takes liquidity. The funding rate is a different payment between longs and shorts.",
				"A label precedes the mark price.\n\nThe rate is a share of the order value. The funding *rate* is a different payment; the funding rate is paid every hour.",
			),
	},
];

async function limited(tasks, width) {
	const results = new Array(tasks.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: width }, async () => {
			while (next < tasks.length) {
				const index = next++;
				results[index] = await tasks[index]();
			}
		}),
	);
	return results;
}

const planFile = join(WORK, "plan.json");
const copyBuild = (entry) => () => build(entry.name, { WEBSITE_FIXTURE_CONTENT: changedCopy(entry.name, changesOf(entry)) });
const [good, plan, ...others] = await limited(
	[() => build("good", {}), () => build("plan", {}, ["--plan", planFile]), ...BROKEN.map(copyBuild), ...VARIANTS.map(copyBuild)],
	1,
);
const broken = others.slice(0, BROKEN.length);
const variants = others.slice(BROKEN.length);
const DIST = join(WORK, "good", "dist");

function listHtml(directory) {
	const files = [];
	const walkDirectory = (path) => {
		for (const entry of readdirSync(path, { withFileTypes: true })) {
			const full = join(path, entry.name);
			if (entry.isDirectory()) walkDirectory(full);
			else if (entry.name.endsWith(".html")) files.push(relative(directory, full).split("\\").join("/"));
		}
	};
	walkDirectory(directory);
	return files.sort();
}

function page(file) {
	const html = readFileSync(join(DIST, file), "utf8");
	return { html, document: parseHtml(html), jsonLd: jsonLdOf(html) };
}

function jsonLdOf(html) {
	return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
}

function canonical(path) {
	return new URL(path, SITE_URL).toString();
}

function inOrder(document) {
	const elements = [];
	walk(document, (node) => {
		if (node.type === "element") elements.push(node);
	});
	return elements;
}

/** C's pages in a build: fixture-c- articles and terms, and the two directory pages (see the header). */
const C_PAGE = /^(?:[a-z-]+\/)?(?:learn|glossary)\/(?:[a-z0-9-]+\/)?index\.html$/;
/** The dist file of a page path (`/ja/learn/x/` → `ja/learn/x/index.html`). */
const fileOfPath = (path) => `${path.replace(/^\//, "").replace(/\/?$/, "/")}index.html`.replace(/^\//, "");
/**
 * C's fixture pages and their keys, by the fixture flag of their provider (`learn-fixtures` in the good build's
 * fixture-pages.json), never by the `fixture-c-` in a path (shared contract §7; integration round 3 re-check).
 */
const C_FIXTURES = () => readReleaseFiles(join(WORK, "good", "release")).fixtures.pages.filter((page) => page.provider === "learn-fixtures");
const C_FIXTURE_FILES = () => new Set(C_FIXTURES().map((page) => fileOfPath(page.path)));
/**
 * C's pages of a build: its fixture pages, and a directory page only when its language has a fixture page of C under
 * it. Once a real article is published in a language that has none (a first Spanish article), its `/es/learn/` is built
 * in the fixture build too, and it is not one of C's fixture pages (integration round 3 check, C important 2).
 */
function cPagesOf(htmlFiles, fixtureFiles) {
	const files = htmlFiles.filter((file) => C_PAGE.test(file));
	const directories = new Set(files.filter((file) => fixtureFiles.has(file)).map((file) => file.replace(/[^/]+\/index\.html$/, "index.html")));
	return files.filter((file) => fixtureFiles.has(file) || directories.has(file));
}
const C_PAGES = (dist = DIST) => cPagesOf(listHtml(dist), C_FIXTURE_FILES());

test("round 3 check, C important 2: a real language's directory page is not taken for one of C's fixture pages", () => {
	const real = ["es/learn/index.html", "es/learn/perpetual-contracts/index.html", "learn/perpetual-contracts/index.html"];
	const fixture = ["de/learn/fixture-c-guide/index.html", "de/learn/index.html", "glossary/fixture-c-term/index.html", "glossary/index.html", "learn/index.html"];
	const flagged = new Set(["de/learn/fixture-c-guide/index.html", "glossary/fixture-c-term/index.html"]);
	assert.deepEqual(cPagesOf([...real, ...fixture].sort(), flagged), ["de/learn/fixture-c-guide/index.html", "de/learn/index.html", "glossary/fixture-c-term/index.html", "glossary/index.html"]);
	// A page named like a fixture but not flagged is not C's; the flag decides.
	assert.deepEqual(cPagesOf(["learn/fixture-c-real/index.html", "learn/index.html"], new Set()), []);
	assert.equal(fileOfPath("/ja/learn/fixture-c-guide/"), "ja/learn/fixture-c-guide/index.html");
	assert.equal(fileOfPath("/glossary/fixture-c-term/"), "glossary/fixture-c-term/index.html");
});
const CONTENT_PAGES = () => C_PAGES().filter((file) => C_FIXTURE_FILES().has(file));
/** The page key of a built article or term file (`zh-hans/learn/x/index.html` → `learn/x`). */
const keyOfFile = (file) => file.replace(/^(?:[a-z-]+\/)?((?:learn|glossary)\/[a-z0-9-]+)\/index\.html$/, "$1");
/**
 * C's fixture articles whose files say `riskSentence: spot` (every language of fixture-c-guide): their pages print the
 * spot sentence. Every other article and every term prints the perpetuals sentence (src/lib/learn/risk-sentence.ts).
 */
const SPOT_ARTICLES = ["learn/fixture-c-guide"];
const riskKeyOf = (file) => (SPOT_ARTICLES.includes(keyOfFile(file)) ? "risk.spotSentence" : "risk.sentence");
const COMMON = (file) => {
	const path = join(WEBSITE_ROOT, "src/i18n/ui/common", `${file}.json`);
	return JSON.parse(readFileSync(existsSync(path) ? path : join(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
};

test("the fixture build succeeds", () => {
	assert.equal(good.status, 0, good.output.slice(-4000));
});

test("exactly the eligible fixture pages and directories of C are built, per language", () => {
	assert.deepEqual(C_PAGES(), [
		"de/learn/fixture-c-guide/index.html",
		"de/learn/index.html",
		"glossary/fixture-c-term/index.html",
		"glossary/fixture-c-twin/index.html",
		"glossary/index.html",
		"ja/glossary/fixture-c-term/index.html",
		"ja/glossary/index.html",
		"ja/learn/fixture-c-editorial-policy/index.html",
		"ja/learn/fixture-c-guide/index.html",
		"ja/learn/fixture-c-other/index.html",
		"ja/learn/index.html",
		"ko/learn/fixture-c-critical-change/index.html",
		"ko/learn/index.html",
		"learn/fixture-c-critical-change/index.html",
		"learn/fixture-c-editorial-policy/index.html",
		"learn/fixture-c-guide/index.html",
		"learn/fixture-c-other/index.html",
		"learn/index.html",
		"zh-hans/learn/fixture-c-guide/index.html",
		"zh-hans/learn/index.html",
	]);
	// Any other directory page of the build has real content under it: a page of published.json that is not flagged.
	const published = readReleaseFiles(join(WORK, "good", "release")).published.pages;
	const fixtureFiles = C_FIXTURE_FILES();
	for (const file of listHtml(DIST).filter((name) => /^(?:[a-z-]+\/)?(?:learn|glossary)\/index\.html$/.test(name) && !C_PAGES().includes(name))) {
		const directory = file.replace(/index\.html$/, "");
		assert.ok(published.some((entry) => entry.file.startsWith(directory) && entry.file !== file && !fixtureFiles.has(entry.file)), `${file}: real content under it`);
	}
	assert.equal(existsSync(join(DIST, "blog/index.html")), true, "/blog/ is still built");
});

test("every article and term page: complete static HTML, one H1 equal to the title, the lead paragraph right after it", () => {
	const pages = CONTENT_PAGES();
	assert.ok(pages.length >= 12);
	for (const file of pages) {
		const { html, document, jsonLd } = page(file);
		assert.match(html, /^<!DOCTYPE html>/i, file);
		assert.doesNotMatch(html, /nosnippet|max-snippet:(?!-1)/, `${file}: no snippet limit`);
		const h1s = findAll(document, byName("h1"));
		assert.equal(h1s.length, 1, `${file}: one H1`);
		const schema = jsonLd.find((entry) => entry["@type"] === "Article" || entry["@type"] === "DefinedTerm");
		assert.equal(normalizedText(h1s[0]), schema.headline ?? schema.name, `${file}: the H1 is the title`);
		const elements = inOrder(document);
		const firstParagraph = elements.slice(elements.indexOf(h1s[0])).find((element) => element.name === "p");
		assert.ok(Object.hasOwn(firstParagraph.attrs, "data-lead"), `${file}: the first paragraph after the H1 is the lead`);
		assert.ok(normalizedText(firstParagraph).length > 20, `${file}: the lead has text`);
		assert.equal(closest(firstParagraph, hasAttr("data-date-line")), null);
		const breadcrumb = findAll(document, (element) => element.name === "nav" && element.attrs["aria-label"] !== "Main")[0];
		assert.ok(elements.indexOf(breadcrumb) < elements.indexOf(h1s[0]), `${file}: breadcrumbs come before the H1`);
		const h2s = findAll(findAll(document, byName("main"))[0], byName("h2"));
		const ids = h2s.map((heading) => heading.attrs.id);
		assert.ok(ids.every((id) => /^[a-z0-9-]+$/.test(id ?? "")), `${file}: every H2 has an anchor: ${ids}`);
		assert.equal(new Set(ids).size, ids.length, `${file}: H2 anchors are unique`);
		assert.doesNotMatch(html, /\{#[a-z0-9-]+\}|\{\{value:/, `${file}: no raw anchor or token syntax is left`);
		const article = findAll(document, byName("article"))[0];
		const terminalButtons = findAll(article, (element) => element.name === "a" && new URL(element.attrs.href, SITE_URL).origin === APP_URL);
		assert.equal(terminalButtons.length, 0, `${file}: the article does not repeat the header's terminal action`);
		const riskSections = findAll(article, (element) => element.name === "section" && element.attrs["aria-labelledby"] === "trade");
		assert.equal(riskSections.length, 1, `${file}: one risk disclosure at the existing #trade anchor`);
		const locale = getLocale(localeOfPath(`/${file}`)).file;
		const headings = findAll(riskSections[0], (element) => element.name === "h2" && element.attrs.id === "trade");
		assert.equal(headings.length, 1);
		const disclosure = findAll(headings[0], (element) => element.name === "a" && element.attrs.href === RISK_PATH);
		assert.equal(disclosure.length, 1);
		assert.equal(normalizedText(disclosure[0]), COMMON(locale)["footer.riskDisclosure"]);
		const riskKey = riskKeyOf(file);
		const otherKey = riskKey === "risk.sentence" ? "risk.spotSentence" : "risk.sentence";
		assert.ok(normalizedText(riskSections[0]).includes(COMMON(locale)[riskKey]), `${file}: the ${riskKey} sentence in the article's language`);
		assert.ok(!normalizedText(riskSections[0]).includes(COMMON(locale)[otherKey]), `${file}: not the ${otherKey} sentence`);

		const catalog = file.split("/").slice(0, -2).join("/");
		const backLinks = findAll(article, hasAttr("data-catalog-return"));
		if (existsSync(join(DIST, catalog, "index.html"))) {
			assert.equal(backLinks.length, 1, `${file}: one return link`);
			assert.equal(backLinks[0].attrs.href, `/${catalog}/`, `${file}: back to the same-language directory`);
		} else {
			assert.equal(backLinks.length, 0, `${file}: no link to an unpublished directory`);
		}
	}
	const english = page("learn/fixture-c-guide/index.html");
	assert.match(english.html, /The rate is a share of the order value\./, "the body is in the HTML, no script needed");
});

test("an article's riskSentence picks its risk sentence: spot in every language of the guide, perpetuals elsewhere and on terms", () => {
	for (const file of ["en", "de", "ja", "zh-hans"]) {
		assert.match(readFileSync(join(FIXTURES, `learn/fixture-c-guide/${file}.md`), "utf8"), /^riskSentence: spot$/m, `${file}.md is a spot page`);
	}
	const risk = (file) => normalizedText(findAll(page(file).document, (element) => element.name === "section" && element.attrs["aria-labelledby"] === "trade")[0]);
	// The spot sentence speaks of prices and the money put in, never of leverage or margin.
	const english = risk("learn/fixture-c-guide/index.html");
	assert.ok(english.includes("Crypto prices are volatile; you can lose all of the money you put in."), english);
	assert.doesNotMatch(english, /leverage|margin|perpetual/i);
	const chinese = risk("zh-hans/learn/fixture-c-guide/index.html");
	assert.ok(chinese.includes("加密资产价格波动大；你可能损失投入的全部资金。"), chinese);
	assert.doesNotMatch(chinese, /杠杆|保证金|永续/);
	for (const file of ["de/learn/fixture-c-guide/index.html", "ja/learn/fixture-c-guide/index.html"]) {
		assert.ok(risk(file).includes(COMMON(getLocale(localeOfPath(`/${file}`)).file)["risk.spotSentence"]), file);
	}
	// An article without the field and a term print the perpetuals sentence.
	for (const file of ["learn/fixture-c-other/index.html", "learn/fixture-c-critical-change/index.html", "glossary/fixture-c-term/index.html"]) {
		assert.ok(risk(file).includes("Perpetuals use leverage; you can lose all of your margin."), `${file}: ${risk(file)}`);
	}
	for (const file of ["ja/learn/fixture-c-other/index.html", "ko/learn/fixture-c-critical-change/index.html", "ja/glossary/fixture-c-term/index.html"]) {
		assert.ok(risk(file).includes(COMMON(getLocale(localeOfPath(`/${file}`)).file)["risk.sentence"]), file);
	}
	const spot = CONTENT_PAGES().filter((file) => riskKeyOf(file) === "risk.spotSentence");
	assert.deepEqual(spot, ["de/learn/fixture-c-guide/index.html", "ja/learn/fixture-c-guide/index.html", "learn/fixture-c-guide/index.html", "zh-hans/learn/fixture-c-guide/index.html"]);
});

/** Ids that occur more than once in the page's DOM, compared as the browser decodes them. */
function duplicateIds(html) {
	const counts = new Map();
	for (const element of new JSDOM(html).window.document.querySelectorAll("[id]")) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
	return [...counts].filter(([, count]) => count > 1).map(([id]) => id);
}

test("every C page: no id occurs twice in the final DOM, compared decoded (Codex round 2, #1)", () => {
	assert.deepEqual(duplicateIds('<main id="main"><h2 id="m&#97;in">x</h2><div id="tra&#x64;e"></div><p id="trade"></p><!-- id="x" --><p id="x"></p></main>'), ["main", "trade"], "the check itself");
	const pages = C_PAGES();
	assert.ok(pages.length >= 20, pages.join(", "));
	for (const file of pages) assert.deepEqual(duplicateIds(readFileSync(join(DIST, file), "utf8")), [], file);
});

test("explicit anchors: the English set, the same set in a current translation, an older set in a stale one", () => {
	const anchors = (file) => findAll(findAll(page(file).document, byName("main"))[0], byName("h2")).map((heading) => heading.attrs.id);
	const body = ["what-the-rate-is", "mark-price", "added-later", "faq"];
	assert.deepEqual(anchors("learn/fixture-c-guide/index.html"), ["key-points", ...body, "related", "trade"]);
	assert.deepEqual(anchors("ja/learn/fixture-c-guide/index.html"), ["key-points", ...body, "related", "trade"]);
	assert.deepEqual(anchors("de/learn/fixture-c-guide/index.html"), ["key-points", ...body, "trade"], "nothing related is generated in German");
	assert.deepEqual(anchors("zh-hans/learn/fixture-c-guide/index.html"), ["key-points", "what-the-rate-is", "mark-price", "faq", "trade"]);
	for (const [file, answered] of [
		["learn/fixture-c-guide/index.html", ["what-the-rate-is", "mark-price"]],
		["learn/fixture-c-other/index.html", ["funding"]],
	]) {
		const { document } = page(file);
		for (const anchor of answered) {
			const heading = findAll(document, (element) => element.name === "h2" && element.attrs.id === anchor)[0];
			assert.ok(heading, `${file}: #${anchor}`);
			const siblings = heading.parent.children.filter((node) => node.type === "element");
			const next = siblings[siblings.indexOf(heading) + 1];
			assert.equal(next?.name, "p", `${file}: #${anchor} has content`);
		}
	}
});

test("value tokens: the configured values, formatted per language, the brand name only through its token", () => {
	const source = { snapshot: SNAPSHOT };
	const taker = readValue("fee.taker.base", source);
	const volume = readValue("markets.volume-24h", source);
	for (const [file, locale] of [
		["learn/fixture-c-guide/index.html", "en"],
		["ja/learn/fixture-c-guide/index.html", "ja"],
		["de/learn/fixture-c-guide/index.html", "de"],
	]) {
		const lead = findAll(page(file).document, hasAttr("data-lead"))[0];
		const values = findAll(lead, byName("bdi")).map((element) => normalizedText(element));
		const expected = [formatValue("fee.taker.base", taker, locale), formatValue("markets.volume-24h", volume, locale)];
		assert.deepEqual(values, expected.map((value) => value.replace(/\s+/g, " ")), file);
		assert.ok(normalizedText(lead).includes(BRAND_NAME), `${file}: the brand name comes from the token`);
	}
	assert.equal(formatValue("fee.taker.base", taker, "en"), "0.045%");
	assert.notEqual(formatValue("fee.taker.base", taker, "de"), formatValue("fee.taker.base", taker, "en"), "German writes it differently");
	assert.equal(normalizedText(findAll(page("learn/fixture-c-guide/index.html").document, byName("h1"))[0]), `How ${BRAND_NAME} shows trading fees`);
	const literals = [brand.name.lowercase, brand.name.display, brand.name.legalEntity, brand.emails.support, ...Object.values(brand.domains.primary)];
	const sources = [];
	const walkDirectory = (path) => {
		for (const entry of readdirSync(path, { withFileTypes: true })) {
			const full = join(path, entry.name);
			if (entry.isDirectory()) walkDirectory(full);
			else sources.push({ file: full, text: readFileSync(full, "utf8").toLowerCase() });
		}
	};
	walkDirectory(FIXTURES);
	for (const { file, text } of sources) {
		for (const literal of literals) assert.equal(text.includes(literal.toLowerCase()), false, `${file} writes "${literal}"`);
	}
});

test("structured data: Article and BreadcrumbList describe the page, with its dates, language and publisher", () => {
	const articles = CONTENT_PAGES().filter((file) => /(?:^|\/)learn\//.test(file));
	assert.ok(articles.length >= 9, articles.join(", "));
	for (const file of articles) {
		const { document, jsonLd, html } = page(file);
		const types = jsonLd.map((entry) => entry["@type"]);
		assert.deepEqual(types, ["Article", "BreadcrumbList"], file);
		const article = jsonLd[0];
		const path = `/${file.replace(/index\.html$/, "")}`;
		assert.equal(article.url, canonical(path), `${file}: the Article is this page`);
		assert.equal(article.mainEntityOfPage["@id"], canonical(path));
		assert.equal(article.inLanguage, findAll(document, byName("article"))[0].attrs.lang, `${file}: inLanguage`);
		const published = findAll(document, (element) => element.name === "time" && element.attrs["data-date"] === "published")[0];
		assert.equal(article.datePublished, published.attrs.datetime, `${file}: datePublished`);
		assert.match(article.datePublished, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
		const updated = findAll(document, (element) => element.name === "time" && element.attrs["data-date"] === "updated")[0];
		if (updated) assert.equal(article.dateModified, updated.attrs.datetime, `${file}: dateModified`);
		else assert.equal(article.dateModified, undefined, `${file}: no dateModified without an update`);
		assert.deepEqual(article.author, { "@type": "Organization", name: BRAND_NAME, url: SITE_URL });
		assert.equal(article.publisher["@type"], "Organization");
		const locale = file.startsWith("learn/") ? "" : `${file.split("/")[0]}/`;
		const policy = `${locale}learn/fixture-c-editorial-policy/index.html`;
		if (existsSync(join(DIST, policy))) assert.equal(article.publisher.publishingPrinciples, canonical(`/${locale}learn/fixture-c-editorial-policy/`), file);
		else assert.equal(article.publisher.publishingPrinciples, undefined, `${file}: no editorial policy in this language`);
		const crumbs = jsonLd[1].itemListElement;
		assert.equal(crumbs.at(-1).item, canonical(path));
		assert.equal(crumbs.at(-1).name, article.headline);
		assert.doesNotMatch(html, /"@type":"(?:FAQPage|HowTo)"/, `${file}: no FAQPage or HowTo`);
	}
	const english = page("learn/fixture-c-guide/index.html").jsonLd[0];
	assert.equal(english.datePublished, "2026-11-20T06:00:00Z");
	assert.equal(english.dateModified, "2026-11-25T08:30:00Z");
	assert.equal(page("zh-hans/learn/fixture-c-guide/index.html").jsonLd[0].publisher.publishingPrinciples, undefined);
	assert.equal(page("ja/learn/fixture-c-guide/index.html").jsonLd[0].publisher.publishingPrinciples, canonical("/ja/learn/fixture-c-editorial-policy/"));
});

test("dates: the day only on the page, the full time in <time datetime>; an update date only when modifiedAt is set", () => {
	const english = findAll(page("learn/fixture-c-guide/index.html").document, byName("article"))[0];
	const times = findAll(english, byName("time")).map((element) => [element.attrs["data-date"], element.attrs.datetime, normalizedText(element)]);
	assert.deepEqual(times, [
		["published", "2026-11-20T06:00:00Z", "Published November 20, 2026"],
		["updated", "2026-11-25T08:30:00Z", "Updated November 25, 2026"],
	]);
	const japanese = findAll(findAll(page("ja/learn/fixture-c-guide/index.html").document, byName("article"))[0], byName("time"));
	assert.equal(japanese.length, 1, "no update date without modifiedAt");
	assert.match(normalizedText(japanese[0]), /2026年11月20日/);
});

test("glossary pages: DefinedTerm, the term as H1, the definition first, aliases after it", () => {
	const { document, jsonLd } = page("glossary/fixture-c-term/index.html");
	assert.equal(normalizedText(findAll(document, byName("h1"))[0]), "Mark price");
	assert.equal(normalizedText(findAll(document, hasAttr("data-lead"))[0]), "The mark price is the price a perpetual’s profit and loss is measured at.");
	assert.equal(normalizedText(findAll(document, hasAttr("data-aliases"))[0]), "Also called marking price");
	assert.deepEqual(jsonLd, [
		{
			"@context": "https://schema.org",
			"@type": "DefinedTerm",
			name: "Mark price",
			description: "The mark price is the price a perpetual's profit and loss is measured at.",
			inLanguage: "en",
			url: canonical("/glossary/fixture-c-term/"),
			alternateName: ["marking price"],
			inDefinedTermSet: { "@type": "DefinedTermSet", name: "Glossary", url: canonical("/glossary/") },
		},
	]);
	assert.equal(page("ja/glossary/fixture-c-term/index.html").jsonLd[0].inLanguage, "ja");
});

test("term links: the first mention in the body, to the term page or the pointer's article section, only where generated", () => {
	const links = (file) =>
		findAll(findAll(page(file).document, (element) => element.attrs.class?.includes("prose-body"))[0], byName("a")).map((element) => [
			normalizedText(element),
			element.attrs.href,
		]);
	// The fixture's own reference link to the risk disclosure (integration round 1) follows the two term links.
	assert.deepEqual(links("learn/fixture-c-guide/index.html"), [
		["funding rate", "/learn/fixture-c-other/#funding"],
		["mark price", "/glossary/fixture-c-term/"],
		["the risk disclosure", "/risk/"],
	]);
	assert.deepEqual(links("ja/learn/fixture-c-guide/index.html"), [
		["資金調達率", "/ja/learn/fixture-c-other/#funding"],
		["マーク価格", "/ja/glossary/fixture-c-term/"],
		["リスクの説明", "/risk/"],
	]);
	assert.deepEqual(
		links("zh-hans/learn/fixture-c-guide/index.html"),
		[["Hyperliquid 官方费率表", "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees"]],
		"the authored source remains linked; the withdrawn zh-Hans term and the pointer without a zh-Hans article stay plain text",
	);
	assert.deepEqual(links("glossary/fixture-c-term/index.html"), [], "a term page does not link to itself");
});

/**
 * Whether a directory entry's address is the page of a real file under src/content/: the fixture build also builds the
 * committed articles and terms that are released, so once the first one is (integration round 1, gate) the directory
 * pages list it next to the fixtures. The directory test is about the fixtures and leaves those entries out.
 */
function fromRealContent(href) {
	const parts = href.split("#")[0].split("/").filter(Boolean);
	const at = parts.findIndex((part) => part === "learn" || part === "glossary");
	return at >= 0 && parts[at + 1] !== undefined && existsSync(join(WEBSITE_ROOT, "src/content", parts[at], parts[at + 1]));
}

/** Whether src/content/<type>/ has a real file in this language (`es.md`), which may give the language a directory page. */
function realContentIn(type, localeFile) {
	const base = join(WEBSITE_ROOT, "src/content", type);
	return existsSync(base) && readdirSync(base).some((slug) => existsSync(join(base, slug, `${localeFile}.md`)));
}

test("directory pages list what is generated in their language, with CollectionPage and ItemList", () => {
	const items = (file) =>
		findAll(page(file).document, hasAttr("data-catalog-item"))
			.map((element) => findAll(element, byName("a"))[0].attrs.href)
			.filter((href) => !fromRealContent(href));
	assert.deepEqual(items("learn/index.html").sort(), [
		"/learn/fixture-c-critical-change/",
		"/learn/fixture-c-editorial-policy/",
		"/learn/fixture-c-guide/",
		"/learn/fixture-c-other/",
	]);
	assert.deepEqual(items("ja/learn/index.html").sort(), ["/ja/learn/fixture-c-editorial-policy/", "/ja/learn/fixture-c-guide/", "/ja/learn/fixture-c-other/"]);
	assert.deepEqual(items("ko/learn/index.html"), ["/ko/learn/fixture-c-critical-change/"]);
	assert.deepEqual(items("zh-hans/learn/index.html"), ["/zh-hans/learn/fixture-c-guide/"]);
	assert.deepEqual(items("glossary/index.html"), ["/learn/fixture-c-other/#funding", "/glossary/fixture-c-term/", "/glossary/fixture-c-twin/"]);
	assert.deepEqual(items("ja/glossary/index.html").sort(), ["/ja/glossary/fixture-c-term/", "/ja/learn/fixture-c-other/#funding"]);
	// Without a real file in the language, the directory page must be missing; a real one may give the language one.
	assert.ok(realContentIn("glossary", "zh-hans") || !existsSync(join(DIST, "zh-hans/glossary/index.html")), "no zh-Hans term is generated");
	assert.ok(realContentIn("learn", "es") || !existsSync(join(DIST, "es/learn/index.html")), "the only Spanish article lost its English source");

	const { document, jsonLd } = page("glossary/index.html");
	assert.equal(findAll(document, byName("h1")).length, 1);
	assert.deepEqual(jsonLd.map((entry) => entry["@type"]), ["CollectionPage"]);
	assert.equal(jsonLd[0].inLanguage, "en");
	assert.equal(jsonLd[0].url, canonical("/glossary/"));
	assert.equal(jsonLd[0].mainEntity["@type"], "ItemList");
	assert.deepEqual(
		jsonLd[0].mainEntity.itemListElement.map((item) => item.url),
		items("glossary/index.html").map((href) => (href.includes("#") ? `${canonical(href.split("#")[0])}#${href.split("#")[1]}` : canonical(href))),
	);
	assert.equal(page("ko/learn/index.html").jsonLd[0].inLanguage, "ko");
});

test("directories omit the duplicate path and match their structured list; article cards carry the published date", () => {
	for (const file of ["learn/index.html", "ja/learn/index.html", "zh-hans/learn/index.html", "glossary/index.html"]) {
		const { document, jsonLd } = page(file);
		const catalog = findAll(document, hasAttr("data-catalog"))[0];
		const entries = findAll(catalog, hasAttr("data-catalog-item"));
		assert.equal(findAll(catalog, byName("nav")).length, 0, file);
		assert.deepEqual(jsonLd.map((entry) => entry["@type"]), ["CollectionPage"], file);
		assert.deepEqual(jsonLd[0].mainEntity.itemListElement.map((entry) => entry.name), entries.map((entry) => normalizedText(findAll(entry, byName("a"))[0])), file);
		if (catalog.attrs["data-catalog"] === "glossary") {
			assert.equal(findAll(catalog, byName("dt")).length, entries.length, file);
			continue;
		}
		assert.equal(normalizedText(findAll(catalog, byName("h2"))[0]).match(/\((\d+)\)/)?.[1], String(entries.length), file);
		for (const entry of entries) {
			const title = findAll(entry, byName("h3"))[0];
			const href = findAll(title, byName("a"))[0].attrs.href;
			const detail = page(href.slice(1) + "index.html");
			// The card breaks its title where the article breaks its H1: after the question, not inside a word.
			const runs = (element) => findAll(element, byName("span")).filter((span) => span.attrs.class === "inline-block").map(normalizedText);
			assert.deepEqual(runs(title), runs(findAll(detail.document, byName("h1"))[0]), href);
			assert.equal(normalizedText(findAll(entry, byName("p"))[0]), detail.jsonLd[0].description, href);
			const date = findAll(entry, byName("time"))[0];
			const published = findAll(detail.document, (element) => element.attrs["data-date"] === "published")[0];
			assert.equal(date?.attrs.datetime, detail.jsonLd[0].datePublished, href);
			if (published) assert.equal(normalizedText(date), normalizedText(published), href);
		}
	}
});

test("the plan: suppressed, withdrawn and stale fixtures with their reason codes, the same name kept apart", () => {
	assert.equal(plan.status, 0, plan.output.slice(-4000));
	const entries = JSON.parse(readFileSync(planFile, "utf8")).pages;
	const status = (key, locale) => {
		const entry = entries.find((candidate) => candidate.key === key && candidate.locale === locale);
		return entry && [entry.status, entry.reason];
	};
	assert.deepEqual(status("learn/fixture-c-expired", "en"), ["suppressed", "critical-fact-expired"]);
	assert.deepEqual(status("learn/fixture-c-expired", "ja"), ["suppressed", "english-unavailable"]);
	assert.deepEqual(status("learn/fixture-c-value-changed", "en"), ["suppressed", "value-changed"]);
	assert.deepEqual(status("learn/fixture-c-critical-change", "en"), ["live", null]);
	assert.deepEqual(status("learn/fixture-c-critical-change", "ja"), ["suppressed", "stale-critical"]);
	assert.deepEqual(status("learn/fixture-c-critical-change", "ko"), ["live", null]);
	assert.deepEqual(status("learn/fixture-c-withdrawn", "en"), ["withdrawn", "withdrawn"]);
	assert.deepEqual(status("learn/fixture-c-withdrawn", "es"), ["suppressed", "english-unavailable"]);
	assert.deepEqual(status("learn/fixture-c-twin", "en"), ["suppressed", "critical-fact-expired"]);
	assert.deepEqual(status("glossary/fixture-c-twin", "en"), ["live", null]);
	assert.deepEqual(status("glossary/fixture-c-term", "zh-Hans"), ["withdrawn", "withdrawn"]);
	assert.deepEqual(status("learn/fixture-c-guide", "zh-Hans"), ["live", null]);
	// A directory page without a child is suppressed unless the site has real content there (a first Spanish article
	// makes /es/learn/ live; integration round 3 re-check): the children are told apart by the fixture flag.
	// Every fixture provider's pages (B's fixtures report pages under learn/ too), by the flag.
	const fixtureKeys = new Set(readReleaseFiles(join(WORK, "good", "release")).fixtures.pages.map((page) => `${page.key}|${page.locale}`));
	const realChild = (collection, locale) =>
		entries.some((entry) => entry.key.startsWith(`${collection}/`) && entry.locale === locale && entry.status === "live" && !fixtureKeys.has(`${entry.key}|${entry.locale}`));
	assert.deepEqual(status("learn", "es"), realChild("learn", "es") ? ["live", null] : ["suppressed", "no-children"]);
	assert.deepEqual(status("glossary", "zh-Hans"), realChild("glossary", "zh-Hans") ? ["live", null] : ["suppressed", "no-children"]);
	assert.deepEqual(status("learn", "de"), ["live", null]);
	const guide = entries.find((entry) => entry.key === "learn/fixture-c-guide" && entry.locale === "en");
	assert.equal(guide.revision, 2);
	assert.match(guide.fingerprint, /^[0-9a-f]{64}$/);
	assert.equal(entries.find((entry) => entry.key === "learn/fixture-c-guide" && entry.locale === "ja").fingerprint, guide.fingerprint);
	assert.match(plan.output, /learn\/fixture-c-guide \(zh-Hans\) is still translated from revision 1; the English file has been newer for \d+ days/);
	assert.match(plan.output, /fact F2 expired on 2026-01-31; review it/);
});

for (const [index, entry] of BROKEN.entries()) {
	test(`a broken fixture fails the build: ${entry.name}`, () => {
		const result = broken[index];
		assert.notEqual(result.status, 0, `${entry.name} built`);
		for (const expect of [entry.expect].flat()) assert.match(result.output, expect);
		if (entry.unexpected) assert.doesNotMatch(result.output, entry.unexpected);
	});
}

test("a stale translation without the pointer's section: no term link and no directory entry into it", () => {
	const result = variants[VARIANTS.findIndex((entry) => entry.name === "stale-pointer")];
	assert.equal(result.status, 0, result.output.slice(-4000));
	const dist = join(WORK, "stale-pointer", "dist");
	const html = (file) => readFileSync(join(dist, file), "utf8");
	const bodyLinks = (file) =>
		findAll(findAll(parseHtml(html(file)), (element) => element.attrs.class?.includes("prose-body"))[0], byName("a")).map((element) => element.attrs.href);
	assert.ok(bodyLinks("learn/fixture-c-guide/index.html").includes("/learn/fixture-c-other/#new-section"), "English links the new section");
	assert.match(html("learn/fixture-c-other/index.html"), /<h2 id="new-section">/);
	assert.ok(existsSync(join(dist, "ja/learn/fixture-c-other/index.html")), "the stale Japanese article is still generated");
	assert.doesNotMatch(html("ja/learn/fixture-c-other/index.html"), /id="new-section"/);
	assert.ok(!bodyLinks("ja/learn/fixture-c-guide/index.html").some((href) => href.includes("#new-section")), "no Japanese link to a missing section");
	const catalog = findAll(parseHtml(html("ja/glossary/index.html")), hasAttr("data-catalog-item")).map((element) => findAll(element, byName("a"))[0].attrs.href);
	assert.deepEqual(catalog, ["/ja/glossary/fixture-c-term/"], "the Japanese directory leaves the pointer out");
	for (const file of C_PAGES(dist)) assert.doesNotMatch(html(file), /\/ja\/learn\/fixture-c-other\/#new-section/, file);
});

test("round 3: the first mention after other text is linked, and so is one across emphasis", () => {
	const result = variants[VARIANTS.findIndex((entry) => entry.name === "round3-readable")];
	assert.equal(result.status, 0, result.output.slice(-4000));
	const dist = join(WORK, "round3-readable", "dist");
	const html = readFileSync(join(dist, "learn/fixture-c-guide/index.html"), "utf8");
	const document = parseHtml(html);
	const prose = findAll(document, (element) => element.attrs.class?.includes("prose-body"))[0];
	const links = findAll(prose, byName("a")).map((element) => [normalizedText(element).replace(/\s+/g, " "), element.attrs.href]);
	assert.deepEqual(links.slice(0, 1), [["mark price", "/glossary/fixture-c-term/"]], "the mention after the span is the first one");
	assert.equal(links.filter(([, href]) => href === "/glossary/fixture-c-term/").length, 1);
	assert.match(html, /precedes the <a href="\/glossary\/fixture-c-term\/">mark price<\/a>\./);
	assert.match(html, /The <a href="\/learn\/fixture-c-other\/#funding">funding <em>rate<\/em><\/a> is a different payment/, "the emphasis is wrapped");
	for (const file of C_PAGES(dist)) assert.deepEqual(duplicateIds(readFileSync(join(dist, file), "utf8")), [], file);
});

test("every fixture build writes its release files to its own temporary directory, not to .release/", () => {
	assert.ok(BUILD_ENVIRONMENTS.size >= 2 + BROKEN.length + VARIANTS.length, [...BUILD_ENVIRONMENTS.keys()].join(", "));
	const directories = new Set();
	for (const [name, env] of BUILD_ENVIRONMENTS) {
		assert.equal(env.WEBSITE_RELEASE_DIR, join(WORK, name, "release"), name);
		directories.add(env.WEBSITE_RELEASE_DIR);
	}
	assert.equal(directories.size, BUILD_ENVIRONMENTS.size, "one directory per build");
});

test("a %7B%7B address and a first mention written with &nbsp; build, and that mention is linked", () => {
	const result = variants[VARIANTS.findIndex((entry) => entry.name === "round2-readable")];
	assert.equal(result.status, 0, result.output.slice(-4000));
	const dist = join(WORK, "round2-readable", "dist");
	const html = readFileSync(join(dist, "learn/fixture-c-guide/index.html"), "utf8");
	const document = parseHtml(html);
	assert.equal(findAll(document, byName("h1")).length, 1);
	assert.deepEqual(duplicateIds(html), []);
	const prose = findAll(document, (element) => element.attrs.class?.includes("prose-body"))[0];
	const links = findAll(prose, byName("a")).map((element) => [normalizedText(element).replace(/\s+/g, " "), element.attrs.href]);
	assert.deepEqual(links.slice(0, 1), [["funding rate", "/learn/fixture-c-other/#funding"]]);
	assert.deepEqual(links.filter(([, href]) => href === "/learn/fixture-c-other/#funding").length, 1, "linked once");
	assert.match(html, /<a href="\/learn\/fixture-c-other\/#funding">funding(?:&nbsp;|\u00a0)<em>rate<\/em><\/a> is a different payment/, "the first mention");
	assert.ok(links.some(([, href]) => href === "/blog/?q=%7B%7B"), "the %7B%7B address is kept");
	for (const file of C_PAGES(dist)) assert.deepEqual(duplicateIds(readFileSync(join(dist, file), "utf8")), [], file);
});

// The rendering acceptance test (2026-12-19): every article and term page of C in a real browser at three phone widths,
// a tablet and a desktop width, in Chromium and, where Playwright's WebKit is installed (CI installs it), in WebKit. The
// Chinese fixture-c-guide holds the cases of the 2026-12-18 audit: a four-column table of long Chinese cells, a key
// point in **bold**, a body image and an H3 whose text has a value token. Fixture images are not copied into the build;
// the fixtures' public/ serves them. The Chinese, Japanese and Korean pages are also held to their typography by the
// computed style, in either engine: greedy line breaking (WebKit's `pretty` is what broke Chinese paragraphs early,
// and only a style check catches it in Chromium), a line height of at least 1.7, and no capitals or letter spacing in
// the meta lines, title and section headings.
const FIXTURE_PUBLIC = join(FIXTURES, "public");
const RENDERING_WIDTHS = [320, 375, 412, 768, 1280];
const CJK = /^(?:zh-Hans|zh-Hant|ja|ko)$/;

/** What one page shows at one width, measured in the browser. */
function measureRendering() {
	const root = document.documentElement;
	const body = document.querySelector(".learn-body");
	const px = (element, property) => Number.parseFloat(getComputedStyle(element)[property]);
	const cells = [...document.querySelectorAll(".learn-body :is(th, td)")];
	// Small print, checked on its own below: a paragraph that is one *…* run, under an image or at the end.
	const smallPrint = [...document.querySelectorAll(".learn-body p:has(> img:only-child) + p:has(> em:only-child), .learn-body > p:last-child:has(> em:only-child)")];
	const copy = [...document.querySelectorAll(".learn-body :is(p, li)")].filter((element) => !smallPrint.includes(element));
	const keyPoints = document.querySelector("[data-key-points]");
	const title = document.querySelector(".learn-title");
	/** The lines a run of text takes, by the tops of its client rects. */
	const lines = (element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
	};
	const balanced = (element) => {
		const style = getComputedStyle(element);
		return `${style.textWrapStyle ?? ""} ${style.textWrap ?? ""}`.includes("balance");
	};
	const spacing = (element) => {
		const value = getComputedStyle(element).letterSpacing;
		return value === "normal" ? 0 : Number.parseFloat(value);
	};
	return {
		overflow: root.scrollWidth - root.clientWidth,
		hasBody: body !== null,
		lang: document.querySelector(".learn-page")?.closest("[lang]")?.getAttribute("lang") ?? null,
		bodyFontSizes: copy.map((element) => px(element, "fontSize")),
		lineHeightRatios: copy.map((element) => px(element, "lineHeight") / px(element, "fontSize")),
		prettyWrapped: copy.filter((element) => {
			const style = getComputedStyle(element);
			return `${style.textWrapStyle ?? ""} ${style.textWrap ?? ""}`.includes("pretty");
		}).length,
		meta: [...document.querySelectorAll(".learn-meta")].map((element) => ({ transform: getComputedStyle(element).textTransform, spacing: spacing(element) })),
		headingSpacings: [...document.querySelectorAll(".learn-title, .learn-related-title, .learn-body h2")].map(spacing),
		titleRuns: title === null ? [] : [...title.children].map((run) => ({ text: run.textContent, lines: lines(run) })),
		// The text between the <wbr>s of each section heading that has any: from one full-width mark to the next.
		headingRuns: [...document.querySelectorAll(".learn-body :is(h2, h3):has(wbr)")].map((heading) =>
			[...heading.childNodes].filter((node) => node.nodeName !== "WBR").map((run) => ({ text: run.textContent, lines: lines(run) })),
		),
		unbalanced: [...cells, ...document.querySelectorAll('[aria-labelledby="related"] li')].filter((element) => !balanced(element)).length,
		keyPointsGap: keyPoints === null ? null : keyPoints.querySelector("ul").getBoundingClientRect().top - keyPoints.querySelector("h2").getBoundingClientRect().bottom,
		italics: [...document.querySelectorAll(".learn-body em")].filter((element) => getComputedStyle(element).fontStyle !== "normal").length,
		smallPrint: smallPrint.map((element) => ({ text: element.textContent, size: px(element, "fontSize"), muted: getComputedStyle(element).color !== getComputedStyle(body).color })),
		tables: [...document.querySelectorAll("main table")].map((table) => {
			const scroller = table.closest(".table-scroll");
			return {
				columns: table.querySelector("tr")?.children.length ?? 0,
				inScroller: scroller !== null && scroller.getAttribute("tabindex") === "0" && getComputedStyle(scroller).overflowX === "auto",
				scrollerFits: scroller === null || scroller.getBoundingClientRect().right <= root.clientWidth + 0.5,
				scrolls: scroller !== null && scroller.scrollWidth > scroller.clientWidth,
				hint: scroller !== null && getComputedStyle(scroller).backgroundAttachment.includes("local"),
			};
		}),
		unpaddedCells: cells.filter((cell) => ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].some((side) => !(px(cell, side) > 0))).length,
		narrowestFirstCell: cells.length === 0 ? null : Math.min(...cells.filter((cell) => cell.cellIndex === 0).map((cell) => cell.getBoundingClientRect().width)),
		narrowestCell: cells.length === 0 ? null : Math.min(...cells.map((cell) => cell.getBoundingClientRect().width)),
		cellFontSize: cells.length === 0 ? null : px(cells[0], "fontSize"),
		literalBold: document.body.innerText.includes("**"),
		strongKeyPoints: document.querySelectorAll("[data-key-points] li strong").length,
		images: [...document.querySelectorAll("main img")].map((image) => ({
			src: image.getAttribute("src"),
			width: image.getAttribute("width"),
			height: image.getAttribute("height"),
			loading: image.getAttribute("loading"),
			decoding: image.getAttribute("decoding"),
			shown: image.getBoundingClientRect().height,
		})),
		headingIds: [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)[id]")].map((heading) => heading.id),
	};
}

async function renderingPass(engine) {
	const pages = CONTENT_PAGES().map((file) => `/${file.replace(/index\.html$/, "")}`);
	assert.ok(pages.length >= 10, `C's article and term pages: ${pages.join(", ")}`);
	assert.ok(pages.includes("/zh-hans/learn/fixture-c-guide/"), "the Chinese guide with the audit's cases is one of them");
	const browser = await launch({}, engine);
	let checked = 0;
	try {
		for (const width of RENDERING_WIDTHS) {
			for (const path of pages) {
				const where = `${engine} ${width}px ${path}`;
				const { context, page } = await openPage(browser, path, { distDir: DIST, viewport: { width, height: 800 } });
				await context.route(/\/learn-images\//, (route) => {
					const file = join(FIXTURE_PUBLIC, new URL(route.request().url()).pathname);
					if (!file.startsWith(FIXTURE_PUBLIC) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
					return route.fulfill({ status: 200, contentType: "image/png", body: readFileSync(file) });
				});
				try {
					await page.goto(ORIGIN + path);
					const seen = await page.evaluate(measureRendering);
					assert.ok(seen.hasBody, `${where}: the page has the article body`);
					assert.ok(seen.overflow <= 0, `${where}: the page scrolls sideways by ${seen.overflow}px`);
					assert.ok(seen.bodyFontSizes.length > 0 && seen.bodyFontSizes.every((size) => size >= 16), `${where}: body text sizes ${seen.bodyFontSizes.join(", ")}`);
					for (const table of seen.tables) {
						assert.ok(table.inScroller, `${where}: a table outside a focusable scroll container`);
						assert.ok(table.scrollerFits, `${where}: a table's scroll container is wider than the page`);
					}
					assert.ok(seen.keyPointsGap === null || seen.keyPointsGap >= 8, `${where}: the key points start ${seen.keyPointsGap}px under their heading`);
					assert.equal(seen.unpaddedCells, 0, `${where}: table cells without padding`);
					assert.ok(seen.tables.every((table) => table.hint), `${where}: a table's scroll container has no edge shade`);
					if (CJK.test(seen.lang ?? "")) {
						assert.equal(seen.prettyWrapped, 0, `${where}: Chinese, Japanese or Korean copy under text-wrap pretty`);
						assert.ok(seen.lineHeightRatios.every((ratio) => ratio >= 1.7), `${where}: line heights ${seen.lineHeightRatios.map((ratio) => ratio.toFixed(2)).join(", ")}`);
						assert.ok(seen.meta.length > 0 && seen.meta.every((meta) => meta.transform === "none" && meta.spacing === 0), `${where}: meta lines ${JSON.stringify(seen.meta)}`);
						assert.ok(seen.headingSpacings.every((value) => value === 0), `${where}: title and section headings tracked ${seen.headingSpacings.join(", ")}`);
						assert.equal(seen.italics, 0, `${where}: Chinese, Japanese or Korean copy set in a slanted face`);
					}
					assert.equal(seen.unbalanced, 0, `${where}: table cells or related links whose lines are not balanced`);
					assert.equal(seen.literalBold, false, `${where}: "**" shows as text`);
					for (const image of seen.images) {
						assert.ok(/^\d+$/.test(image.width ?? "") && /^\d+$/.test(image.height ?? ""), `${where}: ${image.src} has no width and height`);
						assert.ok(image.shown > 40, `${where}: ${image.src} is ${image.shown}px tall`);
					}
					assert.deepEqual(seen.headingIds.filter((id) => /value/i.test(id)), [], `${where}: a heading id carries a value token`);
					if (path === "/zh-hans/learn/fixture-c-guide/") {
						// The audit's cases are really on the page, so the checks above are not vacuous.
						assert.equal(seen.lang, "zh-Hans");
						assert.ok(seen.tables.some((table) => table.columns === 4), `${where}: the four-column table`);
						// From 375px the four columns fit the column (5em each under 640px, 6em above) and the table does not scroll; 412px
						// is in the list because a 400px breakpoint once let the table scroll again between 400 and 414px.
						if (width >= 375) assert.ok(seen.tables.every((table) => !table.scrolls), `${where}: the four-column table scrolls`);
						assert.ok(seen.narrowestCell >= 5 * seen.cellFontSize, `${where}: a column squeezed to ${seen.narrowestCell}px`);
						assert.ok(seen.narrowestFirstCell >= 5.5 * seen.cellFontSize, `${where}: the row names squeezed to ${seen.narrowestFirstCell}px`);
						assert.deepEqual(
							seen.smallPrint.map(({ text, size, muted }) => [text.slice(0, 2), size, muted]),
							[["图：", 14, true], ["本文", 14, true]],
							`${where}: the image's caption and the closing note are small print`,
						);
						// The question and the tail of the title are runs of their own; from 375px each is one line, so neither breaks inside
						// a word (`text-wrap-style: balance` does not know Chinese words).
						assert.deepEqual(seen.titleRuns.map((run) => run.text), [`${BRAND_NAME} 怎样显示交易费用？`, "一张表看懂"]);
						if (width >= 375) assert.ok(seen.titleRuns.every((run) => run.lines === 1), `${where}: title runs ${JSON.stringify(seen.titleRuns)}`);
						// The same for a section heading of two questions, in WebKit through its <wbr>.
						assert.deepEqual(
							seen.headingRuns,
							[[{ text: "标记价格是什么？", lines: 1 }, { text: "它和成交价为什么不一样？", lines: 1 }]],
							`${where}: the runs of the section heading with a mark in the middle`,
						);
						assert.ok(seen.strongKeyPoints >= 1, `${where}: a key point in bold`);
						assert.deepEqual(
							seen.images.map(({ src, width, height, loading, decoding }) => [src, width, height, loading, decoding]),
							[["/learn-images/fixture-c-fee-breakdown.png", "1440", "900", null, "async"]],
							"the body's first image is not lazy",
						);
						assert.ok(seen.headingIds.includes("哪些地区不能用"), `${where}: the H3 with a value token: ${seen.headingIds.join(", ")}`);
						const image = page.locator(".learn-body img");
						await image.scrollIntoViewIfNeeded();
						await page.waitForFunction(() => {
							const element = document.querySelector(".learn-body img");
							return element.complete && element.naturalWidth > 0;
						});
						assert.ok((await image.boundingBox()).height > 40, `${where}: the loaded image`);
					}
					checked++;
				} finally {
					await context.close();
				}
			}
		}
	} finally {
		await browser.close();
	}
	assert.equal(checked, pages.length * RENDERING_WIDTHS.length, "every page at every width");
}

test("rendering acceptance, Chromium: tables scroll in their container, 16px body, CJK typography, bold key points, sized images, token-free ids at 320, 375, 412, 768 and 1280px", async () => {
	await renderingPass("chromium");
});

test("rendering acceptance, WebKit: the same checks where Playwright's WebKit is installed", { skip: engineInstalled("webkit") ? false : "Playwright's WebKit is not installed (pnpm exec playwright install webkit)" }, async () => {
	await renderingPass("webkit");
});

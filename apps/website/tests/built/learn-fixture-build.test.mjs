// C's fixture articles and terms through real builds (wp-c acceptance 1–11): one `astro build` with the fixture
// switch on, whose HTML the structure, token, date, structured-data, term-link and directory checks read; one plan
// with the fixtures (built the way scripts/publication-plan.mjs builds it) for the statuses and reasons; and one build per broken copy of the fixtures, each of which must
// fail and name the file. Every build has its own output directory and content cache, so dist/ is not touched.
// These builds run in test:dist, one at a time: concurrent Astro builds of one project share .astro/ (the content
// asset modules), and test (tests/*.test.mjs) already builds for the plan tests in parallel files.
// The checks of <html lang>, alternates, localized header and footer and the terminal link's `lang` parameter belong
// to work package B's second step and are added after the merge.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import brand from "../../../../brand/brand.json" with { type: "json" };
import { BRAND_NAME, SITE_URL } from "../../src/config/brand.ts";
import { RISK_SENTENCE } from "../../src/config/copy.ts";
import { formatValue } from "../../src/lib/values/format.ts";
import { readValue } from "../../src/lib/values/registry.ts";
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
	const env = { ...process.env };
	for (const name of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE", "WEBSITE_FIXTURE_CONTENT"]) delete env[name];
	return { ...env, ASTRO_TELEMETRY_DISABLED: "1", ...extra };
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

function build(name, extra, args = []) {
	return run([RUNNER, join(WORK, name, "dist"), join(WORK, name, "cache"), ...args], environment({ WEBSITE_FIXTURES: "1", ...extra }));
}

/** A copy of the fixtures with one file changed; the build reads it through WEBSITE_FIXTURE_CONTENT. */
function brokenCopy(name, file, change) {
	const root = join(COPIES, name);
	cpSync(FIXTURES, root, { recursive: true });
	const path = join(root, file);
	writeFileSync(path, change(readFileSync(path, "utf8")));
	return root;
}

const BROKEN = [
	{
		name: "h1-in-body",
		file: "learn/fixture-c-guide/en.md",
		change: (text) => text.replace("## What the rate is", "# A second title\n\n## What the rate is"),
		expect: /fixture-c-guide\/en\.md: line \d+: an H1 in the body/,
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
		file: "market-qa/fixture-c-alpha/en.json",
		change: (text) => text.replace('"claims": []', '"claims": ["C-unknown"]'),
		expect: /fixture-c-alpha\/en[\s\S]*feature claim "C-unknown" is not in src\/config\/feature-claims\.ts/,
	},
	{
		name: "translation-anchors",
		file: "learn/fixture-c-guide/ja.md",
		change: (text) => text.replace("{#added-later}", "{#renamed}"),
		expect: /fixture-c-guide\/ja\.md: anchors \[[^\]]*renamed[^\]]*\] differ from the English file's/,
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
const [good, plan, ...broken] = await limited(
	[
		() => build("good", {}),
		() => build("plan", {}, ["--plan", planFile]),
		...BROKEN.map((entry) => () => build(entry.name, { WEBSITE_FIXTURE_CONTENT: brokenCopy(entry.name, entry.file, entry.change) })),
	],
	1,
);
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

const PAGE_FILES = (prefixes) => listHtml(DIST).filter((file) => prefixes.some((prefix) => file.startsWith(prefix)));
const CONTENT_PAGES = () =>
	listHtml(DIST).filter((file) => /(?:^|\/)(?:learn|glossary)\/fixture-c-[a-z0-9-]+\/index\.html$/.test(file));

test("the fixture build succeeds", () => {
	assert.equal(good.status, 0, good.output.slice(-4000));
});

test("exactly the eligible fixture pages and directories are built, per language", () => {
	const built = listHtml(DIST).filter((file) => /(?:^|\/)(?:learn|glossary)\//.test(file) && !file.startsWith("fixture-"));
	assert.deepEqual(built, [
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
		for (const group of findAll(document, hasAttr("data-cta-group"))) {
			const links = findAll(group, (element) => element.name === "a" && /[?&]utm_source=website(?:&|$)/.test(element.attrs.href ?? ""));
			assert.equal(links.length, 1, `${file}: the trade block links into the terminal once`);
			assert.ok(normalizedText(group).length > normalizedText(links[0]).length, `${file}: the trade block has its risk sentence`);
		}
	}
	const english = page("learn/fixture-c-guide/index.html");
	const group = findAll(english.document, hasAttr("data-cta-group"))[0];
	assert.ok(normalizedText(group).includes(RISK_SENTENCE), "the English trade block carries the risk sentence");
	assert.ok(closest(group, byName("section")) || group.name === "section");
	assert.match(english.html, /The rate is a share of the order value\./, "the body is in the HTML, no script needed");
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
	for (const file of PAGE_FILES(["learn/fixture-c", "ja/learn/fixture-c", "de/learn/", "zh-hans/learn/", "ko/learn/"]).filter((file) => !file.endsWith("learn/index.html"))) {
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
	assert.deepEqual(links("learn/fixture-c-guide/index.html"), [
		["funding rate", "/learn/fixture-c-other/#funding"],
		["mark price", "/glossary/fixture-c-term/"],
	]);
	assert.deepEqual(links("ja/learn/fixture-c-guide/index.html"), [
		["資金調達率", "/ja/learn/fixture-c-other/#funding"],
		["マーク価格", "/ja/glossary/fixture-c-term/"],
	]);
	assert.deepEqual(links("zh-hans/learn/fixture-c-guide/index.html"), [], "the zh-Hans term is withdrawn and the pointer's article has no zh-Hans page");
	assert.deepEqual(links("glossary/fixture-c-term/index.html"), [], "a term page does not link to itself");
});

test("directory pages list what is generated in their language, with CollectionPage and ItemList", () => {
	const items = (file) =>
		findAll(page(file).document, hasAttr("data-catalog-item")).map((element) => findAll(element, byName("a"))[0].attrs.href);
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
	assert.equal(existsSync(join(DIST, "zh-hans/glossary/index.html")), false, "no zh-Hans term is generated");
	assert.equal(existsSync(join(DIST, "es/learn/index.html")), false, "the only Spanish article lost its English source");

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
	assert.deepEqual(status("learn", "es"), ["suppressed", "no-children"]);
	assert.deepEqual(status("glossary", "zh-Hans"), ["suppressed", "no-children"]);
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
		assert.match(result.output, entry.expect);
	});
}

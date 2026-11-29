// Codex's last review of 53a62b6b..cf541ba0 (round 3 of work package C), one test per finding, and the merge seams
// that are C's: each fails on cf541ba0 (checked on a copy of that head; the record in
// docs/work-memory/sessions/2026-11-29-website-learn-glossary.md says how).

import assert from "node:assert/strict";
import test from "node:test";
import { tokenizeHtml, visibleText } from "../src/lib/learn/html.ts";
import { analyzeMarkdown, checkRenderedHtml, transformHtml } from "../src/lib/learn/markdown.ts";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { CONTENT_PROVIDERS, catalogPages, contentPages } from "../src/lib/learn/route-pages.ts";
import { factsSchema, learnSchema } from "../src/lib/learn/schema.ts";
import { templateIds } from "../src/lib/learn/template-ids.ts";
import { linkFirstMentions } from "../src/lib/learn/terms.ts";
import { canonicalDecimal } from "../src/lib/values/fingerprint.ts";
import { formatValue } from "../src/lib/values/format.ts";
import { readValue } from "../src/lib/values/registry.ts";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const SNAPSHOT = { schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }] };
const VALUES = { snapshot: SNAPSHOT };
const NOW = new Date("2026-12-01T12:00:00Z");

function learnEntry(body, html, overrides = {}) {
	const data = learnSchema.parse({
		id: "guide",
		locale: "en",
		title: "Guide",
		description: "A description.",
		keyPoints: ["One.", "Two.", "Three."],
		revision: 1,
		rules: [],
		claims: [],
		answers: [{ group: "guide.funding", anchor: "funding" }],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
	return { id: "guide/en", filePath: "src/content/learn/guide/en.md", data, body, rendered: { html } };
}

const FACTS = {
	id: "learn/guide",
	filePath: "src/content/facts/learn/guide.json",
	data: factsSchema.parse({
		key: "learn/guide",
		revision: 1,
		criticalChangedInRevision: 1,
		facts: [{ id: "F1", critical: true, checkedOn: "2026-01-01", validUntil: "2099-12-31", anchors: [], dependsOn: [] }],
	}),
};

function report(entry) {
	return buildContentReport({ learn: [entry], glossary: [], facts: [FACTS], pointers: [], values: VALUES, now: NOW, scope: "real", templateIds: TEMPLATE_IDS });
}

function problemsOf(entry) {
	try {
		report(entry);
		return [];
	} catch (error) {
		if (!(error instanceof ContentError)) throw error;
		return error.message.split("\n- ").slice(1);
	}
}

const SOURCE = "Lead paragraph.\n\n## Funding {#funding}\n\nFunding settles hourly.\n\n## Where {#where}\n\nIn the header.\n";
const HTML = '<p>Lead paragraph.</p>\n<h2 id="funding-funding">Funding {#funding}</h2>\n<p>Funding settles hourly.</p>\n<h2 id="where-where">Where {#where}</h2>\n<p>In the header.</p>';

test("round 3 #1: an id repeated only once tokens have their values fails, in the final HTML", () => {
	const taker = formatValue("fee.taker.base", readValue("fee.taker.base", VALUES), "en");
	assert.equal(taker, "0.045%", "the review's value");
	const source = SOURCE.replace("Funding settles hourly.", 'Funding settles hourly.\n\n<div id="{{value:fee.taker.base}}">A</div>\n\n<div id="0.045%">B</div>');
	const html = HTML.replace("<p>Funding settles hourly.</p>", '<p>Funding settles hourly.</p>\n<div id="{{value:fee.taker.base}}">A</div>\n<div id="0.045%">B</div>');
	const problems = problemsOf(learnEntry(source, html));
	assert.ok(problems.some((problem) => /guide\/en\.md: id "0\.045%" is used twice on the page/.test(problem)), problems.join("\n"));
	// Two different values stay two ids.
	const other = html.replace('<div id="0.045%">', '<div id="0.05%">');
	assert.deepEqual(problemsOf(learnEntry(source, other)), []);
});

test("round 3 #2: text inside hidden elements is not visible text, so a hidden answer has no content", () => {
	const hidden = [
		"<div hidden>Funding settles hourly.</div>",
		'<div hidden="until-found">Funding settles hourly.</div>',
		'<p aria-hidden="true">Funding settles hourly.</p>',
		'<p><span style="display:none">Funding settles hourly.</span></p>',
		'<p style="visibility: hidden">Funding settles hourly.</p>',
		`<p style="visibility:${["col", "lapse"].join("")}">Funding settles hourly.</p>`, // spelled in parts: Tailwind reads this file
		'<p style="opacity:0">Funding settles hourly.</p>',
		'<p style="color: red; opacity: 0.0 !important">Funding settles hourly.</p>',
		'<p style="OPACITY: 0%">Funding settles hourly.</p>',
		'<p style="display:&#110;one">Funding settles hourly.</p>',
		"<details><p>Funding settles hourly.</p></details>",
		"<details><summary></summary><p>Funding settles hourly.</p></details>",
		"<dialog>Funding settles hourly.</dialog>",
		"<template><p>Funding settles hourly.</p></template>",
		"<noscript><p>Funding settles hourly.</p></noscript>",
		'<p class="note sr-only">Funding settles hourly.</p>',
		'<p style="opacity:-1">Funding settles hourly.</p>',
		'<div hidden style="display:none">Funding settles hourly.</div>',
		'<details><summary></summary><summary>Funding settles hourly.</summary></details>',
		'<div style="visibility:hidden"><p>Funding <span>settles</span> hourly.</p></div>',
		'<div hidden><details open><summary>Funding</summary></details></div>',
	];
	for (const block of hidden) {
		const html = HTML.replace("<p>Funding settles hourly.</p>", block);
		const filled = [...checkRenderedHtml(html, analyzeMarkdown(SOURCE)).filledSections];
		assert.deepEqual(filled, ["where"], block);
		const problems = problemsOf(learnEntry(SOURCE, html));
		assert.ok(problems.some((problem) => /answers: section "funding" \(guide\.funding\) has no content/.test(problem)), `${block}\n${problems.join("\n")}`);
	}
	const shown = [
		"<details><summary>Funding</summary><p>hidden detail</p></details>",
		"<details open><p>Funding settles hourly.</p></details>",
		"<dialog open>Funding settles hourly.</dialog>",
		'<p aria-hidden="false">Funding settles hourly.</p>',
		'<p style="display:none; display:block">Funding settles hourly.</p>',
		'<p style="opacity:0.5">Funding settles hourly.</p>',
		'<p title="hidden">Funding settles hourly.</p>',
		"<div><span hidden>x</span>Funding settles hourly.</div>",
		'<div hidden style="display:block">Funding settles hourly.</div>',
		'<div style="visibility:hidden"><p style="visibility:visible">Funding settles hourly.</p></div>',
		'<p class="sr-onlyish">Funding settles hourly.</p>',
	];
	for (const block of shown) {
		const html = HTML.replace("<p>Funding settles hourly.</p>", block);
		assert.deepEqual([...checkRenderedHtml(html, analyzeMarkdown(SOURCE)).filledSections], ["funding", "where"], block);
	}
});

test("round 3 #2: a first paragraph with no visible text fails", () => {
	for (const lead of ["&shy;", "­​", "&nbsp;", '<span hidden>Lead paragraph.</span>', '<span style="display:none">Lead.</span>&#8203;']) {
		const html = HTML.replace("<p>Lead paragraph.</p>", `<p>${lead}</p>`);
		const problems = problemsOf(learnEntry(SOURCE.replace("Lead paragraph.", lead), html));
		assert.ok(problems.some((problem) => /guide\/en\.md: the first paragraph has no visible text/.test(problem)), `${lead}\n${problems.join("\n")}`);
	}
	assert.deepEqual(problemsOf(learnEntry(SOURCE, HTML)), []);
});

test("visible text: the definition shared with work package F (scripts/content-rules/visible.mjs on its branch)", () => {
	assert.equal(visibleText("<p>A<!-- B -->C &amp; <span hidden>D</span>E&shy;F​ G</p>"), "AC&EFG");
	assert.equal(visibleText('<div aria-hidden="TRUE">x</div><div style="display : none ;">y</div>z'), "z");
	assert.equal(visibleText("<details><summary>Q</summary>A</details>"), "Q");
	assert.equal(visibleText("<details open><summary>Q</summary>A</details>"), "QA");
	assert.equal(visibleText("<dialog>a</dialog><dialog open>b</dialog>"), "b");
	assert.equal(visibleText('<p title="> x">y</p>'), "y", "a > in a quoted attribute does not end the tag");
	assert.equal(visibleText("<script>x</script><style>y</style>z"), "z");
	assert.equal(visibleText("a<br>b<img alt=c>d"), "abd");
	assert.equal(visibleText("1 < 2"), "1<2", "a < that starts no tag is text");
});

test("round 3 #3: term links go into text nodes only, never into an attribute", () => {
	const terms = [{ names: ["mark price"], href: "/glossary/mark-price/" }];
	assert.equal(
		linkFirstMentions('<p><span title="Compare > mark price">label</span> precedes the mark price.</p>', terms, "en"),
		'<p><span title="Compare > mark price">label</span> precedes the <a href="/glossary/mark-price/">mark price</a>.</p>',
	);
	assert.equal(
		linkFirstMentions("<p><img alt='the mark price'> <abbr title=\"mark price\">MP</abbr> is the mark price.</p>", terms, "en"),
		'<p><img alt=\'the mark price\'> <abbr title="mark price">MP</abbr> is the <a href="/glossary/mark-price/">mark price</a>.</p>',
	);
	const parts = tokenizeHtml(linkFirstMentions('<p><span title="a > mark price < b" data-x=\'mark price\'>x</span> mark price</p>', terms, "en"));
	assert.deepEqual(
		parts.filter((part) => part.kind === "tag" && !part.closing).map((part) => [part.name, part.attributes]),
		[
			["p", []],
			["span", [{ name: "title", value: "a > mark price < b" }, { name: "data-x", value: "mark price" }]],
			["a", [{ name: "href", value: "/glossary/mark-price/" }]],
		],
	);
	// Tokens in an attribute that holds a `>` get the attribute's escaped text, not running-text HTML.
	const body = transformHtml('<p><span title="a > {{value:x.y}}">r</span> {{value:x.y}}</p>', () => ({ text: "1 < 2", html: '<bdi dir="ltr">1 &lt; 2</bdi>' }));
	assert.equal(body.lead, '<span title="a > 1 &lt; 2">r</span> <bdi dir="ltr">1 &lt; 2</bdi>');
});

test("round 3 #4: a comment inside the emphasis and an alias with a soft hyphen still link the first mention", () => {
	const funding = [{ names: ["funding rate"], href: "/learn/x/#funding" }];
	assert.equal(
		linkFirstMentions("<p>The funding <em>rate<!-- editorial --></em> is here. The funding rate follows.</p>", funding, "en"),
		'<p>The <a href="/learn/x/#funding">funding <em>rate<!-- editorial --></em></a> is here. The funding rate follows.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>The <em><!-- a --><strong>funding</strong> rate</em> is here.</p>", funding, "en"),
		'<p>The <em><!-- a --><a href="/learn/x/#funding"><strong>funding</strong> rate</a></em> is here.</p>',
	);
	const mark = [{ names: ["mark price", "marking­ price"], href: "/glossary/mark-price/" }];
	assert.equal(
		linkFirstMentions("<p>The marking­ price moves first. The mark price follows.</p>", mark, "en"),
		'<p>The <a href="/glossary/mark-price/">marking­ price</a> moves first. The mark price follows.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>The marking price moves first. The mark price follows.</p>", mark, "en"),
		'<p>The <a href="/glossary/mark-price/">marking price</a> moves first. The mark price follows.</p>',
		"the alias without its soft hyphen",
	);
	assert.equal(
		linkFirstMentions("<p><span hidden>mark price</span> The mark price.</p>", mark, "en"),
		'<p><span hidden>mark price</span> The <a href="/glossary/mark-price/">mark price</a>.</p>',
		"a hidden mention is not the first one a reader sees",
	);
	assert.equal(linkFirstMentions("<p>a­ b</p>", [{ names: ["­", " "], href: "/x/" }], "en"), "<p>a­ b</p>", "a name with nothing visible");
});

test("round 3 minor #1: an H2 inside an HTML block fails; a comment before the first paragraph is not a block", () => {
	const source = "Lead.\n\n## Funding {#funding}\n\nText.\n\n<div>\n\n## Nested in HTML {#inside-html}\n\n</div>\n";
	const html = '<p>Lead.</p>\n<h2 id="funding-funding">Funding {#funding}</h2>\n<p>Text.</p>\n<div>\n<h2 id="nested-in-html-inside-html">Nested in HTML {#inside-html}</h2>\n</div>';
	assert.deepEqual(analyzeMarkdown(source).problems, []);
	assert.match(checkRenderedHtml(html, analyzeMarkdown(source)).problems.join("\n"), /an H2 inside an HTML block \(<div>\) in the rendered body \("Nested in HTML"\)/);

	for (const comment of ["<!-- Editorial note. -->", "<!--\nEditorial note\nover lines.\n-->"]) {
		const withComment = `${comment}\n\n${SOURCE}`;
		assert.deepEqual(analyzeMarkdown(withComment).problems, [], comment);
		const rendered = `${comment}\n${HTML}`;
		assert.deepEqual(checkRenderedHtml(rendered, analyzeMarkdown(withComment)).problems, [], comment);
		assert.equal(transformHtml(rendered, () => ({ text: "", html: "" })).lead, "Lead paragraph.");
		assert.deepEqual(problemsOf(learnEntry(withComment, rendered)), [], comment);
	}
	assert.match(analyzeMarkdown("<!-- note --> Lead.\n").problems.join("\n"), /must start with its first paragraph/, "text after a comment on its line is an HTML block");
});

test("round 3 minor #2: the template scan ignores comments and reads or rejects attribute spreads", () => {
	const scan = (source) => templateIds(new Map([["a.astro", source]]), ["a.astro"]);
	assert.deepEqual(scan("<!-- Example: id={kind} -->\n<p>x</p>{/* id={other} */}"), { ids: [], files: ["a.astro"], problems: [] });
	assert.deepEqual(scan('<div {...{ id: "example" }}></div>').ids, ["example"]);
	assert.deepEqual(scan("<div {...{ class: \"x\" }}></div>"), { ids: [], files: ["a.astro"], problems: [] });
	assert.match(scan("<div {...{ id: kind }}></div>").problems.join("\n"), /the id in the attribute spread .* is not a plain literal/);
	assert.match(scan("<div {...attrs}></div>").problems.join("\n"), /the attribute spread \{\.\.\.attrs\} cannot be read/);
	assert.match(scan("<div {...{ [key]: 1 }}></div>").problems.join("\n"), /cannot be read/);
	assert.deepEqual(scan("---\nconst { href, ...rest } = Astro.props;\n---\n<a href={href} {...rest}></a>").problems, [], "the component's own props, passed on");
});

test("merge seam: a facts table takes contract 4.4's numbers, canonical strings only", () => {
	const table = (numbers) =>
		factsSchema.safeParse({
			key: "learn/guide",
			revision: 1,
			criticalChangedInRevision: 1,
			facts: [{ id: "F1", critical: true, checkedOn: "2026-01-01", validUntil: "2099-12-31", anchors: [], dependsOn: [], numbers }],
		});
	assert.equal(table(["1000", "0.045"]).success, true);
	assert.equal(table([]).success, true);
	assert.equal(table(undefined).success, true, "optional: tables written before the field still parse");
	for (const bad of [["1,000"], ["0.0450"], ["1e3"], ["01"], ["-0"], [".5"], ["5."], [1000], ["1000", "1000"], [" 1"]]) {
		assert.equal(table(bad).success, false, JSON.stringify(bad));
	}
	// The pattern accepts exactly what the fingerprint's canonicalDecimal() writes.
	for (const value of ["0", "1", "-2.5", "0.045", "1000", "0.0000001", "10", "1.50", "-0", "1e-7", "007", "0.10"]) {
		const canonical = canonicalDecimal(value);
		assert.equal(table([value]).success, canonical === value, value);
		assert.equal(table([canonical]).success, true, canonical);
	}
});

test("merge seam: the routes build only pages of C's providers", () => {
	assert.deepEqual([...CONTENT_PROVIDERS], ["learn", "learn-fixtures"]);
	const pageOf = (key, type, provider) => ({ key, type, locale: "en", generated: true, ...(provider === undefined ? {} : { provider }) });
	const pages = [
		pageOf("learn/guide", "learn", "learn"),
		pageOf("learn/fixture-c-guide", "learn", "learn-fixtures"),
		pageOf("learn/fixture-partial", "learn", "fixtures"),
		pageOf("learn/legacy", "learn", undefined),
		pageOf("learn", "derived", "learn"),
		pageOf("glossary", "derived", "fixtures"),
	];
	const publication = { generatedPages: () => pages };
	const documents = new Set(["learn/guide|en", "learn/fixture-c-guide|en", "learn/fixture-partial|en", "learn/legacy|en"]);
	assert.deepEqual(
		contentPages(publication, documents, "learn").map((page) => page.key),
		["learn/guide", "learn/fixture-c-guide"],
		"another provider's page is left out even with a file of the same key; so is a page without a provider (integration: every resolved page has one)",
	);
	assert.deepEqual(catalogPages(publication, "learn").map((page) => page.key), ["learn"]);
	assert.deepEqual(catalogPages(publication, "glossary"), []);
});

// The Markdown functions of articles and terms: source checks (no H1, anchored H2s, tokens), the second look at the
// rendered HTML (headings in quotes and lists, repeated ids, empty sections, encoded tokens), the rendered-HTML
// transform (anchors, tokens, lead paragraph) and the first-mention term links.

import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMarkdown, checkFinalIds, checkRenderedHtml, encodedTokens, transformHtml } from "../src/lib/learn/markdown.ts";
import { linkFirstMentions } from "../src/lib/learn/terms.ts";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const GOOD = `First paragraph with {{value:fee.taker.base}}.

## One {#one}

Text.

### Detail

More text.

## Two {#two}

\`\`\`text
## not a heading
# not an H1 either
\`\`\`

## Empty {#empty}

### Only a subheading

## Questions {#faq}

### Why?

Because.
`;

function problems(body) {
	return analyzeMarkdown(body).problems;
}

test("a well-formed body: anchors, filled sections and tokens in order", () => {
	const analysis = analyzeMarkdown(GOOD);
	assert.deepEqual(analysis.problems, []);
	assert.deepEqual(analysis.anchors, ["one", "two", "empty", "faq"]);
	assert.deepEqual([...analysis.filledSections].sort(), ["faq", "one", "two"]);
	assert.deepEqual(analysis.tokens, ["fee.taker.base"]);
	assert.equal(analysis.headings.find((heading) => heading.anchor === "one")?.text, "One");
});

test("an H1 in the body, in either syntax, is a problem", () => {
	assert.match(problems("Lead.\n\n# Title\n")[0], /line 3: an H1 in the body/);
	assert.match(problems("Lead.\n\nTitle\n=====\n")[0], /line 4: an H1 written with an underline/);
	assert.match(problems("Lead.\n\nTitle\n---\n")[0], /an H2 written with an underline/);
	assert.deepEqual(problems("Lead.\n\n---\n\nAfter a rule.\n"), [], "a thematic break after a blank line is fine");
});

test("H2 anchors are required, well-formed, unique and not reserved", () => {
	assert.match(problems("Lead.\n\n## No anchor\n\nx\n")[0], /an H2 without an anchor; write "## No anchor \{#anchor-id\}"/);
	assert.match(problems("Lead.\n\n## Bad {#Bad_Id}\n\nx\n")[0], /anchor "Bad_Id" may use only a-z, 0-9 and -/);
	assert.match(problems("Lead.\n\n## A {#a}\n\nx\n\n## B {#a}\n\ny\n")[0], /anchor "a" is used twice/);
	assert.match(problems("Lead.\n\n## A {#key-points}\n\nx\n")[0], /reserved for the template/);
	assert.match(problems("Lead.\n\n## A {#qa-x}\n\nx\n")[0], /qa- prefix is reserved/);
	assert.match(problems("Lead.\n\n## Q {#faq}\n\nx\n\n## Later {#later}\n\ny\n")[0], /"faq" section is the last H2/);
	assert.deepEqual(problems("Lead.\n\n### Free H3\n\nx\n"), [], "H3s need no anchor");
});

test("the body starts with its first paragraph", () => {
	for (const start of ["## A {#a}", "- item", "1. item", "> quote", "| a | b |", "<div>x</div>", "```", "    code"]) {
		assert.ok(
			problems(`${start}\n\nText.\n\`\`\`\n`).some((problem) => /must start with its first paragraph/.test(problem)),
			start,
		);
	}
	assert.match(problems("")[0], /the body is empty/);
	assert.ok(problems("Lead.\n\n```\nopen fence\n").includes("a code fence is never closed"));
});

test("malformed tokens are problems; well-formed ones are listed", () => {
	const analysis = analyzeMarkdown("Lead {{value:a.b}} and {{ value:a.b }} and {{value:A.B}}.\n");
	assert.deepEqual(analysis.tokens, ["a.b"]);
	assert.equal(analysis.problems.length, 2);
	assert.match(analysis.problems[0], /malformed value token "\{\{ value:a\.b \}\}/);
});

test("transformHtml applies explicit anchors, replaces tokens in text and attributes, and splits the lead", () => {
	const html =
		'<p>Rate {{value:x.y}} now.</p>\n<h2 id="one-one">One <em>two</em> {#one}</h2>\n<p><abbr title="{{value:x.y}}">r</abbr></p>\n<h3 id="auto">Auto</h3>';
	const output = () => ({ text: "1 < 2", html: '<bdi dir="ltr">1 &lt; 2</bdi>' });
	const result = transformHtml(html, output);
	assert.equal(result.lead, 'Rate <bdi dir="ltr">1 &lt; 2</bdi> now.');
	assert.match(result.rest, /<h2 id="one">One <em>two<\/em><\/h2>/);
	assert.match(result.rest, /title="1 &lt; 2"/);
	assert.match(result.rest, /<h3 id="auto">Auto<\/h3>/);
	// URL encoding is not a token (a source token that ended up in an address fails checkRenderedHtml() before this).
	assert.equal(transformHtml('<p><a href="/x/%7B%7Bvalue:x.y%7D%7D">a</a></p>', output).lead, '<a href="/x/%7B%7Bvalue:x.y%7D%7D">a</a>');
	assert.throws(() => transformHtml("<ul><li>x</li></ul>", output), /does not start with a paragraph/);
});

test("term links: first mention only, never in links, headings or code, whole words where words are spaced", () => {
	const terms = [
		{ names: ["mark price", "marking price"], href: "/glossary/mark-price/" },
		{ names: ["funding rate"], href: "/learn/funding/#rate" },
	];
	const html =
		'<h2 id="a">Mark price</h2><p>The <a href="/x/">mark price</a> link stays. Remarkable mark prices are not it. The Mark Price and the mark price.</p><p><code>funding rate</code> then funding rate.</p>';
	const linked = linkFirstMentions(html, terms, "en");
	assert.equal(
		linked,
		'<h2 id="a">Mark price</h2><p>The <a href="/x/">mark price</a> link stays. Remarkable mark prices are not it. The <a href="/glossary/mark-price/">Mark Price</a> and the mark price.</p><p><code>funding rate</code> then <a href="/learn/funding/#rate">funding rate</a>.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>資金調達率は毎時決まり、資金調達率は変わる。</p>", [{ names: ["資金調達率"], href: "/ja/t/" }], "ja"),
		'<p><a href="/ja/t/">資金調達率</a>は毎時決まり、資金調達率は変わる。</p>',
	);
	assert.equal(linkFirstMentions("<p>no terms</p>", [], "en"), "<p>no terms</p>");
});

test("a section with only subheadings and HTML comments is empty in the source reading", () => {
	const body = "Lead.\n\n## Funding {#funding}\n\n### Funding\n\n<!-- Empty answer. -->\n\n## Long {#long}\n\n<!--\nseveral\nlines\n-->\n\n## Real {#real}\n\n<!-- note --> Text after a comment.\n";
	const analysis = analyzeMarkdown(body);
	assert.deepEqual(analysis.problems, []);
	assert.deepEqual([...analysis.filledSections], ["real"]);
});

test("tokens written with character references or backslash escapes are problems in the source", () => {
	assert.deepEqual(encodedTokens("Fee &#123;&#123;value:fee.taker.base&#125;&#125;.", true), ["{{value:fee.taker.base}}"]);
	assert.deepEqual(encodedTokens("Fee &#x7B;&#X7b;value:a.b&#x7d;&#125", false), ["{{value:a.b}}"], "hex, and decimal without ;");
	assert.deepEqual(encodedTokens("Fee &lbrace;&lcub;value:a.b&rcub;&rbrace;", false), ["{{value:a.b}}"]);
	assert.deepEqual(encodedTokens("Fee \\{\\{value:a.b\\}\\}", true), ["{{value:a.b}}"], "Markdown backslash escapes");
	assert.deepEqual(encodedTokens("Fee \\{\\{value:a.b\\}\\}", false), [], "not in HTML");
	assert.deepEqual(encodedTokens("Fee {{value:a.b}} and &#123; alone", true), [], "a single brace is not a token");
	assert.deepEqual(encodedTokens("&#123;&#123; value", true), ["{{ value"], "a malformed one too");
	const analysis = analyzeMarkdown("Lead &#123;&#123;value:fee.taker.base&#125;&#125;.\n");
	assert.deepEqual(analysis.tokens, []);
	assert.match(analysis.problems[0], /value token "\{\{value:fee\.taker\.base\}\}" is written with character references or escapes/);
});

const RENDERED_SOURCE = "Lead {{value:a.b}}.\n\n## Funding {#funding}\n\nText.\n\n## Where {#where}\n\nMore.\n";
const RENDERED_OK =
	'<p>Lead {{value:a.b}}.</p>\n<h2 id="funding-funding">Funding {#funding}</h2>\n<p>Text.</p>\n<h3 id="detail">Detail</h3>\n<h2 id="where-where">Where {#where}</h2>\n<p>More.</p>';

function renderedProblems(html, source = RENDERED_SOURCE) {
	return checkRenderedHtml(html, analyzeMarkdown(source)).problems;
}

function filledOf(html, source = RENDERED_SOURCE) {
	return [...checkRenderedHtml(html, analyzeMarkdown(source)).filledSections];
}

/** Repeated ids of the final HTML: the rendered body through transformHtml(), tokens replaced by `value`. */
function idProblems(html, value = "1") {
	const body = transformHtml(html, () => ({ text: value, html: value }));
	return checkFinalIds(`<p>${body.lead}</p>${body.rest}`, TEMPLATE_IDS);
}

test("the rendered body: a second H1 and an unanchored H2 inside quotes fail; the final HTML: repeated ids fail", () => {
	assert.deepEqual(renderedProblems(RENDERED_OK), []);
	assert.deepEqual(filledOf(RENDERED_OK), ["funding", "where"]);
	const quoted = RENDERED_OK.replace(
		"<h2 id=\"funding-funding\">",
		'<blockquote>\n<h1 id="a-second-h1">A second H1</h1>\n</blockquote>\n<blockquote>\n<h2 id="unanchored-h2">Unanchored H2</h2>\n</blockquote>\n<h2 id="funding-funding">',
	);
	const problems = renderedProblems(quoted);
	assert.ok(problems.some((problem) => /the rendered body: an H1 in the body \("A second H1"\)/.test(problem)), problems.join("\n"));
	assert.ok(problems.some((problem) => /the rendered body: an H2 without an anchor \("Unanchored H2"\)/.test(problem)), problems.join("\n"));
	// The rendered structure decides (structure.ts): an anchored H2 in a quote is an H2 inside a quote, whatever the
	// source reading saw.
	const anchoredInQuote = RENDERED_OK.replace("<h3 id=\"detail\">Detail</h3>", '<blockquote><h2 id="q">Quoted {#quoted}</h2></blockquote>');
	assert.match(renderedProblems(anchoredInQuote).join("\n"), /the rendered body: an H2 inside a quote \("Quoted"\)/);
	const twice = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<h3 id="funding">Funding</h3>');
	assert.match(idProblems(twice).join("\n"), /id "funding" is used twice on the page/);
	const template = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<h3 id="related">Related</h3>');
	assert.match(idProblems(template).join("\n"), /id "related" is used twice on the page/);
	const raw = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', "<div id='where'>x</div>");
	assert.match(idProblems(raw).join("\n"), /id "where" is used twice/);
});

test("the rendered body: a section with only a subheading and a comment is not filled", () => {
	const html = RENDERED_OK.replace("<p>Text.</p>\n<h3 id=\"detail\">Detail</h3>", '<h3 id="sub">Funding detail</h3>\n<!-- Empty answer. -->');
	assert.deepEqual(filledOf(html), ["where"]);
});

test("the rendered body: tokens the source did not list, or written as character references, fail", () => {
	const decoded = RENDERED_OK.replace("<p>Text.</p>", "<p>Text {{value:fee.taker.base}}.</p>");
	assert.match(renderedProblems(decoded).join("\n"), /value tokens of the rendered body differ from the source's \(only rendered: \[fee\.taker\.base\]/);
	const entity = RENDERED_OK.replace("<p>Text.</p>", "<p>Text &#123;&#123;value:fee.taker.base&#125;&#125;.</p>");
	assert.match(renderedProblems(entity).join("\n"), /value token "\{\{value:fee\.taker\.base\}\}" is written with character references/);
	const inLink = RENDERED_OK.replace("<p>Lead {{value:a.b}}.</p>", '<p>Lead <a href="/x/%7B%7Bvalue:a.b%7D%7D">x</a>.</p>');
	assert.match(renderedProblems(inLink).join("\n"), /only in the source: \[a\.b\]/, "a token of the source that ended up in a link address");
});

// Codex review of 53a62b6b..6e22d0c4 (round 2), one test per finding; each fails on 6e22d0c4's markdown.ts / terms.ts.

test("round 2 #1: ids are checked against every id the templates write, as the browser decodes them", () => {
	assert.deepEqual(TEMPLATE_IDS, ["main", "key-points", "related", "trade"], "read from the templates, <main id> included");
	const main = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<h2 id="main-example-main">Main example {#main}</h2>\n<p>x</p>');
	assert.match(idProblems(main).join("\n"), /id "main" is used twice on the page \(the template writes it too/);
	const encoded = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<div id="tra&#100;e">x</div>');
	assert.match(idProblems(encoded).join("\n"), /id "trade" is used twice on the page/);
	const hex = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', "<div id='wh&#x65;re'>x</div>");
	assert.match(idProblems(hex).join("\n"), /id "where" is used twice on the page/, "against a body anchor too");
	const upper = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<div ID="related">x</div>');
	assert.match(idProblems(upper).join("\n"), /id "related" is used twice/, "attribute names are case-insensitive");
});

test("round 2 #2: comments and text are not markup; URL encoding is not a token", () => {
	const commented = RENDERED_OK.replace(
		"<p>Text.</p>",
		'<p>Text.</p>\n<!-- Example markup: <h1>An example heading</h1> -->\n<!-- Example: id="trade" -->\n<p>Write id="trade" and &lt;h1&gt; in text.</p>',
	);
	assert.deepEqual(renderedProblems(commented), []);
	const braces = RENDERED_OK.replace("<p>Text.</p>", '<p><a href="/blog/?q=%7B%7B">Braces as data</a></p>');
	assert.deepEqual(renderedProblems(braces), []);
});

test("round 2 #3: a section whose only text is unseen has no content", () => {
	for (const unseen of ["&shy;", "\u00ad", "&#173;", "&#x200B;", "&ZeroWidthSpace;", "&nbsp;", "&nbsp;&#8203;\u2060", "\ufeff", "&zwj;&lrm;"]) {
		const html = RENDERED_OK.replace("<p>Text.</p>", `<p>${unseen}</p>`);
		assert.deepEqual(filledOf(html), ["where"], JSON.stringify(unseen));
	}
	assert.deepEqual(filledOf(RENDERED_OK.replace("<p>Text.</p>", "<p>&amp;</p>")), ["funding", "where"], "a visible character is content");
});

test("round 2 #5: a mention is found in the text the reader sees, across references and comments", () => {
	const terms = [{ names: ["funding rate"], href: "/learn/x/#funding" }];
	assert.equal(
		linkFirstMentions("<p>The funding&nbsp;<em>rate</em> is here. The funding rate follows.</p>", terms, "en"),
		'<p>The <a href="/learn/x/#funding">funding&nbsp;<em>rate</em></a> is here. The funding rate follows.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>The funding<!-- note --> <em>rate</em> is here. The funding rate follows.</p>", terms, "en"),
		'<p>The <a href="/learn/x/#funding">funding<!-- note --> <em>rate</em></a> is here. The funding rate follows.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>The fund&shy;ing\nrate is here. The funding rate follows.</p>", terms, "en"),
		'<p>The <a href="/learn/x/#funding">fund&shy;ing\nrate</a> is here. The funding rate follows.</p>',
		"a soft hyphen and a line break",
	);
	assert.equal(
		linkFirstMentions("<p>The funding&nbsp;<em>rate is</em> here. The funding rate follows.</p>", terms, "en"),
		"<p>The funding&nbsp;<em>rate is</em> here. The funding rate follows.</p>",
		"the first readable mention cannot be wrapped: no link on the page",
	);
	assert.equal(
		linkFirstMentions("<p>S&amp;P is it. S&amp;P again.</p>", [{ names: ["S&P"], href: "/g/sp/" }], "en"),
		'<p><a href="/g/sp/">S&amp;P</a> is it. S&amp;P again.</p>',
	);
	assert.equal(
		linkFirstMentions("<p><!-- funding rate --> The funding rate.</p>", terms, "en"),
		'<p><!-- funding rate --> The <a href="/learn/x/#funding">funding rate</a>.</p>',
		"a comment is not a mention",
	);
});

test("round 2 #6: an H2 inside a list or quote fails, even with an anchor the source reading also saw", () => {
	const source = "Lead {{value:a.b}}.\n\n## Funding {#funding}\n\n- List item\n\n  ## Nested {#nested}\n\n## Where {#where}\n\nMore.\n";
	const listed = RENDERED_OK.replace(
		"<p>Text.</p>\n<h3 id=\"detail\">Detail</h3>",
		'<ul>\n<li>\n<p>List item</p>\n<h2 id="nested-nested">Nested {#nested}</h2>\n</li>\n</ul>',
	);
	assert.deepEqual(analyzeMarkdown(source).anchors, ["funding", "nested", "where"]);
	assert.match(renderedProblems(listed, source).join("\n"), /the rendered body: an H2 inside a list \("Nested"\)/);
	const quoted = listed.replace("<ul>\n<li>", "<blockquote>").replace("</li>\n</ul>", "</blockquote>");
	assert.match(renderedProblems(quoted, source).join("\n"), /the rendered body: an H2 inside a quote/);
	assert.deepEqual(renderedProblems(RENDERED_OK.replace("<p>Text.</p>", "<ul><li>x</li></ul>")), [], "after the list closes, H2s are fine");
});

test("round 2 #7: a value token in an HTML comment fails", () => {
	const source = `${RENDERED_SOURCE}\n<!-- {{value:fee.taker.base}} -->\n`;
	const html = `${RENDERED_OK}\n<!-- {{value:fee.taker.base}} -->`;
	const problems = renderedProblems(html, source);
	assert.match(problems.join("\n"), /a value token in an HTML comment/);
	assert.ok(!problems.some((problem) => /differ from the source's/.test(problem)), problems.join("\n"));
	assert.match(renderedProblems(`${RENDERED_OK}\n<!-- &#123;&#123;value:a.b&#125;&#125; -->`).join("\n"), /a value token in an HTML comment/);
	assert.deepEqual(renderedProblems(`${RENDERED_OK}\n<!-- a note -->`), []);
});

test("term links: a first mention across inline formatting is linked as a whole, or the term is not linked at all", () => {
	const terms = [{ names: ["funding rate"], href: "/learn/x/#funding" }];
	assert.equal(
		linkFirstMentions("<p>The funding <em>rate</em> is here. The funding rate follows.</p>", terms, "en"),
		'<p>The <a href="/learn/x/#funding">funding <em>rate</em></a> is here. The funding rate follows.</p>',
	);
	assert.equal(
		linkFirstMentions("<p><strong><em>Funding</em> rate</strong> first, funding rate later.</p>", terms, "en"),
		'<p><strong><a href="/learn/x/#funding"><em>Funding</em> rate</a></strong> first, funding rate later.</p>',
	);
	assert.equal(
		linkFirstMentions("<p>The funding <em>rate is</em> here. The funding rate follows.</p>", terms, "en"),
		"<p>The funding <em>rate is</em> here. The funding rate follows.</p>",
		"the first mention cannot be wrapped whole, and the second is not the first",
	);
	assert.equal(
		linkFirstMentions("<p>The funding</p><p>rate. The funding rate.</p>", terms, "en"),
		'<p>The funding</p><p>rate. The <a href="/learn/x/#funding">funding rate</a>.</p>',
		"a mention does not run across paragraphs",
	);
	assert.equal(
		linkFirstMentions('<p>Mark price and funding <bdi dir="ltr">rate</bdi>.</p>', [{ names: ["mark price"], href: "/m/" }, ...terms], "en"),
		'<p><a href="/m/">Mark price</a> and <a href="/learn/x/#funding">funding <bdi dir="ltr">rate</bdi></a>.</p>',
	);
});

// The Markdown functions of articles and terms: source checks (no H1, anchored H2s, tokens), the second look at the
// rendered HTML (headings in quotes and lists, repeated ids, empty sections, encoded tokens), the rendered-HTML
// transform (anchors, tokens, lead paragraph) and the first-mention term links.

import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMarkdown, checkRenderedHtml, encodedTokens, transformHtml } from "../src/lib/learn/markdown.ts";
import { linkFirstMentions } from "../src/lib/learn/terms.ts";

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
	assert.throws(() => transformHtml('<p><a href="/x/%7B%7Bvalue:x.y%7D%7D">a</a></p>', output), /cannot be replaced/);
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

test("the rendered body: a second H1, an unanchored H2 and repeated ids inside quotes and lists fail", () => {
	assert.deepEqual(renderedProblems(RENDERED_OK), []);
	assert.deepEqual([...checkRenderedHtml(RENDERED_OK, analyzeMarkdown(RENDERED_SOURCE)).filledSections], ["funding", "where"]);
	const quoted = RENDERED_OK.replace(
		"<h2 id=\"funding-funding\">",
		'<blockquote>\n<h1 id="a-second-h1">A second H1</h1>\n</blockquote>\n<blockquote>\n<h2 id="unanchored-h2">Unanchored H2</h2>\n</blockquote>\n<h2 id="funding-funding">',
	);
	const problems = renderedProblems(quoted);
	assert.ok(problems.some((problem) => /an H1 in the rendered body \("A second H1"\)/.test(problem)), problems.join("\n"));
	assert.ok(problems.some((problem) => /an H2 without an anchor in the rendered body \("Unanchored H2"\)/.test(problem)), problems.join("\n"));
	const anchoredInQuote = RENDERED_OK.replace("<h3 id=\"detail\">Detail</h3>", '<blockquote><h2 id="q">Quoted {#quoted}</h2></blockquote>');
	assert.match(renderedProblems(anchoredInQuote).join("\n"), /H2 anchors of the rendered body \[funding, quoted, where\] differ from the source's \[funding, where\]/);
	const twice = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<h3 id="funding">Funding</h3>');
	assert.match(renderedProblems(twice).join("\n"), /id "funding" is used twice on the page/);
	const template = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', '<h3 id="related">Related</h3>');
	assert.match(renderedProblems(template).join("\n"), /id "related" is used twice on the page/);
	const raw = RENDERED_OK.replace('<h3 id="detail">Detail</h3>', "<div id='where'>x</div>");
	assert.match(renderedProblems(raw).join("\n"), /id "where" is used twice/);
});

test("the rendered body: a section with only a subheading and a comment is not filled", () => {
	const html = RENDERED_OK.replace("<p>Text.</p>\n<h3 id=\"detail\">Detail</h3>", '<h3 id="sub">Funding detail</h3>\n<!-- Empty answer. -->');
	assert.deepEqual([...checkRenderedHtml(html, analyzeMarkdown(RENDERED_SOURCE)).filledSections], ["where"]);
});

test("the rendered body: tokens the source did not list, or written as character references, fail", () => {
	const decoded = RENDERED_OK.replace("<p>Text.</p>", "<p>Text {{value:fee.taker.base}}.</p>");
	assert.match(renderedProblems(decoded).join("\n"), /value tokens of the rendered body differ from the source's \(only rendered: \[fee\.taker\.base\]/);
	const entity = RENDERED_OK.replace("<p>Text.</p>", "<p>Text &#123;&#123;value:fee.taker.base&#125;&#125;.</p>");
	assert.match(renderedProblems(entity).join("\n"), /value token "\{\{value:fee\.taker\.base\}\}" is written with character references/);
	const inLink = RENDERED_OK.replace("<p>Lead {{value:a.b}}.</p>", '<p>Lead <a href="/x/%7B%7Bvalue:a.b%7D%7D">x</a>.</p>');
	const problems = renderedProblems(inLink).join("\n");
	assert.match(problems, /only in the source: \[a\.b\]/);
	assert.match(problems, /a value token sits in a link address/);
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

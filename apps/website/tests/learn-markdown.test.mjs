// The Markdown functions of articles and terms: source checks (no H1, anchored H2s, tokens), the rendered-HTML
// transform (anchors, tokens, lead paragraph) and the first-mention term links.

import assert from "node:assert/strict";
import test from "node:test";
import { analyzeMarkdown, transformHtml } from "../src/lib/learn/markdown.ts";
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

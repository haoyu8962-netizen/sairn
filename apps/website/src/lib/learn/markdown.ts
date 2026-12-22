// The small Markdown functions of articles and terms (shared contract §4.2): explicit H2 anchors `## Title {#id}`,
// value tokens `{{value:<id>}}`, and the checks on the source that make the build fail (an H1 in the body, an H2
// without an anchor, a bad or repeated anchor, a malformed token). Astro renders the Markdown as usual; the rendered
// HTML is checked again by checkRenderedHtml() (headings inside quotes, lists and HTML blocks, a first paragraph or
// sections a reader sees as empty, tokens the source did not show, tokens in comments) and then goes through
// transformHtml(), which drops comments, moves each `{#id}` into the heading's id (and gives a heading with a token
// an id from its text without the token), swaps tokens for their formatted values, puts each table in a scroll
// container and splits off the first paragraph; checkFinalIds() then looks for repeated ids in that final HTML. The
// rendered checks read HTML the way a browser does (html.ts): comments are not there, character references are
// decoded, and only visible text counts (hidden elements, soft hyphens, zero-width characters and spaces do not).
//
// A value token is recognised in one place only: TOKEN, through tokensIn() (the source checks, valuesHash and the
// translation comparison read its list), replaceTokens() (the rendering) and splitTokens() (D's market Q&A rendering). A token spelled with HTML character
// references or backslash escapes (`&#123;&#123;value:x&#125;&#125;`, `\{\{value:x\}\}`) is not a token to tokensIn() but
// becomes one after rendering, so encodedTokens() finds it and the build fails instead of showing a value the
// fingerprint does not cover.

import { decodeHtml, idsIn, tokenizeHtml, withoutComments } from "./html.ts";
import { FAQ_ANCHOR, headingAnchor, readRenderedStructure, TEMPLATE_ANCHORS } from "./structure.ts";

export { decodeHtml, visibleText } from "./html.ts";
/**
 * H2 anchors the templates use for their own blocks (structure.ts); the rendered check also reserves every id the
 * templates write (template-ids.ts). A test keeps this list equal to the templates' H2 ids.
 */
export { FAQ_ANCHOR, TEMPLATE_ANCHORS } from "./structure.ts";

const ANCHOR = /^[a-z0-9-]+$/;
const TOKEN = /\{\{value:([a-z0-9.-]+)\}\}/g;
const ANY_TOKEN_START = /\{\{/g;
/** `{` and `}` written as character references; numeric ones also without the `;` browsers accept. */
const BRACE_REFERENCE = /&#(?:0*(123|125)|[xX]0*(7[bBdD]));?|&(lbrace|lcub|rbrace|rcub);/g;
const BRACE_ESCAPE = /\\([{}])/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const EXPLICIT_ANCHOR = /^(.*?)[ \t]*\{#([^}]*)\}$/;
const BLOCK_START = /^(?: {0,3}(?:[-*+][ \t]|\d{1,9}[.)][ \t]|>|\||<|#|`{3}|~{3}|(?:[-*_][ \t]*){3,}$)| {4}|\t)/;

export interface Heading {
	depth: number;
	/** The heading text without the `{#id}` suffix. */
	text: string;
	anchor: string | null;
	/** 1-based line of the body. */
	line: number;
}

export interface MarkdownAnalysis {
	headings: Heading[];
	/** H2 anchors in body order. */
	anchors: string[];
	/** H2 anchors whose section (up to the next H2) has text other than headings. */
	filledSections: Set<string>;
	/** Token ids in body order, repeats included. */
	tokens: string[];
	/** Every problem of the source reading: its structure (the fallback when no rendered HTML is given) and its tokens. */
	problems: string[];
	/** The token problems alone (malformed, written with character references or escapes). */
	tokenProblems: string[];
}

/** Token ids in `text` in order, repeats included; also reports any `{{` that is not a well-formed token. */
export function tokensIn(text: string): { tokens: string[]; malformed: string[] } {
	const tokens = [...text.matchAll(TOKEN)].map((match) => match[1] as string);
	const wellFormed = new Set([...text.matchAll(TOKEN)].map((match) => match.index));
	const malformed = [...text.matchAll(ANY_TOKEN_START)]
		.filter((match) => !wellFormed.has(match.index))
		.map((match) => text.slice(match.index, match.index + 30).split("\n")[0] as string);
	return { tokens, malformed };
}

/**
 * `text` cut at its tokens, in order: plain runs as `{ text }`, each token as `{ id }`. For a renderer that is not
 * replaceTokens() (work package D's market Q&A, src/lib/markets/qa.ts), so that it reads tokens with this TOKEN too.
 * A plain run is the text as a browser shows it: its character references decoded (decodeHtml()), so a template that
 * prints it as text escapes it once (`A &copy; B &amp; C.` shows "A © B & C."; integration round 2, C important 4).
 * Tokens are cut first, so a reference never makes one (and the schema refuses a token written with references).
 */
export function splitTokens(text: string): Array<{ text: string } | { id: string }> {
	const parts: Array<{ text: string } | { id: string }> = [];
	let last = 0;
	for (const match of text.matchAll(TOKEN)) {
		if (match.index > last) parts.push({ text: decodeHtml(text.slice(last, match.index)) });
		parts.push({ id: match[1] as string });
		last = match.index + match[0].length;
	}
	if (last < text.length) parts.push({ text: decodeHtml(text.slice(last)) });
	return parts;
}

/** `address` with its percent-encoded bytes decoded (UTF-8, byte by byte where a sequence is not valid UTF-8). */
function percentDecoded(address: string): string {
	try {
		return decodeURIComponent(address);
	} catch {
		return address.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
	}
}

/**
 * The value tokens in a link address (an href or a src, character references already decoded), written as they are
 * or percent-encoded: an address holds none (integration round 2, C important 2). `<https://e.test/?q={{value:x}}>`
 * prints the token's value as the link text but keeps `%7B%7Bvalue:x%7D%7D` in the href. Plain encoded braces
 * (`/blog/?q=%7B%7B`) are no token.
 */
export function tokensInAddress(address: string): string[] {
	const found = [...address.matchAll(TOKEN), ...percentDecoded(address).matchAll(TOKEN)].map((match) => match[1] as string);
	return [...new Set(found)];
}

/**
 * The attributes of the rendered HTML that hold a value token, with the problem text: a link address (href, src),
 * written or percent-encoded, and a link's or an image's title and an image's alt text (shared contract §4.2,
 * 2026-11-30: a token goes in the body's text only; integration round 3, F blocking 1:
 * `[risk](/risk/ "{{value:fee.taker.base}}")`, `![{{value:brand.name}}](/a.png)`, `![x](/a.png "{{value:x}}")`).
 * One function for the build (checkRenderedHtml()) and the content checker (`values`).
 */
export function addressTokenProblems(html: string): string[] {
	const problems: string[] = [];
	for (const part of tokenizeHtml(html)) {
		if (part.kind !== "tag" || part.closing) continue;
		for (const attribute of part.attributes) {
			const address = attribute.name === "href" || attribute.name === "src";
			const shown = attribute.name === "title" || (attribute.name === "alt" && part.name === "img");
			if (!address && !shown) continue;
			// A title or an alt text holds no token at all, so a malformed one (`{{value: fee.taker.base }}`) is reported
			// here too, as the build reports it (integration round 3 check, F important 2).
			const found = address ? { tokens: tokensInAddress(attribute.value), malformed: [] as string[] } : tokensIn(attribute.value);
			const tokens = [...new Set(found.tokens)];
			if (tokens.length === 0 && found.malformed.length === 0) continue;
			const list = [...tokens.map((id) => `{{value:${id}}}`), ...found.malformed.map((fragment) => `"${fragment}"`)].join(", ");
			problems.push(
				address
					? `a value token in a link address (${attribute.name}="${attribute.value.slice(0, 80)}": ${list}); a link address holds no value tokens, written or encoded`
					: `a value token in the ${attribute.name === "alt" ? "alt text of an image" : `title of ${part.name === "img" ? "an image" : "a link"}`} (${attribute.name}="${attribute.value.slice(0, 80)}": ${list}); write value tokens in the body's text only`,
			);
		}
	}
	return problems;
}

function minus(left: readonly string[], right: readonly string[]): string[] {
	const rest = [...right];
	return left.filter((value) => {
		const at = rest.indexOf(value);
		if (at < 0) return true;
		rest.splice(at, 1);
		return false;
	});
}

/** `text` with brace character references (and, for Markdown, backslash-escaped braces) written as plain braces. */
export function revealBraces(text: string, markdown: boolean): string {
	const revealed = text.replace(BRACE_REFERENCE, (_, decimal?: string, hex?: string, name?: string) => {
		if (decimal !== undefined) return decimal === "123" ? "{" : "}";
		if (hex !== undefined) return hex.toLowerCase() === "7b" ? "{" : "}";
		return name === "lbrace" || name === "lcub" ? "{" : "}";
	});
	return markdown ? revealed.replace(BRACE_ESCAPE, "$1") : revealed;
}

/**
 * Tokens (and malformed `{{` fragments) that appear only once braces written as character references or, for
 * Markdown, backslash escapes are read as braces: tokens the reader would see but tokensIn() does not list.
 */
export function encodedTokens(text: string, markdown: boolean): string[] {
	const revealed = revealBraces(text, markdown);
	if (revealed === text) return [];
	const plain = tokensIn(text);
	const shown = tokensIn(revealed);
	return [
		...minus(shown.tokens, plain.tokens).map((id) => `{{value:${id}}}`),
		...minus(shown.malformed, plain.malformed),
	];
}

/** The problem text for encodedTokens() results. */
export function encodedTokenProblem(fragment: string): string {
	return `value token "${fragment}" is written with character references or escapes; write {{value:<id>}} in plain characters`;
}

/**
 * Reads the body of an article or term (the Markdown after the front matter) line by line: its tokens, and a reading
 * of its headings and sections that node tests use when they pass no rendered HTML. The build always has the rendered
 * HTML, and there the structure is the rendered one (checkRenderedHtml(), structure.ts); only the token problems of
 * this reading count.
 */
export function analyzeMarkdown(body: string): MarkdownAnalysis {
	const lines = body.split(/\r?\n/);
	const headings: Heading[] = [];
	const problems: string[] = [];
	const sectionLines = new Map<string, number>();
	let fence: string | null = null;
	let comment = false;
	let currentSection: string | null = null;
	let firstBlockSeen = false;

	for (const [index, line] of lines.entries()) {
		const number = index + 1;
		const fenceMatch = FENCE.exec(line);
		if (fence !== null) {
			if (fenceMatch && (fenceMatch[1] as string)[0] === fence[0] && (fenceMatch[1] as string).length >= fence.length) {
				fence = null;
			}
			if (currentSection !== null) sectionLines.set(currentSection, (sectionLines.get(currentSection) ?? 0) + 1);
			continue;
		}
		if (comment) {
			// An HTML comment is not content: a section with only comments and subheadings is empty.
			if (line.includes("-->")) comment = false;
			continue;
		}
		if (line.trim() === "") continue;
		// A line that is only a comment (or opens one) is not a block of the body, also before the first paragraph.
		const trimmed = line.trim();
		if (trimmed.startsWith("<!--")) {
			const close = trimmed.indexOf("-->", 4);
			if (close < 0) {
				comment = true;
				continue;
			}
			if (trimmed.slice(close + 3).trim() === "") continue;
		}
		if (!firstBlockSeen) {
			firstBlockSeen = true;
			if (BLOCK_START.test(line)) {
				problems.push(`line ${number}: the body must start with its first paragraph, not a heading, list, quote, table, code or HTML`);
			}
		}
		if (fenceMatch) {
			fence = fenceMatch[1] as string;
			if (currentSection !== null) sectionLines.set(currentSection, (sectionLines.get(currentSection) ?? 0) + 1);
			continue;
		}
		const previous = lines[index - 1];
		if (SETEXT.test(line) && previous !== undefined && previous.trim() !== "" && !BLOCK_START.test(previous)) {
			const isEquals = line.trim().startsWith("=");
			problems.push(
				`line ${number}: ${isEquals ? "an H1" : "an H2"} written with an underline; write H2 as "## Title {#anchor}"${isEquals ? " and no H1 (the template writes it from title)" : ""}`,
			);
			continue;
		}
		const atx = ATX.exec(line);
		if (!atx) {
			if (currentSection !== null) sectionLines.set(currentSection, (sectionLines.get(currentSection) ?? 0) + 1);
			continue;
		}
		const depth = (atx[1] as string).length;
		const raw = (atx[2] ?? "").replace(/[ \t]+#+$/, "");
		const explicit = EXPLICIT_ANCHOR.exec(raw);
		const heading: Heading = {
			depth,
			text: (explicit ? explicit[1] : raw)?.trim() ?? "",
			anchor: explicit ? (explicit[2] as string) : null,
			line: number,
		};
		headings.push(heading);
		if (depth === 1) {
			problems.push(`line ${number}: an H1 in the body; the template writes the only H1 from title`);
			continue;
		}
		if (heading.text === "") problems.push(`line ${number}: a heading without text`);
		if (heading.anchor !== null && !ANCHOR.test(heading.anchor)) {
			problems.push(`line ${number}: anchor "${heading.anchor}" may use only a-z, 0-9 and -`);
		}
		if (depth === 2) {
			if (heading.anchor === null) problems.push(`line ${number}: an H2 without an anchor; write "## ${heading.text} {#anchor-id}"`);
			currentSection = heading.anchor;
			if (currentSection !== null) sectionLines.set(currentSection, sectionLines.get(currentSection) ?? 0);
		}
		if (heading.anchor !== null && TEMPLATE_ANCHORS.includes(heading.anchor)) {
			problems.push(`line ${number}: anchor "${heading.anchor}" is reserved for the template (${TEMPLATE_ANCHORS.join(", ")})`);
		}
		if (heading.anchor?.startsWith("qa-")) {
			problems.push(`line ${number}: the qa- prefix is reserved for market Q&A anchors`);
		}
	}
	if (!firstBlockSeen) problems.push("the body is empty; it starts with the first paragraph");
	if (fence !== null) problems.push("a code fence is never closed");

	const anchored = headings.filter((heading) => heading.anchor !== null);
	const seen = new Set<string>();
	for (const heading of anchored) {
		if (seen.has(heading.anchor as string)) problems.push(`line ${heading.line}: anchor "${heading.anchor}" is used twice`);
		seen.add(heading.anchor as string);
	}
	const anchors = headings.filter((heading) => heading.depth === 2 && heading.anchor !== null).map((heading) => heading.anchor as string);
	if (anchors.includes(FAQ_ANCHOR) && anchors.at(-1) !== FAQ_ANCHOR) {
		problems.push(`the "${FAQ_ANCHOR}" section is the last H2 of the body`);
	}
	const filledSections = new Set<string>();
	for (const [anchor, count] of sectionLines) {
		if (count > 0) filledSections.add(anchor);
	}

	const { tokens, malformed } = tokensIn(body);
	const tokenProblems: string[] = [];
	for (const fragment of malformed) tokenProblems.push(`malformed value token "${fragment}"; write {{value:<id>}}`);
	for (const fragment of encodedTokens(body, true)) tokenProblems.push(encodedTokenProblem(fragment));
	problems.push(...tokenProblems);
	return { headings, anchors, filledSections, tokens, problems, tokenProblems };
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (character) => ESCAPES[character] as string);
}

/** A token's replacement: plain text for attributes and text-only places, HTML for running text. */
export interface TokenOutput {
	text: string;
	html: string;
}

export interface TransformedHtml {
	/** The first paragraph's inner HTML. */
	lead: string;
	/** Everything after the first paragraph. */
	rest: string;
}

const HEADING = /<h([2-6])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g;
const LEAD = /^\s*<p>([\s\S]*?)<\/p>/;

export { idsIn } from "./html.ts";

/** The characters github-slugger (Astro's automatic heading ids) drops: all but letters, marks, digits, `_`, spaces and `-`. */
const SLUG_DROPS = /[^\p{L}\p{M}\p{Nd}\p{Nl}\p{Pc} -]/gu;

/**
 * The automatic id of a heading whose text holds a value token: its text without the tokens, lower case and without
 * the characters github-slugger drops, like Astro's ids, but with every run of spaces as one `-` and none at either
 * end, where github-slugger writes one `-` per space (`Fees on {{value:x}} — what’s new?` gives `fees-on-whats-new`,
 * not `fees-on---whats-new-`), so a token leaves no `--` or trailing `-` behind. Astro slugged the source text, token
 * included (`### 哪些地区不能用 {{value:brand.name}}？` came out as `哪些地区不能用-valuebrandname`); without the token
 * the anchor is `哪些地区不能用` and stays when the value changes. Two headings that differ only in a token now get
 * the same id, which checkFinalIds() reports.
 */
function tokenFreeId(inner: string): string {
	const text = tokenizeHtml(inner)
		.filter((part) => part.kind === "text")
		.map((part) => decodeHtml(part.raw))
		.join("");
	const slug = text.replace(TOKEN, " ").toLowerCase().replace(SLUG_DROPS, "").trim().replace(/ +/g, "-");
	return slug === "" ? "heading" : slug;
}

/**
 * Moves each heading's trailing `{#id}` into its id attribute (structure.ts headingAnchor(): only an id of a-z, 0-9
 * and -; any other `{#…}` stays text the reader sees). A heading without one keeps Astro's automatic id, unless its
 * text holds a value token: then its id is the text without the token (tokenFreeId()). Work package F's checker reads
 * the body after this function, so it sees the ids the build writes.
 */
export function applyAnchors(html: string): string {
	return html.replace(HEADING, (whole, depth: string, _attributes: string | undefined, inner: string) => {
		const found = headingAnchor(inner);
		if (found?.moved) return `<h${depth} id="${found.anchor}">${found.before}</h${depth}>`;
		if (tokensIn(inner).tokens.length === 0) return whole;
		return `<h${depth} id="${escapeHtml(tokenFreeId(inner))}">${inner}</h${depth}>`;
	});
}

/** A cell's alignment as Sätteri writes it (`| ---: |`): an inline style the content security policy would block. */
const CELL_ALIGNMENT = /<(th|td) style="text-align: (left|center|right)">/g;
/** A table, or a heading with its id; Markdown tables never nest, and the bodies hold no raw HTML. */
const TABLE_OR_HEADING = /<h[2-6]\s[^>]*?\bid="([^"]*)"[^>]*>|<table>[\s\S]*?<\/table>/g;

/**
 * Puts every table in a container that scrolls sideways when the table is wider than the column, reachable from the
 * keyboard (tabindex) and named by the heading before it: the first table after a heading is a region, a later one
 * under the same heading a group, since two regions of one name are two landmarks a reader cannot tell apart and a
 * group is no landmark. A cell's alignment becomes `data-align` (global.css aligns it), because the page's content
 * security policy allows no inline style.
 */
export function wrapTables(html: string): string {
	let heading: string | null = null;
	let role = "region";
	return html.replace(TABLE_OR_HEADING, (whole, id: string | undefined) => {
		if (id !== undefined) {
			heading = id;
			role = "region";
			return whole;
		}
		const name = heading === null ? "" : ` role="${role}" aria-labelledby="${heading}"`;
		role = "group";
		return `<div class="table-scroll" tabindex="0"${name}>${whole.replace(CELL_ALIGNMENT, '<$1 data-align="$2">')}</div>`;
	});
}

export interface RenderedCheck {
	problems: string[];
	/** H2 anchors of the rendered body, in order (structure.ts): what the page has, whatever the source reading saw. */
	anchors: string[];
	/** H2 anchors of the rendered body whose section has visible text other than subheadings (html.ts). */
	filledSections: Set<string>;
}

/**
 * The second look, at the body as Astro rendered it. The structure (H1, H2 placement and anchors, the first
 * paragraph, filled sections) is readRenderedStructure() of structure.ts, the function work package F's checker
 * calls too, so the build and the checker judge a body the same way (integration round 1, decision 6). Then the
 * tokens: those the rendered body shows that the source did not list (written with character references or escapes,
 * or a token of the source that ended up in a link address). URL encoding (`%7B`) is not decoded: braces in an address
 * are not a token. Raw HTML (comments included) never gets here in a build: the Markdown plugin fails the file
 * first (markdown-options.mjs). Repeated ids are looked for later, in the final HTML (checkFinalIds()), once tokens
 * have their values.
 */
export function checkRenderedHtml(html: string, analysis: MarkdownAnalysis): RenderedCheck {
	const problems: string[] = [];
	const parts = tokenizeHtml(html);
	const inComments: string[] = [];
	for (const part of parts) {
		if (part.kind !== "comment") continue;
		const revealed = revealBraces(part.raw, true);
		if (!revealed.includes("{{")) continue;
		inComments.push(...tokensIn(revealed).tokens);
		problems.push(
			`a value token in an HTML comment ("${part.raw.slice(0, 60).replace(/\s+/g, " ")}"); a comment is not shown, so it may not hold one`,
		);
	}
	const body = withoutComments(html);
	const structure = readRenderedStructure(body);
	for (const problem of structure.problems) problems.push(`the rendered body: ${problem}`);

	const rendered = tokensIn(body).tokens;
	const source = minus(analysis.tokens, inComments);
	const missing = minus(source, rendered);
	const extra = minus(rendered, source);
	if (missing.length > 0 || extra.length > 0) {
		problems.push(
			`value tokens of the rendered body differ from the source's (only rendered: [${extra.join(", ")}], only in the source: [${missing.join(", ")}]); keep tokens in plain text, not in link addresses, escapes or character references`,
		);
	}
	for (const fragment of encodedTokens(body, false)) problems.push(encodedTokenProblem(fragment));
	problems.push(...addressTokenProblems(body));
	return { problems, anchors: structure.anchors, filledSections: structure.filledSections };
}

/**
 * Repeated ids in the final body HTML (transformHtml()'s lead paragraph and rest, tokens replaced): ids as the
 * browser decodes them, repeated within the body or taking one of `templateIds` (every id the page's templates write,
 * template-ids.ts). A subheading without an explicit anchor takes its id from its text; a token in an id attribute
 * has its value by now (`id="{{value:fee.taker.base}}"` and `id="0.045%"` are the same id).
 */
export function checkFinalIds(html: string, templateIds: readonly string[]): string[] {
	const problems: string[] = [];
	const reserved = new Set<string>(templateIds);
	const seen = new Set<string>();
	const reported = new Set<string>();
	for (const id of idsIn(html)) {
		if ((seen.has(id) || reserved.has(id)) && !reported.has(id)) {
			reported.add(id);
			const template = reserved.has(id) ? ` (the template writes it too; its ids are ${[...reserved].join(", ")})` : "";
			problems.push(
				`id "${id}" is used twice on the page${template}; a heading without an explicit anchor takes its id from its text, and ids are compared as the browser decodes them, once value tokens have their values`,
			);
		}
		seen.add(id);
	}
	return problems;
}

/** Swaps every token in `text` (plain text, or HTML when `inHtml`: escaped text inside tags, HTML in text). */
export function replaceTokens(text: string, output: (id: string) => TokenOutput, inHtml: boolean): string {
	if (!inHtml) return text.replace(TOKEN, (_, id: string) => output(id).text);
	return tokenizeHtml(text)
		.map((part) =>
			part.kind === "text"
				? part.raw.replace(TOKEN, (_, id: string) => output(id).html)
				: part.raw.replace(TOKEN, (_, id: string) => escapeHtml(output(id).text)),
		)
		.join("");
}

/**
 * Rendered body HTML → lead paragraph and the rest, with comments dropped, explicit anchors applied, tokens replaced
 * and tables wrapped (wrapTables()). Throws when a token is left unreplaced or the body does not start with a
 * paragraph. (A token of the source that ended up in a link address is URL-encoded there and no token any more;
 * checkRenderedHtml() has already failed the build on it.)
 */
export function transformHtml(html: string, output: (id: string) => TokenOutput): TransformedHtml {
	const replaced = wrapTables(replaceTokens(applyAnchors(withoutComments(html)), output, true));
	if (replaced.includes("{{value:")) throw new Error("a value token was left unreplaced; keep tokens in text");
	const lead = LEAD.exec(replaced);
	if (!lead) throw new Error("the rendered body does not start with a paragraph");
	return { lead: lead[1] as string, rest: replaced.slice(lead[0].length) };
}

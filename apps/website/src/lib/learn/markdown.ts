// The small Markdown functions of articles and terms (shared contract §4.2): explicit H2 anchors `## Title {#id}`,
// value tokens `{{value:<id>}}`, and the checks on the source that make the build fail (an H1 in the body, an H2
// without an anchor, a bad or repeated anchor, a malformed token). Astro renders the Markdown as usual; the rendered
// HTML is checked again by checkRenderedHtml() (headings inside quotes and lists, ids, sections, tokens the source
// did not show) and then goes through transformHtml(), which moves each `{#id}` into the heading's id, swaps tokens
// for their formatted values and splits off the first paragraph.
//
// A value token is recognised in one place only: TOKEN, through tokensIn() (the source checks, valuesHash and the
// translation comparison read its list) and replaceTokens() (the rendering). A token spelled with HTML character
// references or backslash escapes (`&#123;&#123;value:x&#125;&#125;`, `\{\{value:x\}\}`) is not a token to tokensIn() but
// becomes one after rendering, so encodedTokens() finds it and the build fails instead of showing a value the
// fingerprint does not cover.

/** H2 anchors the templates use for their own blocks; a body section may not take them. */
export const TEMPLATE_ANCHORS: readonly string[] = ["key-points", "related", "trade"];
/** The Q&A section, when a body has one, is its last H2 (it sits right above the related block). */
export const FAQ_ANCHOR = "faq";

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
	problems: string[];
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

/** Reads the body of an article or term (the Markdown after the front matter) and lists every problem. */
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
		if (!firstBlockSeen) {
			firstBlockSeen = true;
			if (BLOCK_START.test(line)) {
				problems.push(`line ${number}: the body must start with its first paragraph, not a heading, list, quote, table or code`);
			}
		}
		const trimmed = line.trim();
		if (trimmed.startsWith("<!--")) {
			const close = trimmed.indexOf("-->", 4);
			if (close < 0) {
				comment = true;
				continue;
			}
			if (trimmed.slice(close + 3).trim() === "") continue;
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
	for (const fragment of malformed) problems.push(`malformed value token "${fragment}"; write {{value:<id>}}`);
	for (const fragment of encodedTokens(body, true)) problems.push(encodedTokenProblem(fragment));
	return { headings, anchors, filledSections, tokens, problems };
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
const HTML_H1 = /<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/gi;
const HTML_H2 = /<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/gi;
const HTML_EXPLICIT_ANCHOR = /^([\s\S]*?)\s*\{#([a-z0-9-]+)\}$/;
const HTML_ID = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const SUBHEADING = /<h([3-6])(?:\s[^>]*)?>[\s\S]*?<\/h\1>/gi;
const ENCODED_TOKEN_START = /%7B%7B/i;
const LEAD = /^\s*<p>([\s\S]*?)<\/p>/;
const TAG_OR_TEXT = /(<[^>]*>)/;

function textOf(html: string): string {
	return html.replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;|&#xa0;/gi, " ").trim();
}

/** Moves each heading's trailing `{#id}` into its id attribute. */
export function applyAnchors(html: string): string {
	return html.replace(HEADING, (whole, depth: string, _attributes: string | undefined, inner: string) => {
		const match = HTML_EXPLICIT_ANCHOR.exec(inner);
		if (!match) return whole;
		return `<h${depth} id="${match[2]}">${match[1]}</h${depth}>`;
	});
}

export interface RenderedCheck {
	problems: string[];
	/** H2 anchors of the rendered body whose section has text other than subheadings and comments. */
	filledSections: Set<string>;
}

/**
 * The second look, at the body as Astro rendered it: what a line-by-line reading of the source cannot see. Headings
 * inside quotes and lists (an H1, an H2 without an anchor, an H2 the source analysis missed), ids repeated once the
 * explicit anchors are applied (subheadings take an id from their text; the template's blocks take key-points,
 * related and trade), sections with nothing but subheadings and comments, and tokens the rendered body shows that the
 * source did not list (written with character references or escapes, or inside a link address).
 */
export function checkRenderedHtml(html: string, analysis: MarkdownAnalysis): RenderedCheck {
	const problems: string[] = [];
	for (const match of html.matchAll(HTML_H1)) {
		problems.push(`an H1 in the rendered body ("${textOf(match[1] as string)}"), also inside a quote or list; the template writes the only H1 from title`);
	}
	const anchors: string[] = [];
	const sections: { anchor: string; start: number; end: number }[] = [];
	for (const match of html.matchAll(HTML_H2)) {
		const explicit = HTML_EXPLICIT_ANCHOR.exec(match[1] as string);
		if (!explicit) {
			problems.push(`an H2 without an anchor in the rendered body ("${textOf(match[1] as string)}"), also inside a quote or list`);
			continue;
		}
		anchors.push(explicit[2] as string);
		const previous = sections.at(-1);
		if (previous) previous.end = match.index;
		sections.push({ anchor: explicit[2] as string, start: match.index + match[0].length, end: html.length });
	}
	if (anchors.join(",") !== analysis.anchors.join(",")) {
		problems.push(
			`H2 anchors of the rendered body [${anchors.join(", ")}] differ from the source's [${analysis.anchors.join(", ")}]; write each H2 on its own line, outside quotes and lists`,
		);
	}
	const filledSections = new Set<string>();
	for (const section of sections) {
		const content = html.slice(section.start, section.end).replace(HTML_COMMENT, "").replace(SUBHEADING, "");
		if (textOf(content) !== "") filledSections.add(section.anchor);
	}

	const seen = new Set<string>(TEMPLATE_ANCHORS);
	const reported = new Set<string>();
	for (const match of applyAnchors(html).matchAll(HTML_ID)) {
		const id = (match[1] ?? match[2] ?? match[3]) as string;
		if (seen.has(id) && !reported.has(id)) {
			reported.add(id);
			problems.push(
				`id "${id}" is used twice on the page; a heading without an explicit anchor takes its id from its text, and ${TEMPLATE_ANCHORS.join(", ")} are the template's`,
			);
		}
		seen.add(id);
	}

	const rendered = tokensIn(html).tokens;
	const missing = minus(analysis.tokens, rendered);
	const extra = minus(rendered, analysis.tokens);
	if (missing.length > 0 || extra.length > 0) {
		problems.push(
			`value tokens of the rendered body differ from the source's (only rendered: [${extra.join(", ")}], only in the source: [${missing.join(", ")}]); keep tokens in plain text, not in link addresses, escapes or character references`,
		);
	}
	for (const fragment of encodedTokens(html, false)) problems.push(encodedTokenProblem(fragment));
	if (ENCODED_TOKEN_START.test(html)) problems.push("a value token sits in a link address; keep tokens in text");
	return { problems, filledSections };
}

/** Swaps every token in `text` (plain text, or HTML when `inHtml`) for its output. */
export function replaceTokens(text: string, output: (id: string) => TokenOutput, inHtml: boolean): string {
	if (!inHtml) return text.replace(TOKEN, (_, id: string) => output(id).text);
	return text
		.split(TAG_OR_TEXT)
		.map((part) =>
			part.startsWith("<")
				? part.replace(TOKEN, (_, id: string) => escapeHtml(output(id).text))
				: part.replace(TOKEN, (_, id: string) => output(id).html),
		)
		.join("");
}

/**
 * Rendered body HTML → lead paragraph and the rest, with explicit anchors applied and tokens replaced. Throws when a
 * token is left in a place it cannot be replaced (a link address) or the body does not start with a paragraph.
 */
export function transformHtml(html: string, output: (id: string) => TokenOutput): TransformedHtml {
	const replaced = replaceTokens(applyAnchors(html), output, true);
	if (/%7B%7Bvalue/i.test(replaced) || replaced.includes("{{value:")) {
		throw new Error("a value token sits where it cannot be replaced (a link address); keep tokens in text");
	}
	const lead = LEAD.exec(replaced);
	if (!lead) throw new Error("the rendered body does not start with a paragraph");
	return { lead: lead[1] as string, rest: replaced.slice(lead[0].length) };
}

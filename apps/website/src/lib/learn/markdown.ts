// The small Markdown functions of articles and terms (shared contract §4.2): explicit H2 anchors `## Title {#id}`,
// value tokens `{{value:<id>}}`, and the checks on the source that make the build fail (an H1 in the body, an H2
// without an anchor, a bad or repeated anchor, a malformed token). Astro renders the Markdown as usual; the rendered
// HTML is checked again by checkRenderedHtml() (headings inside quotes and lists, ids against the template's, sections
// a reader sees as empty, tokens the source did not show, tokens in comments) and then goes through transformHtml(),
// which moves each `{#id}` into the heading's id, swaps tokens for their formatted values and splits off the first
// paragraph. The rendered checks read HTML the way a browser does: comments are not there, character references are
// decoded (decodeHtml()), and soft hyphens, zero-width characters and spaces alone are no text (visibleText()).
//
// A value token is recognised in one place only: TOKEN, through tokensIn() (the source checks, valuesHash and the
// translation comparison read its list) and replaceTokens() (the rendering). A token spelled with HTML character
// references or backslash escapes (`&#123;&#123;value:x&#125;&#125;`, `\{\{value:x\}\}`) is not a token to tokensIn() but
// becomes one after rendering, so encodedTokens() finds it and the build fails instead of showing a value the
// fingerprint does not cover.

/**
 * H2 anchors the templates use for their own blocks; a body section may not take them (the source check's message).
 * The rendered check reserves every id the templates write (template-ids.ts), these and the others; a test keeps
 * this list equal to the templates' H2 ids.
 */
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

/**
 * Named character references decoded by decodeHtml(): the markup ones, the braces, and every name for a space or an
 * unseen character (so that visibleText() sees through them). Any other name is left as written: it is visible
 * either way (the browser shows the character, or the reference as typed), and no other name stands for an ASCII
 * letter, digit or hyphen, the characters of the template's ids and of explicit anchors.
 */
const NAMED_REFERENCES: Record<string, string> = {
	amp: "&",
	AMP: "&",
	lt: "<",
	LT: "<",
	gt: ">",
	GT: ">",
	quot: '"',
	QUOT: '"',
	apos: "'",
	lbrace: "{",
	lcub: "{",
	rbrace: "}",
	rcub: "}",
	nbsp: "\u00a0",
	NonBreakingSpace: "\u00a0",
	shy: "\u00ad",
	Tab: "\t",
	NewLine: "\n",
	ensp: "\u2002",
	emsp: "\u2003",
	emsp13: "\u2004",
	emsp14: "\u2005",
	numsp: "\u2007",
	puncsp: "\u2008",
	thinsp: "\u2009",
	ThinSpace: "\u2009",
	hairsp: "\u200a",
	VeryThinSpace: "\u200a",
	ZeroWidthSpace: "\u200b",
	NegativeVeryThinSpace: "\u200b",
	NegativeThinSpace: "\u200b",
	NegativeMediumSpace: "\u200b",
	NegativeThickSpace: "\u200b",
	zwnj: "\u200c",
	zwj: "\u200d",
	lrm: "\u200e",
	rlm: "\u200f",
	MediumSpace: "\u205f",
	ThickSpace: "\u205f\u200a",
	NoBreak: "\u2060",
	af: "\u2061",
	ApplyFunction: "\u2061",
	it: "\u2062",
	InvisibleTimes: "\u2062",
	ic: "\u2063",
	InvisibleComma: "\u2063",
};
/** Names a browser also reads without the `;` (the legacy ones among NAMED_REFERENCES). */
const LEGACY_NAMES = new Set(["amp", "AMP", "lt", "LT", "gt", "GT", "quot", "QUOT", "nbsp", "shy"]);
const REFERENCE = /&(?:#([0-9]+);?|#[xX]([0-9a-fA-F]+);?|([A-Za-z][A-Za-z0-9]*)(;?))/g;

function codePoint(value: number): string {
	if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "\ufffd";
	return String.fromCodePoint(value);
}

/** `text` (HTML text or an attribute value) with its character references decoded, as a browser reads it. */
export function decodeHtml(text: string): string {
	if (!text.includes("&")) return text;
	return text.replace(REFERENCE, (whole, decimal?: string, hex?: string, name?: string, semicolon?: string) => {
		if (decimal !== undefined) return codePoint(Number.parseInt(decimal, 10));
		if (hex !== undefined) return codePoint(Number.parseInt(hex, 16));
		const value = NAMED_REFERENCES[name as string];
		if (value === undefined || (semicolon === "" && !LEGACY_NAMES.has(name as string))) return whole;
		return value;
	});
}

/** Spaces of every kind, format and default-ignorable characters (soft hyphen, zero-width, bidi marks), controls. */
const INVISIBLE = /[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]/gu;

/** What a reader sees of an HTML fragment: comments and tags removed, references decoded, unseen characters gone. */
export function visibleText(html: string): string {
	return decodeHtml(html.replace(HTML_COMMENT, "").replace(/<[^>]*>/g, "")).replace(INVISIBLE, "");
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
/** A start or end tag; quoted attribute values may hold `>`. Text never matches: Markdown writes `<` in text as `&lt;`. */
const HTML_TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const HTML_ATTRIBUTE = /(?:^|\s)([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const SUBHEADING = /<h([3-6])(?:\s[^>]*)?>[\s\S]*?<\/h\1>/gi;
/** Elements an H2 may not sit in: lists and quotes (content-format §6.1). */
const H2_CONTAINERS = new Set(["ul", "ol", "li", "menu", "blockquote"]);
const LEAD = /^\s*<p>([\s\S]*?)<\/p>/;
const TAG_OR_TEXT = /(<[^>]*>)/;

function textOf(html: string): string {
	return decodeHtml(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** The decoded value of every id attribute in `html`, in order (tags only: text and comments are not read). */
export function idsIn(html: string): string[] {
	const ids: string[] = [];
	for (const tag of html.replace(HTML_COMMENT, "").matchAll(HTML_TAG)) {
		if (tag[1] === "/") continue;
		for (const attribute of (tag[3] as string).matchAll(HTML_ATTRIBUTE)) {
			if ((attribute[1] as string).toLowerCase() !== "id") continue;
			ids.push(decodeHtml(attribute[2] ?? attribute[3] ?? attribute[4] ?? ""));
		}
	}
	return ids;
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
	/** H2 anchors of the rendered body whose section has visible text other than subheadings (visibleText()). */
	filledSections: Set<string>;
}

/**
 * The second look, at the body as Astro rendered it: what a line-by-line reading of the source cannot see. HTML
 * comments are taken out first, so nothing written in one counts, except that a value token in a comment is itself a
 * problem. Then: any H1 (also inside a quote or list), an H2 without an explicit anchor, an H2 inside a list or quote,
 * H2 anchors that differ from the source's; ids, decoded the way a browser reads them, repeated within the body or
 * taking one of `templateIds` (every id the page's templates write, template-ids.ts) once the explicit anchors are
 * applied (subheadings take an id from their text); sections with no visible text but subheadings; tokens the
 * rendered body shows that the source did not list (written with character references or escapes, or a token of the
 * source that ended up in a link address). URL encoding (`%7B`) is not decoded: braces in an address are not a token.
 */
export function checkRenderedHtml(html: string, analysis: MarkdownAnalysis, templateIds: readonly string[]): RenderedCheck {
	const problems: string[] = [];
	const comments = [...html.matchAll(HTML_COMMENT)].map((match) => match[0]);
	const inComments: string[] = [];
	for (const comment of comments) {
		const revealed = revealBraces(comment, true);
		if (!revealed.includes("{{")) continue;
		inComments.push(...tokensIn(revealed).tokens);
		problems.push(
			`a value token in an HTML comment ("${comment.slice(0, 60).replace(/\s+/g, " ")}"); a comment is not shown, so it may not hold one`,
		);
	}
	const body = html.replace(HTML_COMMENT, "");

	for (const match of body.matchAll(HTML_H1)) {
		problems.push(`an H1 in the rendered body ("${textOf(match[1] as string)}"), also inside a quote or list; the template writes the only H1 from title`);
	}
	const nested = new Map<number, string>();
	const open = new Map<string, number>();
	for (const tag of body.matchAll(HTML_TAG)) {
		const name = (tag[2] as string).toLowerCase();
		if (name === "h2" && tag[1] !== "/") {
			const container = [...open].find(([, count]) => count > 0)?.[0];
			if (container !== undefined) nested.set(tag.index, container);
		}
		if (!H2_CONTAINERS.has(name)) continue;
		open.set(name, Math.max(0, (open.get(name) ?? 0) + (tag[1] === "/" ? -1 : 1)));
	}
	const anchors: string[] = [];
	const sections: { anchor: string; start: number; end: number }[] = [];
	for (const match of body.matchAll(HTML_H2)) {
		const container = nested.get(match.index);
		if (container !== undefined) {
			problems.push(
				`an H2 inside ${container === "blockquote" ? "a quote" : "a list"} in the rendered body ("${textOf(HTML_EXPLICIT_ANCHOR.exec(match[1] as string)?.[1] ?? (match[1] as string))}"); write each H2 on its own line, outside quotes and lists`,
			);
		}
		const explicit = HTML_EXPLICIT_ANCHOR.exec(match[1] as string);
		if (!explicit) {
			problems.push(`an H2 without an anchor in the rendered body ("${textOf(match[1] as string)}"), also inside a quote or list`);
			continue;
		}
		anchors.push(explicit[2] as string);
		const previous = sections.at(-1);
		if (previous) previous.end = match.index;
		sections.push({ anchor: explicit[2] as string, start: match.index + match[0].length, end: body.length });
	}
	if (anchors.join(",") !== analysis.anchors.join(",")) {
		problems.push(
			`H2 anchors of the rendered body [${anchors.join(", ")}] differ from the source's [${analysis.anchors.join(", ")}]; write each H2 on its own line, outside quotes and lists`,
		);
	}
	const filledSections = new Set<string>();
	for (const section of sections) {
		if (visibleText(body.slice(section.start, section.end).replace(SUBHEADING, "")) !== "") filledSections.add(section.anchor);
	}

	const reserved = new Set<string>(templateIds);
	const seen = new Set<string>();
	const reported = new Set<string>();
	for (const id of idsIn(applyAnchors(body))) {
		if ((seen.has(id) || reserved.has(id)) && !reported.has(id)) {
			reported.add(id);
			const template = reserved.has(id) ? ` (the template writes it too; its ids are ${[...reserved].join(", ")})` : "";
			problems.push(
				`id "${id}" is used twice on the page${template}; a heading without an explicit anchor takes its id from its text, and ids are compared as the browser decodes them`,
			);
		}
		seen.add(id);
	}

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
 * token is left unreplaced or the body does not start with a paragraph. (A token of the source that ended up in a link
 * address is URL-encoded there and no token any more; checkRenderedHtml() has already failed the build on it.)
 */
export function transformHtml(html: string, output: (id: string) => TokenOutput): TransformedHtml {
	const replaced = replaceTokens(applyAnchors(html), output, true);
	if (replaced.includes("{{value:")) throw new Error("a value token was left unreplaced; keep tokens in text");
	const lead = LEAD.exec(replaced);
	if (!lead) throw new Error("the rendered body does not start with a paragraph");
	return { lead: lead[1] as string, rest: replaced.slice(lead[0].length) };
}

// The small Markdown functions of articles and terms (shared contract §4.2): explicit H2 anchors `## Title {#id}`,
// value tokens `{{value:<id>}}`, and the checks on the source that make the build fail (an H1 in the body, an H2
// without an anchor, a bad or repeated anchor, a malformed token). Astro renders the Markdown as usual; the rendered
// HTML then goes through transformHtml(), which moves each `{#id}` into the heading's id, swaps tokens for their
// formatted values and splits off the first paragraph.

/** H2 anchors the templates use for their own blocks; a body section may not take them. */
export const TEMPLATE_ANCHORS: readonly string[] = ["key-points", "related", "trade"];
/** The Q&A section, when a body has one, is its last H2 (it sits right above the related block). */
export const FAQ_ANCHOR = "faq";

const ANCHOR = /^[a-z0-9-]+$/;
const TOKEN = /\{\{value:([a-z0-9.-]+)\}\}/g;
const ANY_TOKEN_START = /\{\{/g;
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

/** Reads the body of an article or term (the Markdown after the front matter) and lists every problem. */
export function analyzeMarkdown(body: string): MarkdownAnalysis {
	const lines = body.split(/\r?\n/);
	const headings: Heading[] = [];
	const problems: string[] = [];
	const sectionLines = new Map<string, number>();
	let fence: string | null = null;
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
		if (line.trim() === "") continue;
		if (!firstBlockSeen) {
			firstBlockSeen = true;
			if (BLOCK_START.test(line)) {
				problems.push(`line ${number}: the body must start with its first paragraph, not a heading, list, quote, table or code`);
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
	for (const fragment of malformed) problems.push(`malformed value token "${fragment}"; write {{value:<id>}}`);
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
const LEAD = /^\s*<p>([\s\S]*?)<\/p>/;
const TAG_OR_TEXT = /(<[^>]*>)/;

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
	const anchored = html.replace(HEADING, (whole, depth: string, _attributes: string | undefined, inner: string) => {
		const match = /^([\s\S]*?)\s*\{#([a-z0-9-]+)\}$/.exec(inner);
		if (!match) return whole;
		return `<h${depth} id="${match[2]}">${match[1]}</h${depth}>`;
	});
	const replaced = replaceTokens(anchored, output, true);
	if (/%7B%7Bvalue/i.test(replaced) || replaced.includes("{{value:")) {
		throw new Error("a value token sits where it cannot be replaced (a link address); keep tokens in text");
	}
	const lead = LEAD.exec(replaced);
	if (!lead) throw new Error("the rendered body does not start with a paragraph");
	return { lead: lead[1] as string, rest: replaced.slice(lead[0].length) };
}

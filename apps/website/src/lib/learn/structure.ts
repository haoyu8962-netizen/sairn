// The structure of an article's or a term's body, read off the HTML Astro renders (shared contract §4.2,
// content-format §6): one function for work package C's build (pages.ts) and work package F's content checker
// (scripts/content-rules/checker.mjs), so the two never disagree on a draft (integration round 1, decision 6). Only
// the rendered HTML is read, never the Markdown source: a heading written with character references, an escaped
// bracket or an underlined heading is judged by what it renders to.
//
// Raw HTML never reaches this function in a build: the Markdown plugin of markdown-options.mjs fails an article or a
// term that holds any, and the checker reports it. The HTML is the renderer's own (well-formed, no comments).
//
// Rules: no H1 anywhere; every H2 at the top level (not inside a quote, a list or any other element) with an explicit
// anchor `{#id}` at the end of its text (the last text of the heading, as applyAnchors() moves it); every explicit
// anchor, of an H2 or of an H3 to H6, of a-z, 0-9 and -, not one the template uses (TEMPLATE_ANCHORS), not qa-, not
// used twice; the Q&A section (#faq) last; no empty heading; the body opens with a paragraph that has visible text. A section is filled when it has visible text other
// than its subheadings.

import { decodeHtml, type HtmlPart, readParts, tokenizeHtml, UNSEEN, visibleText } from "./html.ts";

/** H2 anchors the templates use for their own blocks; a body section may not take them. */
export const TEMPLATE_ANCHORS: readonly string[] = ["key-points", "related", "trade"];
/** The Q&A section, when a body has one, is its last H2 (it sits right above the related block). */
export const FAQ_ANCHOR = "faq";

const ANCHOR = /^[a-z0-9-]+$/;
/** The `{#id}` at the end of a heading's inner HTML, any id (checked against ANCHOR afterwards). */
const TRAILING_ANCHOR = /^([\s\S]*?)\s*\{#([^{}<>]*)\}$/;

/**
 * The explicit anchor written at the end of a heading's inner HTML (as the renderer gives it), or null: `before` is
 * the inner HTML without it, `anchor` the id as written, and `moved` whether the build moves it into the heading's id
 * (an id of a-z, 0-9 and -; applyAnchors() of markdown.ts calls this function). A `{#…}` that is not moved stays in
 * the heading's text, where the reader sees it: `### Scope {#5%}`, `### Scope **{#500}**` (inside emphasis it is not
 * the end of the inner HTML). The content checker reads the heading after applyAnchors(), so it reads exactly that
 * text (integration round 2, F blocking 2 and C important 3).
 */
export function headingAnchor(inner: string): { before: string; anchor: string; moved: boolean } | null {
	const match = TRAILING_ANCHOR.exec(inner);
	if (match === null) return null;
	const anchor = match[2] as string;
	return { before: match[1] as string, anchor, moved: ANCHOR.test(anchor) };
}
const SUBHEADINGS = new Set(["h3", "h4", "h5", "h6"]);
const LISTS = new Set(["ul", "ol", "li", "menu"]);
const LEAD = /^\s*<p>([\s\S]*?)<\/p>/;

export interface StructureHeading {
	depth: number;
	/** The heading's visible text, without the `{#id}`. */
	text: string;
	/** The explicit anchor as written, or null when the heading has none. */
	anchor: string | null;
}

export interface RenderedStructure {
	problems: string[];
	/** Every H2 in document order, with its anchor (null when it has none or a bad one). */
	h2: StructureHeading[];
	/** The valid H2 anchors in body order. */
	anchors: string[];
	/** H2 anchors whose section has visible text other than subheadings. */
	filledSections: Set<string>;
}

function textOf(html: string): string {
	return decodeHtml(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

function containerOf(around: readonly string[]): string {
	if (around.includes("blockquote")) return "a quote";
	if (around.some((name) => LISTS.has(name))) return "a list";
	return `an HTML element (<${around.at(-1)}>)`;
}

interface Found {
	depth: number;
	inner: string;
	around: string[];
	start: number;
	end: number;
}

function headingsOf(parts: readonly HtmlPart[], open: readonly string[][]): Found[] {
	const headings: Found[] = [];
	for (const [index, part] of parts.entries()) {
		if (part.kind !== "tag" || part.closing || !/^h[1-6]$/.test(part.name)) continue;
		let depth = 0;
		let end = index + 1;
		for (; end < parts.length; end++) {
			const other = parts[end] as HtmlPart;
			if (other.kind !== "tag" || other.name !== part.name) continue;
			if (!other.closing) depth++;
			else if (depth === 0) break;
			else depth--;
		}
		const inner = parts
			.slice(index + 1, end)
			.filter((other) => other.kind !== "comment")
			.map((other) => other.raw)
			.join("");
		headings.push({ depth: Number(part.name[1]), inner, around: open[index] as string[], start: index, end });
	}
	return headings;
}

/** The structure of a rendered body and its problems (no file name, no line: the caller adds them). */
export function readRenderedStructure(html: string): RenderedStructure {
	const problems: string[] = [];
	const parts = tokenizeHtml(html).filter((part) => part.kind !== "comment");
	const body = parts.map((part) => part.raw).join("");
	const { open } = readParts(parts);
	const headings = headingsOf(parts, open);
	const h2: StructureHeading[] = [];
	const anchors: string[] = [];
	const sections: { anchor: string; from: number; to: number }[] = [];
	const seen = new Set<string>();

	if (body.replace(UNSEEN, "") === "") problems.push("the body is empty; it starts with the first paragraph");
	const h2s = headings.filter((heading) => heading.depth === 2);
	for (const heading of headings) {
		const explicit = headingAnchor(heading.inner);
		const text = textOf(explicit ? explicit.before : heading.inner);
		if (text.replace(UNSEEN, "") === "") problems.push(`an H${heading.depth} without text`);
		if (heading.depth === 1) {
			problems.push(`an H1 in the body ("${text}"), also inside a quote or list; the template writes the only H1 from title`);
			continue;
		}
		// Every heading's explicit anchor, H3 to H6 too, follows the rules of an H2's (integration round 2, C important
		// 3): a-z, 0-9 and -, not the template's, not qa-, and used once among all of them.
		let anchor: string | null = null;
		if (explicit) {
			if (!explicit.moved) problems.push(`anchor "${explicit.anchor}" may use only a-z, 0-9 and -`);
			else {
				anchor = explicit.anchor;
				if (TEMPLATE_ANCHORS.includes(anchor)) problems.push(`anchor "${anchor}" is reserved for the template (${TEMPLATE_ANCHORS.join(", ")})`);
				if (anchor.startsWith("qa-")) problems.push(`anchor "${anchor}": the qa- prefix is reserved for market Q&A anchors`);
				if (seen.has(anchor)) problems.push(`anchor "${anchor}" is used twice`);
				seen.add(anchor);
			}
		}
		if (heading.depth !== 2) continue;
		const record: StructureHeading = { depth: 2, text, anchor: null };
		h2.push(record);
		if (heading.around.length > 0) {
			problems.push(`an H2 inside ${containerOf(heading.around)} ("${text}"); write each H2 on its own line, outside quotes, lists and other blocks`);
		}
		if (!explicit) {
			problems.push(`an H2 without an anchor ("${text}"); write "## ${text} {#anchor-id}", the {#anchor-id} plain at the end of the heading`);
			continue;
		}
		if (anchor === null) continue;
		record.anchor = anchor;
		anchors.push(anchor);
		const next = h2s[h2s.indexOf(heading) + 1];
		sections.push({ anchor, from: heading.end + 1, to: next?.start ?? parts.length });
	}
	if (anchors.includes(FAQ_ANCHOR) && anchors.at(-1) !== FAQ_ANCHOR) problems.push(`the "${FAQ_ANCHOR}" section is the last H2 of the body`);

	const filledSections = new Set<string>();
	for (const section of sections) {
		const html = parts
			.slice(section.from, section.to)
			.map((part) => part.raw)
			.join("");
		if (visibleText(html, SUBHEADINGS) !== "") filledSections.add(section.anchor);
	}

	const lead = LEAD.exec(body);
	if (!lead) problems.push("the body does not start with a paragraph; the first block is the first paragraph (not a heading, list, quote, table or code)");
	else if (visibleText(lead[1] as string) === "") {
		problems.push("the first paragraph has no visible text (soft hyphens, zero-width characters and spaces are not text)");
	}
	return { problems, h2, anchors, filledSections };
}

/** The answers of a draft against its rendered structure: each anchor an H2 of the body, and its section filled. */
export function answerProblems(answers: readonly { group: string; anchor: string }[], structure: Pick<RenderedStructure, "anchors" | "filledSections">): string[] {
	const problems: string[] = [];
	for (const answer of answers) {
		if (!structure.anchors.includes(answer.anchor)) problems.push(`answers: anchor "${answer.anchor}" (${answer.group}) is not an H2 of the body`);
		else if (!structure.filledSections.has(answer.anchor)) problems.push(`answers: section "${answer.anchor}" (${answer.group}) has no content`);
	}
	return problems;
}

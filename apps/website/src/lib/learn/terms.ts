// Links the first mention of each glossary term in a page body (wp-c "页面必须满足的结构"): to the term's page, or,
// for a term that has its own article, to that article's section (glossary pointers). Only targets generated in the
// page's language are passed in, so a term whose target is not generated there stays plain text. The body is read
// as HTML (html.ts), never matched with a pattern on the raw source: links go into text only, never into an attribute
// value, a comment, or a link, heading, code, pre, kbd, samp, script or style element. Mentions are found in the
// visible text (html.ts: decoded, no comments, no hidden elements, no unseen characters), and the link goes around
// the raw HTML of that text.

import { decodeHtml, type HtmlPart, readParts, tokenizeHtml, VOID_ELEMENTS } from "./html.ts";

export interface TermTarget {
	/** Names in this language, the term's title first; the longest name that matches wins. */
	names: readonly string[];
	href: string;
}

const SKIP = new Set(["a", "h1", "h2", "h3", "h4", "h5", "h6", "code", "pre", "script", "style", "kbd", "samp", "template"]);
/** Languages written with spaces between words: a name must not sit inside a longer word. */
const WORD_BOUNDARY_LOCALES = new Set(["en", "es", "fr", "de", "hi"]);

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Characters a reader does not see inside a word: soft hyphen, zero-width characters, bidi marks. */
const IGNORABLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/u;
const IGNORABLES = /[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;

/** A name as the visible text has it: unseen characters (a soft hyphen in an alias) dropped, spaces collapsed. */
function readableName(name: string): string {
	return name.replace(IGNORABLES, "").trim();
}

/**
 * A name matches the reader's text: any run of spaces (a no-break space, a line break) where the name has a space;
 * a name is compared the way the text is read, without unseen characters. Null when no name has visible text.
 */
function matcher(names: readonly string[], locale: string): RegExp | null {
	const readable = names.map(readableName).filter((name) => name !== "");
	if (readable.length === 0) return null;
	const alternatives = readable
		.sort((a, b) => b.length - a.length)
		.map((name) => name.split(/\s+/u).map(escapeRegExp).join("\\s+"))
		.join("|");
	if (WORD_BOUNDARY_LOCALES.has(locale)) {
		return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}])`, "iu");
	}
	return new RegExp(`(?:${alternatives})`, "iu");
}

/** Inline formatting a mention may run across (`funding <em>rate</em>`); every other tag separates words. */
const INLINE = new Set(["em", "strong", "b", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup", "span", "bdi", "bdo", "abbr", "dfn", "var"]);
const SEPARATOR = "\u0000";
const REFERENCE = /^&(?:#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[A-Za-z][A-Za-z0-9]*;?)/;

interface Tag {
	name: string;
	closing: boolean;
}

function tagOf(part: HtmlPart | undefined): Tag | null {
	return part?.kind === "tag" ? { name: part.name, closing: part.closing } : null;
}

/** A text part as the reader sees it: references decoded, unseen characters dropped, and where each one came from. */
interface Segment {
	part: number;
	/** Where the part's text starts in the stream. */
	start: number;
	length: number;
	/** offsets[i]: the offset in the raw part of the i-th character of the part's stream text; offsets[length] is its end. */
	offsets: number[];
}

function readable(raw: string): { text: string; offsets: number[] } {
	let text = "";
	const offsets: number[] = [];
	let at = 0;
	while (at < raw.length) {
		const match = REFERENCE.exec(raw.slice(at));
		// A reference the decoder does not know is shown as typed, character by character.
		const reference = match && decodeHtml(match[0]) !== match[0] ? match[0] : null;
		const length = reference ? reference.length : (raw.codePointAt(at) as number) > 0xffff ? 2 : 1;
		const shown = reference ? decodeHtml(reference) : raw.slice(at, at + length);
		for (const character of shown) {
			if (IGNORABLE.test(character)) continue;
			for (let unit = 0; unit < character.length; unit++) offsets.push(at);
			text += character;
		}
		at += length;
	}
	offsets.push(raw.length);
	return { text, offsets };
}

/**
 * `html` with the first mention of each term wrapped in a link; each term links at most once per page. The mention is
 * looked for in the visible text: character references decoded (`&nbsp;` is a space), soft hyphens and zero-width
 * characters left out, comments and hidden elements as if they were not there, across inline formatting. When the
 * first one cannot be wrapped as a whole (`funding <em>rate is</em>`: the link would cut the emphasis in two), the
 * term is not linked at all on the page, never at a later mention.
 */
export function linkFirstMentions(html: string, terms: readonly TermTarget[], locale: string): string {
	const pending = terms
		.map((term) => ({ href: term.href, pattern: matcher(term.names, locale) }))
		.filter((term): term is { href: string; pattern: RegExp } => term.pattern !== null);
	if (pending.length === 0) return html;
	// parts alternate text (even indices, possibly "") and markup (odd: a tag or a comment), as html.ts reads them.
	const tokens = tokenizeHtml(html);
	const { shown: tokenShown } = readParts(tokens);
	const parts: string[] = [""];
	const markup: (HtmlPart | undefined)[] = [undefined];
	const shown: boolean[] = [true];
	for (const [index, token] of tokens.entries()) {
		if (token.kind === "text") {
			parts[parts.length - 1] += token.raw;
			shown[parts.length - 1] = tokenShown[index] as boolean;
			continue;
		}
		parts.push(token.raw, "");
		markup.push(token, undefined);
		shown.push(tokenShown[index] as boolean, true);
	}
	// The visible text: text parts outside skipped elements, joined across inline tags, comments and hidden text;
	// anything else separates.
	let stream = "";
	const segments: Segment[] = [];
	const stack: string[] = [];
	for (const [index, part] of parts.entries()) {
		if (index % 2 === 1) {
			const tag = tagOf(markup[index]);
			if (tag === null) continue;
			if (tag.closing) {
				const at = stack.lastIndexOf(tag.name);
				if (at >= 0) stack.splice(at);
			} else if (SKIP.has(tag.name) && !VOID_ELEMENTS.has(tag.name)) {
				stack.push(tag.name);
			}
			if (!INLINE.has(tag.name) || stack.length > 0) stream += SEPARATOR;
			continue;
		}
		if (stack.length > 0) {
			stream += SEPARATOR;
			continue;
		}
		if (!shown[index]) continue;
		const { text, offsets } = readable(part);
		segments.push({ part: index, start: stream.length, length: text.length, offsets });
		stream += text;
	}

	const insertions: { part: number; offset: number; text: string; order: number }[] = [];
	let from = 0;
	for (;;) {
		let best: { at: number; length: number; term: number } | null = null;
		for (const [term, { pattern }] of pending.entries()) {
			const match = pattern.exec(stream.slice(from));
			if (match && match[0] !== "" && (best === null || from + match.index < best.at)) {
				best = { at: from + match.index, length: match[0].length, term };
			}
		}
		if (best === null) break;
		const { href } = pending.splice(best.term, 1)[0] as { href: string };
		from = best.at + best.length;
		const span = wrapSpan(parts, markup, segments, best.at, from);
		if (span === null) continue;
		insertions.push({ ...span.open, text: `<a href="${href}">`, order: 0 }, { ...span.close, text: "</a>", order: 1 });
	}
	insertions.sort((a, b) => b.part - a.part || b.offset - a.offset || a.order - b.order);
	for (const { part, offset, text } of insertions) {
		const value = parts[part] as string;
		parts[part] = value.slice(0, offset) + text + value.slice(offset);
	}
	return parts.join("");
}

type Point = { part: number; offset: number };

/**
 * Where a link around stream[start, end) opens and closes, so that the tags inside it are balanced; null if none.
 * Comments and text with nothing visible right outside the mention are no obstacle: the link may take them in to
 * reach the end tag of an element the mention opened (`funding <em>rate<!-- note --></em>`), or the start tag of one
 * it closes.
 */
function wrapSpan(
	parts: string[],
	markup: readonly (HtmlPart | undefined)[],
	segments: readonly Segment[],
	start: number,
	end: number,
): { open: Point; close: Point } | null {
	const length = (part: number) => (parts[part] as string).length;
	const locate = (position: number, atEnd: boolean): Point => {
		for (const segment of segments) {
			const inside = atEnd
				? position > segment.start && position <= segment.start + segment.length
				: position >= segment.start && position < segment.start + segment.length;
			if (!inside) continue;
			const index = position - segment.start;
			// At either end of the part, the whole part (unseen characters and all) is on the link's side.
			if (!atEnd && index === 0) return { part: segment.part, offset: 0 };
			if (atEnd && index === segment.length) return { part: segment.part, offset: length(segment.part) };
			return { part: segment.part, offset: segment.offsets[index] as number };
		}
		throw new Error("a term mention outside the text");
	};
	/** A comment, or a text part a reader sees nothing of. */
	const transparent = (part: number) =>
		part % 2 === 1 ? markup[part]?.kind === "comment" : readable(parts[part] as string).text === "";
	const balance = (first: number, last: number) => {
		const opened: string[] = [];
		const unopened: string[] = [];
		for (let index = first; index <= last; index++) {
			const tag = index % 2 === 1 ? tagOf(markup[index]) : null;
			if (!tag || VOID_ELEMENTS.has(tag.name)) continue;
			if (!tag.closing) opened.push(tag.name);
			else if (opened.at(-1) === tag.name) opened.pop();
			else unopened.push(tag.name);
		}
		return { opened, unopened };
	};
	const open = locate(start, false);
	const close = locate(end, true);
	if (open.part === close.part) return { open, close };
	let first = open.part + 1;
	let last = close.part - 1;
	let state = balance(first, last);
	// Take in the end tags right after the mention that close what it opened.
	let closeAt: Point = close;
	while (state.opened.length > 0 && closeAt.offset === length(closeAt.part)) {
		const next = closeAt.part + 1;
		if (next >= parts.length) break;
		if (transparent(next)) {
			closeAt = { part: next, offset: length(next) };
			continue;
		}
		const tag = tagOf(markup[next]);
		if (!tag?.closing || tag.name !== state.opened.at(-1)) break;
		last = next;
		closeAt = { part: next, offset: length(next) };
		state = balance(first, last);
	}
	// And the start tags right before it that open what it closes.
	let openAt: Point = open;
	while (state.unopened.length > 0 && openAt.offset === 0) {
		const previous = openAt.part - 1;
		if (previous < 0) break;
		if (transparent(previous)) {
			openAt = { part: previous, offset: 0 };
			continue;
		}
		const tag = tagOf(markup[previous]);
		if (!tag || tag.closing || tag.name !== state.unopened[0]) break;
		first = previous;
		openAt = { part: previous, offset: 0 };
		state = balance(first, last);
	}
	if (state.opened.length > 0 || state.unopened.length > 0) return null;
	return { open: openAt, close: closeAt };
}

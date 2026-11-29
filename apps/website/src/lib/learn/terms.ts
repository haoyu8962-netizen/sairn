// Links the first mention of each glossary term in a page body (wp-c "页面必须满足的结构"): to the term's page, or,
// for a term that has its own article, to that article's section (glossary pointers). Only targets generated in the
// page's language are passed in, so a term whose target is not generated there stays plain text. Text inside links,
// headings, code and the page's own term is never linked.

export interface TermTarget {
	/** Names in this language, the term's title first; the longest name that matches wins. */
	names: readonly string[];
	href: string;
}

const SKIP = new Set(["a", "h1", "h2", "h3", "h4", "h5", "h6", "code", "pre", "script", "style", "kbd", "samp"]);
/** Languages written with spaces between words: a name must not sit inside a longer word. */
const WORD_BOUNDARY_LOCALES = new Set(["en", "es", "fr", "de", "hi"]);

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function entityText(name: string): string {
	return name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function matcher(names: readonly string[], locale: string): RegExp {
	const alternatives = [...names]
		.sort((a, b) => b.length - a.length)
		.map((name) => escapeRegExp(entityText(name)))
		.join("|");
	if (WORD_BOUNDARY_LOCALES.has(locale)) {
		return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}])`, "iu");
	}
	return new RegExp(`(?:${alternatives})`, "iu");
}

/** Inline formatting a mention may run across (`funding <em>rate</em>`); every other tag separates words. */
const INLINE = new Set(["em", "strong", "b", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup", "span", "bdi", "bdo", "abbr", "dfn", "var"]);
const SEPARATOR = "\u0000";

interface Tag {
	name: string;
	closing: boolean;
}

function tagOf(part: string): Tag | null {
	const tag = /^<\s*(\/)?\s*([a-zA-Z0-9]+)/.exec(part);
	return tag ? { name: (tag[2] as string).toLowerCase(), closing: tag[1] !== undefined } : null;
}

/**
 * `html` with the first mention of each term wrapped in a link; each term links at most once per page. The mention is
 * looked for in the text as a reader sees it, across inline formatting; when the first one cannot be wrapped as a
 * whole (`funding <em>rate is</em>`: the link would cut the emphasis in two), the term is not linked at all, never at a
 * later mention.
 */
export function linkFirstMentions(html: string, terms: readonly TermTarget[], locale: string): string {
	const pending = terms
		.filter((term) => term.names.length > 0)
		.map((term) => ({ href: term.href, pattern: matcher(term.names, locale) }));
	if (pending.length === 0) return html;
	const parts = html.split(/(<[^>]*>)/);
	// The readable text: text parts outside skipped elements, joined across inline tags; anything else separates.
	let stream = "";
	const starts = new Map<number, number>();
	const stack: string[] = [];
	for (const [index, part] of parts.entries()) {
		if (index % 2 === 1) {
			const tag = tagOf(part);
			if (tag?.closing) {
				const at = stack.lastIndexOf(tag.name);
				if (at >= 0) stack.splice(at);
			} else if (tag && !part.endsWith("/>") && SKIP.has(tag.name)) {
				stack.push(tag.name);
			}
			if (!tag || !INLINE.has(tag.name) || stack.length > 0) stream += SEPARATOR;
			continue;
		}
		if (stack.length > 0) {
			stream += SEPARATOR;
			continue;
		}
		starts.set(index, stream.length);
		stream += part;
	}

	const insertions: { part: number; offset: number; text: string; order: number }[] = [];
	let from = 0;
	for (;;) {
		let best: { at: number; length: number; term: number } | null = null;
		for (const [term, { pattern }] of pending.entries()) {
			const match = pattern.exec(stream.slice(from));
			if (match && (best === null || from + match.index < best.at)) best = { at: from + match.index, length: match[0].length, term };
		}
		if (best === null) break;
		const { href } = pending.splice(best.term, 1)[0] as { href: string };
		from = best.at + best.length;
		const span = wrapSpan(parts, starts, best.at, from);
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

/** Where a link around stream[start, end) opens and closes, so that the tags inside it are balanced; null if none. */
function wrapSpan(parts: string[], starts: ReadonlyMap<number, number>, start: number, end: number): { open: Point; close: Point } | null {
	const locate = (position: number, atEnd: boolean): Point => {
		for (const [part, offset] of starts) {
			const length = (parts[part] as string).length;
			if (atEnd ? position > offset && position <= offset + length : position >= offset && position < offset + length) {
				return { part, offset: position - offset };
			}
		}
		throw new Error("a term mention outside the text");
	};
	const open = locate(start, false);
	const close = locate(end, true);
	if (open.part === close.part) return { open, close };
	const balance = (first: number, last: number) => {
		const opened: string[] = [];
		let unopened = 0;
		for (let index = first; index <= last; index++) {
			if (index % 2 === 0) continue;
			const tag = tagOf(parts[index] as string);
			if (!tag) continue;
			if (!tag.closing) opened.push(tag.name);
			else if (opened.at(-1) === tag.name) opened.pop();
			else unopened++;
		}
		return { opened, unopened };
	};
	let first = open.part + 1;
	let last = close.part - 1;
	let state = balance(first, last);
	// Take in the tags right outside the mention that close what it opened, or open what it closes.
	let closeAt: Point = close;
	while (state.opened.length > 0 && closeAt.offset === (parts[closeAt.part] as string).length) {
		const next = closeAt.part + 1;
		const tag = tagOf(parts[next] ?? "");
		if (!tag?.closing || tag.name !== state.opened.at(-1)) break;
		last = next;
		closeAt = { part: next, offset: (parts[next] as string).length };
		state = balance(first, last);
		if ((parts[next + 1] ?? "") === "" && state.opened.length > 0) closeAt = { part: next + 1, offset: 0 };
	}
	let openAt: Point = open;
	while (state.unopened > 0 && openAt.offset === 0) {
		const previous = openAt.part - 1;
		const tag = tagOf(parts[previous] ?? "");
		if (!tag || tag.closing) break;
		first = previous;
		openAt = { part: previous, offset: 0 };
		state = balance(first, last);
		if ((parts[previous - 1] ?? "") === "" && state.unopened > 0) openAt = { part: previous - 1, offset: 0 };
	}
	if (state.opened.length > 0 || state.unopened > 0) return null;
	return { open: openAt, close: closeAt };
}

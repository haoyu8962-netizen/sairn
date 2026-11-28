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

/** `html` with the first mention of each term wrapped in a link; each term links at most once per page. */
export function linkFirstMentions(html: string, terms: readonly TermTarget[], locale: string): string {
	const pending = terms
		.filter((term) => term.names.length > 0)
		.map((term) => ({ href: term.href, pattern: matcher(term.names, locale) }));
	if (pending.length === 0) return html;
	const stack: string[] = [];
	const parts = html.split(/(<[^>]*>)/);
	for (const [index, part] of parts.entries()) {
		if (part.startsWith("<")) {
			const tag = /^<\s*(\/)?\s*([a-zA-Z0-9]+)/.exec(part);
			if (!tag) continue;
			const name = (tag[2] as string).toLowerCase();
			if (tag[1]) {
				const at = stack.lastIndexOf(name);
				if (at >= 0) stack.splice(at);
			} else if (!part.endsWith("/>") && SKIP.has(name)) {
				stack.push(name);
			}
			continue;
		}
		if (stack.length > 0 || part === "") continue;
		parts[index] = linkInText(part, pending);
	}
	return parts.join("");
}

function linkInText(text: string, pending: { href: string; pattern: RegExp }[]): string {
	let output = "";
	let rest = text;
	for (;;) {
		let best: { at: number; length: number; term: number } | null = null;
		for (const [term, { pattern }] of pending.entries()) {
			const match = pattern.exec(rest);
			if (match && (best === null || match.index < best.at)) best = { at: match.index, length: match[0].length, term };
		}
		if (best === null) return output + rest;
		const { href } = pending.splice(best.term, 1)[0] as { href: string };
		output += `${rest.slice(0, best.at)}<a href="${href}">${rest.slice(best.at, best.at + best.length)}</a>`;
		rest = rest.slice(best.at + best.length);
	}
}

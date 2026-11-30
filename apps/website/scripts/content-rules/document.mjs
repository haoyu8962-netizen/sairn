// Reads a rendered draft body (render.mjs) the way a browser shows it (work package F, 2026-11-29). Every rule that
// looks at a draft's body reads this one model:
//
//   prose      the text a reader sees: shown (visible.mjs), inline code and code blocks included (a reader sees them;
//              shared contract §4.2, 2026-11-30, integration round 3, C blocking); character references decoded by the
//              parser, runs of white space read as one space (each line of a <pre> its own line), a line break
//              between block elements (a sentence boundary);
//              the start number an author gave an ordered list (`24. First item.` renders <ol start="24">); a
//              link's or an image's `title` (a tooltip) and an image's `alt` (shown in the image's place when it does
//              not load, and read out), each on a line of its own after the block that holds it. The
//              HTML is read after work package C's applyAnchors() (the checker calls it): a heading's `{#id}` the
//              build moves into the id is gone, and any `{#…}` it leaves is text the reader sees
//   all        every text node, shown or not, code included, with the same block boundaries: value tokens are read
//              here, because work package C replaces them wherever they are in the rendered HTML
//   headings   h1–h6 with their explicit anchor and whether they sit in a quote or a list (the structure verdicts are
//              work package C's functions on the rendered HTML, structure.mjs; these records give sections and lines)
//   sections   the lead and one section per <h2>, in document order, each with its range of `prose` and `all`
//   links      a[href], area[href] and img[src], each with its section
//
// Each character of `prose` and `all` knows its file line. The renderer gives no source positions, so every text
// node is found in the Markdown source by its letters and digits (punctuation, which smart punctuation and character
// references change, is not compared), searching forward from the previous node. A node that cannot be found takes
// the line after the previous one's; the line is for the report only, never for a decision.

import { domSummary, domView, isClosedDetails, ownHiding } from "./visible.mjs";

/** Elements a browser lays out as blocks (or table cells and rows): a sentence never runs across their boundary. */
export const BLOCK_ELEMENTS = new Set([
	"address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "dialog", "div", "dl", "dt",
	"fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr",
	"li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr",
	"ul", "menu",
]);

const SKELETON_CHAR = /[\p{L}\p{N}]/u;

/** Finds text of the rendered body in the Markdown source, forward from the last find. */
class SourceLocator {
	constructor(body, bodyLine) {
		this.body = body;
		this.bodyLine = bodyLine;
		this.skeleton = "";
		this.index = [];
		for (let i = 0; i < body.length; ) {
			const char = String.fromCodePoint(body.codePointAt(i));
			if (SKELETON_CHAR.test(char)) {
				this.skeleton += char;
				for (let unit = 0; unit < char.length; unit += 1) this.index.push(i + unit);
			}
			i += char.length;
		}
		this.cursor = 0;
		this.lineStarts = [0];
		for (let i = 0; i < body.length; i += 1) if (body.charCodeAt(i) === 10) this.lineStarts.push(i + 1);
	}

	/** The file line of a source index. */
	lineOfIndex(index) {
		let low = 0;
		let high = this.lineStarts.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.lineStarts[middle] <= index) low = middle;
			else high = middle - 1;
		}
		return this.bodyLine + low;
	}

	/** The file line where `text` (one line of rendered text) starts in the source, or null. */
	find(text) {
		let needle = "";
		for (const char of text) if (SKELETON_CHAR.test(char)) needle += char;
		if (needle === "") return null;
		for (const from of [this.cursor, 0]) {
			for (const length of [48, 24, 12, 6, 3, 1]) {
				const part = needle.slice(0, length);
				if (length > part.length && length !== 48) continue;
				const at = this.skeleton.indexOf(part, from);
				if (at >= 0) {
					if (from === this.cursor) this.cursor = at + part.length;
					return this.lineOfIndex(this.index[at]);
				}
			}
		}
		return null;
	}

	/** The line of the source text at `line` (a file line), "" when out of range. */
	sourceLine(line) {
		const index = line - this.bodyLine;
		if (index < 0 || index >= this.lineStarts.length) return "";
		const end = index + 1 < this.lineStarts.length ? this.lineStarts[index + 1] - 1 : this.body.length;
		return this.body.slice(this.lineStarts[index], end);
	}
}

/** A growing text with a file line for each character. */
class LinedText {
	constructor() {
		this.text = "";
		this.lines = [];
	}

	push(chunk, line) {
		this.text += chunk;
		for (let i = 0; i < chunk.length; i += 1) this.lines.push(typeof line === "function" ? line(i) : line);
	}

	/** A block boundary: a line break unless the text is empty or already ends with one. */
	boundary(line) {
		if (this.text === "" || this.text.endsWith("\n")) return;
		this.text = this.text.replace(/ +$/, "");
		this.lines.length = this.text.length;
		this.push("\n", line);
	}

	truncate(length) {
		this.text = this.text.slice(0, length);
		this.lines.length = length;
	}

	lineAt(index) {
		return this.lines[Math.min(Math.max(index, 0), this.lines.length - 1)] ?? null;
	}
}

/**
 * The model of a rendered body. `fragment` is the parsed HTML (render.mjs parseFragment), `body` the Markdown source
 * after the front matter and `bodyLine` its first file line.
 */
export function readRendered(fragment, { body, bodyLine }) {
	const locator = new SourceLocator(body, bodyLine);
	const prose = new LinedText();
	const all = new LinedText();
	const headings = [];
	const links = [];
	const sections = [{ anchor: "", heading: null, proseStart: 0, allStart: 0 }];
	let lastLine = bodyLine;
	let firstElement = null;
	// The `title` and `alt` text of the elements of the current block, read after it (integration round 2 gate):
	// `[risk](/risk/ "No KYC 500")` and `![No KYC 2025](/a.png)` show their words to the reader. They wait for the
	// block's end, so the sentence they sit in is not split.
	const attributeTexts = [];
	const flushAttributes = () => {
		for (const { text, line } of attributeTexts.splice(0)) {
			prose.boundary(line);
			prose.push(text, line);
			prose.boundary(line);
		}
	};

	const lineFor = (node) => {
		const parts = node.data.split("\n");
		const k = parts.findIndex((part) => [...part].some((char) => SKELETON_CHAR.test(char)));
		if (k < 0) return lastLine;
		const found = locator.find(parts[k]);
		return found === null ? lastLine : Math.max(bodyLine, found - k);
	};

	const visit = (node, state) => {
		if (node.nodeType === 3) {
			const start = lineFor(node);
			const data = node.data;
			const lineOf = (i) => start + (data.slice(0, i).match(/\n/g)?.length ?? 0);
			lastLine = lineOf(data.length);
			all.push(data, lineOf);
			if (!state.hidden) {
				// White space runs read as one space (CSS white-space: normal); none at the start of a block. In a <pre>,
				// a line break ends a line the reader sees, so it is a sentence boundary there.
				let chunk = "";
				let chunkLines = [];
				const flush = () => {
					const lines = chunkLines;
					prose.push(chunk, (i) => lines[i]);
					chunk = "";
					chunkLines = [];
				};
				for (let i = 0; i < data.length; i += 1) {
					const char = data[i];
					if (state.pre && (char === "\n" || char === "\r")) {
						flush();
						prose.boundary(lineOf(i));
						continue;
					}
					if (/[ \t\n\r\f]/.test(char)) {
						const previous = chunk === "" ? prose.text.at(-1) : chunk.at(-1);
						if (previous === undefined || previous === " " || previous === "\n") continue;
						chunk += " ";
					} else chunk += char;
					chunkLines.push(lineOf(i));
				}
				flush();
			}
			return;
		}
		if (node.nodeType !== 1) return;
		const element = node;
		const view = domView(element);
		const tag = view.tag;
		if (firstElement === null && state.depth === 0) firstElement = element;
		const hidden = state.hidden || Boolean(ownHiding(view));
		const block = BLOCK_ELEMENTS.has(tag);
		const heading = /^h[1-6]$/.test(tag) ? { depth: Number(tag[1]), element } : null;
		if (heading && heading.depth === 2) {
			sections.push({ anchor: null, heading: null, proseStart: prose.text.length, allStart: all.text.length });
		}
		// A hidden element is taken out before the text is split at block boundaries, as innerText does:
		// `N<div hidden>x</div>o` reads "No" (integration round 1, F blocking 1).
		if (block) {
			if (!hidden) prose.boundary(lastLine);
			all.boundary(lastLine);
		}
		// The list's first number, when the author wrote one other than 1: the reader sees it (integration round 2, F
		// minor 1). Its own line of the prose, so the number rules read it in its section.
		if (tag === "ol" && element.hasAttribute("start") && !hidden) {
			prose.push(`${element.getAttribute("start")}.`, lastLine);
			prose.boundary(lastLine);
		}
		if (!hidden) {
			for (const name of tag === "img" ? ["alt", "title"] : ["title"]) {
				const text = element.getAttribute(name)?.replace(/\s+/g, " ").trim();
				if (text) attributeTexts.push({ text, line: lastLine });
			}
		}
		const allFrom = all.text.length;
		const headingLineBefore = lastLine;
		if (tag === "a" || tag === "area") {
			if (element.hasAttribute("href")) links.push({ href: element.getAttribute("href"), section: sections.length - 1, line: lastLine });
		}
		if (tag === "img" && element.hasAttribute("src")) links.push({ href: element.getAttribute("src"), section: sections.length - 1, line: lastLine });
		const next = { hidden, pre: state.pre || tag === "pre", depth: state.depth + 1, quote: state.quote || tag === "blockquote", list: state.list || tag === "li" };
		const children = [...element.childNodes];
		const summary = isClosedDetails(view) ? domSummary(element) : null;
		for (const child of children) {
			const closed = isClosedDetails(view) && child !== summary;
			visit(child, closed ? { ...next, hidden: true } : next);
		}
		if (heading) {
			const line = all.lines[allFrom] ?? headingLineBefore;
			// The anchors are work package C's reading (structure.ts); the checker gives each section its anchor.
			const record = {
				depth: heading.depth,
				text: element.textContent.replace(/\s+/g, " ").trim(),
				anchor: null,
				line,
				inQuote: state.quote,
				inList: state.list,
				hidden,
				idAttribute: element.getAttribute("id"),
			};
			headings.push(record);
			if (heading.depth === 2) {
				const section = sections.at(-1);
				section.heading = record;
				section.anchor = record.anchor ?? `#line-${line}`;
			}
		}
		if (block) {
			if (!hidden) prose.boundary(lastLine);
			all.boundary(lastLine);
			flushAttributes();
		}
	};
	for (const child of [...fragment.childNodes]) visit(child, { hidden: false, pre: false, depth: 0, quote: false, list: false });
	flushAttributes();

	for (const [index, section] of sections.entries()) {
		const following = sections[index + 1];
		section.proseEnd = following ? following.proseStart : prose.text.length;
		section.allEnd = following ? following.allStart : all.text.length;
	}
	return {
		prose,
		all,
		headings,
		sections,
		links,
		firstElement,
		empty: fragment.textContent.trim() === "" && firstElement === null,
		sourceLine: (line) => locator.sourceLine(line),
	};
}

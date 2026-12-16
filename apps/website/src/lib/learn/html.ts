// A small HTML reader for the rendered bodies of articles and terms, the way a browser tokenizes them: comments,
// start and end tags (quoted attribute values may hold `>` and `<`), and text; character references decoded the way a
// browser decodes them (decodeHtml()). On top of it, "visible text" (content-format §6.1). Which elements hide their
// content is decided by work package F's definition, scripts/content-rules/visible.mjs (ownHiding, isClosedDetails),
// which the content checker and the built-page tests use too: one definition for the build, the checker and the dist
// tests (integration seam l, 2026-11-29). This file only walks the tag sequence with it:
//   - an element that hides itself (the `hidden` attribute, aria-hidden="true", the `sr-only` class, a closed
//     <dialog>, <script>, <style>, <template>, <noscript>) hides everything in it;
//   - inside a <details> without `open` only its first <summary> is shown.
// A `style` attribute is not read (the content security policy blocks inline styles; integration round 1). The
// bodies hold no raw HTML at all (markdown-options.mjs fails a draft that has some), so what this reads is the
// Markdown renderer's own output.
// visible.mjs lives outside src/, which Tailwind does not scan (global.css @source), so its CSS words do not reach
// the shared stylesheet. Comments are not text, and neither are spaces, format and default-ignorable characters
// (soft hyphen, zero-width characters, bidi marks) and controls. Style sheets are not read.

import { isClosedDetails, ownHiding } from "../../../scripts/content-rules/visible.mjs";
import { rawHtmlNodes } from "../../../markdown-options.mjs";
import ENTITIES from "./html-entities.json" with { type: "json" };

/**
 * The HTML standard's named character references (all 2,231 of them; html-entities.json, generated from the decode
 * tree of the `entities` package the HTML parsers use and checked against jsdom's parser): `names` maps each name to
 * its characters, `legacy` lists the names a browser also reads without the `;` (integration round 2, C important 4:
 * a market Q&A shows `A &copy; B` as "A © B").
 */
const NAMES: Record<string, string> = ENTITIES.names;
const LEGACY = new Set<string>(ENTITIES.legacy);
const LONGEST_NAME = Math.max(...Object.keys(NAMES).map((name) => name.length));
/** The numeric references a browser reads as Windows-1252 (HTML standard, "numeric character reference end state"). */
const WINDOWS_1252: Record<number, number> = {
	0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6,
	0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c,
	0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
	0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};
const REFERENCE = /&(?:#[xX]([0-9a-fA-F]+);?|#([0-9]+);?|([A-Za-z0-9]+)(;?))/g;

function codePoint(digits: string, radix: number): string {
	const value = digits.replace(/^0+/, "").length > 8 ? Number.POSITIVE_INFINITY : Number.parseInt(digits, radix);
	if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "\uFFFD";
	return String.fromCodePoint(WINDOWS_1252[value] ?? value);
}

/**
 * `text` (HTML text, or an attribute value with `attribute`) with its character references decoded as a browser's
 * parser decodes them: numeric references (Windows-1252 for 0x80–0x9F, U+FFFD for 0, surrogates and values above
 * U+10FFFF), and named ones by the standard's table: a name with its `;`, or else the longest legacy name the run of
 * letters and digits starts with, without the `;` (in an attribute value not when a letter, a digit or `=` follows).
 */
export function decodeHtml(text: string, { attribute = false }: { attribute?: boolean } = {}): string {
	if (!text.includes("&")) return text;
	return text.replace(
		REFERENCE,
		(whole, hex: string | undefined, decimal: string | undefined, run: string | undefined, semicolon: string | undefined, offset: number) => {
			if (hex !== undefined) return codePoint(hex, 16);
			if (decimal !== undefined) return codePoint(decimal, 10);
			const name = run as string;
			if (semicolon === ";" && Object.hasOwn(NAMES, name)) return NAMES[name] as string;
			for (let length = Math.min(name.length, LONGEST_NAME); length > 0; length--) {
				const prefix = name.slice(0, length);
				if (!LEGACY.has(prefix)) continue;
				const next = length < name.length ? name[length] : semicolon === ";" ? ";" : text[offset + whole.length];
				if (attribute && next !== undefined && /[A-Za-z0-9=]/.test(next)) return whole;
				return `${NAMES[prefix]}${name.slice(length)}${semicolon}`;
			}
			return whole;
		},
	);
}

// Raw HTML as CommonMark defines it (spec 0.31.2, "Raw HTML"), as a pattern: an open tag, a closing tag, a comment, a
// processing instruction, a declaration or a CDATA section, each complete. Neither C nor F judges with it any more
// (rawHtmlIn() below asks the Markdown parser), nor does work package D's catalog check (src/lib/markets/qa.ts, which
// calls rawHtmlIn() since the merge of integration round 3); it is kept for the tests that compare with it.
const WS = "[ \\t\\n\\r\\f\\v]";
const ASCII_NAME = "[A-Za-z][A-Za-z0-9-]*";
const ASCII_ATTRIBUTE = "[A-Za-z_:][A-Za-z0-9_.:-]*";
const VALUE = `(?:[^ \\t\\n\\r\\f\\v"'=<>\`]+|'[^']*'|"[^"]*")`;
const rawHtml = (name: string, attribute: string) =>
	new RegExp(
		[
			`<${name}(?:${WS}+${attribute}(?:${WS}*=${WS}*${VALUE})?)*${WS}*/?>`,
			`</${name}${WS}*>`,
			"<!--(?:>|->|[\\s\\S]*?-->)",
			"<\\?[\\s\\S]*?\\?>",
			"<![A-Za-z][^>]*>",
			"<!\\[CDATA\\[[\\s\\S]*?\\]\\]>",
		].join("|"),
		"u",
	);

/** CommonMark's inline raw HTML as a pattern: `<b>`, `</b>`, `<br/>`, `<img src=x>`, `<!-- note -->`, `<!DOCTYPE html>`. */
export const RAW_HTML_IN_TEXT = rawHtml(ASCII_NAME, ASCII_ATTRIBUTE);

/**
 * The first raw HTML in `text`, or null, by the judgment an article's body gets in the build: an `html` node of the
 * Markdown tree that Sätteri, the website's Markdown processor, parses with the website's settings
 * (markdown-options.mjs rawHtmlNodes(), the parse rawHtmlPlugin() reads). A market Q&A's question and answer are
 * judged by it (shared contract §5; integration round 3, C important 3): C's schema, F's checker and D's catalog
 * check (src/lib/markets/qa.ts) call it. `<div title==value>` (an HTML block) is HTML; `x <y ≤ z > w`, `Compare <日本語>.` and
 * `<x-café>Note</x-café>` (a tag name is ASCII in CommonMark) are text, which the page prints as written.
 */
export function rawHtmlIn(text: string): string | null {
	// The leading white space of a line is not read: a Q&A is plain text, shown as written, so indentation cannot turn
	// HTML into an indented code block (`    <div title==value>`, `\t<!-- note -->`), and C's schema, which trims, and
	// F's checker, which does not, judge the same text (integration round 3 check, C important 1).
	// Any white space but a line break, U+00A0 included, as the schema's trim() removes it (round 3 re-check).
	return rawHtmlNodes(text.replace(/^[^\S\n]+/gm, ""))[0]?.html ?? null;
}

/** Spaces of every kind, format and default-ignorable characters (soft hyphen, zero-width, bidi marks), controls. */
export const UNSEEN = /[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}⠀]/gu;

export interface HtmlAttribute {
	/** Lower case. */
	name: string;
	/** Decoded; "" when the attribute has no value. */
	value: string;
}

export type HtmlPart =
	| { kind: "text"; raw: string }
	| { kind: "comment"; raw: string }
	| { kind: "tag"; raw: string; name: string; closing: boolean; attributes: HtmlAttribute[] };

const SPACE = /[\t\n\f\r ]/;

/** Reads a start or end tag at `html[at]` (which is `<`); null when the `<` does not start one (it is text then). */
function readTag(html: string, at: number): { part: HtmlPart; end: number } | null {
	const closing = html[at + 1] === "/";
	let index = at + (closing ? 2 : 1);
	if (!/[A-Za-z]/.test(html[index] ?? "")) return null;
	let name = "";
	while (index < html.length && !SPACE.test(html[index] as string) && html[index] !== "/" && html[index] !== ">") {
		name += html[index];
		index++;
	}
	const attributes: HtmlAttribute[] = [];
	for (;;) {
		while (index < html.length && (SPACE.test(html[index] as string) || html[index] === "/")) index++;
		if (index >= html.length) return { part: { kind: "text", raw: html.slice(at) }, end: html.length };
		if (html[index] === ">") break;
		let attribute = html[index] as string;
		index++;
		while (index < html.length && !SPACE.test(html[index] as string) && !"/>=".includes(html[index] as string)) {
			attribute += html[index];
			index++;
		}
		while (index < html.length && SPACE.test(html[index] as string)) index++;
		let value = "";
		if (html[index] === "=") {
			index++;
			while (index < html.length && SPACE.test(html[index] as string)) index++;
			const quote = html[index];
			if (quote === '"' || quote === "'") {
				const close = html.indexOf(quote, index + 1);
				if (close < 0) return { part: { kind: "text", raw: html.slice(at) }, end: html.length };
				value = html.slice(index + 1, close);
				index = close + 1;
			} else {
				while (index < html.length && !SPACE.test(html[index] as string) && html[index] !== ">") {
					value += html[index];
					index++;
				}
			}
		}
		attributes.push({ name: attribute.toLowerCase(), value: decodeHtml(value, { attribute: true }) });
	}
	const raw = html.slice(at, index + 1);
	return { part: { kind: "tag", raw, name: name.toLowerCase(), closing, attributes: closing ? [] : attributes }, end: index + 1 };
}

/** The parts of `html` in order; joined, they give `html` back. */
export function tokenizeHtml(html: string): HtmlPart[] {
	const parts: HtmlPart[] = [];
	let text = "";
	let at = 0;
	const flush = () => {
		if (text !== "") parts.push({ kind: "text", raw: text });
		text = "";
	};
	while (at < html.length) {
		const next = html.indexOf("<", at);
		if (next < 0) {
			text += html.slice(at);
			break;
		}
		text += html.slice(at, next);
		if (html.startsWith("<!--", next)) {
			flush();
			// `<!-->` and `<!--->` are whole (empty) comments to a browser.
			const close = html.indexOf("-->", next + 4);
			const end = html.startsWith("<!-->", next)
				? next + 5
				: html.startsWith("<!--->", next)
					? next + 6
					: close < 0
						? html.length
						: close + 3;
			parts.push({ kind: "comment", raw: html.slice(next, end) });
			at = end;
			continue;
		}
		if (html[next + 1] === "!" || html[next + 1] === "?") {
			// A doctype or bogus comment: up to the next `>`; not text.
			flush();
			const close = html.indexOf(">", next);
			const end = close < 0 ? html.length : close + 1;
			parts.push({ kind: "comment", raw: html.slice(next, end) });
			at = end;
			continue;
		}
		const tag = readTag(html, next);
		if (tag === null || tag.part.kind === "text") {
			text += tag === null ? "<" : tag.part.raw;
			at = tag === null ? next + 1 : tag.end;
			continue;
		}
		flush();
		parts.push(tag.part);
		at = tag.end;
	}
	flush();
	return parts;
}

/** Elements without content: they never stay open. */
export const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
export function attribute(part: HtmlPart, name: string): string | undefined {
	return part.kind === "tag" ? part.attributes.find((entry) => entry.name === name)?.value : undefined;
}

/** The element of a start tag as visible.mjs reads one: its name and attributes ("" for a boolean one, null when absent). */
function viewOf(part: HtmlPart): { tag: string; attr: (name: string) => string | null } {
	return { tag: part.kind === "tag" ? part.name : "", attr: (name) => attribute(part, name) ?? null };
}

/** Whether this start tag hides itself and everything in it. */
export function hidesContent(part: HtmlPart): boolean {
	if (part.kind !== "tag" || part.closing) return false;
	return ownHiding(viewOf(part)) !== null;
}

interface OpenElement {
	name: string;
	/** Hidden with everything in it: by itself, an ancestor, or a closed <details> around it. */
	removed: boolean;
	/** A <details> without `open`: only its first <summary> child is shown. */
	closedDetails: boolean;
	/** For a closed <details>: whether its first <summary> child has been seen. */
	summarySeen: boolean;
}

/**
 * For every part of `parts`, whether a reader sees it: a text part is seen when it is shown where it sits; a tag is
 * "seen" when the element it opens or closes is shown. Also gives the names of the elements open before each part.
 * Implicit end tags (a `<p>` closed by a `<div>`) are not inferred: the bodies are Markdown output.
 */
export function readParts(parts: readonly HtmlPart[]): { shown: boolean[]; open: string[][] } {
	const stack: OpenElement[] = [];
	const shown: boolean[] = [];
	const open: string[][] = [];
	for (const part of parts) {
		open.push(stack.map((element) => element.name));
		const top = stack.at(-1);
		if (part.kind === "comment") {
			shown.push(false);
			continue;
		}
		if (part.kind === "text") {
			shown.push(top === undefined || (!top.removed && !top.closedDetails));
			continue;
		}
		if (part.closing) {
			const at = stack.map((element) => element.name).lastIndexOf(part.name);
			const closed = at >= 0 ? stack[at] : undefined;
			shown.push(closed !== undefined && !closed.removed);
			if (at >= 0) stack.splice(at);
			continue;
		}
		let inClosedDetails = top?.closedDetails === true;
		if (inClosedDetails && part.name === "summary" && !(top as OpenElement).summarySeen) {
			(top as OpenElement).summarySeen = true;
			inClosedDetails = false;
		}
		const removed = (top?.removed ?? false) || inClosedDetails || hidesContent(part);
		shown.push(!removed);
		if (VOID_ELEMENTS.has(part.name)) continue;
		stack.push({
			name: part.name,
			removed,
			closedDetails: isClosedDetails(viewOf(part)),
			summarySeen: false,
		});
	}
	return { shown, open };
}

/**
 * What a reader sees of an HTML fragment as plain text, by the definition at the top of this file. `skip` names
 * elements whose content does not count (the section check leaves out subheadings).
 */
export function visibleText(html: string, skip: ReadonlySet<string> = new Set()): string {
	const parts = tokenizeHtml(html);
	const { shown, open } = readParts(parts);
	let text = "";
	for (const [index, part] of parts.entries()) {
		if (part.kind !== "text" || !shown[index]) continue;
		if ((open[index] as string[]).some((name) => skip.has(name))) continue;
		text += decodeHtml(part.raw);
	}
	return text.replace(UNSEEN, "");
}

/** `html` without its comments (a browser does not show them). */
export function withoutComments(html: string): string {
	return tokenizeHtml(html)
		.filter((part) => part.kind !== "comment")
		.map((part) => part.raw)
		.join("");
}

/** The decoded value of every element's id in `html`, in order; a tag with two `id` attributes has the first. */
export function idsIn(html: string): string[] {
	const ids: string[] = [];
	for (const part of tokenizeHtml(html)) {
		if (part.kind !== "tag" || part.closing) continue;
		const id = attribute(part, "id");
		if (id !== undefined) ids.push(id);
	}
	return ids;
}

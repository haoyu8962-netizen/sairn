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

/**
 * Named character references decoded by decodeHtml(): the markup ones, the braces, and every name for a space or an
 * unseen character (so that visible text sees through them). Any other name is left as written: it is visible either
 * way (the browser shows the character, or the reference as typed), and no other name stands for an ASCII letter,
 * digit or hyphen, the characters of the template's ids and of explicit anchors.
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
	nbsp: " ",
	NonBreakingSpace: " ",
	shy: "­",
	Tab: "\t",
	NewLine: "\n",
	ensp: " ",
	emsp: " ",
	emsp13: " ",
	emsp14: " ",
	numsp: " ",
	puncsp: " ",
	thinsp: " ",
	ThinSpace: " ",
	hairsp: " ",
	VeryThinSpace: " ",
	ZeroWidthSpace: "​",
	NegativeVeryThinSpace: "​",
	NegativeThinSpace: "​",
	NegativeMediumSpace: "​",
	NegativeThickSpace: "​",
	zwnj: "‌",
	zwj: "‍",
	lrm: "‎",
	rlm: "‏",
	MediumSpace: " ",
	ThickSpace: "  ",
	NoBreak: "⁠",
	af: "⁡",
	ApplyFunction: "⁡",
	it: "⁢",
	InvisibleTimes: "⁢",
	ic: "⁣",
	InvisibleComma: "⁣",
};
/** Names a browser also reads without the `;` (the legacy ones among NAMED_REFERENCES). */
const LEGACY_NAMES = new Set(["amp", "AMP", "lt", "LT", "gt", "GT", "quot", "QUOT", "nbsp", "shy"]);
const REFERENCE = /&(?:#([0-9]+);?|#[xX]([0-9a-fA-F]+);?|([A-Za-z][A-Za-z0-9]*)(;?))/g;

function codePoint(value: number): string {
	if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) return "�";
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

/**
 * An HTML tag or comment written in plain text, a market Q&A question or answer (content-format §5.2): `<b>`, `</b>`,
 * `<br/>`, `<img src=x>`, `<!--`, and the other raw HTML forms of CommonMark that drafts also refuse: a declaration
 * (`<!DOCTYPE html>`), a CDATA section (`<![CDATA[`) and a processing instruction (`<?php`) (integration round 1,
 * gate). `a < b` and `<3` are not one. Q&A text is printed as text, so a tag would show as typed: C's schema (the
 * build) and F's checker both refuse it with this one pattern (integration round 1, decision 1, which made articles
 * and terms Markdown only; merged into the integration branch 2026-11-29).
 */
export const RAW_HTML_IN_TEXT = /<(?:[A-Za-z][A-Za-z0-9-]*(?=[\s/>])[^<>]*>?|\/[A-Za-z][A-Za-z0-9-]*\s*>|!--|![A-Za-z]|!\[CDATA\[|\?)/;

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
		attributes.push({ name: attribute.toLowerCase(), value: decodeHtml(value) });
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

// What a reader sees of an HTML tree: one definition for the content checker (a rendered draft, jsdom) and for the
// built-page tests (tests/built/page-rules.mjs, the small tree of tests/built/html.mjs). Work package F, 2026-11-29.
//
// An element and everything in it is not shown when:
//   - it has the `hidden` attribute (the user-agent style is display:none), unless its own inline style sets another
//     display;
//   - it has aria-hidden="true", or the `sr-only` class (shown to screen readers only, not to a reader's eyes);
//   - its inline style sets display:none or opacity:0, or the nearest inline `visibility` on it or an ancestor is
//     hidden or collapse (a descendant may set visibility:visible again, as in CSS);
//   - it is a <dialog> without `open`, or a <script>, <style>, <template> or <noscript>;
//   - it sits in a <details> without `open` and is not that element's first <summary> (or inside it).
// HTML comments are not text. Code (<pre>, <code>, <kbd>, <samp>) is shown but is not prose: the content checker
// leaves it out of the text the wording and number rules read (isCode()).
//
// Style sheets and computed styles are not read: the drafts and the dictionary sentences carry no classes but
// `sr-only`, and other ways of hiding text (zero font size, off-screen positions, transparent colour) are not
// recognised. See the README.

const NOT_RENDERED = new Set(["script", "style", "template", "noscript"]);
const CODE = new Set(["pre", "code", "kbd", "samp"]);

/**
 * The declarations of an inline style attribute as a browser reads them for the three properties that hide text:
 * comments removed, names and values case-folded, `!important` dropped, the last declaration of a property wins.
 */
export function inlineStyle(style) {
	const declarations = new Map();
	if (!style) return declarations;
	for (const part of style.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "").split(";")) {
		const colon = part.indexOf(":");
		if (colon < 0) continue;
		const name = part.slice(0, colon).trim().toLowerCase();
		const value = part
			.slice(colon + 1)
			.replace(/!\s*important\s*$/i, "")
			.trim()
			.toLowerCase();
		if (name !== "" && value !== "") declarations.set(name, value);
	}
	return declarations;
}

/** Whether a CSS opacity value is zero: `0`, `0.0`, `.0`, `0%`, `-1` (clamped to 0). */
export function zeroOpacity(value) {
	const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/.exec(value ?? "");
	return Boolean(match) && Number.parseFloat(match[1]) <= 0;
}

/**
 * Why `element` itself (not its ancestors) hides its content, or null. `view` reads the element: `tag` (lower case)
 * and `attr(name)` (the attribute's value, "" for a boolean attribute, null when absent).
 */
export function ownHiding(view) {
	const style = inlineStyle(view.attr("style"));
	const display = style.get("display");
	if (NOT_RENDERED.has(view.tag)) return `<${view.tag}>`;
	if (view.attr("hidden") !== null && (display === undefined || display === "none")) return "the hidden attribute";
	if (display === "none") return "display:none";
	if (zeroOpacity(style.get("opacity"))) return "opacity:0";
	if ((view.attr("aria-hidden") ?? "").trim().toLowerCase() === "true") return 'aria-hidden="true"';
	if (/(?:^|\s)sr-only(?:\s|$)/.test(view.attr("class") ?? "")) return "the sr-only class";
	if (view.tag === "dialog" && view.attr("open") === null) return "a closed <dialog>";
	return null;
}

/** The element's own inline visibility: "hidden" (hidden or collapse), "visible", or null when it sets none. */
export function ownVisibility(view) {
	const value = inlineStyle(view.attr("style")).get("visibility");
	if (value === "hidden" || value === "collapse") return "hidden";
	if (value === "visible") return "visible";
	return null;
}

/** Whether `view` is a <details> without `open`. */
export const isClosedDetails = (view) => view.tag === "details" && view.attr("open") === null;

/** Whether the element is code: shown, but not prose. */
export const isCode = (view) => CODE.has(view.tag);

// ---------------------------------------------------------------------------------------------------------------
// The two trees

/** A view of a DOM element (jsdom). */
export function domView(element) {
	return { tag: element.localName, attr: (name) => element.getAttribute(name) };
}

/** A view of an element of tests/built/html.mjs ({ name, attrs }). */
export function treeView(element) {
	return { tag: element.name, attr: (name) => (Object.hasOwn(element.attrs ?? {}, name) ? String(element.attrs[name] ?? "") : null) };
}

/**
 * Whether a node of a tree is shown, walking up through `parentOf`, reading elements through `viewOf` (null for a
 * node that is not an element), and finding a closed <details>'s summary through `summaryOf`.
 */
export function shownIn(node, { parentOf, viewOf, summaryOf }) {
	let visibility = null;
	let child = null;
	for (let current = node; current; current = parentOf(current)) {
		const view = viewOf(current);
		if (view) {
			if (ownHiding(view)) return false;
			visibility ??= ownVisibility(view);
			if (child && isClosedDetails(view) && child !== summaryOf(current)) return false;
		}
		child = current;
	}
	return visibility !== "hidden";
}

/** The first <summary> child of a DOM <details>. */
export function domSummary(details) {
	for (const child of details.children) if (child.localName === "summary") return child;
	return null;
}

/** Whether a DOM node (element or text) is shown. */
export function isShownNode(node) {
	return shownIn(node, {
		parentOf: (current) => current.parentNode,
		viewOf: (current) => (current.nodeType === 1 ? domView(current) : null),
		summaryOf: domSummary,
	});
}

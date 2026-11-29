// What a reader sees of an HTML tree: one definition for the content checker (a rendered draft, jsdom), work package
// C's build (src/lib/learn/html.ts) and the built-page tests (tests/built/page-rules.mjs, the small tree of
// tests/built/html.mjs). Work package F, 2026-11-29; integration round 1, decision 5.
//
// An element and everything in it is not shown when:
//   - it has the `hidden` attribute;
//   - it has aria-hidden="true", or the `sr-only` class (shown to screen readers only, not to a reader's eyes);
//   - it is a <dialog> without `open`, or a <script>, <style>, <template> or <noscript>;
//   - it sits in a <details> without `open` and is not that element's first <summary> (or inside it).
// HTML comments are not text. Code (<pre>, <code>, <kbd>, <samp>) is shown but is not prose: the content checker
// leaves it out of the text the wording and number rules read (isCode()).
//
// A `style` attribute is never read, so it neither hides nor shows anything: the site's content security policy has
// no 'unsafe-inline' in style-src (astro.config.mjs; tests/built/site.test.mjs holds the built pages to it), so a
// browser ignores every inline style of a built page. `<p hidden style="display:block">` is hidden, and
// `<p style="display:none">` is shown. Drafts cannot carry a style attribute at all: they are Markdown only
// (markdown-options.mjs). Style sheets and computed styles are not read either; the `sr-only` class is the one class
// the pages hide text with.

const NOT_RENDERED = new Set(["script", "style", "template", "noscript"]);
const CODE = new Set(["pre", "code", "kbd", "samp"]);

/**
 * Why `element` itself (not its ancestors) hides its content, or null. `view` reads the element: `tag` (lower case)
 * and `attr(name)` (the attribute's value, "" for a boolean attribute, null when absent).
 */
export function ownHiding(view) {
	if (NOT_RENDERED.has(view.tag)) return `<${view.tag}>`;
	if (view.attr("hidden") !== null) return "the hidden attribute";
	if ((view.attr("aria-hidden") ?? "").trim().toLowerCase() === "true") return 'aria-hidden="true"';
	if (/(?:^|\s)sr-only(?:\s|$)/.test(view.attr("class") ?? "")) return "the sr-only class";
	if (view.tag === "dialog" && view.attr("open") === null) return "a closed <dialog>";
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
	let child = null;
	for (let current = node; current; current = parentOf(current)) {
		const view = viewOf(current);
		if (view) {
			if (ownHiding(view)) return false;
			if (child && isClosedDetails(view) && child !== summaryOf(current)) return false;
		}
		child = current;
	}
	return true;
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

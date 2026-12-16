// What Chromium shows of the two sentences every page owes its reader (integration round 2, F important 2 and 3;
// round 3, F blocking 3 and F important 2): the risk sentence next to every terminal link (R6) and the
// restricted-location notice with its link to the Terms §2.2 (R7). The static checks of page-rules.mjs read the markup
// (hidden, aria-hidden, sr-only, closed <details> and <dialog>) and stay as the quick first pass; these read the page
// as the browser lays it out, with the site's own style sheets, at the viewport the test opens it in (the tests run
// every page at 1280×900 and at 390×844):
//   - a sentence counts only when the reader sees all of it: the innerText of the element that carries it (white
//     space collapsed) holds the dictionary's whole sentence, so a part hidden by a class of the built CSS
//     (`span.hidden`) or by a media query does not count. An element with `display: contents` has no box of its own;
//     it is judged by what its children show (the innerText of the nearest ancestor that has a box);
//   - a Terms link counts when it is visible, not inert, takes the focus, and one of its text boxes (getClientRects(),
//     one per line a wrapped link takes) has its centre hit by the link or something inside it. The page is scrolled
//     to the link at once (behavior "instant", whatever the page's scroll-behavior), two frames are awaited, and when
//     a fixed header covers it there, the link is tried at the block's start and end too.
// Out of reach on purpose (scripts/content-rules/README.md, 已知局限): text moved off the screen by position: fixed and
// similar style tricks.
//
// pageVisibilityProblems() runs inside the page (page.evaluate), so it may use only the browser's own objects.

/**
 * The problems of the page open in Chromium. `riskSentence` is the page language's dictionary sentence (null on a
 * legal page, which keeps its exception), `notice` the dictionary's whole restricted-location notice as a reader sees
 * it (null when the dictionary gives none to compare with), `anchor` the id of the Terms §2.2 heading.
 */
export async function pageVisibilityProblems({ riskSentence, notice: noticeText = null, anchor }) {
	const problems = [];
	const normalize = (text) => text.replace(/\s+/g, " ").trim();
	const terminal = (element) => element.localName === "a" && /[?&]utm_source=website(?:&|$)/.test(element.getAttribute("href") ?? "");
	const where = (element) => `<${element.localName}${element.id ? `#${element.id}` : ""}> "${normalize(element.textContent).slice(0, 60)}"`;
	const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	const contents = (element) => getComputedStyle(element).display === "contents";
	/** The element itself, or for `display: contents` the nearest ancestor that has a box. */
	const boxed = (element) => {
		let current = element;
		while (current && contents(current)) current = current.parentElement;
		return current ?? document.documentElement;
	};
	const visibleBox = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
	/** Whether a text node is drawn: its host box is visible, the text is not visibility: hidden, and it takes space. */
	const textShown = (node) => {
		const parent = node.parentElement;
		if (!parent || node.data.trim() === "" || !visibleBox(boxed(parent)) || getComputedStyle(parent).visibility !== "visible") return false;
		const range = document.createRange();
		range.selectNodeContents(node);
		return [...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0);
	};
	/** Whether an element shows anything; `display: contents` by its children. */
	const shown = (element) => {
		if (!contents(element)) return visibleBox(element);
		return [...element.childNodes].some((child) => (child.nodeType === 1 ? shown(child) : child.nodeType === 3 && textShown(child)));
	};
	/** The text a reader sees of an element (innerText; for `display: contents`, of the box it lays out in). */
	const seenText = (element) => normalize(boxed(element).innerText ?? "").toLowerCase();
	const holdsWhole = (element, sentence) => seenText(element).includes(normalize(sentence).toLowerCase());

	if (riskSentence) {
		for (const group of document.querySelectorAll("[data-cta-group]")) {
			// A group whose terminal links the reader does not see (all hidden at this width) owes no sentence here.
			if (![...group.querySelectorAll("a")].some((link) => terminal(link) && shown(link))) continue;
			// The elements that carry the whole sentence in their markup and have no child that does: the sentence's own element.
			// Not case-sensitive, as holdsWhole(): the text may be written in capitals (round 3 check, F important 5).
			// Without white space too: a <br> adds none to textContent ("CAN<br>RESULT"), innerText then reads a line break.
			const squash = (text) => text.replace(/\s+/g, "").toLowerCase();
			const carries = (element) => squash(element.textContent).includes(squash(riskSentence));
			const carriers = [group, ...group.querySelectorAll("*")].filter((element) => carries(element) && ![...element.children].some(carries));
			if (carriers.length === 0) problems.push(`R6: ${where(group)}: no element carries the risk sentence`);
			else if (!carriers.some(shown)) problems.push(`R6: ${where(group)}: the risk sentence is not visible in the browser (${carriers.map(where).join(", ")})`);
			else if (!carriers.some((carrier) => shown(carrier) && holdsWhole(carrier, riskSentence))) {
				problems.push(`R6: ${where(group)}: the reader does not see the whole risk sentence (innerText ${JSON.stringify(carriers.map(seenText))})`);
			}
		}
	}

	const notices = document.querySelectorAll("[data-restricted-notice]");
	if (notices.length === 0) problems.push("R7: no [data-restricted-notice]");
	for (const notice of notices) {
		if (!shown(notice)) problems.push(`R7: ${where(notice)}: the notice is not visible in the browser`);
		else if (noticeText && !holdsWhole(notice, noticeText)) {
			problems.push(`R7: ${where(notice)}: the reader does not see the whole notice "${noticeText}" (innerText ${JSON.stringify(seenText(notice))})`);
		}
		const links = [...notice.querySelectorAll("a[href]")].filter((link) => {
			const url = new URL(link.href, location.href);
			return url.origin === location.origin && url.pathname === "/terms/" && decodeURIComponent(url.hash.slice(1)) === anchor;
		});
		if (links.length === 0) {
			problems.push(`R7: ${where(notice)}: no link to /terms/#${anchor}`);
			continue;
		}
		let usable = false;
		for (const link of links) {
			if (!shown(link) || link.closest("[inert]") !== null) continue;
			link.focus();
			if (document.activeElement !== link) continue;
			link.blur();
			for (const block of ["center", "start", "end"]) {
				link.scrollIntoView({ behavior: "instant", block, inline: "nearest" });
				await frames();
				const hit = [...link.getClientRects()].some((rect) => {
					if (rect.width === 0 || rect.height === 0) return false;
					const x = rect.left + rect.width / 2;
					const y = rect.top + rect.height / 2;
					if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
					const target = document.elementFromPoint(x, y);
					return target !== null && (target === link || link.contains(target));
				});
				if (hit) {
					usable = true;
					break;
				}
			}
			if (usable) break;
		}
		if (!usable) problems.push(`R7: ${where(notice)}: its link to /terms/#${anchor} is not one a reader can see, focus and click`);
	}
	return problems;
}

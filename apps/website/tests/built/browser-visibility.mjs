// What Chromium shows of the two sentences every page owes its reader (integration round 2, F important 2 and 3):
// the risk sentence next to every terminal link (R6) and the restricted-location notice's link to the Terms §2.2
// (R7). The static checks of page-rules.mjs read the markup (hidden, aria-hidden, sr-only, closed <details> and
// <dialog>) and stay as the quick first pass; these read the page as the browser lays it out, with the site's own
// style sheets: a risk sentence in an element the CSS hides (`class="hidden"`) is not shown, and a Terms link that is
// inert, cannot take the focus, or is covered where a reader would click it is no link.
//
// pageVisibilityProblems() runs inside the page (page.evaluate), so it may use only the browser's own objects.

/**
 * The problems of the page open in Chromium. `riskSentence` is the page language's dictionary sentence (null on a
 * legal page, which keeps its exception), `anchor` the id of the Terms §2.2 heading.
 */
export function pageVisibilityProblems({ riskSentence, anchor }) {
	const problems = [];
	const normalize = (text) => text.replace(/\s+/g, " ").trim();
	const shown = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
	const terminal = (element) => element.localName === "a" && /[?&]utm_source=website(?:&|$)/.test(element.getAttribute("href") ?? "");
	const where = (element) => `<${element.localName}${element.id ? `#${element.id}` : ""}> "${normalize(element.textContent).slice(0, 60)}"`;

	if (riskSentence) {
		for (const group of document.querySelectorAll("[data-cta-group]")) {
			if (![...group.querySelectorAll("a")].some(terminal)) continue;
			// The elements that carry the whole sentence and have no child that does: the sentence's own element.
			const carriers = [group, ...group.querySelectorAll("*")].filter(
				(element) => normalize(element.textContent).includes(riskSentence) && ![...element.children].some((child) => normalize(child.textContent).includes(riskSentence)),
			);
			if (carriers.length === 0) problems.push(`${where(group)}: no element carries the risk sentence`);
			else if (!carriers.some(shown)) problems.push(`${where(group)}: the risk sentence is not visible in the browser (${carriers.map(where).join(", ")})`);
		}
	}

	const notices = document.querySelectorAll("[data-restricted-notice]");
	if (notices.length === 0) problems.push("no [data-restricted-notice]");
	for (const notice of notices) {
		if (!shown(notice)) problems.push(`${where(notice)}: the notice is not visible in the browser`);
		const links = [...notice.querySelectorAll("a[href]")].filter((link) => {
			const url = new URL(link.href, location.href);
			return url.origin === location.origin && url.pathname === "/terms/" && decodeURIComponent(url.hash.slice(1)) === anchor;
		});
		if (links.length === 0) {
			problems.push(`${where(notice)}: no link to /terms/#${anchor}`);
			continue;
		}
		const usable = links.filter((link) => {
			if (!shown(link) || link.closest("[inert]") !== null) return false;
			link.focus();
			if (document.activeElement !== link) return false;
			link.blur();
			link.scrollIntoView({ block: "center", inline: "center" });
			const box = link.getBoundingClientRect();
			if (box.width === 0 || box.height === 0) return false;
			const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
			return hit !== null && (hit === link || link.contains(hit));
		});
		if (usable.length === 0) problems.push(`${where(notice)}: its link to /terms/#${anchor} is not one a reader can see, focus and click`);
	}
	return problems;
}

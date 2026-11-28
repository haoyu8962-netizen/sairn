// Per-language page rules on built HTML (work package F, deliverables 3 and 4; shared contract §12), as pure
// functions over a parsed page so the same checks run on dist/ (locale-page-rules.test.mjs) and on the fixture pages
// that prove they fail (tests/locale-page-checks.test.mjs).
//
// - Restricted-location notice (R7): every page has a <p data-restricted-notice> in the footer, in the page's
//   language, linking to the Terms §2.2 anchor (not just any anchor of the Terms).
// - Risk sentence (R6): every [data-cta-group] that links into the terminal holds the risk sentence of the page's
//   language; every terminal link outside the header sits in or next to such a group (market pages: inside the
//   page-level group); the header carries no risk text; the legal pages keep their existing exception.

import { scriptProblems, WRITING_THRESHOLDS } from "../../scripts/content-rules/writing.mjs";
import { byName, closest, findAll, hasAttr, normalizedText } from "./html.mjs";

const BASE = "https://site.test";

export const TERMINAL_LINK = (element) => element.name === "a" && /[?&]utm_source=website(?:&|$)/.test(element.attrs.href ?? "");

/** The id of the Terms heading of §2.2 ("2.2. Restricted Persons"). */
export function termsRestrictedAnchor(termsDocument) {
	const headings = findAll(termsDocument, (element) => /^h[1-6]$/.test(element.name) && /^2\.2\.?\s/.test(normalizedText(element)));
	if (headings.length !== 1 || !headings[0].attrs.id) throw new Error("the Terms page has no single §2.2 heading with an id");
	return headings[0].attrs.id;
}

/** Problems with the notice's language: English names the restricted locations; other languages are written in their own script. */
export function noticeLanguageProblems(text, locale) {
	if (text.trim() === "") return ["the notice is empty"];
	if (locale === "en") return /restricted locations/i.test(text) ? [] : ["the English notice does not say \"restricted locations\""];
	if (/restricted locations/i.test(text)) return [`the ${locale} notice is still the English sentence`];
	return scriptProblems(locale, text, SHORT_TEXT_THRESHOLDS);
}

// A notice is one short sentence, so measure it whatever its length.
const SHORT_TEXT_THRESHOLDS = { ...WRITING_THRESHOLDS, minLettersToMeasure: 0 };

export function restrictedNoticeProblems(document, { locale, anchor }) {
	const notices = findAll(document, hasAttr("data-restricted-notice"));
	if (notices.length === 0) return ["no [data-restricted-notice] on the page"];
	const problems = [];
	for (const notice of notices) {
		const text = normalizedText(notice);
		const where = `"${text.slice(0, 60)}"`;
		if (notice.name !== "p") problems.push(`${where}: the notice is a <${notice.name}>, not a <p>`);
		if (!closest(notice, byName("footer"))) problems.push(`${where}: the notice is not in the shared footer`);
		const termsLinks = findAll(notice, (element) => element.name === "a" && new URL(element.attrs.href ?? "", BASE).pathname === "/terms/");
		if (termsLinks.length === 0) problems.push(`${where}: the notice does not link to the Terms`);
		for (const link of termsLinks) {
			const hash = decodeURIComponent(new URL(link.attrs.href, BASE).hash.slice(1));
			if (hash !== anchor) problems.push(`${where}: links to /terms/#${hash}, not to §2.2 (#${anchor})`);
		}
		for (const problem of noticeLanguageProblems(text, locale)) problems.push(`${where}: ${problem}`);
	}
	return problems;
}

export function riskSentenceProblems(document, { locale, riskSentence, legal = false, marketPage = false }) {
	if (legal) return [];
	const problems = [];
	const links = findAll(document, TERMINAL_LINK);
	for (const group of findAll(document, hasAttr("data-cta-group"))) {
		if (findAll(group, TERMINAL_LINK).length === 0) continue;
		if (!riskSentence) problems.push(`a [data-cta-group] links into the terminal, but ${locale} has no risk sentence`);
		else if (!normalizedText(group).includes(riskSentence)) problems.push(`a [data-cta-group] with terminal links has no ${locale} risk sentence`);
	}
	for (const link of links) {
		const where = link.attrs.href;
		if (closest(link, byName("header"))) continue;
		if (marketPage) {
			if (!closest(link, hasAttr("data-cta-group"))) problems.push(`${where}: a market page's terminal link sits outside the page-level [data-cta-group]`);
			continue;
		}
		const section = closest(link, byName("section"));
		if (!section) {
			problems.push(`${where} sits outside any <section> or the header`);
			continue;
		}
		const grouped = closest(section, hasAttr("data-cta-group")) || findAll(section, hasAttr("data-cta-group")).length > 0;
		if (!grouped) problems.push(`${where}: its <section> neither sits in nor contains a [data-cta-group]`);
	}
	for (const header of findAll(document, byName("header"))) {
		if (riskSentence && normalizedText(header).includes(riskSentence)) problems.push("the header carries the risk sentence");
	}
	return problems;
}

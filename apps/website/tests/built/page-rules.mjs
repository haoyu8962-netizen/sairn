// Per-language page rules on built HTML (work package F, deliverables 3 and 4; shared contract §12), as pure
// functions over a parsed page so the same checks run on dist/ (locale-page-rules.test.mjs) and on the fixture pages
// that prove they fail (tests/locale-page-checks.test.mjs).
//
// - Restricted-location notice (R7): every page has a <p data-restricted-notice> in the footer that says exactly
//   what its language's common dictionary says, written in that language, and links inside the site to the Terms
//   §2.2 anchor (not just any anchor of the Terms, and not another host's /terms/).
// - Risk sentence (R6): every [data-cta-group] that links into the terminal shows the risk sentence of the page's
//   language (text a reader cannot see does not count); every terminal link outside the header sits inside such a
//   group. Market pages have one page-level group on their <main>, and every terminal link sits inside it. The header
//   carries no risk text; the legal pages keep their existing exception. The existing English home page keeps the
//   rule site.test.mjs has always applied to it: a link may also sit in a <section> that holds such a group.
// - Dictionaries: the risk sentence and the notice of every non-English common dictionary are written in the
//   dictionary's own language and are not the English sentences.

import { isClosedDetails as closedDetailsView, ownHiding, shownIn, treeView } from "../../scripts/content-rules/visible.mjs";
import { ENGLISH_FUNCTION_WORDS, nativeOnlyWords, residualEnglishProblem, scriptProblems, WRITING_THRESHOLDS, withoutLatinNames } from "../../scripts/content-rules/writing.mjs";
import { byName, closest, contains, findAll, hasAttr, normalizedText } from "./html.mjs";

const BASE = "https://site.test";

export const TERMINAL_LINK = (element) => element.name === "a" && /[?&]utm_source=website(?:&|$)/.test(element.attrs.href ?? "");

const BLOCKS = new Set(["article", "br", "details", "div", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "header", "li", "main", "nav", "ol", "p", "section", "summary", "ul"]);

/**
 * An element a reader does not see, by the one definition the content checker uses too
 * (scripts/content-rules/visible.mjs): `hidden`, `aria-hidden="true"`, the `sr-only` class, a <dialog> that is not
 * open, <script>, <style>, <template>, <noscript>. A `style` attribute is not read: the pages' content security policy
 * blocks inline styles (locale-page-rules.test.mjs holds the build to that), so it hides nothing.
 */
export function isHiddenElement(element) {
	return element.type === "element" && Boolean(element.attrs) && ownHiding(treeView(element)) !== null;
}

const viewOf = (node) => (node.type === "element" && node.attrs && node.name !== "#document" ? treeView(node) : null);
const summaryOf = (details) => details.children.find((child) => child.type === "element" && child.name === "summary") ?? null;

/** Whether `element` and every ancestor of it are shown; inside a closed <details> only its summary is. */
export function isShown(element) {
	return shownIn(element, { parentOf: (node) => node.parent, viewOf, summaryOf });
}

/** Hidden nodes are taken out first, then block elements separate the text (as innerText reads it). */
function shownRaw(node) {
	if (node.type === "text") return node.value;
	if (node.type !== "element") return "";
	const view = viewOf(node);
	if (view && ownHiding(view)) return "";
	const children = view && closedDetailsView(view) ? [summaryOf(node)].filter(Boolean) : node.children;
	const text = children.map((child) => shownRaw(child)).join("");
	return BLOCKS.has(node.name) ? ` ${text} ` : text;
}

/** The text a reader is shown, whitespace collapsed: hidden elements, scripts and styles left out. */
export function shownText(node) {
	return shownRaw(node).replace(/\s+/g, " ").trim();
}

/** The id of the Terms heading of §2.2 ("2.2. Restricted Persons"). */
export function termsRestrictedAnchor(termsDocument) {
	const headings = findAll(termsDocument, (element) => /^h[1-6]$/.test(element.name) && /^2\.2\.?\s/.test(normalizedText(element)));
	if (headings.length !== 1 || !headings[0].attrs.id) throw new Error("the Terms page has no single §2.2 heading with an id");
	return headings[0].attrs.id;
}

// A notice or a dictionary sentence is short, so measure it whatever its length.
const SHORT_TEXT_THRESHOLDS = { ...WRITING_THRESHOLDS, minLettersToMeasure: 0 };

/**
 * The writing problems of a short translated sentence: its script, and its residual English. The script alone cannot
 * tell Spanish, French or German from English (all Latin), so the English-word share is measured too:
 * "Perpetual contracts can result in a total loss of margin." fails as French (review round 2, item 4). And a
 * Spanish, French or German sentence must hold at least two different function words of its own language that English
 * does not write (WRITING_THRESHOLDS.minNativeWordsInShortSentence): "Trading on margin magnifies losses." and
 * "Margin trading magnifies losses." hold none (integration round 2, F important 4).
 */
export function shortTextProblems(locale, text) {
	const problems = scriptProblems(locale, text, SHORT_TEXT_THRESHOLDS);
	// Names kept in Latin script (Hyperliquid, HIP-3) and words in capitals (BTC) are not English.
	const residual = residualEnglishProblem(locale, withoutLatinNames(text), SHORT_TEXT_THRESHOLDS, ENGLISH_FUNCTION_WORDS);
	if (residual) problems.push(`residual English: ${residual}`);
	if (["es", "fr", "de"].includes(locale)) {
		const words = nativeOnlyWords(locale, withoutLatinNames(text));
		if (words.length < WRITING_THRESHOLDS.minNativeWordsInShortSentence) {
			problems.push(
				`not written in ${locale}: ${words.length === 0 ? "none" : `only ${words.length} (${words.join(", ")})`} of its function words that English does not write; it needs ${WRITING_THRESHOLDS.minNativeWordsInShortSentence}`,
			);
		}
	}
	return problems;
}

/** Problems with the notice's language: English names the restricted locations; other languages are written in their own script and words. */
export function noticeLanguageProblems(text, locale) {
	if (text.trim() === "") return ["the notice is empty"];
	if (locale === "en") return /restricted locations/i.test(text) ? [] : ["the English notice does not say \"restricted locations\""];
	if (/restricted locations/i.test(text)) return [`the ${locale} notice is still the English sentence`];
	return shortTextProblems(locale, text);
}

/**
 * What a page's notice must say, from its language's common dictionary. With the keys of work package B step 2 it is
 * `restricted.footer` with `{termsLink}` filled by `restricted.termsLink`, exactly, and the link says
 * `restricted.termsLink`. A dictionary that has only `restricted.notice` (the interface skeleton, whose English footer
 * goes on to name the Terms) gives the notice's opening: `restricted.notice` without its closing full stop.
 */
export function expectedNotice(dictionary) {
	if (!dictionary) return null;
	const footer = dictionary["restricted.footer"];
	const link = dictionary["restricted.termsLink"];
	if (typeof footer === "string" && typeof link === "string" && footer.includes("{termsLink}")) {
		return { text: collapse(footer.replace("{termsLink}", link)), linkText: collapse(link) };
	}
	const notice = dictionary["restricted.notice"];
	if (typeof notice === "string" && notice.trim() !== "") return { opening: collapse(notice).replace(/[.。．!！?？۔।]+$/u, "") };
	return null;
}

const collapse = (text) => text.replace(/\s+/g, " ").trim();

/**
 * An href as the browser reads it (URL standard, basic URL parser): leading and trailing C0 controls and spaces
 * removed, tabs and line breaks anywhere removed. So `" https://example.invalid/terms/"` leaves the site.
 */
export const browserHref = (href) => (href ?? "").replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "").replace(/[\t\n\r]/g, "");

/** An href resolved as the browser resolves it on a page of the site, or null when it cannot be parsed. */
function parsedHref(href) {
	try {
		return new URL(browserHref(href), BASE);
	} catch {
		return null;
	}
}

/** An href that leaves the site: a scheme (`https:`, `mailto:`) or a protocol-relative `//host` (or `\\host`). */
const OFF_SITE = (href) => {
	const clean = browserHref(href);
	return /^[a-z][a-z0-9+.-]*:/i.test(clean) || /^[/\\]{2}/.test(clean);
};

export function restrictedNoticeProblems(document, { locale, anchor, notice: expected }) {
	const notices = findAll(document, hasAttr("data-restricted-notice"));
	if (notices.length === 0) return ["no [data-restricted-notice] on the page"];
	const problems = [];
	for (const notice of notices) {
		const text = shownText(notice);
		const where = `"${text.slice(0, 60)}"`;
		if (notice.name !== "p") problems.push(`${where}: the notice is a <${notice.name}>, not a <p>`);
		if (!closest(notice, byName("footer"))) problems.push(`${where}: the notice is not in the shared footer`);
		if (!isShown(notice)) problems.push(`${where}: the notice is hidden`);
		const allTermsLinks = findAll(notice, (element) => element.name === "a" && parsedHref(element.attrs.href)?.pathname === "/terms/");
		// The link itself must be one a reader can see and follow: a hidden one, or one under a hidden ancestor, is
		// no link (integration round 1, F important 3).
		const termsLinks = allTermsLinks.filter((link) => isShown(link));
		if (allTermsLinks.length > termsLinks.length) problems.push(`${where}: a link to the Terms is hidden (it or an ancestor is not shown)`);
		if (termsLinks.length === 0) problems.push(`${where}: the notice does not link to the Terms with a link a reader can see`);
		for (const link of termsLinks) {
			const href = link.attrs.href ?? "";
			if (OFF_SITE(href)) problems.push(`${where}: links to ${href}, which is not the site's own Terms page`);
			// A fragment that is not valid percent-encoding is a wrong anchor (R7), not a crash (review round 2, minor).
			const raw = parsedHref(href).hash.slice(1);
			let hash = null;
			try {
				hash = decodeURIComponent(raw);
			} catch {
				problems.push(`${where}: links to /terms/#${raw}, whose anchor is not valid percent-encoding; it must be §2.2 (#${anchor})`);
				continue;
			}
			if (hash !== anchor) problems.push(`${where}: links to /terms/#${hash}, not to §2.2 (#${anchor})`);
			if (expected?.linkText && shownText(link) !== expected.linkText) problems.push(`${where}: the Terms link says "${shownText(link)}", not "${expected.linkText}"`);
		}
		if (!expected) problems.push(`${where}: the ${locale} common dictionary has no restricted.notice to compare with`);
		else if (expected.text !== undefined && text !== expected.text) problems.push(`${where}: the notice is not the ${locale} dictionary's sentence "${expected.text}"`);
		else if (expected.opening !== undefined && !text.startsWith(expected.opening)) problems.push(`${where}: the notice does not open with the ${locale} dictionary's "${expected.opening}"`);
		for (const problem of noticeLanguageProblems(text, locale)) problems.push(`${where}: ${problem}`);
	}
	return problems;
}

/**
 * `sectionGroups` keeps, for the existing English home page only, the rule site.test.mjs applies to it: a terminal
 * link outside any group may sit in a <section> that is or holds a group carrying the risk sentence (the hero's market
 * buttons sit next to the hero's call-to-action group).
 */
export function riskSentenceProblems(document, { locale, riskSentence, legal = false, marketPage = false, sectionGroups = false }) {
	if (legal) return [];
	const problems = [];
	const carries = (group) => Boolean(riskSentence) && isShown(group) && shownText(group).includes(riskSentence);
	const groups = findAll(document, hasAttr("data-cta-group"));
	for (const group of groups) {
		if (findAll(group, TERMINAL_LINK).length === 0) continue;
		if (!riskSentence) problems.push(`a [data-cta-group] links into the terminal, but ${locale} has no risk sentence`);
		else if (!carries(group)) problems.push(`a [data-cta-group] with terminal links shows no ${locale} risk sentence`);
	}
	const links = findAll(document, TERMINAL_LINK).filter((link) => !closest(link, byName("header")));
	if (marketPage) {
		const pageGroups = findAll(document, (element) => element.name === "main" && hasAttr("data-cta-group")(element));
		if (pageGroups.length !== 1) {
			problems.push(`a market page has its page-level [data-cta-group] on its <main> (found ${pageGroups.length})`);
		} else if (!carries(pageGroups[0])) {
			problems.push(`the market page's <main data-cta-group> shows no ${locale} risk sentence`);
		}
		for (const link of links) {
			if (!pageGroups.some((group) => contains(group, link))) problems.push(`${link.attrs.href}: a market page's terminal link sits outside the page-level [data-cta-group]`);
		}
	} else {
		for (const link of links) {
			const where = link.attrs.href;
			const group = closest(link, hasAttr("data-cta-group"));
			if (group && carries(group)) continue;
			if (!group && sectionGroups) {
				const section = closest(link, byName("section"));
				const besides = section ? [section, ...findAll(section, hasAttr("data-cta-group"))].filter((candidate) => hasAttr("data-cta-group")(candidate)) : [];
				if (besides.some((candidate) => carries(candidate) && findAll(candidate, TERMINAL_LINK).length > 0)) continue;
				problems.push(`${where}: neither its [data-cta-group] nor its <section> holds a group with terminal links and the ${locale} risk sentence`);
				continue;
			}
			problems.push(group ? `${where}: its [data-cta-group] shows no ${locale} risk sentence` : `${where}: sits outside any [data-cta-group] with the ${locale} risk sentence`);
		}
	}
	for (const header of findAll(document, byName("header"))) {
		if (riskSentence && normalizedText(header).includes(riskSentence)) problems.push("the header carries the risk sentence");
	}
	return problems;
}

/**
 * The dictionary sentences a reader sees next to every terminal link and in every footer. The Terms link's own label
 * (`restricted.termsLink`) is a name, not a sentence: a Japanese one may be all kanji (利用規約), so it is left out.
 */
export const SENTENCE_KEYS = ["risk.sentence", "restricted.notice", "restricted.footer"];

/**
 * Problems with the risk sentence and the notice of one language's common dictionary: written in the language's own
 * script and not left as the English sentence. Missing keys are the dictionary tests' business (shared contract §10).
 */
export function dictionarySentenceProblems(locale, dictionary, englishDictionary) {
	if (locale === "en") return [];
	const problems = [];
	for (const key of SENTENCE_KEYS) {
		const value = dictionary[key];
		if (typeof value !== "string") continue;
		const text = value.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, " ").trim();
		if (englishDictionary && value === englishDictionary[key]) problems.push(`${key}: still the English text`);
		for (const problem of shortTextProblems(locale, text)) problems.push(`${key}: ${problem}`);
	}
	return problems;
}

/**
 * Markers that exist only in the Arabic mixed-direction test page (tests/fixtures/bidi/ar-mixed.astro); the tests
 * check that each one is in that file and in no file under src/. A page of an ordinary build that carries one is the
 * fixture leaking, whatever its path. The attribute is the page's own `data-bidi-fixture`, not the generic
 * `data-fixture-page` of work package B's fixture template (review round 2, merge seam 9). The page is also found by
 * its content, with its attributes and title changed (review round 2: moved to ar/reading/, retitled, data-ltr-case
 * removed): see BIDI_FIXTURE_VALUES.
 */
export const BIDI_FIXTURE_MARKERS = ["data-bidi-fixture", "data-ltr-case", "اختبار اتجاه النص"];

/**
 * The values the page mixes into its Arabic text. Each alone can be a real page's (a funding rate of -0.0125% on a
 * market page, a fee sum in an article), so only a page that carries all of them together is the fixture.
 */
export const BIDI_FIXTURE_VALUES = ["xyz:TSM", "-0.0125%", "0.045% + 0.025% = 0.07%", "2026-11-29 14:00 UTC", "1,250.00 USDC"];

/**
 * Whether a built page is a market page in the sense of R6's page-level group (deliverable 4): its <main> carries one
 * of work package D's market markers. A page is not taken for one by its path, so the placeholder pages of B's
 * fixture build under markets/ are ordinary pages (review round 2, merge seam 9).
 */
export const MARKET_MAIN_MARKERS = ["data-market-page", "data-market-directory", "data-market-listing"];
/** D's other pages under markets/ (the deployer comparison, a migration notice): ordinary pages for R6. */
export const OTHER_MARKETS_MAIN_MARKERS = ["data-deployer-comparison", "data-migration-notice"];
/** Whether the page's <main> carries one of `markers`. */
export function mainCarries(document, markers) {
	return findAll(document, (element) => element.name === "main" && markers.some((marker) => hasAttr(marker)(element))).length > 0;
}
export function isMarketDocument(document) {
	return mainCarries(document, MARKET_MAIN_MARKERS);
}

/**
 * The built files that are, or carry, a fixture: by name, by the word fixture, or by a bidi fixture marker.
 *
 * `real` lists the real pages of the build (`{ file, url, names }`: a published page whose source is a real one, see
 * the caller): a real article's slug may hold the word (learn/testing-fixture, review of the integration branch,
 * 2026-11-29, B important 1; integration round 1, gate), so a real page's file is not taken for a fixture by its name,
 * and its address (path and full URL) and `names` (a real market's code) are taken out of every text before the word
 * is looked for. Anything else that holds the word is still reported.
 */
export function fixtureLeaks(files, read, { real = [] } = {}) {
	const textual = /\.(?:html|xml|json|txt|js|css|webmanifest)$/;
	const realFiles = new Set(real.map((page) => page.file));
	const realStrings = [...new Set(real.flatMap((page) => [page.url, page.url ? new URL(page.url).pathname : null, ...(page.names ?? [])]))]
		.filter((value) => typeof value === "string" && /fixture/i.test(value))
		.sort((a, b) => b.length - a.length);
	const withoutReal = (text) => realStrings.reduce((rest, value) => rest.split(value).join(" "), text);
	const leaks = [];
	for (const file of files) {
		if (/fixture/i.test(file) && !realFiles.has(file)) {
			leaks.push(`${file}: named after a fixture`);
			continue;
		}
		if (!textual.test(file)) continue;
		const text = read(file);
		if (/fixture/i.test(withoutReal(text))) leaks.push(`${file}: carries the word fixture`);
		for (const marker of BIDI_FIXTURE_MARKERS) if (text.includes(marker)) leaks.push(`${file}: carries the bidi fixture's ${marker}`);
		if (BIDI_FIXTURE_VALUES.every((value) => text.includes(value))) leaks.push(`${file}: carries every value of the bidi fixture`);
	}
	return leaks;
}

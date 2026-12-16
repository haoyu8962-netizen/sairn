// Wording rules of docs/website-plan.md §9 that the built market pages are held to on top of english.mjs and the
// language lists (locales/*.json): R4, a claim of trading at any hour, and R5, a leverage multiple however written.
// Written by work package D for its page checks and moved here at the integration (seam g, 2026-11-29) so that each
// rule has one implementation: tests/markets-html-rules.mjs keeps only what is D's own (the R1 and R2 statements of
// every row, group, card and notice, the page-level R6 group) and reads these.
//
// The patterns run on the text of a built page (tests/built/html.mjs trees: { type: "text", value } and
// { type: "element", name, attrs, children }). Not exhaustive: the pre-publication review of two models is the
// backstop (handoff of 2026-11-29).

import { CONTRACT_CODE_PATTERN } from "./checker.mjs";
import { PLAN_RULES } from "./english.mjs";
import { asciiDigits } from "./numbers.mjs";

// R4: a claim of trading at any hour, in English and in the forms the other locales would use (D's reviews of
// 2026-11-29: "24 hours a day, seven days a week" and "round-the-clock" passed the first version, "Trade all day, every
// day" the second, "Trade every minute of every day" the integration branch). The block that makes it, and no other,
// must carry the closed-market pricing note (tests/markets-html-rules.mjs closedPricingProblems). The list is not
// exhaustive: a wording it does not know passes, and the pre-publication review of two models is the backstop.
export const AROUND_THE_CLOCK = new RegExp(
	[
		String.raw`\ball\s+day[\s,;-]+(?:and\s+)?every\s+day\b`,
		String.raw`\bevery\s+(?:minute|hour|day)\s+of\s+(?:the|every)\s+(?:hour|day|week|year)\b`,
		String.raw`\bday\s+(?:and|or)\s+night\b`,
		String.raw`\b(?:24|twenty-four)\s+hours?[\s,;-]+(?:7|seven)\s+days\b`,
		String.raw`\b24\s?[/×x*-]\s?7\b`,
		String.raw`\b7\s?[/×x*-]\s?24\b`,
		String.raw`\b(?:24|twenty-four)\s+hours?\s+(?:a|per|each)\s+day\b`,
		String.raw`\b(?:7|seven)\s+days\s+(?:a|per|each)\s+week\b`,
		String.raw`\b(?:a)?round[\s-]+the[\s-]+clock\b`,
		String.raw`\bnon-?stop\b`,
		String.raw`\bnever\s+(?:closes?|sleeps|stops)\b`,
		String.raw`\balways\s+open\b`,
		String.raw`\bat\s+any\s+(?:hour|time\s+of\s+(?:the\s+)?day)\b`,
		// zh, ja, ko, de, fr, es, hi, ar.
		"全天候|全年无休|全年無休|24\\s?小[时時]\\s?(?:不间断|不間斷|全天)|24\\s?時間\\s?365\\s?日|年中無休|연중무휴|24\\s?시간\\s?365\\s?일",
		"rund um die Uhr|24 heures sur 24|jour et nuit|las 24 horas|चौबीसों घंटे|على مدار الساعة",
	].join("|"),
	"iu",
);

// R5: a leverage multiple, 20x, 20×, ×20, x20, also before a full stop ("25×. Trade with leverage." passed D's second
// version); "20 times", "20-fold"; "leverage of 20"; cross margin anywhere on a market page (HIP-3 markets are
// isolated-only for the most part, and the main dex's cross margin is not the page's to describe).
// A multiplication sign with a number next to it is a multiple whatever stands around it: a colon, a space, any other
// punctuation, a letter or a digit (review of the integration branch, 2026-11-30, D important 5: "leverage:×25." passed,
// the colon being taken for a contract code's). The letter x is one only when it is not part of a word or a number
// (max25, 0x25, 25xl), but any punctuation before or after it still leaves it a multiple (":x25", "-x25", "25x."). The
// fee multipliers of the marked cells are taken out first (leverageText()), and so are the real contract codes
// (withoutContractCodes()).
export const LEVERAGE_MULTIPLE = /(?:(?<![\p{L}\p{N}_.])\d+(?:[.,]\d+)?\s?×|(?<![\p{L}\p{N}_.])\d+(?:[.,]\d+)?\s?x(?![\p{L}\p{N}_]|[.,]\d))/iu;
export const LEVERAGE_PREFIX = /(?:×\s?\d+(?:[.,]\d+)?|(?<![\p{L}\p{N}_])x\s?\d+(?:[.,]\d+)?(?![\p{L}\p{N}_]))/iu;
export const LEVERAGE_TIMES = /\b\d+(?:[.,]\d+)?\s?(?:-\s?)?(?:times|fold)\b/i;
export const LEVERAGE_OF = /\bleverage of \d/i;
export const CROSS_MARGIN = /cross[\s-]?margin/i;

/**
 * The text R4 and R5 match: NFKC, so full-width and other compatibility digits and letters read as the ASCII ones a
 * reader takes them for ("２４/７", "×２５", "ｘ25"), digits of every script as ASCII ("×٢٥"), and without the characters a browser draws as nothing
 * (Default_Ignorable_Code_Point, \p{Cf}: "24&#8203;/7", "×&#8288;25"), as the content checker reads drafts
 * (integration round 2 gate).
 */
export function ruleText(text) {
	return asciiDigits(text.normalize("NFKC").replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, ""));
}

// Fee multipliers (×0.1 of growth mode, ×2 of a deployer scale) are allowed only where the element marked
// data-fee-factor holds the multiplier and nothing else: a fee table cell, or the span around one scale's multiplier
// in the deployer comparison (D's review of 2026-11-29: "×20 leverage" in the fee section passed the first version, a
// marked cell reading `<bdi>×20</bdi> leverage` the second).
export const FEE_FACTOR_ATTRIBUTE = "data-fee-factor";
export const FEE_FACTOR = /^×\d+(?:\.\d+)?$/;

/** Elements whose text a reader sees apart from the text around them; inline markup (2<b>0</b>x) is not. */
const SEPARATED = new Set(["article", "br", "dd", "div", "dl", "dt", "h1", "h2", "h3", "h4", "li", "main", "ol", "p", "section", "table", "td", "th", "tr", "ul"]);

function plainText(node) {
	if (node.type === "text") return node.value;
	return (node.children ?? []).map(plainText).join("");
}

/**
 * The text R5 reads: every element's text apart from its neighbours' (table cells included), without the fee
 * multipliers that are the whole text of an element marked data-fee-factor. A marked element with anything else in
 * it is read like any other. Hidden text is read too: a leverage multiple is not allowed anywhere in the page.
 */
export function leverageText(node) {
	if (node.type === "text") return node.value;
	if (node.type !== "element" && node.name !== "#document") return "";
	if (["script", "style", "template"].includes(node.name)) return "";
	if (Object.hasOwn(node.attrs ?? {}, FEE_FACTOR_ATTRIBUTE) && FEE_FACTOR.test(plainText(node).replace(/\s+/g, " ").trim())) return " ";
	const text = (node.children ?? []).map(leverageText).join("");
	return SEPARATED.has(node.name) ? ` ${text} ` : text;
}

/**
 * `text` with the contract codes blanked (a code is a name, and the language lists' multiple patterns would otherwise
 * read "NIFTY 50 xyz:NIFTY" as the multiple "50 x"), but only real ones: a code of the snapshot (`coins`), or a code
 * written with a known deployer's prefix (`dexes`, `<dex>:<CODE>`, which a market that has left the snapshot or a new
 * one keeps). Anything else of the code's shape stays: "leverage:25X." is no contract (review of the integration
 * branch, 2026-11-29: blanking every match of CONTRACT_CODE_PATTERN hid it, which D's own check had reported as
 * "25X"). Without `known` nothing is blanked.
 */
export function withoutContractCodes(text, { coins = [], dexes = [] } = {}) {
	const listed = new Set(coins);
	const prefixes = new Set(dexes.filter((dex) => dex !== ""));
	return text.replace(new RegExp(CONTRACT_CODE_PATTERN.source, "gu"), (code) =>
		listed.has(code) || prefixes.has(code.slice(0, code.indexOf(":"))) ? " " : code,
	);
}

/**
 * The R5 patterns of a market page in `locale`: the English plan rules of R5 (english.mjs, which hold for every
 * language), the R5 entries of the language's list (`lists`, loadLocaleLists()), and the multiple, times, "leverage
 * of" and cross-margin patterns above.
 */
export function marketLeveragePatterns(locale, lists = new Map()) {
	const english = PLAN_RULES.filter((entry) => entry.rule === "R5").map((entry) => entry.pattern);
	const own = locale === "en" ? [] : (lists.get(locale)?.entries ?? []).filter((entry) => entry.rule === "R5").map((entry) => entry.regex);
	return [LEVERAGE_MULTIPLE, LEVERAGE_PREFIX, LEVERAGE_TIMES, LEVERAGE_OF, ...english, CROSS_MARGIN, ...own];
}

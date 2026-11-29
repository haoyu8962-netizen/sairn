// Writing-system checks of the content checker (work package F, deliverable 1): the text of a file must be written
// in its locale's script, and a translation must not keep too much English. Used by the checker on drafts, Q&A files
// and interface dictionaries, and by the dist tests on the restricted-location notice.

import { readFileSync } from "node:fs";

const HAN_VARIANTS = JSON.parse(readFileSync(new URL("./han-variants.json", import.meta.url), "utf8"));
const SIMPLIFIED_ONLY = new Set(HAN_VARIANTS.simplified);
const TRADITIONAL_ONLY = new Set(HAN_VARIANTS.traditional);

export const HAN_VARIANT_TABLE = HAN_VARIANTS;

/**
 * Thresholds of the script and residual-English checks. They are part of the rule set, so changing one changes
 * rulesVersion.
 */
export const WRITING_THRESHOLDS = {
	/** Japanese: kana as a share of kana + Han characters. Japanese prose runs well above it; Chinese has none. */
	minKanaShare: 0.1,
	/** Korean, Arabic, Hindi: the locale's script as a share of the letters that are not Latin. */
	minNativeShare: 0.8,
	/** Latin-script locales: letters of other scripts as a share of all letters. */
	maxForeignShareInLatin: 0.1,
	/** Non-Latin locales: Latin letters (after the exempt terms are removed) as a share of all letters. */
	maxLatinShare: 0.4,
	/** Spanish, French, German: distinctly English function words as a share of all words. */
	maxEnglishWordShare: 0.05,
	/** Below this many letters a text is too short to judge, and only the "has the script at all" test applies. */
	minLettersToMeasure: 40,
};

// Function words that are English and not also ordinary words of Spanish, French or German ("on", "or", "as", "an",
// "will", "in", "a" are left out for that reason).
export const ENGLISH_FUNCTION_WORDS = [
	"the", "and", "of", "to", "is", "are", "you", "your", "with", "for", "that", "this", "it", "be", "can", "not",
	"from", "by", "at", "what", "how", "when", "which", "they", "their", "there", "does", "do", "if", "into", "than",
];
const ENGLISH_WORDS = new Set(ENGLISH_FUNCTION_WORDS);

const LETTER = /\p{L}/u;
const SCRIPTS = {
	latin: /\p{Script=Latin}/u,
	han: /\p{Script=Han}/u,
	kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
	hangul: /\p{Script=Hangul}/u,
	arabic: /\p{Script=Arabic}/u,
	devanagari: /\p{Script=Devanagari}/u,
};

/** Counts the letters of each script, plus the simplified-only and traditional-only Han characters. */
export function scriptCounts(text) {
	const counts = { letters: 0, latin: 0, han: 0, kana: 0, hangul: 0, arabic: 0, devanagari: 0, other: 0, simplified: 0, traditional: 0 };
	for (const char of text) {
		if (!LETTER.test(char)) continue;
		counts.letters += 1;
		const script = Object.keys(SCRIPTS).find((name) => SCRIPTS[name].test(char));
		if (script) counts[script] += 1;
		else counts.other += 1;
		if (SIMPLIFIED_ONLY.has(char)) counts.simplified += 1;
		if (TRADITIONAL_ONLY.has(char)) counts.traditional += 1;
	}
	return counts;
}

const LATIN_LOCALES = new Set(["en", "es", "fr", "de"]);

/**
 * Problems with the script of `text` for `locale`, as messages (empty when it fits). `text` is prose only: the
 * caller removes code, value tokens, URLs and anchors first.
 */
export function scriptProblems(locale, text, thresholds = WRITING_THRESHOLDS) {
	const c = scriptCounts(text);
	const problems = [];
	const nonLatin = c.letters - c.latin;
	const measurable = c.letters >= thresholds.minLettersToMeasure;
	if (LATIN_LOCALES.has(locale)) {
		if (measurable && nonLatin / c.letters > thresholds.maxForeignShareInLatin) {
			problems.push(`${percent(nonLatin / c.letters)} of the letters are not Latin script, which does not fit ${locale}`);
		}
		return problems;
	}
	switch (locale) {
		case "ja": {
			if (c.kana === 0) problems.push("Japanese text has no kana");
			else if (c.kana / (c.kana + c.han) < thresholds.minKanaShare) {
				problems.push(`kana are only ${percent(c.kana / (c.kana + c.han))} of the kana and kanji`);
			}
			if (c.hangul > 0) problems.push("Japanese text contains Hangul");
			break;
		}
		case "zh-Hans":
		case "zh-Hant": {
			if (c.han === 0) problems.push("Chinese text has no Han characters");
			if (c.kana > 0) problems.push(`Chinese text contains ${c.kana} kana`);
			if (c.hangul > 0) problems.push("Chinese text contains Hangul");
			const own = locale === "zh-Hans" ? c.simplified : c.traditional;
			const other = locale === "zh-Hans" ? c.traditional : c.simplified;
			const otherName = locale === "zh-Hans" ? "traditional" : "simplified";
			if (other > 0 && other >= own) {
				problems.push(`${other} ${otherName}-only characters against ${own} of ${locale}: the text is in the other Chinese script`);
			}
			break;
		}
		case "ko":
		case "ar":
		case "hi": {
			const script = { ko: "hangul", ar: "arabic", hi: "devanagari" }[locale];
			const name = { ko: "Hangul", ar: "Arabic script", hi: "Devanagari" }[locale];
			if (c[script] === 0) problems.push(`${locale} text has no ${name}`);
			else if (nonLatin > 0 && c[script] / nonLatin < thresholds.minNativeShare) {
				problems.push(`${name} is only ${percent(c[script] / nonLatin)} of the non-Latin letters`);
			}
			break;
		}
		default:
			throw new Error(`no script rule for locale "${locale}"`);
	}
	return problems;
}

/**
 * The residual-English problem of a translation, or null. `text` is prose with the exempt terms already removed;
 * `functionWords` is the rule set's list (part of rulesVersion).
 */
export function residualEnglishProblem(locale, text, thresholds = WRITING_THRESHOLDS, functionWords = ENGLISH_FUNCTION_WORDS) {
	if (locale === "en") return null;
	if (LATIN_LOCALES.has(locale)) {
		const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
		if (words.length < thresholds.minLettersToMeasure / 4) return null;
		const englishWords = functionWords === ENGLISH_FUNCTION_WORDS ? ENGLISH_WORDS : new Set(functionWords);
		const english = words.filter((word) => englishWords.has(word)).length;
		const share = english / words.length;
		return share > thresholds.maxEnglishWordShare
			? `${percent(share)} of the words are English function words (limit ${percent(thresholds.maxEnglishWordShare)})`
			: null;
	}
	const c = scriptCounts(text);
	if (c.letters < thresholds.minLettersToMeasure) return null;
	const share = c.latin / c.letters;
	return share > thresholds.maxLatinShare
		? `${percent(share)} of the letters are Latin after exempt terms are removed (limit ${percent(thresholds.maxLatinShare)})`
		: null;
}

function percent(share) {
	return `${Math.round(share * 1000) / 10}%`;
}

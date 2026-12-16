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
	/** Spanish, French, German: a sentence of at least this many words must hold a function word of its language. */
	minWordsForNativeCheck: 6,
};

/**
 * Letters Spanish, French and German write and English does not: a short sentence holding one is not English
 * (`Riesgo de pérdida total.`, `Hebelwirkung kann Verluste verstärken.`; integration round 3, F important 4).
 */
export const NATIVE_LETTERS = {
	es: "áéíóúüñ¿¡",
	fr: "àâæçéèêëîïôœùûüÿ",
	de: "äöüß",
};

// Function words that are English and not also ordinary words of Spanish, French or German ("on", "or", "as", "an",
// "will", "in", "a" are left out for that reason).
export const ENGLISH_FUNCTION_WORDS = [
	"the", "and", "of", "to", "is", "are", "you", "your", "with", "for", "that", "this", "it", "be", "can", "not",
	"from", "by", "at", "what", "how", "when", "which", "they", "their", "there", "does", "do", "if", "into", "than",
];
const ENGLISH_WORDS = new Set(ENGLISH_FUNCTION_WORDS);

/**
 * English's closed-class words, the share list above plus the short ones left out of it because Spanish, French or
 * German write them too ("no", "on", "in", "an", "am", "plus"). A word of this list is no evidence that a sentence is
 * written in Spanish, French or German: "No margin remains after severe losses." has no Spanish word at all
 * (integration round 1, F important 2).
 */
export const ENGLISH_CLOSED_CLASS = [
	...ENGLISH_FUNCTION_WORDS,
	"a", "an", "as", "on", "or", "in", "no", "will", "am", "he", "she", "we", "us", "me", "my", "so", "up", "but",
	"all", "any", "some", "such", "plus", "per", "via", "its", "our", "his", "her", "him", "who", "was", "were", "has",
	"have", "had", "been", "may", "must", "should", "would", "could", "over", "under", "after", "before", "then",
];
const ENGLISH_CLOSED = new Set(ENGLISH_CLOSED_CLASS);

/**
 * Function words of Spanish, French and German (articles, prepositions, conjunctions, pronouns, the commonest verbs).
 * A sentence of these languages of six words or more has at least one; an English sentence without a single English
 * function word ("Perpetual trading involves significant financial risks.") has none either, which the English share
 * alone cannot see (2026-11-29, review round 2, important 5).
 */
export const NATIVE_FUNCTION_WORDS = {
	es: [
		"el", "la", "los", "las", "lo", "un", "una", "unos", "unas", "de", "del", "al", "y", "e", "o", "u", "que", "en", "es",
		"son", "por", "para", "con", "sin", "se", "su", "sus", "no", "ni", "como", "más", "pero", "si", "este", "esta",
		"estos", "estas", "ese", "esa", "hay", "ser", "está", "están", "puede", "pueden", "tu", "tus", "te", "le", "les",
		// Prepositions, added with the two-word rule for short sentences (integration round 2, F important 4).
		"sobre", "entre", "desde", "hasta", "hacia", "según", "durante", "ante", "bajo", "tras",
	],
	fr: [
		"le", "la", "les", "l", "un", "une", "des", "de", "du", "d", "et", "ou", "que", "qu", "qui", "en", "est", "sont",
		"pour", "par", "avec", "sans", "se", "s", "sa", "son", "ses", "ne", "n", "pas", "ni", "au", "aux", "ce", "cet",
		"cette", "ces", "il", "elle", "ils", "vous", "votre", "vos", "nous", "on", "dans", "sur", "peut", "peuvent", "plus", "si",
		"entre", "chez", "vers", "depuis", "pendant", "selon", "sous",
	],
	de: [
		"der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "eines", "und", "oder", "ist",
		"sind", "zu", "zum", "zur", "im", "in", "mit", "von", "vom", "für", "auf", "aus", "bei", "nicht", "kein", "keine",
		"sich", "sie", "es", "er", "wir", "ihr", "ihre", "ihren", "kann", "können", "als", "auch", "wie", "an", "am", "nach", "wird", "werden",
		"über", "unter", "zwischen", "durch", "gegen", "ohne", "um", "bis", "seit", "während",
	],
};
const NATIVE_WORDS = Object.fromEntries(Object.entries(NATIVE_FUNCTION_WORDS).map(([locale, words]) => [locale, new Set(words)]));

/**
 * Product and protocol names that stay in Latin script in every language; never counted as residual English. Words
 * written in capitals (tickers and abbreviations such as BTC, ETH, TP/SL) are not counted either (latinNames()).
 */
export const EXEMPT_TERMS = [
	"Hyperliquid", "HyperCore", "HyperEVM", "HIP-1", "HIP-2", "HIP-3", "USDC", "USDH", "USDT", "USD", "HYPE",
	"Arbitrum", "Circle", "CCTP", "TWAP", "GTC", "IOC", "ALO", "TP/SL", "EVM", "API", "PnL", "Privy",
];

/** `text` with the exempt names and every word written in capitals (2 or more, digits and hyphens allowed) blanked. */
export function withoutLatinNames(text, names = EXEMPT_TERMS) {
	const escaped = [...names].filter(Boolean).sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const named = escaped.length > 0 ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})(?![\\p{L}\\p{N}])`, "giu"), " ") : text;
	return named.replace(/(?<![\p{L}\p{N}])[A-Z][A-Z0-9]*(?:[-/][A-Z0-9]+)*(?![\p{L}\p{N}])/gu, (word) => (/[A-Z].*[A-Z0-9]/.test(word) ? " " : word));
}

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
 * The different function words of `locale` (Spanish, French or German) in `text` that are not English closed-class
 * words too: the evidence that a short sentence is written in the language ("los", "tu"; not "no", "on", "in").
 * Empty for any other locale.
 */
export function nativeOnlyWords(locale, text, nativeWords = NATIVE_FUNCTION_WORDS, englishClosedClass = ENGLISH_CLOSED_CLASS) {
	const listed = nativeWords[locale];
	if (!listed) return [];
	const closed = new Set(englishClosedClass);
	const native = new Set(listed.filter((word) => !closed.has(word)));
	return [...new Set((text.toLowerCase().match(/\p{L}+/gu) ?? []).filter((word) => native.has(word)))];
}

/**
 * Why a short sentence of Spanish, French or German (a risk sentence or a restricted-location notice) looks English,
 * or null (shared contract, F's specification "2026-11-30 补充"; integration round 3, F important 4). It looks English
 * when it holds no evidence of its language, neither a function word of the language that English does not write
 * (nativeOnlyWords()) nor a letter of the language that English does not write (NATIVE_LETTERS), or when it holds more
 * English closed-class words (that the language does not write) than such function words. `Riesgo de pérdida total.`,
 * `Risque de perte totale.` and `Hebelwirkung kann Verluste verstärken.` pass; `Trading on margin magnifies losses.`
 * does not. Null for any other locale.
 */
export function englishLookingProblem(locale, text, nativeWords = NATIVE_FUNCTION_WORDS, englishClosedClass = ENGLISH_CLOSED_CLASS) {
	text = text.normalize("NFC"); // a decomposed é (e + U+0301) is the letter é (round 3 re-check)
	const listed = nativeWords[locale];
	if (!listed || !NATIVE_LETTERS[locale]) return null;
	const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
	const own = new Set(listed);
	const closed = new Set(englishClosedClass);
	const native = words.filter((word) => own.has(word) && !closed.has(word));
	const english = words.filter((word) => closed.has(word) && !own.has(word));
	const letters = [...new Set([...text.toLowerCase()].filter((char) => NATIVE_LETTERS[locale].includes(char)))];
	if (native.length === 0 && letters.length === 0) {
		return `not written in ${locale}: none of its function words that English does not write and none of its letters (${NATIVE_LETTERS[locale]})`;
	}
	if (english.length > native.length) {
		return `not written in ${locale}: more English function words (${english.join(", ")}) than ${locale} ones (${native.join(", ") || "none"})`;
	}
	return null;
}

/**
 * The residual-English problem of a translation, or null. `text` is prose with the exempt terms already removed
 * (withoutLatinNames()); `functionWords`, `nativeWords` and `englishClosedClass` are the rule set's lists (part of
 * rulesVersion). Spanish, French and German are Latin script like English, so two word tests stand in for the script:
 * no sentence of six words or more without a function word of the language that is not also an English one, and
 * English function words at most 5% of all words.
 */
export function residualEnglishProblem(locale, text, thresholds = WRITING_THRESHOLDS, functionWords = ENGLISH_FUNCTION_WORDS, nativeWords = NATIVE_FUNCTION_WORDS, englishClosedClass = ENGLISH_CLOSED_CLASS) {
	text = text.normalize("NFC"); // as englishLookingProblem()
	if (locale === "en") return null;
	if (LATIN_LOCALES.has(locale)) {
		const closed = englishClosedClass === ENGLISH_CLOSED_CLASS ? ENGLISH_CLOSED : new Set(englishClosedClass);
		const listed = nativeWords === NATIVE_FUNCTION_WORDS ? NATIVE_WORDS[locale] : new Set(nativeWords[locale] ?? []);
		// Evidence of the language: its function words that English does not also write.
		const native = listed ? new Set([...listed].filter((word) => !closed.has(word))) : null;
		// Sentence by sentence: one of six words or more without a single function word of the language is English
		// (or another language) left in, whatever its English function words. A letter of the language that English
		// does not write (NATIVE_LETTERS) is evidence too: "Atención, operar implica pérdidas potencialmente graves."
		// is Spanish (integration round 3 check, F important 4; F's 2026-11-30 supplement).
		const letters = NATIVE_LETTERS[locale] ?? "";
		for (const sentence of text.split(/[.!?;:\n。！？]+(?=\s|$)|\n/u)) {
			const sentenceWords = sentence.toLowerCase().match(/\p{L}+/gu) ?? [];
			const nativeLetter = [...sentence.toLowerCase()].some((char) => letters.includes(char));
			if (native && sentenceWords.length >= thresholds.minWordsForNativeCheck && !nativeLetter && !sentenceWords.some((word) => native.has(word))) {
				return `"${sentence.trim().slice(0, 80)}" has ${sentenceWords.length} words and no ${locale} function word: it is not written in ${locale}`;
			}
		}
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

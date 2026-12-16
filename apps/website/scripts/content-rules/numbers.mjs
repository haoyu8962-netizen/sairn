// Numbers in drafts (shared contract §4.2 and §4.4; work package F, 2026-11-29; integration round 1, decision 2:
// every number is refused by default).
//
// Every number a reader sees in a draft's text (any decimal digit, \p{Nd}, of any script) is reported, wherever it is
// and whatever the words around it, unless:
//   1. it is the value of a value token ({{value:…}}), which the build fills from the registry: the checker reads the
//      source, where the token is still a token, so its value is never in the text;
//   2. it is one of the numbers a critical fact of the validity table lists in `numbers`, in a section that fact
//      anchors (a worked example; contract §4.4);
//   3. it is part of a contract code of the market snapshot (`para:2Y`), of a product name in NUMBER_NAMES
//      (`HIP-3`), or of the full display name of a registered market (`S&P 500`, `NIFTY 50`; the checker reads the
//      names from src/config/market-registry.ts), which are names, not numbers;
//   4. its whole sentence matches an entry of the locale's allow list (ALLOWED_SENTENCES), which is empty: the
//      reading time is printed by the template, never written in a draft.
// There is no list of units any more: "0.045 percent", "6 months", "3 standard contracts", "₹ 500" are all numbers.
// A number spelled in words ("eight hours") is not seen; see the README's known limits.
//
// Numbers are compared in canonical form (decimalOf): the locale's own decimal mark and grouping read, no grouping,
// no superfluous zeros, a leading decimal mark read as "0." (".045" is 0.045). So English "1.234" is 1.234 and
// Japanese "1,234" is 1234, and German "0,045" is 0.045.

/** Digits of any script, as ASCII (after NFKC, which already maps full-width and mathematical digits). */
export function asciiDigits(text) {
	return text.replace(/\p{Nd}/gu, (digit) => {
		if (digit >= "0" && digit <= "9") return digit;
		const code = digit.codePointAt(0);
		let value = 0;
		while (value < 9 && /\p{Nd}/u.test(String.fromCodePoint(code - value - 1))) value += 1;
		return String(value);
	});
}

/**
 * One number as written (digits already ASCII): a sign, digits, and groups after a separator (`.` `,` `٫` `٬` `'`
 * `’`, a space before three digits), or a leading decimal mark (`.045`, `,5`). Whatever comes before it is not looked
 * at (integration round 2, F blocking 1 and D important 2): a quote, an apostrophe, a full-width or any other mark
 * (`'500'`, `’999`, `’٣’`), a letter (`共成交123笔`, `v2`). A scan never starts inside a number, which it reads whole.
 * A `-` or `+` right after a letter or a digit is a hyphen, not a sign: `2027-03-31` is 2027, 03 and 31. A true minus
 * sign (U+2212; the checker reads U+FE63 and U+FF0D as one, see TRUE_MINUS) is a sign wherever it is: `USD−500` is
 * −500 (integration round 3, F blocking 2).
 */
export const NUMBER_PATTERN = /(?:(?<![\p{L}\p{N}])[-+](?=[.,٫]?\d)|−(?=[.,٫]?\d))?(?:\d+|[.,٫](?=\d))(?:[.,٫٬'’]\d+|[    ]\d{3}(?!\d))*\d*/u;

/**
 * The minus signs that are no hyphen: U+2212 MINUS SIGN, U+FE63 SMALL HYPHEN-MINUS and U+FF0D FULLWIDTH HYPHEN-MINUS
 * (NFKC turns the last two into the ASCII hyphen, so the checker reads them as U+2212 before NFKC).
 */
export const TRUE_MINUS = /[−﹣－]/u;
const NUMBER = new RegExp(NUMBER_PATTERN.source, "gu");

/**
 * Product names that hold a digit and are names, not numbers. Written here, so a change goes through code review
 * (README, "专名"); the registered markets' names are added by the checker from the registry. Part of rulesVersion.
 */
export const NUMBER_NAMES = ["HIP-1", "HIP-2", "HIP-3"];

/**
 * Whole sentences in which a number is allowed, per locale, each with its reason. Empty on purpose (decision 2 of
 * integration round 1): a draft writes no reading time or content count. Part of rulesVersion.
 */
export const ALLOWED_SENTENCES = { en: [], "zh-Hans": [], "zh-Hant": [], ja: [], ko: [], es: [], fr: [], de: [], ar: [], hi: [] };

/** The decimal marks of each locale; the other separators group digits. */
const DECIMAL_COMMA = new Set(["de", "es", "fr"]);
const SEPARATOR = /[.,٫٬'’    ]/g;

/**
 * A number as written in `locale`, as a canonical decimal (contract §4.4: no grouping, no superfluous zeros, no
 * exponent). The locale's decimal mark is `,` in German, Spanish and French and `.` elsewhere; `٫` is always a
 * decimal mark and `٬`, `'`, `’` and spaces always group. A grouping mark that cannot be one (fewer or more than three
 * digits after it, or a leading group of 0, as in "0.045" written in Spanish) is read as the decimal mark, the
 * writer's other convention, and so is a mark before the first digit (".045"). Hindi groups by two above the thousands
 * (1,00,000), which is read as grouping too.
 */
export function decimalOf(written, locale) {
	let text = asciiDigits(written.normalize("NFKC")).replace(/^[−]/, "-").replace(/^\+/, "");
	const sign = text.startsWith("-") ? "-" : "";
	text = text.replace(/^-/, "");
	if (/^[.,٫]/.test(text)) text = `0${text}`;
	const decimalMark = DECIMAL_COMMA.has(locale) ? "," : ".";
	const separators = [...text.matchAll(SEPARATOR)];
	let integer = text;
	let fraction = "";
	const split = (separator) => {
		integer = text.slice(0, separator.index);
		fraction = text.slice(separator.index + 1);
	};
	const last = separators.at(-1);
	if (last) {
		const char = last[0];
		const marks = separators.filter((separator) => separator[0] === char).length;
		if (char === "٫" || (char === decimalMark && marks === 1)) split(last);
		else if ((char === "." || char === ",") && marks === 1) {
			const groups = text.split(char);
			const valid = groups[1].length === 3 && !/^0+$/.test(groups[0].replace(SEPARATOR, "")) && (locale === "hi" || separators.every((separator) => text.slice(separator.index + 1).split(SEPARATOR)[0].length === 3));
			if (!valid) split(last);
		}
	}
	integer = integer.replace(SEPARATOR, "").replace(/^0+(?=\d)/, "");
	fraction = fraction.replace(SEPARATOR, "").replace(/0+$/, "");
	if (integer === "") integer = "0";
	const decimal = fraction === "" ? integer : `${integer}.${fraction}`;
	return /^0(?:\.0*)?$/.test(decimal) ? "0" : `${sign}${decimal}`;
}

/** Every number of a text (any script), each with its index and as written. */
export function numberMatches(text) {
	const view = asciiDigits(text);
	return [...view.matchAll(NUMBER)].map((match) => ({ index: match.index, written: match[0] }));
}

/** Every number of a text, canonical for `locale`. */
export function numbersOf(text, locale) {
	return numberMatches(asciiDigits(text.normalize("NFKC"))).map((match) => decimalOf(match.written, locale));
}

/**
 * The sentences of a text with their start index: a line break (a block boundary) always ends one, and so does a
 * full stop, question or exclamation mark followed by white space or the end (a CJK, Arabic or Devanagari one
 * anywhere). "0.045" is one sentence.
 */
export function sentencesOf(text) {
	const sentences = [];
	let start = 0;
	const cut = (end) => {
		const piece = text.slice(start, end);
		if (piece.trim() !== "") sentences.push({ index: start, text: piece });
		start = end;
	};
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (char === "\n") cut(index + 1);
		else if ("。！？؟।".includes(char)) cut(index + 1);
		else if (".!?".includes(char) && (index + 1 === text.length || /\s/.test(text[index + 1]))) cut(index + 1);
	}
	cut(text.length);
	return sentences;
}

// Hard-coded numbers in drafts (shared contract §4.2 and §4.4; work package F, 2026-11-29: refused by default).
//
// A rate, an amount, a duration, a size or a date written in a draft's text is reported, wherever it is and whatever
// the sentence around it says. Only three things let one through:
//   1. it is a value token ({{value:…}}), which the build fills from the registry;
//   2. it is one of the numbers a critical fact of the validity table lists in `numbers`, in a section that fact
//      anchors (a worked example; contract §4.4);
//   3. it sits in a benign wording of the locale's short list below (a reading time, a count of the article's own
//      content), each entry with its reason. The list is part of rulesVersion.
// The checker no longer looks for "market context" in the sentence or the heading: that guess was what review round 2
// kept getting around (a context one sentence earlier, in a table cell next door, in a list item above).
//
// Numbers are compared in canonical form (decimalOf): the locale's own decimal mark and grouping read, no grouping,
// no superfluous zeros. So English "1.234" is 1.234 and Japanese "1,234" is 1234, and German "0,045" is 0.045.

/** One number as written: a sign, digits, and groups after a separator (`.` `,` `٫` `٬` `'` `’`, a space before three digits). */
export const NUMBER_PATTERN = /(?<![\p{L}\p{N}_.,])[-+−]?\d+(?:[.,٫٬'’]\d+|[    ]\d{3}(?!\d))*/u;
const NUM = String.raw`[-+−]?\d+(?:[.,٫٬'’]\d+|[    ]\d{3}(?!\d))*`;
const END = String.raw`(?![\p{L}\p{N}])`;
const JOIN = String.raw`(?:\s|[-‐‑‒–])?`;

// Month names of English, Spanish, French and German. English "may" is also a verb ("step 2 may fail"), so after a
// day it counts only with a year; the abbreviations count only before a day ("Mar 31").
const MONTHS_FULL = [
	"january|february|march|april|june|july|august|september|october|november|december",
	"enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre",
	"janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre",
	"januar|j[äa]nner|februar|m[äa]rz|juni|juli|oktober|dezember",
].join("|");
const MONTHS_ABBREVIATED = "jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
const MONTHS_AR = "يناير|فبراير|مارس|أبريل|إبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر|كانون الثاني|شباط|آذار|نيسان|أيار|حزيران|تموز|آب|أيلول|تشرين الأول|تشرين الثاني|كانون الأول";
const MONTHS_HI = "जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर";

/** The kinds of hard-coded number, each a pattern over the text a reader sees (digits already ASCII). */
export const HARD_CODED_NUMBER = [
	{
		name: "rate",
		pattern: new RegExp(String.raw`${NUM}${JOIN}(?:%|‰|‱|٪|(?:bps?|basis points?|por ciento|pour ?cent|Prozent|प्रतिशत)${END}|パーセント|퍼센트)`, "giu"),
	},
	{
		name: "amount",
		pattern: new RegExp(
			String.raw`[$€£¥]\s?${NUM}|${NUM}${JOIN}(?:(?:USDC|USDH|USDT|USD|HYPE|dollars?|d[óo]lares|Dollar)${END}|美元|ドル|달러|دولار|डॉलर)`,
			"giu",
		),
	},
	{
		name: "duration",
		pattern: new RegExp(
			String.raw`${NUM}${JOIN}(?:(?:hours?|hrs?|h|minutes?|mins?|seconds?|secs?|days?|weeks?|horas?|minutos?|segundos?|d[ií]as?|semanas?|heures?|secondes?|jours?|semaines?|Stunden?|Minuten?|Sekunden?|Tage?n?|Wochen?)${END}|時間|分間|分(?!の)|秒|日間|週間|小时|小時|分钟|分鐘|天|周(?!年)|週(?!年)|시간|분(?![기의])|초(?![과기])|일간|주간|ساعات|ساعة|دقائق|دقيقة|ثوان|ثانية|أيام|يوم|أسابيع|أسبوع|घंटे|घंटा|मिनट|सेकंड|दिन|सप्ताह|हफ़्ते|हफ्ते)`,
			"giu",
		),
	},
	{
		name: "size",
		pattern: new RegExp(
			String.raw`${NUM}${JOIN}(?:(?:contracts?|lots?|contratos?|contrats?|Kontrakte?n?)${END}|契約|枚|张合约|張合約|[张張](?!\s*(?:图|圖|照片|表格|表|卡|纸|紙|截图|截圖))|계약|عقود|عقدًا|عقدا|عقد|अनुबंध|कॉन्ट्रैक्ट)`,
			"giu",
		),
	},
	{
		name: "date",
		pattern: new RegExp(
			[
				// 2027-03-31, 2027/03/31, 31/03/2027, 31.03.2027, 03-31-2027
				String.raw`(?<!\d)\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)`,
				String.raw`(?<![\d.])\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}(?![\d.])`,
				// March 31, 2027 · 31 March 2027 · 31. März 2027 · 31 de marzo de 2027 · le 31 mars
				String.raw`(?<!\p{L})(?:${MONTHS_FULL}|may|${MONTHS_ABBREVIATED})\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?${END}`,
				String.raw`(?<![\d.])\d{1,2}(?:st|nd|rd|th|er|\.)?\s+(?:de\s+)?(?:(?:${MONTHS_FULL})(?:\.?\s+(?:de\s+)?\d{4})?|may,?\s+\d{4})${END}`,
				// 2027年3月31日 · 3月31日 · 2027년 3월 31일 · 3월 31일
				String.raw`(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号號]`,
				String.raw`(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일`,
				// Arabic and Hindi month names next to a day
				String.raw`\d{1,2}\s+(?:${MONTHS_AR})(?:\s+\d{4})?`,
				String.raw`\d{1,2}\s+(?:${MONTHS_HI})(?:,?\s+\d{4})?`,
			].join("|"),
			"giu",
		),
	},
];

// The benign wordings, per locale: a number in one of these is not a market parameter. Keep the list short; every
// entry says why. `NUM` stands for a number.
const benign = (id, pattern, why) => ({ id, pattern: pattern.replaceAll("NUM", NUM), why });
const READING = "the article's own reading time, shown to the reader; no market parameter is a reading time";
const CONTENT = "a count of what the article itself compares or lists, not a contract size";
const VIDEO = "the length of a video the article embeds, not a market parameter";
export const BENIGN_NUMBERS = {
	en: [
		benign("en.reading-time", String.raw`(?<!\p{L})(?:read(?:s|ing)?\s+(?:this|it|the (?:article|guide|page))?\s*in\s+(?:about\s+|under\s+)?NUM\s*(?:minutes?|mins?)|NUM[-\s]?min(?:ute)?s?\s+read|reading time:?\s*(?:about\s+)?NUM\s*(?:minutes?|mins?))(?!\p{L})`, READING),
		benign("en.content-count", String.raw`(?<!\p{L})(?:this|the)\s+(?:article|guide|page|table|lesson)\s+(?:compares|lists|covers|explains|describes)\s+NUM\s+(?:contracts?|markets?)(?!\p{L})`, CONTENT),
	],
	"zh-Hans": [
		benign("zh-hans.reading-time", String.raw`NUM\s*分钟(?:即可)?读完|阅读(?:时间|时长)[:：]?\s*(?:约\s*)?NUM\s*分钟`, READING),
		benign("zh-hans.video-length", String.raw`视频(?:长|时长)(?:为|约)?\s*NUM\s*分钟`, VIDEO),
		benign("zh-hans.content-count", String.raw`本文(?:比较|对比|列出|介绍)(?:了)?\s*NUM\s*[份个張张]合约`, CONTENT),
	],
	"zh-Hant": [
		benign("zh-hant.reading-time", String.raw`NUM\s*分鐘(?:即可)?讀完|閱讀(?:時間|時長)[:：]?\s*(?:約\s*)?NUM\s*分鐘`, READING),
		benign("zh-hant.video-length", String.raw`影片(?:長|時長)(?:為|約)?\s*NUM\s*分鐘`, VIDEO),
		benign("zh-hant.content-count", String.raw`本文(?:比較|對比|列出|介紹)(?:了)?\s*NUM\s*[份個張]合約`, CONTENT),
	],
	ja: [
		benign("ja.reading-time", String.raw`NUM\s*分で読め(?:ます|る)|読了(?:時間)?[:：]?\s*(?:約\s*)?NUM\s*分`, READING),
		benign("ja.content-count", String.raw`(?:この|本)記事(?:では|は)\s*NUM\s*(?:契約|銘柄|市場)を(?:比べ|比較し|紹介し|取り上げ)`, CONTENT),
	],
	ko: [
		benign("ko.reading-time", String.raw`NUM\s*분(?:이면|만에|안에|\s*안에)?\s*읽을\s*수|읽는\s*데\s*NUM\s*분`, READING),
		benign("ko.content-count", String.raw`이\s*글(?:은|에서는)\s*NUM\s*계약을\s*(?:비교|소개|설명)`, CONTENT),
	],
	es: [
		benign("es.reading-time", String.raw`(?<!\p{L})(?:(?:lee|leer|lectura de)\s+(?:este art[ií]culo\s+)?en\s+NUM\s+minutos?|tiempo de lectura:?\s*NUM\s+minutos?)(?!\p{L})`, READING),
		benign("es.content-count", String.raw`(?<!\p{L})este art[ií]culo\s+(?:compara|enumera|explica|describe|repasa)\s+NUM\s+contratos(?!\p{L})`, CONTENT),
	],
	fr: [
		benign("fr.reading-time", String.raw`(?<!\p{L})(?:(?:lisez|lire)\s+(?:cet article\s+)?en\s+NUM\s+minutes?|temps de lecture\s*:?\s*NUM\s+min(?:utes?)?)(?!\p{L})`, READING),
		benign("fr.content-count", String.raw`(?<!\p{L})cet article\s+(?:compare|pr[ée]sente|explique|d[ée]crit)\s+NUM\s+contrats(?!\p{L})`, CONTENT),
	],
	de: [
		benign("de.reading-time", String.raw`(?<!\p{L})(?:Lesezeit:?\s*(?:ca\.\s*)?NUM\s*Minuten?|in\s+NUM\s+Minuten\s+(?:ge)?lesen)(?!\p{L})`, READING),
		benign("de.content-count", String.raw`(?<!\p{L})(?:dieser|der)\s+Artikel\s+(?:vergleicht|erkl[äa]rt|beschreibt)\s+NUM\s+Kontrakte(?!\p{L})`, CONTENT),
	],
	ar: [
		benign("ar.reading-time", String.raw`اقرأ\s+(?:هذا\s+المقال\s+)?في\s+NUM\s+(?:دقائق|دقيقة)|مدة\s+القراءة:?\s*NUM\s+(?:دقائق|دقيقة)`, READING),
		benign("ar.content-count", String.raw`يقارن\s+هذا\s+المقال\s+بين\s+NUM\s+عقود`, CONTENT),
	],
	hi: [
		benign("hi.reading-time", String.raw`NUM\s+मिनट\s+में\s+पढ़|पढ़ने\s+का\s+समय:?\s*NUM\s+मिनट`, READING),
		benign("hi.content-count", String.raw`यह\s+लेख\s+NUM\s+अनुबंध(?:ों)?\s+की\s+तुलना`, CONTENT),
	],
};
const BENIGN_REGEX = new Map(Object.entries(BENIGN_NUMBERS).map(([locale, entries]) => [locale, entries.map((entry) => ({ ...entry, regex: new RegExp(entry.pattern, "giu") }))]));

/** The ranges of `text` that a benign wording of `locale` covers, as [start, end, id]. */
export function benignRanges(text, locale, lists = BENIGN_REGEX) {
	const ranges = [];
	for (const entry of lists.get(locale) ?? []) {
		const regex = entry.regex ?? new RegExp(entry.pattern, "giu");
		for (const match of text.matchAll(new RegExp(regex.source, regex.flags))) ranges.push([match.index, match.index + match[0].length, entry.id]);
	}
	return ranges;
}

/** Arabic-Indic, extended Arabic-Indic and Devanagari digits as ASCII. */
export function asciiDigits(text) {
	return text.replace(/[٠-٩۰-۹०-९]/g, (digit) => {
		const code = digit.charCodeAt(0);
		const zero = code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
		return String(code - zero);
	});
}

/** The decimal marks of each locale; the other separators group digits. */
const DECIMAL_COMMA = new Set(["de", "es", "fr"]);
const SEPARATOR = /[.,٫٬'’    ]/g;

/**
 * A number as written in `locale`, as a canonical decimal (contract §4.4: no grouping, no superfluous zeros, no
 * exponent). The locale's decimal mark is `,` in German, Spanish and French and `.` elsewhere; `٫` is always a
 * decimal mark and `٬`, `'`, `’` and spaces always group. A grouping mark that cannot be one (fewer or more than three
 * digits after it, or a leading group of 0, as in "0.045" written in Spanish) is read as the decimal mark, the
 * writer's other convention. Hindi groups by two above the thousands (1,00,000), which is read as grouping too.
 */
export function decimalOf(written, locale) {
	let text = written.replace(/^[−]/, "-").replace(/^\+/, "");
	const sign = text.startsWith("-") ? "-" : "";
	text = text.replace(/^-/, "");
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
	const decimal = fraction === "" ? integer : `${integer}.${fraction}`;
	return decimal === "0" || /^0?\.?$/.test(decimal) ? "0" : `${sign}${decimal}`;
}

/** Every number of a text, canonical for `locale`. */
export function numbersOf(text, locale) {
	return (asciiDigits(text.normalize("NFKC")).match(new RegExp(NUMBER_PATTERN.source, "gu")) ?? []).map((written) => decimalOf(written, locale));
}

export { NUM };

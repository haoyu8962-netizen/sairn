// The numbers of a dated article (front matter `dataAsOf`; operator decision 2026-12-17): which of them is a trading
// fee's rate, whether the body shows the day they are from, and the same figure written in two languages. Every text
// here is the checker's number view: ASCII digits after NFKC, contract codes and product names blanked.

import { decimalOf, numberMatches } from "./numbers.mjs";

/** The numbers of a day "YYYY-MM-DD" without leading zeros, or null when it is not a real day. */
export function dayParts(value) {
	const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
	if (match === null) return null;
	const time = Date.parse(`${value}T00:00:00Z`);
	if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
	return { year: match[1], month: String(Number(match[2])), day: String(Number(match[3])) };
}

// --------------------------------------------------------------------------------------------------------------
// Fee rates

/** Words of a trading fee, in the ten languages: a rate in a sentence with one comes from a value token. */
export const FEE_WORDS =
	/手续费|手續費|费率|費率|费用|費用|收费|收費|收取|交易费|交易費|服务费|服務費|佣金|吃单|吃單|挂单|掛單|成交(?:费|費|收|时|時)|[开開平](?:仓|倉)(?:费|費)|(?:交易|下单|下單)成本|抽(?:成|佣|取)?(?=\s*[\d.])|收(?=\s*[\d.])|手数料|コスト|テイカー|メイカー|수수료|비용|테이커|메이커|(?<![\p{L}])(?:fees?|commissions?|takers?|makers?|builder|costs?|charges?|comisi[oó]n(?:es)?|tarifas?|cobra(?:n|mos)?|cuestan?|costes?|costos?|frais|co[uû]t(?:e|s)?|pr[eé]l[eè]ve|geb[uü]hr(?:en)?|kostet|kosten)(?![\p{L}])|رسوم|عمولة|تكلفة|शुल्क|फ़?ीस|कमीशन|लागत/iu;
/** Fees that are not this site's: a perpetual's funding rate and what a network charges. */
export const OTHER_FEES =
	/(?:资金|資金)(?:费率|費率|费用|費用|费|費)|資金調達(?:率|コスト)?|(?:网络|網路|網絡|链上|鏈上|矿工|礦工|gas\s*)(?:手续费|手續費|费用|費用|费|費)|네트워크\s*수수료|가스\s*(?:수수료|비용)|펀딩\s*(?:비용?|수수료)|ネットワーク(?:手数料|コスト)|ガス(?:代|手数料)|(?<![\p{L}])(?:funding (?:fees?|costs?)|(?:network|gas|priority|base|on-?chain) (?:fees?|costs?)|comisi[oó]n(?:es)? de (?:la )?red|tarifas? de (?:la red|gas|financiaci[oó]n)|frais de (?:r[eé]seau|gaz|financement)|netzwerkgeb[uü]hr(?:en)?|gasgeb[uü]hr(?:en)?|finanzierungskosten)(?![\p{L}])|رسوم (?:الشبكة|الغاز|التمويل)|(?:नेटवर्क|गैस|फंडिंग) (?:शुल्क|फ़?ीस)/giu;

const RATE_AFTER = /^\s*(?:[%％﹪٪‰]|个?(?:基点|百分点)|個?(?:基點|百分點)|ベーシスポイント|パーセント|베이시스|퍼센트|(?:bps?|basis points?|per ?cent|por ciento|pour cent|prozent|basispunkte?|puntos? b[aá]sicos?|points? de base)(?![\p{L}])|نقاط? أساس|نقطة أساس|في المئة|प्रतिशत|फ़?ीसदी|बेसिस)/iu;
const RATE_BEFORE = /(?:[%％﹪٪‰]|[万萬千百]分之)\s*$/u;
/** A percentage that says how much something moved is no rate: "fees fell 40%", "上涨了 35%". */
const MOVED_BEFORE =
	/(?:(?:上涨|上漲|下跌|[涨漲跌]|增长|增長|增加|减少|減少|下降|降低|回落)(?:了|约|約|近|超过|超過|逾|幅|幅度|大约|大約)*|(?<![\p{L}])(?:rose|fell|grew|dropped|increased|decreased|up|down|gained|lost|declined|jumped|rising|falling|subi[oó]|cay[oó]|baj[oó]|creci[oó]|aument[oó]|augment[eé]|baiss[eé]|gestiegen|gefallen)(?:\s+(?:by|about|around|roughly|nearly|over|more than|un|de|d'environ|um))*|(?<![\p{L}])um)\s*$/iu;
const MOVED_AFTER = /^\s*[%％﹪٪]\s*(?:増|減|上昇|下落|증가|감소|상승|하락|올랐|내렸|gestiegen|gefallen)/iu;
const NUMBER_HEAD = /^[-+−]?(?:\d|[.,٫٬'’    ](?=\d))+/u;

/**
 * Whether the number at `index` of `text`, inside `sentence`, is a trading fee's rate: a percentage, basis points or
 * a 万分之 fraction, in a sentence that has a fee word (`feeWords`) or names this site (`aboutSite`).
 */
export function isFeeRate(text, index, sentence, { feeWords = FEE_WORDS, aboutSite = false }) {
	const before = text.slice(Math.max(0, index - 60), index);
	const after = text.slice(index, index + 80).replace(NUMBER_HEAD, "");
	if (!RATE_AFTER.test(after) && !RATE_BEFORE.test(before)) return false;
	if (MOVED_BEFORE.test(before) || MOVED_AFTER.test(after)) return false;
	return aboutSite || feeWords.test(sentence.replace(OTHER_FEES, " "));
}

// --------------------------------------------------------------------------------------------------------------
// Days

const names = new Map();
function monthNames(month, locale) {
	const key = `${locale} ${month}`;
	if (!names.has(key)) names.set(key, namesOfMonth(month, locale));
	return names.get(key);
}

function namesOfMonth(month, locale) {
	const date = new Date(Date.UTC(2026, Number(month) - 1, 1));
	const written = [locale === "ar" ? "ar-u-nu-latn" : locale, "en"].flatMap((of) =>
		["long", "short"].map((style) => new Intl.DateTimeFormat(of, { month: style, day: "numeric", timeZone: "UTC" }).formatToParts(date).find((part) => part.type === "month").value.replace(/\.$/, "")),
	);
	return [...new Set(written.map((name) => name.normalize("NFKC")))].filter((name) => /^[\p{L}\p{M}]+$/u.test(name));
}

/** Whether `text` shows the day `{ year, month, day }` as `locale` writes it, its parts in order. */
export function showsDay(text, { year, month, day }, locale) {
	const name = `(?:${monthNames(month, locale).join("|")})\\.?`;
	const d = `0?${day}(?:st|nd|rd|th|er|\\.)?`;
	const forms = [
		`${year}\\s*[-/.年년]\\s*0?${month}\\s*[-/.月월]\\s*0?${day}`,
		`${d}\\s*(?:de\\s+|of\\s+)?${name},?\\s*(?:del?\\s+)?${year}`,
		`${name}\\s*${d},?\\s*${year}`,
		// Day first, except in English, where 01/12/2026 is January to one reader and December to another.
		...(locale === "en" ? [] : [`0?${day}\\s*[-/.]\\s*0?${month}\\s*[-/.]\\s*${year}`]),
	];
	return new RegExp(`(?<!\\d)(?:${forms.join("|")})(?!\\d)`, "iu").test(text);
}

// --------------------------------------------------------------------------------------------------------------
// The same figures in two languages

const CJK_SCALE = { 百: 1e2, 千: 1e3, 万: 1e4, 萬: 1e4, 亿: 1e8, 億: 1e8, 兆: 1e12, 백: 1e2, 천: 1e3, 만: 1e4, 억: 1e8, 조: 1e12 };
const CJK_UNIT = /^\s*([百千万萬亿億兆백천만억조]+)(?!分)/u;
/** Longest first where one starts another. Spanish and German "billón/Billion" is a million million. */
const WORD_SCALES = {
	en: [["thousand", 1e3], ["million|mn", 1e6], ["billion|bn", 1e9], ["trillion|tn", 1e12]],
	es: [["mil millones", 1e9], ["mil", 1e3], ["millones|mill[oó]n", 1e6], ["billones|bill[oó]n", 1e12]],
	fr: [["mille", 1e3], ["millions?", 1e6], ["milliards?", 1e9], ["billions?", 1e12]],
	de: [["tausend", 1e3], ["millionen|million|mio", 1e6], ["milliarden|milliarde|mrd", 1e9], ["billionen|billion|bio", 1e12]],
	ar: [["ألف|آلاف", 1e3], ["مليون[ًا]*|ملايين", 1e6], ["مليارات|مليار[ًا]*", 1e9], ["تريليون[ًا]*", 1e12]],
	hi: [["हज़?ार", 1e3], ["लाख", 1e5], ["करोड़?", 1e7], ["मिलियन", 1e6], ["बिलियन|अरब", 1e9], ["ट्रिलियन", 1e12]],
};
const LETTER_SCALE = { k: 1e3, K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

function scaleAfter(rest, locale) {
	const cjk = CJK_UNIT.exec(rest);
	if (cjk) return { scale: [...cjk[1]].reduce((product, char) => product * CJK_SCALE[char], 1), length: cjk[0].length, cjk: true };
	const letter = /^([kKMBT])(?![\p{L}\p{N}])/u.exec(rest);
	if (letter) return { scale: LETTER_SCALE[letter[1]], length: 1, cjk: false };
	for (const [source, scale] of WORD_SCALES[locale] ?? []) {
		const word = new RegExp(`^[\\s-]*(?:${source})(?![\\p{L}\\p{M}])`, "iu").exec(rest);
		if (word) return { scale, length: word[0].length, cjk: false };
	}
	return { scale: 1, length: 0, cjk: false };
}

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1));
/** Month names that are also words ("may", "mars"), or short enough to be one: a month only beside a number. */
const AMBIGUOUS = /^(?:may|march|mars|mai|.{1,3})$/iu;

/** Takes the months out of a text, written in digits or in words: `[the text without them, "month:3" for each]`. */
function takeMonths(text, locale) {
	const months = [];
	const take = (month, rest) => {
		months.push(`month:${Number(month)}`);
		return rest;
	};
	let view = text
		.replace(/(?<!\d)(\d{4})\s*[-/.]\s*(0?[1-9]|1[0-2])\s*[-/.]\s*(\d{1,2})(?!\d)/gu, (_, year, month, day) => take(month, `${year} ; ${day}`))
		.replace(/(?<!\d)(\d{1,2})([-/.])(\d{1,2})\2(\d{4})(?!\d)/gu, (_, first, mark, second, year) => (locale === "en" ? take(first, `${second} ; ${year}`) : take(second, `${first} ; ${year}`)))
		.replace(/(?<!\d)(0?[1-9]|1[0-2])\s*[月월]/gu, (_, month) => take(month, " ; "));
	for (const month of MONTHS) {
		for (const name of monthNames(month, locale)) {
			const word = `(?<![\\p{L}\\p{M}])${name}(?![\\p{L}\\p{M}])\\.?`;
			const beside = `(?<=\\d(?:st|nd|rd|th|er|\\.)?\\s*(?:de\\s+|of\\s+)?)${word}|${word}(?=,?\\s*(?:del?\\s+)?\\d)`;
			view = view.replace(new RegExp(AMBIGUOUS.test(name) ? beside : word, "giu"), () => take(month, " ; "));
		}
	}
	return [view, months];
}

/**
 * The figures of a text by value, so that 639 million, 6.39 亿 and 639 Millionen are one figure, and with each
 * month as "month:3", a number in one language and a word in another. "6억 3,900만" is one figure.
 */
export function figuresOf(text, locale) {
	// A full-width comma is "," after NFKC: after a word it ends a clause and starts no decimal.
	const [view, months] = takeMonths(text.replace(/(?<=[^\d\s]),(?=\d)/gu, ", "), locale);
	const figures = [];
	let open = null;
	for (const { index, written } of numberMatches(view)) {
		const { scale, length, cjk } = scaleAfter(view.slice(index + written.length), locale);
		const value = Number(decimalOf(written, locale)) * scale;
		const gap = open ? view.slice(open.end, index) : "";
		if (open && (gap === "" || (/^[ \t]+$/.test(gap) && scale > 1)) && value >= 0 && value < open.scale) {
			figures[figures.length - 1] += value;
		} else {
			figures.push(value);
		}
		open = cjk && scale >= 1e4 ? { end: index + written.length + length, scale } : null;
	}
	return [...figures.map((value) => String(Number(value.toPrecision(12)))), ...months];
}

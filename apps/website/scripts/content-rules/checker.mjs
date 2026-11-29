// The content checker (shared contract §9, work package F). scripts/check-content.mjs is its command line; the
// pipeline and the release script call that, the tests call checkFiles() directly. One file in, one result out:
//
//   { file, locale, type, risk: "high" | "normal", riskBasis: "facts" | "no-facts", problems: [{ line, rule, message }] }
//
// `rule` is a plan rule number (R2 … R14) or one of the checker's own codes: withdrawn, latency, front-matter,
// structure, values, numbers, contracts, translation, script, residual-english, facts, format.
// Usage errors and broken rule files throw CheckerUsageError (the command exits 2); content problems never throw.
//
// The wording rules read what a reader is shown, not only the bytes of the file: a draft's raw text (fenced code
// left out), the same body with its Markdown markup removed (`**max** leverage` reads "max leverage"), and the parsed
// front matter values; a Q&A file's parsed `q` and `a`; every parsed value of an interface dictionary. So a JSON or
// YAML escape (`K`) or an emphasis marker cannot split a forbidden wording.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURE_CLAIMS } from "../../src/config/feature-claims.ts";
import { getLocale, isLocaleCode, localeFromFile } from "../../src/i18n/locales.ts";
import { listValueIds } from "../../src/lib/values/registry.ts";
import { brandLiteralPattern, FORBIDDEN_CLAIMS, HIP3_CROSS_MARGIN, hip3CrossMarginSentences, LATENCY_CLAIM, PLAN_RULES } from "./english.mjs";
import { FrontMatterError, splitFrontMatter } from "./frontmatter.mjs";
import { LOCALE_LISTS_DIR, LocaleListError, loadLocaleLists, requireLocaleList, serializableList } from "./locale-lists.mjs";
import { ENGLISH_FUNCTION_WORDS, HAN_VARIANT_TABLE, residualEnglishProblem, scriptProblems, WRITING_THRESHOLDS } from "./writing.mjs";

export const WEBSITE_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const DEFAULT_SNAPSHOT = resolve(WEBSITE_ROOT, "src/data/market-structure.json");
const BRAND_JSON = resolve(WEBSITE_ROOT, "../../brand/brand.json");
const FEATURE_TERMS = JSON.parse(readFileSync(new URL("./feature-terms.json", import.meta.url), "utf8"));

export const TYPES = ["learn", "glossary", "market-qa", "ui"];

/** Bumped by hand whenever the checker's own logic changes what it reports; part of rulesVersion. */
export const CHECKER_LOGIC_VERSION = 3;

/** Shared contract §4.1: any of these rules in `rules` makes a draft high-risk. */
export const HIGH_RISK_RULES = ["R5", "R7", "R8", "R12", "R13"];
/** Value tokens whose id starts with one of these are fee or margin values; using one makes a draft high-risk. */
export const RISK_VALUE_PREFIXES = ["fee.", "margin."];
export const PLAN_RULE_CODES = Array.from({ length: 14 }, (_, index) => `R${index + 1}`);

/** Product and protocol names that stay in Latin script in every language; never counted as residual English. */
export const EXEMPT_TERMS = [
	"Hyperliquid", "HyperCore", "HyperEVM", "HIP-1", "HIP-2", "HIP-3", "USDC", "USDH", "USDT", "USD", "HYPE",
	"Arbitrum", "Circle", "CCTP", "TWAP", "GTC", "IOC", "ALO", "TP/SL", "EVM", "API", "PnL", "Privy",
];

/**
 * The legal pages exist in English only (shared contract §2; plan R6): a translation links them at their English
 * path, never under its own language directory.
 */
export const LEGAL_PATHS = ["/terms/", "/privacy/", "/risk/", "/support/"];

/**
 * Contract codes, the checker's own rule (the R10 patterns of english.mjs, shared with copy-contract.test.mjs, are
 * not this one): a dex prefix of a lowercase letter and up to 15 lowercase letters or digits, a colon, and a code of
 * capitals and digits with at least one capital. `xyz:TSM`, `xyz:Q`, `dex2:ZZZ` and `para:2Y` are all codes.
 */
export const CONTRACT_CODE_PATTERN = /(?<![\p{L}\p{N}_])[a-z][a-z0-9]{0,15}:(?=[A-Z0-9]*[A-Z])[A-Z0-9]+(?![\p{L}\p{N}_])/u;
const CONTRACT_CODE = new RegExp(CONTRACT_CODE_PATTERN.source, "gu");

/**
 * One number as written: an optional sign, digits, and groups after a decimal or thousands separator (`.` `,` `٫`
 * `٬` `'`, or a space before exactly three digits). Translations compare numbers in canonical form (sign kept, every
 * separator written `|`): `10.5` and `105` differ, `-10` and `10` differ, while `10.5` and `10,5`, or `1,000.5` and
 * `1.000,5`, are the same number written in two languages.
 */
export const NUMBER_PATTERN = /(?<![\p{L}\p{N}_.,])[-+−]?\d+(?:[.,٫٬'’]\d+| \d{3}(?!\d))*/u;
const NUMBER = new RegExp(NUMBER_PATTERN.source, "gu");
const NUM = String.raw`[-+−]?\d+(?:[.,٫٬'’]\d+| \d{3}(?!\d))*`;
const END = String.raw`(?![\p{L}\p{N}])`;

// Hard-coded rates, amounts and market parameters (contract §4.2, pipeline step 4): fees, funding and market
// parameters come from value tokens. They are read in the text a reader sees (Markdown markup removed, so
// `**8** hours` reads "8 hours"), one sentence at a time. A number may be joined to its unit by a space, a hyphen or a
// dash (`24-hour`). Rates and amounts are always market numbers. Durations and sizes count only in a sentence, or a
// section under a heading, that speaks of a market parameter (`context`: funding, settlement, trading sessions,
// volume, orders, positions), so a reading time ("Read this in 2 minutes", "2 分钟读完") or a count of the article's
// own content ("本文比较 10 份合约") is not one. Only the numbers of a hypothetical worked example may be written: those a critical fact of the fact
// table lists (its `numbers`, or the numbers of its `condition` and `value`), in the sections that fact anchors.
const JOIN = String.raw`(?:\s|[-‐‑‒–])?`;
/** Latin-script words: not preceded by a letter, so `volume` is not found in `involume`. */
const WORDS = (words) => String.raw`(?<!\p{L})(?:${words})`;
export const MARKET_CONTEXT = {
	duration: new RegExp(
		[
			WORDS(String.raw`funding|intervals?|settle(?:s|d|ment)?|sessions?|trading hours|market hours|volume|expir(?:y|ies|es|ation)|deliver(?:y|ies)?|every\s+\d`),
			String.raw`资金费|資金費|结算|結算|间隔|間隔|交易时段|交易時段|交易时间|交易時間|开盘|開盤|收盘|收盤|成交额|成交額|成交量|交割|到期|每隔|每\s*\d`,
			String.raw`資金調達|ファンディング|精算|決済|取引時間|立会|出来高|売買代金|取引高|満期|受渡|\d\s*(?:時間|分|秒)(?:ごと|毎|おき)`,
			String.raw`펀딩|정산|결제|간격|주기|거래\s?시간|거래량|거래대금|만기|마다`,
			WORDS(String.raw`financiaci[oó]n|liquidaci[oó]n|intervalo|sesi[oó]n|horario de negociaci[oó]n|volumen|vencimiento|cada\s+\d`),
			WORDS(String.raw`financement|r[eè]glement|intervalle|s[eé]ance|horaires? de (?:n[eé]gociation|cotation)|[eé]ch[eé]ance|toutes les\s+\d|chaque\s+\d`),
			WORDS(String.raw`Finanzierung|Abrechnung|Intervall|Handelszeiten?|Handelssitzung|Sitzung|Volumen|Handelsvolumen|Verfall|F[äa]lligkeit|alle\s+\d`),
			String.raw`تمويل|تسوية|الفاصل الزمني|جلسة|ساعات التداول|حجم التداول|الاستحقاق|كل\s+\d`,
			String.raw`फंडिंग|निपटान|सेटलमेंट|अंतराल|सत्र|ट्रेडिंग\s?(?:समय|घंटे)|कारोबार|वॉल्यूम|समाप्ति|हर\s+\d`,
		].join("|"),
		"iu",
	),
	size: new RegExp(
		[
			WORDS(String.raw`orders?|minimum|maximum|min|max|positions?|sizes?|lots?|buy(?:s|ing)?|sell(?:s|ing)?|hold(?:s|ing)?|open interest`),
			String.raw`下单|下單|订单|訂單|委托|委託|最小|最大|最低|持仓|持倉|仓位|倉位|开仓|開倉|平仓|平倉|买入|買入|買進|卖出|賣出|张数|張數|张合约|張合約`,
			String.raw`注文|建玉|ポジション|売買|購入|売却|発注|数量|ロット`,
			String.raw`주문|최소|최대|포지션|매수|매도|수량|계약\s?수`,
			WORDS(String.raw`[oó]rden(?:es)?|pedidos?|m[ií]nim[oa]s?|m[aá]xim[oa]s?|posici[oó]n|posiciones|tama[nñ]o|compra[rs]?|vende[rs]?|lotes?`),
			WORDS(String.raw`ordres?|minimale?s?|maximale?s?|taille|achet\p{L}*|ach[eè]te\p{L}*|vend(?:re|s|ez)|lots?`),
			WORDS(String.raw`Orders?|Auftr[aä]ge?|Mindest\p{L}*|Minimum|Maximum|H[öo]chst\p{L}*|Positionen?|Gr[öo](?:ß|ss)e|kaufen|verkaufen|Lose?`),
			String.raw`أمر|أوامر|الحد الأدنى|الحد الأقصى|مركز|مراكز|حجم|شراء|بيع`,
			String.raw`ऑर्डर|न्यूनतम|अधिकतम|पोजीशन|पोज़िशन|आकार|खरीद|बेच|मात्रा`,
		].join("|"),
		"iu",
	),
};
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
			String.raw`${NUM}${JOIN}(?:(?:hours?|hrs?|h|minutes?|mins?|seconds?|secs?|horas?|minutos?|segundos?|heures?|secondes?|Stunden?|Minuten?|Sekunden?)${END}|時間|分間|分(?!の)|秒|小时|小時|分钟|分鐘|시간|분(?![기의])|초(?![과기])|ساعات|ساعة|دقائق|دقيقة|ثوان|ثانية|घंटे|घंटा|मिनट|सेकंड)`,
			"giu",
		),
		context: MARKET_CONTEXT.duration,
	},
	{
		name: "size",
		pattern: new RegExp(
			String.raw`${NUM}${JOIN}(?:(?:contracts?|lots?|contratos?|contrats?|Kontrakte?n?)${END}|契約|枚|张合约|張合約|계약|عقود|عقدًا|عقدا|अनुबंध|कॉन्ट्रैक्ट)`,
			"giu",
		),
		context: MARKET_CONTEXT.size,
	},
];
/** A value token exactly as work package C's Markdown handler reads it: no spaces, an id of a-z, 0-9, `.` and `-`. */
export const VALUE_TOKEN_PATTERN = /\{\{value:([a-z0-9.-]+)\}\}/;
const VALUE_TOKEN = new RegExp(VALUE_TOKEN_PATTERN.source, "g");
const EXACT_VALUE_TOKEN = new RegExp(`^${VALUE_TOKEN_PATTERN.source}$`);
const ANY_DOUBLE_BRACE = /\{\{[^{}]*\}\}/g;
const ANCHOR = /^[a-z0-9-]+$/;
// ATX headings may be indented by up to three spaces (CommonMark §4.2); four spaces make an indented code block.
const H1 = /^ {0,3}#(?!#)(?:[ \t]|$)/;
const H2 = /^ {0,3}##(?!#)(?:[ \t]+(.*?))?[ \t]*$/;
const ANY_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const H2_WITH_ANCHOR = /^(.*?)\s*\{#([^}]*)\}\s*$/;
const SETEXT_H1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_H2 = /^ {0,3}-+[ \t]*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])(?:[ \t]|$)/;

// Code blocks, as CommonMark reads them (§4.4, §4.5, §5.1): an indented code block (four columns past its container,
// not continuing a paragraph), a fence of three or more backticks or tildes indented at most three columns, closed
// only by a fence of the same character at least as long, and fences inside a blockquote, which end with it.
const QUOTE_MARKER = /^ {0,3}>[ \t]?/;
const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const LIST_MARKER = /^([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const THEMATIC_BREAK = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;

/** Leading whitespace of `text`: its width in columns (a tab runs to the next multiple of 4) and its length. */
function indentOf(text) {
	let columns = 0;
	let chars = 0;
	for (const char of text) {
		if (char === " ") columns += 1;
		else if (char === "\t") columns += 4 - (columns % 4);
		else break;
		chars += 1;
	}
	return { columns, chars };
}

/**
 * For each line of a Markdown body: whether it is code, how many blockquote markers open it, and its content after
 * them. List items move the base column of indented code and fences to their content column.
 */
export function classifyBlocks(lines) {
	const blocks = [];
	let fence = null;
	let previous = "blank";
	let listIndent = null;
	for (const line of lines) {
		let content = line;
		let quote = 0;
		for (let marker = QUOTE_MARKER.exec(content); marker; marker = QUOTE_MARKER.exec(content)) {
			content = content.slice(marker[0].length);
			quote += 1;
		}
		if (fence && quote < fence.quote) fence = null;
		const { columns, chars } = indentOf(content);
		const rest = content.slice(chars);
		if (fence) {
			if (columns - fence.base <= 3 && new RegExp(`^\\${fence.char}{${fence.length},}[ \\t]*$`).test(rest)) fence = null;
			blocks.push({ code: true, quote, content });
			previous = "other";
			continue;
		}
		if (rest === "") {
			blocks.push({ code: false, quote, content });
			previous = "blank";
			continue;
		}
		if (listIndent !== null && columns < listIndent && previous === "blank" && !LIST_MARKER.test(rest)) listIndent = null;
		const base = listIndent ?? 0;
		const relative = columns - base;
		if (relative >= 4 && previous !== "paragraph") {
			blocks.push({ code: true, quote, content });
			previous = "other";
			continue;
		}
		const open = relative <= 3 ? FENCE_OPEN.exec(rest) : null;
		if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
			fence = { char: open[1][0], length: open[1].length, quote, base };
			blocks.push({ code: true, quote, content });
			previous = "other";
			continue;
		}
		const item = relative <= 3 && !THEMATIC_BREAK.test(rest) ? LIST_MARKER.exec(rest) : null;
		if (item) {
			const spaces = indentOf(item[2]).columns;
			listIndent = columns + item[1].length + (spaces === 0 || spaces > 4 ? 1 : spaces);
		}
		blocks.push({ code: false, quote, content });
		previous = /^#{1,6}(?:[ \t]|$)/.test(rest) || THEMATIC_BREAK.test(rest) ? "other" : "paragraph";
	}
	return blocks;
}

/** A link reference definition (`[label]: /target`), CommonMark §4.7. */
const DEFINITION = /^ {0,3}\[((?:[^\]\\\n]|\\.)+)\]:[ \t]*(?:<([^>\n]*)>|(\S+))/;
/** A full (`[text][label]`) or collapsed (`[label][]`) reference link. */
const FULL_REFERENCE = /\[((?:[^[\]\\\n]|\\.)*)\]\[((?:[^[\]\\\n]|\\.)*)\]/g;
/** A shortcut reference (`[label]`), a link only when the label is defined. */
const SHORTCUT_REFERENCE = /\[((?:[^[\]\\\n]|\\.)+)\](?![([:])/g;

/** A reference label as CommonMark matches it: case-folded, inner whitespace collapsed. */
export function normalizeLabel(label) {
	return label.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The link reference definitions of a body (the first definition of a label wins), label → target. */
function referenceDefinitions(bodyLines) {
	const definitions = new Map();
	for (const entry of bodyLines) {
		if (entry.code) continue;
		const match = DEFINITION.exec(entry.text);
		if (!match) continue;
		const label = normalizeLabel(match[1]);
		if (!definitions.has(label)) definitions.set(label, match[2] ?? match[3]);
	}
	return definitions;
}

/** `text` with its inline code spans blanked. */
function withoutCodeSpans(text) {
	return text.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, (span) => " ".repeat(span.length));
}

export class CheckerUsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Rule set and rulesVersion

/**
 * Loads every rule the checker applies. `localesDir` is for tests (fixture lists); the command always uses
 * scripts/content-rules/locales/.
 */
export function loadRuleSet({ localesDir = LOCALE_LISTS_DIR, brand } = {}) {
	let localeLists;
	try {
		localeLists = loadLocaleLists(localesDir);
	} catch (error) {
		if (error instanceof LocaleListError) throw new CheckerUsageError(error.message);
		throw error;
	}
	const brandData = brand ?? JSON.parse(readFileSync(BRAND_JSON, "utf8"));
	const ruleSet = {
		localesDir,
		forbiddenClaims: FORBIDDEN_CLAIMS,
		planRules: PLAN_RULES,
		latency: LATENCY_CLAIM,
		hip3: HIP3_CROSS_MARGIN,
		brandPattern: brandLiteralPattern(brandData),
		localeLists,
		featureTerms: FEATURE_TERMS.terms.map((term) => ({ ...term, regex: new RegExp(term.pattern, term.flags) })),
		hanVariants: HAN_VARIANT_TABLE,
		thresholds: WRITING_THRESHOLDS,
		englishFunctionWords: ENGLISH_FUNCTION_WORDS,
		exemptTerms: EXEMPT_TERMS,
		legalPaths: LEGAL_PATHS,
		highRiskRules: HIGH_RISK_RULES,
		riskValuePrefixes: RISK_VALUE_PREFIXES,
		hardCodedNumbers: HARD_CODED_NUMBER,
		contractCode: CONTRACT_CODE_PATTERN,
		number: NUMBER_PATTERN,
		valueToken: VALUE_TOKEN_PATTERN,
	};
	ruleSet.version = rulesVersion(ruleSet);
	return ruleSet;
}

const regexData = (pattern) => ({ source: pattern.source, flags: pattern.flags });

/** The fingerprint of a rule set: SHA-256 over a canonical JSON of every rule, threshold and word list. */
export function rulesVersion(ruleSet) {
	const data = {
		logic: CHECKER_LOGIC_VERSION,
		forbiddenClaims: ruleSet.forbiddenClaims.map(({ pattern, reason }) => ({ ...regexData(pattern), reason })),
		planRules: ruleSet.planRules.map(({ rule, pattern, reason }) => ({ rule, ...regexData(pattern), reason })),
		latency: regexData(ruleSet.latency),
		hip3: {
			sentenceBreak: regexData(ruleSet.hip3.sentenceBreak),
			subject: regexData(ruleSet.hip3.subject),
			crossMargin: regexData(ruleSet.hip3.crossMargin),
			reason: ruleSet.hip3.reason,
		},
		brandPattern: regexData(ruleSet.brandPattern),
		localeLists: [...ruleSet.localeLists.keys()].sort().map((code) => serializableList(ruleSet.localeLists.get(code))),
		featureTerms: ruleSet.featureTerms.map(({ regex, ...term }) => term),
		hanVariants: { simplified: ruleSet.hanVariants.simplified, traditional: ruleSet.hanVariants.traditional },
		thresholds: ruleSet.thresholds,
		englishFunctionWords: ruleSet.englishFunctionWords,
		exemptTerms: ruleSet.exemptTerms,
		legalPaths: ruleSet.legalPaths,
		highRiskRules: ruleSet.highRiskRules,
		riskValuePrefixes: ruleSet.riskValuePrefixes,
		hardCodedNumbers: ruleSet.hardCodedNumbers.map(({ name, pattern, context }) => ({ name, ...regexData(pattern), context: context ? regexData(context) : null })),
		contractCode: regexData(ruleSet.contractCode),
		number: regexData(ruleSet.number),
		valueToken: regexData(ruleSet.valueToken),
	};
	return createHash("sha256").update(canonicalJson(data)).digest("hex");
}

function canonicalJson(value) {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value && typeof value === "object") {
		return `{${Object.keys(value)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Entry point

/**
 * Checks `files` (paths, resolved against `cwd`) of one `type`. Options mirror the command line: `against` (the
 * English draft a translation comes from), `facts` (the draft's fact table), `snapshot` (market snapshot path).
 * `valueIds` replaces the registered value-token ids (tests only; the command always reads the registry).
 */
export function checkFiles({ type, files, against, facts, snapshot, cwd = process.cwd(), ruleSet = loadRuleSet(), valueIds }) {
	if (!TYPES.includes(type)) throw new CheckerUsageError(`--type must be one of ${TYPES.join(", ")}`);
	if (!Array.isArray(files) || files.length === 0) throw new CheckerUsageError("give at least one file");
	for (const [name, value] of Object.entries({ against, facts, snapshot })) {
		if (value !== undefined && (typeof value !== "string" || value === "")) throw new CheckerUsageError(`--${name} needs a path`);
	}
	if (files.some((file) => typeof file !== "string" || file === "")) throw new CheckerUsageError("a file path is empty");
	if (type === "ui" && against !== undefined) throw new CheckerUsageError("--against does not apply to --type ui");
	if ((type === "ui" || type === "market-qa") && facts !== undefined) throw new CheckerUsageError(`--facts does not apply to --type ${type}`);

	const context = {
		type,
		cwd,
		ruleSet,
		snapshot: readSnapshot(resolve(cwd, snapshot ?? DEFAULT_SNAPSHOT)),
		valueIds: new Set(valueIds ?? listValueIds()),
		claimIds: new Set(FEATURE_CLAIMS.map((claim) => claim.id)),
	};
	const parsed = files.map((file) => parseFile(type, file, readInput(resolve(cwd, file), file), context));
	for (const file of parsed) requireList(file.locale, ruleSet);

	let factTable = null;
	if (facts !== undefined) {
		factTable = readFactTable(resolve(cwd, facts), facts);
		const identities = new Set(parsed.map((file) => file.identity));
		if (identities.size > 1) throw new CheckerUsageError("--facts covers one draft: give only that draft's files");
	}

	let english = null;
	let englishProblems = [];
	if (against !== undefined) {
		english = parseFile(type, against, readInput(resolve(cwd, against), against), context);
		if (english.locale !== "en") throw new CheckerUsageError(`--against ${against} is not an English ${type} file`);
		for (const file of parsed) {
			if (file.locale === "en") throw new CheckerUsageError(`${file.file} is English; --against takes translations only`);
			if (english.identity && file.identity && file.identity !== english.identity) {
				throw new CheckerUsageError(`${file.file} (${file.identity}) is not a translation of ${against} (${english.identity})`);
			}
		}
		// Every rule the English draft breaks, not only its parse problems: a source that fails cannot vouch for its
		// translation, and a translation that faithfully carries its violation must not pass (review round 2, item 2).
		englishProblems = checkOne(english, { ...context, english: null, factTable }).problems;
	}

	const results = parsed.map((file) => checkOne(file, { ...context, english, englishProblems, factTable }));
	return {
		ok: results.every((result) => result.problems.length === 0),
		rulesVersion: ruleSet.version,
		files: results,
	};
}

function requireList(locale, ruleSet) {
	if (!locale || locale === "en") return;
	try {
		requireLocaleList(ruleSet.localeLists, locale, ruleSet.localesDir);
	} catch (error) {
		if (error instanceof LocaleListError) throw new CheckerUsageError(error.message);
		throw error;
	}
}

function readInput(path, shown) {
	try {
		return readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
	} catch (error) {
		throw new CheckerUsageError(`cannot read ${shown}: ${error.code ?? error.message}`);
	}
}

function readSnapshot(path) {
	let snapshot;
	try {
		snapshot = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		throw new CheckerUsageError(`cannot read the market snapshot ${path}: ${error.message}`);
	}
	if (!Array.isArray(snapshot?.dexes)) throw new CheckerUsageError(`${path} is not a market snapshot (no dexes)`);
	const coins = new Set();
	const names = new Set();
	for (const dex of snapshot.dexes) {
		if (dex.dex) names.add(dex.dex);
		if (dex.fullName) names.add(dex.fullName);
		for (const market of dex.markets ?? []) coins.add(market.coin);
	}
	return { coins, names };
}

/** A canonical decimal (shared contract §4.4): no grouping, no superfluous zeros, no exponent. */
const CANONICAL_DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;

function readFactTable(path, shown) {
	let table;
	try {
		table = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		throw new CheckerUsageError(`cannot read the fact table ${shown}: ${error.message}`);
	}
	if (typeof table?.key !== "string" || !Array.isArray(table.facts)) {
		throw new CheckerUsageError(`${shown} is not a fact table: it needs "key" and a "facts" array`);
	}
	for (const [index, fact] of table.facts.entries()) {
		if (typeof fact?.critical !== "boolean") throw new CheckerUsageError(`${shown}: facts[${index}] has no boolean "critical"`);
		if (fact.anchors !== undefined && !(Array.isArray(fact.anchors) && fact.anchors.every((anchor) => typeof anchor === "string"))) {
			throw new CheckerUsageError(`${shown}: facts[${index}].anchors must be a list of anchors`);
		}
		if (fact.numbers !== undefined && !(Array.isArray(fact.numbers) && fact.numbers.every((number) => typeof number === "string" && CANONICAL_DECIMAL.test(number)))) {
			throw new CheckerUsageError(`${shown}: facts[${index}].numbers must be a list of canonical decimals such as "1000" and "0.045"`);
		}
		for (const key of ["condition", "value"]) {
			if (fact[key] !== undefined && fact[key] !== null && typeof fact[key] !== "string" && typeof fact[key] !== "number") {
				throw new CheckerUsageError(`${shown}: facts[${index}].${key} must be text`);
			}
		}
	}
	return table;
}

// ---------------------------------------------------------------------------------------------------------------
// Parsing

/** The locale a file name stands for: `ja.md`, `zh-hans.json`, or a last dotted part such as `draft.en.md`. */
export function localeOfFileName(file) {
	const stem = basename(file).replace(/\.[^.]+$/, "");
	const direct = localeFromFile(stem);
	if (direct) return direct.code;
	const last = stem.split(".").at(-1);
	return localeFromFile(last)?.code ?? null;
}

function lineOf(text, index) {
	let line = 1;
	for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1;
	return line;
}

function parseFile(type, file, text, context) {
	const base = { file, type, text, problems: [], locale: null, identity: null };
	const add = (line, rule, message) => base.problems.push({ line, rule, message });
	base.add = add;
	const fromName = localeOfFileName(file);
	if (type === "learn" || type === "glossary") return parseDraft(base, fromName, context);
	if (type === "market-qa") return parseQa(base, fromName, context);
	return parseUi(base, fromName);
}

function settleLocale(base, declared, fromName) {
	if (declared !== undefined && declared !== null && !isLocaleCode(declared)) {
		base.add(null, "front-matter", `locale "${declared}" is not a code of the locale table`);
		declared = null;
	}
	if (declared && fromName && declared !== fromName) {
		base.add(null, "front-matter", `locale "${declared}" does not match the file name, which stands for ${fromName}`);
	}
	base.locale = declared || fromName || null;
	if (!base.locale) base.add(null, "front-matter", "no locale: set `locale` or name the file after a locale");
}

const DRAFT_KEYS = ["id", "locale", "title", "description", "keyPoints", "revision", "translatedFrom", "rules", "claims", "answers", "related", "nativeReviewed"];
/** The front matter fields a reader sees on the page. */
const SHOWN_KEYS = ["title", "description", "keyPoints"];

function parseDraft(base, fromName, context) {
	const { text, add } = base;
	let split;
	try {
		split = splitFrontMatter(text);
	} catch (error) {
		if (!(error instanceof FrontMatterError)) throw error;
		add(error.line ?? null, "front-matter", error.message);
		split = null;
	}
	const data = split?.data ?? null;
	if (split && data === null) add(1, "front-matter", "the draft has no front matter (--- fences)");
	const fm = data ?? {};
	base.frontMatter = fm;
	base.parsedFrontMatter = data !== null;
	settleLocale(base, typeof fm.locale === "string" ? fm.locale : fm.locale === undefined ? undefined : String(fm.locale), fromName);
	if (data) validateDraftFrontMatter(base, fm, context);
	const prefix = base.type === "learn" ? "learn" : "glossary";
	base.identity = typeof fm.id === "string" ? `${prefix}/${fm.id}` : null;

	// The shown front matter values, parsed (escapes decoded), each at the line of its key.
	base.strings = [];
	for (const key of SHOWN_KEYS) {
		const keyIndex = data && split.raw ? new RegExp(`^${key}:`, "m").exec(text)?.index : undefined;
		const line = keyIndex === undefined ? null : lineOf(text, keyIndex);
		for (const value of Array.isArray(fm[key]) ? fm[key] : [fm[key]]) {
			if (typeof value === "string") base.strings.push({ text: value, line });
		}
	}

	// Body: lines with their file line numbers, code fences marked.
	const bodyStart = split ? text.length - split.body.length : 0;
	const bodyLine = split?.bodyLine ?? 1;
	const lines = (split ? split.body : text).split("\n");
	const bodyLines = classifyBlocks(lines).map((block, index) => ({ text: lines[index], line: bodyLine + index, ...block }));
	base.bodyStart = bodyStart;
	base.bodyLines = bodyLines;
	base.references = referenceDefinitions(bodyLines);
	const sections = [{ anchor: "", title: null, line: bodyLine, heading: null, lines: [] }];
	const anchors = new Map();
	let firstContent = null;
	let previous = null;
	for (const entry of bodyLines) {
		if (entry.code) {
			sections.at(-1).lines.push(entry);
			previous = null;
			continue;
		}
		if (firstContent === null && entry.text.trim() !== "") firstContent = entry;
		const outsideCodeSpans = withoutCodeSpans(entry.text).replace(/<!--.*?-->/g, " ");
		const rawHeading = /<h([1-6])(?=[\s>/])/i.exec(outsideCodeSpans);
		if (rawHeading) {
			add(entry.line, "structure", `the body has a raw HTML <h${rawHeading[1]}>; write headings in Markdown (## Title {#anchor}), and the template prints the only H1`);
		}
		for (const reference of outsideCodeSpans.matchAll(FULL_REFERENCE)) {
			const label = normalizeLabel(reference[2] === "" ? reference[1] : reference[2]);
			if (!base.references.has(label)) add(entry.line, "structure", `the reference link "${reference[0]}" has no definition [${label}]: in the draft`);
		}
		if (entry.quote > 0) {
			if (ANY_HEADING.test(entry.content) || (previous?.quote > 0 && (SETEXT_H1.test(entry.content) || SETEXT_H2.test(entry.content)) && previous.content.trim() !== "")) {
				add(entry.line, "structure", "a heading inside a blockquote; headings are not quoted: write ## Title {#anchor} at the top level");
			}
			previous = entry;
			sections.at(-1).lines.push(entry);
			continue;
		}
		const paragraphAbove = previous !== null && previous.text.trim() !== "" && !ANY_HEADING.test(previous.text) && !LIST_ITEM.test(previous.text);
		if (H1.test(entry.text)) add(entry.line, "structure", "the body has an H1; the template prints the title as the only H1");
		else if (paragraphAbove && SETEXT_H1.test(entry.text)) {
			add(previous.line, "structure", `the body has an H1 ("${previous.text.trim()}" underlined with =); the template prints the title as the only H1`);
		} else if (paragraphAbove && SETEXT_H2.test(entry.text)) {
			add(previous.line, "structure", `"${previous.text.trim()}" is a heading underlined with -; write ## Title {#anchor}`);
		}
		previous = entry;
		const h2 = H2.exec(entry.text);
		if (h2) {
			const heading = h2[1] ?? "";
			const anchored = H2_WITH_ANCHOR.exec(heading);
			let anchor = null;
			if (!anchored) add(entry.line, "structure", `H2 "${heading.trim()}" has no {#anchor}`);
			else {
				anchor = anchored[2];
				if (!ANCHOR.test(anchor)) add(entry.line, "structure", `anchor "${anchor}" may use only a-z, 0-9 and -`);
				else if (anchor.startsWith("qa-")) add(entry.line, "structure", `anchor "${anchor}": the qa- prefix is reserved for market Q&A`);
				if (anchors.has(anchor)) add(entry.line, "structure", `anchor "${anchor}" is used twice (line ${anchors.get(anchor)})`);
				else anchors.set(anchor, entry.line);
			}
			sections.push({ anchor: anchor ?? `#line-${entry.line}`, title: anchored ? anchored[1] : heading, line: entry.line, heading: entry, lines: [] });
			continue;
		}
		sections.at(-1).lines.push(entry);
	}
	if (firstContent === null) add(bodyLine, "structure", "the body is empty");
	else if (ANY_HEADING.test(firstContent.text)) add(firstContent.line, "structure", "the body opens with a heading; it opens with the lead paragraph");
	base.sections = sections.map((section) => ({ ...section, body: section.lines.filter((entry) => !entry.code).map((entry) => entry.text).join("\n") }));
	base.anchors = [...anchors.keys()];
	for (const [index, answer] of (Array.isArray(fm.answers) ? fm.answers : []).entries()) {
		if (answer && typeof answer.anchor === "string" && !anchors.has(answer.anchor)) {
			add(null, "structure", `answers[${index}] points at #${answer.anchor}, which is not an H2 anchor of the body`);
		}
	}
	const proseParts = [fm.title, fm.description, ...(Array.isArray(fm.keyPoints) ? fm.keyPoints : [])].filter((part) => typeof part === "string");
	base.prose = [...proseParts, ...base.sections.map((section) => [section.title ?? "", section.body].join("\n"))].join("\n");
	base.claims = Array.isArray(fm.claims) ? fm.claims : [];
	base.rules = Array.isArray(fm.rules) ? fm.rules : [];
	base.revision = fm.revision;
	base.translatedFrom = fm.translatedFrom;
	base.answers = Array.isArray(fm.answers) ? fm.answers : [];

	// id = directory name when the file sits in the website's content collection.
	const parts = resolve(context.cwd, base.file).split(sep);
	const collection = parts.lastIndexOf(prefix);
	if (typeof fm.id === "string" && collection > 0 && parts[collection - 1] === "content" && parts.length === collection + 3) {
		if (parts[collection + 1] !== fm.id) add(null, "front-matter", `id "${fm.id}" differs from its directory "${parts[collection + 1]}"`);
	}
	return base;
}

function validateDraftFrontMatter(base, fm, context) {
	const add = (message) => base.add(null, "front-matter", message);
	for (const key of Object.keys(fm)) if (!DRAFT_KEYS.includes(key)) add(`unknown field "${key}" (dates and risk are not front matter)`);
	if (typeof fm.id !== "string" || !ANCHOR.test(fm.id)) add('"id" must be a slug of a-z, 0-9 and -');
	for (const key of ["title", "description"]) if (typeof fm[key] !== "string" || fm[key].trim() === "") add(`"${key}" must be non-empty text`);
	if (!Number.isInteger(fm.revision) || fm.revision < 1) add('"revision" must be an integer from 1');
	const english = base.locale === "en";
	if (english && fm.translatedFrom !== undefined) add('an English draft has no "translatedFrom"');
	if (!english && base.locale && (!Number.isInteger(fm.translatedFrom) || fm.translatedFrom < 1)) {
		add('a translation needs "translatedFrom": the English revision it was translated from');
	}
	const keyPoints = fm.keyPoints;
	if (keyPoints === undefined) {
		if (base.type === "learn") add('"keyPoints" must list 3 to 5 points');
	} else if (!Array.isArray(keyPoints) || keyPoints.length < 3 || keyPoints.length > 5 || keyPoints.some((point) => typeof point !== "string" || point.trim() === "")) {
		add('"keyPoints" must list 3 to 5 points');
	}
	if (!Array.isArray(fm.rules) || fm.rules.some((rule) => !PLAN_RULE_CODES.includes(rule)) || new Set(fm.rules).size !== fm.rules.length) {
		add('"rules" must be a list of distinct plan rules R1 to R14');
	}
	validateClaims(base, fm.claims, add, context);
	if (!Array.isArray(fm.answers)) add('"answers" must be a list (empty when the draft answers no demand group)');
	else {
		for (const [index, answer] of fm.answers.entries()) {
			if (typeof answer?.group !== "string" || answer.group === "" || typeof answer.anchor !== "string" || !ANCHOR.test(answer.anchor)) {
				add(`answers[${index}] needs "group" and an "anchor" of a-z, 0-9 and -`);
			}
		}
	}
	if (!Array.isArray(fm.related) || fm.related.some((key) => typeof key !== "string" || key === "")) add('"related" must be a list of page keys');
	if (typeof fm.nativeReviewed !== "boolean") add('"nativeReviewed" must be true or false');
}

function validateClaims(base, claims, add, context) {
	if (!Array.isArray(claims) || claims.some((claim) => typeof claim !== "string" || claim === "")) {
		add('"claims" must be a list of feature-claim ids (empty when the draft cites none)');
		return;
	}
	for (const claim of claims) {
		if (!context.claimIds.has(claim)) base.add(null, "R14", `claim "${claim}" is not in src/config/feature-claims.ts`);
	}
}

/**
 * The string literals of a JSON text that are values (not keys), decoded, each with its file line and the key it is
 * the value of (for a list, the list's key). Duplicate keys all count, so a value JSON.parse would drop is read too.
 */
export function jsonStringValues(text) {
	const values = [];
	let key = null;
	for (const match of text.matchAll(/"(?:[^"\\\n]|\\.)*"/g)) {
		let decoded;
		try {
			decoded = JSON.parse(match[0]);
		} catch {
			continue;
		}
		if (/^\s*:/.test(text.slice(match.index + match[0].length))) {
			key = decoded;
			continue;
		}
		values.push({ key, text: decoded, line: lineOf(text, match.index) });
	}
	return values;
}

const QA_KEYS = ["market", "locale", "revision", "translatedFrom", "rules", "claims", "items"];
const QA_ITEM_KEYS = ["group", "anchor", "q", "a"];

function parseQa(base, fromName, context) {
	const { text, add } = base;
	let data = null;
	try {
		data = JSON.parse(text);
	} catch (error) {
		add(null, "format", `not valid JSON: ${error.message}`);
	}
	if (data !== null && (typeof data !== "object" || Array.isArray(data))) {
		add(1, "format", "a Q&A file is one JSON object");
		data = null;
	}
	const qa = data ?? {};
	settleLocale(base, qa.locale, fromName);
	base.identity = typeof qa.market === "string" ? `market-qa/${qa.market}` : null;
	base.claims = Array.isArray(qa.claims) ? qa.claims : [];
	base.rules = Array.isArray(qa.rules) ? qa.rules : [];
	base.revision = qa.revision;
	base.translatedFrom = qa.translatedFrom;
	base.items = [];
	// What the page shows: the parsed questions and answers.
	const literals = data ? jsonStringValues(text) : [];
	base.strings = literals.filter((entry) => entry.key === "q" || entry.key === "a");
	if (data) {
		const fm = (message) => add(null, "front-matter", message);
		for (const key of Object.keys(qa)) if (!QA_KEYS.includes(key)) fm(`unknown field "${key}"`);
		if (typeof qa.market !== "string" || qa.market === "") fm('"market" must be the contract code');
		else if (!context.snapshot.coins.has(qa.market)) add(null, "contracts", `market "${qa.market}" is not in the market snapshot`);
		if (!Number.isInteger(qa.revision) || qa.revision < 1) fm('"revision" must be an integer from 1');
		if (base.locale === "en" && qa.translatedFrom !== undefined) fm('an English Q&A file has no "translatedFrom"');
		if (base.locale && base.locale !== "en" && (!Number.isInteger(qa.translatedFrom) || qa.translatedFrom < 1)) {
			fm('a translation needs "translatedFrom": the English revision it was translated from');
		}
		if (!Array.isArray(qa.rules) || qa.rules.some((rule) => !PLAN_RULE_CODES.includes(rule))) fm('"rules" must be a list of plan rules R1 to R14');
		validateClaims(base, qa.claims, fm, context);
		if (!Array.isArray(qa.items) || qa.items.length === 0) fm('"items" must be a non-empty list');
		const anchors = new Set();
		const anchorLines = literals.filter((entry) => entry.key === "anchor");
		const answerLines = literals.filter((entry) => entry.key === "a");
		const questionLines = literals.filter((entry) => entry.key === "q");
		const items = Array.isArray(qa.items) ? qa.items : [];
		const aligned = answerLines.length === items.length && anchorLines.length === items.length && questionLines.length === items.length;
		for (const [index, item] of items.entries()) {
			if (typeof item !== "object" || item === null) {
				fm(`items[${index}] is not an object`);
				continue;
			}
			const line = aligned ? anchorLines[index].line : null;
			for (const key of Object.keys(item)) if (!QA_ITEM_KEYS.includes(key)) fm(`items[${index}]: unknown field "${key}"`);
			for (const key of QA_ITEM_KEYS) if (typeof item[key] !== "string" || item[key].trim() === "") fm(`items[${index}]: "${key}" must be non-empty text`);
			if (typeof item.anchor === "string") {
				if (!/^qa-[a-z0-9-]+$/.test(item.anchor)) add(line, "structure", `anchor "${item.anchor}" must start with qa- and use only a-z, 0-9 and -`);
				if (anchors.has(item.anchor)) add(line, "structure", `anchor "${item.anchor}" is used twice`);
				anchors.add(item.anchor);
			}
			base.items.push({ ...item, line, questionLine: aligned ? questionLines[index].line : line, answerLine: aligned ? answerLines[index].line : line });
		}
	}
	base.prose = base.items.flatMap((item) => [item.q, item.a].filter((part) => typeof part === "string")).join("\n");
	base.answers = [];
	return base;
}

function parseUi(base, fromName) {
	const { text, add } = base;
	base.locale = fromName;
	if (!fromName) add(null, "format", "an interface dictionary is named after a locale file: <namespace>/<file>.json");
	let data = null;
	try {
		data = JSON.parse(text);
	} catch (error) {
		add(null, "format", `not valid JSON: ${error.message}`);
	}
	const values = [];
	base.strings = [];
	if (data !== null) {
		if (typeof data !== "object" || Array.isArray(data)) add(1, "format", "a dictionary is a flat JSON object");
		else {
			for (const [key, value] of Object.entries(data)) {
				if (typeof value !== "string" || value.trim() === "") add(lineOf(text, text.indexOf(JSON.stringify(key))), "format", `"${key}" is not non-empty text`);
				else values.push(value);
			}
			base.strings = jsonStringValues(text);
		}
	}
	base.prose = values.join("\n");
	base.claims = [];
	base.rules = [];
	base.answers = [];
	return base;
}

// ---------------------------------------------------------------------------------------------------------------
// Checks

/**
 * The texts the rules read, each with a function from an index in it to a file line. `code` views are the source
 * (tokens and contract codes are read there); `shown` views are what a reader sees (feature words are read there);
 * the wording rules read both.
 */
function scanViews(file) {
	if (file.type === "learn" || file.type === "glossary") {
		const raw = withoutCode(file);
		const body = markdownPlain(raw.slice(file.bodyStart));
		return [
			{ text: raw, line: (index) => lineOf(file.text, index), code: true, shown: false },
			{ text: body.text, line: (index) => lineOf(file.text, file.bodyStart + (body.map[index] ?? body.map.at(-1) ?? 0)), code: false, shown: true },
			...file.strings.map(({ text, line }) => ({ text, line: () => line, code: false, shown: true })),
		];
	}
	return file.strings.map(({ text, line }) => ({ text, line: () => line, code: true, shown: true }));
}

function checkOne(file, context) {
	const { ruleSet } = context;
	const problems = [...file.problems];
	const seen = new Set(problems.map((problem) => `${problem.line}|${problem.rule}|${problem.message}`));
	const add = (line, rule, message) => {
		const key = `${line}|${rule}|${message}`;
		if (seen.has(key)) return;
		seen.add(key);
		problems.push({ line, rule, message });
	};
	const views = scanViews(file);

	// Wording rules: the existing English rules on every file in every language, then the locale's own list.
	// One wording found in two views (the raw text and the text as shown) is one problem.
	const list = file.locale && file.locale !== "en" ? ruleSet.localeLists.get(file.locale) : null;
	const found = new Set();
	const wording = (line, rule, written, why, message) => {
		const key = `${line}|${rule}|${why}|${written.replace(/[\s*_`~]+/g, " ").trim()}`;
		if (found.has(key)) return;
		found.add(key);
		add(line, rule, message);
	};
	for (const view of views) {
		const at = (match) => view.line(match.index);
		for (const { pattern, reason } of ruleSet.forbiddenClaims) {
			for (const match of allMatches(pattern, view.text)) wording(at(match), "withdrawn", match[0], reason, `"${match[0]}": ${reason}`);
		}
		for (const { rule, pattern, reason } of ruleSet.planRules) {
			for (const match of allMatches(pattern, view.text)) wording(at(match), rule, match[0], reason, `"${match[0]}": ${reason}`);
		}
		for (const match of allMatches(ruleSet.latency, view.text)) wording(at(match), "latency", match[0], "latency", `"${match[0]}": no latency claims`);
		for (const sentence of hip3CrossMarginSentences(view.text)) {
			wording(view.line(view.text.indexOf(sentence)), "R5", sentence, "hip3", `"${sentence.trim().slice(0, 120)}": ${ruleSet.hip3.reason}`);
		}
		for (const match of allMatches(ruleSet.brandPattern, view.text)) {
			wording(at(match), "R11", match[0], "brand", `"${match[0]}": write the brand and domains as value tokens or {BRAND_NAME}, never as literals`);
		}
		for (const entry of list?.entries ?? []) {
			for (const match of allMatches(entry.regex, view.text)) wording(at(match), entry.rule, match[0], entry.id, `"${match[0]}" (${entry.id}): ${entry.why}`);
		}
	}

	// Value tokens: well formed, closed and registered.
	const tokens = [];
	for (const view of views.filter((candidate) => candidate.code)) {
		for (const match of allMatches(ANY_DOUBLE_BRACE, view.text)) {
			const token = EXACT_VALUE_TOKEN.exec(match[0]);
			if (!token) add(view.line(match.index), "values", `"${match[0]}" is a malformed token: write {{value:<id>}}, no spaces, an id of a-z, 0-9, . and -`);
			else {
				tokens.push(token[1]);
				if (!context.valueIds.has(token[1])) add(view.line(match.index), "values", `{{value:${token[1]}}} is not in src/lib/values/registry.ts`);
			}
		}
		const rest = view.text.replace(ANY_DOUBLE_BRACE, (match) => " ".repeat(match.length));
		for (const match of rest.matchAll(/\{\{|\}\}/g)) {
			const shown = view.text.slice(match.index, match.index + 40).split("\n")[0];
			add(view.line(match.index), "values", `"${shown}": an unclosed or stray ${match[0]}; write {{value:<id>}}`);
		}
	}

	// Contract codes must be in the snapshot, read in the source and as shown (`xyz:**Q**` shows "xyz:Q").
	for (const view of views) {
		for (const match of allMatches(CONTRACT_CODE, view.text)) {
			if (!context.snapshot.coins.has(match[0])) add(view.line(match.index), "contracts", `${match[0]} is not in the market snapshot`);
		}
	}

	// Hard-coded numbers.
	if (file.type === "learn" || file.type === "glossary") checkDraftNumbers(file, context, add);
	if (file.type === "market-qa") checkQaNumbers(file, context, add);

	// Writing system and residual English.
	if (file.locale && isLocaleCode(file.locale)) {
		const prose = cleanProse(file.prose ?? "");
		for (const message of scriptProblems(file.locale, prose, ruleSet.thresholds)) add(null, "script", message);
		const residual = residualEnglishProblem(file.locale, withoutExemptTerms(prose, context), ruleSet.thresholds, ruleSet.englishFunctionWords);
		if (residual) add(null, "residual-english", residual);
	}

	// Feature words need claims (R14), read in the text a reader sees.
	if (file.type !== "ui" && file.claims.length === 0) {
		for (const term of ruleSet.featureTerms) {
			if (term.locales && !term.locales.includes(file.locale)) continue;
			for (const view of views.filter((candidate) => candidate.shown)) {
				const match = new RegExp(term.regex.source, term.regex.flags).exec(view.text);
				if (!match) continue;
				add(view.line(match.index), "R14", `"${match[0]}" names a product feature (${term.id}); cite its feature claim in "claims"`);
				break;
			}
		}
	}

	// Facts table.
	let riskBasis = "no-facts";
	let criticalFacts = false;
	if (context.factTable) {
		riskBasis = "facts";
		if (context.factTable.key !== file.identity) add(null, "facts", `the fact table is for "${context.factTable.key}", not "${file.identity}"`);
		criticalFacts = context.factTable.facts.some((fact) => fact.critical);
		for (const fact of context.factTable.facts) {
			for (const anchor of fact.anchors ?? []) {
				if (file.anchors && !file.anchors.includes(anchor)) add(null, "facts", `fact ${fact.id ?? "?"} anchors #${anchor}, which is not an H2 anchor of the draft`);
			}
		}
	}

	// Translation against the English draft.
	if (context.english) compareWithEnglish(file, context.english, context.englishProblems ?? [], context, add);

	const riskyRules = file.rules.some((rule) => ruleSet.highRiskRules.includes(rule));
	const riskyTokens = tokens.some((id) => ruleSet.riskValuePrefixes.some((prefix) => id.startsWith(prefix)));
	// A draft whose front matter cannot be read is treated as high-risk: its rules are unknown.
	const unreadable = (file.type === "learn" || file.type === "glossary") && !file.parsedFrontMatter;
	const risk = file.type !== "ui" && (riskyRules || riskyTokens || criticalFacts || unreadable) ? "high" : "normal";

	problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
	return { file: file.file, locale: file.locale, type: file.type, risk, riskBasis, problems };
}

function allMatches(pattern, text) {
	const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
	return [...text.matchAll(new RegExp(pattern.source, flags))];
}

/** The file text with fenced code blanked out (same length, so indexes and lines stay right). */
function withoutCode(file) {
	if (!file.bodyLines) return file.text;
	let text = file.text;
	for (const entry of file.bodyLines) {
		if (!entry.code) continue;
		const start = nthLineStart(text, entry.line);
		text = text.slice(0, start) + " ".repeat(entry.text.length) + text.slice(start + entry.text.length);
	}
	return text;
}

function nthLineStart(text, line) {
	let index = 0;
	for (let current = 1; current < line; current += 1) index = text.indexOf("\n", index) + 1;
	return index;
}

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const LINK_DESTINATION = /^\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * The character a numeric character reference stands for. As in HTML, zero, a surrogate or a number past U+10FFFF
 * reads as U+FFFD instead of throwing (`&#99999999;`).
 */
function codePointText(code) {
	if (!Number.isSafeInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\uFFFD";
	return String.fromCodePoint(code);
}

/**
 * Markdown as a reader sees it: emphasis, code spans, link and image syntax, HTML tags and comments and backslash
 * escapes removed, entities decoded, a single line break and runs of spaces read as one space. `map[i]` is the index in
 * `text` of the i-th character of the result, so a match is reported on its source line.
 */
export function markdownPlain(text) {
	let out = "";
	const map = [];
	const emit = (char, from) => {
		if (/[ \t]/.test(char) && out.endsWith(" ")) return;
		out += char;
		map.push(from);
	};
	let index = 0;
	while (index < text.length) {
		const char = text[index];
		const ahead = text.slice(index, index + 400);
		if (char === "\\" && /[!-/:-@[-`{-~]/.test(text[index + 1] ?? "")) {
			emit(text[index + 1], index + 1);
			index += 2;
			continue;
		}
		if (char === "<") {
			// An HTML comment is not shown (`8<!-- -->hours` reads "8hours").
			if (text.startsWith("<!--", index)) {
				const close = text.indexOf("-->", index + 4);
				index = close === -1 ? text.length : close + 3;
				continue;
			}
			const autolink = /^<((?:https?|mailto):[^<>\s]+)>/.exec(ahead);
			if (autolink) {
				for (let k = 0; k < autolink[1].length; k += 1) emit(autolink[1][k], index + 1 + k);
				index += autolink[0].length;
				continue;
			}
			const tag = /^<\/?[A-Za-z][^<>\n]*>/.exec(ahead);
			if (tag) {
				index += tag[0].length;
				continue;
			}
		}
		if (char === "&") {
			const entity = /^&(#x[0-9a-f]+|#\d+|[a-z]+);/i.exec(ahead);
			const body = entity?.[1];
			const decoded = !body ? null : body[0] === "#" ? codePointText(body[1].toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1))) : ENTITIES[body.toLowerCase()];
			if (decoded) {
				emit(decoded === " " ? " " : decoded, index);
				index += entity[0].length;
				continue;
			}
		}
		if (char === "]") {
			const destination = LINK_DESTINATION.exec(ahead) ?? /^\]\[[^\]\n]*\]/.exec(ahead);
			index += destination ? destination[0].length : 1;
			continue;
		}
		if (char === "[" || char === "*" || char === "~" || char === "`" || (char === "!" && text[index + 1] === "[")) {
			index += 1;
			continue;
		}
		if (char === "_" && !(WORD_CHAR.test(text[index - 1] ?? "") && WORD_CHAR.test(text[index + 1] ?? ""))) {
			index += 1;
			continue;
		}
		if (char === "\n" && text[index - 1] !== "\n" && text[index + 1] !== "\n") {
			emit(" ", index);
			index += 1;
			continue;
		}
		emit(char === "\t" ? " " : char, index);
		index += 1;
	}
	return { text: out, map };
}

/** Prose for the script checks: no code, tokens, placeholders, tags, URLs, anchors or contract codes. */
export function cleanProse(text) {
	return text
		.replace(/`[^`\n]*`/g, " ")
		.replace(ANY_DOUBLE_BRACE, " ")
		.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, " ")
		.replace(/\{#[^}]*\}/g, " ")
		.replace(/<[^>\n]+>/g, " ")
		.replace(/\]\([^)\s]*\)/g, "]")
		.replace(/\bhttps?:\/\/\S+/g, " ")
		.replace(CONTRACT_CODE, " ");
}

function withoutExemptTerms(prose, context) {
	const pattern = (names, flags) => {
		const escaped = names
			.filter(Boolean)
			.sort((a, b) => b.length - a.length)
			.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
		return new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})(?![\\p{L}\\p{N}])`, flags);
	};
	// Snapshot coins and deployer names match case-sensitively: a coin called "ME" must not remove the word "me".
	return prose
		.replace(pattern(context.ruleSet.exemptTerms, "giu"), " ")
		.replace(pattern([...context.snapshot.coins, ...context.snapshot.names], "gu"), " ");
}

/**
 * The numbers each section may write by hand, as canonical decimals: a worked example registered as a critical fact
 * of the fact table and anchored to the section. A validity table lists them in the fact's `numbers` (shared
 * contract §4.4, canonical decimal strings such as "1000" and "0.045"); a full fact table gives them in its
 * `condition` and `value`, which are read too. Only those numbers are allowed there, never the whole section, and a
 * fact with neither allows none.
 */
function workedExampleNumbers(context) {
	const allowed = new Map();
	for (const fact of context.factTable?.facts ?? []) {
		if (!fact.critical) continue;
		const numbers = [...(fact.numbers ?? [])];
		if (typeof fact.condition === "string" && fact.condition.trim() !== "") {
			for (const written of numberText(`${fact.condition}\n${fact.value ?? ""}`).match(NUMBER) ?? []) numbers.push(decimalOf(written, "en"));
		}
		for (const anchor of fact.anchors ?? []) {
			if (!allowed.has(anchor)) allowed.set(anchor, new Set());
			for (const number of numbers) allowed.get(anchor).add(number);
		}
	}
	return allowed;
}

/** The locales that write a decimal comma (`0,045`) and group thousands with a full stop or a space. */
const DECIMAL_COMMA = new Set(["de", "es", "fr"]);

/**
 * A number as written in `locale`, as a canonical decimal (no grouping, no superfluous zeros: "1,000.50" → "1000.5",
 * German "0,045" → "0.045"). The last separator is the decimal mark when it is the locale's own, or when fewer or more
 * than three digits follow it, or for the Arabic decimal mark `٫`; otherwise every separator groups thousands.
 */
export function decimalOf(written, locale) {
	let text = written.replace(/^[−]/, "-").replace(/^\+/, "");
	const sign = text.startsWith("-") ? "-" : "";
	text = text.replace(/^-/, "");
	const separators = [...text.matchAll(/[.,٫٬'’ ]/g)];
	let integer = text;
	let fraction = "";
	const last = separators.at(-1);
	if (last) {
		const after = text.slice(last.index + 1);
		const own = DECIMAL_COMMA.has(locale) ? "," : ".";
		const repeated = separators.filter((separator) => separator[0] === last[0]).length > 1;
		if (last[0] === "٫" || (!repeated && (last[0] === own || after.length !== 3) && /[.,]/.test(last[0]))) {
			integer = text.slice(0, last.index);
			fraction = after;
		}
	}
	integer = integer.replace(/[.,٫٬'’ ]/g, "").replace(/^0+(?=\d)/, "");
	fraction = fraction.replace(/0+$/, "");
	const decimal = fraction === "" ? integer : `${integer}.${fraction}`;
	return decimal === "0" ? "0" : `${sign}${decimal}`;
}

const blankOut = (match) => " ".repeat(match.length);
const FORMAT_CHAR = /^\p{Cf}$/u;

/**
 * The text the number rules read, from a text a reader sees and the source index of each of its characters: NFKC,
 * Arabic-Indic and Devanagari digits as ASCII, and value tokens, anchors, URLs, contract codes and digit-bearing names
 * (`HIP-3`) blanked, character for character, so each match keeps its source index.
 */
function numberView(text, map) {
	let out = "";
	const outMap = [];
	for (let index = 0; index < text.length; ) {
		const char = String.fromCodePoint(text.codePointAt(index));
		// Invisible format characters (soft hyphen, zero-width space and joiners, direction marks) are not shown, so
		// `8\u200Bhours` reads "8hours" (review round 2, blocking 1).
		const normal = FORMAT_CHAR.test(char) ? "" : asciiDigits(char.normalize("NFKC"));
		for (let k = 0; k < normal.length; k += 1) {
			out += normal[k];
			outMap.push(map ? map[index] : index);
		}
		index += char.length;
	}
	const blanked = out
		.replace(ANY_DOUBLE_BRACE, blankOut)
		.replace(/\{#[^}]*\}/g, blankOut)
		.replace(/\bhttps?:\/\/\S+/g, blankOut)
		.replace(new RegExp(CONTRACT_CODE_PATTERN.source, "gu"), blankOut)
		.replace(/\bHIP-\d+\b/gi, blankOut);
	return { text: blanked, map: outMap };
}

/** Sentence spans of a text: a full stop, question or exclamation mark before a space, or `。！？؟।;；` or a line break. */
const SENTENCE_END = /[.!?](?=\s|$)|[。！？؟।;；\n]/gu;
function sentenceSpans(text) {
	const spans = [];
	let start = 0;
	for (const match of text.matchAll(SENTENCE_END)) {
		spans.push([start, match.index + match[0].length]);
		start = match.index + match[0].length;
	}
	spans.push([start, text.length]);
	return spans.filter(([from, to]) => text.slice(from, to).trim() !== "");
}

function checkDraftNumbers(file, context, add) {
	const allowed = workedExampleNumbers(context);
	const locale = file.locale ?? "en";
	// A duration or a size counts in a sentence that speaks of a market parameter, or anywhere in a section whose
	// heading does ("## Funding interval" then "It is 8 hours."). The lead and the front matter have no heading.
	const check = (view, lineAt, where, permitted, heading = "") => {
		for (const [start, end] of sentenceSpans(view.text)) {
			const sentence = view.text.slice(start, end);
			for (const { name, pattern, context: marketContext } of context.ruleSet.hardCodedNumbers) {
				if (marketContext && !marketContext.test(sentence) && !marketContext.test(heading)) continue;
				for (const match of allMatches(pattern, sentence)) {
					const numbers = (match[0].match(NUMBER) ?? []).map((number) => decimalOf(number, locale));
					if (numbers.length > 0 && numbers.every((number) => permitted.has(number))) continue;
					add(
						lineAt(start + match.index),
						"numbers",
						`hard-coded ${name} "${match[0].trim()}" ${where}: use a {{value:…}} token; only the numbers of a worked example registered as a critical fact anchored to this section may be written`,
					);
				}
			}
		}
	};
	for (const { text, line } of file.strings) check(numberView(text), () => line, "in the front matter", new Set());
	for (const section of file.sections ?? []) {
		const where = section.anchor ? `in #${section.anchor}` : "in the lead";
		const permitted = (section.anchor && allowed.get(section.anchor)) || new Set();
		// The section as a reader sees it: heading and body, code and link definitions left out, Markdown removed.
		const entries = [section.heading, ...section.lines].filter(Boolean);
		const starts = [];
		let raw = "";
		for (const entry of entries) {
			starts.push(raw.length);
			raw += `${entry.code || DEFINITION.test(entry.text) ? "" : entry.text}\n`;
		}
		const plain = markdownPlain(raw);
		const view = numberView(plain.text, plain.map);
		const lineAt = (index) => {
			const offset = view.map[index] ?? 0;
			let entry = starts.length - 1;
			while (entry > 0 && starts[entry] > offset) entry -= 1;
			return entries[entry].line;
		};
		const heading = section.heading ? markdownPlain(section.heading.text.replace(/\{#[^}]*\}/g, " ")).text : "";
		check(view, lineAt, where, permitted, heading);
	}
}

function checkQaNumbers(file, context, add) {
	for (const item of file.items ?? []) {
		if (typeof item.a !== "string") continue;
		const digits = numberText(item.a).match(/\d+/gu);
		if (digits) add(item.answerLine ?? null, "numbers", `the answer of ${item.anchor} writes the number ${digits.join(", ")}; Q&A answers use value tokens or point at the page's data blocks`);
	}
}

/** Text for number checks: tokens, anchors, link targets, URLs, contract codes and digit-bearing names removed, digits made ASCII. */
export function numberText(text) {
	return asciiDigits(text.normalize("NFKC"))
		.replace(ANY_DOUBLE_BRACE, " ")
		.replace(/\{#[^}]*\}/g, " ")
		.replace(/\]\([^)\n]*\)/g, "]")
		.replace(/^ {0,3}\[[^\]\n]+\]:.*$/gm, " ")
		.replace(/\bhttps?:\/\/\S+/g, " ")
		.replace(/href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
		.replace(CONTRACT_CODE, " ")
		.replace(/\bHIP-\d+\b/gi, " ");
}

/** Arabic-Indic, extended Arabic-Indic and Devanagari digits as ASCII. */
export function asciiDigits(text) {
	return text.replace(/[٠-٩۰-۹०-९]/g, (digit) => {
		const code = digit.charCodeAt(0);
		const zero = code >= 0x0966 ? 0x0966 : code >= 0x06f0 ? 0x06f0 : 0x0660;
		return String(code - zero);
	});
}

/** A number as written, in canonical form: `−` as `-`, every decimal or thousands separator as `|`. */
export function canonicalNumber(written) {
	return written.replace(/^−/, "-").replace(/[.,٫٬'’ ]/g, "|");
}

/** Every number of a text, canonical. */
export function numbersOf(text) {
	return (numberText(text).match(NUMBER) ?? []).map(canonicalNumber);
}

/**
 * Every link target of a text: inline links and images, reference links resolved through `references` (label →
 * target, the draft's definitions: `[text][label]`, `[label][]`, and `[label]` when the label is defined), href
 * attributes in any quoting, autolinks and bare URLs. A definition is not a link by itself: what counts is the link
 * that uses it, so a translation that breaks `[text][r]` loses that link even if it keeps `[r]: /risk/`.
 * `locale`'s own language directory is removed from site paths, except before a legal page: those exist in English
 * only, so `/ja/risk/` stays as written and differs from `/risk/`.
 */
export function linkTargets(text, locale, legalPaths = LEGAL_PATHS, references = new Map()) {
	const targets = [];
	const take = (pattern) => {
		text = text.replace(pattern, (...match) => {
			targets.push(match.slice(1, -2).find((group) => group !== undefined));
			return " ";
		});
	};
	take(/\]\(\s*<([^>\n]*)>(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g);
	take(/\]\(\s*((?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g);
	text = text.replace(/^ {0,3}\[(?:[^\]\\\n]|\\.)+\]:.*$/gm, " ");
	text = text.replace(FULL_REFERENCE, (written, label, second) => {
		const target = references.get(normalizeLabel(second === "" ? label : second));
		if (target !== undefined) targets.push(target);
		return " ";
	});
	text = text.replace(SHORTCUT_REFERENCE, (written, label) => {
		const target = references.get(normalizeLabel(label));
		if (target === undefined) return written;
		targets.push(target);
		return " ";
	});
	take(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi);
	take(/<((?:https?|mailto):[^<>\s]+)>/g);
	take(/((?:https?:\/\/|mailto:)[^\s<>()[\]"'`]+[^\s<>()[\]"'`.,;:!?])/g);
	const segment = locale ? getLocale(locale).segment : null;
	return targets.map((target) => {
		if (!segment || !target.startsWith(`/${segment}/`)) return target;
		const rest = target.slice(segment.length + 1);
		const path = rest.replace(/[?#].*$/, "");
		return legalPaths.includes(path) ? target : rest;
	});
}

function tokensOf(text) {
	return [...text.matchAll(VALUE_TOKEN)].map((match) => match[1]);
}

function multisetDiff(expected, actual) {
	const counts = new Map();
	for (const item of expected) counts.set(item, (counts.get(item) ?? 0) + 1);
	for (const item of actual) counts.set(item, (counts.get(item) ?? 0) - 1);
	const missing = [];
	const extra = [];
	for (const [item, count] of counts) {
		for (let i = 0; i < count; i += 1) missing.push(item);
		for (let i = 0; i < -count; i += 1) extra.push(item);
	}
	return { missing, extra };
}

function reportDiff(add, line, what, where, { missing, extra }) {
	if (missing.length > 0) add(line, "translation", `${where}: missing ${what} ${missing.map((item) => JSON.stringify(item)).join(", ")} of the English draft`);
	if (extra.length > 0) add(line, "translation", `${where}: ${what} ${extra.map((item) => JSON.stringify(item)).join(", ")} not in the English draft`);
}

function compareWithEnglish(file, english, englishProblems, context, add) {
	// The English draft's own problems, every rule, reported on the translation and marked as the English draft's.
	for (const problem of englishProblems) {
		add(null, "translation", `the English draft ${english.file} has a problem of its own (${problem.rule}${problem.line ? `, line ${problem.line}` : ""}): ${problem.message}`);
	}
	if (!Number.isInteger(english.revision) || !Number.isInteger(file.translatedFrom)) return;
	if (file.translatedFrom > english.revision) {
		add(null, "translation", `translatedFrom is ${file.translatedFrom} but the English draft is only revision ${english.revision}`);
		return;
	}
	// Shared contract §4.2: while a translation is stale (the English draft has a newer revision), its anchors and
	// tokens are not compared. Its own checks (wording, writing system, structure, numbers) still ran in checkOne.
	if (file.translatedFrom < english.revision) return;

	const locale = file.locale;
	const links = (text, of, references) => linkTargets(text, of, context.ruleSet.legalPaths, references);
	reportDiff(add, null, "rules", "front matter", multisetDiff(english.rules, file.rules));
	reportDiff(add, null, "claims", "front matter", multisetDiff(english.claims, file.claims));
	if (file.type === "market-qa") {
		const englishAnchors = english.items.map((item) => `${item.anchor} ${item.group}`);
		const anchors = file.items.map((item) => `${item.anchor} ${item.group}`);
		if (englishAnchors.join("\n") !== anchors.join("\n")) {
			add(null, "translation", `items differ from the English Q&A: expected ${englishAnchors.join(", ")}; found ${anchors.join(", ")}`);
		}
		for (const item of file.items) {
			const source = english.items.find((candidate) => candidate.anchor === item.anchor);
			if (!source) continue;
			reportDiff(add, item.answerLine, "value tokens", item.anchor, multisetDiff(tokensOf(`${source.q}\n${source.a}`), tokensOf(`${item.q}\n${item.a}`)));
			// The question and the answer each keep their numbers and links (review round 2, item 3).
			for (const [key, line, part] of [["q", item.questionLine, "question"], ["a", item.answerLine, "answer"]]) {
				const en = typeof source[key] === "string" ? source[key] : "";
				const tr = typeof item[key] === "string" ? item[key] : "";
				reportDiff(add, line, "numbers", `${item.anchor} ${part}`, multisetDiff(numbersOf(en), numbersOf(tr)));
				reportDiff(add, line, "links", `${item.anchor} ${part}`, multisetDiff(links(en, "en"), links(tr, locale)));
			}
		}
		return;
	}
	const englishAnchors = english.sections.map((section) => section.anchor);
	const anchors = file.sections.map((section) => section.anchor);
	if (englishAnchors.join("\n") !== anchors.join("\n")) {
		const expected = englishAnchors.slice(1).map((anchor) => `#${anchor}`).join(", ");
		const found = anchors.slice(1).map((anchor) => `#${anchor}`).join(", ");
		add(null, "translation", `sections differ from the English draft (count, order or anchors): expected ${expected}; found ${found}`);
	}
	const answer = (entries) => entries.map((entry) => `${entry?.group} #${entry?.anchor}`);
	reportDiff(add, null, "answers", "front matter", multisetDiff(answer(english.answers), answer(file.answers)));
	const fmText = (draft) => draft.strings.map((entry) => entry.text).join("\n");
	const pairs = [{ where: "front matter", line: null, en: fmText(english), tr: fmText(file) }];
	for (const section of file.sections) {
		const source = english.sections.find((candidate) => candidate.anchor === section.anchor);
		if (!source) continue;
		const where = section.anchor ? `#${section.anchor}` : "the lead";
		pairs.push({ where, line: section.line, en: `${source.title ?? ""}\n${source.body}`, tr: `${section.title ?? ""}\n${section.body}` });
	}
	for (const { where, line, en, tr } of pairs) {
		reportDiff(add, line, "value tokens", where, multisetDiff(tokensOf(en), tokensOf(tr)));
		reportDiff(add, line, "numbers", where, multisetDiff(numbersOf(en), numbersOf(tr)));
		reportDiff(add, line, "links", where, multisetDiff(links(en, "en", english.references), links(tr, locale, file.references)));
	}
}

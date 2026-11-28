// The content checker (shared contract §9, work package F). scripts/check-content.mjs is its command line; the
// pipeline and the release script call that, the tests call checkFiles() directly. One file in, one result out:
//
//   { file, locale, type, risk: "high" | "normal", riskBasis: "facts" | "no-facts", problems: [{ line, rule, message }] }
//
// `rule` is a plan rule number (R2 … R14) or one of the checker's own codes: withdrawn, latency, front-matter,
// structure, values, numbers, contracts, translation, script, residual-english, facts, format.
// Usage errors and broken rule files throw CheckerUsageError (the command exits 2); content problems never throw.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURE_CLAIMS } from "../../src/config/feature-claims.ts";
import { isLocaleCode, LOCALES, localeFromFile } from "../../src/i18n/locales.ts";
import { listValueIds } from "../../src/lib/values/registry.ts";
import {
	ANY_DEX_MARKET,
	brandLiteralPattern,
	FORBIDDEN_CLAIMS,
	HIP3_CROSS_MARGIN,
	hip3CrossMarginSentences,
	LATENCY_CLAIM,
	PLAN_RULES,
} from "./english.mjs";
import { FrontMatterError, splitFrontMatter } from "./frontmatter.mjs";
import { LOCALE_LISTS_DIR, LocaleListError, loadLocaleLists, requireLocaleList, serializableList } from "./locale-lists.mjs";
import { HAN_VARIANT_TABLE, residualEnglishProblem, scriptProblems, WRITING_THRESHOLDS } from "./writing.mjs";

export const WEBSITE_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const DEFAULT_SNAPSHOT = resolve(WEBSITE_ROOT, "src/data/market-structure.json");
const BRAND_JSON = resolve(WEBSITE_ROOT, "../../brand/brand.json");
const FEATURE_TERMS = JSON.parse(readFileSync(new URL("./feature-terms.json", import.meta.url), "utf8"));

export const TYPES = ["learn", "glossary", "market-qa", "ui"];

/** Bumped by hand whenever the checker's own logic changes what it reports; part of rulesVersion. */
export const CHECKER_LOGIC_VERSION = 1;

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

// Hard-coded rates and amounts (contract §4.2, pipeline step 4): fees, funding and market parameters come from value
// tokens. A hypothetical worked example may write numbers only in a section that a critical fact of --facts anchors.
export const HARD_CODED_NUMBER = [
	{ name: "rate", pattern: /[-+−]?\d+(?:[.,]\d+)*\s?(?:%|‰|\bbps?\b|\bbasis points?\b)/giu },
	{ name: "amount", pattern: /[$€£¥]\s?\d|\b\d+(?:[.,]\d+)*\s?(?:USDC|USDH|USDT|USD|HYPE)\b/gu },
];
const VALUE_TOKEN = /\{\{\s*value:([^{}\s]+)\s*\}\}/g;
const ANY_DOUBLE_BRACE = /\{\{[^{}]*\}\}/g;
const CONTRACT_CODE = new RegExp(ANY_DEX_MARKET.source, "g");
const ANCHOR = /^[a-z0-9-]+$/;
const H2 = /^##(?!#)\s+(.*)$/;
const H2_WITH_ANCHOR = /^(.*?)\s*\{#([^}]*)\}\s*$/;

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
		exemptTerms: EXEMPT_TERMS,
		highRiskRules: HIGH_RISK_RULES,
		riskValuePrefixes: RISK_VALUE_PREFIXES,
		hardCodedNumbers: HARD_CODED_NUMBER,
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
		},
		brandPattern: regexData(ruleSet.brandPattern),
		localeLists: [...ruleSet.localeLists.keys()].sort().map((code) => serializableList(ruleSet.localeLists.get(code))),
		featureTerms: ruleSet.featureTerms.map(({ regex, ...term }) => term),
		hanVariants: { simplified: ruleSet.hanVariants.simplified, traditional: ruleSet.hanVariants.traditional },
		thresholds: ruleSet.thresholds,
		exemptTerms: ruleSet.exemptTerms,
		highRiskRules: ruleSet.highRiskRules,
		riskValuePrefixes: ruleSet.riskValuePrefixes,
		hardCodedNumbers: ruleSet.hardCodedNumbers.map(({ name, pattern }) => ({ name, ...regexData(pattern) })),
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
 */
export function checkFiles({ type, files, against, facts, snapshot, cwd = process.cwd(), ruleSet = loadRuleSet() }) {
	if (!TYPES.includes(type)) throw new CheckerUsageError(`--type must be one of ${TYPES.join(", ")}`);
	if (!Array.isArray(files) || files.length === 0) throw new CheckerUsageError("give at least one file");
	if (type === "ui" && against) throw new CheckerUsageError("--against does not apply to --type ui");
	if ((type === "ui" || type === "market-qa") && facts) throw new CheckerUsageError(`--facts does not apply to --type ${type}`);

	const context = {
		type,
		cwd,
		ruleSet,
		snapshot: readSnapshot(resolve(cwd, snapshot ?? DEFAULT_SNAPSHOT)),
		valueIds: new Set(listValueIds()),
		claimIds: new Set(FEATURE_CLAIMS.map((claim) => claim.id)),
	};
	const parsed = files.map((file) => parseFile(type, file, readInput(resolve(cwd, file), file), context));
	for (const file of parsed) requireList(file.locale, ruleSet);

	let english = null;
	if (against) {
		english = parseFile(type, against, readInput(resolve(cwd, against), against), context);
		if (english.locale !== "en") throw new CheckerUsageError(`--against ${against} is not an English ${type} file`);
		for (const file of parsed) {
			if (file.locale === "en") throw new CheckerUsageError(`${file.file} is English; --against takes translations only`);
			if (english.identity && file.identity && file.identity !== english.identity) {
				throw new CheckerUsageError(`${file.file} (${file.identity}) is not a translation of ${against} (${english.identity})`);
			}
		}
	}

	let factTable = null;
	if (facts) {
		factTable = readFactTable(resolve(cwd, facts), facts);
		const identities = new Set(parsed.map((file) => file.identity));
		if (identities.size > 1) throw new CheckerUsageError("--facts covers one draft: give only that draft's files");
	}

	const results = parsed.map((file) => checkOne(file, { ...context, english, factTable }));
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

	// Body: lines with their file line numbers, code fences marked.
	const bodyStart = split ? text.length - split.body.length : 0;
	const bodyLine = split?.bodyLine ?? 1;
	const lines = (split ? split.body : text).split("\n");
	let fence = null;
	const bodyLines = lines.map((line, index) => {
		const fenceMatch = /^\s*(```|~~~)/.exec(line);
		const inFence = fence !== null || fenceMatch !== null;
		if (fenceMatch) fence = fence === null ? fenceMatch[1] : fence === fenceMatch[1] ? null : fence;
		return { text: line, line: bodyLine + index, code: inFence };
	});
	base.bodyStart = bodyStart;
	base.bodyLines = bodyLines;
	const sections = [{ anchor: "", title: null, line: bodyLine, lines: [] }];
	const anchors = new Map();
	let firstContent = null;
	for (const entry of bodyLines) {
		if (entry.code) {
			sections.at(-1).lines.push(entry);
			continue;
		}
		if (firstContent === null && entry.text.trim() !== "") firstContent = entry;
		if (/^#(?!#)\s/.test(entry.text)) add(entry.line, "structure", "the body has an H1; the template prints the title as the only H1");
		const h2 = H2.exec(entry.text);
		if (h2) {
			const anchored = H2_WITH_ANCHOR.exec(h2[1]);
			let anchor = null;
			if (!anchored) add(entry.line, "structure", `H2 "${h2[1].trim()}" has no {#anchor}`);
			else {
				anchor = anchored[2];
				if (!ANCHOR.test(anchor)) add(entry.line, "structure", `anchor "${anchor}" may use only a-z, 0-9 and -`);
				else if (anchor.startsWith("qa-")) add(entry.line, "structure", `anchor "${anchor}": the qa- prefix is reserved for market Q&A`);
				if (anchors.has(anchor)) add(entry.line, "structure", `anchor "${anchor}" is used twice (line ${anchors.get(anchor)})`);
				else anchors.set(anchor, entry.line);
			}
			sections.push({ anchor: anchor ?? `#line-${entry.line}`, title: anchored ? anchored[1] : h2[1], line: entry.line, lines: [] });
			continue;
		}
		sections.at(-1).lines.push(entry);
	}
	if (firstContent === null) add(bodyLine, "structure", "the body is empty");
	else if (/^#{1,6}\s/.test(firstContent.text)) add(firstContent.line, "structure", "the body opens with a heading; it opens with the lead paragraph");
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
		for (const [index, item] of (Array.isArray(qa.items) ? qa.items : []).entries()) {
			const line = typeof item?.anchor === "string" ? lineOf(text, text.indexOf(JSON.stringify(item.anchor))) : null;
			if (typeof item !== "object" || item === null) {
				fm(`items[${index}] is not an object`);
				continue;
			}
			for (const key of Object.keys(item)) if (!QA_ITEM_KEYS.includes(key)) fm(`items[${index}]: unknown field "${key}"`);
			for (const key of QA_ITEM_KEYS) if (typeof item[key] !== "string" || item[key].trim() === "") fm(`items[${index}]: "${key}" must be non-empty text`);
			if (typeof item.anchor === "string") {
				if (!/^qa-[a-z0-9-]+$/.test(item.anchor)) add(line, "structure", `anchor "${item.anchor}" must start with qa- and use only a-z, 0-9 and -`);
				if (anchors.has(item.anchor)) add(line, "structure", `anchor "${item.anchor}" is used twice`);
				anchors.add(item.anchor);
			}
			const answerIndex = typeof item.a === "string" ? text.indexOf(JSON.stringify(item.a).slice(1, -1)) : -1;
			base.items.push({ ...item, line, answerLine: answerIndex >= 0 ? lineOf(text, answerIndex) : line });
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
	if (data !== null) {
		if (typeof data !== "object" || Array.isArray(data)) add(1, "format", "a dictionary is a flat JSON object");
		else {
			for (const [key, value] of Object.entries(data)) {
				if (typeof value !== "string" || value.trim() === "") add(lineOf(text, text.indexOf(JSON.stringify(key))), "format", `"${key}" is not non-empty text`);
				else values.push(value);
			}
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

function checkOne(file, context) {
	const { ruleSet } = context;
	const problems = [...file.problems];
	const add = (line, rule, message) => problems.push({ line, rule, message });
	const text = file.text;
	const scanText = file.type === "learn" || file.type === "glossary" ? withoutCode(file) : text;

	// Existing English rules, on every file in every language.
	for (const { pattern, reason } of ruleSet.forbiddenClaims) {
		for (const match of allMatches(pattern, scanText)) add(lineOf(text, match.index), "withdrawn", `"${match[0]}": ${reason}`);
	}
	for (const { rule, pattern, reason } of ruleSet.planRules) {
		for (const match of allMatches(pattern, scanText)) add(lineOf(text, match.index), rule, `"${match[0]}": ${reason}`);
	}
	for (const match of allMatches(ruleSet.latency, scanText)) add(lineOf(text, match.index), "latency", `"${match[0]}": no latency claims`);
	for (const sentence of hip3CrossMarginSentences(scanText)) {
		add(lineOf(text, scanText.indexOf(sentence)), "R5", `"${sentence.trim().slice(0, 120)}": ${ruleSet.hip3.reason}`);
	}
	for (const match of allMatches(ruleSet.brandPattern, scanText)) {
		add(lineOf(text, match.index), "R11", `"${match[0]}": write the brand and domains as value tokens or {BRAND_NAME}, never as literals`);
	}

	// The locale's own list.
	const list = file.locale && file.locale !== "en" ? ruleSet.localeLists.get(file.locale) : null;
	for (const entry of list?.entries ?? []) {
		for (const match of allMatches(entry.regex, scanText)) add(lineOf(text, match.index), entry.rule, `"${match[0]}" (${entry.id}): ${entry.why}`);
	}

	// Value tokens.
	const tokens = [];
	for (const match of allMatches(ANY_DOUBLE_BRACE, scanText)) {
		const token = /^\{\{\s*value:([^{}\s]+)\s*\}\}$/.exec(match[0]);
		if (!token) add(lineOf(text, match.index), "values", `"${match[0]}" is not a {{value:<id>}} token`);
		else {
			tokens.push(token[1]);
			if (!context.valueIds.has(token[1])) add(lineOf(text, match.index), "values", `{{value:${token[1]}}} is not in src/lib/values/registry.ts`);
		}
	}

	// Contract codes must be in the snapshot.
	for (const match of allMatches(CONTRACT_CODE, scanText)) {
		if (!context.snapshot.coins.has(match[0])) add(lineOf(text, match.index), "contracts", `${match[0]} is not in the market snapshot`);
	}

	// Hard-coded numbers.
	if (file.type === "learn" || file.type === "glossary") checkDraftNumbers(file, context, add);
	if (file.type === "market-qa") checkQaNumbers(file, context, add);

	// Writing system and residual English.
	if (file.locale && isLocaleCode(file.locale)) {
		const prose = cleanProse(file.prose ?? "");
		for (const message of scriptProblems(file.locale, prose, ruleSet.thresholds)) add(null, "script", message);
		const residual = residualEnglishProblem(file.locale, withoutExemptTerms(prose, context), ruleSet.thresholds);
		if (residual) add(null, "residual-english", residual);
	}

	// Feature words need claims (R14).
	if (file.type !== "ui" && file.claims.length === 0) {
		const prose = file.prose ?? "";
		for (const term of ruleSet.featureTerms) {
			if (term.locales && !term.locales.includes(file.locale)) continue;
			const match = new RegExp(term.regex.source, term.regex.flags).exec(prose);
			if (match) {
				const index = text.indexOf(match[0]);
				add(index >= 0 ? lineOf(text, index) : null, "R14", `"${match[0]}" names a product feature (${term.id}); cite its feature claim in "claims"`);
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
	if (context.english) compareWithEnglish(file, context.english, context, add);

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

function allowedNumberSections(context) {
	if (!context.factTable) return new Set();
	return new Set(context.factTable.facts.filter((fact) => fact.critical).flatMap((fact) => fact.anchors ?? []));
}

function checkDraftNumbers(file, context, add) {
	const allowed = allowedNumberSections(context);
	const fm = file.frontMatter ?? {};
	const leadParts = [fm.title, fm.description, ...(Array.isArray(fm.keyPoints) ? fm.keyPoints : [])].filter((part) => typeof part === "string");
	const check = (text, line, where) => {
		const cleaned = numberText(text);
		for (const { name, pattern } of context.ruleSet.hardCodedNumbers) {
			for (const match of allMatches(pattern, cleaned)) {
				add(line(match.index), "numbers", `hard-coded ${name} "${match[0].trim()}" ${where}: use a {{value:…}} token, or register a worked example as a critical fact anchored to its section`);
			}
		}
	};
	for (const part of leadParts) {
		const index = file.text.indexOf(part);
		check(part, () => (index >= 0 ? lineOf(file.text, index) : null), "in the front matter");
	}
	for (const section of file.sections ?? []) {
		if (section.anchor && allowed.has(section.anchor)) continue;
		for (const entry of section.lines) {
			if (entry.code) continue;
			check(entry.text, () => entry.line, section.anchor ? `in #${section.anchor}` : "in the lead");
		}
	}
}

function checkQaNumbers(file, context, add) {
	for (const item of file.items ?? []) {
		if (typeof item.a !== "string") continue;
		const digits = numberText(item.a).match(/\d+/gu);
		if (digits) add(item.answerLine ?? null, "numbers", `the answer of ${item.anchor} writes the number ${digits.join(", ")}; Q&A answers use value tokens or point at the page's data blocks`);
	}
}

/** Text for number checks: tokens, anchors, URLs, contract codes and digit-bearing names removed, digits made ASCII. */
export function numberText(text) {
	return asciiDigits(text.normalize("NFKC"))
		.replace(ANY_DOUBLE_BRACE, " ")
		.replace(/\{#[^}]*\}/g, " ")
		.replace(/\]\([^)\s]*\)/g, "]")
		.replace(/\bhttps?:\/\/\S+/g, " ")
		.replace(/href="[^"]*"/g, " ")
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

function digitGroups(text) {
	return (numberText(text).match(/\d(?:[\d.,  ']*\d)?/g) ?? []).map((group) => group.replace(/\D/g, ""));
}

function linkTargets(text) {
	const targets = [
		...[...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((match) => match[1]),
		...[...text.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
	];
	const segments = new Set(LOCALES.map((locale) => locale.segment).filter(Boolean));
	return targets.map((target) => {
		const match = /^\/([^/]+)(\/.*)$/.exec(target);
		return match && segments.has(match[1]) ? match[2] : target;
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

function compareWithEnglish(file, english, context, add) {
	if (english.revision !== undefined && file.translatedFrom !== english.revision) {
		add(null, "translation", `translatedFrom is ${JSON.stringify(file.translatedFrom)} but the English draft is revision ${JSON.stringify(english.revision)}`);
	}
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
			reportDiff(add, item.answerLine, "numbers", item.anchor, multisetDiff(digitGroups(source.a), digitGroups(item.a)));
			reportDiff(add, item.answerLine, "links", item.anchor, multisetDiff(linkTargets(source.a), linkTargets(item.a)));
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
	const fmText = (draft) => {
		const fm = draft.frontMatter ?? {};
		return [fm.title, fm.description, ...(Array.isArray(fm.keyPoints) ? fm.keyPoints : [])].filter((part) => typeof part === "string").join("\n");
	};
	const pairs = [{ where: "front matter", line: null, en: fmText(english), tr: fmText(file) }];
	for (const section of file.sections) {
		const source = english.sections.find((candidate) => candidate.anchor === section.anchor);
		if (!source) continue;
		const where = section.anchor ? `#${section.anchor}` : "the lead";
		pairs.push({ where, line: section.line, en: `${source.title ?? ""}\n${source.body}`, tr: `${section.title ?? ""}\n${section.body}` });
	}
	for (const { where, line, en, tr } of pairs) {
		reportDiff(add, line, "value tokens", where, multisetDiff(tokensOf(en), tokensOf(tr)));
		reportDiff(add, line, "numbers", where, multisetDiff(digitGroups(en), digitGroups(tr)));
		reportDiff(add, line, "links", where, multisetDiff(linkTargets(en), linkTargets(tr)));
	}
}

// The content checker (shared contract §9, work package F). scripts/check-content.mjs is its command line; the
// pipeline and the release script call that, the tests call checkFiles() directly. One file in, one result out:
//
//   { file, locale, type, risk: "high" | "normal", riskBasis: "facts" | "no-facts", problems: [{ line, rule, message }] }
//
// `rule` is a plan rule number (R2 … R14) or one of the checker's own codes: withdrawn, latency, front-matter,
// structure, values, numbers, contracts, translation, script, residual-english, facts, stale-unverifiable, format,
// images.
// Usage errors and broken rule files throw CheckerUsageError (the command exits 2); content problems never throw.
//
// Since 2026-11-29 (work package F, "check the rendered result") a draft's body is not read by the checker's own
// Markdown parser: Astro's Markdown processor renders it (render.mjs, with the website's one copy of the Markdown
// settings, markdown-options.mjs), jsdom parses the HTML, and every rule reads that DOM the way a browser shows it
// (document.mjs, visible.mjs). The structure verdicts are work package C's own function on the rendered HTML
// (src/lib/learn/structure.ts), so the checker and the build agree on every draft. A draft holds no raw HTML: any tag
// or comment in its body is a structure problem (integration round 1, decision 1). Only the front matter is parsed
// here (frontmatter.mjs). Q&A files and interface dictionaries are JSON whose strings the pages print as plain text, so
// their parsed strings are read as they are.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURE_CLAIMS } from "../../src/config/feature-claims.ts";
import { MARKET_REGISTRY } from "../../src/config/market-registry.ts";
import { getLocale, isLocaleCode, localeFromFile } from "../../src/i18n/locales.ts";
import { CANONICAL_NUMBER_PATTERN } from "../../src/lib/values/fingerprint.ts";
import { listValueIds } from "../../src/lib/values/registry.ts";
import { MARKDOWN_SETTINGS, markdownSettingsData } from "../../markdown-options.mjs";
import { aliasProblems } from "../../src/lib/learn/aliases.ts";
import { decodeHtml, rawHtmlIn } from "../../src/lib/learn/html.ts";
import { imageQualityProblems, readBodyImages } from "../../src/lib/learn/images.ts";
import { keyPointProblem, keyPointProblems, keyPointText } from "../../src/lib/learn/key-points.ts";
import { addressTokenProblems, applyAnchors, checkFinalIds, encodedTokenProblem, encodedTokens } from "../../src/lib/learn/markdown.ts";
import { isRiskSentence, RISK_SENTENCES, riskSentenceOf } from "../../src/lib/learn/risk-sentence.ts";
import { staleUnverifiableReasons } from "../../src/lib/learn/stale.ts";
import { answerProblems, readRenderedStructure } from "../../src/lib/learn/structure.ts";
import { templateIds } from "../../src/lib/learn/template-ids.ts";
import { hasVisibleText, QA_BLOCK_IDS, qaItemIds } from "../../src/lib/markets/qa.ts";
import { readRendered } from "./document.mjs";
import { articleAllows, namesSite, ARTICLE_WORDING, englishTopic, listTopic } from "./article-wording.mjs";
import { brandLiteralPattern, FORBIDDEN_CLAIMS, HIP3_CROSS_MARGIN, hip3CrossMarginSentences, LATENCY_CLAIM, PLAN_RULES } from "./english.mjs";
import { FrontMatterError, splitFrontMatter } from "./frontmatter.mjs";
import { LOCALE_LISTS_DIR, LocaleListError, loadLocaleLists, requireLocaleList, serializableList } from "./locale-lists.mjs";
import { dayParts, FEE_WORDS, figuresOf, isFeeRate, showsDay } from "./dated-numbers.mjs";
import { ALLOWED_SENTENCES, asciiDigits, decimalOf, NUMBER_NAMES, NUMBER_PATTERN, numberMatches, numbersOf, sentencesOf, TRUE_MINUS } from "./numbers.mjs";
import { astroDependencyManifest, parseFragment, renderDraft } from "./render.mjs";
import {
	ENGLISH_CLOSED_CLASS,
	ENGLISH_FUNCTION_WORDS,
	EXEMPT_TERMS,
	HAN_VARIANT_TABLE,
	NATIVE_FUNCTION_WORDS,
	residualEnglishProblem,
	scriptProblems,
	WRITING_THRESHOLDS,
	withoutLatinNames,
} from "./writing.mjs";

export { decimalOf, EXEMPT_TERMS, NUMBER_PATTERN };

export const WEBSITE_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const DEFAULT_SNAPSHOT = resolve(WEBSITE_ROOT, "src/data/market-structure.json");
/** Where body images are read from (the images rule): the website's public/, which Astro copies into the site. */
export const DEFAULT_PUBLIC_DIR = resolve(WEBSITE_ROOT, "public");
const BRAND_JSON = resolve(WEBSITE_ROOT, "../../brand/brand.json");
const websiteRequire = createRequire(new URL("../../package.json", import.meta.url));

export const TYPES = ["learn", "glossary", "market-qa", "ui"];

/**
 * The files whose code decides what the checker reports, besides the data of the rule set: every rule source of
 * scripts/content-rules/ (its .mjs and .json files, the locale lists included), the website's Markdown settings, and
 * the modules of work package C the checker calls (structure, anchors, raw HTML, character references, aliases,
 * template ids) and D's Q&A rules (src/lib/markets/qa.ts: visible text, the ids the Q&A template derives). Their contents are hashed into rulesVersion, so any change of a rule, a setting or a function changes
 * it, with nothing to bump by hand (integration round 2, F minor 2).
 */
const RULE_SOURCE_DIR = fileURLToPath(new URL("./", import.meta.url));
const C_SOURCES = ["src/lib/learn/structure.ts", "src/lib/learn/stale.ts", "src/lib/learn/markdown.ts", "src/lib/learn/html.ts", "src/lib/learn/html-entities.json", "src/lib/learn/aliases.ts", "src/lib/learn/template-ids.ts", "src/lib/learn/key-points.ts", "src/lib/learn/images.ts", "src/lib/learn/risk-sentence.ts", "src/lib/values/fingerprint.ts", "src/lib/markets/qa.ts"];

function listRuleSources(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return listRuleSources(path);
		return /\.(?:mjs|json)$/.test(entry.name) ? [path] : [];
	});
}

/** `{ path: sha256 }` of every source file named above, paths relative to the website. */
export function ruleSourceDigests() {
	const files = [...listRuleSources(RULE_SOURCE_DIR), resolve(WEBSITE_ROOT, "markdown-options.mjs"), ...C_SOURCES.map((file) => resolve(WEBSITE_ROOT, file))];
	return Object.fromEntries(
		files
			.map((file) => [relative(WEBSITE_ROOT, file).split(sep).join("/"), createHash("sha256").update(readFileSync(file)).digest("hex")])
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
	);
}

/** Shared contract §4.1: any of these rules in `rules` makes a draft high-risk. */
export const HIGH_RISK_RULES = ["R5", "R7", "R8", "R12", "R13"];
/** Value tokens whose id starts with one of these are fee or margin values; using one makes a draft high-risk. */
export const RISK_VALUE_PREFIXES = ["fee.", "margin."];
export const PLAN_RULE_CODES = Array.from({ length: 14 }, (_, index) => `R${index + 1}`);

/**
 * The legal pages exist in English only (shared contract §2; plan R6): a translation links them at their English
 * path, never under its own language directory.
 */
export const LEGAL_PATHS = ["/terms/", "/privacy/", "/risk/", "/support/"];

/**
 * Contract codes, the checker's own rule (the R10 patterns of english.mjs, shared with copy-contract.test.mjs, are
 * not this one): a dex prefix of a lowercase letter and up to 15 lowercase letters or digits, a colon, and a code of
 * capitals and digits with at least one capital. `xyz:TSM`, `xyz:Q`, `dex2:ZZZ` and `para:2Y` are all codes. Its edges
 * look only at ASCII letters, digits and the underscore (shared contract §4.2, 2026-11-30; integration round 3, D
 * important 4): `xyz:SP500の価格は何ですか。` and `合约xyz:SP500参考什么？` hold the code xyz:SP500, while
 * `xyz:SP500X` and `axyz:SP500` are other codes (not in the snapshot).
 */
export const CONTRACT_CODE_PATTERN = /(?<![A-Za-z0-9_])[a-z][a-z0-9]{0,15}:(?=[A-Z0-9]*[A-Z])[A-Z0-9]+(?![A-Za-z0-9_])/u;
const CONTRACT_CODE = new RegExp(CONTRACT_CODE_PATTERN.source, "gu");

/** A value token exactly as work package C's Markdown handler reads it: no spaces, an id of a-z, 0-9, `.` and `-`. */
export const VALUE_TOKEN_PATTERN = /\{\{value:([a-z0-9.-]+)\}\}/;
const VALUE_TOKEN = new RegExp(VALUE_TOKEN_PATTERN.source, "g");
const EXACT_VALUE_TOKEN = new RegExp(`^${VALUE_TOKEN_PATTERN.source}$`);
const ANY_DOUBLE_BRACE = /\{\{[^{}]*\}\}/g;
const ANCHOR = /^[a-z0-9-]+$/;
/** The origin relative links are resolved against; a link to another origin leaves the site. */
const SITE_ORIGIN = "https://site.invalid";

export class CheckerUsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// Rule set and rulesVersion

/** The versions of the packages that render a draft: changing one can change what the checker reads. */
function rendererVersions() {
	return {
		astro: JSON.parse(readFileSync(websiteRequire.resolve("astro/package.json"), "utf8")).version,
		satteriProcessor: astroDependencyManifest("@astrojs/markdown-satteri").version,
	};
}

/**
 * Loads every rule the checker applies. `localesDir` is for tests (fixture lists) and so is `markdown` (changed
 * Markdown settings); the command always uses scripts/content-rules/locales/ and the website's settings.
 */
export function loadRuleSet({ localesDir = LOCALE_LISTS_DIR, brand, markdown = MARKDOWN_SETTINGS } = {}) {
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
		hanVariants: HAN_VARIANT_TABLE,
		thresholds: WRITING_THRESHOLDS,
		englishFunctionWords: ENGLISH_FUNCTION_WORDS,
		englishClosedClass: ENGLISH_CLOSED_CLASS,
		nativeFunctionWords: NATIVE_FUNCTION_WORDS,
		exemptTerms: EXEMPT_TERMS,
		legalPaths: LEGAL_PATHS,
		highRiskRules: HIGH_RISK_RULES,
		riskValuePrefixes: RISK_VALUE_PREFIXES,
		numberNames: numberNames(),
		allowedSentences: ALLOWED_SENTENCES,
		articleWording: ARTICLE_WORDING,
		feeWords: FEE_WORDS,
		contractCode: CONTRACT_CODE_PATTERN,
		number: NUMBER_PATTERN,
		valueToken: VALUE_TOKEN_PATTERN,
		renderer: rendererVersions(),
		markdown,
		sources: ruleSourceDigests(),
	};
	ruleSet.version = rulesVersion(ruleSet);
	return ruleSet;
}

const regexData = (pattern) => ({ source: pattern.source, flags: pattern.flags });

/** The fingerprint of a rule set: SHA-256 over a canonical JSON of every rule, threshold and word list. */
export function rulesVersion(ruleSet) {
	const data = {
		sources: ruleSet.sources ?? null,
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
		hanVariants: { simplified: ruleSet.hanVariants.simplified, traditional: ruleSet.hanVariants.traditional },
		thresholds: ruleSet.thresholds,
		englishFunctionWords: ruleSet.englishFunctionWords,
		englishClosedClass: ruleSet.englishClosedClass,
		nativeFunctionWords: ruleSet.nativeFunctionWords,
		exemptTerms: ruleSet.exemptTerms,
		legalPaths: ruleSet.legalPaths,
		highRiskRules: ruleSet.highRiskRules,
		riskValuePrefixes: ruleSet.riskValuePrefixes,
		numberNames: ruleSet.numberNames,
		allowedSentences: Object.fromEntries(Object.entries(ruleSet.allowedSentences).map(([locale, entries]) => [locale, entries.map(({ id, pattern, why }) => ({ id, pattern, why }))])),
		articleWording: ruleSet.articleWording ?? null,
		feeWords: ruleSet.feeWords ? regexData(ruleSet.feeWords) : null,
		contractCode: regexData(ruleSet.contractCode),
		number: regexData(ruleSet.number),
		valueToken: regexData(ruleSet.valueToken),
		renderer: ruleSet.renderer ?? null,
		markdown: markdownSettingsData(ruleSet.markdown ?? MARKDOWN_SETTINGS),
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
 * `valueIds` replaces the registered value-token ids, and `articleWording: false` holds an article to the site's own
 * wording rules (both tests only; the command always reads the registry and article-wording.mjs).
 * Asynchronous: a draft's body is rendered by Astro's Markdown processor.
 */
export async function checkFiles({ type, files, against, facts, snapshot, cwd = process.cwd(), ruleSet = loadRuleSet(), valueIds, articleWording = true, publicDir = DEFAULT_PUBLIC_DIR }) {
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
		articleWording: articleWording && (type === "learn" || type === "glossary"),
		snapshot: readSnapshot(resolve(cwd, snapshot ?? DEFAULT_SNAPSHOT)),
		valueIds: new Set(valueIds ?? listValueIds()),
		claimIds: new Set(FEATURE_CLAIMS.map((claim) => claim.id)),
		publicDir: resolve(cwd, publicDir),
	};
	const inputs = files.map((file) => ({ file, text: readInput(resolve(cwd, file), file) }));
	const englishInput = against === undefined ? null : readInput(resolve(cwd, against), against);
	const factTable = facts === undefined ? null : readFactTable(resolve(cwd, facts), facts);
	const parsed = [];
	for (const { file, text } of inputs) parsed.push(await parseFile(type, file, text, context));
	for (const file of parsed) requireList(file.locale, ruleSet);

	if (factTable) {
		const identities = new Set(parsed.map((file) => file.identity));
		if (identities.size > 1) throw new CheckerUsageError("--facts covers one draft: give only that draft's files");
	}

	let english = null;
	let englishProblems = [];
	if (against !== undefined) {
		english = await parseFile(type, against, englishInput, context);
		if (english.locale !== sourceLocaleOf(english)) {
			throw new CheckerUsageError(`--against ${against} is not an English ${type} file, nor one whose "sourceLocale" is its own language`);
		}
		for (const file of parsed) {
			if (file.locale === english.locale) throw new CheckerUsageError(`${file.file} is ${file.locale === "en" ? "English" : `in ${file.locale}, the language of ${against}`}; --against takes translations only`);
			// A translation that forgot "sourceLocale" is a draft to fix, not a wrong command; checkOne reports it.
			if (sourceLocaleOf(file) !== english.locale && file.frontMatter?.sourceLocale !== undefined) {
				throw new CheckerUsageError(`${file.file} is a translation from ${sourceLocaleOf(file)}, but ${against} is ${english.locale}`);
			}
			if (english.identity && file.identity && file.identity !== english.identity) {
				throw new CheckerUsageError(`${file.file} (${file.identity}) is not a translation of ${against} (${english.identity})`);
			}
		}
		// Every rule the English draft breaks, not only its parse problems: a source that fails cannot vouch for its
		// translation, and a translation that faithfully carries its violation must not pass (review round 2, item 2).
		englishProblems = checkOne(english, { ...context, english: null, factTable }).problems;
	}

	// The table must be the one of the current English draft (integration round 2, F important 1): its revision is the
	// English draft's, read from --against, or from the draft itself when it is the English one. A translation
	// checked without --against has no English revision to compare with; its table's revision stands for it.
	if (factTable) {
		const englishRevision = english?.revision ?? parsed.find((file) => file.locale === sourceLocaleOf(file))?.revision;
		if (Number.isInteger(englishRevision) && factTable.revision !== englishRevision) {
			throw new CheckerUsageError(
				`--facts ${facts} is the table of revision ${factTable.revision}, but the English draft is revision ${englishRevision}: give the table of the current English draft`,
			);
		}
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

// A canonical decimal (shared contract §4.4): the pattern work package C's collection schema reads too
// (src/lib/values/fingerprint.ts), so a facts table the build accepts is one the checker accepts (integration seam k).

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
	// As the collection schema reads a validity table (src/lib/learn/schema.ts factsSchema): a revision from 1, always
	// there (shared contract §4.4, 2026-11-30: a table without one is a usage error), and criticalChangedInRevision from
	// 0 (no critical fact changed yet) up to the revision.
	if (table.revision === undefined) throw new CheckerUsageError(`${shown}: the fact table has no "revision"; give the validity table of the current English draft`);
	for (const [key, least] of [
		["revision", 1],
		["criticalChangedInRevision", 0],
	]) {
		if (table[key] !== undefined && !(Number.isInteger(table[key]) && table[key] >= least)) {
			throw new CheckerUsageError(`${shown}: "${key}" must be an integer from ${least}`);
		}
	}
	if (Number.isInteger(table.revision) && Number.isInteger(table.criticalChangedInRevision) && table.criticalChangedInRevision > table.revision) {
		throw new CheckerUsageError(`${shown}: "criticalChangedInRevision" is above "revision"`);
	}
	for (const [index, fact] of table.facts.entries()) {
		if (typeof fact?.critical !== "boolean") throw new CheckerUsageError(`${shown}: facts[${index}] has no boolean "critical"`);
		if (fact.anchors !== undefined && !(Array.isArray(fact.anchors) && fact.anchors.every((anchor) => typeof anchor === "string"))) {
			throw new CheckerUsageError(`${shown}: facts[${index}].anchors must be a list of anchors`);
		}
		if (
			fact.numbers !== undefined &&
			!(
				Array.isArray(fact.numbers) &&
				fact.numbers.every((number) => typeof number === "string" && CANONICAL_NUMBER_PATTERN.test(number)) &&
				new Set(fact.numbers).size === fact.numbers.length
			)
		) {
			throw new CheckerUsageError(`${shown}: facts[${index}].numbers must be a list of distinct canonical decimals such as "1000" and "0.045"`);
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

async function parseFile(type, file, text, context) {
	const base = { file, type, text, problems: [], locale: null, identity: null };
	const add = (line, rule, message) => base.problems.push({ line, rule, message });
	base.add = add;
	const fromName = localeOfFileName(file);
	if (type === "learn" || type === "glossary") return parseDraft(base, fromName, context);
	if (type === "market-qa") return parseQa(base, fromName, context);
	return parseUi(base, fromName);
}

/**
 * The language a draft's original is written in: `sourceLocale` in the front matter, English when it has none (operator
 * decision 2026-12-17: an article may be written in another language first). Q&A files and dictionaries are English
 * first. "The English draft" in the messages and comments below is the original, whatever its language.
 */
function sourceLocaleOf(file) {
	const declared = file.type === "learn" || file.type === "glossary" ? file.frontMatter?.sourceLocale : undefined;
	return isLocaleCode(declared) ? declared : "en";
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

const DRAFT_KEYS = ["id", "locale", "sourceLocale", "title", "description", "keyPoints", "revision", "translatedFrom", "rules", "claims", "answers", "related", "nativeReviewed"];
/** A term also has its other names (C's glossary schema), which its page prints and the term links match. */
const GLOSSARY_KEYS = [...DRAFT_KEYS, "aliases"];
/**
 * An article also has the day its hand-written numbers are from (`dataAsOf`, see checkDatedNumbers()) and the risk
 * sentence its page prints (`riskSentence`, C's src/lib/learn/risk-sentence.ts).
 */
const LEARN_KEYS = [...DRAFT_KEYS, "dataAsOf", "riskSentence"];
/** The front matter fields a reader sees on the page (the templates print them as text). */
const SHOWN_KEYS = ["title", "description", "keyPoints", "aliases"];

/** The page a draft is rendered on, for resolving its relative links as the browser does. */
function pageBase(type, locale, id) {
	const segment = locale && isLocaleCode(locale) ? getLocale(locale).segment : null;
	const prefix = segment ? `/${segment}` : "";
	const section = type === "glossary" ? "glossary" : type === "market-qa" ? "markets" : "learn";
	return `${SITE_ORIGIN}${prefix}/${section}/${id ?? "page"}/`;
}

async function parseDraft(base, fromName, context) {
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

	// The shown front matter values, parsed (escapes decoded), each at the line of its key. A key point is read as the
	// page shows it, without its ** bold markers, so "**No** KYC" meets the wording rules as "No KYC".
	base.strings = [];
	for (const key of SHOWN_KEYS) {
		const keyIndex = data && split.raw ? new RegExp(`^${key}:`, "m").exec(text)?.index : undefined;
		const line = keyIndex === undefined ? null : lineOf(text, keyIndex);
		for (const value of Array.isArray(fm[key]) ? fm[key] : [fm[key]]) {
			if (typeof value !== "string") continue;
			base.strings.push(key === "keyPoints" ? { text: keyPointText(value), raw: value, line } : { text: value, line });
		}
	}

	// The body, rendered as the website renders it (the text after the front matter, trimmed, with the front matter
	// and the file's URL, as Astro's glob loader renders it) and read as a browser shows it.
	const rawBody = split ? split.body : text;
	const leading = rawBody.length - rawBody.trimStart().length;
	const body = rawBody.trim();
	const bodyLine = (split?.bodyLine ?? 1) + (rawBody.slice(0, leading).match(/\n/g)?.length ?? 0);
	base.body = body;
	base.bodyLine = bodyLine;
	const rendered = await renderDraft(body, { frontmatter: data ?? {}, file: resolve(context.cwd, base.file), settings: context.ruleSet.markdown });
	base.html = rendered.html;
	for (const { html, line } of rendered.rawHtml) {
		const shown = html.length > 60 ? `${html.slice(0, 57)}...` : html;
		add(line === null ? null : bodyLine + line - 1, "structure", `raw HTML ${JSON.stringify(shown)}: a draft is Markdown only, without HTML tags or comments (content-format §6); write it in Markdown`);
	}
	// Read after work package C's own applyAnchors() (markdown.ts), the function the build calls: a `{#id}` the build
	// moves into a heading's id is gone, and any `{#…}` it leaves (`### Scope {#5%}`, `### Scope **{#500}**`) is text
	// the reader sees (integration round 2, F blocking 2).
	const anchored = applyAnchors(base.html);
	const fragment = await parseFragment(anchored);
	const model = readRendered(fragment, { body, bodyLine });
	base.model = model;
	base.attributeTokens = attributeTokens(fragment);
	base.pageBase = pageBase(base.type, base.locale, typeof fm.id === "string" ? fm.id : null);
	// Structure: work package C's own function on the rendered HTML (src/lib/learn/structure.ts), the one the build
	// fails with, and its answers check (integration round 1, decision 6).
	const structure = readRenderedStructure(base.html);
	for (const problem of structure.problems) add(null, "structure", problem);
	const answersToCheck = (Array.isArray(fm.answers) ? fm.answers : []).filter((answer) => typeof answer?.group === "string" && typeof answer?.anchor === "string");
	for (const problem of answerProblems(answersToCheck, structure)) add(null, "structure", problem);
	// Repeated ids of the final HTML, as the build looks for them (checkFinalIds(); integration round 2, C important 3):
	// a subheading's explicit or automatic id against every other and against the templates' ids.
	for (const problem of checkFinalIds(anchored, contentTemplateIds())) add(null, "structure", problem);
	// A link address holds no value token, written or percent-encoded (C important 2): C's own check.
	for (const problem of addressTokenProblems(base.html)) add(null, "values", problem);
	// Body images: C's own reading of the files under the website's public/ (src/lib/learn/images.ts). A missing or
	// unreadable image fails the build too; a flat or narrow one only warns there, and is a problem here, before
	// publication (content-format §6.1).
	const images = readBodyImages(base.html, [context.publicDir]);
	for (const problem of images.problems) add(imageLine(body, bodyLine, problem.src), "images", problem.message);
	for (const [src, size] of images.sizes) {
		for (const problem of imageQualityProblems(src, size)) add(imageLine(body, bodyLine, src), "images", problem);
	}

	// The sections take their anchors from the same reading: the n-th H2 of the DOM is the n-th of the structure.
	model.sections.forEach((section, index) => {
		if (index === 0) return;
		const anchor = structure.h2[index - 1]?.anchor ?? null;
		section.anchor = anchor ?? `#line-${section.heading?.line ?? bodyLine}`;
	});
	base.sections = model.sections.map((section, index) => ({
		anchor: section.anchor,
		line: section.heading?.line ?? bodyLine,
		prose: model.prose.text.slice(section.proseStart, section.proseEnd),
		all: model.all.text.slice(section.allStart, section.allEnd),
		proseStart: section.proseStart,
		links: model.links.filter((link) => link.section === index).map((link) => link.href),
	}));
	base.anchors = structure.anchors;
	base.claims = Array.isArray(fm.claims) ? fm.claims : [];
	base.rules = Array.isArray(fm.rules) ? fm.rules : [];
	base.revision = fm.revision;
	base.translatedFrom = fm.translatedFrom;
	base.answers = Array.isArray(fm.answers) ? fm.answers : [];
	base.prose = [...base.strings.map((entry) => entry.text), model.prose.text].join("\n");

	// id = directory name when the file sits in the website's content collection.
	const parts = resolve(context.cwd, base.file).split(sep);
	const collection = parts.lastIndexOf(prefix);
	if (typeof fm.id === "string" && collection > 0 && parts[collection - 1] === "content" && parts.length === collection + 3) {
		if (parts[collection + 1] !== fm.id) add(null, "front-matter", `id "${fm.id}" differs from its directory "${parts[collection + 1]}"`);
	}
	return base;
}

/** The file line of the first Markdown image in the body whose address is `src`, or null. */
function imageLine(body, bodyLine, src) {
	const index = body.indexOf(`](${src}`);
	return index < 0 ? null : bodyLine + (body.slice(0, index).match(/\n/g)?.length ?? 0);
}

/** Every value token in an attribute value of the rendered body, decoded as the parser decodes it. */
function attributeTokens(fragment) {
	const tokens = [];
	for (const element of fragment.querySelectorAll("*")) {
		for (const attribute of element.attributes) for (const match of attribute.value.matchAll(VALUE_TOKEN)) tokens.push(match[1]);
	}
	return tokens;
}

function validateDraftFrontMatter(base, fm, context) {
	const add = (message) => base.add(null, "front-matter", message);
	const keys = base.type === "glossary" ? GLOSSARY_KEYS : LEARN_KEYS;
	for (const key of Object.keys(fm)) if (!keys.includes(key)) add(`unknown field "${key}" (dates and the risk level are not front matter)`);
	if (base.type === "glossary" && fm.aliases !== undefined) {
		const aliases = fm.aliases;
		// C's own normalisation and repeat check (src/lib/learn/aliases.ts; integration round 2, C important 5).
		if (!Array.isArray(aliases) || aliases.some((alias) => typeof alias !== "string") || aliasProblems(aliases).length > 0) {
			add(`"aliases" must be a list of distinct non-empty names${Array.isArray(aliases) && aliases.every((alias) => typeof alias === "string") ? ` (${aliasProblems(aliases).join("; ")})` : ""}`);
		}
	}
	if (typeof fm.id !== "string" || !ANCHOR.test(fm.id)) add('"id" must be a slug of a-z, 0-9 and -');
	for (const key of ["title", "description"]) if (typeof fm[key] !== "string" || fm[key].trim() === "") add(`"${key}" must be non-empty text`);
	if (!Number.isInteger(fm.revision) || fm.revision < 1) add('"revision" must be an integer from 1');
	if (fm.sourceLocale !== undefined && !isLocaleCode(fm.sourceLocale)) add(`sourceLocale "${fm.sourceLocale}" is not a code of the locale table`);
	const source = sourceLocaleOf(base);
	if (base.locale === source && fm.translatedFrom !== undefined) {
		add(source === "en" ? 'an English draft has no "translatedFrom"' : `the ${source} original has no "translatedFrom"`);
	}
	if (base.locale !== source && base.locale && (!Number.isInteger(fm.translatedFrom) || fm.translatedFrom < 1)) {
		add(`a translation needs "translatedFrom": the ${source === "en" ? "English" : source} revision it was translated from`);
	}
	if (base.type === "learn" && fm.dataAsOf !== undefined && dayParts(fm.dataAsOf) === null) {
		add('"dataAsOf" must be a real day in quotes, "YYYY-MM-DD"');
	}
	// It picks the sentence the page prints, not the draft's risk level (checkOne() judges that from rules, tokens and
	// facts); the schema fails the build on any other value.
	if (base.type === "learn" && fm.riskSentence !== undefined && !isRiskSentence(fm.riskSentence)) {
		add(`"riskSentence" must be ${RISK_SENTENCES.map((value) => `"${value}"`).join(" or ")} (left out, the page prints the perpetuals sentence), not ${JSON.stringify(fm.riskSentence)}`);
	}
	const keyPoints = fm.keyPoints;
	if (keyPoints === undefined) {
		if (base.type === "learn") add('"keyPoints" must list 3 to 5 points');
	} else if (!Array.isArray(keyPoints) || keyPoints.length < 3 || keyPoints.length > 5 || keyPoints.some((point) => typeof point !== "string" || point.trim() === "")) {
		add('"keyPoints" must list 3 to 5 points');
	} else {
		// The build's own rule (src/lib/learn/key-points.ts, through the content schema): **bold** is the only markup.
		for (const point of keyPoints) {
			const problems = keyPointProblems(point);
			if (problems.length > 0) add(keyPointProblem(point, problems));
		}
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

/**
 * The ids the article and term templates write (work package C's template-ids.ts, from the .astro sources on disk, as
 * the build reads them through Vite): a body's final ids may not take one.
 */
let templateIdCache = null;
function contentTemplateIds() {
	if (templateIdCache === null) {
		const sources = new Map();
		const read = (directory) => {
			for (const entry of readdirSync(directory, { withFileTypes: true })) {
				const path = join(directory, entry.name);
				if (entry.isDirectory()) read(path);
				else if (entry.name.endsWith(".astro")) sources.set(relative(WEBSITE_ROOT, path).split(sep).join("/"), readFileSync(path, "utf8"));
			}
		};
		for (const directory of ["src/pages", "src/components", "src/layouts"]) read(resolve(WEBSITE_ROOT, directory));
		const result = templateIds(sources);
		if (result.problems.length > 0) throw new CheckerUsageError(`the article and term templates' ids cannot be read: ${result.problems.join("; ")}`);
		templateIdCache = result.ids;
	}
	return templateIdCache;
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
	base.pageBase = pageBase("market-qa", base.locale, null);
	// What the page shows: the parsed questions and answers, printed as text with their character references decoded
	// as a browser decodes them (C's splitTokens(), which work package D's Q&A template reads; integration round 2, C
	// important 4). `raw` is the string as written, where the value tokens are read.
	const literals = data ? jsonStringValues(text) : [];
	base.strings = literals.filter((entry) => entry.key === "q" || entry.key === "a").map((entry) => ({ ...entry, raw: entry.text, text: decodeHtml(entry.text) }));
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
		// What the build refuses beyond the schema (work package D's src/lib/markets/qa.ts, integration round 2, D
		// important 3), by D's own functions, so a draft the checker passes builds (merge of round 2): every id the Q&A
		// template derives from the anchors, and its block ids, once on the page; a question or an answer that shows no
		// text once C's unseen characters are taken out (U+200B, &#8203;, &nbsp;) is refused.
		const writers = new Map(QA_BLOCK_IDS.map((id) => [id, [{ what: "the Q&A block", line: null }]]));
		for (const item of base.items) {
			if (typeof item.anchor !== "string") continue;
			const ids = qaItemIds(item.anchor);
			for (const [id, what] of [[ids.section, `the section of ${item.anchor}`], [ids.title, `the heading of ${item.anchor}`]]) {
				writers.set(id, [...(writers.get(id) ?? []), { what, line: item.line }]);
			}
		}
		for (const [id, by] of writers) {
			if (by.length > 1) add(by.findLast((writer) => writer.line !== null)?.line ?? null, "structure", `id "${id}" would be written twice on the page (${by.map((writer) => writer.what).join(", ")})`);
		}
		for (const item of base.items) {
			for (const [key, field, line] of [["q", "question", item.questionLine], ["a", "answer", item.answerLine]]) {
				if (typeof item[key] === "string" && item[key].trim() !== "" && !hasVisibleText(item[key])) add(line, "structure", `the ${field} of ${item.anchor} has no visible text`);
			}
		}
	}
	// A question or an answer is plain text and holds no HTML (integration round 1, decision 1), by the one function
	// C's schema calls (rawHtmlIn(): an HTML node of the Markdown tree Sätteri parses, the judgment of an article's
	// body; integration round 3, C important 3), on the text as written; and, as the schema does, a value token
	// written with character references or escapes is refused.
	for (const entry of base.strings) {
		const tag = rawHtmlIn(entry.raw);
		if (tag !== null) add(entry.line, "structure", `raw HTML ${JSON.stringify(tag)} in a Q&A ${entry.key === "q" ? "question" : "answer"}: questions and answers are plain text, without HTML tags or comments`);
		for (const fragment of encodedTokens(entry.raw, true)) add(entry.line, "values", encodedTokenProblem(fragment));
	}
	for (const item of base.items) item.shown = { q: typeof item.q === "string" ? decodeHtml(item.q) : item.q, a: typeof item.a === "string" ? decodeHtml(item.a) : item.a };
	base.prose = base.items.flatMap((item) => [item.shown.q, item.shown.a].filter((part) => typeof part === "string")).join("\n");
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
 * The texts a reader sees, each with a function from an index in it to a file line: a draft's rendered prose (shown,
 * code included since integration round 3) and its shown front matter values; a Q&A file's questions and answers; a dictionary's values.
 */
function shownViews(file) {
	const strings = file.strings.map(({ text, line }) => ({ text, line: () => line }));
	if (!file.model) return strings;
	const { prose, sections } = file.model;
	return [{ text: prose.text, line: (index) => prose.lineAt(index), sections }, ...strings];
}

/**
 * The text the wording rules read: compatibility characters (full-width letters, ligatures) as NFKC reads them,
 * curly quotes as straight ones (smart punctuation turns ' into ’), and the
 * characters a browser draws as nothing dropped: every Default_Ignorable_Code_Point (soft hyphen, zero-width
 * characters, word joiner, combining grapheme joiner U+034F, variation selectors such as U+FE0F, …) and every format
 * character (\p{Cf}), so `N&shy;o KYC` and `N&#847;o KYC` read "No KYC" (integration round 1 gate; round 2, F blocking
 * 3). A draft is not refused for holding them (Hindi and Arabic write ZWJ and ZWNJ). `map[i]` is the index in the input
 * of the i-th character.
 */
function wordingView(text) {
	let out = "";
	const map = [];
	for (let index = 0; index < text.length; ) {
		const char = String.fromCodePoint(text.codePointAt(index));
		if (!FORMAT_CHAR.test(char)) {
			// A compatibility character as the one it stands for (integration round 2 gate: "Ｎｏ ＫＹＣ" reads "No KYC");
			// only where NFKC differs from NFC, so a canonical form a list writes (Devanagari nukta letters) is kept.
			const compatible = char.normalize("NFKC");
			const shown = compatible === char.normalize("NFC") ? char : compatible;
			const straight = shown.replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"');
			for (let k = 0; k < straight.length; k += 1) {
				out += straight[k];
				map.push(shown === char ? index + k : index);
			}
		}
		index += char.length;
	}
	return { text: out, at: (index) => map[index] ?? text.length };
}

/**
 * `(topic, view, wording, match)` → whether an article may keep a wording the site's own copy may not
 * (article-wording.mjs), read with the H2 section around it and the draft's title, description and key points.
 */
function articleWordingTest(file, ruleSet) {
	const front = file.strings.map((entry) => wordingView(entry.text).text).join("\n");
	const sections = new Map();
	const shown = (text) => {
		if (!sections.has(text)) sections.set(text, wordingView(text).text);
		return sections.get(text);
	};
	return (topic, view, wording, match) => {
		if (topic === null) return false;
		const section = view.sections?.findLast((entry) => entry.proseStart <= wording.at(match.index));
		return articleAllows(topic, {
			text: wording.text,
			start: match.index,
			end: match.index + match[0].length,
			locale: file.locale,
			section: section ? shown(view.text.slice(section.proseStart, section.proseEnd)) : wording.text,
			heading: section?.heading ? shown(section.heading.text ?? "") : "",
			front,
			brand: ruleSet.brandPattern,
		});
	};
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
	const views = shownViews(file);
	const wordingAllowed = context.articleWording ? articleWordingTest(file, ruleSet) : () => false;

	// Wording rules: the existing English rules on every file in every language, then the locale's own list.
	const list = file.locale && file.locale !== "en" ? ruleSet.localeLists.get(file.locale) : null;
	for (const view of views) {
		const wording = wordingView(view.text);
		const text = wording.text;
		const at = (match) => view.line(wording.at(match.index));
		for (const { pattern, reason } of ruleSet.forbiddenClaims) {
			for (const match of allMatches(pattern, text)) add(at(match), "withdrawn", `"${match[0]}": ${reason}`);
		}
		for (const entry of ruleSet.planRules) {
			const { rule, pattern, reason } = entry;
			for (const match of allMatches(pattern, text)) if (!wordingAllowed(englishTopic(entry), view, wording, match)) add(at(match), rule, `"${match[0]}": ${reason}`);
		}
		for (const match of allMatches(ruleSet.latency, text)) add(at(match), "latency", `"${match[0]}": no latency claims`);
		for (const sentence of hip3CrossMarginSentences(text)) {
			add(view.line(wording.at(text.indexOf(sentence))), "R5", `"${sentence.trim().slice(0, 120)}": ${ruleSet.hip3.reason}`);
		}
		for (const match of allMatches(ruleSet.brandPattern, text)) {
			add(at(match), "R11", `"${match[0]}": write the brand and domains as value tokens or {BRAND_NAME}, never as literals`);
		}
		for (const entry of list?.entries ?? []) {
			for (const match of allMatches(entry.regex, text)) if (!wordingAllowed(listTopic(entry.id), view, wording, match)) add(at(match), entry.rule, `"${match[0]}" (${entry.id}): ${entry.why}`);
		}
	}

	// Value tokens: well formed, closed and registered, wherever the rendered page has them (work package C replaces
	// them in all of the rendered HTML, code and hidden elements too).
	const tokens = [];
	const tokenViews = file.model
		? [{ text: file.model.all.text, line: (index) => file.model.all.lineAt(index) }, ...file.strings.map(({ text, line }) => ({ text, line: () => line }))]
		: file.strings.map(({ text, raw, line }) => ({ text: raw ?? text, line: () => line }));
	for (const view of tokenViews) {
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
	if (file.model) {
		// As work package C's build checks it (markdown.ts, checkRenderedHtml): the tokens of the rendered body are the
		// tokens written in plain text in the source. A token written with character references or backslash
		// escapes appears only once rendered; one in a comment or a link address disappears.
		const source = [...file.body.matchAll(VALUE_TOKEN)].map((match) => match[1]);
		const rendered = [...[...file.model.all.text.matchAll(VALUE_TOKEN)].map((match) => match[1]), ...file.attributeTokens];
		const { missing, extra } = multisetDiff(source, rendered);
		if (missing.length > 0 || extra.length > 0) {
			add(
				null,
				"values",
				`value tokens of the rendered body differ from the source's (only rendered: [${extra.join(", ")}], only in the source: [${missing.join(", ")}]); write tokens as {{value:<id>}} in plain text, not in comments, link addresses, escapes or character references`,
			);
		}
	}

	// Contract codes must be in the snapshot, read as shown (`xyz:**Q**` shows "xyz:Q").
	for (const view of views) {
		for (const match of allMatches(CONTRACT_CODE, view.text)) {
			if (!context.snapshot.coins.has(match[0])) add(view.line(match.index), "contracts", `${match[0]} is not in the market snapshot`);
		}
	}

	// Hard-coded numbers.
	const facts = factsFor(file, context);
	for (const problem of facts.problems) add(null, problem.rule, problem.message);
	if (file.type === "learn" || file.type === "glossary") checkDraftNumbers(file, context, facts.allowed, add);
	if (file.type === "market-qa") checkQaNumbers(file, context, add);

	// Writing system and residual English, on the text a reader sees.
	if (file.locale && isLocaleCode(file.locale)) {
		const prose = cleanProse(file.prose ?? "");
		for (const message of scriptProblems(file.locale, prose, ruleSet.thresholds)) add(null, "script", message);
		const residual = residualEnglishProblem(file.locale, withoutLatinNames(withoutExemptTerms(prose, context), ruleSet.exemptTerms), ruleSet.thresholds, ruleSet.englishFunctionWords, ruleSet.nativeFunctionWords, ruleSet.englishClosedClass);
		if (residual) add(null, "residual-english", residual);
	}

	// Translation against the English draft.
	if (context.english) compareWithEnglish(file, context.english, context.englishProblems ?? [], context, add);

	const riskyRules = file.rules.some((rule) => ruleSet.highRiskRules.includes(rule));
	// A token in an attribute (refused, values) still tells the risk the draft was written with (integration round 3).
	const riskyTokens = [...tokens, ...(file.attributeTokens ?? [])].some((id) => ruleSet.riskValuePrefixes.some((prefix) => id.startsWith(prefix)));
	// A draft whose front matter cannot be read is treated as high-risk: its rules are unknown.
	const unreadable = (file.type === "learn" || file.type === "glossary") && !file.parsedFrontMatter;
	const risk = file.type !== "ui" && (riskyRules || riskyTokens || facts.critical || unreadable) ? "high" : "normal";

	problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
	return { file: file.file, locale: file.locale, type: file.type, risk, riskBasis: facts.basis, problems };
}

function allMatches(pattern, text) {
	const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
	return [...text.matchAll(new RegExp(pattern.source, flags))];
}

/** Prose for the script checks: no tokens, placeholders, anchors, URLs or contract codes. */
export function cleanProse(text) {
	return text
		.replace(ANY_DOUBLE_BRACE, " ")
		.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, " ")
		.replace(/\{#[^}]*\}/g, " ")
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

// ---------------------------------------------------------------------------------------------------------------
// The fact table: risk, anchors and the worked examples' numbers

/**
 * What the fact table says about `file`: its risk basis, whether it has a critical fact, its problems ({ rule,
 * message }), and the numbers each section may write by hand: a worked example registered as a critical fact and
 * anchored to the section, by its `numbers` and nothing else (shared contract §4.4, 2026-11-30: `condition`, `value`
 * and every other field are not read).
 *
 * A stale translation (`translatedFrom` below the English revision: --against's, or the table's without it) is judged
 * by work package C's staleUnverifiableReasons() (src/lib/learn/stale.ts), the function the build suppresses it with:
 * a section anchor of it that the current English draft does not have (known only with --against), or a section a
 * critical fact with `numbers` anchors that it does not have, is `stale-unverifiable` (integration round 3, C important
 * 1 and F important 1). Other differences of a stale translation's sections are no problem (§4.2). Its numbers are
 * allowed only in its sections a critical fact anchors; elsewhere they are reported as `numbers`.
 */
function factsFor(file, context) {
	const table = context.factTable;
	const result = { basis: table ? "facts" : "no-facts", critical: false, problems: [], allowed: new Map() };
	if (!table) return result;
	const problem = (rule, message) => result.problems.push({ rule, message });
	if (table.key !== file.identity) problem("facts", `the fact table is for "${table.key}", not "${file.identity}"`);
	result.critical = table.facts.some((fact) => fact.critical);
	const anchors = file.anchors ?? [];
	const currentRevision = Number.isInteger(context.english?.revision) ? context.english.revision : table.revision;
	const stale = file.locale !== sourceLocaleOf(file) && Number.isInteger(file.translatedFrom) && Number.isInteger(currentRevision) && file.translatedFrom < currentRevision;
	if (stale) {
		const reasons = staleUnverifiableReasons({
			translatedFrom: file.translatedFrom,
			englishRevision: currentRevision,
			translationAnchors: anchors,
			englishAnchors: Array.isArray(context.english?.anchors) ? context.english.anchors : null,
			facts: table.facts,
		});
		if (reasons.length > 0) {
			problem(
				"stale-unverifiable",
				`this stale translation (translatedFrom ${file.translatedFrom}, English revision ${currentRevision}) cannot be checked against the current table (${reasons.join("; ")}), so it cannot stay online; translate it again`,
			);
		}
	}
	for (const fact of table.facts) {
		const missing = (fact.anchors ?? []).filter((anchor) => !anchors.includes(anchor));
		if (!stale) for (const anchor of missing) problem("facts", `fact ${fact.id ?? "?"} anchors #${anchor}, which is not an H2 anchor of the draft`);
		if (!fact.critical) continue;
		for (const anchor of (fact.anchors ?? []).filter((anchor) => !missing.includes(anchor))) {
			if (!result.allowed.has(anchor)) result.allowed.set(anchor, new Set());
			for (const number of fact.numbers ?? []) result.allowed.get(anchor).add(number);
		}
	}
	return result;
}

// ---------------------------------------------------------------------------------------------------------------
// Numbers

/** A character the wording and number rules drop (see wordingView()). */
const FORMAT_CHAR = /^[\p{Default_Ignorable_Code_Point}\p{Cf}]$/u;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The names with a digit that the number rules read as names, not numbers: NUMBER_NAMES of numbers.mjs (HIP-1, HIP-2,
 * HIP-3; changed in code review) and the full display name of every market of the registry (src/config/market-
 * registry.ts: `S&P 500`, `Korea 200`, `Japan 225`, `NIFTY 50`, and any local name), generated from it, never
 * written here (integration round 2, F important 5 and D important 1).
 */
export function numberNames() {
	const registered = MARKET_REGISTRY.flatMap((entry) => [entry.name, ...Object.values(entry.localNames ?? {})]).filter((name) => /\p{Nd}/u.test(name));
	return [...new Set([...NUMBER_NAMES, ...registered])].sort();
}

/**
 * A name of `names` as a whole: its spaces any white space, and on each side no Latin letter, digit or underscore. A
 * letter of a script written without spaces may touch it: 「这是HIP-3的市场」, 「HIP-3の市場」, 「HIP-3의 시장」
 * (integration round 2, F important 5).
 */
const NAME_EDGE = "[\\p{Nd}\\p{Script=Latin}_]";
const namePatterns = new Map();
function namePattern(names) {
	const key = names.join("\n");
	let pattern = namePatterns.get(key);
	if (pattern === undefined) {
		const alternatives = [...names].sort((a, b) => b.length - a.length).map((name) => escapeRegex(name).replace(/ +/g, "\\s+"));
		pattern = alternatives.length === 0 ? null : new RegExp(`(?<!${NAME_EDGE})(?:${alternatives.join("|")})(?!${NAME_EDGE})`, "giu");
		namePatterns.set(key, pattern);
	}
	return pattern;
}

/**
 * What may follow a name or a code that ends in a digit and makes that digit part of a number (shared contract §4.2,
 * 2026-11-30; integration round 3, F blocking 2 and D important 3): a decimal part (`.5`, `,5`, `٫5`, full-width
 * `．５`) or a per cent or per mille sign, after white space too (`%`, `％`, `٪`, `‰`, `﹪`), with any character a
 * browser draws as nothing in between. A digit cannot follow: the name and code patterns already refuse one.
 */
const NUMBER_START = new RegExp(NUMBER_PATTERN.source, "uy");
function numberContinues(digits, rest) {
	// The rest as the number rules read it (numberView(): nothing a browser draws as nothing, NFKC, ASCII digits), so a
	// grouping space (`S&P 500 000` with U+202F), a small full stop (`S&P 500﹒5`) or white space and an invisible
	// character before a per cent sign (`S&P 500&#160;&#x2060;%`) continue the number as the scan would read it
	// (integration round 3 check, F blocking 1 and D important 1).
	let view = "";
	// Up to 64 characters a browser draws, however many invisible ones are between them (round 3 re-check).
	for (const char of rest) {
		if (view.length >= 64) break;
		view += FORMAT_CHAR.test(char) ? "" : TRUE_MINUS.test(char) ? "−" : asciiDigits(char.normalize("NFKC"));
	}
	if (/^\s*[%‰٪]/u.test(view)) return true;
	const own = asciiDigits(digits.normalize("NFKC"));
	NUMBER_START.lastIndex = 0;
	const whole = NUMBER_START.exec(own + view);
	return whole !== null && whole[0].length > own.length;
}

/**
 * The spans of `text` (as the reader sees it) that are not numbers: a well-formed value token (the build fills it),
 * a contract code of the snapshot and a name of numberNames(), each found in the text as it is. Only a token
 * recognised as one is left out: `｛｛0.045%｝｝` and `{&#8203;{0.045%}&#8288;}` are text with a number (integration
 * round 2, F blocking 1). A name's or a code's exemption ends where the name ends: when a decimal part or a per cent
 * sign follows its last digits, those digits are read with what follows, as one number (`S&P 500%`, `s&p 500 %`,
 * `S&P 500.5`, `HIP-3.5`, `xyz:SP500.5`; integration round 3, F blocking 2 and D important 3).
 */
function exemptSpans(text, context) {
	const spans = [];
	const exempt = (match) => {
		const end = match.index + match[0].length;
		const digits = /\p{Nd}+$/u.exec(match[0]);
		spans.push([match.index, digits && numberContinues(digits[0], text.slice(end)) ? end - digits[0].length : end]);
	};
	for (const match of text.matchAll(VALUE_TOKEN)) spans.push([match.index, match.index + match[0].length]);
	for (const match of text.matchAll(CONTRACT_CODE)) if (context.snapshot.coins.has(match[0])) exempt(match);
	const names = namePattern(context.ruleSet.numberNames ?? []);
	if (names) for (const match of text.matchAll(names)) exempt(match);
	return spans;
}

/**
 * The text the number rules read, from a text a reader sees: the exempt spans (exemptSpans()) blanked, then NFKC,
 * digits of every script as ASCII and the characters a browser draws as nothing dropped (FORMAT_CHAR); `map[i]` is the
 * index in the input of the i-th character. A heading's `{#id}` the build moves is already out of the prose; a `{#…}`
 * anywhere else is text the reader sees, and its numbers are read (integration round 1, gate; round 2, F blocking 2).
 */
function numberView(text, context) {
	const exempt = new Uint8Array(text.length);
	for (const [from, to] of exemptSpans(text, context)) exempt.fill(1, from, to);
	let out = "";
	const map = [];
	for (let index = 0; index < text.length; ) {
		const char = String.fromCodePoint(text.codePointAt(index));
		// A true minus sign stays one (NFKC turns U+FE63 and U+FF0D into the ASCII hyphen; numbers.mjs TRUE_MINUS).
		const normal = exempt[index] ? " " : FORMAT_CHAR.test(char) ? "" : TRUE_MINUS.test(char) ? "−" : asciiDigits(char.normalize("NFKC"));
		for (let k = 0; k < normal.length; k += 1) {
			out += normal[k];
			map.push(index);
		}
		index += char.length;
	}
	return { text: out, map };
}

/**
 * Every number of a text a reader sees, minus the numbers `permitted` in this place and those of a sentence the
 * locale's allow list names; `report(index, written)` gets the index in `text`.
 */
function scanNumbers(text, locale, permitted, context, report) {
	const view = numberView(text, context);
	const allowed = (context.ruleSet.allowedSentences?.[locale] ?? []).map((entry) => new RegExp(`^\\s*(?:${entry.pattern})\\s*$`, "iu"));
	const free = allowed.length === 0 ? [] : sentencesOf(view.text).filter((sentence) => allowed.some((regex) => regex.test(sentence.text)));
	for (const { index, written } of numberMatches(view.text)) {
		if (free.some((sentence) => sentence.index <= index && index < sentence.index + sentence.text.length)) continue;
		if (permitted.has(decimalOf(written, locale))) continue;
		report(view.map[index] ?? 0, written);
	}
}

/**
 * The numbers of a dated article (front matter `dataAsOf`; operator decision 2026-12-17). An article about a coin is
 * about prices, supplies and dates, so it writes them by hand, on two conditions the reader can check: the body shows
 * the day they are from, and links at least one source off this site. A trading fee's rate is still a value token, so
 * this site's fees never go stale in an article; multiples and latencies have their own rules.
 */
function checkDatedNumbers(file, context, allowed, add) {
	const locale = file.locale ?? "en";
	const day = dayParts(file.frontMatter.dataAsOf);
	const shown = file.model.prose.text.split("\n").some((block) => showsDay(numberView(block, context).text, day, locale));
	if (!shown) add(null, "numbers", `"dataAsOf" is ${file.frontMatter.dataAsOf}, but the body does not show that day: tell the reader when the numbers are from`);
	const own = new URL(SITE_ORIGIN).origin;
	const sources = file.model.links.filter(({ href }) => {
		try {
			const url = new URL(browserHref(href), file.pageBase);
			return /^https?:$/.test(url.protocol) && url.origin !== own && !new RegExp(context.ruleSet.brandPattern.source, "i").test(url.hostname);
		} catch {
			return false;
		}
	});
	if (sources.length === 0) add(null, "numbers", 'an article with "dataAsOf" links the source of its numbers; the body has no link off this site');
	const rates = (text, permitted, line) => {
		const view = numberView(text, context);
		const places = new Map(view.map.map((index, at) => [index, at]).reverse());
		const shown = sentencesOf(view.text);
		// The view blanks value tokens, so the site's name is looked for in the text as written.
		const written = sentencesOf(text).map((entry) => ({
			...entry,
			aboutSite: /\{\{value:brand\./.test(entry.text) || new RegExp(context.ruleSet.brandPattern.source, "i").test(entry.text) || namesSite(entry.text, locale),
		}));
		const around = (sentences, index) => sentences.find((entry) => entry.index <= index && index < entry.index + entry.text.length);
		scanNumbers(text, locale, permitted, context, (index, number) => {
			const at = places.get(index) ?? 0;
			const options = { feeWords: context.ruleSet.feeWords, aboutSite: around(written, index)?.aboutSite ?? false };
			if (!isFeeRate(view.text, at, around(shown, at)?.text ?? "", options)) return;
			add(line(index), "numbers", `fee rate "${number}": a trading fee's rate is a {{value:fee.…}} token, also in an article with "dataAsOf"`);
		});
	};
	for (const { text, line } of file.strings) rates(text, new Set(), () => line);
	for (const section of file.sections ?? []) {
		rates(section.prose, (section.anchor && allowed.get(section.anchor)) || new Set(), (index) => file.model.prose.lineAt(section.proseStart + index));
	}
}

function checkDraftNumbers(file, context, allowed, add) {
	if (file.type === "learn" && file.model && dayParts(file.frontMatter?.dataAsOf) !== null) return checkDatedNumbers(file, context, allowed, add);
	const locale = file.locale ?? "en";
	const message = (written, where) =>
		`number "${written}" ${where}: every number a reader sees is a {{value:…}} token; only the numbers of a worked example registered as a critical fact anchored to this section may be written (a number spelled in words is not seen, see the README)`;
	for (const { text, line } of file.strings) {
		scanNumbers(text, locale, new Set(), context, (index, written) => add(line, "numbers", message(written, "in the front matter")));
	}
	for (const section of file.sections ?? []) {
		const where = section.anchor ? `in #${section.anchor}` : "in the lead";
		const permitted = (section.anchor && allowed.get(section.anchor)) || new Set();
		scanNumbers(section.prose, locale, permitted, context, (index, written) => add(file.model.prose.lineAt(section.proseStart + index), "numbers", message(written, where)));
	}
}

function checkQaNumbers(file, context, add) {
	const locale = file.locale ?? "en";
	for (const item of file.items ?? []) {
		for (const [key, line, part] of [["q", item.questionLine, "question"], ["a", item.answerLine, "answer"]]) {
			if (typeof item[key] !== "string") continue;
			const found = [];
			scanNumbers(item.shown[key], locale, new Set(), context, (index, written) => found.push(written));
			if (found.length > 0) add(line ?? null, "numbers", `the ${part} of ${item.anchor} writes the number ${found.join(", ")}; Q&A use value tokens or point at the page's data blocks`);
		}
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Translations

/** An href as the browser reads it (URL standard): C0 controls and spaces trimmed, tabs and line breaks removed. */
export const browserHref = (href) => (href ?? "").replace(/^[\u0000- ]+|[\u0000- ]+$/g, "").replace(/[\t\n\r]/g, "");

/**
 * A link as the browser resolves it on the page (`base`): a link inside the site as path, query and fragment, with
 * the page's own language directory removed except before a legal page (those exist in English only, so `/ja/risk/`
 * stays and differs from `/risk/`); a link off the site as its full URL; an address the browser cannot parse as written.
 */
export function normalizeLink(href, locale, base, legalPaths = LEGAL_PATHS) {
	const clean = browserHref(href);
	let url;
	try {
		url = new URL(clean, base);
	} catch {
		return clean;
	}
	if (url.origin !== SITE_ORIGIN) return url.href;
	const target = `${url.pathname}${url.search}${url.hash}`;
	const segment = locale && isLocaleCode(locale) ? getLocale(locale).segment : null;
	if (!segment || !url.pathname.startsWith(`/${segment}/`)) return target;
	const rest = target.slice(segment.length + 1);
	return legalPaths.includes(url.pathname.slice(segment.length + 1)) ? target : rest;
}

/** The links written in a plain-text string (a Q&A question or answer): URLs and site paths. */
function plainTextLinks(text) {
	const links = [];
	for (const match of text.matchAll(/(?:https?:\/\/|mailto:)[^\s<>()[\]"'`]+[^\s<>()[\]"'`.,;:!?]|(?<![\p{L}\p{N}:/.])\/(?:[A-Za-z0-9._~%-]+\/)*(?:[A-Za-z0-9._~%-]+\/?)?(?:[?#][^\s()[\]"'`]*[^\s()[\]"'`.,;:!?])?/gu)) {
		if (match[0] !== "/") links.push(match[0]);
	}
	return links;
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
	if (sourceLocaleOf(file) !== english.locale) {
		add(null, "front-matter", `the original is ${english.locale} (${english.file}): a translation of it has "sourceLocale: ${english.locale}" and "translatedFrom"`);
	}
	// Every language file of a page prints the same risk sentence, a stale translation too: the build fails otherwise
	// (src/lib/learn/pages.ts). Left out is "perpetuals".
	const risk = (draft) => (draft.type === "learn" ? [riskSentenceOf(draft.frontMatter ?? {})] : []);
	reportDiff(add, null, "riskSentence", "front matter", multisetDiff(risk(english), risk(file)));
	if (!Number.isInteger(english.revision) || !Number.isInteger(file.translatedFrom)) return;
	if (file.translatedFrom > english.revision) {
		add(null, "translation", `translatedFrom is ${file.translatedFrom} but the English draft is only revision ${english.revision}`);
		return;
	}
	// Shared contract §4.2: while a translation is stale (the English draft has a newer revision), its anchors and
	// tokens are not compared. Its own checks (wording, writing system, structure, numbers) still ran in checkOne.
	if (file.translatedFrom < english.revision) return;

	const locale = file.locale;
	// A dated article writes figures and dates as its language does: they are compared by value, not digit by digit.
	const dated = [english, file].every((draft) => draft.type === "learn" && dayParts(draft.frontMatter?.dataAsOf) !== null);
	const numbers = (text, of) => (dated ? figuresOf : numbersOf)(numberView(text, context).text, of);
	reportDiff(add, null, "rules", "front matter", multisetDiff(english.rules, file.rules));
	const asOf = (draft) => (draft.frontMatter?.dataAsOf === undefined ? [] : [draft.frontMatter.dataAsOf]);
	reportDiff(add, null, "dataAsOf", "front matter", multisetDiff(asOf(english), asOf(file)));
	reportDiff(add, null, "claims", "front matter", multisetDiff(english.claims, file.claims));
	if (file.type === "market-qa") {
		const englishAnchors = english.items.map((item) => `${item.anchor} ${item.group}`);
		const anchors = file.items.map((item) => `${item.anchor} ${item.group}`);
		if (englishAnchors.join("\n") !== anchors.join("\n")) {
			add(null, "translation", `items differ from the English Q&A: expected ${englishAnchors.join(", ")}; found ${anchors.join(", ")}`);
		}
		const links = (text, of, base) => plainTextLinks(text).map((link) => normalizeLink(link, of, base, context.ruleSet.legalPaths));
		for (const item of file.items) {
			const source = english.items.find((candidate) => candidate.anchor === item.anchor);
			if (!source) continue;
			reportDiff(add, item.answerLine, "value tokens", item.anchor, multisetDiff(tokensOf(`${source.q}\n${source.a}`), tokensOf(`${item.q}\n${item.a}`)));
			// The question and the answer each keep their numbers and links (review round 2, item 3).
			for (const [key, line, part] of [["q", item.questionLine, "question"], ["a", item.answerLine, "answer"]]) {
				const en = typeof source[key] === "string" ? source.shown[key] : "";
				const tr = typeof item[key] === "string" ? item.shown[key] : "";
				reportDiff(add, line, "numbers", `${item.anchor} ${part}`, multisetDiff(numbers(en, english.locale), numbers(tr, locale)));
				reportDiff(add, line, "links", `${item.anchor} ${part}`, multisetDiff(links(en, english.locale, english.pageBase), links(tr, locale, file.pageBase)));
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
	const links = (hrefs, of, base) => hrefs.map((href) => normalizeLink(href, of, base, context.ruleSet.legalPaths));
	const pairs = [{ where: "front matter", line: null, en: { all: fmText(english), prose: fmText(english), links: [] }, tr: { all: fmText(file), prose: fmText(file), links: [] } }];
	for (const section of file.sections) {
		const source = english.sections.find((candidate) => candidate.anchor === section.anchor);
		if (!source) continue;
		pairs.push({ where: section.anchor ? `#${section.anchor}` : "the lead", line: section.line, en: source, tr: section });
	}
	for (const { where, line, en, tr } of pairs) {
		reportDiff(add, line, "value tokens", where, multisetDiff(tokensOf(en.all), tokensOf(tr.all)));
		reportDiff(add, line, "numbers", where, multisetDiff(numbers(en.prose, english.locale), numbers(tr.prose, locale)));
		reportDiff(add, line, "links", where, multisetDiff(links(en.links, english.locale, english.pageBase), links(tr.links, locale, file.pageBase)));
	}
}


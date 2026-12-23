// Which risk sentence an article prints (2026-12-22, src/lib/learn/risk-sentence.ts): the optional front matter field
// `riskSentence` picks "spot" (price swings and the money put in, no leverage) or "perpetuals" (the default, today's
// sentence). The schema fails the build on any other value and on the field in a term; every file of a page picks the
// same one, a stale translation too; F's checker reports a bad value as front-matter and a translation, current or
// stale, that differs from its original. The built pages are checked in tests/built/learn-fixture-build.test.mjs
// (view.ts reads the dictionaries through Vite's import.meta.glob, so node cannot import it here).

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { localeFromFile } from "../src/i18n/locales.ts";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { DEFAULT_RISK_SENTENCE, isRiskSentence, RISK_SENTENCE_KEYS, RISK_SENTENCES, riskSentenceKey, riskSentenceOf } from "../src/lib/learn/risk-sentence.ts";
import { factsSchema, glossarySchema, learnSchema } from "../src/lib/learn/schema.ts";
import { dictionarySentenceProblems } from "./built/page-rules.mjs";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COMMON = resolve(WEBSITE_ROOT, "src/i18n/ui/common");
const RULES = loadRuleSet();
const WORK = mkdtempSync(join(tmpdir(), "learn-risk-sentence-"));
after(() => rmSync(WORK, { recursive: true, force: true }));

const ARTICLE = {
	id: "coin",
	locale: "en",
	title: "What a coin is",
	description: "A description.",
	keyPoints: ["One.", "Two.", "Three."],
	revision: 1,
	rules: [],
	claims: [],
	answers: [],
	related: [],
	nativeReviewed: false,
};

test("the two sentences and their dictionary keys; left out is the perpetuals sentence", () => {
	assert.deepEqual([...RISK_SENTENCES], ["perpetuals", "spot"]);
	assert.equal(DEFAULT_RISK_SENTENCE, "perpetuals");
	assert.deepEqual(RISK_SENTENCE_KEYS, { perpetuals: "risk.sentence", spot: "risk.spotSentence" });
	assert.equal(riskSentenceKey({}), "risk.sentence", "an article without the field");
	assert.equal(riskSentenceKey({ riskSentence: "perpetuals" }), "risk.sentence");
	assert.equal(riskSentenceKey({ riskSentence: "spot" }), "risk.spotSentence");
	assert.equal(riskSentenceOf(glossarySchema.parse({ ...ARTICLE, keyPoints: undefined })), "perpetuals", "a term");
	for (const value of ["spot", "perpetuals"]) assert.equal(isRiskSentence(value), true, value);
	for (const value of ["Spot", "margin", "", undefined, null, 1]) assert.equal(isRiskSentence(value), false, String(value));
});

test("the view prints the sentence riskSentenceKey picks from the page's own front matter", () => {
	const source = readFileSync(resolve(WEBSITE_ROOT, "src/lib/learn/view.ts"), "utf8");
	assert.match(source, /risk: commonText\(locale, riskSentenceKey\(document\.data\)\),/);
	assert.doesNotMatch(source, /commonText\(locale, "risk\.sentence"\)/, "no article falls back to the fixed key");
});

test("the learn schema accepts spot, perpetuals or no field and fails on anything else; a term has no such field", () => {
	assert.equal(learnSchema.parse(ARTICLE).riskSentence, undefined);
	assert.equal(learnSchema.parse({ ...ARTICLE, riskSentence: "perpetuals" }).riskSentence, "perpetuals");
	assert.equal(learnSchema.parse({ ...ARTICLE, riskSentence: "spot" }).riskSentence, "spot");
	for (const value of ["margin", "Spot", "", 1, null]) {
		const result = learnSchema.safeParse({ ...ARTICLE, riskSentence: value });
		assert.equal(result.success, false, String(value));
		assert.deepEqual(result.error.issues[0].path, ["riskSentence"]);
		assert.match(result.error.issues[0].message, /"perpetuals"\|"spot"/);
	}
	const term = glossarySchema.safeParse({ ...ARTICLE, keyPoints: undefined, riskSentence: "spot" });
	assert.equal(term.success, false, "terms always print the perpetuals sentence");
	assert.match(JSON.stringify(term.error.issues), /riskSentence/);
});

// --------------------------------------------------------------------------------------------------------------
// Every file of a page picks the same sentence (pages.ts, the build's provider)

const VALUES = { snapshot: { schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }] } };
const BODY = "Lead paragraph about the coin.\n\n## Basics {#basics}\n\nText.\n";

function entry(file, overrides) {
	const locale = file === "en" ? "en" : localeFromFile(file).code;
	const data = learnSchema.parse({ ...ARTICLE, locale, ...(locale === "en" ? {} : { translatedFrom: 1 }), ...overrides });
	return { id: `coin/${file}`, filePath: `src/content/learn/coin/${file}.md`, data, body: BODY };
}

function report(learn) {
	const facts = {
		id: "learn/coin",
		filePath: "src/content/facts/learn/coin.json",
		data: factsSchema.parse({ key: "learn/coin", revision: 1, criticalChangedInRevision: 1, facts: [{ id: "F1", critical: true, checkedOn: "2026-01-01", validUntil: "2099-12-31", anchors: [], dependsOn: [] }] }),
	};
	return buildContentReport({ learn, glossary: [], facts: [facts], pointers: [], values: VALUES, now: new Date("2026-12-01T12:00:00Z"), scope: "real", templateIds: TEMPLATE_IDS });
}

test("every file of a page prints the same sentence: a translation that picks another one fails the build", () => {
	assert.equal(report([entry("en", { riskSentence: "spot" }), entry("ja", { riskSentence: "spot" })]).pages.length, 2);
	assert.equal(report([entry("en", {}), entry("ja", { riskSentence: "perpetuals" })]).pages.length, 2, "left out is perpetuals");
	assert.throws(
		() => report([entry("en", { riskSentence: "spot" }), entry("ja", {}), entry("zh-hans", { riskSentence: "spot" })]),
		(error) =>
			error instanceof ContentError &&
			/src\/content\/learn\/coin\/ja\.md: riskSentence perpetuals differs from another learn\/coin file's; every file of a page prints the same risk sentence/.test(error.message) &&
			/src\/content\/learn\/coin\/en\.md: riskSentence spot differs/.test(error.message),
	);
});

test("a stale translation that picks another sentence fails the build too", () => {
	// A revision that turns a coin article into spot: the translations of the earlier revision still print the old
	// sentence until they are retranslated, and the page may not mix the two.
	assert.throws(
		() => report([entry("en", { revision: 2, riskSentence: "spot" }), entry("ja", { translatedFrom: 1 })]),
		(error) => error instanceof ContentError && /src\/content\/learn\/coin\/ja\.md: riskSentence perpetuals differs from another learn\/coin file's/.test(error.message),
	);
});

// --------------------------------------------------------------------------------------------------------------
// F's checker

const FILLER = {
	en: ["This page explains what a coin is.", "The reader gets a short answer first."],
	ja: ["この記事はコインとは何かを説明します。", "まず結論を読めます。"],
};

function draft(locale, fm = {}) {
	const [first, second] = FILLER[locale];
	const data = { ...ARTICLE, locale, title: first, description: second, keyPoints: [first, second, first], ...(locale === "en" ? {} : { translatedFrom: 1 }), ...fm };
	const lines = Object.entries(data).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
	return `---\n${lines.join("\n")}\n---\n\n${first}\n\n## ${second} {#part}\n\n${first}\n`;
}

async function check(type, files, against) {
	const directory = mkdtempSync(join(WORK, "draft-"));
	for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
	const names = Object.keys(files).filter((name) => name !== against);
	const result = await checkFiles({ type, files: names.map((name) => join(directory, name)), against: against && join(directory, against), ruleSet: RULES, cwd: directory });
	return result.files.flatMap((file) => file.problems);
}

test("checker: riskSentence is an article's field; spot and perpetuals pass, another value is a front-matter problem", async () => {
	for (const fm of [{}, { riskSentence: "spot" }, { riskSentence: "perpetuals" }]) {
		assert.deepEqual(await check("learn", { "en.md": draft("en", fm) }), [], JSON.stringify(fm));
	}
	for (const value of ["margin", "Spot", 1]) {
		const problems = await check("learn", { "en.md": draft("en", { riskSentence: value }) });
		assert.equal(problems.length, 1, JSON.stringify(problems));
		assert.equal(problems[0].rule, "front-matter");
		assert.match(problems[0].message, /^"riskSentence" must be "perpetuals" or "spot" \(left out, the page prints the perpetuals sentence\), not /);
	}
	const term = await check("glossary", { "en.md": draft("en", { keyPoints: undefined, riskSentence: "spot" }) });
	assert.ok(term.some((problem) => problem.rule === "front-matter" && /unknown field "riskSentence"/.test(problem.message)), JSON.stringify(term));
});

test("checker: a translation prints its original's sentence, current or stale; left out counts as perpetuals", async () => {
	const riskProblems = async (english, japanese) =>
		(await check("learn", { "en.md": draft("en", english), "ja.md": draft("ja", japanese) }, "en.md")).filter((problem) => /riskSentence/.test(problem.message));
	assert.deepEqual(await riskProblems({ riskSentence: "spot" }, { riskSentence: "spot" }), []);
	assert.deepEqual(await riskProblems({}, { riskSentence: "perpetuals" }), []);
	const differs = await riskProblems({ riskSentence: "spot" }, {});
	assert.deepEqual(
		differs.map((problem) => [problem.rule, problem.message]),
		[
			["translation", 'front matter: missing riskSentence "spot" of the English draft'],
			["translation", 'front matter: riskSentence "perpetuals" not in the English draft'],
		],
	);
	// A stale translation (translatedFrom 1 against revision 2) is compared too, as the build compares every file of a
	// page: its anchors and tokens wait for the retranslation, its risk sentence does not.
	const stale = (english, japanese) => riskProblems({ revision: 2, ...english }, { translatedFrom: 1, ...japanese });
	assert.deepEqual(await stale({ riskSentence: "spot" }, { riskSentence: "spot" }), []);
	assert.deepEqual(await stale({}, {}), []);
	assert.deepEqual(
		(await stale({ riskSentence: "spot" }, {})).map((problem) => [problem.rule, problem.message]),
		[
			["translation", 'front matter: missing riskSentence "spot" of the English draft'],
			["translation", 'front matter: riskSentence "perpetuals" not in the English draft'],
		],
	);
});

// --------------------------------------------------------------------------------------------------------------
// The sentences of the ten common dictionaries

/** The words of each language's perpetuals sentence that the spot sentence must not use: leverage, margin, perpetual. */
const PERPETUALS_WORDS = {
	en: /leverage|margin|perpetual/i,
	"zh-Hans": /杠杆|保证金|永续/,
	"zh-Hant": /槓桿|保證金|永續/,
	ja: /レバレッジ|証拠金|無期限/,
	ko: /레버리지|증거금|무기한/,
	es: /apalancamiento|margen|perpetuo/i,
	fr: /levier|marge|perpétuel/i,
	de: /hebel|margin|perpetual/i,
	ar: /الرافعة|هامش|الدائمة/,
	hi: /लीवरेज|मार्जिन|परपेचुअल/,
};

test("every common dictionary has a spot sentence in its own language that speaks of no leverage or margin", () => {
	const english = JSON.parse(readFileSync(join(COMMON, "en.json"), "utf8"));
	assert.equal(english["risk.spotSentence"], "Crypto prices are volatile; you can lose all of the money you put in.");
	assert.doesNotMatch(english["risk.spotSentence"], /invest/i, "R2: no 'invest'");
	const files = readdirSync(COMMON).filter((name) => name.endsWith(".json"));
	assert.equal(files.length, 10);
	for (const name of files) {
		const locale = localeFromFile(name.replace(/\.json$/, "")).code;
		const dictionary = JSON.parse(readFileSync(join(COMMON, name), "utf8"));
		const spot = dictionary["risk.spotSentence"];
		assert.equal(typeof spot, "string", name);
		assert.match(dictionary["risk.sentence"], PERPETUALS_WORDS[locale], `${name}: the pattern finds the perpetuals sentence's words`);
		assert.doesNotMatch(spot, PERPETUALS_WORDS[locale], `${name}: ${spot}`);
		assert.deepEqual(dictionarySentenceProblems(locale, { "risk.spotSentence": spot }, english), [], name);
	}
	const problems = dictionarySentenceProblems("ja", { "risk.spotSentence": english["risk.spotSentence"] }, english);
	assert.ok(problems.includes("risk.spotSentence: still the English text"), problems.join("; "));
});

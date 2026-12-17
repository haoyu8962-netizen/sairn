// Per-language forbidden-wording lists (work package F, deliverable 2; acceptance 2 and 3). The real lists go in
// scripts/content-rules/locales/<code>.json (drafted by Codex, checked by Claude, in place since 2026-11-29); the two
// small test lists are in tests/fixtures/content-rules/locales/. Every test here runs over both directories: every
// entry's positive examples match and negative ones do not, every entry planted into a clean draft is found and the
// draft passes again once it is removed.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { FORBIDDEN_CLAIMS, PLAN_RULES } from "../scripts/content-rules/english.mjs";
import {
	LIST_LOCALES,
	LIST_RULES,
	LOCALE_LISTS_DIR,
	LocaleListError,
	loadLocaleLists,
	readLocaleList,
	validateLocaleList,
} from "../scripts/content-rules/locale-lists.mjs";
import { getLocale } from "../src/i18n/locales.ts";
import { UI_NAMESPACES } from "../src/i18n/ui.ts";

const WEBSITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_LISTS = resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/locales");
const FIXTURE_DRAFTS = resolve(WEBSITE_ROOT, "tests/fixtures/check-content/normal");
const DIRECTORIES = [
	{ name: "real lists", directory: LOCALE_LISTS_DIR, lists: loadLocaleLists(LOCALE_LISTS_DIR) },
	{ name: "fixture lists", directory: FIXTURE_LISTS, lists: loadLocaleLists(FIXTURE_LISTS) },
];

const goodEntry = () => ({
	id: "ja.test",
	rule: "R5",
	pattern: "最大レバレッジ",
	flags: "u",
	positive: ["最大レバレッジで取引"],
	negative: ["レバレッジは市場ごと"],
	why: "leverage limits are per market",
});
const goodList = () => ({ locale: "ja", source: "test", entries: [goodEntry()] });

function tempDir(files = {}) {
	const directory = mkdtempSync(join(tmpdir(), "locale-lists-"));
	for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
	return directory;
}

// --------------------------------------------------------------------------------------------------------------
// Loader and format

test("the fixture lists load, and the real list directory holds only valid lists", async () => {
	assert.deepEqual([...DIRECTORIES[1].lists.keys()], ["ja", "zh-Hans"]);
	for (const { directory, lists } of DIRECTORIES) {
		for (const [code, list] of lists) {
			assert.equal(list.locale, code, directory);
			assert.ok(list.entries.length > 0);
		}
	}
	const names = readdirSync(LOCALE_LISTS_DIR).filter((name) => name.endsWith(".json"));
	assert.deepEqual(names.sort(), [...DIRECTORIES[0].lists.keys()].map((code) => `${code}.json`).sort());
});

test("a malformed list, an unknown key, a bad pattern or a wrong example is an error", async () => {
	assert.doesNotThrow(() => validateLocaleList(goodList()));
	const broken = {
		"not an object": () => [],
		"unknown root key": (list) => ({ ...list, extra: true }),
		"missing source": ({ source, ...list }) => list,
		"English locale": (list) => ({ ...list, locale: "en" }),
		"unknown locale": (list) => ({ ...list, locale: "pt" }),
		"empty entries": (list) => ({ ...list, entries: [] }),
		"unknown entry key": (list) => ({ ...list, entries: [{ ...goodEntry(), note: "x" }] }),
		"missing why": (list) => ({ ...list, entries: [{ ...goodEntry(), why: "" }] }),
		"unknown rule": (list) => ({ ...list, entries: [{ ...goodEntry(), rule: "R7" }] }),
		"bad id": (list) => ({ ...list, entries: [{ ...goodEntry(), id: "Bad Id" }] }),
		"duplicate id": (list) => ({ ...list, entries: [goodEntry(), goodEntry()] }),
		"pattern does not compile": (list) => ({ ...list, entries: [{ ...goodEntry(), pattern: "最大(レバレッジ" }] }),
		"stateful flag": (list) => ({ ...list, entries: [{ ...goodEntry(), flags: "gu" }] }),
		"repeated flag": (list) => ({ ...list, entries: [{ ...goodEntry(), flags: "uu" }] }),
		"no positive example": (list) => ({ ...list, entries: [{ ...goodEntry(), positive: [] }] }),
		"no negative example": (list) => ({ ...list, entries: [{ ...goodEntry(), negative: [""] }] }),
		"positive example misses": (list) => ({ ...list, entries: [{ ...goodEntry(), positive: ["レバレッジ"] }] }),
		"negative example matches": (list) => ({ ...list, entries: [{ ...goodEntry(), negative: ["最大レバレッジ"] }] }),
	};
	for (const [name, change] of Object.entries(broken)) {
		assert.throws(() => validateLocaleList(change(goodList())), LocaleListError, name);
	}
	assert.throws(() => validateLocaleList(goodList(), { expectedLocale: "ko" }), /file is for ko/);
});

test("a missing list, invalid JSON or a stray file name is an error", async () => {
	const empty = tempDir();
	assert.throws(() => readLocaleList(join(empty, "ja.json"), "ja"), /no forbidden-wording list for ja/);
	assert.throws(() => loadLocaleLists(tempDir({ "ja.json": "{ not json" })), /not valid JSON/);
	assert.throws(() => loadLocaleLists(tempDir({ "jp.json": JSON.stringify(goodList()) })), /not a list file name/);
	assert.throws(() => loadLocaleLists(tempDir({ "ko.json": JSON.stringify(goodList()) })), /file is for ko/);
	assert.deepEqual([...loadLocaleLists(tempDir({ "README.md": "notes" })).keys()], [], "non-JSON files are ignored");
	assert.throws(() => loadRuleSet({ localesDir: tempDir({ "ja.json": "[]" }) }), /not a JSON object/);
});

// --------------------------------------------------------------------------------------------------------------
// Acceptance 2: every entry's examples

test("every entry of every list matches its positive examples and none of its negative ones", async () => {
	let entries = 0;
	for (const { name, lists } of DIRECTORIES) {
		for (const list of lists.values()) {
			for (const entry of list.entries) {
				entries += 1;
				const regex = new RegExp(entry.pattern, entry.flags);
				for (const text of entry.positive) assert.ok(regex.test(text), `${name} ${entry.id}: positive ${JSON.stringify(text)}`);
				for (const text of entry.negative) assert.ok(!regex.test(text), `${name} ${entry.id}: negative ${JSON.stringify(text)}`);
				assert.ok(LIST_RULES.includes(entry.rule), entry.id);
			}
		}
	}
	assert.ok(entries >= 3, "the fixture lists alone have three entries");
});

test("each real list covers every rule the lists stand for, and every translated dictionary has its list", async () => {
	for (const list of DIRECTORIES[0].lists.values()) {
		const covered = new Set(list.entries.map((entry) => entry.rule));
		assert.deepEqual(LIST_RULES.filter((rule) => !covered.has(rule)), [], `${list.locale} has no entry for these rules`);
	}
	const dictionaryLocales = new Set();
	for (const namespace of UI_NAMESPACES) {
		for (const name of readdirSync(resolve(WEBSITE_ROOT, "src/i18n/ui", namespace))) {
			const code = LIST_LOCALES.find((locale) => `${getLocale(locale).file}.json` === name);
			if (code) dictionaryLocales.add(code);
		}
	}
	for (const code of dictionaryLocales) {
		assert.ok(DIRECTORIES[0].lists.has(code), `src/i18n/ui has ${code} dictionaries but scripts/content-rules/locales/${code}.json is missing`);
	}
});

// --------------------------------------------------------------------------------------------------------------
// Lists apply by page language

test("a list applies to its own locale only", async () => {
	const ruleSet = loadRuleSet({ localesDir: FIXTURE_LISTS });
	const directory = tempDir({
		"ja.json": JSON.stringify({ a: "最大レバレッジで取引できます。投资于这家公司のことです。" }),
		"zh-hans.json": JSON.stringify({ a: "你可以投资于这家公司。最大レバレッジ。" }),
	});
	const result = (await checkFiles({ type: "ui", files: ["ja.json", "zh-hans.json"].map((file) => join(directory, file)), ruleSet, cwd: directory }));
	const ruleProblems = (index) =>
		result.files[index].problems.filter((problem) => problem.rule !== "script" && problem.rule !== "residual-english").map((problem) => problem.message);
	assert.deepEqual(ruleProblems(0).map((message) => /\((.+?)\)/.exec(message)[1]), ["ja.fixture.max-leverage"]);
	assert.deepEqual(ruleProblems(1).map((message) => /\((.+?)\)/.exec(message)[1]), ["zh-hans.fixture.invest-in"]);
});

// --------------------------------------------------------------------------------------------------------------
// Acceptance 3: mutation, per language and per rule

// The wording rules a list entry or an English rule reports; a clean draft built from negative examples is judged on
// these only, since a negative example may well carry a number or a feature word.
const WORDING_RULES = [...LIST_RULES, "R11"];

/** A clean draft for a locale, written from its list's negative examples, so every language with a list has one. */
function cleanDraft(list) {
	const sentences = list.entries.flatMap((entry) => entry.negative);
	return [
		"---",
		"id: fixture-mutation",
		`locale: ${list.locale}`,
		`title: ${JSON.stringify(sentences[0])}`,
		`description: ${JSON.stringify(sentences.join(" "))}`,
		"keyPoints:",
		...[0, 1, 2].map((index) => `  - ${JSON.stringify(sentences[index % sentences.length])}`),
		"revision: 1",
		"translatedFrom: 1",
		"rules: [R1]",
		"claims: []",
		"answers: []",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
		sentences.join("\n\n"),
		"",
		`## ${sentences[0]} {#section}`,
		"",
		"MARKER",
		"",
	].join("\n");
}

// The lists are held to their whole strength here, without what an article may keep (article-wording.test.mjs).
async function checkText(text, locale, ruleSet) {
	const directory = tempDir({ [`${getLocale(locale).file}.md`]: text });
	return (await checkFiles({ type: "learn", files: [join(directory, `${getLocale(locale).file}.md`)], ruleSet, cwd: directory, articleWording: false })).files[0].problems;
}

test("every entry of every list, planted into a clean draft of its language, is found; removed, the draft passes", async () => {
	for (const { name, directory, lists } of DIRECTORIES) {
		if (lists.size === 0) continue;
		const ruleSet = loadRuleSet({ localesDir: directory });
		for (const list of lists.values()) {
			const clean = cleanDraft(list);
			const ruleProblems = (problems) => problems.filter((problem) => WORDING_RULES.includes(problem.rule));
			assert.deepEqual(ruleProblems((await checkText(clean.replace("MARKER", ""), list.locale, ruleSet))), [], `${name} ${list.locale}: clean draft`);
			for (const entry of list.entries) {
				for (const sentence of entry.positive) {
					const problems = (await checkText(clean.replace("MARKER", sentence), list.locale, ruleSet));
					assert.ok(
						problems.some((problem) => problem.rule === entry.rule && problem.message.includes(`(${entry.id})`)),
						`${name} ${entry.id}: ${JSON.stringify(sentence)} was not found`,
					);
				}
			}
		}
	}
});

test("the hand-written Japanese and Chinese drafts pass, fail with a planted wording, and pass again", async () => {
	const ruleSet = loadRuleSet({ localesDir: FIXTURE_LISTS });
	for (const [file, locale] of [
		["ja.md", "ja"],
		["zh-hans.md", "zh-Hans"],
	]) {
		const clean = (await checkFiles({ type: "learn", files: [join(FIXTURE_DRAFTS, file)], ruleSet, cwd: WEBSITE_ROOT }));
		assert.equal(clean.ok, true, JSON.stringify(clean.files[0].problems));
		const text = (insert) =>
			`${readFileSync(join(FIXTURE_DRAFTS, file), "utf8").replace(/(\n## [^\n]+\{#how-funding-works\}\n\n)/, `$1${insert}`)}`;
		for (const entry of ruleSet.localeLists.get(locale).entries) {
			const planted = (await checkText(text(`${entry.positive[0]}\n\n`), locale, ruleSet));
			assert.ok(planted.some((problem) => problem.rule === entry.rule), `${entry.id} in ${file}`);
		}
		assert.deepEqual((await checkText(text(""), locale, ruleSet)), [], `${file} without the planted sentence`);
	}
});

// One violating sentence per English rule, in rule order. Every rule must have one (the counts are pinned).
const ENGLISH_EXAMPLES = {
	forbidden: [
		"The terminal is open source.",
		"The code ships under the MIT licence.",
		"You can fork the interface.",
		"You can self-host it.",
		"Download it and run it yourself.",
		"It lives in a public repo.",
		"The code is public.",
		"Read the client to verify it.",
		"Trade at 40x leverage.",
		"The builder fee is charged on every order.",
		"Leverage runs from 1-50 on most markets.",
		"Deposit from 19+ chains.",
		"Deposits route through LiFi.",
		"There are no accounts to create.",
		"There is no backend at all.",
		"Your data goes nowhere on our side.",
	],
	plan: [
		["R2", "These contracts are not securities."],
		["R2", "Invest in the company through its perpetual."],
		["R2", "Here you own the upside."],
		["R2", "Buy Tesla stock around the clock."],
		["R3", "The market cap of the company."],
		["R5", "Trade with max leverage."],
		["R5", "Pick a leverage multiplier."],
		["R5", "Every market shares the same margin."],
		["R9", "Trades are signed with your keys."],
		["R9", "Every order is signed locally."],
		["R12", "Trade with No KYC."],
		["R12", "Use a VPN to trade."],
		["R12", "Connect MetaMask to start."],
		["R12", "Charts by TradingView."],
		["R12", "The terminal is live on mainnet."],
		["R12", "Enjoy guaranteed returns."],
		["R12", "Vaults pay an APY."],
		["R12", "It is faster than the official app."],
	],
	latency: "Orders reach the exchange in 12 ms.",
	hip3: "HIP-3 markets use cross margin.",
};

test("every English rule, planted into the English draft, is found; removed, the draft passes", async () => {
	assert.equal(ENGLISH_EXAMPLES.forbidden.length, FORBIDDEN_CLAIMS.length, "one example per retired claim");
	assert.equal(ENGLISH_EXAMPLES.plan.length, PLAN_RULES.length, "one example per plan rule");
	const ruleSet = loadRuleSet({ localesDir: FIXTURE_LISTS });
	const clean = readFileSync(join(FIXTURE_DRAFTS, "en.md"), "utf8");
	const plant = (sentence) => clean.replace(/(\n## [^\n]+\{#how-funding-works\}\n\n)/, `$1${sentence}\n\n`);
	const found = async (sentence, rule, message) => {
		const problems = (await checkText(plant(sentence), "en", ruleSet));
		assert.ok(problems.some((problem) => problem.rule === rule && (!message || problem.message.includes(message))), `${rule}: ${sentence}\n${JSON.stringify(problems)}`);
	};
	for (const [index, { pattern, reason }] of FORBIDDEN_CLAIMS.entries()) {
		const sentence = ENGLISH_EXAMPLES.forbidden[index];
		assert.match(sentence, pattern, `example ${index} fits its pattern`);
		await found(sentence, "withdrawn", reason);
	}
	for (const [index, { rule, pattern, reason }] of PLAN_RULES.entries()) {
		const [exampleRule, sentence] = ENGLISH_EXAMPLES.plan[index];
		assert.equal(exampleRule, rule);
		assert.match(sentence, pattern, `example ${index} fits its pattern`);
		await found(sentence, rule, reason);
	}
	await found(ENGLISH_EXAMPLES.latency, "latency");
	await found(ENGLISH_EXAMPLES.hip3, "R5", "isolated margin only");
	assert.deepEqual((await checkText(plant(""), "en", ruleSet)), [], "the English draft passes without the planted sentence");
});

// --------------------------------------------------------------------------------------------------------------
// Pinned entries and the review's sentences (review round 1, item 10). Both files live outside the lists, so a
// deleted or renumbered entry, or a changed rule, fails here instead of taking its own examples away with it.

const SNAPSHOT = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/locale-list-snapshot.json"), "utf8"));
const REVIEW_CASES = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/review-cases.json"), "utf8"));
const REAL = DIRECTORIES[0].lists;

test("every real list keeps exactly its pinned entry ids and rules", async () => {
	assert.deepEqual(Object.keys(SNAPSHOT.lists).sort(), [...REAL.keys()].sort());
	for (const [locale, pinned] of Object.entries(SNAPSHOT.lists)) {
		assert.deepEqual(
			REAL.get(locale).entries.map(({ id, rule }) => ({ id, rule })),
			pinned.map(({ id, rule }) => ({ id, rule })),
			`${locale}: entries differ from tests/fixtures/content-rules/locale-list-snapshot.json`,
		);
	}
});

test("every pinned example, planted into a clean draft of its language, is found by its pinned entry", async () => {
	const ruleSet = loadRuleSet();
	for (const [locale, pinned] of Object.entries(SNAPSHOT.lists)) {
		const clean = cleanDraft(REAL.get(locale));
		for (const { id, rule, example } of pinned) {
			const problems = (await checkText(clean.replace("MARKER", example), locale, ruleSet));
			assert.ok(problems.some((problem) => problem.rule === rule && problem.message.includes(`(${id})`)), `${id}: ${JSON.stringify(example)} was not found`);
		}
	}
});

test("the review's violating sentences are found by the entry they belong to; ordinary sentences pass", async () => {
	const ruleSet = loadRuleSet();
	assert.equal(REVIEW_CASES.found.length, 20, "round 1's 18 sentences, the full-name VPN one and round 2's 本人確認の手続きは必要ありません");
	for (const { locale, id, text } of REVIEW_CASES.found) {
		const problems = (await checkText(cleanDraft(REAL.get(locale)).replace("MARKER", text), locale, ruleSet));
		assert.ok(problems.some((problem) => problem.message.includes(`(${id})`)), `${id}: ${JSON.stringify(text)} was not found`);
	}
	for (const { locale, text } of REVIEW_CASES.passes) {
		const problems = (await checkText(cleanDraft(REAL.get(locale)).replace("MARKER", text), locale, ruleSet)).filter((problem) => WORDING_RULES.includes(problem.rule));
		assert.deepEqual(problems, [], `${locale}: ${JSON.stringify(text)}`);
	}
});

test("no list exempts a sentence because it carries a prohibition word (R12, decided 2026-11-29)", async () => {
	for (const list of REAL.values()) {
		for (const entry of list.entries) {
			assert.ok(!/\(\?<!\(\?:[^)]*(?:禁止|prohib|interdi|verboten|يحظر|निषिद्ध|금지)/.test(entry.pattern), `${entry.id} still has a prohibition guard`);
		}
	}
});

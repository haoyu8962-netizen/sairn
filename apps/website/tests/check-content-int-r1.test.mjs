// The Codex review of the integration branch (feat/site-wave2-integration at 482a45a5, 2026-11-29), work package F's
// part: every input of the review, run on the checker as the coordination session decided to change it
// (integration round 1): no raw HTML in a draft (1), every number reported (2), a stale translation's numbers only
// where the current table can vouch for them (3), structure read off the rendered DOM by work package C's own
// function (6), a term's aliases (7). Each test names the review item it closes. Only the public interface is used
// (checkFiles, loadRuleSet), so this file runs unchanged on 482a45a5 to show which items failed there.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const RULES = loadRuleSet();
const NORMAL_EN = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
const QA_EN = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));

function tempDir(files) {
	const directory = mkdtempSync(join(tmpdir(), "check-content-int-r1-"));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(dirname(join(directory, name)), { recursive: true });
		writeFileSync(join(directory, name), typeof text === "string" ? text : JSON.stringify(text, null, "\t"));
	}
	return directory;
}

async function run(files, { type = "learn", against, facts, valueIds = [] } = {}) {
	const directory = tempDir(files);
	const names = Object.keys(files).filter((name) => !name.startsWith("_"));
	const result = await checkFiles({
		type,
		files: names.map((name) => join(directory, name)),
		ruleSet: RULES,
		cwd: directory,
		valueIds,
		...(against ? { against: join(directory, against) } : {}),
		...(facts ? { facts: join(directory, facts) } : {}),
	});
	return result.files.map((file) => file.problems);
}

const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
const rules = (problems) => [...new Set(problems.map((problem) => problem.rule))].sort();
const isRawHtml = (problem) => problem.rule === "structure" && problem.message.startsWith("raw HTML ");
const numbers = (problems) => byRule(problems, "numbers").map((problem) => /"(.+?)"/.exec(problem.message)?.[1]);
/** The valid English draft with `text` added at the end of its last section. */
const withEnding = (text) => `${NORMAL_EN.trimEnd()}\n\n${text}\n`;
const endingProblems = async (text) => (await run({ "en.md": withEnding(text) }))[0];

// ---------------------------------------------------------------------------------------------------------------
// Blocking 1: what the browser shows

test("F blocking 1: a hidden block in the middle of a word and an inline style are raw HTML, and No KYC is still read", async () => {
	assert.deepEqual(await endingProblems("Text."), [], "the valid draft passes");
	const split = await endingProblems("<div>N<div hidden>annotation</div>o KYC</div>");
	assert.ok(split.some(isRawHtml), JSON.stringify(split));
	assert.ok(byRule(split, "R12").some((problem) => /"No KYC"/.test(problem.message)), `innerText reads "No KYC": ${JSON.stringify(split)}`);
	const styled = await endingProblems('<p style="display:none">No KYC</p>');
	assert.ok(styled.some(isRawHtml), JSON.stringify(styled));
	assert.equal(byRule(styled, "R12").length, 1, "a style attribute hides nothing: the CSP blocks inline styles");
});

// ---------------------------------------------------------------------------------------------------------------
// Blocking 2: every number

test("F blocking 2: units, spaces and wordings no longer let a number through", async () => {
	for (const [text, expected] of [
		["The fee is 0.045 percent.", ["0.045"]],
		["Settlement takes 6 months.", ["6"]],
		["- Contracts.\n  - 3 standard contracts", ["3"]],
		["Minimum collateral is ₹ 500 or 20 euros.", ["500", "20"]],
		["The rate is 0.045&nbsp;&nbsp;&percnt;.", ["0.045"]],
		["Reading time: 8 minutes of settlement delay.", ["8"]],
	]) {
		assert.deepEqual(numbers(await endingProblems(text)), expected, text);
	}
	const chinese = readFileSync(join(FIXTURES, "normal/zh-hans.md"), "utf8");
	const [zh] = await run({ "zh-hans.md": `${chinese.trimEnd()}\n\n本文介绍了10张合约的最低下单量。\n` });
	assert.deepEqual(numbers(zh), ["10"], "a content count is a number too");
	const across = await endingProblems("<p>Read this in</p><p>2 minutes is the funding interval.</p>");
	assert.ok(across.some(isRawHtml));
	assert.deepEqual(numbers(across), ["2"], "no allow list can be stretched across paragraphs");
});

// ---------------------------------------------------------------------------------------------------------------
// Blocking 3: one reading of a number for every check

test("F blocking 3: .045 is 0.045 everywhere; a number added to a current translation is reported", async () => {
	const qa = structuredClone(QA_EN);
	qa.items[0].a = "Its taker fee is .045 of a percent of the order.";
	const ja = { ...structuredClone(QA_EN), locale: "ja", translatedFrom: 1 };
	ja.items[0] = { ...ja.items[0], q: "TSM の無期限先物とは", a: "テイカー手数料は注文額の .05 パーセントです。" };
	ja.items[1] = { ...ja.items[1], q: "TSM の価格はどこから来るのか", a: "参照価格はデプロイヤーが公開しています。このページからその仕様にリンクしています。" };
	const [qaProblems] = await run({ "_en.json": qa, "ja.json": ja }, { type: "market-qa", against: "_en.json" });
	const translation = byRule(qaProblems, "translation").map((problem) => problem.message);
	assert.ok(translation.includes('qa-what-is-tsm answer: missing numbers "0.045" of the English draft'), translation.join("\n"));
	assert.ok(translation.includes('qa-what-is-tsm answer: numbers "0.05" not in the English draft'), translation.join("\n"));

	const english = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
	const chinese = readFileSync(join(FIXTURES, "normal/zh-hans.md"), "utf8");
	const [added] = await run({ "_en.md": english, "zh-hans.md": `${chinese.trimEnd()}\n\n补充：共成交123笔。\n` }, { against: "_en.md" });
	assert.ok(byRule(added, "translation").some((problem) => /numbers "123" not in the English draft/.test(problem.message)), JSON.stringify(added));

	const body = (text) => NORMAL_EN.replace("Read [the risk disclosure](/risk/) before you trade.", `Read [the risk disclosure](/risk/) before you trade. ${text}`);
	const table = { key: "learn/fixture-what-is-a-perpetual", revision: 2, criticalChangedInRevision: 1, facts: [{ id: "F1", critical: true, anchors: ["how-funding-works"], numbers: ["45"] }] };
	const [dotted] = await run({ "en.md": body("Assume a fee of .045%."), "_facts.json": table }, { facts: "_facts.json" });
	assert.deepEqual(numbers(dotted), [".045"], ".045 is 0.045, not the 45 the table lists");
	const [listed] = await run({ "en.md": body("Assume a fee of 45%."), "_facts.json": table }, { facts: "_facts.json" });
	assert.deepEqual(numbers(listed), [], "45 itself is the table's number");
});

// ---------------------------------------------------------------------------------------------------------------
// Blocking 4: a stale translation (decision 3)

const STALE_EN = [
	"---",
	"id: fixture-stale",
	"locale: en",
	"title: A stale translation test",
	"description: A draft whose worked example moved to a renamed section.",
	"keyPoints:",
	"  - One point.",
	"  - Another point.",
	"  - A third point.",
	"revision: 3",
	"rules: [R1]",
	"claims: []",
	"answers: []",
	"related: []",
	"nativeReviewed: false",
	"---",
	"",
	"The lead paragraph answers the question and names the subject.",
	"",
	"## Worked example {#new}",
	"",
	"Assume $1000 at a 0.045% fee.",
	"",
	"## Other section {#other}",
	"",
	"Plain text.",
	"",
].join("\n");
const STALE_TABLE = { key: "learn/fixture-stale", revision: 3, criticalChangedInRevision: 2, facts: [{ id: "F1", critical: true, anchors: ["new"], numbers: ["1000", "0.045"] }] };
const staleJa = (sections) =>
	[
		"---",
		"id: fixture-stale",
		"locale: ja",
		"title: 古い翻訳のテストです",
		"description: 計算例が名前の変わった節に移った原稿です。",
		"keyPoints:",
		"  - ひとつめの要点です。",
		"  - ふたつめの要点です。",
		"  - みっつめの要点です。",
		"revision: 1",
		"translatedFrom: 2",
		"rules: [R1]",
		"claims: []",
		"answers: []",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
		"この導入の段落は質問に答え、主題を示します。",
		"",
		...sections,
	].join("\n");

test("F blocking 4: a renamed fact anchor makes a stale translation unverifiable, and opens no other section", async () => {
	const japanese = staleJa(["## 計算例 {#old}", "", "$1000 と 0.045% の手数料を仮定します。", "", "## 無関係な節 {#unrelated}", "", "実際の手数料は 0.045% です。", "", "## 別の節 {#other}", "", "手数料は 0.045% です。", ""]);
	for (const against of [true, false]) {
		const [problems] = await run({ "_en.md": STALE_EN, "_facts.json": STALE_TABLE, "ja.md": japanese }, { facts: "_facts.json", ...(against ? { against: "_en.md" } : {}) });
		const label = against ? "with --against" : "without --against";
		assert.equal(byRule(problems, "stale-unverifiable").length, 1, `${label}: ${JSON.stringify(problems)}`);
		const where = byRule(problems, "numbers").map((problem) => /in #([a-z-]+)/.exec(problem.message)?.[1]);
		assert.deepEqual([...new Set(where)].sort(), ["old", "other", "unrelated"], `${label}: no section the table does not anchor may hold numbers`);
	}
	// The translation with the current anchor may stay online, and only the anchored section holds the numbers.
	const current = staleJa(["## 計算例 {#new}", "", "$1000 と 0.045% の手数料を仮定します。", "", "## 別の節 {#other}", "", "本文です。", ""]);
	assert.deepEqual((await run({ "_en.md": STALE_EN, "_facts.json": STALE_TABLE, "ja.md": current }, { facts: "_facts.json", against: "_en.md" }))[0], []);
});

// ---------------------------------------------------------------------------------------------------------------
// Important 1: one copy of the Markdown settings, part of rulesVersion

test("F important 1: changing a Markdown switch changes rulesVersion and what the checker reads", async () => {
	const { MARKDOWN_SETTINGS } = await import("../markdown-options.mjs");
	const plain = { ...MARKDOWN_SETTINGS, features: { ...MARKDOWN_SETTINGS.features, gfm: false } };
	const ruleSet = loadRuleSet({ markdown: plain });
	assert.notEqual(ruleSet.version, RULES.version);
	const table = withEnding("| Parameter | Value |\n|---|---|\n| Interval | No KYC |");
	const directory = tempDir({ "en.md": table });
	const withGfm = await checkFiles({ type: "learn", files: [join(directory, "en.md")], ruleSet: RULES, cwd: directory, valueIds: [] });
	const withoutGfm = await checkFiles({ type: "learn", files: [join(directory, "en.md")], ruleSet, cwd: directory, valueIds: [] });
	assert.equal(byRule(withGfm.files[0].problems, "R12").length, 1);
	assert.equal(byRule(withoutGfm.files[0].problems, "R12").length, 1, "the same wording, read from a paragraph instead of a table");
	assert.notEqual(withGfm.rulesVersion, withoutGfm.rulesVersion);
});

// ---------------------------------------------------------------------------------------------------------------
// Important 2, second half: English sentences of six words in Spanish, French and German

test("F important 2: a Spanish, French or German word that English writes too is no evidence of the language", async () => {
	const sentences = { es: "No margin remains after severe losses.", fr: "Trading on margin magnifies potential losses.", de: "Trading in volatile markets magnifies losses." };
	const front = {
		es: ["Un borrador de prueba sobre contratos perpetuos", "Una breve descripción del borrador de prueba.", "El párrafo inicial responde a la pregunta y nombra el tema."],
		fr: ["Un brouillon de test sur les contrats perpétuels", "Une courte description du brouillon de test.", "Le paragraphe d’introduction répond à la question et nomme le sujet."],
		de: ["Ein Testentwurf über Perpetual-Kontrakte", "Eine kurze Beschreibung des Testentwurfs.", "Der einleitende Absatz beantwortet die Frage und nennt das Thema."],
	};
	for (const [locale, sentence] of Object.entries(sentences)) {
		const [title, description, lead] = front[locale];
		const source = NORMAL_EN.replace("locale: en", `locale: ${locale}`)
			.replace(/^title: .*$/m, `title: ${title}`)
			.replace(/^description: .*$/m, `description: ${description}`)
			.replace("revision: 2", "revision: 1\ntranslatedFrom: 2")
			.replace(/^keyPoints:\n(?: {2}- .*\n)+/m, `keyPoints:\n  - ${lead}\n  - ${lead}\n  - ${lead}\n`)
			.replace(/\n---\n[\s\S]*$/, `\n---\n\n${lead}\n\n## Uno {#what-is-a-perpetual}\n\n${lead}\n\n## Dos {#how-funding-works}\n\n${lead} ${sentence}\n`);
		const [problems] = await run({ [`${locale}.md`]: source });
		assert.deepEqual(rules(problems), ["residual-english"], `${locale}: ${JSON.stringify(problems)}`);
		const [clean] = await run({ [`${locale}.md`]: source.replace(` ${sentence}`, "") });
		assert.deepEqual(clean, [], `${locale}: the draft without the English sentence passes`);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// Important 4: the frozen English rule (owner decision)

test("F important 4: NIFTY 50 XYZ still hits the frozen English rule \\b50\\s*[×x]; the rule is unchanged and the case goes to the owner", async () => {
	const problems = await endingProblems("The NIFTY 50 XYZ market follows the index.");
	assert.ok(byRule(problems, "withdrawn").some((problem) => /"50 X"/.test(problem.message)), JSON.stringify(problems));
});

// ---------------------------------------------------------------------------------------------------------------
// Minor 1 and 2

test("F minor 1: a reading time is a number in every language; a version is a number, not a date", async () => {
	const cases = {
		"zh-hans.md": ["normal/zh-hans.md", "阅读约需 2 分钟。"],
		"ja.md": ["normal/ja.md", "読了まで約2分かかります。"],
	};
	for (const [name, [fixture, sentence]] of Object.entries(cases)) {
		const [problems] = await run({ [name]: `${readFileSync(join(FIXTURES, fixture), "utf8").trimEnd()}\n\n${sentence}\n` });
		assert.deepEqual(numbers(problems), ["2"], sentence);
	}
	assert.deepEqual(numbers(await endingProblems("Compare releases 1.2.34 and 1.2.3.")), ["1.2.34", "1.2.3"]);
	const [chineseWithout] = await run({ "zh-hans.md": `${readFileSync(join(FIXTURES, "normal/zh-hans.md"), "utf8").trimEnd()}\n\n永续合约没有到期日，资金费率按小时结算。\n` });
	assert.deepEqual(numbers(chineseWithout), [], "a sentence without digits passes");
});

test("F minor 2: a heading written with character references and escaped brackets are judged by what they render to; a body that opens with HTML fails as C fails it", async () => {
	const body = (text) => NORMAL_EN.replace("## How funding works {#how-funding-works}", text);
	assert.deepEqual((await run({ "en.md": body("## &#82;&#105;&#115;&#107; {#how-funding-works}") }))[0], [], "an H2 written with character references");
	assert.deepEqual(await endingProblems("See \\[A\\]\\[B\\] as notation."), [], "escaped brackets are text");
	const opensWithDiv = NORMAL_EN.replace("answers:\n  - group: perpetual.what_is\n    anchor: what-is-a-perpetual", "answers: []").replace("A perpetual contract is a derivative", "<div>A perpetual contract is a derivative").replace("in the account.", "in the account.</div>");
	const [problems] = await run({ "en.md": opensWithDiv });
	assert.ok(problems.some(isRawHtml), JSON.stringify(problems));
	assert.ok(byRule(problems, "structure").some((problem) => /does not start with a paragraph/.test(problem.message)), JSON.stringify(problems));
});

// ---------------------------------------------------------------------------------------------------------------
// Work package C's review, the checker's side (important 3, 4 and 7; minor 2)

const GUIDE = join(WEBSITE_ROOT, "tests/fixtures/content/learn/fixture-c-guide/en.md");
const TERM = join(WEBSITE_ROOT, "tests/fixtures/content/glossary/fixture-c-term/en.md");
const GUIDE_TOKENS = ["brand.name", "fee.taker.base", "markets.volume-24h", "fee.maker.base", "snapshot.fetched-at"];

test("C important 3: the checker refuses what the build refuses, by the same structure function", async () => {
	const guide = readFileSync(GUIDE, "utf8");
	const cases = {
		"an H2 in a <section>": [guide.replace("## Added in a later revision {#added-later}", "<section>\n\n## Other {#other}\n\n</section>\n\n## Added in a later revision {#added-later}"), (problems) => problems.some(isRawHtml)],
		"an anchor inside emphasis": [guide.replace("## Added in a later revision {#added-later}", "## Heading **{#formatted}**"), (problems) => byRule(problems, "structure").some((problem) => /an H2 without an anchor \("Heading \{#formatted\}"\)/.test(problem.message))],
		"a soft hyphen as the first paragraph": [guide.replace(/\n---\n\n[^\n]+\n/, "\n---\n\n&shy;\n"), (problems) => byRule(problems, "structure").some((problem) => /first paragraph has no visible text/.test(problem.message))],
		"an answer whose section is hidden": [guide.replace(/(## [^\n]*\{#what-the-rate-is\}\n\n)[^\n]+/, "$1<div hidden>Hidden.</div>"), (problems) => problems.some(isRawHtml)],
		"a token spelled in a comment": [guide.replace("## Added in a later revision", "<!-- &#123;&#123;value:fee.taker.base&#125;&#125; -->\n\n## Added in a later revision"), (problems) => problems.some(isRawHtml)],
	};
	for (const [name, [source, refused]] of Object.entries(cases)) {
		assert.notEqual(source, guide, `${name}: the input changed the fixture`);
		const [problems] = await run({ "learn/fixture-c-guide/en.md": source }, { valueIds: GUIDE_TOKENS });
		assert.ok(refused(problems), `${name}: ${JSON.stringify(problems)}`);
	}
});

test("C important 4 and minor 2: a token in an HTML attribute and a <textarea> are raw HTML", async () => {
	for (const text of ['<a href="/blog/?q={{value:brand.name}}">Example</a>', "<textarea>mark price</textarea> The mark price decides the margin."]) {
		const problems = await endingProblems(text);
		assert.ok(problems.some(isRawHtml), `${text}: ${JSON.stringify(problems)}`);
	}
});

test("C important 1 and 2: the inputs that hid text or doubled an id are raw HTML", async () => {
	for (const text of [
		'<span id="{{value:snapshot.fetched-at}}">a</span> <span id="Nov 28&comma; 2026">b</span>',
		'<div style="display:none!important;display:block">Funding settles hourly.</div>',
		"<ul><li hidden>Hidden<li>Funding settles hourly.</ul>",
	]) {
		const problems = await endingProblems(text);
		assert.ok(problems.some(isRawHtml), `${text}: ${JSON.stringify(problems)}`);
	}
});

test("C important 7: a term's aliases are a field the checker knows, and their text is checked as shown", async () => {
	const term = readFileSync(TERM, "utf8");
	assert.match(term, /^aliases: /m, "the fixture term has aliases");
	const [ok] = await run({ "glossary/fixture-c-term/en.md": term }, { type: "glossary", valueIds: GUIDE_TOKENS });
	assert.deepEqual(byRule(ok, "front-matter"), [], JSON.stringify(ok));
	const [banned] = await run({ "glossary/fixture-c-term/en.md": term.replace(/^aliases: \[/m, "aliases: [No KYC price, ") }, { type: "glossary", valueIds: GUIDE_TOKENS });
	assert.equal(byRule(banned, "R12").length, 1, "an alias is text the reader sees");
	const [counted] = await run({ "glossary/fixture-c-term/en.md": term.replace(/^aliases: \[/m, "aliases: [price 2, ") }, { type: "glossary", valueIds: GUIDE_TOKENS });
	assert.deepEqual(numbers(counted), ["2"]);
	const [learn] = await run({ "en.md": NORMAL_EN.replace("nativeReviewed: false", "nativeReviewed: false\naliases: [x]") });
	assert.ok(byRule(learn, "front-matter").some((problem) => /unknown field "aliases"/.test(problem.message)), "an article has no aliases");
});

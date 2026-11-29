// The content checker reads the rendered body (work package F, third round, 2026-11-29): every input of the last
// Codex review of round 2 (range 53a62b6b..e42a00ff), run on the new implementation. Each test names the item it
// closes. The rendering itself, compared with a direct call of Astro's processor, is in check-content-render.test.mjs.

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

function tempDir(files) {
	const directory = mkdtempSync(join(tmpdir(), "check-content-r3-"));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(dirname(join(directory, name)), { recursive: true });
		writeFileSync(join(directory, name), text);
	}
	return directory;
}

// Clean front matter for each language, so that only the body decides.
const FRONT = {
	en: { title: "A test draft about perpetual contracts", description: "A short description of the test draft.", points: ["The first point.", "The second point.", "The third point."], lead: "The lead paragraph answers the question in two sentences. It names the subject." },
	ja: { title: "永続契約についてのテスト原稿です", description: "検査のためのテスト用の短い説明文です。", points: ["ひとつめの要点です。", "ふたつめの要点です。", "みっつめの要点です。"], lead: "この段落は質問に答えるテスト用の導入です。" },
	"zh-Hans": { title: "关于永续合约的测试稿件", description: "用于检查器的简短说明。", points: ["第一个要点。", "第二个要点。", "第三个要点。"], lead: "这是回答问题的导语段落，介绍永续合约。" },
	fr: { title: "Un brouillon de test sur les contrats perpétuels", description: "Une courte description du brouillon de test.", points: ["Le premier point.", "Le deuxième point.", "Le troisième point."], lead: "Le paragraphe d’introduction répond à la question et nomme le sujet." },
	es: { title: "Un borrador de prueba sobre contratos perpetuos", description: "Una breve descripción del borrador de prueba.", points: ["El primer punto.", "El segundo punto.", "El tercer punto."], lead: "El párrafo inicial responde a la pregunta y nombra el tema." },
	de: { title: "Ein Testentwurf über Perpetual-Kontrakte", description: "Eine kurze Beschreibung des Testentwurfs.", points: ["Der erste Punkt.", "Der zweite Punkt.", "Der dritte Punkt."], lead: "Der einleitende Absatz beantwortet die Frage und nennt das Thema." },
};

function draft({ locale = "en", revision = 1, translatedFrom, answers = "[]", id = "fixture-test", body }) {
	const front = FRONT[locale];
	return [
		"---",
		`id: ${id}`,
		`locale: ${locale}`,
		`title: ${front.title}`,
		`description: ${front.description}`,
		"keyPoints:",
		...front.points.map((point) => `  - ${point}`),
		`revision: ${revision}`,
		...(locale === "en" ? [] : [`translatedFrom: ${translatedFrom ?? revision}`]),
		"rules: [R1]",
		"claims: []",
		`answers: ${answers}`,
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
		body,
	].join("\n");
}

/** A draft whose first section holds `text`. */
const inSection = (text, locale = "en") => draft({ locale, body: `${FRONT[locale].lead}\n\n## First section {#first-section}\n\n${text}\n` });

async function run(files, options = {}) {
	const directory = tempDir(files);
	const names = Object.keys(files).filter((name) => !name.startsWith("_"));
	const result = await checkFiles({ type: options.type ?? "learn", files: names.map((name) => join(directory, name)), ruleSet: RULES, cwd: directory, valueIds: options.valueIds ?? [], ...(options.against ? { against: join(directory, options.against) } : {}), ...(options.facts ? { facts: join(directory, options.facts) } : {}) });
	return result.files.map((file) => file.problems);
}
const one = async (text, locale = "en", options = {}) => (await run({ [`${locale.toLowerCase()}.md`]: inSection(text, locale) }, options))[0];
const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
const written = (problems) => byRule(problems, "numbers").map((problem) => /"(.+?)"/.exec(problem.message)[1]);

// --------------------------------------------------------------------------------------------------------------
// Blocking 1: market parameters are refused by default, wherever the context sits

test("a hard-coded market parameter is reported with its context anywhere or nowhere (blocking 1)", async () => {
	const lead = draft({ body: "The funding interval is fixed. It is 8 hours.\n\n## First section {#first-section}\n\nText.\n" });
	assert.deepEqual(written((await run({ "en.md": lead }))[0]), ["8 hours"], "the context one sentence earlier, in the lead");
	assert.deepEqual(written(await one("- Funding interval.\n  - 8 hours")), ["8 hours"], "the context in the list item above");
	assert.deepEqual(written(await one("| Parameter | Value |\n|---|---|\n| Funding interval. | 8 hours |")), ["8 hours"], "the context in the next table cell");
	assert.deepEqual(written(await one("It is 8 hours.")), ["8 hours"], "no context at all");
	assert.deepEqual(written(await one("最小下单量为 10 张。", "zh-Hans")), ["10 张"], "a size in 张 without 合约");
	assert.deepEqual(written(await one("The settlement date for xyz:TSM is 2027-03-31.")), ["2027-03-31"], "a date");
	assert.deepEqual(written(await one("Les paiements sont périodiques. Ils sont espacés de 8 heures.", "fr")), ["8 heures"], "French, the context one sentence earlier");
	assert.deepEqual(written(await one("The taker fee is 0.045&percnt;.")), ["0.045%"], "a rate written with a character reference, as the renderer decodes it");
});

test("dates in the forms readers write them are reported", async () => {
	assert.deepEqual(written(await one("Settles on 2027/03/31, 31/03/2027, March 31, 2027 or 31 March 2027.")), ["2027/03/31", "31/03/2027", "March 31, 2027", "31 March 2027"]);
	assert.deepEqual(written(await one("満期は 2027年3月31日 です。", "ja")), ["2027年3月31日"]);
	assert.deepEqual(written(await one("Echéance le 31 mars 2027.", "fr")), ["31 mars 2027"]);
	assert.deepEqual(written(await one("HIP-3 launched in 2025 with version 1.2.3 of the spec. Step 2 may take a while.")), [], "a year alone, a version, HIP-3 and the verb may are no dates");
	assert.deepEqual(written(await one("It settles on 31 May 2027, or on May 31.")), ["31 May 2027", "May 31"]);
	assert.deepEqual(written(await one("这是平台上线 3 周年的纪念。", "zh-Hans")), [], "周年 is an anniversary, not a duration");
});

test("only the benign wordings of the locale's list let a duration or a size through (blocking 1, review item 6)", async () => {
	const funding = draft({ body: `${FRONT.en.lead}\n\n## Funding interval {#first-section}\n\nRead this in 2 minutes.\n` });
	assert.deepEqual(written((await run({ "en.md": funding }))[0]), [], "a reading time is benign, also in a section about funding");
	assert.deepEqual(written(await one("Read an update every 2 minutes.")), ["2 minutes"], "a frequency is not a reading time");
	assert.deepEqual(written(await one("<p>Funding interval.</p><p>Read this in 2 minutes.</p>")), [], "two paragraphs stay two sentences (important 3)");
	assert.deepEqual(written(await one("This article compares 10 contracts. The minimum is 10 contracts.")), ["10 contracts"], "only the content count is benign");
	for (const locale of Object.keys(RULES.benignNumbers)) {
		for (const entry of RULES.benignNumbers[locale]) assert.ok(entry.why && entry.why.length > 20, `${entry.id} says why`);
	}
	assert.deepEqual(Object.keys(RULES.benignNumbers).sort(), ["ar", "de", "en", "es", "fr", "hi", "ja", "ko", "zh-Hans", "zh-Hant"]);
});

test("numbers split by markup or invisible characters are still read (round 2 table, item 1)", async () => {
	assert.deepEqual(written(await one("The settlement cycle lasts 8&#8203;hours. Minimum order: 12 <em>contracts</em>.")), ["8hours", "12 contracts"]);
});

// --------------------------------------------------------------------------------------------------------------
// Blocking 2: numbers compared in canonical form

test("--against compares numbers in each language's canonical form: 1.234 is not 1,234 in Japanese (blocking 2)", async () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].q = "Does 1.234 work?";
	const ja = (q) => ({
		...qa,
		locale: "ja",
		translatedFrom: 1,
		items: [
			{ ...qa.items[0], q, a: "デプロイヤーが定める参照価格に連動する無期限先物です。株式ではなく、所有権も与えません。" },
			{ ...qa.items[1], q: "TSM の価格はどこから来るのか", a: "参照価格はデプロイヤーが公開しています。このページからその仕様にリンクしています。" },
		],
	});
	const [changed] = await run({ "_en.json": JSON.stringify(qa), "ja.json": JSON.stringify(ja("1,234 はどういう仕組みですか？")) }, { type: "market-qa", against: "_en.json" });
	assert.deepEqual(byRule(changed, "translation").map((problem) => problem.message).sort(), [
		'qa-what-is-tsm question: missing numbers "1.234" of the English draft',
		'qa-what-is-tsm question: numbers "1234" not in the English draft',
	]);
	const [same] = await run({ "_en.json": JSON.stringify(qa), "ja.json": JSON.stringify(ja("1.234 はどういう仕組みですか？")) }, { type: "market-qa", against: "_en.json" });
	assert.deepEqual(same, []);
	// German writes the decimal comma: 1,5 there is 1.5 in English and 1.000 is a thousand, so English 1,000 copied
	// into German as 1,000 is the number one.
	const english = draft({ body: `${FRONT.en.lead}\n\n## First section {#first-section}\n\nA ratio of 1.5 over 1,000 trades.\n` });
	const german = (text) => draft({ locale: "de", body: `${FRONT.de.lead}\n\n## Erster Abschnitt {#first-section}\n\n${text}\n` });
	const [faithful] = await run({ "_en.md": english, "de.md": german("Ein Verhältnis von 1,5 über 1.000 Trades.") }, { against: "_en.md" });
	assert.deepEqual(faithful, []);
	const [copied] = await run({ "_en.md": english, "de.md": german("Ein Verhältnis von 1,5 über 1,000 Trades.") }, { against: "_en.md" });
	assert.ok(byRule(copied, "translation").some((problem) => /missing numbers "1000"/.test(problem.message)), JSON.stringify(copied));
});

// --------------------------------------------------------------------------------------------------------------
// Blocking 3 and important 2: code blocks and headings as Astro renders them

test("an unclosed fence in a list item ends with the list item: No KYC after it is prose (blocking 3)", async () => {
	const problems = await one("Text.\n\n- Example.\n\n  ```\n  sample code\n\nNo KYC");
	assert.deepEqual(byRule(problems, "R12").map((problem) => problem.line), [29]);
});

test("a fence right after a list marker is code; headings in list items and raw HTML headings are reported (important 2)", async () => {
	assert.deepEqual(await one("- ```\n  No KYC\n  ```"), [], "the fenced No KYC is code");
	for (const [text, depth] of [["- # Nested title", 1], ["- ## Nested title", 2]]) {
		const problems = byRule(await one(text), "structure");
		assert.deepEqual(problems.map((problem) => problem.message), [`a heading (<h${depth}> "Nested title") inside a list item; write ## Title {#anchor} at the top level, outside lists`], text);
	}
	const raw = byRule(await one('<h1\n id="bad">Heading</h1>'), "structure");
	assert.deepEqual(raw.map((problem) => [problem.line, problem.message.slice(0, 40)]), [[23, "the body has a raw HTML <h1>; write head"]]);
	assert.deepEqual(byRule(await one("Text after a paragraph:\n    No KYC"), "R12").length, 1, "four spaces right after a paragraph continue it");
});

// --------------------------------------------------------------------------------------------------------------
// Important 3 and 4: only what a reader sees is read; links as the renderer resolves them

test("code, link addresses and attribute values are not prose; a multi-line link definition resolves (important 3, 4)", async () => {
	assert.deepEqual(await one("The example `rate = 0.125%` is code."), []);
	assert.deepEqual(await one("See [the notes]( /risk/12% ) first."), []);
	assert.deepEqual(await one('<span title="x > 12%">Illustration</span>'), []);
	assert.deepEqual(await one("See [the notes][r].\n\n[r]:\n  /risk/"), [], "Astro links it to /risk/");
	const broken = byRule(await one("See [the notes][missing]."), "structure");
	assert.deepEqual(broken.map((problem) => problem.message), ['the reference link "[the notes][missing]" has no definition [missing]: in the draft']);
});

test("text a browser does not show is not read; visibility can be set back on a child, as in CSS", async () => {
	assert.deepEqual(written(await one('Shown. <span hidden>8 hours</span> <span style="display:none">9 hours</span> <span style="opacity: 0 !important">10 hours</span>')), []);
	assert.deepEqual(written(await one('<div style="visibility:hidden">Hidden <span style="visibility: visible">8 hours</span> here.</div>')), ["8 hours"]);
	assert.deepEqual(written(await one("<details><summary>The 8 hours summary</summary>\n\nIt is 9 hours.\n\n</details>")), ["8 hours"], "a closed <details> shows its summary only");
	assert.deepEqual(written(await one("<details open><summary>Summary</summary>\n\nIt is 9 hours.\n\n</details>")), ["9 hours"]);
	assert.deepEqual(written(await one("<dialog>It is 9 hours.</dialog>")), []);
	assert.deepEqual(written(await one("<!-- It is 9 hours. -->Text.")), []);
});

test("wording rules read the rendered text: smart punctuation and character references do not hide a wording", async () => {
	assert.deepEqual(byRule(await one("You don't need &#75;YC here, and no&nbsp;KYC there."), "R12").length, 1);
	assert.deepEqual(byRule(await one("Use a <em>V</em>PN."), "R12").length, 1);
});

// --------------------------------------------------------------------------------------------------------------
// Important 1: a stale translation the contract keeps online

test("a stale translation with unchanged critical facts is not failed because the English draft renamed an anchor (important 1)", async () => {
	const english = draft({
		revision: 3,
		body: `${FRONT.en.lead}\n\n## Worked example {#funding-example-new}\n\nAssume $1000 at a 0.045% fee.\n\n## Other section {#other-section}\n\nText.\n`,
	});
	const japanese = (translatedFrom, anchor = "funding-example", extra = "") =>
		draft({
			locale: "ja",
			revision: 1,
			translatedFrom,
			body: `${FRONT.ja.lead}\n\n## 計算例 {#${anchor}}\n\n$1000 と 0.045% の手数料を仮定します。\n\n## 別の節 {#other-section}\n\n本文です。${extra}\n`,
		});
	const table = JSON.stringify({
		key: "learn/fixture-test",
		revision: 3,
		criticalChangedInRevision: 2,
		facts: [{ id: "F1", critical: true, checkedOn: "2026-11-29", validUntil: "2027-02-27", anchors: ["funding-example-new"], dependsOn: [], numbers: ["1000", "0.045"] }],
	});
	const check = async (text) => (await run({ "_en.md": english, "_facts.json": table, "ja.md": text }, { against: "_en.md", facts: "_facts.json" }))[0];
	assert.deepEqual(await check(japanese(2)), [], "translatedFrom 2 ≥ criticalChangedInRevision 2: it may stay online");
	assert.deepEqual(
		written(await check(japanese(2, "funding-example", "手数料は 0.05% です。"))),
		["0.05%"],
		"the example's numbers pass in its old section only; another rate elsewhere is reported",
	);
	const changed = await check(japanese(1));
	assert.ok(byRule(changed, "facts").some((problem) => /anchors #funding-example-new/.test(problem.message)), "translatedFrom 1 < 2: a critical fact changed since");
	assert.deepEqual(written(changed).sort(), ["$1000", "0.045%"]);
	// Without --against the same reading holds, from the table's revision.
	const [alone] = await run({ "_facts.json": table, "ja.md": japanese(2) }, { facts: "_facts.json" });
	assert.deepEqual(alone, []);
});

test("a validity table's numbers pass only in their anchored section; a renamed or removed section is reported (round 2 table, item 11)", async () => {
	const body = (anchor = "worked-example", lead = "") => `${FRONT.en.lead}${lead}\n\n## Worked example {#${anchor}}\n\nAssume $1000 at a 0.045% fee.\n`;
	const table = JSON.stringify({ key: "learn/fixture-test", revision: 1, criticalChangedInRevision: 1, facts: [{ id: "F1", critical: true, anchors: ["worked-example"], numbers: ["1000", "0.045"] }] });
	const check = async (text) => (await run({ "en.md": text, "_facts.json": table }, { facts: "_facts.json" }))[0];
	assert.deepEqual(await check(draft({ body: body() })), []);
	assert.deepEqual(written(await check(draft({ body: body("worked-example", " Assume $1000.") }))), ["$1000"], "moved to the lead");
	assert.deepEqual(written(await check(draft({ body: body().replace("0.045%", "0.05%") }))), ["0.05%"], "a changed rate");
	const renamed = await check(draft({ body: body("other-name") }));
	assert.ok(byRule(renamed, "facts").length === 1 && written(renamed).length === 2, JSON.stringify(renamed));
});

// --------------------------------------------------------------------------------------------------------------
// Merge seam with work package C: tokens as C's build reads them

test("a value token written with character references or escapes is refused, as work package C's build refuses it (seam)", async () => {
	for (const text of ["&#123;&#123;value:brand.name&#125;&#125;", "\\{\\{value:brand.name\\}\\}"]) {
		const problems = byRule(await one(`The brand is ${text} here.`, "en", { valueIds: ["brand.name"] }), "values");
		assert.ok(problems.some((problem) => /only rendered: \[brand\.name\]/.test(problem.message)), `${text}: ${JSON.stringify(problems)}`);
	}
	assert.deepEqual(await one("The brand is {{value:brand.name}} here.", "en", { valueIds: ["brand.name"] }), []);
	const hidden = byRule(await one("<!-- {{value:brand.name}} --> A comment.", "en", { valueIds: ["brand.name"] }), "values");
	assert.ok(hidden.some((problem) => /only in the source: \[brand\.name\]/.test(problem.message)), "a token in a comment is not shown");
	const linked = byRule(await one("A [link](/x/{{value:brand.name}}/).", "en", { valueIds: ["brand.name"] }), "values");
	assert.ok(linked.some((problem) => /only in the source/.test(problem.message)), "a token in a link address");
});

test("contract codes split by inline HTML are read as shown; an out-of-range reference does not end the run (round 2 table, items 5, 7)", async () => {
	assert.deepEqual(byRule(await one("Trade xyz:<em>Q</em> here."), "contracts").map((problem) => problem.message), ["xyz:Q is not in the market snapshot"]);
	assert.deepEqual(await one("A character &#x110000; here."), []);
});

test("an English draft's R14 problem is forwarded to its translation (round 2 table, item 2)", async () => {
	const english = readFileSync(join(FIXTURES, "normal/en.md"), "utf8").replace("before you trade.", "before you trade. Use a post-only order.");
	const japanese = readFileSync(join(FIXTURES, "normal/ja.md"), "utf8");
	const [problems] = await run({ "_en.md": english, "ja.md": japanese }, { against: "_en.md" });
	assert.ok(problems.some((problem) => problem.rule === "translation" && /has a problem of its own \(R14, line 28\)/.test(problem.message)), JSON.stringify(problems));
});

test("a Q&A translation that keeps a number but changes a link is reported (round 2 table, item 3)", async () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].q = "How do 2 [examples](/risk/) work?";
	const translated = {
		...qa,
		locale: "ja",
		translatedFrom: 1,
		items: [
			{ ...qa.items[0], q: "2 つの[例](/privacy/)はどういう仕組みですか？", a: "デプロイヤーが定める参照価格に連動する無期限先物です。株式ではなく、所有権も与えません。" },
			{ ...qa.items[1], q: "TSM の価格はどこから来るのか", a: "参照価格はデプロイヤーが公開しています。このページからその仕様にリンクしています。" },
		],
	};
	const [problems] = await run({ "_en.json": JSON.stringify(qa), "ja.json": JSON.stringify(translated) }, { type: "market-qa", against: "_en.json" });
	assert.deepEqual(problems.map((problem) => problem.message).sort(), [
		'qa-what-is-tsm question: links "/privacy/" not in the English draft',
		'qa-what-is-tsm question: missing links "/risk/" of the English draft',
	]);
});

// --------------------------------------------------------------------------------------------------------------
// Important 5, second half: English left in a Spanish, French or German draft

test("a Spanish, French or German sentence with no function word of its language is residual English (important 5)", async () => {
	const english = "Perpetual trading involves significant financial risks.";
	for (const locale of ["es", "fr", "de"]) {
		const problems = await one(english, locale);
		assert.ok(byRule(problems, "residual-english").some((problem) => /no \w+ function word/.test(problem.message)), `${locale}: ${JSON.stringify(problems)}`);
	}
	const localized = {
		es: "Hyperliquid ofrece mercados HIP-3 sobre BTC y otros activos.",
		fr: "Hyperliquid propose des marchés HIP-3 sur BTC et d’autres actifs.",
		de: "Hyperliquid bietet HIP-3-Märkte auf BTC und andere Werte an.",
	};
	for (const [locale, sentence] of Object.entries(localized)) assert.deepEqual(await one(sentence, locale), [], `${locale}: names in Latin script are no English`);
});

test("rulesVersion covers the benign number wordings, the function words of Spanish, French and German, and the renderer", async () => {
	const { rulesVersion } = await import("../scripts/content-rules/checker.mjs");
	const base = rulesVersion(RULES);
	const variants = {
		"a benign wording": (set) => {
			set.benignNumbers = { ...set.benignNumbers, en: set.benignNumbers.en.slice(1) };
		},
		"a native function word": (set) => {
			set.nativeFunctionWords = { ...set.nativeFunctionWords, de: set.nativeFunctionWords.de.slice(1) };
		},
		"the renderer's version": (set) => {
			set.renderer = { ...set.renderer, satteriProcessor: "0.0.0" };
		},
		"a number kind": (set) => {
			set.hardCodedNumbers = set.hardCodedNumbers.filter((kind) => kind.name !== "date");
		},
	};
	for (const [name, change] of Object.entries(variants)) {
		const copy = { ...RULES };
		change(copy);
		assert.notEqual(rulesVersion(copy), base, name);
	}
});

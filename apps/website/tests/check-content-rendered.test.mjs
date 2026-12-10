// The content checker reads the rendered body (work package F, third round, 2026-11-29): every input of the last
// Codex review of round 2 (range 53a62b6b..e42a00ff), run on the new implementation. Each test names the item it
// closes. Since integration round 1 (2026-11-29) a draft holds no raw HTML and every number a reader sees is reported
// (decisions 1 and 2): the inputs that used HTML now expect the raw HTML problem, and the numbers are reported as
// numbers, without units. The rendering itself, compared with Astro's own call, is in check-content-render.test.mjs;
// the inputs of the integration review are in check-content-int-r1.test.mjs.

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
const rawHtml = (problems) => byRule(problems, "structure").filter((problem) => problem.message.startsWith("raw HTML ")).map((problem) => JSON.parse(/^raw HTML ("(?:[^"\\]|\\.)*")/.exec(problem.message)[1]));

// --------------------------------------------------------------------------------------------------------------
// Blocking 1: every number is refused by default, wherever its context sits

test("a hard-coded market parameter is reported with its context anywhere or nowhere (blocking 1)", async () => {
	const lead = draft({ body: "The funding interval is fixed. It is 8 hours.\n\n## First section {#first-section}\n\nText.\n" });
	assert.deepEqual(written((await run({ "en.md": lead }))[0]), ["8"], "the context one sentence earlier, in the lead");
	assert.deepEqual(written(await one("- Funding interval.\n  - 8 hours")), ["8"], "the context in the list item above");
	assert.deepEqual(written(await one("| Parameter | Value |\n|---|---|\n| Funding interval. | 8 hours |")), ["8"], "the context in the next table cell");
	assert.deepEqual(written(await one("It is 8 hours.")), ["8"], "no context at all");
	assert.deepEqual(written(await one("最小下单量为 10 张。", "zh-Hans")), ["10"], "a size in 张 without 合约");
	assert.deepEqual(written(await one("The settlement date for xyz:TSM is 2027-03-31.")), ["2027", "03", "31"], "a date");
	assert.deepEqual(written(await one("Les paiements sont périodiques. Ils sont espacés de 8 heures.", "fr")), ["8"], "French, the context one sentence earlier");
	assert.deepEqual(written(await one("The taker fee is 0.045&percnt;.")), ["0.045"], "a rate written with a character reference, as the renderer decodes it");
});

test("dates in the forms readers write them are reported, and so is every other number", async () => {
	// One report per number and line: a number written twice on a line is reported once.
	assert.deepEqual(written(await one("Settles on 2027/03/31, 31/03/2027, March 31, 2027 or 31 March 2027.")), ["2027", "03", "31"]);
	assert.deepEqual(written(await one("Settles on March 31, 2027.")), ["31", "2027"]);
	assert.deepEqual(written(await one("満期は 2027年3月31日 です。", "ja")), ["2027", "3", "31"]);
	assert.deepEqual(written(await one("Echéance le 31 mars 2027.", "fr")), ["31", "2027"]);
	assert.deepEqual(written(await one("HIP-3 launched in 2025 with version 1.2.3 of the spec. Step 2 may take a while.")), ["2025", "1.2.3", "2"], "HIP-3 is a name; a year, a version and a step are numbers");
	assert.deepEqual(written(await one("这是平台上线 3 周年的纪念。", "zh-Hans")), ["3"], "an anniversary is a number too");
});

test("no wording lets a number through: the allow list is empty in every language (blocking 1, review item 6)", async () => {
	const funding = draft({ body: `${FRONT.en.lead}\n\n## Funding interval {#first-section}\n\nRead this in 2 minutes.\n` });
	assert.deepEqual(written((await run({ "en.md": funding }))[0]), ["2"], "the template prints the reading time; a draft does not");
	assert.deepEqual(written(await one("Read an update every 2 minutes.")), ["2"]);
	assert.deepEqual(rawHtml(await one("<p>Funding interval.</p><p>Read this in 2 minutes.</p>")), ["<p>Funding interval.</p><p>Read this in 2 minutes.</p>"], "raw HTML is refused (decision 1)");
	assert.deepEqual(written(await one("This article compares 10 contracts. The minimum is 10 contracts.")), ["10"], "one report per number and line");
	assert.deepEqual(Object.keys(RULES.allowedSentences).sort(), ["ar", "de", "en", "es", "fr", "hi", "ja", "ko", "zh-Hans", "zh-Hant"]);
	for (const [locale, entries] of Object.entries(RULES.allowedSentences)) assert.deepEqual(entries, [], locale);
});

test("numbers split by markup or invisible characters are still read (round 2 table, item 1)", async () => {
	const problems = await one("The settlement cycle lasts 8&#8203;hours. Minimum order: 12 <em>contracts</em>.");
	assert.deepEqual(written(problems), ["8", "12"]);
	assert.deepEqual(rawHtml(problems), ["<em>", "</em>"]);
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
	const own = (problem) => /has a problem of its own \(numbers/.test(problem.message);
	assert.ok(byRule(changed, "translation").some(own), "the English question's number is forwarded too");
	assert.deepEqual(byRule(changed, "translation").filter((problem) => !own(problem)).map((problem) => problem.message).sort(), [
		'qa-what-is-tsm question: missing numbers "1.234" of the English draft',
		'qa-what-is-tsm question: numbers "1234" not in the English draft',
	]);
	const [same] = await run({ "_en.json": JSON.stringify(qa), "ja.json": JSON.stringify(ja("1.234 はどういう仕組みですか？")) }, { type: "market-qa", against: "_en.json" });
	assert.deepEqual(byRule(same, "translation").filter((problem) => !own(problem)), []);
	// German writes the decimal comma: 1,5 there is 1.5 in English and 1.000 is a thousand, so English 1,000 copied
	// into German as 1,000 is the number one.
	const english = draft({ body: `${FRONT.en.lead}\n\n## First section {#first-section}\n\nA ratio of 1.5 over 1,000 trades.\n` });
	const german = (text) => draft({ locale: "de", body: `${FRONT.de.lead}\n\n## Erster Abschnitt {#first-section}\n\n${text}\n` });
	const [faithful] = await run({ "_en.md": english, "de.md": german("Ein Verhältnis von 1,5 über 1.000 Trades.") }, { against: "_en.md" });
	assert.deepEqual(byRule(faithful, "translation").filter((problem) => !/has a problem of its own/.test(problem.message)), []);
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
	// The fence is code, and code is text the reader sees: its wording is read (integration round 3, C blocking).
	assert.deepEqual(byRule(await one("- ```\n  No KYC\n  ```"), "R12").length, 1, "the fenced No KYC is code, read as shown");
	assert.deepEqual(byRule(await one("- ```\n  No KYC\n  ```"), "structure"), [], "and no heading or HTML");
	assert.deepEqual(byRule(await one("- # Nested title"), "structure").map((problem) => problem.message), ['an H1 in the body ("Nested title"), also inside a quote or list; the template writes the only H1 from title']);
	assert.deepEqual(byRule(await one("- ## Nested title"), "structure").map((problem) => problem.message), [
		'an H2 inside a list ("Nested title"); write each H2 on its own line, outside quotes, lists and other blocks',
		'an H2 without an anchor ("Nested title"); write "## Nested title {#anchor-id}", the {#anchor-id} plain at the end of the heading',
	]);
	const raw = byRule(await one('<h1\n id="bad">Heading</h1>'), "structure").filter((problem) => problem.message.startsWith("raw HTML"));
	assert.deepEqual(raw.map((problem) => [problem.line, problem.message.slice(0, 40)]), [[22, 'raw HTML "<h1\\n id=\\"bad\\">Heading</h1>"']]);
	assert.deepEqual(byRule(await one("Text after a paragraph:\n    No KYC"), "R12").length, 1, "four spaces right after a paragraph continue it");
});

// --------------------------------------------------------------------------------------------------------------
// Important 3 and 4: only what a reader sees is read; links as the renderer resolves them

test("link addresses are not prose; a multi-line link definition resolves; HTML attributes are raw HTML (important 3, 4)", async () => {
	// Code is text the reader sees since integration round 3 (C blocking): its number is reported.
	assert.deepEqual(written(await one("The example `rate = 0.125%` is code.")), ["0.125"]);
	assert.deepEqual(await one("See [the notes]( /risk/12% ) first."), []);
	assert.deepEqual(rawHtml(await one('<span title="x > 12%">Illustration</span>')), ['<span title="x > 12%">', "</span>"]);
	assert.deepEqual(await one("See [the notes][r].\n\n[r]:\n  /risk/"), [], "Astro links it to /risk/");
	// A reference without a definition renders as its text; the DOM cannot tell it from escaped brackets, so it is no
	// structure problem any more (integration round 1, F minor 2: structure is read off the rendered DOM only).
	assert.deepEqual(await one("See [the notes][missing]."), []);
});

test("text a browser does not show is not read; HTML that would hide it is refused as raw HTML", async () => {
	const problems = await one('Shown. <span hidden>8 hours</span> <span style="display:none">9 hours</span>');
	assert.deepEqual(rawHtml(problems), ["<span hidden>", "</span>", '<span style="display:none">', "</span>"]);
	assert.deepEqual(written(problems), ["9"], "a style attribute hides nothing (the CSP blocks inline styles); hidden does");
	assert.deepEqual(rawHtml(await one("<details><summary>The 8 hours summary</summary>\n\nIt is 9 hours.\n\n</details>")), ["<details><summary>The 8 hours summary</summary>", "</details>"]);
	assert.deepEqual(written(await one("<details><summary>The 8 hours summary</summary>\n\nIt is 9 hours.\n\n</details>")), ["8"], "a closed <details> shows its summary only");
	assert.deepEqual(rawHtml(await one("<dialog>It is 9 hours.</dialog>")), ["<dialog>It is 9 hours.</dialog>"]);
	assert.deepEqual(rawHtml(await one("<!-- It is 9 hours. -->Text.")), ["<!-- It is 9 hours. -->Text."]);
});

test("wording rules read the rendered text: smart punctuation and character references do not hide a wording", async () => {
	assert.deepEqual(byRule(await one("You don't need &#75;YC here, and no&nbsp;KYC there."), "R12").length, 1);
	assert.deepEqual(byRule(await one("Use a *V*PN."), "R12").length, 1);
	assert.deepEqual(byRule(await one("Use a <em>V</em>PN."), "R12").length, 1, "the raw HTML is refused and the wording still read");
});

// --------------------------------------------------------------------------------------------------------------
// Important 1: a stale translation the contract keeps online (changed by decision 3 of integration round 1)

test("a stale translation's numbers pass only in a section a critical fact of the current table anchors (important 1, decision 3)", async () => {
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
	// The anchor was renamed: the stale translation's example cannot be checked against the table.
	const renamed = await check(japanese(2));
	assert.equal(byRule(renamed, "stale-unverifiable").length, 1, JSON.stringify(renamed));
	assert.deepEqual(written(renamed), ["1000", "0.045"], "its numbers are not allowed in a section the table does not anchor");
	// The same translation with the current anchor may stay online, and only the example's numbers pass there.
	assert.deepEqual(await check(japanese(2, "funding-example-new")), []);
	assert.deepEqual(written(await check(japanese(2, "funding-example-new", "手数料は 0.05% です。"))), ["0.05"], "another rate elsewhere is reported");
	const changed = await check(japanese(1));
	// translatedFrom 1 < 2: a critical fact changed since. Since integration round 3 every stale translation is judged
	// by the one rule of contract §4.4 (src/lib/learn/stale.ts): the critical fact with numbers anchors a section it
	// does not have, so it is stale-unverifiable (the build suppresses it as stale-critical first).
	assert.ok(byRule(changed, "stale-unverifiable").some((problem) => /anchors #funding-example-new/.test(problem.message)), JSON.stringify(changed));
	assert.deepEqual(written(changed), ["1000", "0.045"]);
	// Without --against the same reading holds, from the table's revision.
	const [alone] = await run({ "_facts.json": table, "ja.md": japanese(2) }, { facts: "_facts.json" });
	assert.equal(byRule(alone, "stale-unverifiable").length, 1);
	const [aloneCurrent] = await run({ "_facts.json": table, "ja.md": japanese(2, "funding-example-new") }, { facts: "_facts.json" });
	assert.deepEqual(aloneCurrent, []);
});

test("a validity table's numbers pass only in their anchored section; a renamed or removed section is reported (round 2 table, item 11)", async () => {
	const body = (anchor = "worked-example", lead = "") => `${FRONT.en.lead}${lead}\n\n## Worked example {#${anchor}}\n\nAssume $1000 at a 0.045% fee.\n`;
	const table = JSON.stringify({ key: "learn/fixture-test", revision: 1, criticalChangedInRevision: 1, facts: [{ id: "F1", critical: true, anchors: ["worked-example"], numbers: ["1000", "0.045"] }] });
	const check = async (text) => (await run({ "en.md": text, "_facts.json": table }, { facts: "_facts.json" }))[0];
	assert.deepEqual(await check(draft({ body: body() })), []);
	assert.deepEqual(written(await check(draft({ body: body("worked-example", " Assume $1000.") }))), ["1000"], "moved to the lead");
	assert.deepEqual(written(await check(draft({ body: body().replace("0.045%", "0.05%") }))), ["0.05"], "a changed rate");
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
	const hidden = await one("<!-- {{value:brand.name}} --> A comment.", "en", { valueIds: ["brand.name"] });
	assert.deepEqual(rawHtml(hidden), ["<!-- {{value:brand.name}} --> A comment."], "a comment is raw HTML");
	const linked = byRule(await one("A [link](/x/{{value:brand.name}}/).", "en", { valueIds: ["brand.name"] }), "values");
	assert.ok(linked.some((problem) => /only in the source/.test(problem.message)), "a token in a link address");
});

test("contract codes split by markup are read as shown; an out-of-range reference does not end the run (round 2 table, items 5, 7)", async () => {
	assert.deepEqual(byRule(await one("Trade xyz:**Q** here."), "contracts").map((problem) => problem.message), ["xyz:Q is not in the market snapshot"]);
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
	assert.deepEqual(byRule(problems, "translation").filter((problem) => !/has a problem of its own \(numbers/.test(problem.message)).map((problem) => problem.message).sort(), [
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

test("rulesVersion covers the allow list, the number names, the function words of Spanish, French and German, and the renderer", async () => {
	const { rulesVersion } = await import("../scripts/content-rules/checker.mjs");
	const base = rulesVersion(RULES);
	const variants = {
		"an allowed sentence": (set) => {
			set.allowedSentences = { ...set.allowedSentences, en: [{ id: "en.x", pattern: "x NUM", why: "a test entry" }] };
		},
		"a number name": (set) => {
			set.numberNames = set.numberNames.slice(1);
		},
		"a native function word": (set) => {
			set.nativeFunctionWords = { ...set.nativeFunctionWords, de: set.nativeFunctionWords.de.slice(1) };
		},
		"an English closed-class word": (set) => {
			set.englishClosedClass = set.englishClosedClass.slice(1);
		},
		"the renderer's version": (set) => {
			set.renderer = { ...set.renderer, satteriProcessor: "0.0.0" };
		},
	};
	for (const [name, change] of Object.entries(variants)) {
		const copy = { ...RULES };
		change(copy);
		assert.notEqual(rulesVersion(copy), base, name);
	}
});

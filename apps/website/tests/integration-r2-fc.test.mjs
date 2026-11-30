// Integration round 2 (feat/site-wave2-integration at d2a2a6a2, 2026-11-30), the F and C part: every input of the
// Codex reviews reviews/int2-f.md and reviews/int2-c.md, and the two items of reviews/int2-d.md given to this part
// (registered market names with digits, numbers in quotes), as the coordination session decided to handle them. Each
// test failed on a copy of d2a2a6a2 (see docs/work-memory/sessions/2026-11-29-website-wave2-integration.md); the new
// functions are imported inside the tests, so the file also loads on that commit.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CheckerUsageError, checkFiles, loadRuleSet, rulesVersion } from "../scripts/content-rules/checker.mjs";
import { renderMarkdown } from "../scripts/content-rules/render.mjs";
import { splitTokens } from "../src/lib/learn/markdown.ts";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { factsSchema, glossarySchema, learnSchema, marketQaSchema } from "../src/lib/learn/schema.ts";
import { templateIds } from "../src/lib/learn/template-ids.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { dictionarySentenceProblems } from "./built/page-rules.mjs";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const RULES = loadRuleSet();
const NORMAL_EN = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
const QA_EN = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
const VALUE_IDS = ["brand.name", "fee.taker.base", "fee.maker.base"];

/** Checks `files` ({ name: text or JSON }) in a temporary directory; returns the problems of each file of `check`. */
async function run(files, { type = "learn", check = Object.keys(files).filter((name) => !name.startsWith("_")), against, facts } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "integration-r2-fc-"));
	try {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(directory, name)), { recursive: true });
			writeFileSync(join(directory, name), typeof text === "string" ? text : JSON.stringify(text, null, "\t"));
		}
		const result = await checkFiles({ type, files: check, cwd: directory, ruleSet: RULES, valueIds: VALUE_IDS, against, facts });
		return result.files.map((file) => file.problems);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
/** The valid English draft with `text` at its end. */
const ending = async (text) => (await run({ "en.md": `${NORMAL_EN.trimEnd()}\n\n${text}\n` }))[0];
/** The numbers the number rule reports in a draft ending with `text`. */
const reported = async (text) => byRule(await ending(text), "numbers").map((problem) => /number "([^"]+)"/.exec(problem.message)?.[1]);
/** The Q&A file with its first answer replaced. */
const qaWith = (a, q) => ({ ...QA_EN, items: [{ ...QA_EN.items[0], a, ...(q === undefined ? {} : { q }) }, ...QA_EN.items.slice(1)] });
const qaProblems = async (a, q) => (await run({ "en.json": qaWith(a, q) }, { type: "market-qa" }))[0];

// ---------------------------------------------------------------------------------------------------------------
// F blocking 1, D important 2: a number after any mark; only a recognised value token is left out

test("F blocking 1 and D important 2: numbers after quotes, apostrophes and full-width marks are reported", async () => {
	assert.deepEqual(await ending("Plain words."), [], "the valid draft passes");
	assert.deepEqual(await reported("Assume ’999 units."), ["999"]);
	assert.deepEqual(await reported("The position is ’٠٤٥ units."), ["045"], "Arabic-Indic digits, reported as ASCII");
	assert.deepEqual(await reported("Assume '500' units."), ["500"]);
	for (const answer of ["'500'", "The fee tier is '30'.", "The fee tier is ’٣’."]) {
		assert.ok(byRule(await qaProblems(answer), "numbers").length > 0, `the Q&A answer ${answer}`);
	}
	// Hyphenated dates still read as their parts.
	assert.deepEqual(await reported("Settles on 2027-03-31."), ["2027", "03", "31"]);
});

test("F blocking 1: --against compares numbers after an apostrophe", async () => {
	const english = qaWith("The deployer lists ’345 markets.");
	const japanese = { ...qaWith("デプロイヤーは ’123 の市場を掲載しています。"), locale: "ja", translatedFrom: 1 };
	const [problems] = await run({ "_en.json": english, "ja.json": japanese }, { type: "market-qa", against: "_en.json" });
	const translation = byRule(problems, "translation").map((problem) => problem.message);
	assert.ok(translation.some((message) => message.includes('missing numbers "345"')), JSON.stringify(translation));
	assert.ok(translation.some((message) => message.includes('numbers "123" not in the English draft')), JSON.stringify(translation));
});

test("F blocking 1: braces that only look like a value token leave their number in the text", async () => {
	assert.deepEqual(await reported("The fee is ｛｛0.045%｝｝."), ["0.045"]);
	assert.deepEqual(await reported("The fee is {&#8203;{0.045%}&#8288;}."), ["0.045"]);
	// A real token is left out.
	assert.deepEqual(await reported("The fee is {{value:fee.taker.base}}."), []);
});

test("F minor 1: the start number an author gives an ordered list is reported", async () => {
	assert.deepEqual(await reported("24. First item."), ["24"]);
	assert.deepEqual(await reported("1. First item.\n2. Second item."), [], "the list markers a browser counts are not written numbers");
});

// ---------------------------------------------------------------------------------------------------------------
// F blocking 2, C important 3: the heading anchors the build moves, and every level's anchors

test("F blocking 2: a {#…} suffix the build does not move is text the reader sees", async () => {
	assert.deepEqual(await reported("### Scope **{#500}**\n\nWords."), ["500"]);
	assert.deepEqual(await reported("### Scope {#5%}\n\nWords."), ["5"]);
	assert.equal(byRule(await ending("### A quote **{#No KYC}**\n\nWords."), "R12").length, 1);
	// A suffix the build moves is no text.
	assert.deepEqual(await ending("### Step three {#step-3}\n\nWords."), []);
	// The suffix is what the built page shows: C's applyAnchors() keeps it.
	const { applyAnchors } = await import("../src/lib/learn/markdown.ts");
	assert.match(applyAnchors(await renderMarkdown("Lead.\n\n### Scope **{#500}**\n")), /<h3 id="scope-500">Scope <strong>\{#500\}<\/strong><\/h3>/);
	assert.match(applyAnchors(await renderMarkdown("Lead.\n\n### Step three {#step-3}\n")), /<h3 id="step-3">Step three<\/h3>/);
});

const LEAD = "Lead paragraph about the mark price.";
const learnData = (overrides = {}) =>
	learnSchema.parse({
		id: "guide",
		locale: "en",
		title: "Guide",
		description: "A description.",
		keyPoints: ["One.", "Two.", "Three."],
		revision: 1,
		rules: [],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
const factsEntry = (key) => ({ id: key, filePath: `src/content/facts/${key}.json`, data: factsSchema.parse({ key, revision: 1, criticalChangedInRevision: 0, facts: [] }) });
const SNAPSHOT = (deployers) => ({ schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }, ...Array.from({ length: deployers }, (_, index) => ({ dex: `dex${index}`, fullName: null, markets: [] }))] });
const NOW = new Date("2026-12-01T12:00:00Z");

function report(input, snapshot = SNAPSHOT(0)) {
	return buildContentReport({ learn: [], glossary: [], facts: [], pointers: [], values: { snapshot }, now: NOW, scope: "real", templateIds: TEMPLATE_IDS, ...input });
}

async function buildProblems(body) {
	const entry = { id: "guide/en", filePath: "src/content/learn/guide/en.md", data: learnData(), body, rendered: { html: await renderMarkdown(body) } };
	try {
		report({ learn: [entry], facts: [factsEntry("learn/guide")] });
		return [];
	} catch (error) {
		if (!(error instanceof ContentError)) throw error;
		return error.message.split("\n- ").slice(1);
	}
}

test("C important 3: H3 anchors follow the H2 rules in the build and the checker; F checks the final ids too", async () => {
	const repeated = `${LEAD}\n\n## Mark price {#mark-price}\n\nText.\n\n### Extra {#mark-price}\n\nMore.\n`;
	const upper = `${LEAD}\n\n## Mark price {#mark-price}\n\nText.\n\n### Extra {#UPPER}\n\nMore.\n`;
	const reserved = `${LEAD}\n\n## Mark price {#mark-price}\n\nText.\n\n### Extra {#qa-extra}\n\nMore.\n`;
	for (const [name, body] of Object.entries({ repeated, upper, reserved })) {
		assert.ok((await buildProblems(body)).length > 0, `${name}: the build refuses it`);
		const checker = byRule((await run({ "learn/guide/en.md": `${NORMAL_EN.split("\n---\n")[0]}\n---\n\n${body}` }))[0], "structure");
		assert.ok(checker.length > 0, `${name}: the checker refuses it`);
	}
	assert.ok((await buildProblems(upper)).some((problem) => problem.includes('anchor "UPPER" may use only a-z, 0-9 and -')));
	// An automatic id that takes an explicit anchor's: the checker looks for repeated final ids as the build does.
	const automatic = `${LEAD}\n\n## Mark price {#mark-price}\n\nText.\n\n### Mark price\n\nMore.\n`;
	assert.ok((await buildProblems(automatic)).some((problem) => problem.includes('id "mark-price" is used twice')));
	const checker = byRule((await run({ "en.md": `${NORMAL_EN.split("\n---\n")[0]}\n---\n\n${automatic}` }))[0], "structure").map((problem) => problem.message);
	assert.ok(checker.some((message) => message.includes('id "mark-price" is used twice')), JSON.stringify(checker));
	// A template id is reserved for an H3 too.
	assert.ok(byRule(await ending("### Trade\n\nWords."), "structure").some((problem) => problem.message.includes('id "trade"')));
});

// ---------------------------------------------------------------------------------------------------------------
// F blocking 3: every default-ignorable code point

test("F blocking 3: default-ignorable characters do not split a forbidden wording, and are not refused", async () => {
	for (const text of ["Trade with N&#847;o KYC.", "Trade with N&#65039;o KYC.", "Trade with N&shy;o KYC."]) {
		assert.equal(byRule(await ending(text), "R12").length, 1, text);
	}
	for (const answer of ["N&#847;o KYC here."]) assert.equal(byRule(await qaProblems(answer), "R12").length, 1, answer);
	// Joiners Hindi and Arabic write are no problem in themselves.
	assert.deepEqual(await ending("A joiner‍ and a non-joiner‌ stay."), []);
});

// ---------------------------------------------------------------------------------------------------------------
// F important 1: the fact table of the current English draft; stale translations whose sections moved

const STALE_FRONT = (locale, revision, extra = []) =>
	[
		"---",
		"id: fixture-stale",
		`locale: ${locale}`,
		locale === "en" ? "title: A stale translation test" : "title: 古い翻訳のテストです",
		locale === "en" ? "description: A draft whose example moved to a renamed section." : "description: 計算例が名前の変わった節に移った原稿です。",
		"keyPoints:",
		...(locale === "en" ? ["  - The first point.", "  - The second point.", "  - The third point."] : ["  - ひとつめの要点です。", "  - ふたつめの要点です。", "  - みっつめの要点です。"]),
		`revision: ${revision}`,
		...extra,
		"rules: [R1]",
		"claims: []",
		"answers: []",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
	].join("\n");
const STALE_EN = `${STALE_FRONT("en", 3)}This lead answers the question and names the subject.\n\n## Worked example {#new}\n\nThe example is described in words.\n\n## Other section {#other}\n\nText.\n`;
const STALE_JA = (anchor) => `${STALE_FRONT("ja", 1, ["translatedFrom: 2"])}この導入の段落は質問に答え、主題を示します。\n\n## 計算例 {#${anchor}}\n\n計算例は言葉で説明します。\n\n## 別の節 {#other}\n\n本文です。\n`;
const tableOf = (revision, numbers) =>
	JSON.stringify({ key: "learn/fixture-stale", revision, criticalChangedInRevision: Math.min(2, revision), facts: [{ id: "F1", critical: true, checkedOn: "2026-11-29", validUntil: "2027-02-27", anchors: ["new"], dependsOn: [], numbers }] });

test("F important 1: a renamed section makes a stale translation unverifiable even when its fact has no numbers", async () => {
	// Since integration round 3 the judgment is contract §4.4 word for word (src/lib/learn/stale.ts): a section of the
	// translation that the English draft does not have is seen with --against only; since the round 3 check (F
	// important 3) a critical fact's section the translation lacks counts whatever its numbers (numbers: [] too), so it
	// is seen without --against as well.
	for (const against of [true, false]) {
		const [problems] = await run({ "_en.md": STALE_EN, "_facts.json": tableOf(3, []), "ja.md": STALE_JA("old") }, { facts: "_facts.json", ...(against ? { against: "_en.md" } : {}) });
		const reported = byRule(problems, "stale-unverifiable");
		assert.ok(reported.length > 0, `${against ? "with" : "without"} --against: ${JSON.stringify(problems)}`);
		assert.ok(reported.some((problem) => /critical fact F1 anchors #new/.test(problem.message)), JSON.stringify(reported));
		if (against) assert.ok(reported.some((problem) => /#old is not a section of the current English draft/.test(problem.message)), JSON.stringify(reported));
	}
	// With numbers on the fact, the missing section is seen without --against too.
	assert.equal(byRule((await run({ "_facts.json": tableOf(3, ["5"]), "ja.md": STALE_JA("old") }, { facts: "_facts.json" }))[0], "stale-unverifiable").length, 1);
	// The same translation with the current anchors may stay online.
	assert.deepEqual((await run({ "_en.md": STALE_EN, "_facts.json": tableOf(3, []), "ja.md": STALE_JA("new") }, { facts: "_facts.json", against: "_en.md" }))[0], []);
});

test("F important 1: --facts takes only the table of the current English draft", async () => {
	const english = `${STALE_FRONT("en", 2)}This lead answers the question and names the subject.\n\n## Worked example {#new}\n\nAssume 500 units.\n\n## Other section {#other}\n\nText.\n`;
	await assert.rejects(
		() => run({ "en.md": english, "_facts.json": tableOf(1, ["500"]) }, { facts: "_facts.json" }),
		(error) => error instanceof CheckerUsageError && /revision 1, but the English draft is revision 2/.test(error.message),
	);
	assert.deepEqual((await run({ "en.md": english, "_facts.json": tableOf(2, ["500"]) }, { facts: "_facts.json" }))[0], [], "the current table allows the example's number");
});

// ---------------------------------------------------------------------------------------------------------------
// F important 4: es/fr/de dictionary sentences hold their own language's function words

test("F important 4: a short English risk sentence or notice fails as Spanish, French or German", () => {
	const english = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
	for (const locale of ["es", "fr", "de"]) {
		for (const sentence of ["Trading on margin magnifies losses.", "Margin trading magnifies losses."]) {
			for (const key of ["risk.sentence", "restricted.notice"]) {
				assert.ok(dictionarySentenceProblems(locale, { [key]: sentence }, english).length > 0, `${locale} ${key}: ${sentence}`);
			}
		}
		const own = JSON.parse(readFileSync(join(WEBSITE_ROOT, `src/i18n/ui/common/${locale}.json`), "utf8"));
		assert.deepEqual(dictionarySentenceProblems(locale, own, english), [], `the ${locale} dictionary passes`);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// F important 5, D important 1: registered market names; names next to CJK

test("F important 5 and D important 1: registered market names with digits are names; HIP-3 next to CJK is a name", async () => {
	for (const question of ["What does S&P 500 track?", "What does Korea 200 track?", "What does Japan 225 track?", "What does NIFTY 50 track?"]) {
		assert.deepEqual(byRule(await qaProblems(QA_EN.items[0].a, question), "numbers"), [], question);
	}
	assert.deepEqual(await reported("第 2 步查看 24 小时成交额，了解 S&P 500 指数。"), ["2", "24"]);
	assert.deepEqual(await reported("手順 2 では 24 時間の取引高と Japan 225 指数を確認します。"), ["2", "24"]);
	assert.deepEqual(await reported("2단계에서 24시간 거래량과 Korea 200 지수를 확인합니다."), ["2", "24"]);
	for (const text of ["这是HIP-3的市场。", "HIP-3の市場です。", "HIP-3의 시장입니다."]) assert.deepEqual(await reported(text), [], text);
	// Only the whole name: other digits next to it are numbers.
	assert.deepEqual(await reported("Compare S&P 5000 and HIP-30."), ["5000", "30"]);
	// Generated from the registry, not written by hand.
	const { numberNames } = await import("../scripts/content-rules/checker.mjs");
	for (const name of ["S&P 500", "Korea 200", "Japan 225", "NIFTY 50", "HIP-3"]) assert.ok(numberNames().includes(name), name);
	// The frozen English rule still stops "NIFTY 50 XYZ" (left to the owner).
	assert.equal(byRule(await ending("Read about NIFTY 50 XYZ."), "withdrawn").length, 1);
});

// ---------------------------------------------------------------------------------------------------------------
// F minor 2: rulesVersion follows the rule sources

test("F minor 2: rulesVersion covers the content of every rule source and the Markdown settings", async () => {
	const { ruleSourceDigests } = await import("../scripts/content-rules/checker.mjs");
	const sources = ruleSourceDigests();
	for (const file of ["scripts/content-rules/checker.mjs", "scripts/content-rules/numbers.mjs", "scripts/content-rules/document.mjs", "scripts/content-rules/locales/ja.json", "scripts/content-rules/feature-terms.json", "markdown-options.mjs", "src/lib/learn/structure.ts", "src/lib/learn/html.ts"]) {
		assert.match(sources[file] ?? "", /^[0-9a-f]{64}$/, file);
	}
	assert.deepEqual(RULES.sources, sources);
	// Changing one file's content (here: the line that drops invisible characters) changes the version.
	for (const file of ["scripts/content-rules/checker.mjs", "markdown-options.mjs"]) {
		assert.notEqual(rulesVersion({ ...RULES, sources: { ...sources, [file]: "0".repeat(64) } }), RULES.version, file);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// C important 1: related titles count only when the related page is generated

test("C important 1: a related page that is not generated does not change the guide's fingerprint", async () => {
	const term = (title) => ({
		id: "deployers/en",
		filePath: "src/content/glossary/deployers/en.md",
		data: glossarySchema.parse({ id: "deployers", locale: "en", title, description: "A definition.", revision: 1, rules: [], claims: [], answers: [], related: [], nativeReviewed: false }),
		body: "Deployers are dexes.\n\n## Use {#use}\n\nUsed.\n",
	});
	const guide = { id: "guide/en", filePath: "src/content/learn/guide/en.md", data: learnData({ related: ["glossary/deployers"] }), body: `${LEAD}\n\n## Funding {#funding}\n\nText.\n` };
	const LIVE = { publishedAt: "2026-11-20T06:00:00Z", revision: 1, revisionAt: "2026-11-20T06:00:00Z", valuesHash: "c0ffee00", modifiedAt: null };
	const fingerprint = async (termTitle, deployers, termLive) => {
		const content = report({ glossary: [term(termTitle)], learn: [guide], facts: [factsEntry("learn/guide"), factsEntry("glossary/deployers")] }, SNAPSHOT(deployers));
		const provider = { id: "learn", pages: () => content.pages, onResolved: (publication) => content.settleFingerprints(publication, "learn") };
		const ledger = { "learn/guide": { en: LIVE }, ...(termLive ? { "glossary/deployers": { en: LIVE } } : {}) };
		const publication = await resolvePublication({ providers: [provider], ledger, mode: "build", now: NOW });
		assert.equal(publication.isGenerated("glossary/deployers", "en"), termLive);
		return publication.get("learn/guide", "en").fingerprint;
	};
	const titled = "There are {{value:markets.hip3-deployers}} deployers";
	// Not generated (no ledger record): its title's value changes nothing on the guide.
	assert.equal(await fingerprint(titled, 2, false), await fingerprint(titled, 3, false));
	assert.equal(await fingerprint(titled, 2, false), await fingerprint("Deployers", 2, false), "as if the guide had no related value");
	// Generated: the guide prints the title, so its value counts.
	assert.notEqual(await fingerprint(titled, 2, true), await fingerprint(titled, 3, true));
});

// ---------------------------------------------------------------------------------------------------------------
// C important 2: no value token in a link address

test("C important 2: an autolink's address may not hold a value token; encoded braces alone are data", async () => {
	const body = (text) => `${LEAD}\n\n## Funding {#funding}\n\n${text}\n`;
	const token = "<https://example.test/?q={{value:brand.name}}>";
	assert.ok((await buildProblems(body(token))).some((problem) => problem.includes("link address")), "the build refuses it");
	assert.ok(byRule(await ending(token), "values").some((problem) => problem.message.includes("link address")), "the checker reports it");
	assert.ok(byRule(await ending("[Example](https://example.test/?q=%7B%7Bvalue:brand.name%7D%7D)"), "values").length > 0, "an encoded token too");
	const braces = "[Braces as data](/blog/?q=%7B%7B)";
	assert.deepEqual(await buildProblems(body(braces)), []);
	assert.deepEqual(await ending(braces), []);
});

// ---------------------------------------------------------------------------------------------------------------
// C important 4: market Q&A text as the browser shows it; raw HTML by CommonMark's definition

test("C important 4: a Q&A shows its character references decoded, and raw HTML is CommonMark's", async () => {
	assert.deepEqual(splitTokens("A &copy; B &amp; C."), [{ text: "A © B & C." }]);
	assert.deepEqual(splitTokens("Fee {{value:fee.taker.base}} &amp; more"), [{ text: "Fee " }, { id: "fee.taker.base" }, { text: " & more" }]);
	const valid = (a) => marketQaSchema.safeParse(qaWith(a)).success;
	// Since integration round 3 (C important 3) a tag name is CommonMark's ASCII name: <x-café> is text.
	for (const answer of ["A &copy; B &amp; C.", "x <y and y stays positive.", "a < b", "<3", "A perpetual. <x-café>Note</x-café>"]) {
		assert.ok(valid(answer), `the schema accepts ${answer}`);
		assert.deepEqual(byRule(await qaProblems(answer), "structure"), [], `the checker accepts ${answer}`);
	}
	for (const answer of ["A perpetual. <x-cafe>Note</x-cafe>", "x <y and y > 0", "<!-- note -->", "<b>bold</b>"]) {
		assert.ok(!valid(answer), `the schema refuses ${answer}`);
		assert.ok(byRule(await qaProblems(answer), "structure").length > 0, `the checker refuses ${answer}`);
	}
	const { rawHtmlIn } = await import("../src/lib/learn/html.ts");
	assert.equal(rawHtmlIn("<x-café>Note</x-café>"), null, "CommonMark's ASCII names, as the Markdown renderer reads an article");
});

// ---------------------------------------------------------------------------------------------------------------
// C important 5: aliases, one normalisation

test("C important 5: aliases are trimmed and NFC-normalised before the repeat check, in the build and the checker", async () => {
	const term = (aliases) =>
		[
			"---",
			"id: fixture-term",
			"locale: en",
			"title: Mark price",
			"description: The price used for margin.",
			`aliases: ${JSON.stringify(aliases)}`,
			"revision: 1",
			"rules: [R1]",
			"claims: []",
			"answers: []",
			"related: []",
			"nativeReviewed: false",
			"---",
			"",
			"The mark price is the price used for margin.",
			"",
		].join("\n");
	const schema = (aliases) => glossarySchema.safeParse({ id: "fixture-term", locale: "en", title: "Mark price", description: "The price.", aliases, revision: 1, rules: [], claims: [], answers: [], related: [], nativeReviewed: false });
	for (const aliases of [["marking price", "marking price "], ["café", "café"]]) {
		assert.equal(schema(aliases).success, false, `the build refuses ${JSON.stringify(aliases)}`);
		const [problems] = await run({ "en.md": term(aliases) }, { type: "glossary" });
		assert.ok(byRule(problems, "front-matter").some((problem) => problem.message.includes("aliases")), `the checker refuses ${JSON.stringify(aliases)}: ${JSON.stringify(problems)}`);
	}
	assert.equal(schema(["marking price"]).success, true);
	assert.deepEqual(schema([" marking price "]).data.aliases, ["marking price"]);
});

// ---------------------------------------------------------------------------------------------------------------
// C minor: the template id scanner, raw HTML lines

test("C minor 1: the template scanner reads spreads where attributes are, and the last id of an object", () => {
	const scan = (markup) => templateIds(new Map([["page.astro", markup]]), ["page.astro"]);
	assert.deepEqual(scan('<div title="{...example}"></div>'), { ids: [], files: ["page.astro"], problems: [] });
	assert.deepEqual(scan(`<div {...{ title: 'a,id:"ghost",b' }}></div>`).ids, []);
	assert.deepEqual(scan(`<div {...{ title: 'a,id:"ghost",b' }}></div>`).problems, []);
	assert.deepEqual(scan('<div {...{ id: "first", id: "last" }}></div>').ids, ["last"]);
	assert.deepEqual(scan('<div {...{ id: "example" }}></div>').ids, ["example"]);
	assert.equal(scan("<div {...props}></div>").problems.length, 1, "an unknown spread is still a problem");
});

test("C minor 2: the build names raw HTML by its line in the file, front matter counted", async () => {
	const astroConfig = (await import(pathToFileURL(join(WEBSITE_ROOT, "astro.config.mjs")).href)).default;
	const directory = mkdtempSync(join(tmpdir(), "integration-r2-fc-lines-"));
	try {
		const file = join(directory, "learn/guide/en.md");
		mkdirSync(dirname(file), { recursive: true });
		const front = ["---", "id: guide", "locale: en", "title: Guide", "---", "", ""].join("\n");
		const body = `${LEAD}\n\n## Funding {#funding}\n\nText <em>here</em>.\n`;
		writeFileSync(file, `${front}${body}`);
		const renderer = await astroConfig.markdown.processor.createRenderer({ image: astroConfig.image, syntaxHighlight: astroConfig.markdown.syntaxHighlight });
		const line = `${front}${body}`.split("\n").findIndex((text) => text.includes("<em>")) + 1;
		await assert.rejects(() => renderer.render(body.trim(), { frontmatter: {}, fileURL: pathToFileURL(file) }), new RegExp(`line ${line}: "<em>"`));
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

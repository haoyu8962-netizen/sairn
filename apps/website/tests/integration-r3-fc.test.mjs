// Integration round 3 (feat/site-wave2-integration at 2fa56023, 2026-11-30), the F and C part: the closed list the
// coordination session gave this round, with every input of the Codex reviews int3-c.md, int3-f.md and int3-d.md
// that belongs to it. Each test failed on a copy of 2fa56023 (see
// docs/work-memory/sessions/2026-11-29-website-wave2-integration.md, 「集成第 3 轮返工：F 与 C 部分」); new functions are
// imported inside the tests, so the file also loads on that commit. The browser items (F blocking 3, F important 2)
// are in tests/built/locale-page-browser.test.mjs.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CheckerUsageError, checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { renderDraft, renderMarkdown } from "../scripts/content-rules/render.mjs";
import { catalogDeclarations } from "../src/lib/learn/catalog.ts";
import { splitTokens } from "../src/lib/learn/markdown.ts";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { factsSchema, learnSchema, marketQaSchema } from "../src/lib/learn/schema.ts";
import { manifestData } from "../src/lib/publication/manifest.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { dictionarySentenceProblems, shortTextProblems } from "./built/page-rules.mjs";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const RULES = loadRuleSet();
const NORMAL_EN = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
const FRONT_EN = NORMAL_EN.split("\n---\n")[0];
const QA_EN = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
const VALUE_IDS = ["brand.name", "fee.taker.base", "fee.maker.base"];

/** Checks `files` ({ name: text or JSON }) in a temporary directory; returns the problems of each file of `check`. */
async function run(files, { type = "learn", check = Object.keys(files).filter((name) => !name.startsWith("_")), against, facts } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "integration-r3-fc-"));
	try {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(directory, name)), { recursive: true });
			writeFileSync(join(directory, name), typeof text === "string" ? text : JSON.stringify(text, null, "\t"));
		}
		const result = await checkFiles({ type, files: check, cwd: directory, ruleSet: RULES, valueIds: VALUE_IDS, against, facts });
		return result.files;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
const problemsOf = async (files, options) => (await run(files, options)).map((file) => file.problems);
/** The valid English draft with `text` at its end. */
const ending = async (text) => (await problemsOf({ "en.md": `${NORMAL_EN.trimEnd()}\n\n${text}\n` }))[0];
/** The numbers the number rule reports, read off its messages. */
const written = (problems) => byRule(problems, "numbers").map((problem) => /number "([^"]+)"/.exec(problem.message)?.[1]);
const reported = async (text) => written(await ending(text));
/** The Q&A file with its first answer replaced (and its locale, for a translation). */
const qaWith = (a, extra = {}) => ({ ...QA_EN, ...extra, items: [{ ...QA_EN.items[0], a }, ...QA_EN.items.slice(1)] });
const qaProblems = async (a, extra = {}, name = "en.json") => (await problemsOf({ [name]: qaWith(a, extra) }, { type: "market-qa" }))[0];

// ---------------------------------------------------------------------------------------------------------------
// C blocking: inline code and code blocks are text the reader sees

test("C blocking: numbers in inline code and in a fenced code block are reported", async () => {
	assert.deepEqual(await reported("A fee of 987.65 percent applies."), ["987.65"], "the control in plain text");
	// The reviewer's two inputs.
	assert.deepEqual(await reported("A fee of `987.65` percent applies."), ["987.65"]);
	assert.deepEqual(await reported("A fee applies:\n\n```\n987.65 percent\n```"), ["987.65"]);
	// Each line of a code block is a line the reader sees; an indented code block and <kbd>-like inline code too.
	assert.deepEqual(await reported("```\nfirst 12\nsecond 34\n```"), ["12", "34"]);
	assert.deepEqual(await reported("An indented block:\n\n    rate 0.5"), ["0.5"]);
});

test("C blocking: forbidden wording and contract codes are read in code as well", async () => {
	assert.equal(byRule(await ending("Trade with `No KYC`."), "R12").length, 1);
	assert.equal(byRule(await ending("```\nNo KYC here\n```"), "R12").length, 1);
	// A contract code of the snapshot in code is a code, not a number; an unknown one is reported.
	assert.deepEqual(await ending("The market `xyz:TSM` follows a reference price."), []);
	assert.equal(byRule(await ending("The market `xyz:QQQZZ9` is listed."), "contracts").length, 1);
	// A value token in code is still a token: its value is not a written number.
	assert.deepEqual(await reported("The fee is `{{value:fee.taker.base}}`."), []);
});

// ---------------------------------------------------------------------------------------------------------------
// C important 1, F important 1: stale translations, one judgment for the checker and the build

const LEAD_EN = "This lead answers the question and names the subject.";
const LEAD_JA = "この導入の段落は質問に答え、主題を示します。";
const front = (locale, revision, translatedFrom) =>
	[
		"---",
		"id: fixture-stale",
		`locale: ${locale}`,
		locale === "en" ? "title: A stale translation test" : "title: 古い翻訳のテストです",
		locale === "en" ? "description: A draft whose sections changed." : "description: 節が変わった原稿です。",
		"keyPoints:",
		...(locale === "en" ? ["  - The first point.", "  - The second point.", "  - The third point."] : ["  - ひとつめの要点です。", "  - ふたつめの要点です。", "  - みっつめの要点です。"]),
		`revision: ${revision}`,
		...(translatedFrom === undefined ? [] : [`translatedFrom: ${translatedFrom}`]),
		"rules: [R1]",
		"claims: []",
		"answers: []",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
	].join("\n");
const sectionsEn = (anchors) => anchors.map((anchor) => `## Section ${anchor} {#${anchor}}\n\nText of the section.\n`).join("\n");
const sectionsJa = (anchors) => anchors.map((anchor) => `## 節 ${anchor} {#${anchor}}\n\n節の本文です。\n`).join("\n");
const englishDraft = (revision, anchors) => `${front("en", revision)}${LEAD_EN}\n\n${sectionsEn(anchors)}`;
const japaneseDraft = (translatedFrom, anchors) => `${front("ja", 1, translatedFrom)}${LEAD_JA}\n\n${sectionsJa(anchors)}`;
const fact = (id, anchors, { critical = true, numbers } = {}) => ({ id, critical, checkedOn: "2026-11-29", validUntil: "2027-02-27", anchors, dependsOn: [], ...(numbers ? { numbers } : {}) });
const table = (revision, criticalChangedInRevision, facts) => ({ key: "learn/fixture-stale", revision, criticalChangedInRevision, facts });

/** The checker's stale-unverifiable problems of the Japanese draft, with and without --against. */
async function checkerStale({ english, japanese, facts }) {
	const out = {};
	for (const against of [true, false]) {
		const [problems] = await problemsOf({ "_en.md": english, "_facts.json": facts, "ja.md": japanese }, { facts: "_facts.json", ...(against ? { against: "_en.md" } : {}) });
		out[against ? "against" : "alone"] = byRule(problems, "stale-unverifiable").length;
	}
	return out;
}

const NOW = new Date("2026-12-01T12:00:00Z");
const SNAPSHOT = { schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }] };
const LEDGER_RECORD = { publishedAt: "2026-11-20T06:00:00Z", revision: 1, valuesHash: "abcd", modifiedAt: null };

/** C's build on the same drafts and table: the Japanese page's eligibility, reason and place in published.json. */
async function buildStale({ english, japanese, facts }) {
	const entry = async (file, text) => {
		const [, yaml, body] = /^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/.exec(text);
		const data = Object.fromEntries(
			yaml
				.split("\n")
				.filter((line) => /^[a-zA-Z]+:/.test(line))
				.map((line) => {
					const [key, ...rest] = line.split(":");
					const value = rest.join(":").trim();
					return [key, /^\d+$/.test(value) ? Number(value) : value === "[]" ? [] : value === "false" ? false : value === "[R1]" ? ["R1"] : value];
				}),
		);
		const keyPoints = yaml.split("\n").filter((line) => line.startsWith("  - ")).map((line) => line.slice(4));
		return { id: `fixture-stale/${file}`, filePath: `tests/fixtures/content/learn/fixture-stale/${file}.md`, data: learnSchema.parse({ ...data, keyPoints }), body, rendered: { html: await renderMarkdown(body) } };
	};
	const result = buildContentReport({
		learn: [await entry("en", english), await entry("ja", japanese)],
		glossary: [],
		facts: [{ id: "learn/fixture-stale", filePath: "tests/fixtures/content/facts/learn/fixture-stale.json", data: factsSchema.parse(facts) }],
		pointers: [],
		values: { snapshot: SNAPSHOT },
		now: NOW,
		scope: "fixture",
		templateIds: TEMPLATE_IDS,
	});
	const ja = result.pages.find((page) => page.locale === "ja");
	const keys = new Set(result.pages.map((page) => page.key));
	const publication = await resolvePublication({
		providers: [{ id: "learn-fixtures", pages: () => result.pages, derived: () => catalogDeclarations(keys) }],
		ledger: { "learn/fixture-stale": { en: { ...LEDGER_RECORD, revision: facts.revision }, ja: LEDGER_RECORD } },
		mode: "build",
		now: NOW,
	});
	const manifest = manifestData(publication);
	return {
		eligible: ja.eligible,
		reason: ja.ineligibleReason,
		published: manifest.pages.some((page) => page.key === "learn/fixture-stale" && page.locale === "ja"),
		excluded: manifest.excluded.find((page) => page.key === "learn/fixture-stale" && page.locale === "ja")?.reason ?? null,
	};
}

test("C important 1: a stale translation the checker calls stale-unverifiable is suppressed by the build and leaves published.json", async () => {
	// The reviewer's input: fixture-c-other's English draft at revision 2 renames #where to #where-now; the Japanese
	// translation keeps #where and translatedFrom 1.
	const input = {
		english: englishDraft(2, ["what", "where-now"]),
		japanese: japaneseDraft(1, ["what", "where"]),
		facts: table(2, 1, [fact("F1", ["what"])]),
	};
	assert.deepEqual(await checkerStale(input), { against: 1, alone: 0 }, "the checker knows the English sections only with --against");
	assert.deepEqual(await buildStale(input), { eligible: false, reason: "stale-unverifiable", published: false, excluded: "stale-unverifiable" });
	// The control: the same translation with the current sections stays online, marked stale.
	const current = { ...input, japanese: japaneseDraft(1, ["what", "where-now"]) };
	assert.deepEqual(await checkerStale(current), { against: 0, alone: 0 });
	assert.deepEqual(await buildStale(current), { eligible: true, reason: null, published: true, excluded: null });
});

test("F important 1: a section renamed in English and kept under its old id is reported, whatever the critical facts anchor", async () => {
	// The reviewer's input: English revision 3, criticalChangedInRevision 3, the Japanese translation from revision 2
	// keeps the renamed section's old id; the only critical fact anchors another, unchanged section.
	const input = {
		english: englishDraft(3, ["stable", "renamed-new"]),
		japanese: japaneseDraft(2, ["stable", "renamed-old"]),
		facts: table(3, 3, [fact("F1", ["stable"], { numbers: ["1000"] })]),
	};
	assert.equal((await checkerStale(input)).against, 1);
	// The build suppresses it in any case; stale-critical comes first (translatedFrom 2 is below 3).
	assert.equal((await buildStale(input)).reason, "stale-critical");
	// Below criticalChangedInRevision or not, the same judgment: with the critical change at 2 the build says why.
	const later = { ...input, facts: table(3, 2, input.facts.facts) };
	assert.equal((await checkerStale(later)).against, 1);
	assert.deepEqual(await buildStale(later), { eligible: false, reason: "stale-unverifiable", published: false, excluded: "stale-unverifiable" });
});

test("F important 1: English adding a background section with a non-critical fact and no numbers leaves the translation online", async () => {
	// The reviewer's input: every anchor of the translation is still in the English draft.
	const input = {
		english: englishDraft(3, ["what", "where", "background"]),
		japanese: japaneseDraft(2, ["what", "where"]),
		facts: table(3, 1, [fact("F1", ["what"], { numbers: ["1000"] }), fact("F2", ["background"], { critical: false })]),
	};
	assert.deepEqual(await checkerStale(input), { against: 0, alone: 0 });
	assert.deepEqual(await buildStale(input), { eligible: true, reason: null, published: true, excluded: null });
	// A critical fact with numbers on the new section is one the translation cannot be checked against.
	const critical = { ...input, facts: table(3, 1, [fact("F1", ["what"]), fact("F2", ["background"], { numbers: ["5"] })]) };
	assert.deepEqual(await checkerStale(critical), { against: 1, alone: 1 });
	assert.equal((await buildStale(critical)).reason, "stale-unverifiable");
	// So is one without numbers, or with `numbers: []` (round 3 check, F important 3: contract §4.4 now says any
	// critical fact): the translation lacks the section the critical fact is about.
	for (const numbers of [undefined, []]) {
		const plain = { ...input, facts: table(3, 1, [fact("F1", ["what"]), fact("F2", ["background"], { numbers })]) };
		assert.deepEqual(await checkerStale(plain), { against: 1, alone: 1 }, JSON.stringify(numbers));
		assert.equal((await buildStale(plain)).reason, "stale-unverifiable", JSON.stringify(numbers));
	}
	// A non-critical fact on the new section still leaves it online (above).
});

test("C important 1: the checker and the build call the one judgment of src/lib/learn/stale.ts", async () => {
	const { staleUnverifiableReasons } = await import("../src/lib/learn/stale.ts");
	assert.deepEqual(staleUnverifiableReasons({ translatedFrom: 2, englishRevision: 2, translationAnchors: ["x"], englishAnchors: [], facts: [] }), [], "a current translation");
	assert.equal(staleUnverifiableReasons({ translatedFrom: 1, englishRevision: 2, translationAnchors: ["x"], englishAnchors: ["y"], facts: [] }).length, 1);
	assert.equal(staleUnverifiableReasons({ translatedFrom: 1, englishRevision: 2, translationAnchors: ["x"], englishAnchors: null, facts: [] }).length, 0);
	for (const file of ["scripts/content-rules/checker.mjs", "src/lib/learn/pages.ts"]) {
		assert.match(readFileSync(join(WEBSITE_ROOT, file), "utf8"), /import \{ staleUnverifiableReasons \} from "[./]+(?:src\/lib\/learn\/)?stale\.ts"/, file);
	}
	// The registry's reason code (work package B's interface): a provider may report it, and it is not one only the
	// registry computes.
	const types = readFileSync(join(WEBSITE_ROOT, "src/lib/publication/types.ts"), "utf8");
	assert.match(types.slice(types.indexOf("export type IneligibleReason"), types.indexOf("export const COMPUTED_REASONS")), /\| "stale-unverifiable"/);
	const { COMPUTED_REASONS } = await import("../src/lib/publication/types.ts");
	assert.ok(!COMPUTED_REASONS.includes("stale-unverifiable"));
});

// ---------------------------------------------------------------------------------------------------------------
// C important 3: a Q&A's raw HTML is the CommonMark judgment of an article

test("C important 3: a Q&A's question or answer is HTML exactly when Sätteri parses an HTML node, as in an article", async () => {
	const { rawHtmlIn } = await import("../src/lib/learn/html.ts");
	const inputs = ["<div title==value>", "x <y ≤ z > w", "Compare <日本語>.", "<x-café>Note</x-café>", "<x-東京>Note</x-東京>", "x <y and y stays positive.", "Q <b>A</b>", "<!-- note -->", "a < b", "<3", "<x-cafe>", "<é>"];
	for (const text of inputs) {
		const article = (await renderDraft(text, { file: join(WEBSITE_ROOT, "src/content/learn/x/en.md") })).rawHtml.length > 0;
		assert.equal(rawHtmlIn(text) !== null, article, `${text}: the article's judgment`);
	}
	// The reviewer's inputs, through C's schema and F's checker.
	const schemaRefuses = (a) => !marketQaSchema.safeParse(qaWith(a)).success;
	const checkerRefuses = async (a) => byRule(await qaProblems(a), "structure").some((problem) => /raw HTML/.test(problem.message));
	assert.equal(schemaRefuses("<div title==value>"), true);
	assert.equal(await checkerRefuses("<div title==value>"), true);
	for (const text of ["x <y ≤ z > w", "Compare <日本語>.", "A perpetual. <x-café>Note</x-café>", "A perpetual. <x-東京>Note</x-東京>"]) {
		assert.equal(schemaRefuses(text), false, `schema: ${text}`);
		assert.equal(await checkerRefuses(text), false, `checker: ${text}`);
		// Shown as written: the page prints the text (C's splitTokens(), which D's template reads) as text, so no element.
		assert.deepEqual(splitTokens(text), [{ text }], text);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// F blocking 1: value tokens in a link's title and an image's alt text and title

const LEAD = "Lead paragraph about the mark price.";
const learnData = (overrides = {}) =>
	learnSchema.parse({ id: "guide", locale: "en", title: "Guide", description: "A description.", keyPoints: ["One.", "Two.", "Three."], revision: 1, rules: [], claims: [], answers: [], related: [], nativeReviewed: false, ...overrides });

async function buildProblems(body) {
	const entry = { id: "guide/en", filePath: "src/content/learn/guide/en.md", data: learnData(), body, rendered: { html: await renderMarkdown(body) } };
	try {
		buildContentReport({
			learn: [entry],
			glossary: [],
			facts: [{ id: "learn/guide", filePath: "src/content/facts/learn/guide.json", data: factsSchema.parse({ key: "learn/guide", revision: 1, criticalChangedInRevision: 0, facts: [] }) }],
			pointers: [],
			values: { snapshot: SNAPSHOT },
			now: NOW,
			scope: "real",
			templateIds: TEMPLATE_IDS,
		});
		return [];
	} catch (error) {
		if (!(error instanceof ContentError)) throw error;
		return error.message.split("\n- ").slice(1);
	}
}

test("F blocking 1: a value token in a link title, an image's alt text or an image title fails the checker and the build", async () => {
	for (const text of [
		'Read [the risk](/risk/ "{{value:not.a.real.id}}").',
		'Read [the risk](/risk/ "{{value:fee.taker.base}}").',
		"![{{value:brand.name}}](/a.png)",
		'![A chart](/a.png "{{value:fee.maker.base}}")',
	]) {
		const [file] = await run({ "en.md": `${NORMAL_EN.trimEnd()}\n\n${text}\n` });
		assert.ok(byRule(file.problems, "values").some((problem) => /value token in the (?:title|alt text)/.test(problem.message)), `checker: ${text}: ${JSON.stringify(file.problems)}`);
		assert.ok((await buildProblems(`${LEAD}\n\n${text}\n`)).some((problem) => /value token in the (?:title|alt text)/.test(problem)), `build: ${text}`);
	}
	// A fee token in a title still makes the draft high-risk.
	const [fee] = await run({ "en.md": `${NORMAL_EN.trimEnd()}\n\nRead [the risk](/risk/ "{{value:fee.taker.base}}").\n` });
	assert.equal(fee.risk, "high");
	// The reviewer's translation input: the same title holding another token in the Japanese draft is reported too.
	const japanese = readFileSync(join(FIXTURES, "normal/ja.md"), "utf8");
	const [ja] = await run({ "ja.md": `${japanese.trimEnd()}\n\n[リスク](/risk/ "{{value:fee.maker.base}}")を読んでください。\n` });
	assert.ok(byRule(ja.problems, "values").some((problem) => /value token in the title/.test(problem.message)), JSON.stringify(ja.problems));
	// A title without a token, and a token in the text, are fine.
	assert.deepEqual(await ending('Read [the risk](/risk/ "The risk page").'), []);
});

// ---------------------------------------------------------------------------------------------------------------
// F blocking 2, D important 3: the exemption of a name or a code ends with the name

test("F blocking 2 and D important 3: a number or per cent sign right after a registered name or HIP-n is reported", async () => {
	// The reviewer's inputs.
	assert.deepEqual(await reported("The fee is S&P 500%."), ["500"]);
	assert.deepEqual(await reported("The fee is s&p 500 %."), ["500"]);
	assert.deepEqual(await reported("The index is S&P 500.5 today."), ["500.5"]);
	assert.deepEqual(await reported("Read about HIP-3.5 here."), ["3.5"]);
	for (const answer of ["The fee is S&P 500%.", "The fee is s&p 500 %."]) assert.ok(byRule(await qaProblems(answer), "numbers").length > 0, answer);
	// Other per cent and decimal signs, and a contract code of the snapshot.
	assert.deepEqual(await reported("Japan 225‰ and Korea 200٪ and NIFTY 50％."), ["225", "200", "50"]);
	assert.deepEqual(await reported("NIFTY 50,5 here."), ["50,5"]);
	assert.deepEqual(await reported("The code xyz:SP500.5 is no code."), ["500.5"]);
	// The names alone stay names.
	assert.deepEqual(await reported("HIP-3 markets follow the S&P 500, Japan 225 and xyz:SP500."), []);
	assert.deepEqual(await reported("The S&P 500. Then more."), []);
});

test("F blocking 2: a section that registers 0.5 does not let S&P 500.5 or HIP-3.5 through", async () => {
	const english = `${front("en", 1)}${LEAD_EN}\n\n## Worked example {#example}\n\nAssume 0.5 units. The index is S&P 500.5 and HIP-3.5 applies.\n`;
	const facts = table(1, 1, [fact("F1", ["example"], { numbers: ["0.5"] })]);
	const [problems] = await problemsOf({ "en.md": english, "_facts.json": facts }, { facts: "_facts.json" });
	assert.deepEqual(written(problems), ["500.5", "3.5"]);
});

test("F blocking 2: a true minus sign belongs to the number whatever comes before it", async () => {
	const english = (text) => `${front("en", 1)}${LEAD_EN}\n\n## Worked example {#example}\n\n${text}\n`;
	const facts = table(1, 1, [fact("F1", ["example"], { numbers: ["500"] })]);
	const check = async (text) => written((await problemsOf({ "en.md": english(text), "_facts.json": facts }, { facts: "_facts.json" }))[0]);
	assert.deepEqual(await check("The fee is USD 500."), [], "the registered number");
	// The reviewer's input, and the other minus signs.
	assert.deepEqual(await check("The fee is USD−500."), ["−500"]);
	assert.deepEqual(await check("The fee is USD −500."), ["−500"]);
	assert.deepEqual(await check("The fee is USD﹣500."), ["−500"]);
	assert.deepEqual(await check("The fee is USD－500."), ["−500"]);
	// An ASCII hyphen after a letter is still a hyphen: HIP-3 and USD-500 read 500.
	assert.deepEqual(await check("HIP-3 and USD-500."), []);
});

test("F blocking 2: a fact table needs a revision, and only a critical fact's numbers allow a number", async () => {
	const english = `${front("en", 1)}${LEAD_EN}\n\n## Worked example {#example}\n\nAssume 500 units.\n`;
	const facts = (extra) => ({ key: "learn/fixture-stale", criticalChangedInRevision: 1, facts: [fact("F1", ["example"], extra)] });
	// No revision: a usage error (exit 2), with or without criticalChangedInRevision.
	for (const table of [facts({ numbers: ["500"] }), { ...facts({ numbers: ["500"] }), criticalChangedInRevision: undefined }]) {
		await assert.rejects(
			() => problemsOf({ "en.md": english, "_facts.json": table }, { facts: "_facts.json" }),
			(error) => error instanceof CheckerUsageError && /no "revision"/.test(error.message),
		);
	}
	// The reviewer's inputs: no numbers, and 500 in the condition or the value.
	const check = async (fields) => written((await problemsOf({ "en.md": english, "_facts.json": { ...facts(), revision: 1, facts: [{ ...fact("F1", ["example"]), ...fields }] } }, { facts: "_facts.json" }))[0]);
	assert.deepEqual(await check({}), ["500"]);
	assert.deepEqual(await check({ condition: "Assume 500 units" }), ["500"]);
	assert.deepEqual(await check({ value: "500" }), ["500"]);
	assert.deepEqual(await check({ condition: "500", value: "500", numbers: [] }), ["500"]);
	assert.deepEqual(await check({ numbers: ["500"] }), [], "the numbers field allows it");
	assert.deepEqual(await check({ numbers: ["500"], critical: false }), ["500"], "a fact that is not critical allows nothing");
});

// ---------------------------------------------------------------------------------------------------------------
// D important 4: a contract code next to Han characters or kana

test("D important 4: a contract code right next to kana or Han characters is the code", async () => {
	// The reviewer's inputs, as Q&A answers in their languages.
	const ja = await qaProblems("xyz:SP500の価格は何ですか。", { locale: "ja", translatedFrom: 1 }, "ja.json");
	assert.deepEqual(byRule(ja, "numbers"), [], JSON.stringify(ja));
	assert.deepEqual(byRule(ja, "contracts"), []);
	const zh = await qaProblems("合约xyz:SP500参考什么？", { locale: "zh-Hans", translatedFrom: 1 }, "zh-hans.json");
	assert.deepEqual(byRule(zh, "numbers"), [], JSON.stringify(zh));
	assert.deepEqual(byRule(zh, "contracts"), []);
	// A code that runs on into ASCII letters or digits is another code, not xyz:SP500.
	for (const text of ["xyz:SP500X の価格です。", "axyz:SP500 の価格です。"]) {
		const problems = await qaProblems(text, { locale: "ja", translatedFrom: 1 }, "ja.json");
		assert.equal(byRule(problems, "contracts").length, 1, `${text}: ${JSON.stringify(problems)}`);
		assert.ok(byRule(problems, "numbers").length > 0, `${text}: its digits are no exempt code`);
	}
	// In a draft too.
	assert.deepEqual(await reported("The code xyz:SP500 is listed."), []);
});

// ---------------------------------------------------------------------------------------------------------------
// F important 4: Spanish, French and German short sentences that look English

test("F important 4: natural short sentences of Spanish, French and German pass; English ones are still refused", () => {
	// The reviewer's inputs.
	for (const [locale, sentence] of [
		["es", "Riesgo de pérdida total."],
		["fr", "Risque de perte totale."],
		["de", "Hebelwirkung kann Verluste verstärken."],
		// Natural variants of the restricted-location notice.
		["fr", "Indisponible aux États-Unis."],
		["fr", "Service non proposé aux résidents des États-Unis."],
		["de", "In Sperrgebieten nicht verfügbar."],
		["de", "Für Nutzer in den USA gesperrt."],
	]) {
		assert.deepEqual(shortTextProblems(locale, sentence), [], `${locale}: ${sentence}`);
	}
	// The three English sentences of round 2, and the round 1 ones, in each language.
	for (const locale of ["es", "fr", "de"]) {
		for (const sentence of ["Trading on margin magnifies losses.", "Margin trading magnifies losses.", "Perpetual trading involves financial risks."]) {
			assert.ok(shortTextProblems(locale, sentence).length > 0, `${locale}: ${sentence}`);
		}
	}
	// More English function words than its own: "the" and "of" against one "de".
	assert.ok(shortTextProblems("es", "The risk of the pérdida de margen.").length > 0);
	// Through the dictionary check the dist tests run: risk.sentence replaced in each common dictionary.
	for (const [locale, sentence] of [
		["es", "Riesgo de pérdida total."],
		["fr", "Risque de perte totale."],
		["de", "Hebelwirkung kann Verluste verstärken."],
	]) {
		const file = { es: "es", fr: "fr", de: "de" }[locale];
		const dictionary = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/i18n/ui/common", `${file}.json`), "utf8"));
		const english = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
		assert.deepEqual(dictionarySentenceProblems(locale, { ...dictionary, "risk.sentence": sentence }, english), [], `${locale}: ${sentence}`);
		assert.ok(dictionarySentenceProblems(locale, { ...dictionary, "risk.sentence": "Trading on margin magnifies losses." }, english).length > 0, locale);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// The Codex check of round 3 (2026-11-30): the (a) items of C and F

test("round 3 check, F blocking 1 and D important 1: a grouped number, a small full stop, or white space and an invisible character before a per cent sign continue a name's number", async () => {
	// The reviewers' inputs: a grouping space (U+202F), a small full stop (U+FE52); a no-break space and a word joiner
	// before the per cent sign, in an article and in a Q&A answer.
	assert.deepEqual(await reported("The index S&P 500 000 rose."), ["500 000"]);
	assert.deepEqual(await reported("The index S&P 500﹒5 rose."), ["500.5"]);
	assert.deepEqual(await reported("The fee is S&P 500&#160;&#x2060;%."), ["500"]);
	for (const answer of ["The fee is S&P 500&#160;&#x2060;%.", "The fee is xyz:SP500&#160;&#x2060;％."]) {
		assert.ok(byRule(await qaProblems(answer), "numbers").length > 0, answer);
	}
	// In a worked example whose fact registers only the tail, the whole number is still read.
	const english = (text) => `${front("en", 1)}${LEAD_EN}\n\n## Worked example {#example}\n\n${text}\n`;
	const check = async (text, numbers) => written((await problemsOf({ "en.md": english(text), "_facts.json": table(1, 1, [fact("F1", ["example"], { numbers })]) }, { facts: "_facts.json" }))[0]);
	assert.deepEqual(await check("The index S&P 500 000 rose.", ["0"]), ["500 000"]);
	assert.deepEqual(await check("The index S&P 500﹒5 rose.", ["0.5"]), ["500.5"]);
	// The names alone, and a later number of four digits, stay apart.
	assert.deepEqual(await reported("The S&P 500 2025 outlook."), ["2025"]);
	assert.deepEqual(await reported("HIP-3 markets follow the S&P 500 index."), []);
	// However many invisible characters stand between (round 3 re-check: 65 word joiners passed a 64-character scan).
	assert.deepEqual(await reported(`The fee is S&P 500${"\u2060".repeat(65)}%.`), ["500"]);
	assert.ok(byRule(await qaProblems(`The fee is S&P 500${"&#x2060;".repeat(65)}%.`), "numbers").length > 0);
});

test("round 3 check, F important 2: a malformed value token in a link title or an image's alt text is reported as values", async () => {
	for (const text of ['[risk](/risk/ "{{value: fee.taker.base }}")', '![{{value:brand name}}](/a.png)', '![x](/a.png "{{value:fee.taker.base")']) {
		const [file] = await run({ "en.md": `${NORMAL_EN.trimEnd()}\n\n${text}\n` });
		assert.ok(byRule(file.problems, "values").some((problem) => /title|alt text/.test(problem.message)), `${text}: ${JSON.stringify(file.problems)}`);
	}
	// A brace that starts no token in a link address is still data.
	const [plain] = await run({ "en.md": `${NORMAL_EN.trimEnd()}\n\n[Braces as data](/blog/?q=%7B%7B)\n` });
	assert.deepEqual(byRule(plain.problems, "values"), []);
});

test("round 3 check, C important 1: a Q&A's indentation does not turn raw HTML into a code block for the checker", async () => {
	const { rawHtmlIn } = await import("../src/lib/learn/html.ts");
	for (const a of ["    <div title==value>", "\t<!-- note -->", "A perpetual.\n    <div title==value>", "\u00a0<div title==value>", "\u00a0\u00a0\u00a0\u00a0<!-- note -->"]) {
		assert.notEqual(rawHtmlIn(a), null, JSON.stringify(a));
		assert.equal(marketQaSchema.safeParse(qaWith(a)).success, false, `schema: ${JSON.stringify(a)}`);
		assert.ok(byRule(await qaProblems(a), "structure").some((problem) => /raw HTML/.test(problem.message)), `checker: ${JSON.stringify(a)}`);
	}
	// Plain text with indentation stays plain text.
	assert.equal(rawHtmlIn("    x <y and y stays positive."), null);
});

test("round 3 check, F important 4: natural Spanish and French sentences with letters of their own pass the residual English check", () => {
	for (const [locale, sentence] of [
		["es", "Atención, operar implica pérdidas potencialmente graves."],
		["fr", "Attention, levier élevé, pertes graves voire totales possibles."],
		["de", "Achtung, gehebelter Handel führt möglicherweise zu großen Verlusten."],
	]) {
		assert.deepEqual(shortTextProblems(locale, sentence), [], `${locale}: ${sentence}`);
	}
	for (const locale of ["es", "fr", "de"]) {
		assert.ok(shortTextProblems(locale, "Perpetual contracts can result in a total loss of margin.").length > 0, locale);
	}
	// The same sentences with their accents decomposed (NFD) read the same (round 3 re-check).
	for (const [locale, sentence] of [
		["es", "Atención, operar implica pérdidas potencialmente graves."],
		["fr", "Attention, levier élevé, pertes graves voire totales possibles."],
		["es", "Riesgo de pérdida total."],
	]) {
		assert.deepEqual(shortTextProblems(locale, sentence.normalize("NFD")), [], `${locale} NFD: ${sentence}`);
	}
});

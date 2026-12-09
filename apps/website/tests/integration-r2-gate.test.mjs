// Integration round 2, independent gate (feat/site-wave2-integration at d1fc88a7, 2026-11-30): the reviewers' inputs
// of reviews/int2-b.md, int2-c.md, int2-d.md and int2-f.md were rerun on the merged code, each with a new input of the
// same kind. Three kinds failed and are fixed here (each test below failed on a copy of d2a2a6a2 and of d1fc88a7):
//   - a link's or an image's `title` and an image's `alt` are text the reader sees (a tooltip; the text in the image's
//     place and what a screen reader reads), but the checker read neither: `[risk](/risk/ "No KYC 500")` and
//     `![No KYC 2025](/a.png)` passed the number rule and R12;
//   - the wording rules did not read compatibility characters: full-width `Ｎｏ ＫＹＣ` passed R12 (as `N&#847;o KYC`
//     did before round 2);
//   - R4 and R5 on built market pages matched the raw text: `２４/７`, `٢٤/٧` and `24&#8203;/7` passed R4, `×２５`,
//     `×٢٥` and `×&#8203;25` passed R5.
// The other new inputs passed on the merged code; they are kept below so they stay that way.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { renderDraft } from "../scripts/content-rules/render.mjs";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import * as qa from "../src/lib/markets/qa.ts";
import { parseHtml } from "./built/html.mjs";
import { closedPricingProblems, leverageProblems, RULE_SENTENCES } from "./markets-html-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const RULES = loadRuleSet();
const NORMAL_EN = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
const QA_EN = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
const VALUE_IDS = ["brand.name", "fee.taker.base", "fee.maker.base"];

async function run(files, { type = "learn" } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "integration-r2-gate-"));
	try {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(directory, name)), { recursive: true });
			writeFileSync(join(directory, name), typeof text === "string" ? text : JSON.stringify(text, null, "\t"));
		}
		const result = await checkFiles({ type, files: Object.keys(files), cwd: directory, ruleSet: RULES, valueIds: VALUE_IDS });
		return result.files[0].problems;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
const ending = (text) => run({ "en.md": `${NORMAL_EN.trimEnd()}\n\n${text}\n` });
const reported = async (text) => byRule(await ending(text), "numbers").map((problem) => /number "([^"]+)"/.exec(problem.message)?.[1]);
const qaWith = (a, q) => ({ ...QA_EN, items: [{ ...QA_EN.items[0], a, ...(q === undefined ? {} : { q }) }, ...QA_EN.items.slice(1)] });
const qaProblems = (a, q) => run({ "en.json": qaWith(a, q) }, { type: "market-qa" });
const BODY = NORMAL_EN.split("---\n").slice(2).join("---\n").trim();
const DRAFT = join(tmpdir(), "learn/gate-article/en.md");

// ---------------------------------------------------------------------------------------------------------------
// Fixed: title and alt text

test("gate: a link's or an image's title and an image's alt are read by the number rule and R12", async () => {
	assert.deepEqual(await ending("Read [the risk page](/risk/)."), [], "a link without a title passes");
	assert.deepEqual(await reported('Read [the risk page](/risk/ "500 units").'), ["500"]);
	assert.deepEqual(await reported("![chart 2025](/a.png)"), ["2025"]);
	assert.deepEqual(await reported('![chart](/a.png "Q3 of 2026")'), ["3", "2026"]);
	for (const text of ['Read [the risk page](/risk/ "No KYC needed").', "![No KYC needed](/a.png)", 'Read [the risk page](/risk/ "Guaranteed profit").']) {
		assert.ok(byRule(await ending(text), "R12").length > 0, text);
	}
	// The sentence around the link is not split by the title: "Guaranteed [profit](…)" is still one claim.
	assert.ok(byRule(await ending('Guaranteed [profit](/risk/ "Read this").'), "R12").length > 0);
});

// ---------------------------------------------------------------------------------------------------------------
// Fixed: compatibility characters in the wording rules

test("gate: the wording rules read full-width and other compatibility characters as NFKC does", async () => {
	for (const text of ["Ｎｏ ＫＹＣ needed.", "ｎｏ kyc needed.", "No　KYC needed.", "N&#847;o KYC needed.", "N&#x3164;o KYC needed."]) {
		assert.ok(byRule(await ending(text), "R12").length > 0, text);
	}
	assert.deepEqual(await ending("Plain words."), []);
});

// ---------------------------------------------------------------------------------------------------------------
// Fixed: R4 and R5 on built market pages

const feesPage = (fees) =>
	parseHtml(
		`<main data-market-page data-market-coin="xyz:SKHX" data-cta-group><section id="how-it-works"><p data-closed-pricing>${RULE_SENTENCES.en.closedPricing}</p></section><section id="fees" aria-labelledby="fees-title"><h2 id="fees-title">Fees</h2>${fees}</section></main>`,
	);

test("gate: R4 reads full-width digits, digits of other scripts and invisible characters", () => {
	for (const text of ["<p>24/7 trading</p>", "<p>２４/７ trading</p>", "<p>٢٤/٧ trading</p>", "<p>24&#8203;/7 trading</p>", "<p>Open 24 / 7</p>", "<table><tr><td>Hours</td><td>24/7</td></tr></table>"]) {
		assert.match(closedPricingProblems(feesPage(text), { locale: "en" }).join("\n"), /R4: the block/, text);
	}
	assert.deepEqual(closedPricingProblems(feesPage("<p>Fees are per trade.</p>"), { locale: "en" }), []);
});

test("gate: R5 reads full-width digits, digits of other scripts and invisible characters", () => {
	for (const [text, expected] of [["×２５", "×25"], ["×٢٥", "×25"], ["×&#8203;25", "×25"], ["ｘ25 leverage", "x25"], ["(×25)", "×25"], ["25 x leverage", "25 x"]]) {
		assert.match(leverageProblems(feesPage(`<p>${text}</p>`)).join("\n"), new RegExp(`R5: "${expected}"`), text);
	}
	for (const text of ["max25 orders", "xyz:SKHX", '<span data-fee-factor="">×0.1</span>']) {
		assert.deepEqual(leverageProblems(feesPage(`<p>${text}</p>`)), [], text);
	}
});

// ---------------------------------------------------------------------------------------------------------------
// New inputs that passed on the merged code

test("gate: numbers written in other ways are reported; registered names pass", async () => {
	for (const [text, expected] of [
		["Assume «42» units.", ["42"]],
		["Assume ‘12’ units.", ["12"]],
		["Assume ′88 units.", ["88"]],
		['Assume "７" units.', ["7"]],
		["Assume 5&#847;00 units.", ["500"]],
		["Assume &#53;&#48; units.", ["50"]],
		["The fee is {{value:fee.taker.base}}7 here.", ["7"]],
		["See [30 days](/risk/).", ["30"]],
		["| A | B |\n|---|---|\n| x | 77 |", ["77"]],
		["7) Seven.", ["7"]],
		["Step two: HIP-31 is new.", ["31"]],
		["What does S&P 5001 track?", ["5001"]],
		["It is ௫ units.", ["5"]],
		["### Scope **{#500}**", ["500"]],
		["#### Scope *{#25%}*", ["25"]],
		["What does S&P 500 track?", []],
		["这是HIP-3的市场。", []],
	]) {
		assert.deepEqual(await reported(text), expected, text);
	}
});

test("gate: explicit anchors below H2 follow the H2 rules", async () => {
	for (const text of ["### Extra {#what-is-a-perpetual}", "### Extra {#UPPER}", "#### Deep {#how-funding-works}", "###### Six {#Bad_ID}", "### Trade {#trade}"]) {
		assert.ok(byRule(await ending(text), "structure").length > 0, text);
	}
});

test("gate: raw HTML of every kind in a draft is refused by the checker and found by the build's processor", async () => {
	for (const text of [
		"<details><summary>x</summary>y</details>",
		"<svg><text>a</text></svg>",
		"Text <img src=x> here.",
		"Text <a href=/risk/>link</a> here.",
		"</div>",
		"<!DOCTYPE html>",
		"<?php echo 1; ?>",
		"<![CDATA[ x ]]>",
		"Line<br>break",
		"<SCRIPT>alert(1)</SCRIPT>",
		"<my-el/>",
		'Text <span\nclass="x">y</span>.',
		"| A | B |\n|---|---|\n| <b>x</b> | y |",
		"[<em>x</em>](/risk/)",
		"## Title <em>x</em> {#title-x}",
		"- item <kbd>K</kbd>",
		"> quote <u>u</u>",
		"<!-- note -->",
		'Text <abbr data-note="x">y</abbr>.',
	]) {
		const problems = await ending(text);
		assert.ok(problems.some((problem) => problem.rule === "structure" && /HTML/i.test(problem.message)), `checker: ${text}`);
		assert.ok((await renderDraft(`${BODY}\n\n${text}\n`, { file: DRAFT })).rawHtml.length > 0, `build: ${text}`);
	}
	// Text that only looks like HTML is no HTML for either.
	for (const text of ["`<b>` and &lt;b&gt; and a < b > c", "Text <x-café>y</x-café>."]) {
		assert.ok(!(await ending(text)).some((problem) => /HTML/i.test(problem.message)), `checker: ${text}`);
		assert.equal((await renderDraft(`${BODY}\n\n${text}\n`, { file: DRAFT })).rawHtml.length, 0, `build: ${text}`);
	}
});

test("gate: a Q&A's numbers, HTML, invisible text and derived ids agree between the checker and the build", async () => {
	const schemaFails = (data) => !marketQaSchema.safeParse(data).success;
	const buildFails = (data) => qa.marketQaProblems([{ ...data, source: null }], new Set([data.market])).length > 0;
	for (const answer of ["The tier is «30».", "The tier is “７”."]) {
		assert.ok(byRule(await qaProblems(answer), "numbers").length > 0, answer);
	}
	// <Ω> is text since integration round 3 (C important 3: CommonMark's judgment, an article's): see below.
	for (const answer of ["a<b>c"]) {
		assert.ok(byRule(await qaProblems(answer), "structure").length > 0, `checker: ${answer}`);
		assert.ok(schemaFails(qaWith(answer)) && buildFails(qaWith(answer)), `build: ${answer}`);
	}
	for (const answer of ["x <y and y stays positive.", "Shown as &lt;b&gt; text.", "A &copy; B &amp; C.", "A perpetual. <Ω>Note</Ω>"]) {
		assert.deepEqual(await qaProblems(answer), [], `checker: ${answer}`);
		assert.ok(!schemaFails(qaWith(answer)) && !buildFails(qaWith(answer)), `build: ${answer}`);
	}
	for (const [answer, question] of [["ㅤ"], ["&shy;&#x2060;"], ["It follows a price.", "͏"]]) {
		assert.ok(byRule(await qaProblems(answer, question), "structure").length > 0, `checker: ${JSON.stringify([answer, question])}`);
		assert.ok(buildFails(qaWith(answer, question)), `build: ${JSON.stringify([answer, question])}`);
	}
	const withAnchors = (anchors) => ({ ...QA_EN, items: anchors.map((anchor, index) => ({ ...QA_EN.items[index % 2], anchor, group: `g.${index}` })) });
	const colliding = withAnchors(["qa-x", "qa-x-title"]);
	assert.ok(byRule(await run({ "en.json": colliding }, { type: "market-qa" }), "structure").length > 0);
	assert.ok(buildFails(colliding));
	const apart = withAnchors(["qa-questions", "qa-y"]);
	assert.deepEqual(await run({ "en.json": apart }, { type: "market-qa" }), []);
	assert.ok(!buildFails(apart));
});

// Merge of the integration branch's round 3 rework (feat/site-wave2-int-fc b477348a and feat/site-wave2-int-db
// 3d23bf5b into feat/site-wave2-integration, 2026-11-30): where the two parts meet.
//   - raw HTML in a market Q&A: C's schema, F's checker and D's catalog check (src/lib/markets/qa.ts) call the one
//     CommonMark judgment, C's rawHtmlIn() (an HTML node of the Markdown tree Sätteri parses, as in an article). The
//     F and C part left D's catalog on a pattern of CommonMark's inline tags, so the catalog alone let the reviewer's
//     HTML block <div title==value> through (the schema runs first in a real build, so a build still failed);
//   - the numbers of a market Q&A's answer are read as an article's are since round 3 (int3-c.md C blocking, int3-f.md
//     F blocking 2, int3-d.md D important 3 and 4): text written as code is text the reader sees (a Q&A is plain
//     text, so the backticks show too), a name's or a code's exemption ends with the name, a true minus sign always
//     belongs to the number, and a contract code next to Han characters or kana is the code;
//   - the release files: every product check that reads published.json, objects.json or fixture-pages.json reads them
//     through readReleaseFiles() (integrations/release-files.mjs), which refuses two generations (shared contract §7).
// The built side of stale-unverifiable (C's fixture build with the reviewer's input of C important 1, the plan, and
// published.json's excluded list) is tests/built/integration-r3-stale.test.mjs.
// Each test that fixes something failed on a copy of the merge before the fix (15033427) and on a copy of 2fa56023;
// see docs/work-memory/sessions/2026-11-29-website-wave2-integration.md, 「集成第 3 轮返工：合回集成分支」.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { withoutContractCodes } from "../scripts/content-rules/market-pages.mjs";
import { rawHtmlIn } from "../src/lib/learn/html.ts";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import * as qa from "../src/lib/markets/qa.ts";
import { testCatalogInput } from "./market-qa-files.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QA_EN = JSON.parse(readFileSync(join(WEBSITE_ROOT, "tests/fixtures/check-content/qa/en.json"), "utf8"));
const RULES = loadRuleSet();

const item = (anchor, q, a) => ({ group: `review.${anchor}`, anchor, q, a });

/** D's catalog check alone (no schema first) on BTC's English Q&A with one item; its message, or null. */
function catalogRefuses(q, a) {
	const files = [{ market: "BTC", locale: "en", revision: 1, rules: [], claims: [], items: [item("qa-one", q, a)], source: { id: "btc/en", filePath: "src/content/market-qa/btc/en.json" } }];
	try {
		buildMarketCatalog({ ...testCatalogInput(false), qa: qa.marketQaLookup(files), qaFiles: files });
	} catch (error) {
		return error.message;
	}
	return null;
}

/** The checker's problems for the fixture Q&A with its first answer replaced (a translation with `extra`). */
async function qaProblems(a, extra = {}, name = "en.json") {
	const directory = mkdtempSync(join(tmpdir(), "integration-r3-merge-"));
	try {
		const file = { ...QA_EN, ...extra, items: [{ ...QA_EN.items[0], a }, ...QA_EN.items.slice(1)] };
		writeFileSync(join(directory, name), JSON.stringify(file, null, "\t"));
		const result = await checkFiles({ type: "market-qa", files: [name], cwd: directory, ruleSet: RULES, valueIds: ["brand.name", "fee.taker.base", "fee.maker.base"] });
		return result.files[0].problems;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}
const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);
/** The numbers the checker reports in the Q&A answer, read off its message ("writes the number 500.5, 3.5"). */
const numbersIn = async (a, extra, name) =>
	byRule(await qaProblems(a, extra, name), "numbers").flatMap((problem) => /writes the number (.+?); /.exec(problem.message)?.[1].split(", ") ?? []);

// ---------------------------------------------------------------------------------------------------------------
// Raw HTML: one judgment in C's schema, F's checker and D's catalog

test("D's catalog check refuses a Q&A exactly when C's rawHtmlIn() finds HTML, the reviewer's inputs included", async () => {
	// int3-c.md C important 3: an HTML block is HTML; an unclosed `<`, a CJK name and a non-ASCII tag name are text.
	const cases = [
		["<div title==value>", true],
		["x <y ≤ z > w", false],
		["Compare <日本語>.", false],
		["A perpetual. <x-café>Note</x-café>", false],
		["A perpetual. <x-東京>Note</x-東京>", false],
		["Q <b>A</b>", true],
		["<!-- note -->", true],
		["x <y and y stays positive.", false],
	];
	for (const [text, html] of cases) {
		assert.equal(rawHtmlIn(text) !== null, html, `rawHtmlIn: ${text}`);
		assert.equal(/holds HTML/.test(catalogRefuses("What is it?", text) ?? ""), html, `D's catalog: ${text}`);
		assert.equal(!marketQaSchema.safeParse({ ...QA_EN, items: [{ ...QA_EN.items[0], a: text }, QA_EN.items[1]] }).success, html, `C's schema: ${text}`);
		assert.equal(byRule(await qaProblems(text), "structure").some((problem) => /raw HTML/.test(problem.message)), html, `F's checker: ${text}`);
	}
	// The catalog names what it found, the HTML block included.
	assert.match(catalogRefuses("What is it?", "<div title==value>"), /the answer of qa-one holds HTML \("<div title==value>/);
});

test("D's catalog check has no raw HTML pattern of its own any more", () => {
	const source = readFileSync(join(WEBSITE_ROOT, "src/lib/markets/qa.ts"), "utf8");
	assert.match(source, /import \{ rawHtmlIn, UNSEEN \} from "\.\.\/learn\/html\.ts";/);
	assert.doesNotMatch(source, /RAW_HTML_IN_/);
	assert.doesNotMatch(readFileSync(join(WEBSITE_ROOT, "src/lib/learn/html.ts"), "utf8"), /RAW_HTML_IN_QA/, "the alias kept for D until the merge is gone");
});

// ---------------------------------------------------------------------------------------------------------------
// The numbers of a Q&A answer: code, the end of a name's exemption, true minus signs, codes next to Han and kana

test("a Q&A answer: numbers written as code are numbers the reader sees", async () => {
	// int3-c.md C blocking, as a Q&A answer: the backticks are printed too (a Q&A is plain text).
	assert.deepEqual(await numbersIn("A fee of `987.65` percent applies."), ["987.65"]);
	assert.deepEqual(await numbersIn("A fee applies:\n```\n987.65 percent\n```"), ["987.65"]);
	assert.equal(byRule(await qaProblems("Trade with `No KYC`."), "R12").length, 1);
	// A contract code of the snapshot in backticks is still the code.
	assert.deepEqual(await numbersIn("The market `xyz:TSM` follows a reference price."), []);
});

test("a Q&A answer: a name's or a code's exemption ends with the name, and a true minus sign is the number's", async () => {
	// int3-f.md F blocking 2 and int3-d.md D important 3, as Q&A answers.
	assert.deepEqual(await numbersIn("The index is S&P 500.5 today."), ["500.5"]);
	assert.deepEqual(await numbersIn("Read about HIP-3.5 here."), ["3.5"]);
	assert.deepEqual(await numbersIn("The code xyz:SP500.5 is no code."), ["500.5"]);
	assert.deepEqual(await numbersIn("Japan 225‰ here."), ["225"]);
	assert.deepEqual(await numbersIn("NIFTY 50,5 here."), ["50,5"]);
	for (const minus of ["−", "﹣", "－", "&#8722;"]) assert.deepEqual(await numbersIn(`The fee is USD${minus}500.`), ["−500"], minus);
	// The names and codes alone stay names.
	assert.deepEqual(await numbersIn("HIP-3 markets follow the S&P 500 and xyz:SP500."), []);
});

test("a Q&A answer: a contract code next to Han characters or kana is the code, in the checker and in D's R5 text", async () => {
	// int3-d.md D important 4, the reviewer's inputs.
	assert.deepEqual(await numbersIn("xyz:SP500の価格は何ですか。", { locale: "ja", translatedFrom: 1 }, "ja.json"), []);
	assert.deepEqual(await numbersIn("合约xyz:SP500参考什么？", { locale: "zh-Hans", translatedFrom: 1 }, "zh-hans.json"), []);
	// D's market rules read CONTRACT_CODE_PATTERN too: the code next to Han characters is blanked before R5 reads.
	assert.equal(withoutContractCodes("合约xyz:SP500参考什么？", { coins: ["xyz:SP500"] }), "合约 参考什么？");
	assert.equal(withoutContractCodes("xyz:SP500の価格", { coins: ["xyz:SP500"] }), " の価格");
});

// ---------------------------------------------------------------------------------------------------------------
// The release files: every product check reads them through readReleaseFiles()

test("no product check parses a release file on its own; they read the three through readReleaseFiles()", () => {
	const files = [
		...readdirSync(join(WEBSITE_ROOT, "tests/built")).filter((name) => name.endsWith(".mjs")).map((name) => `tests/built/${name}`),
		"tests/i18n-site-checks.mjs",
		...readdirSync(join(WEBSITE_ROOT, "scripts")).filter((name) => name.endsWith(".mjs")).map((name) => `scripts/${name}`),
	];
	const ownRead = /JSON\.parse\(\s*readFileSync\([^;]*?(?:published|objects|fixture-pages)\.json/;
	const offenders = files.filter((file) => ownRead.test(readFileSync(join(WEBSITE_ROOT, file), "utf8")));
	assert.deepEqual(offenders, []);
	for (const file of ["tests/built/page-types.mjs", "tests/i18n-site-checks.mjs", "tests/built/integration-site.test.mjs"]) {
		assert.match(readFileSync(join(WEBSITE_ROOT, file), "utf8"), /import \{ readReleaseFiles \} from "[./]+integrations\/release-files\.mjs";/, file);
	}
});

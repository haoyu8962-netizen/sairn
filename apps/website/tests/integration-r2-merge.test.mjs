// Merge of the integration branch's round 2 rework (feat/site-wave2-int-fc 00e962d1 and feat/site-wave2-int-db
// b982bebe into feat/site-wave2-integration, 2026-11-30): where the two parts meet, the build (C's marketQaSchema, then
// D's catalog check in src/lib/markets/qa.ts) and F's checker decide a market Q&A the same way.
//   - raw HTML: one judgment. D's own `<` + letter rule refused "x <y and y stays positive.", which the schema and
//     the checker let through. Since the merge of round 3 all three call C's rawHtmlIn() (an HTML node of the
//     Markdown tree Sätteri parses, as in an article's body);
//   - visible text and the ids the template derives: D's catalog refused a question or an answer that shows nothing
//     (U+200B, &#8203;, &nbsp;: C's splitTokens() now decodes character references) and anchors whose derived ids
//     collide (qa-x next to qa-x-title); the checker passed both, so a draft it accepted failed the build.
// Each test failed on a copy of the merge before these fixes (a1bfc40c; see
// docs/work-memory/sessions/2026-11-29-website-wave2-integration.md). The built side (the page shows "A © B & C."
// and "x <y and y stays positive.") is in tests/market-pages-build.test.mjs.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet, ruleSourceDigests } from "../scripts/content-rules/checker.mjs";
import { rawHtmlIn } from "../src/lib/learn/html.ts";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import * as qa from "../src/lib/markets/qa.ts";
import { testCatalogInput } from "./market-qa-files.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const QA_EN = JSON.parse(readFileSync(join(WEBSITE_ROOT, "tests/fixtures/check-content/qa/en.json"), "utf8"));
const RULES = loadRuleSet();

/** The checker's structure problems for the fixture Q&A with `items`. */
async function checkerStructure(items) {
	const directory = mkdtempSync(join(tmpdir(), "integration-r2-merge-"));
	try {
		writeFileSync(join(directory, "en.json"), JSON.stringify({ ...QA_EN, items }, null, "\t"));
		const result = await checkFiles({ type: "market-qa", files: ["en.json"], cwd: directory, ruleSet: RULES, valueIds: ["brand.name", "fee.taker.base"] });
		return result.files[0].problems.filter((problem) => problem.rule === "structure").map((problem) => problem.message);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

/** Whether the build refuses BTC's English Q&A with `items`: the collection's schema, then D's catalog check. */
function buildRefuses(items) {
	const file = { market: "BTC", locale: "en", revision: 1, rules: [], claims: [], items };
	if (!marketQaSchema.safeParse(file).success) return "schema";
	try {
		const files = [{ ...file, source: { id: "btc/en", filePath: "src/content/market-qa/btc/en.json" } }];
		buildMarketCatalog({ ...testCatalogInput(false), qa: qa.marketQaLookup(files), qaFiles: files });
	} catch (error) {
		return error.message;
	}
	return null;
}

const item = (anchor, q, a) => ({ group: `review.${anchor}`, anchor, q, a });
const answered = (a, q = "Which one?") => [item(QA_EN.items[0].anchor, q, a), QA_EN.items[1]];

// Each input: [what, items, whether both sides refuse it].
const CASES = [
	["an unclosed <y, the review's own example of text", answered("x <y and y stays positive."), false],
	["a comparison", answered("a < b and b <= c"), false],
	["a heart", answered("<3"), false],
	["character references the page decodes", answered("A &copy; B &amp; C."), false],
	["a lone ampersand reference, which shows &", answered("&amp;"), false],
	// Integration round 3 (C important 3): a tag name is CommonMark's ASCII name, as in an article, so these are text.
	["the review's <x-café>", answered("A perpetual. <x-café>Note</x-café>"), false],
	["a tag named by a non-ASCII letter", answered("Q <é> A"), false],
	["a closing tag named by a non-ASCII letter", answered("Q </é> A"), false],
	["the round 3 review's HTML block", answered("<div title==value>"), true],
	["the round 3 review's comparison", answered("x <y ≤ z > w"), false],
	["the round 3 review's Japanese in angle brackets", answered("Compare <日本語>."), false],
	["an ASCII tag", answered("Q <b>A</b>"), true],
	["an answer of a zero-width space", answered("​"), true],
	["an answer of &#8203;", answered("&#8203;"), true],
	["an answer of &nbsp;", answered("&nbsp;"), true],
	["a question of a word joiner", answered("An answer.", "⁠"), true],
	["anchors whose derived ids collide", [item("qa-review-btc", "First?", "First."), item("qa-review-btc-title", "Second?", "Second.")], true],
	["an anchor that is a derived id of the other the other way round", [item("qa-x-title", "First?", "First."), item("qa-x", "Second?", "Second.")], true],
	["distinct anchors", [item("qa-review-btc", "First?", "First."), item("qa-review-other", "Second?", "Second.")], false],
];

test("the build and the checker refuse the same market Q&A (raw HTML, visible text, derived ids)", async () => {
	for (const [what, items, refused] of CASES) {
		const build = buildRefuses(items);
		const checker = await checkerStructure(items);
		assert.equal(build !== null, refused, `build, ${what}: ${build}`);
		assert.equal(checker.length > 0, refused, `checker, ${what}: ${JSON.stringify(checker)}`);
	}
});

test("the checker names the derived id and the empty field as the build does", async () => {
	const collision = [item("qa-review-btc", "First?", "First."), item("qa-review-btc-title", "Second?", "Second.")];
	assert.match(buildRefuses(collision), /id "qa-review-btc-title" would be written twice on the page \(the heading of qa-review-btc, the section of qa-review-btc-title\)/);
	assert.ok(
		(await checkerStructure(collision)).includes('id "qa-review-btc-title" would be written twice on the page (the heading of qa-review-btc, the section of qa-review-btc-title)'),
	);
	const invisible = [item("qa-invisible", "​", "&#8203;"), QA_EN.items[1]];
	assert.match(buildRefuses(invisible), /the question of qa-invisible has no visible text[\s\S]*the answer of qa-invisible has no visible text/);
	assert.deepEqual(await checkerStructure(invisible), ["the question of qa-invisible has no visible text", "the answer of qa-invisible has no visible text"]);
});

// Merge of round 3: D's catalog calls rawHtmlIn() itself, so the comparison is with that function (the reviewer's
// inputs of int3-c.md, C important 3, among them: <div title==value>, x <y ≤ z > w, Compare <日本語>.).
test("D's catalog calls HTML exactly what C's rawHtmlIn() does", () => {
	for (const text of ["x <y and y stays positive.", "<x-café>Note</x-café>", "<x-東京>Note</x-東京>", "<é>", "</é>", "<日本>", "<x-cafe>", "<br/>", "a < b", "<3", "1 <= 2", "<!-- n -->", "<?x ?>", "<![CDATA[ x ]]>", "<!DOCTYPE html>", "<div title==value>", "x <y ≤ z > w", "Compare <日本語>."]) {
		// The catalog alone (on a real build the schema refuses first), so its own check is what is compared.
		let catalog = null;
		try {
			const files = [{ market: "BTC", locale: "en", revision: 1, rules: [], claims: [], items: [item("qa-one", "Q?", text)], source: { id: "btc/en", filePath: "src/content/market-qa/btc/en.json" } }];
			buildMarketCatalog({ ...testCatalogInput(false), qa: qa.marketQaLookup(files), qaFiles: files });
		} catch (error) {
			catalog = error.message;
		}
		assert.equal(/holds HTML/.test(catalog ?? ""), rawHtmlIn(text) !== null, `${text}: ${catalog}`);
	}
});

test("rulesVersion covers D's Q&A rules the checker now calls", () => {
	assert.ok(Object.hasOwn(ruleSourceDigests(), "src/lib/markets/qa.ts"));
});

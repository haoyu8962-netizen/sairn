// Where the two reworks of integration round 1 meet (merge of feat/site-wave2-int-fc and feat/site-wave2-int-db,
// 2026-11-29). FC made articles and terms Markdown only and has F's checker report raw HTML and every number in a
// market Q&A question or answer; DB made D check the Q&A files in the build and render their value tokens. These tests
// hold the build (C's marketQaSchema, which the market-qa collection uses) and the checker to one reading of a Q&A
// text, and hold the Q&A files the fixture builds read to F's rules.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import { listValueIds } from "../src/lib/values/registry.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RULES = loadRuleSet();
const QA_EN = JSON.parse(readFileSync(join(WEBSITE_ROOT, "tests/fixtures/check-content/qa/en.json"), "utf8"));

/** The English Q&A fixture with the first item's question or answer replaced. */
function withText(key, text) {
	const qa = structuredClone(QA_EN);
	qa.items[0][key] = text;
	return qa;
}

async function checkerProblems(qa) {
	const directory = mkdtempSync(join(tmpdir(), "integration-r1-merge-"));
	const file = join(directory, "en.json");
	writeFileSync(file, JSON.stringify(qa, null, "\t"));
	const result = await checkFiles({ type: "market-qa", files: [file], ruleSet: RULES, cwd: directory, valueIds: [] });
	return result.files[0].problems;
}

const RAW_HTML = [
	"<b>Bold</b> answer.",
	"An answer with a line<br/>break.",
	"An answer <!-- editorial note --> with a comment.",
	"An answer that closes a tag</span>.",
	'<img src="x" alt="">',
	"<a href=/risk/>the risk disclosure</a>",
	"<details open>More</details>",
];
const PLAIN = ["Fees are {{value:fee.taker.base}} of the order value.", "a < b holds when the mark is below the index.", "Less than <3 is not a tag.", "Arrows -> and <- are text."];

test("C's schema fails a Q&A question or answer with raw HTML, as F's checker reports it (the build refuses what the checker refuses)", async () => {
	for (const key of ["q", "a"]) {
		for (const text of RAW_HTML) {
			const parsed = marketQaSchema.safeParse(withText(key, text));
			assert.equal(parsed.success, false, `${key}: ${text}`);
			assert.ok(
				parsed.error.issues.some((issue) => issue.message.startsWith("raw HTML ")),
				`${key}: ${text}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
			);
		}
		for (const text of PLAIN) assert.equal(marketQaSchema.safeParse(withText(key, text)).success, true, `${key}: ${text}`);
	}
});

test("the schema and the checker agree on every input: raw HTML or not", async () => {
	for (const key of ["q", "a"]) {
		for (const text of [...RAW_HTML, ...PLAIN]) {
			const qa = withText(key, text);
			const schemaRefuses = marketQaSchema.safeParse(qa).error?.issues.some((issue) => issue.message.startsWith("raw HTML ")) ?? false;
			const checkerReports = (await checkerProblems(qa)).some((problem) => problem.rule === "structure" && problem.message.startsWith("raw HTML "));
			assert.equal(schemaRefuses, checkerReports, `${key}: ${text}`);
		}
	}
});

test("the Q&A files the fixture builds render pass F's structure, numbers and values rules (fixture markets and fixture text fail the snapshot and language checks by design)", async () => {
	const root = join(WEBSITE_ROOT, "tests/fixtures/content/market-qa");
	const files = readdirSync(root, { recursive: true })
		.filter((name) => String(name).endsWith(".json"))
		.map((name) => join(root, String(name)));
	assert.ok(files.length >= 4, files.join("\n"));
	for (const file of files) {
		const result = await checkFiles({ type: "market-qa", files: [file], ruleSet: RULES, cwd: WEBSITE_ROOT, valueIds: listValueIds() });
		const problems = result.files[0].problems.filter((problem) => ["structure", "numbers", "values"].includes(problem.rule));
		assert.deepEqual(problems, [], file);
		assert.equal(marketQaSchema.safeParse(JSON.parse(readFileSync(file, "utf8"))).success, true, file);
	}
});

test("D's Q&A rendering reads value tokens with C's one TOKEN (content-format §6.4: one implementation)", async () => {
	const source = readFileSync(join(WEBSITE_ROOT, "src/lib/markets/qa.ts"), "utf8");
	assert.doesNotMatch(source, /\\\{\\\{value:/, "qa.ts writes no token pattern of its own");
	const { splitTokens } = await import("../src/lib/learn/markdown.ts");
	const { qaTextParts } = await import("../src/lib/markets/qa.ts");
	const { formatValue } = await import("../src/lib/values/format.ts");
	const { readValue } = await import("../src/lib/values/registry.ts");
	assert.equal(typeof splitTokens, "function");
	const text = "Fee {{value:fee.taker.base}} and {{ value:fee.taker.base }} / {{value:brand.name}}.";
	assert.deepEqual(splitTokens(text), [{ text: "Fee " }, { id: "fee.taker.base" }, { text: " and {{ value:fee.taker.base }} / " }, { id: "brand.name" }, { text: "." }]);
	assert.deepEqual(qaTextParts(text, "de", { snapshot: null }), [
		{ text: "Fee " },
		{ param: "value", value: formatValue("fee.taker.base", readValue("fee.taker.base", { snapshot: null }), "de") },
		{ text: " and {{ value:fee.taker.base }} / " },
		{ text: "Sairn" },
		{ text: "." },
	]);
});

// The gate of integration round 1 (feat/site-wave2-integration at 3689159c, 2026-11-30): inputs of the four reviews
// (reviews/int-b.md, int-c.md, int-d.md, int-f.md) and new inputs of the same kind, run on the merged code. Each test
// below failed before its fix (on a git archive of 482a45a5 and of 3689159c):
//
//   - a `{#…}` in a paragraph is shown as typed, and the number rule did not read the numbers in it
//     ("The fee is {#0.5% of 1000 USD} today."; review F blocking 2, every number a reader sees);
//   - an invisible format character inside a forbidden wording ("N&shy;o KYC", "No&#x200B;KYC") is not shown by the
//     browser, and the wording rules did not see through it (review F blocking 1, what the browser shows);
//   - a declaration, a CDATA section and a processing instruction in a market Q&A are raw HTML, which articles refuse,
//     but the Q&A pattern RAW_HTML_IN_TEXT let them through (merge cross fix 1);
//   - with the first market and a real article released (learn/testing-fixture, review B important 1; any slug for
//     the directory test), the ordinary build's built tests failed: F's fixture check took the real slug for a fixture,
//     and C's fixture build test listed the real article next to the fixtures.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readReleaseFiles } from "../integrations/release-files.mjs";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { marketQaSchema } from "../src/lib/learn/schema.ts";
import { fixtureLeaks } from "./built/page-rules.mjs";
import { copyOfWebsite, readJson, release, writeJson } from "./market-config-copy.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const RULES = loadRuleSet();
const NORMAL_EN = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
const QA_EN = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));

async function check(name, text, type = "learn") {
	const directory = mkdtempSync(join(tmpdir(), "integration-r1-gate-"));
	try {
		const file = join(directory, name);
		writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text, null, "\t"));
		const result = await checkFiles({ type, files: [file], ruleSet: RULES, cwd: directory, valueIds: [] });
		return result.files[0].problems;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

/** The valid English draft with `text` as a paragraph at its end. */
const ending = (text) => check("en.md", `${NORMAL_EN.trimEnd()}\n\n${text}\n`);
const byRule = (problems, rule) => problems.filter((problem) => problem.rule === rule);

test("a {#…} in a paragraph is text a reader sees: its numbers are reported, a heading's anchor is not", async () => {
	assert.deepEqual(await ending("Plain words."), [], "the valid draft passes");
	for (const text of ["The fee is {#0.5% of 1000 USD} today.", "Pay {#5} now."]) {
		const problems = await ending(text);
		assert.ok(byRule(problems, "numbers").length > 0, `${text}: ${JSON.stringify(problems)}`);
	}
	// The digits of an anchor are not shown: C moves a heading's {#id} into its id.
	assert.deepEqual(await ending("## Step two {#step-2}\n\nWords."), []);
	assert.deepEqual(await ending("### Step three {#step-3}\n\nWords."), []);
});

test("the wording rules read the text without invisible format characters, on the line they are written", async () => {
	const lines = NORMAL_EN.trimEnd().split("\n").length + 2;
	for (const text of ["Trade with N&shy;o KYC.", "Trade with No&#x200B;KYC.", "Trade with No&#x2060; KYC.", "Trade with No **KYC**."]) {
		const problems = byRule(await ending(text), "R12");
		assert.equal(problems.length, 1, `${text}: ${JSON.stringify(problems)}`);
		assert.equal(problems[0].line, lines, `${text}: the line of the paragraph`);
	}
	assert.deepEqual(await ending("A third party runs its own KYC check&shy;point."), [], "a soft hyphen elsewhere changes nothing");
});

test("a declaration, a CDATA section and a processing instruction are raw HTML in a market Q&A too", async () => {
	// Imported here, so the other tests of this file also run on 482a45a5, which has no RAW_HTML_IN_TEXT yet.
	const { RAW_HTML_IN_TEXT } = await import("../src/lib/learn/html.ts");
	assert.ok(RAW_HTML_IN_TEXT instanceof RegExp, "the Q&A's raw HTML pattern");
	const pattern = new RegExp(RAW_HTML_IN_TEXT.source, RAW_HTML_IN_TEXT.flags.replace("g", ""));
	for (const text of ["<!DOCTYPE html> answer", "<![CDATA[ answer ]]>", "<?php echo 1; ?>", "<b>answer</b>", "</b>", "<!-- note -->"]) {
		assert.ok(pattern.test(text), text);
	}
	for (const text of ["a < b", "<3", "1<2"]) assert.ok(!pattern.test(text), text);
	const item = QA_EN.items[0];
	for (const text of ["<!DOCTYPE html>", "<![CDATA[ x ]]>", "<?php x ?>"]) {
		const file = { ...QA_EN, items: [{ ...item, a: `${item.a} ${text}` }, ...QA_EN.items.slice(1)] };
		assert.equal(marketQaSchema.safeParse(file).success, false, `the build's schema refuses ${text}`);
		const problems = await check("en.json", file, "market-qa");
		assert.ok(byRule(problems, "structure").length > 0, `the checker reports ${text}: ${JSON.stringify(problems)}`);
	}
});

test("F's fixture check no longer reads the word fixture in a name, a path or a text (second rework, B important 1)", () => {
	const files = {
		"learn/testing-fixture/index.html": "<html><body>A real article.</body></html>",
		"learn/index.html": '<html><body><a href="/learn/testing-fixture/">Reading the rate</a></body></html>',
		"sitemap-en.xml": "<urlset><url><loc>https://sairn.ai/learn/testing-fixture/</loc></url></urlset>",
		"learn/fixture-c-guide/index.html": "<html><body>A fixture page.</body></html>",
		"index.html": "<html><body>This fixture copy leaked.</body></html>",
	};
	// Fixture pages are the providers' word (fixture-pages.json, tests/built/integration-site.test.mjs), never a word.
	assert.deepEqual(fixtureLeaks(Object.keys(files), (file) => files[file]), []);
	// The bidi page's own markers still give it away wherever it lands.
	assert.deepEqual(fixtureLeaks(["ar/reading/index.html"], () => '<main data-bidi-fixture="">x</main>'), ["ar/reading/index.html: carries the bidi fixture's data-bidi-fixture"]);
});

function run(args, cwd) {
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT") delete env[name];
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

const DIST_TESTS = [
	"tests/built/learn-fixture-build.test.mjs",
	"tests/built/locale-page-rules.test.mjs",
	"tests/built/learn-no-fixtures.test.mjs",
	"tests/built/integration-site.test.mjs",
	"tests/built/buttons.test.mjs",
	"tests/built/markets.test.mjs",
];

test("BTC and a real article learn/testing-fixture released: the ordinary build passes the built fixture checks", async () => {
	const { root, website } = copyOfWebsite();
	try {
		await release(website, ["BTC"], ["en"]);
		const slug = "testing-fixture";
		// A real article made from C's fixture guide, with the fixture's own words taken out (its title and its
		// description are fixture strings, which learn-no-fixtures rightly refuses in an ordinary build).
		const fixtures = join(website, "tests/fixtures/content");
		const article = readFileSync(join(fixtures, "learn/fixture-c-guide/en.md"), "utf8")
			.replace("id: fixture-c-guide", "id: SLUG")
			.replace(/fixture/gi, "sample")
			.replace("How {{value:brand.name}} shows trading fees", "Reading the base taker rate")
			.replace("id: SLUG", `id: ${slug}`)
			.replace(/related: \[[^\]]*\]/, "related: []")
			.replace(/answers:\n(?: {2}.*\n)+/, "answers:\n  - group: testing.what_is\n    anchor: what-the-rate-is\n");
		mkdirSync(join(website, `src/content/learn/${slug}`), { recursive: true });
		writeFileSync(join(website, `src/content/learn/${slug}/en.md`), article);
		const facts = JSON.parse(readFileSync(join(fixtures, "facts/learn/fixture-c-guide.json"), "utf8"));
		facts.key = `learn/${slug}`;
		facts.facts = facts.facts.map((fact) => ({ ...fact, validUntil: "2099-12-31" }));
		mkdirSync(join(website, "src/content/facts/learn"), { recursive: true });
		writeFileSync(join(website, `src/content/facts/learn/${slug}.json`), `${JSON.stringify(facts, null, "\t")}\n`);
		const ledger = readJson(website, "src/data/publish-ledger.json");
		ledger[`learn/${slug}`] = { en: { publishedAt: "2026-11-28T06:00:00Z", revision: 2, valuesHash: "ab12", modifiedAt: null } };
		writeJson(website, "src/data/publish-ledger.json", ledger);

		const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website);
		assert.equal(build.status, 0, build.output.slice(-3000));
		const { published } = readReleaseFiles(join(website, ".release"));
		assert.ok(published.pages.some((page) => page.key === `learn/${slug}` && page.locale === "en"), "the article is published");
		assert.ok(published.pages.some((page) => page.key === "markets/btc" && page.locale === "en"), "BTC's page is published");
		const tests = await run(["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", ...DIST_TESTS], website);
		assert.equal(tests.status, 0, tests.output.split("\n").filter((line) => !/^\s+at /.test(line)).join("\n").slice(-5000));
		assert.match(tests.output, /ℹ fail 0/);
		assert.match(tests.output, /ℹ skipped 0/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

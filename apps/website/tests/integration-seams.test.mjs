// The merge seams of the second wave that node can check without the built site (integration branch
// feat/site-wave2-integration, 2026-11-29; the seams are listed in the coordination log, handoff-wave2 §4 to §6):
//   a. two routes that generate one URL fail the build (astro.config.mjs prerenderConflictBehavior);
//   c. the market routes take only work package D's providers' pages (src/lib/markets/route-pages.ts);
//   f. market Q&A comes from the market-qa files and their revision counts in the factsHash of their language;
//   g. the market pages' R4 and R5 wording checks are F's rule module, and a page in another language is held to
//      that language's R5 list too;
//   k. a facts table's `numbers` are read the same by C's collection schema and F's content checker;
//   l. C's build and F's checker see the same visible text (one definition, scripts/content-rules/visible.mjs).
// The built-site seams (b, d, f in the build, h, i, j) are in tests/built/integration-site.test.mjs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, CheckerUsageError } from "../scripts/content-rules/checker.mjs";
import { parseFragment } from "../scripts/content-rules/render.mjs";
import { isShownNode } from "../scripts/content-rules/visible.mjs";
import { visibleText } from "../src/lib/learn/html.ts";
import { factsSchema } from "../src/lib/learn/schema.ts";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { FIXTURE_COINS } from "../src/lib/markets/fixtures.ts";
import { marketQaLookup } from "../src/lib/markets/qa.ts";
import { MARKET_PROVIDERS, marketRoutePages } from "../src/lib/markets/route-pages.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";
import { parseHtml } from "./built/html.mjs";
import { childEnvironment } from "./child-environment.mjs";
import { marketQaFilesOnDisk } from "./market-qa-files.mjs";
import { closedPricingProblems, leverageProblems } from "./markets-html-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("a: two routes that generate the same URL fail the build instead of keeping the first", () => {
	assert.match(readFileSync(join(WEBSITE_ROOT, "astro.config.mjs"), "utf8"), /^\tprerenderConflictBehavior: "error",$/m);
	// A real build with one more route, /[page]/, that generates /terms/ next to src/pages/terms.astro. Its output,
	// release manifests and caches stay in a directory of its own under the Git-ignored .release/.
	mkdirSync(join(WEBSITE_ROOT, ".release"), { recursive: true });
	const work = mkdtempSync(join(WEBSITE_ROOT, ".release/route-conflict-"));
	try {
		const entrypoint = join(WEBSITE_ROOT, "tests/fixtures/integration/conflicting-route.astro");
		const script = [
			'const { build } = await import("astro");',
			"const conflict = { name: \"conflicting-route\", hooks: { \"astro:config:setup\": ({ injectRoute }) => injectRoute({ pattern: \"/[page]\", entrypoint: " +
				JSON.stringify(entrypoint) +
				", prerender: true }) } };",
			`try { await build({ root: ${JSON.stringify(WEBSITE_ROOT)}, outDir: ${JSON.stringify(join(work, "dist"))}, cacheDir: ${JSON.stringify(join(work, "cache"))}, logLevel: "error", integrations: [conflict] }); } catch (error) { console.error(String(error?.message ?? error)); process.exit(1); }`,
			"process.exit(0);",
		].join("\n");
		const drop = ["WEBSITE_FIXTURES", "WEBSITE_PUBLICATION_MODE", "NODE_TEST_CONTEXT"];
		const env = childEnvironment(drop, { ASTRO_TELEMETRY_DISABLED: "1", WEBSITE_RELEASE_DIR: join(work, "release") });
		const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: WEBSITE_ROOT, env, encoding: "utf8" });
		assert.notEqual(result.status, 0, `the build with two routes for /terms/ succeeded:\n${result.stdout}\n${result.stderr}`);
		assert.match(`${result.stdout}\n${result.stderr}`, /Could not render `\/terms\/?` from route `\/\[page\]`/);
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
});

test("c: the market routes build the pages of work package D's providers only, whatever another page's type or key", () => {
	assert.deepEqual([...MARKET_PROVIDERS], ["markets", "markets-fixtures"]);
	const pageOf = (key, type, provider) => ({ key, type, locale: "en", generated: true, provider });
	const pages = [
		pageOf("markets/btc", "market", "markets"),
		pageOf("markets/fixturedex-stocka", "market", "markets-fixtures"),
		pageOf("markets/category/stocks", "derived", "markets"),
		// B's fixture provider reports market pages that B's fixture route renders.
		pageOf("markets/fixture-alpha", "market", "fixtures"),
		pageOf("markets/category/fixture", "derived", "fixtures"),
		pageOf("learn/markets", "learn", "learn"),
	];
	const publication = { generatedPages: () => pages };
	assert.deepEqual(
		marketRoutePages(publication, (page) => page.type === "market").map((page) => page.key),
		["markets/btc", "markets/fixturedex-stocka"],
	);
	assert.deepEqual(
		marketRoutePages(publication, (page) => page.type === "derived" && page.key.startsWith("markets/category/")).map((page) => page.key),
		["markets/category/stocks"],
	);
});

test("f: market Q&A is looked up from the market-qa files, one file per market and language", () => {
	const real = marketQaFilesOnDisk(false);
	const fixtures = marketQaFilesOnDisk(true);
	assert.deepEqual(real, [], "no real market-qa file yet; an ordinary build reads none of the fixture files");
	const stock = fixtures.filter((file) => file.market === FIXTURE_COINS.stock);
	assert.deepEqual(stock.map((file) => [file.locale, file.revision]).sort(), [["en", 1], ["ja", 2]]);
	assert.throws(() => marketQaLookup([stock[0], stock[0]]), /two market-qa files answer fixturedex:STOCKA in en/);
	assert.throws(() => siteCatalogInput(true), /needs the market-qa files/);
	const lookup = marketQaLookup(fixtures);
	assert.equal(lookup(FIXTURE_COINS.stock, "ja")?.revision, 2);
	assert.equal(lookup(FIXTURE_COINS.stock, "ar"), null);
});

test("f: the Q&A file's revision counts in the factsHash of its own language only", () => {
	const files = marketQaFilesOnDisk(true);
	const hash = (qaFiles, locale) => buildMarketCatalog(siteCatalogInput(true, qaFiles)).factsHash(FIXTURE_COINS.stock, locale);
	const bumped = files.map((file) => (file.market === FIXTURE_COINS.stock && file.locale === "ja" ? { ...file, revision: 3 } : file));
	assert.notEqual(hash(bumped, "ja"), hash(files, "ja"), "a new Japanese Q&A revision changes the Japanese factsHash");
	assert.equal(hash(bumped, "en"), hash(files, "en"), "and not the English one");
	const withoutQa = files.filter((file) => file.market !== FIXTURE_COINS.stock);
	assert.notEqual(hash(withoutQa, "en"), hash(files, "en"), "no Q&A file counts as null, not as the file's revision");
});

test("g: the market page checks read F's rule module, in English and in the page's language", async () => {
	const rules = readFileSync(join(WEBSITE_ROOT, "tests/markets-html-rules.mjs"), "utf8");
	assert.match(rules, /from "\.\.\/scripts\/content-rules\/market-pages\.mjs"/);
	assert.doesNotMatch(rules, /const (?:AROUND_THE_CLOCK|LEVERAGE_MULTIPLE|LEVERAGE_PREFIX|LEVERAGE_TIMES|CROSS_MARGIN|FEE_FACTOR) =/, "no second copy of F's patterns");
	const page = (text) => parseHtml(`<main data-market-page data-cta-group><section id="fees"><p>${text}</p></section></main>`);
	// The language list's R5 entry (locales/ja.json ja-r5-01) on a Japanese page; the English page does not read it.
	assert.match(leverageProblems(page("最大レバレッジで発注できます。"), { locale: "ja" }).join("\n"), /R5: "最大レバレッジ"/);
	assert.deepEqual(leverageProblems(page("レバレッジの上限は市場ごとに異なり、変更されることがあります。"), { locale: "ja" }), []);
	// A contract code after a name ending in a number is no multiple (the Japanese directory lists "NIFTY 50 xyz:NIFTY").
	assert.deepEqual(leverageProblems(page('NIFTY 50 <bdi dir="ltr">xyz:NIFTY</bdi> XYZ'), { locale: "ja" }), []);
	assert.match(leverageProblems(page("50x で取引"), { locale: "ja" }).join("\n"), /R5/);
	// English plan rules hold on every page; a fee multiplier is allowed only as the whole text of its marked cell.
	assert.match(leverageProblems(page("Use max leverage."), { locale: "ja" }).join("\n"), /R5: "max leverage"/);
	assert.deepEqual(leverageProblems(parseHtml('<main><table><tr><td data-fee-factor="">×0.1</td></tr></table></main>')), []);
	assert.match(leverageProblems(parseHtml('<main><table><tr><td data-fee-factor="">×20 leverage</td></tr></table></main>')).join("\n"), /R5: "×20"/);
	assert.match(closedPricingProblems(page("Trade all day, every day."), { locale: "en" }).join("\n"), /R4/);
});

// k: the same facts tables, read by the collection schema (the build) and by the content checker (F, --facts).
const GUIDE = join(WEBSITE_ROOT, "tests/fixtures/content/learn/fixture-c-guide/en.md");
const GUIDE_FACTS = JSON.parse(readFileSync(join(WEBSITE_ROOT, "tests/fixtures/content/facts/learn/fixture-c-guide.json"), "utf8"));

async function checkerAccepts(table, draft = readFileSync(GUIDE, "utf8")) {
	const directory = mkdtempSync(join(tmpdir(), "integration-facts-"));
	try {
		writeFileSync(join(directory, "en.md"), draft);
		writeFileSync(join(directory, "facts.json"), JSON.stringify(table));
		const result = await checkFiles({ type: "learn", files: [join(directory, "en.md")], facts: join(directory, "facts.json") });
		return { accepted: true, problems: result.files[0].problems };
	} catch (error) {
		if (error instanceof CheckerUsageError) return { accepted: false, problems: [] };
		throw error;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

test("k: C's facts schema and F's checker accept and refuse the same facts tables", async () => {
	const withNumbers = (numbers) => ({ ...GUIDE_FACTS, facts: GUIDE_FACTS.facts.map((fact, index) => (index === 0 ? { ...fact, numbers } : fact)) });
	const cases = [
		["the committed fixture table", GUIDE_FACTS],
		["no numbers field", { ...GUIDE_FACTS, facts: GUIDE_FACTS.facts.map(({ numbers, ...fact }) => fact) }],
		["canonical numbers", withNumbers(["1000", "0.045", "-2.5"])],
		["an empty list", withNumbers([])],
		["-0", withNumbers(["-0"])],
		["a repeated number", withNumbers(["0.045", "0.045"])],
		["grouping", withNumbers(["1,000"])],
		["a trailing zero", withNumbers(["1.50"])],
		["an exponent", withNumbers(["1e3"])],
		["a number, not a string", withNumbers([1000])],
		["no critical fact changed yet", { ...GUIDE_FACTS, criticalChangedInRevision: 0 }],
		["criticalChangedInRevision above the revision", { ...GUIDE_FACTS, criticalChangedInRevision: 3 }],
	];
	const disagreements = [];
	for (const [name, table] of cases) {
		const schema = factsSchema.safeParse(table).success;
		const checker = (await checkerAccepts(table)).accepted;
		if (schema !== checker) disagreements.push(`${name}: the schema ${schema ? "accepts" : "refuses"} it, the checker ${checker ? "accepts" : "refuses"} it`);
	}
	assert.deepEqual(disagreements, []);
	assert.equal(factsSchema.safeParse(GUIDE_FACTS).success, true, "the fixture table itself is valid");
});

test("k: F allows a critical fact's numbers only in the sections the fact anchors, as C's table states them", async () => {
	// F1 (critical, numbers ["0.045"]) anchors what-the-rate-is; F2 anchors mark-price.
	const draft = readFileSync(GUIDE, "utf8")
		.replace("The rate is a share of the order value.", "The rate is a share of the order value, for example 0.045%.")
		.replace("The mark price decides unrealized profit and loss.", "The mark price decides unrealized profit and loss at 0.045%.");
	const { accepted, problems } = await checkerAccepts(GUIDE_FACTS, draft);
	assert.ok(accepted);
	const numbers = problems.filter((problem) => problem.rule === "numbers");
	assert.equal(numbers.length, 1, JSON.stringify(numbers));
	assert.match(numbers[0].message, /"0\.045"/);
	assert.match(numbers[0].message, /mark-price|How the mark price is used/);
});

// l: the visible text of one fragment, by C's reader (the build) and through a DOM with F's definition (the checker).
async function domVisibleText(html) {
	const fragment = await parseFragment(html);
	let text = "";
	const visit = (node) => {
		if (node.nodeType === 3 && isShownNode(node)) text += node.data;
		for (const child of node.childNodes) visit(child);
	};
	visit(fragment);
	return text;
}

// C's visibleText() also leaves out spaces, format characters and controls (content-format §6.1).
const SQUEEZE = /[\s\p{Cf}\p{Cc}]/gu;

test("l: C's build and F's checker read the same visible text from the same HTML", async () => {
	const inputs = [
		"<p>shown</p>",
		"<p>A<span hidden>B</span>C</p>",
		'<p>A<span hidden style="display:block">B</span>C</p>',
		'<p>A<span hidden style="display: none">B</span>C</p>',
		'<div aria-hidden="TRUE">x</div><div aria-hidden="false">y</div>',
		'<span class="sr-only">screen readers</span><span class="not-sr-only">eyes</span>',
		'<p style="display : none ;">a</p><p style="DISPLAY:NONE !important">b</p><p>c</p>',
		'<p style="opacity:0">a</p><p style="opacity:0%">b</p><p style="opacity:.0">c</p><p style="opacity:0.5">d</p>',
		'<div style="visibility:hidden">a<span style="visibility:visible">b</span>c</div>',
		'<div style="visibility:collapse">a</div><div style="visibility: hidden /* x */">b</div>z',
		"<details><summary>Q</summary>A</details><details open><summary>R</summary>B</details>",
		"<details><summary>Q<b>!</b></summary><summary>second</summary>A</details>",
		"<dialog>a</dialog><dialog open>b</dialog>",
		"<script>x</script><style>y</style><template>t</template><noscript>n</noscript>z",
		"A<!-- B -->C &amp; D&shy;E&#8203;F",
		'<p title="> x">y</p>',
		'<section hidden><p style="visibility:visible">inside a hidden section</p></section>outside',
	];
	const differences = [];
	for (const html of inputs) {
		const build = visibleText(html).replace(SQUEEZE, "");
		const checker = (await domVisibleText(html)).replace(SQUEEZE, "");
		if (build !== checker) differences.push(`${html}: the build reads "${build}", the checker "${checker}"`);
	}
	assert.deepEqual(differences, []);
	// One definition: C's reader takes its hiding rules from F's module and has none of its own.
	const source = readFileSync(join(WEBSITE_ROOT, "src/lib/learn/html.ts"), "utf8");
	assert.match(source, /from "\.\.\/\.\.\/\.\.\/scripts\/content-rules\/visible\.mjs"/);
	assert.doesNotMatch(source, /sr-only\(|aria-hidden"\)|zeroOpacity|function inlineStyle/);
});

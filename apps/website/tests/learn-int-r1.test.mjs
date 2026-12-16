// The Codex review of the integration branch (feat/site-wave2-integration at 482a45a5, 2026-11-29), work package C's
// part, as the coordination session decided to change it (integration round 1): an article or a term with raw HTML
// fails the build (decision 1), the build and the checker judge structure with one function (decision 6), the
// titles of the related block count in valuesHash (decision 8), and the template id scanner reads attributes as a
// tag does (decision 9). Item 5 (market Q&A) belongs to the D and B part of this round.

import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { renderMarkdown } from "../scripts/content-rules/render.mjs";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { factsSchema, glossarySchema, learnSchema } from "../src/lib/learn/schema.ts";
import { templateIds } from "../src/lib/learn/template-ids.ts";
import { TEMPLATE_IDS, templateSources } from "./learn-template-sources.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const astroConfig = (await import(pathToFileURL(join(WEBSITE_ROOT, "astro.config.mjs")).href)).default;

/** The build's own call: astro.config.mjs's processor, as the glob loader renders a .md entry of the collection. */
async function buildRender(body, file) {
	const renderer = await astroConfig.markdown.processor.createRenderer({ image: astroConfig.image, syntaxHighlight: astroConfig.markdown.syntaxHighlight });
	return (await renderer.render(body.trim(), { frontmatter: {}, fileURL: pathToFileURL(join(WEBSITE_ROOT, file)) })).code;
}

const LEAD = "Lead paragraph about the mark price.";
const BODY = (section) => `${LEAD}\n\n## Funding {#funding}\n\n${section}\n\n## Where {#where}\n\nMore text.\n`;

// ---------------------------------------------------------------------------------------------------------------
// Decision 1: no raw HTML

test("C important 1, 2, 4, minor 2 and F blocking 1: the build fails an article or a term that holds raw HTML", async () => {
	const inputs = [
		'<span id="{{value:snapshot.fetched-at}}">a</span> and <span id="Nov 28&comma; 2026">b</span>',
		'<div style="display:none!important;display:block">Funding settles hourly.</div>',
		"<ul><li hidden>Hidden<li>Funding settles hourly.</ul>",
		'<a href="/blog/?q={{value:brand.name}}">Example</a>',
		"<textarea>mark price</textarea> The mark price decides the margin.",
		"<div>N<div hidden>annotation</div>o KYC</div>",
		'<p style="display:none">No KYC</p>',
		"<!-- an editorial note -->",
		"Inline <em>emphasis</em> written in HTML.",
	];
	for (const input of inputs) {
		for (const file of ["src/content/learn/guide/en.md", "src/content/glossary/term/ja.md", "tests/fixtures/content/learn/fixture-c-guide/en.md"]) {
			await assert.rejects(() => buildRender(BODY(input), file), /holds raw HTML/, `${file}: ${input}`);
		}
	}
	assert.match(await buildRender(BODY("Funding settles &amp; clears every hour; &#82; is a character reference."), "src/content/learn/guide/en.md"), /&amp; clears/);
	assert.match(await buildRender("Terms with <span>HTML</span>.", "../../legal/terms.md"), /<span>HTML<\/span>/, "the legal pages are not drafts");
});

// ---------------------------------------------------------------------------------------------------------------
// Decision 6: one structure function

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
		answers: [{ group: "guide.funding", anchor: "funding" }],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
const factsEntry = (key) => ({ id: key, filePath: `src/content/facts/${key}.json`, data: factsSchema.parse({ key, revision: 1, criticalChangedInRevision: 0, facts: [] }) });
const SNAPSHOT = (deployers) => ({ schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }, ...Array.from({ length: deployers }, (_, index) => ({ dex: `dex${index}`, fullName: null, markets: [] }))] });
const NOW = new Date("2026-12-01T12:00:00Z");

async function learnEntry(body, overrides = {}) {
	return { id: "guide/en", filePath: "src/content/learn/guide/en.md", data: learnData(overrides), body, rendered: { html: await renderMarkdown(body) } };
}

function report(input, snapshot = SNAPSHOT(0)) {
	return buildContentReport({ learn: [], glossary: [], facts: [], pointers: [], values: { snapshot }, now: NOW, scope: "real", templateIds: TEMPLATE_IDS, ...input });
}

function buildProblems(entry) {
	try {
		report({ learn: [entry], facts: [factsEntry("learn/guide")] });
		return [];
	} catch (error) {
		if (!(error instanceof ContentError)) throw error;
		return error.message.split("\n- ").slice(1);
	}
}

async function checkerProblems(source) {
	const front = ["---", "id: guide", "locale: en", "title: Guide", "description: A description.", "keyPoints:", "  - One.", "  - Two.", "  - Three.", "revision: 1", "rules: []", "claims: []", "answers:", "  - group: guide.funding", "    anchor: funding", "related: []", "nativeReviewed: false", "---", ""].join("\n");
	const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const directory = mkdtempSync(join(tmpdir(), "learn-int-r1-"));
	mkdirSync(join(directory, "learn/guide"), { recursive: true });
	writeFileSync(join(directory, "learn/guide/en.md"), `${front}${source}`);
	const result = await checkFiles({ type: "learn", files: ["learn/guide/en.md"], cwd: directory, ruleSet: loadRuleSet(), valueIds: [] });
	return result.files[0].problems.filter((problem) => problem.rule === "structure").map((problem) => problem.message);
}

test("C important 3: the checker and the build judge a body by one function and give the same verdicts", async () => {
	const cases = {
		"an anchor inside emphasis": `${LEAD}\n\n## Funding **{#funding}**\n\nText.\n`,
		"a soft hyphen as the first paragraph": "&shy;\n\n## Funding {#funding}\n\nText.\n",
		"an H2 in a list": `${LEAD}\n\n- item\n\n  ## Funding {#funding}\n\n  Text.\n`,
		"an H2 in a quote": `${LEAD}\n\n> ## Funding {#funding}\n>\n> Text.\n`,
		"an H1": `${LEAD}\n\n# Title\n\n## Funding {#funding}\n\nText.\n`,
		"an answer with only a subheading": `${LEAD}\n\n## Funding {#funding}\n\n### Detail\n\n## Where {#where}\n\nMore.\n`,
		"a body that opens with a list": `- A list first.\n\n## Funding {#funding}\n\nText.\n`,
	};
	for (const [name, body] of Object.entries(cases)) {
		const build = buildProblems(await learnEntry(body)).map((problem) => problem.replace(/^src\/content\/learn\/guide\/en\.md: (?:the rendered body: )?/, ""));
		const checker = await checkerProblems(body);
		assert.ok(build.length > 0, `${name}: the build refuses it`);
		assert.ok(checker.length > 0, `${name}: the checker refuses it`);
		for (const problem of checker) assert.ok(build.includes(problem), `${name}: the build does not say "${problem}"; it says ${JSON.stringify(build)}`);
		for (const problem of build) assert.ok(checker.includes(problem), `${name}: the checker does not say "${problem}"; it says ${JSON.stringify(checker)}`);
	}
	const valid = BODY("Funding settles hourly.");
	assert.deepEqual(buildProblems(await learnEntry(valid)), []);
	assert.deepEqual(await checkerProblems(valid), []);
	// Judged by what it renders to: a heading written with character references, escaped brackets.
	const encoded = `${LEAD}\n\n## &#70;unding {#funding}\n\nSee \\[A\\]\\[B\\] as notation.\n`;
	assert.deepEqual(buildProblems(await learnEntry(encoded)), []);
	assert.deepEqual(await checkerProblems(encoded), []);
});

// ---------------------------------------------------------------------------------------------------------------
// Decision 8: the related block's titles in valuesHash

test("C important 6: a value the related block shows counts in the page's valuesHash", async () => {
	const termData = glossarySchema.parse({
		id: "deployers",
		locale: "en",
		title: "There are {{value:markets.hip3-deployers}} deployers",
		description: "A definition.",
		revision: 1,
		rules: [],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
	});
	const term = { id: "deployers/en", filePath: "src/content/glossary/deployers/en.md", data: termData, body: "Deployers are dexes.\n\n## Use {#use}\n\nUsed.\n" };
	const guide = (related) => ({ id: "guide/en", filePath: "src/content/learn/guide/en.md", data: learnData({ related }), body: BODY("Funding settles hourly.") });
	const fingerprint = (related, deployers) =>
		report({ learn: [guide(related)], glossary: [term], facts: [factsEntry("learn/guide"), factsEntry("glossary/deployers")] }, SNAPSHOT(deployers)).pages.find((page) => page.key === "learn/guide").fingerprint;
	assert.notEqual(fingerprint(["glossary/deployers"], 2), fingerprint(["glossary/deployers"], 3), "the related title's value changed, so the guide's page changed");
	assert.equal(fingerprint([], 2), fingerprint([], 3), "without the related link the guide shows no such value");
});

// ---------------------------------------------------------------------------------------------------------------
// Decision 9: the template id scanner

test("C minor 1: the template id scanner reads a tag's own attributes, quoted or not", () => {
	const scan = (markup) => templateIds(new Map([["page.astro", markup]]), ["page.astro"]);
	assert.deepEqual(scan("<div id=main></div>").ids, ["main"]);
	assert.deepEqual(scan(`<div title='literal id="ghost"'></div>`).ids, []);
	assert.deepEqual(scan('<div data-x="a > b" id="after"></div><p id = \'spaced\'>x</p>').ids, ["after", "spaced"]);
	assert.deepEqual(scan('<section id={"literal"}></section>').ids, ["literal"]);
	assert.match(scan("<section id={name}></section>").problems.join("\n"), /id=\{name\} is not a plain literal/);
	assert.deepEqual(scan("<!-- <div id=commented></div> --><script>const s = '<b id=x>';</script><b id=y></b>").ids, ["y"]);
	// The real templates are read without a problem and still reserve the H2 anchors of the template's blocks.
	const real = templateIds(templateSources());
	assert.deepEqual(real.problems, []);
	for (const id of ["key-points", "related", "trade"]) assert.ok(real.ids.includes(id), id);
});

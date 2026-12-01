// What C's templates hand to the shared header: the page type besides the locale, so the header's terminal link takes
// the page's campaign (`<locale>_learn`, `<locale>_glossary`, contract §12) and not the home page's. B's Nav reads
// `pageType` from its second step on; before the merge the attribute has no effect, so this reads the template source.
// The built header link is checked after the merge (docs/work-memory record of work package C).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TEMPLATE_ANCHORS } from "../src/lib/learn/markdown.ts";
import { CONTENT_TEMPLATE_ENTRIES, templateIds } from "../src/lib/learn/template-ids.ts";
import { TEMPLATE_IDS, templateSources } from "./learn-template-sources.mjs";

const COMPONENTS = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "src/components");

function navOf(file) {
	const tags = [...readFileSync(join(COMPONENTS, file), "utf8").matchAll(/<Nav\s[^>]*\/>/g)].map((match) => match[0]);
	assert.equal(tags.length, 1, `${file} renders one header`);
	return tags[0];
}

test("article and term pages pass their own page type to the header", () => {
	const nav = navOf("LearnContentPage.astro");
	assert.match(nav, /locale=\{view\.locale\}/);
	assert.match(nav, /pageType=\{kind\}/, "learn for articles, glossary for terms");
	assert.match(readFileSync(join(COMPONENTS, "LearnContentPage.astro"), "utf8"), /kind: "learn" \| "glossary";/);
});

test("the two directory pages pass learn or glossary to the header", () => {
	const nav = navOf("LearnCatalogPage.astro");
	assert.match(nav, /locale=\{view\.locale\}/);
	assert.match(nav, /pageType=\{view\.key === "learn" \? "learn" : "glossary"\}/);
});

test("the ids a body may not take are read from the templates the route files import", () => {
	const sources = templateSources();
	const result = templateIds(sources);
	assert.deepEqual(result.problems, []);
	for (const file of [...CONTENT_TEMPLATE_ENTRIES, "src/components/LearnContentPage.astro", "src/components/LearnReadingFooter.astro", "src/layouts/Base.astro", "src/components/Nav.astro", "src/components/Footer.astro"]) {
		assert.ok(result.files.includes(file), `${file} is read`);
	}
	assert.ok(TEMPLATE_IDS.includes("main"), "<main id> of the content template");
	// The source check's reserved H2 anchors are exactly the template's H2 ids.
	const h2Ids = new Set();
	for (const file of result.files) {
		for (const match of (sources.get(file) ?? "").matchAll(/<h2\s[^>]*\bid="([^"]+)"/g)) h2Ids.add(match[1]);
	}
	assert.deepEqual([...h2Ids].sort(), [...TEMPLATE_ANCHORS].sort());
	for (const id of TEMPLATE_ANCHORS) assert.ok(TEMPLATE_IDS.includes(id), id);
});

test("template ids: imports are followed, a new literal id is reserved, an expression id or a missing import is a problem", () => {
	const sources = new Map([
		["src/pages/a.astro", '---\nimport Page from "@/components/Page.astro";\n---\n<Page />'],
		["src/components/Page.astro", '---\nimport Part from "./Part.astro";\nimport Gone from "../layouts/Gone.astro";\n---\n<main id="main"><Part /></main>'],
		["src/components/Part.astro", '<nav id="site-nav"></nav><div id={"skip"}></div><p id={`x-${y}`}></p><i id=\'tra&#100;e\'></i>'],
	]);
	const result = templateIds(sources, ["src/pages/a.astro"]);
	assert.deepEqual(result.ids, ["main", "site-nav", "skip", "trade"]);
	assert.equal(result.problems.length, 2, result.problems.join("\n"));
	assert.match(result.problems.join("\n"), /src\/layouts\/Gone\.astro: a template of the article and term pages that was not found/);
	assert.match(result.problems.join("\n"), /Part\.astro: id=\{`x-\$\{y\}`\} is not a plain literal/);
});

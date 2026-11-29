// What C's templates hand to the shared header: the page type besides the locale, so the header's terminal link takes
// the page's campaign (`<locale>_learn`, `<locale>_glossary`, contract §12) and not the home page's. B's Nav reads
// `pageType` from its second step on; before the merge the attribute has no effect, so this reads the template source.
// The built header link is checked after the merge (docs/work-memory record of work package C).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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

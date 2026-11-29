// The content checker renders a draft's body exactly as Astro's own Markdown processor does (work package F, third
// round, 2026-11-29): the processor is @astrojs/markdown-satteri as the installed astro resolves it, with the
// switches of astro.config.mjs. Compared here with a direct call of the processor the way Astro's content layer makes
// it, on the fixture drafts and on the inputs of the last review. That the website's built page carries the same body
// is a test for the integration branch, once work package C's article pages are merged.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { splitFrontMatter } from "../scripts/content-rules/frontmatter.mjs";
import { loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { astroDependencyManifest, astroMarkdownConfig, parseFragment, renderMarkdown, rendererOptions, resolveFromAstro } from "../scripts/content-rules/render.mjs";
import { inlineStyle, isShownNode, zeroOpacity } from "../scripts/content-rules/visible.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");

// Astro's own way: the processor its config schema defaults to (satteri()), createRenderer() with the options its
// content layer passes, and its own front matter split (astro/markdown).
const websiteRequire = createRequire(join(WEBSITE_ROOT, "package.json"));
const astroConfig = (await import(pathToFileURL(join(WEBSITE_ROOT, "astro.config.mjs")).href)).default;
const { satteri } = await import(pathToFileURL(createRequire(websiteRequire.resolve("astro/package.json")).resolve("@astrojs/markdown-satteri")).href);
const { parseFrontmatter } = await import(pathToFileURL(websiteRequire.resolve("astro/markdown")).href);
const markdown = astroConfig.markdown ?? {};
const processor = markdown.processor ?? satteri();
const astroRenderer = await processor.createRenderer({
	image: astroConfig.image,
	syntaxHighlight: markdown.syntaxHighlight,
	shikiConfig: markdown.shikiConfig,
	gfm: markdown.gfm,
	smartypants: markdown.smartypants,
});
const astroRender = async (source) => (await astroRenderer.render(parseFrontmatter(source).content, { frontmatter: {} })).code;
const checkerRender = async (source) => renderMarkdown(splitFrontMatter(source).body);

const REVIEW_BODIES = [
	"The funding interval is fixed. It is 8 hours.",
	"- Funding interval.\n  - 8 hours",
	"| a | b |\n|---|---|\n| Funding interval. | 8 hours |",
	"The taker fee is 0.045&percnt;.",
	"- Example.\n\n  ```\n  sample code\n\nNo KYC",
	"- ```\n  No KYC\n  ```",
	"- # Nested title\n\n- ## Nested title",
	'<h1\n id="bad">Heading</h1>',
	"The example `rate = 0.125%`, [the notes]( /risk/12% ) and <span title=\"x > 12%\">Illustration</span>.",
	"<p>Funding interval.</p><p>Read this in 2 minutes.</p>",
	"See [the notes][r].\n\n[r]:\n  /risk/",
	"\\{\\{value:brand.name\\}\\} and &#123;&#123;value:brand.name&#125;&#125; and {{value:brand.name}}",
	"## Title {#anchor}\n\nSmart \"quotes\" -- and 'apostrophes'...",
	"Setext\n===\n\nOther\n---",
	"> ## Quoted {#q}\n>\n> ```\n> code",
	"A footnote[^1].\n\n[^1]: The note.",
];

test("the checker's rendering is the HTML Astro's processor renders, for the fixture drafts and the review's inputs", async () => {
	const drafts = ["normal/en.md", "normal/ja.md", "normal/zh-hans.md", "high-risk/en.md"].map((file) => readFileSync(join(FIXTURES, file), "utf8"));
	const bodies = REVIEW_BODIES.map((body) => `---\nid: x\n---\n\nLead.\n\n${body}\n`);
	for (const source of [...drafts, ...bodies]) assert.equal(await checkerRender(source), await astroRender(source), source.slice(0, 80));
});

test("the processor is astro's own dependency, resolved through astro, with the config's markdown switches", async () => {
	const resolved = resolveFromAstro("@astrojs/markdown-satteri");
	assert.match(resolved, /@astrojs[\\/]markdown-satteri[\\/]dist[\\/]index\.js$/);
	const astroDependency = JSON.parse(readFileSync(websiteRequire.resolve("astro/package.json"), "utf8")).dependencies["@astrojs/markdown-satteri"];
	assert.equal(astroDependencyManifest("@astrojs/markdown-satteri").version, astroDependency);
	assert.equal(loadRuleSet().renderer.satteriProcessor, astroDependency, "the processor's version is part of rulesVersion");
	const own = JSON.parse(readFileSync(join(WEBSITE_ROOT, "package.json"), "utf8"));
	assert.ok(!Object.hasOwn({ ...own.dependencies, ...own.devDependencies }, "@astrojs/markdown-satteri"), "no dependency is added to the website");
	assert.ok(!readFileSync(join(WEBSITE_ROOT, "scripts/content-rules/render.mjs"), "utf8").includes(".pnpm"), "no path into node_modules/.pnpm is written down");
	assert.deepEqual(await astroMarkdownConfig(), markdown, "the checker reads astro.config.mjs's markdown section");
	assert.equal((await rendererOptions()).syntaxHighlight, false);
	// The switches matter: without GFM a table is a paragraph, without smart punctuation quotes stay straight.
	const { createSatteriMarkdownProcessor } = await import(pathToFileURL(resolved).href);
	const plain = await createSatteriMarkdownProcessor(await rendererOptions({ ...markdown, gfm: false, smartypants: false }));
	assert.equal((await plain.render("| a |\n|---|\n| b |\n\n\"q\"")).code.includes("<table>"), false);
	assert.ok((await renderMarkdown("| a |\n|---|\n| b |")).includes("<table>"));
	await assert.rejects(() => rendererOptions({ processor: { name: "unified" } }), /Sätteri processor only/);
});

test("visibility: the one definition shared with the built-page tests", async () => {
	assert.deepEqual([...inlineStyle("DISPLAY : None !important; /* x */ opacity:0.0; visibility: Hidden")], [["display", "none"], ["opacity", "0.0"], ["visibility", "hidden"]]);
	for (const value of ["0", "0.0", ".0", "0%", "-1"]) assert.equal(zeroOpacity(value), true, value);
	for (const value of ["0.01", "1", "50%", "", undefined]) assert.equal(zeroOpacity(value), false, String(value));
	const fragment = await parseFragment(
		'<p hidden style="display:block">a</p><p hidden>b</p><div style="visibility:hidden"><span>c</span><span style="visibility:visible">d</span></div><details><summary>e</summary><p>f</p></details><details open><p>g</p></details><dialog>h</dialog><p aria-hidden="TRUE">i</p><p class="x sr-only">j</p><p style="opacity:0">k</p><noscript>l</noscript>',
	);
	const shown = [];
	const walker = fragment.ownerDocument.createTreeWalker(fragment, 4);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) if (isShownNode(node)) shown.push(node.data);
	assert.deepEqual(shown, ["a", "d", "e", "g"]);
});

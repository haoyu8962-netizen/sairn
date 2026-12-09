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
import { astroDependencyManifest, parseFragment, renderMarkdown, resolveFromAstro } from "../scripts/content-rules/render.mjs";
import { isShownNode } from "../scripts/content-rules/visible.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");

// Astro's own way: astro.config.mjs's processor, createRenderer() with the options its content layer passes, its own
// front matter split (astro/markdown), the trimmed body, the parsed front matter and the file's URL, as the glob
// loader renders a .md entry (astro/dist/vite-plugin-markdown/content-entry-type.js).
const websiteRequire = createRequire(join(WEBSITE_ROOT, "package.json"));
const astroConfig = (await import(pathToFileURL(join(WEBSITE_ROOT, "astro.config.mjs")).href)).default;
const { parseFrontmatter } = await import(pathToFileURL(websiteRequire.resolve("astro/markdown")).href);
const markdown = astroConfig.markdown ?? {};
const astroRenderer = await markdown.processor.createRenderer({
	image: astroConfig.image,
	syntaxHighlight: markdown.syntaxHighlight,
	shikiConfig: markdown.shikiConfig,
	gfm: markdown.gfm,
	smartypants: markdown.smartypants,
});
const OUTSIDE = "/tmp/outside/page.md";
const astroRender = async (source, file = OUTSIDE) => {
	const parsed = parseFrontmatter(source);
	return (await astroRenderer.render(parsed.content.trim(), { frontmatter: parsed.frontmatter, fileURL: pathToFileURL(file) })).code;
};
const checkerRender = async (source, file = OUTSIDE) => {
	const split = splitFrontMatter(source);
	return renderMarkdown(split.body, { frontmatter: split.data ?? {}, file });
};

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
	"## &#82;&#105;&#115;&#107; {#risk}\n\nSee \\[A\\]\\[B\\] as notation.",
	"    indented code at the very start",
];

test("the checker's rendering is the HTML of astro.config.mjs's processor, called as the glob loader calls it", async () => {
	const drafts = ["normal/en.md", "normal/ja.md", "normal/zh-hans.md", "high-risk/en.md"].map((file) => readFileSync(join(FIXTURES, file), "utf8"));
	const bodies = REVIEW_BODIES.map((body) => `---\nid: x\n---\n\nLead.\n\n${body}\n`);
	for (const source of [...drafts, ...bodies]) assert.equal(await checkerRender(source), await astroRender(source), source.slice(0, 80));
	// The body is trimmed as Astro trims it: four leading spaces would otherwise make the lead a code block.
	const indented = "---\nid: x\n---\n\n    Lead, not code.\n";
	assert.equal(await checkerRender(indented), await astroRender(indented));
	assert.match(await checkerRender(indented), /^<p>Lead, not code\.<\/p>/);
});

test("one copy of the Markdown settings: astro.config.mjs and the checker both take markdown-options.mjs", async () => {
	const settings = await import(pathToFileURL(join(WEBSITE_ROOT, "markdown-options.mjs")).href);
	assert.equal(markdown.syntaxHighlight, settings.MARKDOWN_SETTINGS.syntaxHighlight);
	assert.equal(markdown.processor.name, "satteri");
	assert.deepEqual(markdown.processor.options.features, settings.MARKDOWN_SETTINGS.features);
	assert.deepEqual(markdown.processor.options.mdastPlugins.map((plugin) => plugin.name), [settings.RAW_HTML_PLUGIN]);
	const config = readFileSync(join(WEBSITE_ROOT, "astro.config.mjs"), "utf8");
	assert.match(config, /markdown: markdownConfig\(\),/, "astro.config.mjs writes no Markdown switch of its own");
	for (const file of ["integrations/publication.mjs"]) assert.doesNotMatch(readFileSync(join(WEBSITE_ROOT, file), "utf8"), /markdown/i, `${file} does not change the Markdown settings`);
	assert.deepEqual(loadRuleSet().markdown, settings.MARKDOWN_SETTINGS);
	// Changing a switch changes what the checker renders, and its rulesVersion.
	const plain = { ...settings.MARKDOWN_SETTINGS, features: { ...settings.MARKDOWN_SETTINGS.features, gfm: false } };
	assert.notEqual(loadRuleSet({ markdown: plain }).version, loadRuleSet().version, "gfm off changes rulesVersion");
	const quotes = { ...settings.MARKDOWN_SETTINGS, features: { ...settings.MARKDOWN_SETTINGS.features, smartPunctuation: false } };
	assert.notEqual(loadRuleSet({ markdown: quotes }).version, loadRuleSet().version, "smart punctuation off changes rulesVersion");
	assert.equal((await renderMarkdown("| a |\n|---|\n| b |", { settings: plain })).includes("<table>"), false);
	assert.ok((await renderMarkdown("| a |\n|---|\n| b |")).includes("<table>"));
});

test("the front matter and the file's URL reach the processor, as in the build", async () => {
	const seen = [];
	const { satteriModule: load } = await import(pathToFileURL(join(WEBSITE_ROOT, "markdown-options.mjs")).href);
	const { satteri } = await load();
	// A plugin that rewrites text from the front matter: the checker's call and Astro's call give the same result.
	const probe = { name: "probe", text(node, ctx) { seen.push([ctx.data.astro?.frontmatter?.revision, String(ctx.fileURL)]); } };
	const renderer = await satteri({ mdastPlugins: [probe] }).createRenderer({ syntaxHighlight: false });
	await renderer.render("Text.", { frontmatter: { revision: 3 }, fileURL: pathToFileURL("/tmp/learn/x/en.md") });
	assert.deepEqual(seen, [[3, "file:///tmp/learn/x/en.md"]]);
	const { renderDraft } = await import("../scripts/content-rules/render.mjs");
	const found = await renderDraft("Lead <b>x</b>.\n\n<!-- note -->", { frontmatter: { revision: 3 }, file: "/tmp/learn/x/en.md" });
	assert.deepEqual(found.rawHtml, [{ html: "<b>", line: 1 }, { html: "</b>", line: 1 }, { html: "<!-- note -->", line: 3 }], "the checker collects raw HTML instead of throwing");
	assert.equal(found.fileURL, "file:///tmp/learn/x/en.md", "the processor's plugins see the draft's URL");
});

test("the build's processor fails an article or a term with raw HTML, and leaves the legal pages alone (decision 1)", async () => {
	await assert.rejects(() => astroRender("---\nid: x\n---\n\nLead <span hidden>x</span>.\n", "/site/src/content/learn/x/en.md"), /RawHtmlError|holds raw HTML/);
	await assert.rejects(() => astroRender("---\nid: x\n---\n\nLead.\n\n<!-- note -->\n", "/fixtures/glossary/fixture-term/ja.md"), /holds raw HTML \(line 3/);
	assert.match(await astroRender("Terms <a id=\"x\"></a>text.\n", "/repo/legal/terms.md"), /<a id="x"><\/a>/);
	assert.match(await astroRender("Lead &amp; &#82;.\n", "/site/src/content/learn/x/en.md"), /Lead &amp; R\./, "character references are text, not HTML");
});

test("the processor is astro's own dependency, resolved through astro as an ESM import", async () => {
	const resolved = resolveFromAstro("@astrojs/markdown-satteri");
	assert.match(resolved, /@astrojs[\\/]markdown-satteri[\\/]dist[\\/]index\.js$/);
	const manifest = astroDependencyManifest("@astrojs/markdown-satteri");
	assert.equal(manifest.name, "@astrojs/markdown-satteri");
	const declared = JSON.parse(readFileSync(websiteRequire.resolve("astro/package.json"), "utf8")).dependencies["@astrojs/markdown-satteri"];
	// astro may declare an exact version or a range; the installed one is what rulesVersion records.
	if (/^\d+\.\d+\.\d+$/.test(declared)) assert.equal(manifest.version, declared);
	assert.equal(loadRuleSet().renderer.satteriProcessor, manifest.version, "the processor's version is part of rulesVersion");
	const own = JSON.parse(readFileSync(join(WEBSITE_ROOT, "package.json"), "utf8"));
	assert.ok(!Object.hasOwn({ ...own.dependencies, ...own.devDependencies }, "@astrojs/markdown-satteri"), "no dependency is added to the website");
	for (const file of ["scripts/content-rules/render.mjs", "markdown-options.mjs"]) assert.ok(!readFileSync(join(WEBSITE_ROOT, file), "utf8").includes(".pnpm"), `${file}: no path into node_modules/.pnpm`);
	// The ESM entry is read from the package's exports with the import condition, not from require's resolution.
	const { esmEntry } = await import(pathToFileURL(join(WEBSITE_ROOT, "markdown-options.mjs")).href);
	assert.equal(esmEntry({ exports: { ".": { require: "./cjs.js", import: "./esm.js" } } }), "./esm.js");
	assert.equal(esmEntry({ exports: { ".": { node: { import: "./node.mjs" }, default: "./x.js" } } }), "./node.mjs");
	assert.equal(esmEntry({ exports: "./only.js" }), "./only.js");
	assert.equal(esmEntry({ main: "./main.js" }), "./main.js");
	assert.equal(esmEntry({ exports: { ".": { require: "./cjs.js" } } }), null);
});

test("visibility: the one definition shared with the built-page tests; a style attribute is never read (decision 5)", async () => {
	const fragment = await parseFragment(
		'<p hidden style="display:block">a</p><p hidden>b</p><div style="visibility:hidden"><span>c</span><span style="visibility:visible">d</span></div><details><summary>e</summary><p>f</p></details><details open><p>g</p></details><dialog>h</dialog><p aria-hidden="TRUE">i</p><p class="x sr-only">j</p><p style="opacity:0">k</p><noscript>l</noscript><p style="display:none">m</p>',
	);
	const shown = [];
	const walker = fragment.ownerDocument.createTreeWalker(fragment, 4);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) if (isShownNode(node)) shown.push(node.data);
	assert.deepEqual(shown, ["c", "d", "e", "g", "k", "m"]);
});

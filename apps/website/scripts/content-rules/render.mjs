// Renders a draft's Markdown body the way the website build does (work package F, 2026-11-29: check the rendered
// result). The processor is Astro's own: @astrojs/markdown-satteri, the dependency of the installed `astro` package
// (resolved from astro's package.json, so no dependency of the website is added and the version is always the one
// the build uses), with the switches of the `markdown` section of apps/website/astro.config.mjs, passed the way
// Astro's content layer passes them (astro/dist/content/content-layer.js, #processMarkdown).
//
// The rendered HTML is parsed into a DOM with jsdom (a dev dependency of the website). Work package C's handling after
// rendering (src/lib/learn/markdown.ts: an explicit `{#id}` at the end of a heading becomes its id, `{{value:id}}`
// tokens become values) is applied by the reader in document.mjs, not here: this module returns exactly what Astro's
// processor returns, which tests/check-content-render.test.mjs compares with a direct call of the processor.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEBSITE_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const ASTRO_CONFIG = new URL("../../astro.config.mjs", import.meta.url);

const websiteRequire = createRequire(new URL("../../package.json", import.meta.url));

/** The path of a package as the installed `astro` resolves it (its own dependency, not one of the website's). */
export function resolveFromAstro(specifier) {
	const astroPackage = websiteRequire.resolve("astro/package.json");
	return createRequire(astroPackage).resolve(specifier);
}

/**
 * The package.json of a package astro depends on (found from its entry point, since a package's exports may not list
 * package.json), parsed.
 */
export function astroDependencyManifest(name) {
	let directory = dirname(resolveFromAstro(name));
	while (directory !== dirname(directory)) {
		const candidate = join(directory, "package.json");
		if (existsSync(candidate)) {
			const manifest = JSON.parse(readFileSync(candidate, "utf8"));
			if (manifest.name === name) return manifest;
		}
		directory = dirname(directory);
	}
	throw new Error(`no package.json of ${name} above ${resolveFromAstro(name)}`);
}

let processorModule = null;
/** @astrojs/markdown-satteri, as astro resolves it. */
export async function satteriModule() {
	processorModule ??= import(pathToFileURL(resolveFromAstro("@astrojs/markdown-satteri")).href);
	return processorModule;
}

let configMarkdown = null;
/** The `markdown` section of astro.config.mjs (an empty object when it has none). */
export async function astroMarkdownConfig() {
	configMarkdown ??= import(ASTRO_CONFIG.href).then((module) => module.default?.markdown ?? {});
	return configMarkdown;
}

/**
 * The options Astro passes to the processor's createRenderer(): image, syntaxHighlight, shikiConfig, gfm and
 * smartypants from the config, plus the processor's own plugins and features when the config names the Sätteri
 * processor (`markdown.processor: satteri({...})`). Another processor is refused: the checker would not render what
 * the build renders.
 */
export async function rendererOptions(markdown) {
	const config = markdown ?? (await astroMarkdownConfig());
	const processor = config.processor;
	if (processor !== undefined && processor?.name !== "satteri") {
		throw new Error(`astro.config.mjs sets markdown.processor "${processor?.name}"; the content checker renders with Astro's Sätteri processor only`);
	}
	const shared = { syntaxHighlight: config.syntaxHighlight, shikiConfig: config.shikiConfig, gfm: config.gfm, smartypants: config.smartypants };
	for (const key of Object.keys(shared)) if (shared[key] === undefined) delete shared[key];
	const own = processor?.options ?? {};
	return { ...shared, mdastPlugins: [...(own.mdastPlugins ?? [])], hastPlugins: [...(own.hastPlugins ?? [])], features: { ...(own.features ?? {}) } };
}

let renderer = null;
async function defaultRenderer() {
	renderer ??= (async () => {
		const { createSatteriMarkdownProcessor } = await satteriModule();
		return createSatteriMarkdownProcessor(await rendererOptions());
	})();
	return renderer;
}

/** The HTML Astro renders for a Markdown body (the text after the front matter). */
export async function renderMarkdown(body) {
	const processor = await defaultRenderer();
	const { code } = await processor.render(body, { frontmatter: {} });
	return code;
}

let jsdom = null;
/** jsdom's JSDOM class, resolved from the website (a dev dependency). */
export async function jsdomClass() {
	jsdom ??= import(pathToFileURL(websiteRequire.resolve("jsdom")).href).then((module) => module.JSDOM);
	return jsdom;
}

/** Parses an HTML fragment (rendered body or any snippet) into a DocumentFragment, as the browser parses <body> content. */
export async function parseFragment(html) {
	const JSDOM = await jsdomClass();
	return JSDOM.fragment(html);
}

export { WEBSITE_ROOT };

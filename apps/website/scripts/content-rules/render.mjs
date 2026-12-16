// Renders a draft's Markdown body the way the website build does (work package F, 2026-11-29: check the rendered
// result). The settings and the processor are the website's one copy, apps/website/markdown-options.mjs, which
// astro.config.mjs uses too (integration round 1, decision 4); the call is the one Astro's glob loader makes for a .md
// entry (astro/dist/vite-plugin-markdown/content-entry-type.js): the body after the front matter, trimmed, with the
// parsed front matter and the file's URL.
//
// The rendered HTML is parsed into a DOM with jsdom (a dev dependency of the website). Work package C's handling after
// rendering (src/lib/learn/markdown.ts: an explicit `{#id}` at the end of a heading becomes its id, `{{value:id}}`
// tokens become values) is applied by the reader in document.mjs, not here: this module returns exactly what Astro's
// processor returns, which tests/check-content-render.test.mjs compares with the build's own call.

import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { astroDependency, MARKDOWN_SETTINGS, markdownConfig, resolveFromAstro, satteriModule } from "../../markdown-options.mjs";

export { resolveFromAstro, satteriModule };
export const WEBSITE_ROOT = fileURLToPath(new URL("../../", import.meta.url));

const websiteRequire = createRequire(new URL("../../package.json", import.meta.url));

/** The package.json of a package astro depends on, parsed. */
export function astroDependencyManifest(name) {
	return astroDependency(name).manifest;
}

// One renderer per settings object; the raw HTML each render finds goes to the sink of its front matter object.
const renderers = new WeakMap();
const sinks = new WeakMap();

function rendererFor(settings) {
	let renderer = renderers.get(settings);
	if (!renderer) {
		const config = markdownConfig(settings, {
			onRawHtml: (found, ctx) => {
				const sink = sinks.get(ctx.data.astro?.frontmatter);
				if (!sink) return;
				sink.found.push(...found);
				sink.fileURL = ctx.fileURL ? String(ctx.fileURL) : null;
			},
		});
		renderer = config.processor.createRenderer({ syntaxHighlight: config.syntaxHighlight });
		renderers.set(settings, renderer);
	}
	return renderer;
}

/**
 * Renders the text after a draft's front matter as the build does. `frontmatter` is the parsed front matter (passed
 * to the processor as Astro passes it), `file` the draft's path (its URL is passed too) and `settings` the Markdown
 * settings (the website's, unless a test changes one). Returns the HTML, the raw HTML the body holds (each with its
 * line in the trimmed body) and the file URL the processor saw. The front matter reaches the processor's plugins:
 * the raw HTML is found through it.
 */
export async function renderDraft(body, { frontmatter = {}, file, settings = MARKDOWN_SETTINGS } = {}) {
	const renderer = await rendererFor(settings);
	const matter = frontmatter && typeof frontmatter === "object" ? { ...frontmatter } : {};
	const sink = { found: [], fileURL: null };
	sinks.set(matter, sink);
	const { code } = await renderer.render(body.trim(), { frontmatter: matter, fileURL: file ? pathToFileURL(file) : undefined });
	// `fileURL` is the URL the processor's plugins saw (tests check it is the draft's).
	return { html: code, rawHtml: sink.found, fileURL: sink.fileURL };
}

/** The HTML Astro renders for a Markdown body (the text after the front matter). */
export async function renderMarkdown(body, options) {
	return (await renderDraft(body, options)).html;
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

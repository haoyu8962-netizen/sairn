// The website's Markdown settings, in one place (integration round 1, 2026-11-29, decision 4): astro.config.mjs takes
// its `markdown` section from markdownConfig(), and the content checker (scripts/content-rules/render.mjs) renders
// drafts with the same settings, through the same processor, the way Astro's content layer calls it (the body after
// the front matter, trimmed, with the parsed front matter and the file's URL). The serialised settings
// (markdownSettingsData()) are part of the checker's rulesVersion, so changing a switch here changes it.
//
// The processor is Astro's own Sätteri processor (@astrojs/markdown-satteri), a dependency of the installed `astro`
// and not of the website: it is resolved through astro's package.json, and its ESM entry is read from the package's
// own `exports` (the build imports it as ESM).
//
// Drafts are Markdown only (content-format §6, shared contract §4.2 as changed on 2026-11-29): an article or a term
// whose body holds raw HTML (a block or inline tag, an HTML comment) fails. rawHtmlPlugin() finds every `html` node of
// the Markdown tree, with its line, and does not change the tree: in the build it throws RawHtmlError for the files
// of the learn and glossary collections (DRAFT_FILE), which fails the content sync; the checker passes its own
// `onRawHtml` and reports them. Character references are text, not HTML, and stay allowed.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The switches, explicit (these are also the processor's defaults): GFM and smart punctuation on, no highlighter. */
export const MARKDOWN_SETTINGS = Object.freeze({
	syntaxHighlight: false,
	features: Object.freeze({ gfm: true, smartPunctuation: true }),
});

export const RAW_HTML_PLUGIN = "website-drafts-markdown-only";

/** An article or a term: `…/learn/<slug>/<file>.md` or `…/glossary/<term>/<file>.md`, real or fixture. */
export const DRAFT_FILE = /(?:^|[\\/])(?:learn|glossary)[\\/][^\\/]+[\\/][^\\/]+\.md$/;

/** The raw HTML of one draft, with lines of the rendered body (the text after the front matter, trimmed). */
export class RawHtmlError extends Error {
	constructor(file, found) {
		const list = found.map((entry) => `line ${entry.line ?? "?"}: ${JSON.stringify(entry.html.slice(0, 60))}`).join("; ");
		super(`${file}: the body holds raw HTML (${list}); drafts are Markdown only, without HTML tags or comments (content-format §6)`);
		this.name = "RawHtmlError";
		this.file = file;
		this.found = found;
	}
}

/**
 * The mdast plugin that finds raw HTML. `onRawHtml(found, ctx)`, when given, gets the list of every document (empty
 * when it has none); without it, a draft file (DRAFT_FILE, by the render's fileURL) with raw HTML throws RawHtmlError, and any
 * other file (the legal pages, the blog) is left alone.
 */
export function rawHtmlPlugin({ onRawHtml } = {}) {
	return {
		name: RAW_HTML_PLUGIN,
		options: { position: true },
		html(node, ctx) {
			ctx.data.websiteRawHtml ??= [];
			ctx.data.websiteRawHtml.push({ html: node.value, line: node.position?.start?.line ?? null });
		},
		after(_root, ctx) {
			const found = ctx.data.websiteRawHtml ?? [];
			ctx.data.websiteRawHtml = [];
			if (onRawHtml) {
				onRawHtml(found, ctx);
				return;
			}
			if (found.length === 0) return;
			const file = ctx.fileURL ? fileURLToPath(ctx.fileURL) : null;
			if (file !== null && DRAFT_FILE.test(file)) throw new RawHtmlError(file, found);
		},
	};
}

/** The settings as data, for rulesVersion: the switches and the plugins by name. */
export function markdownSettingsData(settings = MARKDOWN_SETTINGS) {
	return { syntaxHighlight: settings.syntaxHighlight, features: { ...settings.features }, mdastPlugins: [RAW_HTML_PLUGIN], hastPlugins: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// The processor, as the installed astro resolves it

const websiteRequire = createRequire(new URL("./package.json", import.meta.url));

/** The directory and package.json of a package astro depends on (found from astro's own resolution). */
export function astroDependency(name) {
	const astroPackage = websiteRequire.resolve("astro/package.json");
	let directory = dirname(createRequire(astroPackage).resolve(name));
	while (directory !== dirname(directory)) {
		const candidate = join(directory, "package.json");
		if (existsSync(candidate)) {
			const manifest = JSON.parse(readFileSync(candidate, "utf8"));
			if (manifest.name === name) return { directory, manifest };
		}
		directory = dirname(directory);
	}
	throw new Error(`no package.json of ${name} found through astro`);
}

/** The entry of `exports["."]` under the conditions an ESM import uses (import, node, default), else `main`. */
export function esmEntry(manifest) {
	let target = manifest.exports;
	if (target && typeof target === "object" && !Array.isArray(target) && Object.keys(target).some((key) => key.startsWith("."))) target = target["."];
	for (let depth = 0; target && typeof target === "object" && depth < 8; depth += 1) {
		const condition = ["import", "node", "default"].find((name) => Object.hasOwn(target, name));
		if (condition === undefined) return null;
		target = target[condition];
	}
	if (typeof target === "string") return target;
	return typeof manifest.main === "string" ? manifest.main : "index.js";
}

/** The file an ESM import of `name` from astro loads. */
export function resolveFromAstro(name) {
	const { directory, manifest } = astroDependency(name);
	const entry = esmEntry(manifest);
	if (entry === null) throw new Error(`${name} has no ESM entry`);
	return join(directory, entry);
}

let satteriPackage = null;
/** @astrojs/markdown-satteri, as astro resolves it. */
export function satteriModule() {
	satteriPackage ??= import(pathToFileURL(resolveFromAstro("@astrojs/markdown-satteri")).href);
	return satteriPackage;
}

/**
 * The `markdown` section of astro.config.mjs: the switches, and Astro's Sätteri processor with the raw HTML plugin.
 * The checker calls it with its own `onRawHtml`; the plugin changes nothing, so the HTML is the build's.
 */
export function markdownConfig(settings = MARKDOWN_SETTINGS, { onRawHtml } = {}) {
	const options = { mdastPlugins: [rawHtmlPlugin({ onRawHtml })], hastPlugins: [], features: { ...settings.features } };
	return {
		syntaxHighlight: settings.syntaxHighlight,
		processor: {
			name: "satteri",
			options,
			async createRenderer(shared) {
				const { satteri } = await satteriModule();
				return satteri(options).createRenderer(shared);
			},
		},
	};
}

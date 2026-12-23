// The learn and glossary collections as the build reads them: loaded once, checked once per scope and clock by
// pages.ts, shared by the providers and the routes. Only the Astro build imports this module (astro:content).

import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publicDir, root } from "astro:config/server";
import { getCollection } from "astro:content";
import snapshot from "../../data/market-structure.json" with { type: "json" };
import type { ValueSource } from "../values/registry.ts";
import { fixtureRoot } from "./files.ts";
import { buildContentReport, ContentError, type ContentDocument, type ContentEntry, type ContentReport } from "./pages.ts";
import { templateIds } from "./template-ids.ts";
import type { FactsData, GlossaryData, GlossaryPointerData, LearnData } from "./schema.ts";

export const VALUE_SOURCE: ValueSource = { snapshot };

/**
 * Where body images are read from (images.ts): public/, which Astro copies into the site, and, while the fixture switch
 * is on, the fixture root's public/ (tests/fixtures/content/public/), which no build copies: only the built-site
 * tests that look at fixture images serve it.
 */
function imageRoots(): string[] {
	const fixtures = fixtureRoot();
	const roots = [fileURLToPath(publicDir)];
	if (fixtures !== null) roots.push(join(isAbsolute(fixtures) ? fixtures : join(fileURLToPath(root), fixtures), "public"));
	return roots;
}

// The .astro sources the article and term templates may import, by path from the website root (`/src/…` → `src/…`);
// template-ids.ts follows the imports from the two route files.
const TEMPLATE_SOURCES = import.meta.glob(["/src/pages/**/*.astro", "/src/components/**/*.astro", "/src/layouts/**/*.astro"], {
	query: "?raw",
	import: "default",
	eager: true,
}) as Record<string, string>;

let reservedIds: string[] | undefined;

/** Every id the article and term templates write; a template whose ids cannot be read fails the build. */
export function contentTemplateIds(): string[] {
	if (reservedIds === undefined) {
		const sources = new Map(Object.entries(TEMPLATE_SOURCES).map(([path, source]) => [path.replace(/^\//, ""), source]));
		const result = templateIds(sources);
		if (result.problems.length > 0) throw new ContentError(result.problems);
		reservedIds = result.ids;
	}
	return reservedIds;
}

export type RenderedEntry<Data> = ContentEntry<Data>;

export interface LoadedContent {
	learn: RenderedEntry<LearnData>[];
	glossary: RenderedEntry<GlossaryData>[];
	facts: ContentEntry<FactsData>[];
	pointers: ContentEntry<GlossaryPointerData>[];
}

let loaded: Promise<LoadedContent> | undefined;

/** pages.ts checks the rendered body only when it is there; in the build it must be, for every article and term. */
function rendered<Data>(entries: RenderedEntry<Data>[]): RenderedEntry<Data>[] {
	for (const entry of entries) {
		if (typeof entry.rendered?.html !== "string") throw new Error(`${entry.filePath ?? entry.id}: the collection did not render this file`);
	}
	return entries;
}

export function loadContent(): Promise<LoadedContent> {
	loaded ??= (async () => ({
		learn: rendered((await getCollection("learn")) as RenderedEntry<LearnData>[]),
		glossary: rendered((await getCollection("glossary")) as RenderedEntry<GlossaryData>[]),
		facts: (await getCollection("facts")) as ContentEntry<FactsData>[],
		pointers: (await getCollection("glossary-pointers")) as ContentEntry<GlossaryPointerData>[],
	}))();
	return loaded;
}

/** The clock of a caller that wants the documents only; the providers read the same report at the build's clock. */
const EPOCH = new Date(0);

const reports = new Map<string, Promise<ContentReport>>();

/** The checked report of one scope at the build's clock; computed once per scope and clock. */
export function contentReport(scope: "real" | "fixture", now: Date): Promise<ContentReport> {
	const cacheKey = `${scope}@${now.getTime()}`;
	let report = reports.get(cacheKey);
	if (!report) {
		report = loadContent().then((content) => buildContentReport({ ...content, values: VALUE_SOURCE, now, scope, templateIds: contentTemplateIds(), checkDataDays: now !== EPOCH, imageRoots: imageRoots() }));
		reports.set(cacheKey, report);
	}
	return report;
}

/** Keys of every article and term the collections hold, fixtures included when the switch is on. */
export async function contentKeys(): Promise<Set<string>> {
	const content = await loadContent();
	return new Set([
		...content.learn.map((entry) => `learn/${entry.id.split("/")[0]}`),
		...content.glossary.map((entry) => `glossary/${entry.id.split("/")[0]}`),
	]);
}

export interface RenderedDocument extends ContentDocument {
	/** The body as Astro rendered it, before transformHtml(). */
	html: string;
}

/** Every checked article and term file (both scopes), by `<key>|<locale>`, with its rendered body. */
export async function contentDocuments(): Promise<Map<string, RenderedDocument>> {
	const content = await loadContent();
	const html = new Map<string, string>();
	for (const entry of [...content.learn, ...content.glossary]) html.set(entry.filePath ?? entry.id, entry.rendered?.html ?? "");
	const documents = new Map<string, RenderedDocument>();
	for (const scope of ["real", "fixture"] as const) {
		for (const document of (await contentReport(scope, EPOCH)).documents) {
			documents.set(`${document.key}|${document.locale}`, { ...document, html: html.get(document.filePath) ?? "" });
		}
	}
	return documents;
}

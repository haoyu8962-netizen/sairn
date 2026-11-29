// The ids the article and term pages' templates write themselves (shared contract §4.2, content-format §6.1): a body
// may not take any of them. They are read from the templates, never listed by hand: from the two route files, every
// .astro file they import (and those import, layouts, header and footer included) is read, and each `id="…"` in its
// markup is collected. An id written as an expression (`id={…}`) cannot be known before rendering, so it is a problem
// instead; the built-page test (tests/built/learn-fixture-build.test.mjs) looks at the final DOM either way.
// Pure: the build passes the sources through Vite (collections.ts), node tests read them from disk.

import { decodeHtml } from "./markdown.ts";

/** The route files of article and term pages, relative to the website root. */
export const CONTENT_TEMPLATE_ENTRIES: readonly string[] = [
	"src/pages/[...locale]/learn/[slug].astro",
	"src/pages/[...locale]/glossary/[term].astro",
];

export interface TemplateIds {
	/** Every id the templates write, decoded, in the order found, without repeats. */
	ids: string[];
	/** Every .astro file read, relative to the website root. */
	files: string[];
	problems: string[];
}

const IMPORT = /^\s*import\s+(?:[^"';]*?\s+from\s+)?["']([^"']+\.astro)["']/gm;
const ID_ATTRIBUTE = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{[^{}]*\})*)\})/g;
const STRING_EXPRESSION = /^\s*(?:"([^"\\]*)"|'([^'\\]*)'|`([^`\\$]*)`)\s*$/;

function directoryOf(path: string): string {
	return path.slice(0, path.lastIndexOf("/"));
}

function resolveImport(from: string, specifier: string): string | null {
	if (specifier.startsWith("@/")) return `src/${specifier.slice(2)}`;
	if (!specifier.startsWith(".")) return null;
	const parts = directoryOf(from).split("/");
	for (const part of specifier.split("/")) {
		if (part === "..") parts.pop();
		else if (part !== ".") parts.push(part);
	}
	return parts.join("/");
}

/** The front matter (code fence) and the markup of an .astro file. */
function split(source: string): { code: string; markup: string } {
	const fence = /^\s*---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(source);
	return fence ? { code: fence[1] as string, markup: source.slice(fence[0].length) } : { code: "", markup: source };
}

/** Reads the templates from `entries` on: `sources` maps paths relative to the website root to .astro sources. */
export function templateIds(sources: ReadonlyMap<string, string>, entries: readonly string[] = CONTENT_TEMPLATE_ENTRIES): TemplateIds {
	const ids: string[] = [];
	const problems: string[] = [];
	const files: string[] = [];
	const queue = [...entries];
	const seen = new Set<string>();
	while (queue.length > 0) {
		const file = queue.shift() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const source = sources.get(file);
		if (source === undefined) {
			problems.push(`${file}: a template of the article and term pages that was not found`);
			continue;
		}
		files.push(file);
		const { code, markup } = split(source);
		for (const match of code.matchAll(IMPORT)) {
			const target = resolveImport(file, match[1] as string);
			if (target === null) problems.push(`${file}: cannot resolve the template import "${match[1]}"`);
			else queue.push(target);
		}
		for (const match of markup.matchAll(ID_ATTRIBUTE)) {
			let id: string | undefined = match[1] ?? match[2];
			if (id === undefined) {
				const literal = STRING_EXPRESSION.exec(match[3] as string);
				id = literal ? (literal[1] ?? literal[2] ?? literal[3]) : undefined;
			}
			if (id === undefined) {
				problems.push(`${file}: id={${match[3]}} is not a plain literal; the body check reserves the template's ids, so write them literally`);
				continue;
			}
			const decoded = decodeHtml(id);
			if (!ids.includes(decoded)) ids.push(decoded);
		}
	}
	return { ids, files, problems };
}

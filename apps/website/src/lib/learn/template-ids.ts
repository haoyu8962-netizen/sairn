// The ids the article and term pages' templates write themselves (shared contract §4.2, content-format §6.1): a body
// may not take any of them. They are read from the templates, never listed by hand: from the two route files, every
// .astro file they import (and those import, layouts, header and footer included) is read, and each `id="…"` in its
// markup is collected, as a tag's own attribute (quoted, unquoted or a literal expression; idAttributes()). Comments (`<!-- … -->`, `{/* … */}`) are not markup. An id written as an expression (`id={…}`)
// cannot be known before rendering, so it is a problem instead. So is an attribute spread, unless it is an object
// literal whose `id`, if any, is a plain string (then that id is collected), or it passes on the rest of the
// component's own props (`const { …, ...rest } = Astro.props` and `{...rest}`: an id there is written by a caller,
// whose markup is read too). The built-page test (tests/built/learn-fixture-build.test.mjs) looks at the final DOM
// either way. Pure: the build passes the sources through Vite (collections.ts), node tests read them from disk.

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
const STRING_EXPRESSION = /^\s*(?:"([^"\\]*)"|'([^'\\]*)'|`([^`\\$]*)`)\s*$/;
const COMMENTS = /<!--[\s\S]*?-->|\{\s*\/\*[\s\S]*?\*\/\s*\}/g;
const PROPS_REST = /\.\.\.\s*([A-Za-z_$][\w$]*)\s*\}\s*=\s*Astro\.props\b/g;
const IDENTIFIER = /^\s*([A-Za-z_$][\w$]*)\s*$/;
const OBJECT_ID = /(?:^|[{,])\s*(?:id|"id"|'id')\s*(?::\s*([^,}]*))?(?=[,}])/;

/** The index after the balanced `{…}` that starts at `markup[at]`, strings skipped (markup.length when unclosed). */
function expressionEnd(markup: string, at: number): number {
	let depth = 0;
	let quote: string | null = null;
	for (let index = at; index < markup.length; index++) {
		const character = markup[index] as string;
		if (quote !== null) {
			if (character === "\\") index++;
			else if (character === quote) quote = null;
			continue;
		}
		if (character === '"' || character === "'" || character === "`") quote = character;
		else if (character === "{") depth++;
		else if (character === "}" && --depth === 0) return index + 1;
	}
	return markup.length;
}

type IdValue = { kind: "string"; value: string } | { kind: "expression"; value: string };

const RAW_TEXT = new Set(["script", "style"]);

/**
 * The `id` attribute of every start tag in `markup`, read the way the tag is parsed (integration round 1, C minor 1):
 * quoted, unquoted (`id=main`) or an expression (`id={…}`); an `id="…"` inside another attribute's value is not one.
 * The contents of <script> and <style> are not markup.
 */
function idAttributes(markup: string): IdValue[] {
	const ids: IdValue[] = [];
	let index = 0;
	while (index < markup.length) {
		const open = markup.indexOf("<", index);
		if (open < 0) break;
		const name = /^<([A-Za-z][\w:.-]*)/.exec(markup.slice(open, open + 64))?.[1];
		if (name === undefined) {
			index = open + 1;
			continue;
		}
		index = open + 1 + name.length;
		for (;;) {
			while (index < markup.length && /\s/.test(markup[index] as string)) index++;
			if (index >= markup.length) break;
			const character = markup[index] as string;
			if (character === ">") {
				index++;
				break;
			}
			if (markup.startsWith("/>", index)) {
				index += 2;
				break;
			}
			if (character === "{") {
				index = expressionEnd(markup, index);
				continue;
			}
			const start = index;
			while (index < markup.length && !/[\s=>]/.test(markup[index] as string) && !markup.startsWith("/>", index)) index++;
			const attribute = markup.slice(start, index);
			if (attribute === "") {
				index++;
				continue;
			}
			let probe = index;
			while (probe < markup.length && /\s/.test(markup[probe] as string)) probe++;
			if (markup[probe] !== "=") continue;
			index = probe + 1;
			while (index < markup.length && /\s/.test(markup[index] as string)) index++;
			const quote = markup[index];
			let value: IdValue;
			if (quote === '"' || quote === "'") {
				const close = markup.indexOf(quote, index + 1);
				const end = close < 0 ? markup.length : close;
				value = { kind: "string", value: markup.slice(index + 1, end) };
				index = end + 1;
			} else if (quote === "{") {
				const end = expressionEnd(markup, index);
				value = { kind: "expression", value: markup.slice(index + 1, Math.max(index + 1, end - 1)) };
				index = end;
			} else {
				const begin = index;
				while (index < markup.length && !/[\s>]/.test(markup[index] as string) && !markup.startsWith("/>", index)) index++;
				value = { kind: "string", value: markup.slice(begin, index) };
			}
			if (attribute.toLowerCase() === "id") ids.push(value);
		}
		if (RAW_TEXT.has(name.toLowerCase())) {
			const close = markup.toLowerCase().indexOf(`</${name.toLowerCase()}`, index);
			index = close < 0 ? markup.length : close;
		}
	}
	return ids;
}

/** The expression of every attribute spread `{...expression}` in `markup`, braces balanced, strings skipped. */
function spreadsIn(markup: string): string[] {
	const spreads: string[] = [];
	for (const match of markup.matchAll(/\{\s*\.\.\./g)) {
		let depth = 0;
		let quote: string | null = null;
		let end = -1;
		for (let index = match.index; index < markup.length; index++) {
			const character = markup[index] as string;
			if (quote !== null) {
				if (character === "\\") index++;
				else if (character === quote) quote = null;
				continue;
			}
			if (character === '"' || character === "'" || character === "`") quote = character;
			else if (character === "{") depth++;
			else if (character === "}" && --depth === 0) {
				end = index;
				break;
			}
		}
		spreads.push(markup.slice(match.index + match[0].length, end < 0 ? markup.length : end));
	}
	return spreads;
}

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
		const { code, markup: raw } = split(source);
		const markup = raw.replace(COMMENTS, "");
		const propsRest = new Set([...code.matchAll(PROPS_REST)].map((match) => match[1] as string));
		for (const match of code.matchAll(IMPORT)) {
			const target = resolveImport(file, match[1] as string);
			if (target === null) problems.push(`${file}: cannot resolve the template import "${match[1]}"`);
			else queue.push(target);
		}
		for (const attribute of idAttributes(markup)) {
			let id: string | undefined = attribute.kind === "string" ? attribute.value : undefined;
			if (attribute.kind === "expression") {
				const literal = STRING_EXPRESSION.exec(attribute.value);
				id = literal ? (literal[1] ?? literal[2] ?? literal[3]) : undefined;
			}
			if (id === undefined) {
				problems.push(`${file}: id={${attribute.value}} is not a plain literal; the body check reserves the template's ids, so write them literally`);
				continue;
			}
			const decoded = decodeHtml(id);
			if (!ids.includes(decoded)) ids.push(decoded);
		}
		for (const spread of spreadsIn(markup)) {
			const name = IDENTIFIER.exec(spread)?.[1];
			if (name !== undefined && propsRest.has(name)) continue;
			const object = /^\s*\{([\s\S]*)\}\s*$/.exec(spread)?.[1];
			if (object === undefined || object.includes("[") || object.includes("...")) {
				problems.push(`${file}: the attribute spread {...${spread.trim()}} cannot be read; write ids literally`);
				continue;
			}
			const idEntry = OBJECT_ID.exec(`{${object}}`);
			if (idEntry === null) continue;
			const literal = idEntry[1] === undefined ? null : STRING_EXPRESSION.exec(idEntry[1]);
			const id = literal ? (literal[1] ?? literal[2] ?? literal[3]) : undefined;
			if (id === undefined) {
				problems.push(`${file}: the id in the attribute spread {...${spread.trim()}} is not a plain literal; write ids literally`);
				continue;
			}
			const decoded = decodeHtml(id);
			if (!ids.includes(decoded)) ids.push(decoded);
		}
	}
	return { ids, files, problems };
}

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

interface TagAttributes {
	ids: IdValue[];
	/** The expression of every attribute spread `{...expression}` in a tag's attribute list (not in a value). */
	spreads: string[];
}

const RAW_TEXT = new Set(["script", "style"]);

/**
 * The `id` attribute of every start tag in `markup`, read the way the tag is parsed (integration round 1, C minor 1):
 * quoted, unquoted (`id=main`) or an expression (`id={…}`); an `id="…"` inside another attribute's value is not one.
 * The contents of <script> and <style> are not markup.
 */
function idAttributes(markup: string): TagAttributes {
	const ids: IdValue[] = [];
	const spreads: string[] = [];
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
				const end = expressionEnd(markup, index);
				// An attribute spread sits where an attribute name would: `<div {...props}>`. The same characters in a
				// quoted value (`title="{...example}"`) are text (integration round 2, C minor 1).
				const spread = /^\{\s*\.\.\.([\s\S]*)\}$/.exec(markup.slice(index, end));
				if (spread) spreads.push(spread[1] as string);
				index = end;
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
	return { ids, spreads };
}

/**
 * The top-level properties of an object literal's body (`id: "a", title: 'x,y'`), split at the commas outside strings
 * and brackets: each as `{ key, value }`, `key` null for a property that is not `name: value` with a plain name
 * (a computed key, a shorthand, a method, a spread).
 */
function objectProperties(body: string): { key: string | null; value: string }[] {
	const pieces: string[] = [];
	let depth = 0;
	let quote: string | null = null;
	let start = 0;
	for (let index = 0; index < body.length; index++) {
		const character = body[index] as string;
		if (quote !== null) {
			if (character === "\\") index++;
			else if (character === quote) quote = null;
			continue;
		}
		if (character === '"' || character === "'" || character === "`") quote = character;
		else if ("{[(".includes(character)) depth++;
		else if ("}])".includes(character)) depth--;
		else if (character === "," && depth === 0) {
			pieces.push(body.slice(start, index));
			start = index + 1;
		}
	}
	pieces.push(body.slice(start));
	return pieces
		.filter((piece) => piece.trim() !== "")
		.map((piece) => {
			const property = /^\s*(?:([A-Za-z_$][\w$]*)|"([^"\\]*)"|'([^'\\]*)')\s*:([\s\S]*)$/.exec(piece);
			if (property === null) return { key: null, value: piece };
			return { key: (property[1] ?? property[2] ?? property[3]) as string, value: property[4] as string };
		});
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
		const tags = idAttributes(markup);
		for (const attribute of tags.ids) {
			let id: string | undefined = attribute.kind === "string" ? attribute.value : undefined;
			if (attribute.kind === "expression") {
				const literal = STRING_EXPRESSION.exec(attribute.value);
				id = literal ? (literal[1] ?? literal[2] ?? literal[3]) : undefined;
			}
			if (id === undefined) {
				problems.push(`${file}: id={${attribute.value}} is not a plain literal; the body check reserves the template's ids, so write them literally`);
				continue;
			}
			const decoded = decodeHtml(id, { attribute: true });
			if (!ids.includes(decoded)) ids.push(decoded);
		}
		for (const spread of tags.spreads) {
			const name = IDENTIFIER.exec(spread)?.[1];
			if (name !== undefined && propsRest.has(name)) continue;
			const object = /^\s*\{([\s\S]*)\}\s*$/.exec(spread)?.[1];
			const properties = object === undefined ? null : objectProperties(object);
			// Only an object literal of plain `name: value` properties can be read; a computed key, a shorthand or a
			// nested spread could write an id.
			if (properties === null || properties.some((property) => property.key === null)) {
				problems.push(`${file}: the attribute spread {...${spread.trim()}} cannot be read; write ids literally`);
				continue;
			}
			// As in JavaScript, the last `id` of the object is the one it has.
			const idProperty = properties.filter((property) => property.key === "id").at(-1);
			if (idProperty === undefined) continue;
			const literal = STRING_EXPRESSION.exec(idProperty.value);
			const id = literal ? (literal[1] ?? literal[2] ?? literal[3]) : undefined;
			if (id === undefined) {
				problems.push(`${file}: the id in the attribute spread {...${spread.trim()}} is not a plain literal; write ids literally`);
				continue;
			}
			const decoded = decodeHtml(id, { attribute: true });
			if (!ids.includes(decoded)) ids.push(decoded);
		}
	}
	return { ids, files, problems };
}

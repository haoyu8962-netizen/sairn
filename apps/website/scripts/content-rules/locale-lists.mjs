// Per-language lists of forbidden wordings (work package F, deliverable 2): scripts/content-rules/locales/<code>.json,
// one file per non-English locale of the locale table. Codex drafts the lists and Claude checks them against the
// rules; this module only reads and validates them. Format:
//
//   { "locale": "ja", "source": "who drafted it and against what",
//     "entries": [ { "id": "ja.r5.max-leverage", "rule": "R5", "pattern": "最大レバレッジ", "flags": "u",
//                    "positive": ["…"], "negative": ["…"], "why": "…" } ] }
//
// A missing file for a locale the checker needs, a malformed file, an unknown key, a pattern that does not compile,
// or an example that does not behave as declared are all errors: the checker stops with exit code 2.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCALE_CODES } from "../../src/i18n/locales.ts";

export const LOCALE_LISTS_DIR = fileURLToPath(new URL("./locales/", import.meta.url));
export const LIST_RULES = ["R2", "R3", "R5", "R9", "R12", "withdrawn", "latency"];
export const LIST_LOCALES = LOCALE_CODES.filter((code) => code !== "en");
const ALLOWED_FLAGS = new Set(["i", "m", "s", "u", "v"]);
const ROOT_KEYS = ["locale", "source", "entries"];
const ENTRY_KEYS = ["id", "rule", "pattern", "flags", "positive", "negative", "why"];

export class LocaleListError extends Error {}

/** Validates one parsed list; returns it with each entry's compiled `regex`. Throws LocaleListError with every problem. */
export function validateLocaleList(list, { file = "<list>", expectedLocale } = {}) {
	const problems = [];
	const fail = (message) => problems.push(`${file}: ${message}`);
	if (typeof list !== "object" || list === null || Array.isArray(list)) throw new LocaleListError(`${file}: not a JSON object`);
	for (const key of Object.keys(list)) if (!ROOT_KEYS.includes(key)) fail(`unknown key "${key}"`);
	for (const key of ROOT_KEYS) if (!Object.hasOwn(list, key)) fail(`missing "${key}"`);
	if (!LIST_LOCALES.includes(list.locale)) fail(`"locale" must be one of ${LIST_LOCALES.join(", ")}, not ${JSON.stringify(list.locale)}`);
	if (expectedLocale && list.locale !== expectedLocale) fail(`"locale" is ${JSON.stringify(list.locale)} but the file is for ${expectedLocale}`);
	if (typeof list.source !== "string" || list.source.trim() === "") fail(`"source" must be a non-empty string`);
	if (!Array.isArray(list.entries) || list.entries.length === 0) fail(`"entries" must be a non-empty array`);
	const ids = new Set();
	const entries = [];
	for (const [index, entry] of (Array.isArray(list.entries) ? list.entries : []).entries()) {
		const where = `entries[${index}]`;
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
			fail(`${where} is not an object`);
			continue;
		}
		for (const key of Object.keys(entry)) if (!ENTRY_KEYS.includes(key)) fail(`${where}: unknown key "${key}"`);
		for (const key of ENTRY_KEYS) if (!Object.hasOwn(entry, key)) fail(`${where}: missing "${key}"`);
		if (typeof entry.id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(entry.id)) fail(`${where}: "id" must match [a-z0-9][a-z0-9._-]*`);
		else if (ids.has(entry.id)) fail(`${where}: duplicate id "${entry.id}"`);
		else ids.add(entry.id);
		if (!LIST_RULES.includes(entry.rule)) fail(`${where}: "rule" must be one of ${LIST_RULES.join(", ")}`);
		if (typeof entry.why !== "string" || entry.why.trim() === "") fail(`${where}: "why" must be a non-empty string`);
		const flags = typeof entry.flags === "string" ? entry.flags : null;
		if (flags === null || [...flags].some((flag) => !ALLOWED_FLAGS.has(flag)) || new Set(flags).size !== flags.length) {
			fail(`${where}: "flags" must be a string of distinct flags from "imsuv" (no g, y or d)`);
		}
		let regex = null;
		if (typeof entry.pattern !== "string" || entry.pattern === "") fail(`${where}: "pattern" must be a non-empty string`);
		else if (flags !== null) {
			try {
				regex = new RegExp(entry.pattern, flags);
			} catch (error) {
				fail(`${where}: pattern does not compile: ${error.message}`);
			}
		}
		for (const side of ["positive", "negative"]) {
			const examples = entry[side];
			if (!Array.isArray(examples) || examples.length === 0 || examples.some((text) => typeof text !== "string" || text.trim() === "")) {
				fail(`${where}: "${side}" must be a non-empty array of non-empty strings`);
			}
		}
		if (regex) {
			for (const text of Array.isArray(entry.positive) ? entry.positive : []) {
				if (typeof text === "string" && !regex.test(text)) fail(`${where} (${entry.id}): positive example does not match: ${JSON.stringify(text)}`);
			}
			for (const text of Array.isArray(entry.negative) ? entry.negative : []) {
				if (typeof text === "string" && regex.test(text)) fail(`${where} (${entry.id}): negative example matches: ${JSON.stringify(text)}`);
			}
		}
		entries.push({ ...entry, regex });
	}
	if (problems.length > 0) throw new LocaleListError(problems.join("\n"));
	return { locale: list.locale, source: list.source, entries };
}

/** Reads and validates one list file. */
export function readLocaleList(path, expectedLocale) {
	let text;
	try {
		text = readFileSync(path, "utf8");
	} catch (error) {
		if (error.code === "ENOENT") throw new LocaleListError(`${path}: no forbidden-wording list for ${expectedLocale ?? "this locale"}`);
		throw error;
	}
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		throw new LocaleListError(`${path}: not valid JSON: ${error.message}`);
	}
	return validateLocaleList(parsed, { file: path, expectedLocale });
}

/**
 * Every list in `directory`, as a Map from locale code to the validated list. Only `<code>.json` files of the nine
 * non-English locales may be there (other files are ignored only if they are not JSON, e.g. a README.md).
 */
export function loadLocaleLists(directory = LOCALE_LISTS_DIR) {
	let names;
	try {
		names = readdirSync(directory);
	} catch (error) {
		if (error.code === "ENOENT") return new Map();
		throw error;
	}
	const lists = new Map();
	for (const name of names.filter((entry) => entry.endsWith(".json")).sort()) {
		const code = name.slice(0, -".json".length);
		if (!LIST_LOCALES.includes(code)) {
			throw new LocaleListError(`${join(directory, name)}: not a list file name; use <locale code>.json for one of ${LIST_LOCALES.join(", ")}`);
		}
		lists.set(code, readLocaleList(join(directory, name), code));
	}
	return lists;
}

/** The list a non-English file needs; throws LocaleListError when it is missing. */
export function requireLocaleList(lists, locale, directory = LOCALE_LISTS_DIR) {
	if (locale === "en") return null;
	const list = lists.get(locale);
	if (!list) throw new LocaleListError(`${join(directory, `${locale}.json`)}: no forbidden-wording list for ${locale}`);
	return list;
}

/** A list as plain data, for rulesVersion: no compiled regex. */
export function serializableList(list) {
	return {
		locale: list.locale,
		source: list.source,
		entries: list.entries.map(({ regex, ...entry }) => entry),
	};
}

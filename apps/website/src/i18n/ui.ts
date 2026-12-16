// Interface dictionaries (shared contract §10): src/i18n/ui/<namespace>/<locale file>.json, flat `key → text` maps,
// English as the source. `common` belongs to work package B, `learn` to C, `markets` to D. Placeholders are `{name}`;
// a translation keeps the English key set and placeholders (tests/ui-dictionaries.test.mjs).

export const UI_NAMESPACES = ["common", "learn", "markets"] as const;

export type UiNamespace = (typeof UI_NAMESPACES)[number];

export type UiDictionary = Readonly<Record<string, string>>;

const PLACEHOLDER = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

/** The placeholder names of a text, sorted and without repeats: `"Published {date}"` → `["date"]`. */
export function placeholders(text: string): string[] {
	return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))].sort();
}

/** The text of `key` with its placeholders filled; throws on a missing key or a missing parameter. */
export function translate(dictionary: UiDictionary, key: string, params: Readonly<Record<string, string>> = {}): string {
	const text = dictionary[key];
	if (text === undefined) throw new Error(`missing interface text "${key}"`);
	return text.replace(PLACEHOLDER, (_, name: string) => {
		const value = params[name];
		if (value === undefined) throw new Error(`interface text "${key}" needs {${name}}`);
		return value;
	});
}

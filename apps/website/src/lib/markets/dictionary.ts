// The `markets` interface dictionary (shared contract §10) per locale, and the helpers the market templates use to put
// contract codes and numbers into translated sentences. English is the source; the other nine files are temporary
// translations until the reviewed ones replace them.

import ar from "../../i18n/ui/markets/ar.json" with { type: "json" };
import de from "../../i18n/ui/markets/de.json" with { type: "json" };
import en from "../../i18n/ui/markets/en.json" with { type: "json" };
import es from "../../i18n/ui/markets/es.json" with { type: "json" };
import fr from "../../i18n/ui/markets/fr.json" with { type: "json" };
import hi from "../../i18n/ui/markets/hi.json" with { type: "json" };
import ja from "../../i18n/ui/markets/ja.json" with { type: "json" };
import ko from "../../i18n/ui/markets/ko.json" with { type: "json" };
import zhHans from "../../i18n/ui/markets/zh-hans.json" with { type: "json" };
import zhHant from "../../i18n/ui/markets/zh-hant.json" with { type: "json" };
import type { LocaleCode } from "../../i18n/locales.ts";
import { translate, type UiDictionary } from "../../i18n/ui.ts";

const DICTIONARIES: Readonly<Record<LocaleCode, UiDictionary>> = {
	en,
	"zh-Hans": zhHans,
	"zh-Hant": zhHant,
	ja,
	es,
	fr,
	hi,
	ar,
	ko,
	de,
};

export function marketsDictionary(locale: LocaleCode): UiDictionary {
	return DICTIONARIES[locale];
}

export type TextParams = Readonly<Record<string, string>>;

/** The text of a `markets` key in a locale with its placeholders filled. */
export function marketsText(locale: LocaleCode, key: string, params: TextParams = {}): string {
	return translate(DICTIONARIES[locale], key, params);
}

export type TextPart = { text: string } | { param: string; value: string };

/**
 * A translated sentence split at its placeholders, so a template can render some parameters (contract codes,
 * amounts) inside the left-to-right isolate and the rest as plain text.
 */
export function marketsParts(locale: LocaleCode, key: string, params: TextParams = {}): TextPart[] {
	const template = DICTIONARIES[locale][key];
	if (template === undefined) throw new Error(`missing interface text "${key}"`);
	const parts: TextPart[] = [];
	let last = 0;
	for (const match of template.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)) {
		const name = match[1] as string;
		const value = params[name];
		if (value === undefined) throw new Error(`interface text "${key}" needs {${name}}`);
		if (match.index > last) parts.push({ text: template.slice(last, match.index) });
		parts.push({ param: name, value });
		last = match.index + match[0].length;
	}
	if (last < template.length) parts.push({ text: template.slice(last) });
	return parts;
}

/** A category's label: `category.<slug>`, or `category.none`. */
export function categoryLabel(locale: LocaleCode, slug: string | null): string {
	return marketsText(locale, slug ? `category.${slug}` : "category.none");
}

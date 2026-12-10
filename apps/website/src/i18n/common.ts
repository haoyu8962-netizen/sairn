// The `common` interface dictionary of every locale (shared contract §10): navigation, footer, buttons, breadcrumbs,
// date labels, the risk sentence, the restricted-location notice, "the English text prevails" and the language names.
// English is the source; the other nine files are interim translations until the reviewed ones replace them.

import { BRAND_NAME } from "../config/brand.ts";
import ar from "./ui/common/ar.json" with { type: "json" };
import de from "./ui/common/de.json" with { type: "json" };
import en from "./ui/common/en.json" with { type: "json" };
import es from "./ui/common/es.json" with { type: "json" };
import fr from "./ui/common/fr.json" with { type: "json" };
import hi from "./ui/common/hi.json" with { type: "json" };
import ja from "./ui/common/ja.json" with { type: "json" };
import ko from "./ui/common/ko.json" with { type: "json" };
import zhHans from "./ui/common/zh-hans.json" with { type: "json" };
import zhHant from "./ui/common/zh-hant.json" with { type: "json" };
import { getLocale, type LocaleCode } from "./locales.ts";
import { translate, type UiDictionary } from "./ui.ts";

const COMMON: Readonly<Record<string, UiDictionary>> = {
	en,
	"zh-hans": zhHans,
	"zh-hant": zhHant,
	ja,
	es,
	fr,
	hi,
	ar,
	ko,
	de,
};

/** The `common` dictionary of a locale, by locale code. */
export function commonDictionary(locale: LocaleCode): UiDictionary {
	const dictionary = COMMON[getLocale(locale).file];
	if (!dictionary) throw new Error(`no common dictionary for ${locale}`);
	return dictionary;
}

/** A `common` text in a locale; `{brand}` is always the brand name. Throws on a missing key or parameter. */
export function commonText(locale: LocaleCode, key: string, params: Readonly<Record<string, string>> = {}): string {
	return translate(commonDictionary(locale), key, { brand: BRAND_NAME, ...params });
}

/** A text with one placeholder kept as a slot: `"… in the {termsLink}."` → `["… in the ", "."]`. */
export function splitAround(text: string, placeholder: string): [string, string] {
	const marker = `{${placeholder}}`;
	const at = text.indexOf(marker);
	if (at < 0 || text.indexOf(marker, at + 1) >= 0) throw new Error(`"${text}" needs {${placeholder}} exactly once`);
	return [text.slice(0, at), text.slice(at + marker.length)];
}

/** The language's own name for itself (`ja` → 日本語), for the language switcher. */
export function autonym(locale: LocaleCode): string {
	return commonText(locale, `language.${locale}`);
}

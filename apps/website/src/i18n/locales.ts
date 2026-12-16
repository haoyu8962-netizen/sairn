// The one locale table of the website (shared contract §1). Every other module takes locale codes, URL prefixes,
// file names, `lang` values, directions and the terminal's `lang` parameter from here.

export interface LocaleInfo {
	/** Locale code used in front matter, file names of the ledger and the plan: `zh-Hans`. */
	code: LocaleCode;
	/** URL directory without slashes, `null` for English at the root: `zh-hans`. */
	segment: string | null;
	/** File name used by dictionaries, content files and sitemaps: `zh-hans`, `en`. */
	file: string;
	/** `<html lang>` and hreflang value: `zh-Hans`. */
	lang: string;
	direction: "ltr" | "rtl";
	/** Value of the terminal's `lang` query parameter, `null` when the terminal has no such language. */
	terminalLang: string | null;
}

export const LOCALE_CODES = ["en", "zh-Hans", "zh-Hant", "ja", "es", "fr", "hi", "ar", "ko", "de"] as const;

export type LocaleCode = (typeof LOCALE_CODES)[number];

export const DEFAULT_LOCALE: LocaleCode = "en";

export const LOCALES: readonly LocaleInfo[] = [
	{ code: "en", segment: null, file: "en", lang: "en", direction: "ltr", terminalLang: "en" },
	{ code: "zh-Hans", segment: "zh-hans", file: "zh-hans", lang: "zh-Hans", direction: "ltr", terminalLang: "zh" },
	{ code: "zh-Hant", segment: "zh-hant", file: "zh-hant", lang: "zh-Hant", direction: "ltr", terminalLang: "zh-TW" },
	{ code: "ja", segment: "ja", file: "ja", lang: "ja", direction: "ltr", terminalLang: "ja" },
	{ code: "es", segment: "es", file: "es", lang: "es", direction: "ltr", terminalLang: "es" },
	{ code: "fr", segment: "fr", file: "fr", lang: "fr", direction: "ltr", terminalLang: "fr" },
	{ code: "hi", segment: "hi", file: "hi", lang: "hi", direction: "ltr", terminalLang: "hi" },
	{ code: "ar", segment: "ar", file: "ar", lang: "ar", direction: "rtl", terminalLang: "ar" },
	{ code: "ko", segment: "ko", file: "ko", lang: "ko", direction: "ltr", terminalLang: "ko" },
	{ code: "de", segment: "de", file: "de", lang: "de", direction: "ltr", terminalLang: null },
];

const BY_CODE = new Map<string, LocaleInfo>(LOCALES.map((locale) => [locale.code, locale]));
const BY_SEGMENT = new Map<string, LocaleInfo>(
	LOCALES.filter((locale) => locale.segment !== null).map((locale) => [locale.segment as string, locale]),
);
const BY_FILE = new Map<string, LocaleInfo>(LOCALES.map((locale) => [locale.file, locale]));

export function isLocaleCode(value: unknown): value is LocaleCode {
	return typeof value === "string" && BY_CODE.has(value);
}

/** The table row of a locale code; throws on an unknown code. */
export function getLocale(code: string): LocaleInfo {
	const locale = BY_CODE.get(code);
	if (!locale) throw new Error(`unknown locale "${code}"`);
	return locale;
}

/** The locale whose file name is `file` (`zh-hans` → `zh-Hans`), or `undefined`. */
export function localeFromFile(file: string): LocaleInfo | undefined {
	return BY_FILE.get(file);
}

/** Position of a locale in the table, for ordering sitemaps, plans and alternates. */
export function localeIndex(code: string): number {
	const index = LOCALE_CODES.indexOf(code as LocaleCode);
	if (index < 0) throw new Error(`unknown locale "${code}"`);
	return index;
}

/** The URL path of an English path in a locale: `("zh-Hans", "/learn/x/")` → `/zh-hans/learn/x/`. */
export function localePath(code: string, englishPath: string): string {
	if (!englishPath.startsWith("/")) throw new Error(`path "${englishPath}" must start with /`);
	const { segment } = getLocale(code);
	if (segment === null) return englishPath;
	return `/${segment}${englishPath}`;
}

/** The locale a site path belongs to: its first segment if that is a locale directory, English otherwise. */
export function localeOfPath(path: string): LocaleCode {
	const first = path.split("/")[1] ?? "";
	return BY_SEGMENT.get(first)?.code ?? DEFAULT_LOCALE;
}

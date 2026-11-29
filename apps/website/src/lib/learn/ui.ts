// Interface text of the article, term and directory templates: the `learn` dictionary (work package C) and the few
// `common` keys the templates share with other pages (date labels, the risk sentence; work package B). Until B ships
// a language's `common` file, that language falls back to the English `common` text; the `learn` dictionary never
// falls back, a missing key fails the build.

import { getLocale } from "../../i18n/locales.ts";
import { translate, type UiDictionary } from "../../i18n/ui.ts";

const LEARN = import.meta.glob<UiDictionary>("../../i18n/ui/learn/*.json", { eager: true, import: "default" });
const COMMON = import.meta.glob<UiDictionary>("../../i18n/ui/common/*.json", { eager: true, import: "default" });

function dictionary(all: Record<string, UiDictionary>, namespace: string, file: string): UiDictionary | undefined {
	return all[`../../i18n/ui/${namespace}/${file}.json`];
}

export function learnText(locale: string, key: string, params?: Readonly<Record<string, string>>): string {
	const { file } = getLocale(locale);
	const texts = dictionary(LEARN, "learn", file);
	if (!texts) throw new Error(`src/i18n/ui/learn/${file}.json is missing`);
	return translate(texts, key, params);
}

export function commonText(locale: string, key: string, params?: Readonly<Record<string, string>>): string {
	const { file } = getLocale(locale);
	const texts = dictionary(COMMON, "common", file) ?? dictionary(COMMON, "common", "en");
	if (!texts) throw new Error("src/i18n/ui/common/en.json is missing");
	return translate(texts, key, params);
}

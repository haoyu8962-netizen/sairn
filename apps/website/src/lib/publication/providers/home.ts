// The language homes /<directory>/ (shared contract §2, §8): one per locale other than English, generated when at
// least one learn, glossary or market page of that locale will be. No hreflang: a language home is a short entry
// page, not a translation of the English home.

import { DEFAULT_LOCALE, LOCALE_CODES } from "../../../i18n/locales.ts";
import { LANGUAGE_HOME_PROVIDER } from "../navigation.ts";
import type { PageProvider } from "../types.ts";

const CHILD_TYPES: readonly string[] = ["learn", "glossary", "market"];

export const provider: PageProvider = {
	id: LANGUAGE_HOME_PROVIDER,
	derived: () => [
		{
			key: "home",
			path: "/",
			title: "Home",
			locales: LOCALE_CODES.filter((locale) => locale !== DEFAULT_LOCALE),
			includes: (page) => CHILD_TYPES.includes(page.type),
			hreflangGroup: null,
		},
	],
};

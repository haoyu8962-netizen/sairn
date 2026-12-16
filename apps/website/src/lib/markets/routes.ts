// The Astro side of the market templates: the `common` dictionary per locale (work package B's; a locale without its
// file, or a key missing from it, falls back to English until B's translations land), the view context of a page and
// the route parameters. Only the routes under src/pages/[...locale]/markets/ import this module (import.meta.glob).

import { getLocale, type LocaleCode } from "../../i18n/locales.ts";
import { translate, type UiDictionary } from "../../i18n/ui.ts";
import { fixturesEnabled, getPublication } from "../publication/site.ts";
import type { ResolvedPage } from "../publication/types.ts";
import { marketRoutePages } from "./route-pages.ts";
import { getSiteCatalog } from "./site-qa.ts";
import type { CommonText, ViewContext } from "./views.ts";

const COMMON = import.meta.glob<{ default: UiDictionary }>("../../i18n/ui/common/*.json", { eager: true });

function commonDictionary(file: string): UiDictionary | undefined {
	return COMMON[`../../i18n/ui/common/${file}.json`]?.default;
}

export function commonText(locale: LocaleCode): CommonText {
	const english = commonDictionary("en");
	if (!english) throw new Error("src/i18n/ui/common/en.json is missing");
	const own = commonDictionary(getLocale(locale).file) ?? english;
	return (key, params) => translate(own[key] === undefined ? english : own, key, params);
}

export async function viewContext(locale: LocaleCode): Promise<ViewContext> {
	const publication = await getPublication();
	return {
		locale,
		catalog: await getSiteCatalog(fixturesEnabled()),
		isGenerated: (key, pageLocale) => publication.isGenerated(key, pageLocale),
		common: commonText(locale),
	};
}

/** The `[...locale]` parameter: undefined for English, the locale directory otherwise. */
export function localeParam(locale: LocaleCode): string | undefined {
	return getLocale(locale).segment ?? undefined;
}

/** Generated pages of this build that work package D's providers reported or declared and that pass `match`. */
export async function generatedPages(match: (page: ResolvedPage) => boolean): Promise<ResolvedPage[]> {
	return marketRoutePages(await getPublication(), match);
}

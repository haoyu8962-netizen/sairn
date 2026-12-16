// Dates on article and term pages (shared contract §6): the day only, in the page's language and UTC, with Latin
// digits; the `<time datetime>` carries the full ledger time, the same value as the structured data.

import { getLocale } from "../../i18n/locales.ts";

export function formatDay(time: string, locale: string): string {
	const parsed = Date.parse(time);
	if (Number.isNaN(parsed)) throw new Error(`"${time}" is not a time`);
	return new Intl.DateTimeFormat(getLocale(locale).lang, {
		dateStyle: "long",
		timeZone: "UTC",
		numberingSystem: "latn",
	}).format(parsed);
}

/** "A, B and C" in the page's language. */
export function formatList(items: readonly string[], locale: string): string {
	return new Intl.ListFormat(getLocale(locale).lang, { style: "long", type: "conjunction" }).format(items);
}

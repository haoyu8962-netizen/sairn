// How a token's raw value appears on a page in each language (shared contract §4.2). Numbers keep Latin digits in
// every language, as the rest of the site does; separators, percent sign placement and date order follow the language.
// The value itself never changes with the language: only its presentation.

import { getLocale } from "../../i18n/locales.ts";
import { canonicalValue } from "./fingerprint.ts";
import { getValueDefinition, type RawValue } from "./registry.ts";

function numberFormat(lang: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
	return new Intl.NumberFormat(lang, { numberingSystem: "latn", ...options });
}

/** Intl takes the canonical decimal string as an exact value (no binary floating point in between). */
function asExact(value: string): number {
	return value as unknown as number;
}

/** The raw value of `id` formatted for `locale`. Throws on an unknown id or a raw value of the wrong kind. */
export function formatValue(id: string, raw: RawValue, locale: string): string {
	const { kind } = getValueDefinition(id);
	const { lang } = getLocale(locale);
	const value = canonicalValue(id, raw);
	switch (kind) {
		case "text":
			return value;
		case "percent":
			return numberFormat(lang, { style: "percent", maximumFractionDigits: 6 }).format(asExact(value));
		case "integer":
			if (!/^-?\d+$/.test(value)) throw new Error(`value token "${id}" is not an integer: ${value}`);
			return numberFormat(lang, { maximumFractionDigits: 0 }).format(asExact(value));
		case "decimal":
			return numberFormat(lang, { maximumFractionDigits: 20 }).format(asExact(value));
		case "usd":
			return numberFormat(lang, {
				style: "currency",
				currency: "USD",
				notation: "compact",
				maximumFractionDigits: 1,
			}).format(asExact(value));
		case "date": {
			const time = Date.parse(value);
			if (Number.isNaN(time)) throw new Error(`value token "${id}" is not a date: ${value}`);
			return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC", numberingSystem: "latn" }).format(time);
		}
	}
}

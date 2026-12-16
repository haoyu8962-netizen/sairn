// Fixture pages for the built-site checks of work package B, step 2, next to the registry fixtures of fixtures.ts
// (which tests pin page by page, so they stay as they are). Off unless the fixture switch is on (WEBSITE_FIXTURES=1).
//
// - glossary/fixture-rtl-term: live in English and Arabic, so the fixture build has a right-to-left page and an
//   Arabic language home.
// - fixture-unlisted (ko): a generated page that is not indexable and is nobody's child, so Korean has generated
//   pages but no sitemap file and no language home (acceptance 4).
// - WEBSITE_FIXTURE_SCALE=<n>: about n more pages, live articles in all ten languages, for the scale build
//   (acceptance 11). Unset, it adds none. Read only when the registry runs this provider (fixture switch on), never
//   at import: site.ts imports every provider eagerly, in the normal build too.

import { LOCALE_CODES, localePath, type LocaleCode } from "../../../i18n/locales.ts";
import type { Ledger, LedgerRecord, PageProvider, ProvidedPage } from "../types.ts";

const PUBLISHED = "2026-11-21T06:00:00Z";
const MODIFIED = "2026-11-26T06:00:00Z";
const HASH = "1a2b3c4d";

function term(slug: string, locale: LocaleCode, type: "learn" | "glossary" = "glossary"): ProvidedPage {
	const key = `${type}/${slug}`;
	return {
		key,
		type,
		locale,
		path: localePath(locale, `/${key}/`),
		title: `Fixture ${slug} (${locale})`,
		indexable: true,
		eligible: true,
		ineligibleReason: null,
		revision: 1,
		translatedFrom: locale === "en" ? null : 1,
		fingerprint: HASH,
		answers: [{ group: `${slug}.what_is`, anchor: "what-is-it" }],
		hreflangGroup: key,
	};
}

const record = (modifiedAt: string | null = null): LedgerRecord => ({
	publishedAt: PUBLISHED,
	revision: 1,
	valuesHash: HASH,
	modifiedAt,
});

/** The scale build's page count from WEBSITE_FIXTURE_SCALE: a whole number from 0 (unset) up to 50,000. */
export function scaleCount(env: Readonly<Record<string, string | undefined>> = process.env): number {
	const raw = env.WEBSITE_FIXTURE_SCALE;
	if (raw === undefined || raw === "") return 0;
	const count = Number(raw);
	if (!Number.isInteger(count) || count < 0 || count > 50_000) {
		throw new Error(`WEBSITE_FIXTURE_SCALE="${raw}" must be a whole number from 0 to 50000`);
	}
	return count;
}

function scaleSlugs(env: Readonly<Record<string, string | undefined>> = process.env): string[] {
	const keys = Math.ceil(scaleCount(env) / LOCALE_CODES.length);
	return Array.from({ length: keys }, (_, index) => `fixture-scale-${String(index).padStart(5, "0")}`);
}

const UNLISTED: ProvidedPage = {
	key: "fixture-unlisted",
	type: "existing",
	locale: "ko",
	path: "/ko/fixture-unlisted/",
	title: "Fixture page that is not indexable (ko)",
	indexable: false,
	eligible: true,
	ineligibleReason: null,
	revision: null,
	translatedFrom: null,
	fingerprint: null,
	answers: [],
	hreflangGroup: null,
};

/** The pages of this provider, the scale pages of WEBSITE_FIXTURE_SCALE included. */
export function siteFixturePages(env: Readonly<Record<string, string | undefined>> = process.env): ProvidedPage[] {
	return [
		term("fixture-rtl-term", "en"),
		term("fixture-rtl-term", "ar"),
		UNLISTED,
		...scaleSlugs(env).flatMap((slug) => LOCALE_CODES.map((locale) => term(slug, locale, "learn"))),
	];
}

/** The ledger of this provider, the scale pages' records included. */
export function siteFixtureLedger(env: Readonly<Record<string, string | undefined>> = process.env): Ledger {
	return {
		"glossary/fixture-rtl-term": { en: { ...record(MODIFIED), revisionAt: PUBLISHED }, ar: record() },
		...Object.fromEntries(
			scaleSlugs(env).map((slug) => [
				`learn/${slug}`,
				Object.fromEntries(LOCALE_CODES.map((locale) => [locale, locale === "en" ? { ...record(), revisionAt: PUBLISHED } : record()])),
			]),
		),
	};
}

export const provider: PageProvider = {
	id: "fixtures-site",
	fixture: true,
	pages: () => siteFixturePages(),
	// A getter: the registry reads it only for the providers it runs, so a normal build never evaluates it.
	get ledger() {
		return siteFixtureLedger();
	},
};

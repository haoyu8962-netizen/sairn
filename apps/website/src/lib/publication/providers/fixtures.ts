// Fixture pages for the registry's tests and for C and D to copy: one positive and one negative case per page type,
// every status of shared contract §3 and §7 and every reason code. Off unless the fixture switch is on
// (WEBSITE_FIXTURES=1, or `fixtures: true` passed to resolvePublication). Keys and paths all carry `fixture`, so
// they never collide with real pages; de has no fixture page at all.

import { localePath, type LocaleCode } from "../../../i18n/locales.ts";
import { fixtureCase } from "../fixture-faults.ts";
import { marketSlug } from "../paths.ts";
import type { IneligibleReason, Ledger, PageProvider, ProvidedPage } from "../types.ts";

const PUBLISHED = "2026-11-20T06:00:00Z";
const LATER = "2026-11-25T06:00:00Z";
const HASH = "0f1e2d3c";

interface ArticleOptions {
	revision?: number;
	translatedFrom?: number | null;
	eligible?: boolean;
	reason?: IneligibleReason;
	indexable?: boolean;
}

function article(type: "learn" | "glossary", slug: string, locale: LocaleCode, options: ArticleOptions = {}): ProvidedPage {
	const key = `${type}/${slug}`;
	const eligible = options.eligible ?? true;
	return {
		key,
		type,
		locale,
		path: localePath(locale, `/${key}/`),
		title: `Fixture ${slug} (${locale})`,
		indexable: options.indexable ?? true,
		eligible,
		ineligibleReason: eligible ? null : (options.reason ?? null),
		revision: options.revision ?? 1,
		translatedFrom: locale === "en" ? null : (options.translatedFrom ?? 1),
		fingerprint: HASH,
		answers: eligible ? [{ group: `${slug}.what_is`, anchor: "what-is-it" }] : [],
		hreflangGroup: key,
	};
}

interface MarketOptions {
	eligible?: boolean;
	reason?: IneligibleReason;
	migratedTo?: string;
	/** Defaults to `false` for `batch-closed`, else `true`. */
	batchOpen?: boolean;
}

function market(coin: string, locale: LocaleCode, options: MarketOptions = {}): ProvidedPage {
	const key = `markets/${marketSlug(coin)}`;
	const eligible = options.eligible ?? true;
	return {
		key,
		type: "market",
		locale,
		path: localePath(locale, `/${key}/`),
		title: `Fixture ${coin} (${locale})`,
		indexable: true,
		eligible,
		ineligibleReason: eligible ? null : (options.reason ?? null),
		revision: null,
		translatedFrom: null,
		fingerprint: eligible ? HASH : null,
		answers: eligible ? [{ intent: "what_is", anchor: "what-is" }] : [],
		hreflangGroup: key,
		coin,
		intents: ["what_is", "fees"],
		batchOpen: options.batchOpen ?? options.reason !== "batch-closed",
		...(options.migratedTo ? { migratedTo: options.migratedTo } : {}),
	};
}

const article1 = { publishedAt: PUBLISHED, revision: 1, valuesHash: HASH, modifiedAt: null };
const article2 = { publishedAt: PUBLISHED, revision: 2, valuesHash: HASH, modifiedAt: LATER };
const marketRecord = { publishedAt: PUBLISHED, factsHash: HASH, modifiedAt: null };

export const FIXTURE_PAGES: readonly ProvidedPage[] = [
	// An article live in some locales only: en, zh-Hans and es live (es stale), ja pending (eligible, no record),
	// fr suppressed because the English critical facts changed after its translation.
	article("learn", "fixture-partial", "en", { revision: 2 }),
	article("learn", "fixture-partial", "zh-Hans", { revision: 1, translatedFrom: 2 }),
	article("learn", "fixture-partial", "es", { translatedFrom: 1 }),
	article("learn", "fixture-partial", "ja", { translatedFrom: 2 }),
	article("learn", "fixture-partial", "fr", { translatedFrom: 1, eligible: false, reason: "stale-critical" }),
	// A withdrawn article: its translation follows the English page out (english-unavailable).
	article("learn", "fixture-withdrawn", "en"),
	article("learn", "fixture-withdrawn", "zh-Hans"),
	// Suppressed articles: an expired critical fact, a changed value; the ko translation follows English out.
	article("learn", "fixture-expired", "en", { eligible: false, reason: "critical-fact-expired" }),
	article("learn", "fixture-expired", "ko"),
	article("learn", "fixture-value-changed", "en", { eligible: false, reason: "value-changed" }),
	// A glossary term live in en and hi; a new term pending in en with its pending ar translation.
	article("glossary", "fixture-term", "en"),
	article("glossary", "fixture-term", "hi"),
	article("glossary", "fixture-new-term", "en"),
	article("glossary", "fixture-new-term", "ar"),
	// Markets: ALPHA live in en, pending in ja, its batch closed for zh-Hant; BETA registered but ineligible and
	// never published; GAMMA withdrawn before its first release (a record with only `withdrawn`); DELTA gone from
	// the snapshot after its release; OLD converted into ALPHA, so its old URLs carry notices where ALPHA will be
	// generated and are suppressed where it will not; RETIRED also converted into ALPHA, but its English old URL is
	// withdrawn, so its ja old URL gets no notice although ALPHA ja is about to be generated (english-unavailable).
	market("fixture:ALPHA", "en"),
	market("fixture:ALPHA", "ja"),
	market("fixture:ALPHA", "zh-Hant", { eligible: false, reason: "batch-closed" }),
	market("fixture:BETA", "en", { eligible: false, reason: "market-ineligible" }),
	market("fixture:GAMMA", "en"),
	market("fixture:DELTA", "en", { eligible: false, reason: "market-missing" }),
	market("fixture:OLD", "en", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
	market("fixture:OLD", "ja", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
	market("fixture:OLD", "zh-Hant", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
	// OLD was never published in fr, so its fr URL gets no notice (migration-never-published).
	market("fixture:OLD", "fr", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
	market("fixture:RETIRED", "en", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
	market("fixture:RETIRED", "ja", { eligible: false, reason: "market-missing", migratedTo: "markets/fixture-alpha" }),
];

export const FIXTURE_LEDGER: Ledger = {
	"learn/fixture-partial": {
		en: { ...article2, revisionAt: LATER },
		"zh-Hans": article1,
		es: article1,
		fr: article1,
	},
	"learn/fixture-withdrawn": {
		en: { ...article1, withdrawn: LATER },
		"zh-Hans": article1,
	},
	"learn/fixture-expired": { en: article1, ko: article1 },
	"learn/fixture-value-changed": { en: article1 },
	"glossary/fixture-term": { en: article1, hi: article1 },
	"markets/fixture-alpha": { en: marketRecord },
	"markets/fixture-gamma": { en: { withdrawn: LATER } },
	"markets/fixture-delta": { en: marketRecord },
	"markets/fixture-old": { en: marketRecord, ja: marketRecord, "zh-Hant": marketRecord },
	"markets/fixture-retired": { en: { ...marketRecord, withdrawn: LATER }, ja: marketRecord },
};

const FIXTURE_KEYS = new Set(FIXTURE_PAGES.map((page) => page.key));

export const provider: PageProvider = {
	id: "fixtures",
	fixture: true,
	// WEBSITE_FIXTURE_CASE=english-noindex (fixture-faults.ts): the English article of learn/fixture-partial is not
	// indexable, its translations are. Read when the registry runs the provider, so only in a fixture build.
	pages: () =>
		fixtureCase() === "english-noindex"
			? FIXTURE_PAGES.map((page) =>
					page.key === "learn/fixture-partial" && page.locale === "en" ? { ...page, indexable: false } : page,
				)
			: FIXTURE_PAGES,
	ledger: FIXTURE_LEDGER,
	// Two directory pages declared the way C and D declare theirs: one with children, one without any.
	derived: () => [
		{
			key: "fixture-learn",
			path: "/fixture-learn/",
			title: "Fixture articles",
			includes: (page) => page.type === "learn" && FIXTURE_KEYS.has(page.key),
		},
		{
			key: "fixture-empty",
			path: "/fixture-empty/",
			title: "Fixture directory without children",
			includes: () => false,
		},
	],
};

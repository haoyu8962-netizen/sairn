// Types of the page registry (shared contract §3 and §7). Providers report pages; resolvePublication() merges them
// with the publish ledger and computes each page's status. See apps/website/docs/publication-interface.md.

import type { LocaleCode } from "../../i18n/locales.ts";

/** Page types a provider reports. Derived pages are declared, not reported. */
export type ProvidedPageType = "learn" | "glossary" | "market" | "existing";

/** Page types of the plan and the published manifest (§7). */
export type PageType = ProvidedPageType | "derived";

/** The three types that have ledger records. */
export type LedgerPageType = "learn" | "glossary" | "market";

export type PublicationMode = "plan" | "build";

/**
 * Reasons a page with a ledger loses its eligibility (§3), plus `batch-closed` for unregistered batches (§7) and
 * `migration-never-published` for a migrated market's old URL that never had a ledger record.
 */
export type IneligibleReason =
	| "critical-fact-expired"
	| "value-changed"
	| "market-missing"
	| "market-ineligible"
	| "english-unavailable"
	| "stale-critical"
	/** A stale translation that cannot be checked against the current fact table (§4.4, src/lib/learn/stale.ts). */
	| "stale-unverifiable"
	| "migration-target-unavailable"
	| "migration-never-published"
	| "batch-closed";

/** Reason codes only the registry computes; a provider reporting one fails the build. */
export const COMPUTED_REASONS: readonly IneligibleReason[] = [
	"english-unavailable",
	"migration-target-unavailable",
	"migration-never-published",
];

/** Reason codes of the plan and of the manifest's `excluded` list. */
export type StatusReason = IneligibleReason | "no-children" | "withdrawn";

/** `pending`, `live`, `suppressed`, `withdrawn` (§3), `ineligible` and `notice` (§7). */
export type PageStatus = "pending" | "live" | "suppressed" | "withdrawn" | "ineligible" | "notice";

/** An answer the page renders in this locale (§3, §13): a demand group, or a market template's intent. */
export type PageAnswer = { group: string; anchor: string } | { intent: string; anchor: string };

/** One page in one locale, as a provider reports it, whether or not it has a ledger record. */
export interface ProvidedPage {
	/** Page key: `learn/<slug>`, `glossary/<term>`, `markets/<slug>`, or an existing page's key. */
	key: string;
	type: ProvidedPageType;
	locale: LocaleCode;
	/** Site path in this locale, lowercase with a trailing slash: `/zh-hans/learn/<slug>/`. */
	path: string;
	title: string;
	indexable: boolean;
	/** Content conditions only; the provider never reads the ledger. Existing pages are always eligible. */
	eligible: boolean;
	ineligibleReason: IneligibleReason | null;
	/** Revision of this locale's file (learn, glossary); `null` for markets and existing pages. */
	revision: number | null;
	/** English revision a translation was made from (learn, glossary translations); `null` otherwise. */
	translatedFrom: number | null;
	/** Language of the original (learn, glossary); English when left out. The other languages follow its revision. */
	sourceLocale?: LocaleCode;
	/** Substantive fingerprint: `valuesHash` for learn and glossary, `factsHash` for markets (§6). */
	fingerprint: string | null;
	answers: readonly PageAnswer[];
	/** Pages with the same group are each other's hreflang alternates; `null` takes part in none. */
	hreflangGroup: string | null;
	/** Markets only: the contract code, e.g. `xyz:TSM`. */
	coin?: string;
	/** Markets only: the intents the template declares for the contract's class (§7), `groups.jsonl` codes. */
	intents?: readonly string[];
	/**
	 * Markets only, required: whether the contract's batch is open for this locale, whatever `ineligibleReason` says.
	 * A page with a ledger record that is not withdrawn and whose batch is not open fails the build and the plan (§3:
	 * batches only open). `false` implies `eligible: false`; `batch-closed` implies `false`.
	 */
	batchOpen?: boolean;
	/** Markets only: the page key of the contract this one was converted into; the old URL may carry a notice. */
	migratedTo?: string | null;
	/** Existing pages only: the entry also stands for every route below its path (`/blog/` and its posts). */
	subtree?: boolean;
}

/** A directory page or language home: generated in a locale only when one of its children will be (§2). */
export interface DerivedDeclaration {
	key: string;
	/** English path; the locale prefix is added for the other locales. */
	path: string;
	title: string;
	/** Locales the page may exist in; every locale when omitted. */
	locales?: readonly LocaleCode[];
	/** Whether a reported page (in the same locale) counts as this page's child. */
	includes: (page: ProvidedPage) => boolean;
	/** Defaults to `true`. */
	indexable?: boolean;
	/** Defaults to the key; `null` for no hreflang (the language homes). */
	hreflangGroup?: string | null;
}

export interface ProviderContext {
	mode: PublicationMode;
	now: Date;
	fixtures: boolean;
}

/** What a file under src/lib/publication/providers/ exports as `provider`. */
export interface PageProvider {
	/** Unique across providers. */
	id: string;
	/** Fixture providers run only when the fixture switch is on (WEBSITE_FIXTURES=1). */
	fixture?: boolean;
	pages?: (context: ProviderContext) => readonly ProvidedPage[] | Promise<readonly ProvidedPage[]>;
	derived?: (context: ProviderContext) => readonly DerivedDeclaration[] | Promise<readonly DerivedDeclaration[]>;
	/**
	 * Optional hook called once after the pages have been merged with the ledger and resolved, with the same build
	 * `context` (including `context.now`). For post-resolution build warnings such as C's 14-day stale translation
	 * alert: providers still never read the ledger inside `pages()` and never call `getPublication()` re-entrantly.
	 */
	onResolved?: (publication: Publication, context: ProviderContext) => void | Promise<void>;
	/** Fixture providers only: ledger records merged into the real ledger while the switch is on. */
	ledger?: Ledger;
}

export interface Publication {
	mode: PublicationMode;
	/** Every page the providers and declarations know, in every locale and status, sorted by key and locale. */
	pages: readonly ResolvedPage[];
	get(key: string, locale: string): ResolvedPage | undefined;
	/** Built in this mode (§3 「可生成」; in plan mode it also counts `pending`, the batch after it takes effect). */
	isGenerated(key: string, locale: string): boolean;
	/** Locales in which the page is generated, in locale-table order. */
	generatedLocales(key: string): string[];
	/**
	 * The hreflang alternates (§8): the generated, indexable pages of the same hreflang group, the page itself included,
	 * in locale-table order. Empty for a page that is not generated, not indexable, a notice or in no group. The layout's
	 * hreflang links and x-default and the manifest's `alternates` all come from here.
	 */
	alternates(key: string, locale: string): ResolvedPage[];
	/**
	 * Every generated version of the same hreflang group, indexable or not (notices excepted), the page itself included:
	 * the language switcher links them. Not for hreflang.
	 */
	groupVersions(key: string, locale: string): ResolvedPage[];
	generatedPages(): ResolvedPage[];
	/** Generated and indexable: the sitemaps and the manifest's `pages`. */
	indexablePages(): ResolvedPage[];
	/** Pages with a ledger record, and derived pages, that are not generated, with their reason (§7). */
	excluded(): ExcludedEntry[];
	/** Generated migration notices (§2, §7). */
	notices(): NoticeEntry[];
	/** `.release/plan.json` (§7). Meaningful in plan mode; build mode throws. */
	plan(commit: string | null): PublicationPlan;
	/** Ledger records no provider reported: the pairing rule of §3 fails on any of them. */
	unpairedLedgerRecords(): { key: string; locale: string }[];
}

/** One record of src/data/publish-ledger.json (§6). */
export interface LedgerRecord {
	publishedAt?: string;
	revision?: number;
	revisionAt?: string;
	valuesHash?: string;
	factsHash?: string;
	modifiedAt?: string | null;
	withdrawn?: string;
	provisional?: true;
}

/** Page key → locale → record. */
export type Ledger = Readonly<Record<string, Readonly<Partial<Record<LocaleCode, LedgerRecord>>>>>;

/** A page after the merge with the ledger, in one mode. */
export interface ResolvedPage {
	key: string;
	type: PageType;
	locale: LocaleCode;
	path: string;
	title: string;
	indexable: boolean;
	status: PageStatus;
	reason: StatusReason | null;
	/**
	 * Built in this mode. Build: `live`, `notice` and live derived and existing pages. Plan: also `pending`
	 * (the plan describes the batch after it takes effect).
	 */
	generated: boolean;
	revision: number | null;
	translatedFrom: number | null;
	/** Language of the original; English for every page but a learn or glossary page that names another. */
	sourceLocale: LocaleCode;
	fingerprint: string | null;
	answers: readonly PageAnswer[];
	hreflangGroup: string | null;
	coin: string | null;
	intents: readonly string[] | null;
	/** Notices only: the key of the page the notice links to. */
	target: string | null;
	subtree: boolean;
	ledger: LedgerRecord | null;
	publishedAt: string | null;
	modifiedAt: string | null;
	/** Translations whose `translatedFrom` is below the English revision (§7). */
	stale: boolean;
	/** Id of the provider that reported or declared the page (work package B, step 2). */
	provider: string;
	/**
	 * Reported or declared by a fixture provider (`fixture: true`). Not a route filter: every route takes the pages of
	 * the providers it renders by `page.provider` (C's article and glossary providers and C's own fixture providers, D's
	 * market providers and D's own fixture providers); B's fixture route renders B_FIXTURE_PROVIDERS (navigation.ts).
	 */
	fixture: boolean;
}

/** One entry of `.release/plan.json` (§7). */
export interface PlanEntry {
	key: string;
	type: PageType;
	locale: LocaleCode;
	status: PageStatus;
	reason: StatusReason | null;
	indexable: boolean;
	revision?: number | null;
	fingerprint?: string | null;
	/** Language of the original, when it is not English: its ledger record is the one that carries revisionAt. */
	sourceLocale?: LocaleCode;
	coin?: string;
	intents?: readonly string[];
	target?: string;
}

export interface PublicationPlan {
	commit: string | null;
	pages: PlanEntry[];
}

export interface ExcludedEntry {
	key: string;
	locale: LocaleCode;
	reason: StatusReason;
}

export interface NoticeEntry {
	key: string;
	locale: LocaleCode;
	path: string;
	target: string;
}

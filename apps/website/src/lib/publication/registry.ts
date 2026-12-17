// The page registry (shared contract §3): merges what the providers report with the publish ledger and computes
// every page's status, in plan or build mode. Routes, internal links, hreflang, sitemaps and the manifests all take
// the generated set from here. Pure: discovery and file reading live in site.ts (Astro) or in the caller.

import { DEFAULT_LOCALE, getLocale, isLocaleCode, LOCALES, localeIndex, localePath } from "../../i18n/locales.ts";
import { ledgerRecord, ledgerTypeOfKey, mergeLedgers } from "./ledger.ts";
import { marketSlug, pathProblems, RESERVED_MARKET_SLUGS } from "./paths.ts";
import { COMPUTED_REASONS } from "./types.ts";
import type {
	DerivedDeclaration,
	ExcludedEntry,
	IneligibleReason,
	Ledger,
	LedgerPageType,
	LedgerRecord,
	NoticeEntry,
	PageProvider,
	ProvidedPage,
	ProviderContext,
	Publication,
	PublicationMode,
	PublicationPlan,
	PlanEntry,
	ResolvedPage,
	StatusReason,
} from "./types.ts";

export type { Publication } from "./types.ts";

export interface PublicationInput {
	providers: readonly PageProvider[];
	ledger: Ledger;
	mode: PublicationMode;
	/** Clock handed to providers (fact expiry); defaults to now. */
	now?: Date;
	/** Run fixture providers and merge their ledgers. */
	fixtures?: boolean;
}

const LEDGER_TYPES: readonly string[] = ["learn", "glossary", "market"];
const ENGLISH_FIRST_TYPES: readonly string[] = ["learn", "glossary", "market"];
const SLUG_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const ANCHOR = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Runs the providers, merges their pages with the ledger and resolves every status. Throws on invalid input. */
export async function resolvePublication(input: PublicationInput): Promise<Publication> {
	const fixtures = input.fixtures ?? false;
	const context: ProviderContext = { mode: input.mode, now: input.now ?? new Date(), fixtures };
	const providers = input.providers.filter((provider) => fixtures || !provider.fixture);
	assertUniqueProviderIds(input.providers);

	let ledger = input.ledger;
	const provided: ProvidedPage[] = [];
	const declarations: DerivedDeclaration[] = [];
	const origins = new Map<ProvidedPage | DerivedDeclaration, PageProvider>();
	for (const provider of providers) {
		if (provider.ledger) {
			if (!provider.fixture) throw new Error(`provider ${provider.id}: only fixture providers may carry a ledger`);
			ledger = mergeLedgers(ledger, provider.ledger);
		}
		for (const page of (await provider.pages?.(context)) ?? []) {
			provided.push(page);
			origins.set(page, provider);
		}
		for (const declaration of (await provider.derived?.(context)) ?? []) {
			declarations.push(declaration);
			origins.set(declaration, provider);
		}
	}
	assertValidPages(provided, declarations);
	const pages = resolvePages(input.mode, provided, declarations, ledger).map((page) => {
		const origin = origins.get(page.source) as PageProvider;
		const { source: _, ...rest } = page;
		return { ...rest, provider: origin.id, fixture: origin.fixture === true };
	});
	const publication = createPublication(input.mode, pages, ledger);
	for (const provider of providers) await provider.onResolved?.(publication, context);
	return publication;
}

/** A resolved page before its provider is attached, with the report or declaration it came from. */
type Unattributed = Omit<ResolvedPage, "provider" | "fixture"> & { source: ProvidedPage | DerivedDeclaration };

function resolvePages(
	mode: PublicationMode,
	provided: readonly ProvidedPage[],
	declarations: readonly DerivedDeclaration[],
	ledger: Ledger,
): Unattributed[] {
	const resolved = new Map<string, Unattributed>();
	const willGenerate = (page: Unattributed | undefined) =>
		page !== undefined && (page.status === "live" || (mode === "plan" && page.status === "pending"));
	const byKey = new Map<string, Map<string, ProvidedPage>>();
	for (const page of provided) {
		const locales = byKey.get(page.key) ?? new Map<string, ProvidedPage>();
		locales.set(page.locale, page);
		byKey.set(page.key, locales);
	}

	const ordered = [...provided].sort((a, b) => resolutionOrder(a) - resolutionOrder(b));
	for (const page of ordered) {
		const record = LEDGER_TYPES.includes(page.type) ? ledgerRecord(ledger, page.key, page.locale) : null;
		if (page.type === "existing") {
			resolved.set(id(page.key, page.locale), fromProvided(page, "live", null, true, record));
			continue;
		}
		if (record?.revisionAt !== undefined && page.locale !== sourceLocale(page)) {
			throw new Error(`publish ledger: ${page.key} ${page.locale} has revisionAt, which only the original (${sourceLocale(page)}) has`);
		}
		if (record?.withdrawn !== undefined) {
			resolved.set(id(page.key, page.locale), fromProvided(page, "withdrawn", "withdrawn", false, record));
			continue;
		}
		// §3: batches only open. A market with a ledger record that is not withdrawn (it was published) and whose batch is
		// not open fails the build and the plan, whatever reason the provider gives (a contract gone from the snapshot
		// reports market-missing, not batch-closed); take it down through the withdrawal list instead.
		if (page.type === "market" && record !== null && page.batchOpen === false) {
			throw new Error(
				`page registry: ${page.key} ${page.locale} was published, but its batch is closed for ${page.locale}; ` +
					"batches only open, take the page down through the withdrawal list",
			);
		}
		if (page.migratedTo) {
			resolved.set(id(page.key, page.locale), resolveMigrated(page, record, resolved, willGenerate));
			continue;
		}
		let eligible = page.eligible;
		let reason: IneligibleReason | null = page.eligible ? null : page.ineligibleReason;
		if (page.locale !== sourceLocale(page) && ENGLISH_FIRST_TYPES.includes(page.type)) {
			if (!willGenerate(resolved.get(id(page.key, sourceLocale(page))))) {
				eligible = false;
				reason = "english-unavailable";
			}
		}
		const english = byKey.get(page.key)?.get(sourceLocale(page));
		const resolvedPage = resolveEligibility(page, eligible, reason, record, mode);
		resolvedPage.stale = isStale(page, english);
		resolved.set(id(page.key, page.locale), resolvedPage);
	}

	for (const declaration of declarations) {
		const locales = declaration.locales ?? LOCALES.map((locale) => locale.code);
		for (const locale of locales) {
			const hasChild = provided.some(
				(page) =>
					page.locale === locale &&
					page.type !== "existing" &&
					declaration.includes(page) &&
					willGenerate(resolved.get(id(page.key, page.locale))),
			);
			const derived = fromDeclaration(declaration, locale, hasChild);
			if (resolved.has(id(derived.key, locale))) {
				throw new Error(`derived page ${derived.key} ${locale} collides with a reported page`);
			}
			resolved.set(id(derived.key, locale), derived);
		}
	}

	return [...resolved.values()].sort(
		(a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : localeIndex(a.locale) - localeIndex(b.locale)),
	);
}

/** The language of the page's original (learn, glossary): English unless the provider names another. */
function sourceLocale(page: ProvidedPage): ResolvedPage["locale"] {
	return page.sourceLocale ?? DEFAULT_LOCALE;
}

/** The original before its translations, and migrated markets after every page they could point to. */
function resolutionOrder(page: ProvidedPage): number {
	return (page.migratedTo ? 2 : 0) + (page.locale === sourceLocale(page) ? 0 : 1);
}

function resolveEligibility(
	page: ProvidedPage,
	eligible: boolean,
	reason: IneligibleReason | null,
	record: LedgerRecord | null,
	mode: PublicationMode,
): Unattributed {
	if (eligible && record) return fromProvided(page, "live", null, true, record);
	if (eligible) return fromProvided(page, "pending", null, mode === "plan", record);
	if (record) return fromProvided(page, "suppressed", reason, false, record);
	return fromProvided(page, "ineligible", reason, false, record);
}

/**
 * §2: withdrawn first (handled before), then the notice. An old URL that never had a ledger record gets none
 * (`migration-never-published`, whatever the provider reported). The English constraint comes next: a translation's
 * old URL carries a notice only where the English old URL does, else it is suppressed with `english-unavailable`.
 * Last, the notice needs the target to be generated in that locale.
 */
function resolveMigrated(
	page: ProvidedPage,
	record: LedgerRecord | null,
	resolved: ReadonlyMap<string, Unattributed>,
	willGenerate: (page: Unattributed | undefined) => boolean,
): Unattributed {
	const target = page.migratedTo as string;
	if (!record) return fromProvided(page, "ineligible", "migration-never-published", false, record);
	if (page.locale !== DEFAULT_LOCALE && resolved.get(id(page.key, DEFAULT_LOCALE))?.status !== "notice") {
		return fromProvided(page, "suppressed", "english-unavailable", false, record);
	}
	if (willGenerate(resolved.get(id(target, page.locale)))) {
		return { ...fromProvided(page, "notice", null, true, record), indexable: false, target, hreflangGroup: null };
	}
	return fromProvided(page, "suppressed", "migration-target-unavailable", false, record);
}

function isStale(page: ProvidedPage, english: ProvidedPage | undefined): boolean {
	if (page.locale === sourceLocale(page) || page.translatedFrom === null || english?.revision == null) return false;
	return page.translatedFrom < english.revision;
}

function fromProvided(
	page: ProvidedPage,
	status: ResolvedPage["status"],
	reason: StatusReason | null,
	generated: boolean,
	record: LedgerRecord | null,
): Unattributed {
	return {
		source: page,
		key: page.key,
		type: page.type,
		locale: page.locale,
		path: page.path,
		title: page.title,
		indexable: page.indexable,
		status,
		reason,
		generated,
		revision: page.revision,
		translatedFrom: page.translatedFrom,
		sourceLocale: sourceLocale(page),
		fingerprint: page.fingerprint,
		answers: page.answers,
		hreflangGroup: page.hreflangGroup,
		coin: page.coin ?? null,
		intents: page.intents ?? null,
		target: null,
		subtree: page.subtree ?? false,
		ledger: record,
		publishedAt: record?.publishedAt ?? null,
		modifiedAt: record?.modifiedAt ?? null,
		stale: false,
	};
}

function fromDeclaration(declaration: DerivedDeclaration, locale: ResolvedPage["locale"], hasChild: boolean): Unattributed {
	return {
		source: declaration,
		key: declaration.key,
		type: "derived",
		locale,
		path: localePath(locale, declaration.path),
		title: declaration.title,
		indexable: declaration.indexable ?? true,
		status: hasChild ? "live" : "suppressed",
		reason: hasChild ? null : "no-children",
		generated: hasChild,
		revision: null,
		translatedFrom: null,
		sourceLocale: DEFAULT_LOCALE,
		fingerprint: null,
		answers: [],
		hreflangGroup: declaration.hreflangGroup === undefined ? declaration.key : declaration.hreflangGroup,
		coin: null,
		intents: null,
		target: null,
		subtree: false,
		ledger: null,
		publishedAt: null,
		modifiedAt: null,
		stale: false,
	};
}

function createPublication(mode: PublicationMode, pages: readonly ResolvedPage[], ledger: Ledger): Publication {
	const index = new Map(pages.map((page) => [id(page.key, page.locale), page]));
	const generated = pages.filter((page) => page.generated);
	return {
		mode,
		pages,
		get: (key, locale) => index.get(id(key, locale)),
		isGenerated: (key, locale) => index.get(id(key, locale))?.generated ?? false,
		generatedLocales: (key) => generated.filter((page) => page.key === key).map((page) => page.locale),
		// The hreflang set of §8, the one source of truth for the layout's hreflang links, x-default and the manifest's
		// `alternates`: only generated, indexable versions take part, so a version that is not indexable is in nobody's
		// list (and an English version that is not indexable gives no x-default), and has no list of its own.
		alternates(key, locale) {
			const page = index.get(id(key, locale));
			if (!page?.hreflangGroup || !page.generated || !page.indexable || page.status === "notice") return [];
			return generated.filter(
				(other) => other.hreflangGroup === page.hreflangGroup && other.indexable && other.status !== "notice",
			);
		},
		groupVersions(key, locale) {
			const page = index.get(id(key, locale));
			if (!page?.hreflangGroup || !page.generated || page.status === "notice") return [];
			return generated.filter((other) => other.hreflangGroup === page.hreflangGroup && other.status !== "notice");
		},
		generatedPages: () => [...generated],
		indexablePages: () => generated.filter((page) => page.indexable),
		excluded: () =>
			pages
				.filter((page) => !page.generated && (page.ledger !== null || page.type === "derived") && page.reason !== null)
				.map((page) => ({ key: page.key, locale: page.locale, reason: page.reason as StatusReason })),
		notices: () =>
			generated
				.filter((page) => page.status === "notice")
				.map((page) => ({ key: page.key, locale: page.locale, path: page.path, target: page.target as string })),
		plan(commit) {
			if (mode !== "plan") throw new Error("plan() needs a publication resolved in plan mode");
			return { commit, pages: pages.map(planEntry) };
		},
		unpairedLedgerRecords: () =>
			Object.entries(ledger).flatMap(([key, locales]) =>
				Object.keys(locales)
					.filter((locale) => !index.has(id(key, locale)))
					.map((locale) => ({ key, locale })),
			),
	};
}

function planEntry(page: ResolvedPage): PlanEntry {
	const entry: PlanEntry = {
		key: page.key,
		type: page.type,
		locale: page.locale,
		status: page.status,
		reason: page.reason,
		indexable: page.indexable,
	};
	if (LEDGER_TYPES.includes(page.type)) {
		entry.revision = page.type === "market" ? null : page.revision;
		entry.fingerprint = page.fingerprint;
	}
	if (page.sourceLocale !== "en") entry.sourceLocale = page.sourceLocale;
	if (page.type === "market") {
		entry.coin = page.coin as string;
		entry.intents = page.intents as readonly string[];
	}
	if (page.status === "notice") entry.target = page.target as string;
	return entry;
}

function assertUniqueProviderIds(providers: readonly PageProvider[]): void {
	const seen = new Set<string>();
	for (const provider of providers) {
		if (!provider.id || seen.has(provider.id)) throw new Error(`provider id "${provider.id}" is missing or repeated`);
		seen.add(provider.id);
	}
}

function assertValidPages(pages: readonly ProvidedPage[], declarations: readonly DerivedDeclaration[]): void {
	const problems: string[] = [];
	const ids = new Set<string>();
	const paths = new Map<string, string>();
	// Market slug → the coin first reported with it, across every locale (§2: two contracts with one slug fail).
	const coins = new Map<string, string>();
	const claimPath = (path: string, owner: string) => {
		const previous = paths.get(path);
		if (previous) problems.push(`${owner}: path ${path} is also ${previous}'s`);
		else paths.set(path, owner);
	};
	for (const page of pages) {
		const where = `${page.key} ${page.locale}`;
		if (!isLocaleCode(page.locale)) {
			problems.push(`${where}: unknown locale`);
			continue;
		}
		if (ids.has(id(page.key, page.locale))) problems.push(`${where}: reported twice`);
		ids.add(id(page.key, page.locale));
		claimPath(page.path, where);
		problems.push(...pageProblems(page).map((problem) => `${where}: ${problem}`));
		if (page.type === "market" && page.coin) {
			const slug = marketSlug(page.coin);
			const previous = coins.get(slug);
			if (previous === undefined) coins.set(slug, page.coin);
			else if (previous !== page.coin) {
				problems.push(`${where}: coins ${previous} and ${page.coin} share the slug ${slug}; every locale reports the same coin`);
			}
		}
	}
	const declared = new Set<string>();
	for (const declaration of declarations) {
		if (!SLUG_KEY.test(declaration.key)) problems.push(`derived ${declaration.key}: invalid key`);
		if (ledgerTypeOfKey(declaration.key)) problems.push(`derived ${declaration.key}: the key belongs to a ledger type`);
		for (const locale of declaration.locales ?? LOCALES.map((entry) => entry.code)) {
			const where = `derived ${declaration.key} ${locale}`;
			if (!isLocaleCode(locale)) {
				problems.push(`${where}: unknown locale`);
				continue;
			}
			if (declared.has(id(declaration.key, locale))) problems.push(`${where}: declared twice`);
			declared.add(id(declaration.key, locale));
			const path = localePath(locale, declaration.path);
			claimPath(path, where);
			problems.push(...pathProblems(path, locale).map((problem) => `${where}: ${problem}`));
		}
	}
	if (problems.length > 0) throw new Error(`page registry:\n  ${problems.join("\n  ")}`);
}

function pageProblems(page: ProvidedPage): string[] {
	const problems = pathProblems(page.path, page.locale, { allow404: page.type === "existing" && page.key === "404" });
	const ledgerType = ledgerTypeOfKey(page.key);
	if (page.type === "existing") {
		if (!SLUG_KEY.test(page.key) || ledgerType) problems.push("an existing page's key must not be a ledger key");
		if (!page.eligible) problems.push("existing pages are always eligible");
	} else if (ledgerType !== (page.type as LedgerPageType)) {
		problems.push(`key does not match type ${page.type}`);
	}
	if (page.subtree !== undefined && page.type !== "existing") problems.push("subtree is for existing pages only");
	if (page.eligible && page.ineligibleReason !== null) problems.push("an eligible page has no ineligibleReason");
	if (!page.eligible && page.ineligibleReason === null && !page.migratedTo && page.type !== "existing") {
		problems.push("an ineligible page needs an ineligibleReason");
	}
	if (page.ineligibleReason !== null && COMPUTED_REASONS.includes(page.ineligibleReason)) {
		problems.push(`${page.ineligibleReason} is computed by the registry, not reported`);
	}
	// §2: every locale keeps the English slug, and the slug is the key's.
	if (LEDGER_TYPES.includes(page.type) && isLocaleCode(page.locale)) {
		const expected = localePath(page.locale, `/${page.key}/`);
		if (page.path !== expected) problems.push(`path must be ${expected}: every locale keeps the English slug of the key`);
	}
	if (page.type === "market") problems.push(...marketProblems(page));
	else if (
		page.coin !== undefined ||
		page.intents !== undefined ||
		page.migratedTo !== undefined ||
		page.batchOpen !== undefined
	) {
		problems.push("coin, intents, batchOpen and migratedTo are for market pages only");
	}
	if (page.type === "learn" || page.type === "glossary") {
		if (!Number.isInteger(page.revision) || (page.revision as number) < 1) problems.push("revision must be an integer from 1");
		const translation = page.locale !== sourceLocale(page);
		if (translation && (!Number.isInteger(page.translatedFrom) || (page.translatedFrom as number) < 1)) {
			problems.push("a translation needs translatedFrom");
		}
		if (!translation && page.translatedFrom !== null) problems.push(page.locale === DEFAULT_LOCALE ? "an English page has no translatedFrom" : "an original has no translatedFrom");
	} else if (page.revision !== null || page.translatedFrom !== null || page.sourceLocale !== undefined) {
		problems.push("revision, translatedFrom and sourceLocale are for learn and glossary pages only");
	}
	if (LEDGER_TYPES.includes(page.type) && page.eligible && !page.fingerprint) {
		problems.push("an eligible page needs its fingerprint");
	}
	for (const answer of page.answers) {
		const group = "group" in answer ? answer.group : null;
		const intent = "intent" in answer ? answer.intent : null;
		if (!ANCHOR.test(answer.anchor)) problems.push(`answer anchor "${answer.anchor}" is not a-z, 0-9 and -`);
		if (!group && !(intent && page.type === "market")) problems.push("answers are { group, anchor }, or { intent, anchor } on markets");
	}
	return problems;
}

function marketProblems(page: ProvidedPage): string[] {
	const problems: string[] = [];
	if (!page.coin) return ["a market page needs its coin"];
	const slug = marketSlug(page.coin);
	if (page.key !== `markets/${slug}`) problems.push(`key must be markets/${slug} for coin ${page.coin}`);
	if (RESERVED_MARKET_SLUGS.includes(slug)) problems.push(`slug ${slug} is reserved`);
	if (!Array.isArray(page.intents)) problems.push("a market page needs its intents (an empty list when none)");
	if (typeof page.batchOpen !== "boolean") problems.push("a market page needs batchOpen (true or false)");
	if (page.batchOpen === false && page.eligible) problems.push("a market whose batch is not open is not eligible");
	if (page.ineligibleReason === "batch-closed" && page.batchOpen !== false) problems.push("batch-closed needs batchOpen: false");
	if (page.migratedTo !== undefined && page.migratedTo !== null && ledgerTypeOfKey(page.migratedTo) !== "market") {
		problems.push("migratedTo must be a markets/ key");
	}
	return problems;
}

function id(key: string, locale: string): string {
	return `${key}\u0000${locale}`;
}

/** The English path of a localized path, for callers that build the other locales' paths from a page's. */
export function englishPathOf(path: string, locale: string): string {
	const { segment } = getLocale(locale);
	return segment === null ? path : path.slice(segment.length + 1);
}

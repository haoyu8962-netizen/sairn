// The market catalog: the market registry joined with the snapshot, the batch configuration, the migrations and the
// market Q&A, and everything the market provider and the market templates derive from them: each registered
// contract's class, blocks, intents, single-page conditions, factsHash and the ProvidedPage it reports per locale;
// every listed market for the directories; the deployer statistics. Pure: the caller passes every input, so node
// tests and the fixture overlay build catalogs of their own (site-catalog.ts builds the site's).

import { createHash } from "node:crypto";
import type { MarketBatch } from "../../config/market-batches.ts";
import type { MarketMigration } from "../../config/market-migrations.ts";
import { MAIN_DEX_SOURCE, type MarketRegistryEntry } from "../../config/market-registry.ts";
import { isLocaleCode, LOCALE_CODES, type LocaleCode, localePath } from "../../i18n/locales.ts";
import { marketSlug, RESERVED_MARKET_SLUGS } from "../publication/paths.ts";
import type { IneligibleReason, PageAnswer, ProvidedPage } from "../publication/types.ts";
import { valuesHash } from "../values/fingerprint.ts";
import type { ValueSource } from "../values/registry.ts";
import type { TextPart } from "./dictionary.ts";
import { computeFeeExample, type FeeExample } from "./fee-example.ts";
import { hip3DeployerFeeScale } from "./fees.ts";
import { declaredIntents, MARKET_TEMPLATE_INTENTS, type MarketBlockId, type MarketClass } from "./intents.ts";
import { marketQaProblems, qaTextParts, qaTokens } from "./qa.ts";
import {
	type PreIpoDocsInput,
	type PreIpoMarketTerms,
	type PreIpoTermsInput,
	preIpoTermsKey,
	preIpoTermsOf,
	quoteTermsProblems,
	settlementKey,
	unitKey,
} from "./terms.ts";
import {
	CATEGORY_CARD_ORDER,
	type CategoryCard,
	categoryCardOf,
	dexOfCoin,
	findSnapshotMarket,
	isCategoryCard,
	MAIN_DEX,
	type MarketStructureSnapshot,
	type SnapshotMarket,
} from "./rules.ts";

/** Directory slugs of the category pages (shared contract §2), in CATEGORY_CARD_ORDER. */
export const CATEGORY_SLUGS = ["crypto", "stocks", "indices", "commodities", "fx", "pre-ipo", "rates"] as const;
export type CategorySlug = (typeof CATEGORY_SLUGS)[number];

export function categorySlugOf(card: CategoryCard): CategorySlug {
	return card === "preipo" ? "pre-ipo" : card;
}

export function categoryCardOfSlug(slug: CategorySlug): CategoryCard {
	return slug === "pre-ipo" ? "preipo" : slug;
}

/** One file of the market-qa collection (shared contract §5). */
export interface MarketQaItem {
	group: string;
	anchor: string;
	q: string;
	a: string;
}

/** One Q&A item as the market page renders it: the question and the answer with their value tokens replaced. */
export interface MarketQaItemView extends MarketQaItem {
	qParts: TextPart[];
	aParts: TextPart[];
}

export interface MarketQaFile {
	/** Where the file is: its collection id (`<market slug>/<locale file>`) and its path, for the checks of qa.ts. */
	source?: { id: string; filePath: string };
	market: string;
	locale: LocaleCode;
	revision: number;
	translatedFrom?: number;
	rules: readonly string[];
	claims: readonly string[];
	items: readonly MarketQaItem[];
}

export type MarketQaLookup = (coin: string, locale: LocaleCode) => MarketQaFile | null;

export interface CatalogInput {
	snapshot: MarketStructureSnapshot;
	registry: readonly MarketRegistryEntry[];
	batches: readonly MarketBatch[];
	migrations: readonly MarketMigration[];
	/** The market-qa file of a coin in a locale; until the collection exists every lookup is null. */
	qa: MarketQaLookup;
	/**
	 * Every market-qa file of the build, for the checks that need the registry or another file (qa.ts
	 * marketQaProblems): directory and file name, registered market, the translation's anchors, value tokens. The
	 * site's input always passes them (site-catalog.ts); a test input without them skips those checks.
	 */
	qaFiles?: readonly MarketQaFile[];
	/** Where value tokens of the Q&A read their values (src/lib/values/registry.ts); defaults to `{ snapshot }`. */
	values?: ValueSource;
	/**
	 * Deployer full names by dex from the static deployer table (src/config/deployers.ts DEPLOYER_NAMES): the only
	 * source of the name a migration notice shows for the old contract's deployer, whether or not the snapshot still
	 * lists it (shared contract §2, 2026-11-30). A migration whose old contract's deployer is not in it fails the
	 * configuration check; the snapshot never stands in for it.
	 */
	deployerNames?: Readonly<Record<string, string>>;
	/** The coins the fixture overlay adds (site-catalog.ts, FIXTURE_REGISTRY): the fixture provider's markets. */
	fixtureCoins?: readonly string[];
	/** Deployer documentation link (apps/terminal/src/config/hip3-deployers.ts). */
	docsUrlFor: (dex: string) => string | undefined;
	/** Contracts that fail the build when they leave the snapshot or stop being preipo: featured and configured Pre-IPO. */
	knownPreIpoCoins: readonly string[];
	/** PRE_IPO_TERMS and PRE_IPO_DOCS of src/config/deployers.ts: the one source of Pre-IPO units and settlement. */
	preIpoTerms: readonly PreIpoTermsInput[];
	preIpoDocs: readonly PreIpoDocsInput[];
	builderFeeTenthsBps?: number | string;
}

export interface MarketBlocks {
	/** R1: the deployer's full name and the statement that the brand does not review the market. */
	deployer: boolean;
	/** R2: not shares, no ownership. */
	notShares: boolean;
	/** R2: not an IPO allocation, cash-settled. */
	notIpo: boolean;
	/** R4: the deployer prices the contract while the reference market is closed. */
	closedPricing: boolean;
	/** Unit and settlement as the registry has them, or for Pre-IPO as deployers.ts has them. */
	terms: boolean;
	fees: boolean;
	qa: boolean;
}

export interface DeployerInfo {
	dex: string;
	fullName: string;
	docsUrl: string | null;
}

export interface CatalogMarket {
	entry: MarketRegistryEntry;
	order: number;
	slug: string;
	key: string;
	listing: SnapshotMarket | null;
	/** Null on the main dex. */
	deployer: DeployerInfo | null;
	marketClass: MarketClass | null;
	categorySlug: CategorySlug | null;
	/** A Pre-IPO contract's unit and settlement from deployers.ts; null otherwise or while the registry holds them. */
	preIpoTerms: PreIpoMarketTerms | null;
	/** Problems with the name, referent or source (condition 1). */
	registrationProblems: string[];
	/** Missing fact-table fields (condition 2). */
	missingFacts: string[];
	/** Fee parameters, margin mode, unit and settlement: what a page has besides its name and volume. */
	signature: string | null;
	/** Earlier registered market with the same signature, when there is one (condition 3 without Q&A). */
	sameAs: string | null;
	migratedTo: string | null;
	feeExample: FeeExample | null;
	/** Added by the fixture overlay (CatalogInput.fixtureCoins): reported by the fixture provider only. */
	fixture: boolean;
}

export interface LocaleEligibility {
	eligible: boolean;
	reason: IneligibleReason | null;
	batchOpen: boolean;
	qa: MarketQaFile | null;
}

export interface ListedMarket {
	coin: string;
	dex: string;
	/** Registry name, else the snapshot's displayName, else the coin without its dex prefix. */
	name: string;
	deployer: DeployerInfo | null;
	category: string | null;
	categorySlug: CategorySlug | null;
	marketClass: MarketClass;
	/** Pre-IPO unit and settlement from deployers.ts (held ones left out), for the directory row. */
	preIpoTerms: PreIpoMarketTerms | null;
	onlyIsolated: boolean;
	growthMode: boolean;
	deployerFeeScale: string | null;
	szDecimals: number;
	dayNtlVlm: string;
	/** The market page key when the contract is registered, else null. */
	key: string | null;
}

export interface DeployerStats extends DeployerInfo {
	markets: number;
	onlyIsolated: number;
	growthModeOn: number;
	/** Distinct deployerFeeScale values (null shown as "none") with their counts, in first-seen order. */
	feeScales: { scale: string | null; multiplier: string; count: number }[];
}

export interface MarketCatalog {
	fetchedAt: string;
	markets: readonly CatalogMarket[];
	byKey: ReadonlyMap<string, CatalogMarket>;
	byCoin: ReadonlyMap<string, CatalogMarket>;
	listed: readonly ListedMarket[];
	deployers: readonly DeployerStats[];
	eligibility(coin: string, locale: LocaleCode, now: Date): LocaleEligibility;
	blocks(coin: string, locale: LocaleCode): MarketBlocks;
	answers(coin: string, locale: LocaleCode, blocks?: MarketBlocks): PageAnswer[];
	factsHash(coin: string, locale: LocaleCode): string | null;
	/** The Q&A items a page renders in a locale, value tokens replaced, or null when the locale has no Q&A file with items. */
	qaItems(coin: string, locale: LocaleCode): readonly MarketQaItemView[] | null;
	/** A contract's deployer, also once its dex has left the snapshot (from the static deployer table); null on the main dex. */
	historicDeployer(coin: string): DeployerInfo | null;
	migrationOf(coin: string): MarketMigration | null;
	pages(now: Date, title: (market: CatalogMarket, locale: LocaleCode) => string): ProvidedPage[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value: string): boolean {
	if (!ISO_DATE.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function marketClassOf(dex: string, category: string | null): MarketClass {
	if (dex === MAIN_DEX) return "main-crypto";
	if (category === "stocks") return "stocks";
	if (category === "preipo") return "preipo";
	if (category === "indices" || category === "commodities" || category === "fx") return "index-commodity-fx";
	return "other";
}

/** Throws on a registry, batch or migration configuration that cannot be built (slugs, duplicates, dates). */
export function findCatalogConfigProblems(input: Pick<CatalogInput, "registry" | "batches" | "migrations">): string[] {
	const problems: string[] = [];
	const coins = new Set<string>();
	const slugs = new Map<string, string>();
	const batchIds = new Set<number>();
	for (const batch of input.batches) {
		if (!Number.isInteger(batch.batch) || batch.batch < 1) problems.push(`batch ${batch.batch} must be an integer from 1`);
		if (batchIds.has(batch.batch)) problems.push(`batch ${batch.batch} is configured twice`);
		batchIds.add(batch.batch);
		for (const opening of batch.openings) {
			if (!isIsoDate(opening.on)) problems.push(`batch ${batch.batch}: opening date ${opening.on} must be YYYY-MM-DD`);
			if (opening.basis.trim() === "") problems.push(`batch ${batch.batch}: an opening needs its basis`);
			if (opening.locales.length === 0) problems.push(`batch ${batch.batch}: an opening needs its locales`);
			for (const locale of opening.locales) {
				if (!isLocaleCode(locale)) problems.push(`batch ${batch.batch}: unknown locale ${locale}`);
			}
		}
	}
	for (const entry of input.registry) {
		if (coins.has(entry.coin)) problems.push(`market registry lists ${entry.coin} twice`);
		coins.add(entry.coin);
		let slug: string;
		try {
			slug = marketSlug(entry.coin);
		} catch (error) {
			problems.push(String((error as Error).message));
			continue;
		}
		if (RESERVED_MARKET_SLUGS.includes(slug)) problems.push(`${entry.coin}: slug ${slug} is reserved`);
		const previous = slugs.get(slug);
		if (previous && previous !== entry.coin) problems.push(`${previous} and ${entry.coin} share the slug ${slug}`);
		slugs.set(slug, entry.coin);
		if (!batchIds.has(entry.batch)) problems.push(`${entry.coin}: batch ${entry.batch} is not configured`);
		if (!isIsoDate(entry.readOn)) problems.push(`${entry.coin}: readOn ${entry.readOn} must be YYYY-MM-DD`);
		if (entry.termsReadOn !== undefined && !isIsoDate(entry.termsReadOn)) {
			problems.push(`${entry.coin}: termsReadOn ${entry.termsReadOn} must be YYYY-MM-DD`);
		}
		if ((entry.unit || entry.settlement) && !entry.sourceUrl && !entry.termsSourceUrls?.length) {
			problems.push(`${entry.coin}: unit and settlement need a source`);
		}
		problems.push(...quoteTermsProblems(entry.coin, entry.unit, entry.settlement));
		if (entry.preIpoTermsHeld !== undefined && entry.preIpoTermsHeld.trim() === "") {
			problems.push(`${entry.coin}: preIpoTermsHeld needs its reason`);
		}
		for (const [locale] of Object.entries(entry.localNames ?? {})) {
			if (!isLocaleCode(locale)) problems.push(`${entry.coin}: local name for unknown locale ${locale}`);
		}
	}
	const migrated = new Set<string>();
	for (const migration of input.migrations) {
		const where = `migration ${migration.from} → ${migration.to}`;
		if (!coins.has(migration.from)) problems.push(`${where}: ${migration.from} is not in the market registry`);
		if (!coins.has(migration.to)) problems.push(`${where}: ${migration.to} is not in the market registry`);
		if (migration.from === migration.to) problems.push(`${where}: a contract cannot migrate to itself`);
		if (migrated.has(migration.from)) problems.push(`${where}: ${migration.from} migrates twice`);
		migrated.add(migration.from);
		if (!isIsoDate(migration.on)) problems.push(`${where}: on ${migration.on} must be YYYY-MM-DD`);
		if (!isIsoDate(migration.readOn)) problems.push(`${where}: readOn ${migration.readOn} must be YYYY-MM-DD`);
		if (!/^https:\/\//.test(migration.sourceUrl)) problems.push(`${where}: sourceUrl must be an https URL`);
		// Left out (records written before the field existed) or null: the snapshot's category while the old contract is
		// listed; once it has left the snapshot, buildMarketCatalog fails on both (shared contract §2, 2026-11-30).
		// Written: one of the snapshot's category codes, as the snapshot writes them. The snapshot writes the
		// exchange's "stock" as "stocks" (rules.ts normalizePerpCategory), so "stock" is rejected, not normalized: a
		// value the renderer and the copy checks do not know would give the notice the class of no category (no R2).
		const category = (migration as { fromCategory?: unknown }).fromCategory;
		if (category !== undefined && category !== null && !(typeof category === "string" && isCategoryCard(category))) {
			problems.push(
				`${where}: fromCategory ${JSON.stringify(category)} is not a category code; write one of ${CATEGORY_CARD_ORDER.join(", ")} as the snapshot writes it (null only while the old contract is listed)`,
			);
		}
	}
	for (const migration of input.migrations) {
		if (migrated.has(migration.to)) problems.push(`migration ${migration.from} → ${migration.to}: ${migration.to} migrates again`);
	}
	return problems;
}

/** Condition 1: the name and the referent are registered with a source (shared contract §11). */
function registrationProblemsOf(entry: MarketRegistryEntry): string[] {
	const problems: string[] = [];
	if (entry.name.trim() === "") problems.push("name");
	if (entry.referent.trim() === "") problems.push("referent");
	const mainDex = dexOfCoin(entry.coin) === MAIN_DEX;
	const sourced = /^https:\/\/\S+$/.test(entry.sourceUrl) || (mainDex && entry.sourceUrl === MAIN_DEX_SOURCE);
	if (!sourced) problems.push("sourceUrl");
	return problems;
}

/** Condition 2: the fact table's required fields, and for Pre-IPO the unit and the settlement date (R3). */
function missingFactsOf(
	entry: MarketRegistryEntry,
	listing: SnapshotMarket,
	deployer: DeployerInfo | null,
	marketClass: MarketClass,
	preIpoTerms: PreIpoMarketTerms | null,
): string[] {
	const missing: string[] = [];
	const hip3 = dexOfCoin(entry.coin) !== MAIN_DEX;
	if (hip3 && (!deployer || deployer.fullName.trim() === "")) missing.push("deployer");
	if (hip3 && listing.category === null) missing.push("category");
	if (!Number.isInteger(listing.szDecimals) || listing.szDecimals < 0) missing.push("szDecimals");
	if (typeof listing.onlyIsolated !== "boolean") missing.push("onlyIsolated");
	if (!/^\d+$/.test(listing.dayNtlVlm)) missing.push("dayNtlVlm");
	if (marketClass === "preipo") {
		if (!preIpoTerms || (preIpoTerms.valuationPerPriceUsd === null && !preIpoTerms.quotedPerShare)) missing.push("unit");
		if (!preIpoTerms?.scheduledSettlement) missing.push("settlement");
	}
	return missing;
}

/**
 * What a page shows besides its name, referent and volume (condition 3): the deployer and the category it is filed
 * under, which decide its blocks, and its fee parameters, margin mode, unit and settlement. Two registered markets
 * with the same signature differ only in name and volume; the later one needs Q&A of its own for a page.
 */
export function marketSignature(
	entry: MarketRegistryEntry,
	listing: SnapshotMarket,
	preIpoTerms: PreIpoMarketTerms | null = null,
): string {
	const dex = dexOfCoin(entry.coin);
	const hip3 = dex !== MAIN_DEX;
	return JSON.stringify({
		dex,
		category: listing.category,
		growthMode: hip3 && listing.growthMode,
		deployerFactor: hip3 ? hip3DeployerFeeScale(listing.deployerFeeScale).toFixed() : "1",
		onlyIsolated: listing.onlyIsolated,
		unit: unitKey(entry.unit),
		settlement: settlementKey(entry.settlement),
		preIpo: preIpoTermsKey(preIpoTerms),
	});
}

function batchOpenFor(batches: readonly MarketBatch[], batch: number, locale: LocaleCode, now: Date): boolean {
	const today = now.toISOString().slice(0, 10);
	const config = batches.find((entry) => entry.batch === batch);
	return config?.openings.some((opening) => opening.locales.includes(locale) && opening.on <= today) ?? false;
}

function displayName(coin: string, listing: SnapshotMarket, registered: MarketRegistryEntry | undefined): string {
	if (registered) return registered.name;
	if (listing.displayName) return listing.displayName;
	const dex = dexOfCoin(coin);
	return dex === MAIN_DEX ? coin : coin.slice(dex.length + 1);
}

function sha256(text: string): string {
	return createHash("sha256").update(text, "utf8").digest("hex");
}

export function buildMarketCatalog(input: CatalogInput): MarketCatalog {
	const configProblems = findCatalogConfigProblems(input);
	if (configProblems.length > 0) throw new Error(`Market registry check failed:\n  - ${configProblems.join("\n  - ")}`);

	const deployerOf = (dex: string): DeployerInfo | null => {
		if (dex === MAIN_DEX) return null;
		const snapshotDex = input.snapshot.dexes.find((entry) => entry.dex === dex);
		if (!snapshotDex?.fullName) return null;
		return { dex, fullName: snapshotDex.fullName, docsUrl: input.docsUrlFor(dex) ?? null };
	};
	/**
	 * The deployer of a migration's old contract, from the static deployer table only (shared contract §2, 2026-11-30;
	 * integration branch, third rework, B important 4 and D important 2): a dex still in the snapshot does not stand in
	 * for a missing entry, so the notice's full name and not-reviewed statement never depend on the snapshot.
	 */
	const historicDeployerOf = (dex: string): DeployerInfo | null => {
		if (dex === MAIN_DEX) return null;
		// Own entries of the table only (Object.hasOwn): `constructor:SYN1` must not find Object's constructor as the
		// full name of a deployer "constructor" (review of the integration branch, 2026-11-30, B minor 4).
		const table = input.deployerNames ?? {};
		const fullName = Object.hasOwn(table, dex) ? table[dex] : undefined;
		return typeof fullName === "string" && fullName.trim() !== "" ? { dex, fullName, docsUrl: input.docsUrlFor(dex) ?? null } : null;
	};
	const deployerProblems: string[] = [];
	for (const [dex, name] of Object.entries(input.deployerNames ?? {})) {
		const listed = input.snapshot.dexes.find((entry) => entry.dex === dex)?.fullName;
		if (name.trim() === "") deployerProblems.push(`deployer ${dex}: the static deployer table gives no full name`);
		else if (listed && listed !== name) {
			deployerProblems.push(`deployer ${dex}: the snapshot names it "${listed}", the static deployer table "${name}"; update src/config/deployers.ts in a reviewed commit`);
		}
	}
	for (const migration of input.migrations) {
		const dex = dexOfCoin(migration.from);
		if (dex !== MAIN_DEX && !historicDeployerOf(dex)) {
			deployerProblems.push(
				`migration ${migration.from} → ${migration.to}: deployer ${dex} is not in the static deployer table (the snapshot does not stand in for it); add its full name to DEPLOYER_NAMES in src/config/deployers.ts`,
			);
		}
	}
	if (deployerProblems.length > 0) throw new Error(`Market registry check failed:\n  - ${deployerProblems.join("\n  - ")}`);
	const qaProblems = input.qaFiles ? marketQaProblems(input.qaFiles, new Set(input.registry.map((entry) => entry.coin))) : [];
	if (qaProblems.length > 0) throw new Error(`Market Q&A check failed:\n  - ${qaProblems.join("\n  - ")}`);
	const values: ValueSource = input.values ?? { snapshot: input.snapshot };

	const preIpoProblems: string[] = [];
	for (const coin of input.knownPreIpoCoins) {
		const found = findSnapshotMarket(input.snapshot, coin);
		if (!found) preIpoProblems.push(`Pre-IPO market ${coin} left the snapshot; update the configuration in a reviewed commit`);
		else if (found.market.category !== "preipo") {
			preIpoProblems.push(`Pre-IPO market ${coin} is now "${found.market.category}"; update the configuration in a reviewed commit`);
		}
	}
	if (preIpoProblems.length > 0) throw new Error(`Market registry check failed:\n  - ${preIpoProblems.join("\n  - ")}`);

	// A migration without fromCategory, or with null, takes the old contract's category from the snapshot; once the old
	// contract has left it, the category is unknown and the notice could not carry its class's statements (R2 for a
	// stock), so both fail (shared contract §2, 2026-11-30; integration branch, third rework, D important 2).
	const categoryProblems = input.migrations
		.filter((migration) => (migration.fromCategory === undefined || migration.fromCategory === null) && !findSnapshotMarket(input.snapshot, migration.from))
		.map(
			(migration) =>
				`migration ${migration.from} → ${migration.to}: ${migration.from} has left the snapshot and the migration's fromCategory is ${migration.fromCategory === null ? "null" : "missing"}; write the old contract's category (one of ${CATEGORY_CARD_ORDER.join(", ")}) in src/config/market-migrations.ts`,
		);
	if (categoryProblems.length > 0) throw new Error(`Market registry check failed:\n  - ${categoryProblems.join("\n  - ")}`);

	const migrationTarget = new Map(input.migrations.map((migration) => [migration.from, `markets/${marketSlug(migration.to)}`]));
	const registeredByCoin = new Map(input.registry.map((entry) => [entry.coin, entry]));
	/** Pre-IPO terms of a coin from deployers.ts, unless its registry entry holds them. */
	const preIpoTermsFor = (coin: string, category: string | null): PreIpoMarketTerms | null => {
		if (category !== "preipo" || registeredByCoin.get(coin)?.preIpoTermsHeld) return null;
		return preIpoTermsOf(coin, input.preIpoTerms, input.preIpoDocs);
	};
	const termsProblems: string[] = [];
	for (const entry of input.registry) {
		const listing = findSnapshotMarket(input.snapshot, entry.coin)?.market;
		const preIpo = listing?.category === "preipo";
		if (preIpo && (entry.unit || entry.settlement || entry.termsSourceUrls)) {
			termsProblems.push(`${entry.coin}: a Pre-IPO contract takes its unit and settlement from src/config/deployers.ts, not from the registry`);
		}
		if (entry.preIpoTermsHeld && listing && !preIpo) termsProblems.push(`${entry.coin}: preIpoTermsHeld is only for a Pre-IPO contract`);
	}
	if (termsProblems.length > 0) throw new Error(`Market registry check failed:\n  - ${termsProblems.join("\n  - ")}`);
	const ordered = input.registry
		.map((entry, index) => ({ entry, index }))
		.sort((a, b) => a.entry.batch - b.entry.batch || a.index - b.index);

	const markets: CatalogMarket[] = [];
	const seenSignatures = new Map<string, string>();
	for (const [order, { entry }] of ordered.entries()) {
		const slug = marketSlug(entry.coin);
		const dex = dexOfCoin(entry.coin);
		const listing = findSnapshotMarket(input.snapshot, entry.coin)?.market ?? null;
		const deployer = deployerOf(dex);
		const marketClass = listing ? marketClassOf(dex, listing.category) : null;
		const card = listing ? categoryCardOf(dex, listing.category) : undefined;
		const registrationProblems = registrationProblemsOf(entry);
		const preIpoTerms = listing ? preIpoTermsFor(entry.coin, listing.category) : null;
		const missingFacts = listing && marketClass ? missingFactsOf(entry, listing, deployer, marketClass, preIpoTerms) : [];
		const signature = listing ? marketSignature(entry, listing, preIpoTerms) : null;
		let sameAs: string | null = null;
		// A contract converted into another leaves the comparison: its URL only carries the notice, so it must not
		// take the signature its successor would otherwise be compared against.
		const migrating = migrationTarget.has(entry.coin);
		if (signature && !migrating && registrationProblems.length === 0 && missingFacts.length === 0) {
			sameAs = seenSignatures.get(signature) ?? null;
			if (!sameAs) seenSignatures.set(signature, entry.coin);
		}
		markets.push({
			entry,
			order,
			slug,
			key: `markets/${slug}`,
			listing,
			deployer,
			marketClass,
			categorySlug: card ? categorySlugOf(card) : null,
			preIpoTerms,
			registrationProblems,
			missingFacts,
			signature,
			sameAs,
			migratedTo: migrationTarget.get(entry.coin) ?? null,
			fixture: input.fixtureCoins?.includes(entry.coin) ?? false,
			feeExample: listing
				? computeFeeExample(
						{ hip3: dex !== MAIN_DEX, growthMode: listing.growthMode, deployerFeeScale: listing.deployerFeeScale },
						{ builderFeeTenthsBps: input.builderFeeTenthsBps },
					)
				: null,
		});
	}
	const byCoin = new Map(markets.map((market) => [market.entry.coin, market]));
	const byKey = new Map(markets.map((market) => [market.key, market]));

	const require = (coin: string): CatalogMarket => {
		const market = byCoin.get(coin);
		if (!market) throw new Error(`${coin} is not in the market registry`);
		return market;
	};

	const qaOf = (coin: string, locale: LocaleCode): MarketQaFile | null => {
		const file = input.qa(coin, locale);
		return file && file.items.length > 0 ? file : null;
	};

	const eligibility = (coin: string, locale: LocaleCode, now: Date): LocaleEligibility => {
		const market = require(coin);
		const batchOpen = batchOpenFor(input.batches, market.entry.batch, locale, now);
		const qa = qaOf(coin, locale);
		const ineligible = (reason: IneligibleReason): LocaleEligibility => ({ eligible: false, reason, batchOpen, qa });
		if (!market.listing) return ineligible("market-missing");
		if (market.registrationProblems.length > 0 || market.missingFacts.length > 0) return ineligible("market-ineligible");
		if (market.sameAs && !qa) return ineligible("market-ineligible");
		if (!batchOpen) return ineligible("batch-closed");
		return { eligible: true, reason: null, batchOpen, qa };
	};

	const blocks = (coin: string, locale: LocaleCode): MarketBlocks => {
		const market = require(coin);
		const marketClass = market.marketClass;
		return {
			deployer: market.deployer !== null,
			notShares: marketClass === "stocks" || marketClass === "preipo",
			notIpo: marketClass === "preipo",
			closedPricing: marketClass === "stocks" || marketClass === "index-commodity-fx",
			terms: Boolean(market.entry.unit || market.entry.settlement || market.preIpoTerms),
			fees: market.feeExample !== null,
			qa: qaOf(coin, locale) !== null,
		};
	};

	const rendered = (block: MarketBlockId, shown: MarketBlocks): boolean => {
		if (block === "fees") return shown.fees;
		if (block === "howItWorks") return shown.terms || shown.closedPricing;
		return true;
	};

	const answers = (coin: string, locale: LocaleCode, shown = blocks(coin, locale)): PageAnswer[] => {
		const market = require(coin);
		if (!market.marketClass) return [];
		const declared = declaredIntents(market.marketClass);
		const template: PageAnswer[] = MARKET_TEMPLATE_INTENTS.filter(
			(entry) => declared.includes(entry.intent) && rendered(entry.block, shown),
		).map((entry) => ({ intent: entry.intent, anchor: entry.anchor }));
		const qa = shown.qa ? (qaOf(coin, locale)?.items ?? []) : [];
		return [...template, ...qa.map((item) => ({ group: item.group, anchor: item.anchor }))];
	};

	const factsHash = (coin: string, locale: LocaleCode): string | null => {
		const market = require(coin);
		if (!market.listing) return null;
		const qa = qaOf(coin, locale);
		return sha256(
			JSON.stringify({
				version: 2,
				coin,
				name: market.entry.name,
				localName: market.entry.localNames?.[locale] ?? null,
				referent: market.entry.referent,
				unit: unitKey(market.entry.unit),
				settlement: settlementKey(market.entry.settlement),
				preIpo: preIpoTermsKey(market.preIpoTerms),
				dex: dexOfCoin(coin),
				deployer: market.deployer?.fullName ?? null,
				category: market.listing.category,
				onlyIsolated: market.listing.onlyIsolated,
				// Shown in the fact table, so a change is a change of the page's facts (wider than contract §6 lists).
				szDecimals: market.listing.szDecimals,
				deployerFeeScale: market.listing.deployerFeeScale,
				growthMode: market.listing.growthMode,
				qaRevision: qa?.revision ?? null,
				// The non-volatile values the Q&A shows (C's valuesHash of its value tokens): a changed fee changes the page.
				qaValues: qa ? valuesHash([...new Set(qaTokens(qa).tokens)], values) : null,
			}),
		);
	};

	const pages = (now: Date, title: (market: CatalogMarket, locale: LocaleCode) => string): ProvidedPage[] =>
		markets.flatMap((market) =>
			LOCALE_CODES.map((locale): ProvidedPage => {
				const state = eligibility(market.entry.coin, locale, now);
				const eligible = state.eligible && market.migratedTo === null;
				const reason = eligible ? null : (state.reason ?? (market.migratedTo ? null : "market-ineligible"));
				return {
					key: market.key,
					type: "market",
					locale,
					path: localePath(locale, `/${market.key}/`),
					title: title(market, locale),
					indexable: true,
					eligible,
					ineligibleReason: reason,
					revision: null,
					translatedFrom: null,
					fingerprint: eligible ? factsHash(market.entry.coin, locale) : null,
					answers: eligible ? answers(market.entry.coin, locale) : [],
					hreflangGroup: market.key,
					coin: market.entry.coin,
					intents: market.marketClass ? declaredIntents(market.marketClass) : [],
					batchOpen: state.batchOpen,
					...(market.migratedTo ? { migratedTo: market.migratedTo } : {}),
				};
			}),
		);

	const listed: ListedMarket[] = input.snapshot.dexes.flatMap((dex) =>
		dex.markets.map((listing) => {
			const registered = byCoin.get(listing.coin);
			const card = categoryCardOf(dex.dex, listing.category);
			return {
				coin: listing.coin,
				dex: dex.dex,
				name: displayName(listing.coin, listing, registered?.entry),
				deployer: deployerOf(dex.dex),
				category: listing.category,
				categorySlug: card ? categorySlugOf(card) : null,
				marketClass: marketClassOf(dex.dex, listing.category),
				preIpoTerms: preIpoTermsFor(listing.coin, listing.category),
				onlyIsolated: listing.onlyIsolated,
				growthMode: listing.growthMode,
				deployerFeeScale: listing.deployerFeeScale,
				szDecimals: listing.szDecimals,
				dayNtlVlm: listing.dayNtlVlm,
				key: registered ? registered.key : null,
			};
		}),
	);

	const deployers: DeployerStats[] = input.snapshot.dexes
		.filter((dex) => dex.dex !== MAIN_DEX)
		.map((dex) => {
			const info = deployerOf(dex.dex) ?? { dex: dex.dex, fullName: dex.dex, docsUrl: null };
			const feeScales: DeployerStats["feeScales"] = [];
			for (const market of dex.markets) {
				const existing = feeScales.find((entry) => entry.scale === market.deployerFeeScale);
				if (existing) existing.count += 1;
				else {
					feeScales.push({
						scale: market.deployerFeeScale,
						multiplier: hip3DeployerFeeScale(market.deployerFeeScale).toFixed(),
						count: 1,
					});
				}
			}
			return {
				...info,
				markets: dex.markets.length,
				onlyIsolated: dex.markets.filter((market) => market.onlyIsolated).length,
				growthModeOn: dex.markets.filter((market) => market.growthMode).length,
				feeScales,
			};
		});

	return {
		fetchedAt: input.snapshot.fetchedAt,
		markets,
		byKey,
		byCoin,
		listed,
		deployers,
		eligibility,
		blocks,
		answers,
		factsHash,
		qaItems: (coin, locale) =>
			qaOf(coin, locale)?.items.map((item) => ({
				...item,
				qParts: qaTextParts(item.q, locale, values),
				aParts: qaTextParts(item.a, locale, values),
			})) ?? null,
		historicDeployer: (coin) => historicDeployerOf(dexOfCoin(coin)),
		migrationOf: (coin) => input.migrations.find((migration) => migration.from === coin) ?? null,
		pages,
	};
}

/** Category cards in CATEGORY_CARD_ORDER with the listed markets they hold. */
export function listedByCategory(listed: readonly ListedMarket[]): { slug: CategorySlug; markets: ListedMarket[] }[] {
	return CATEGORY_CARD_ORDER.map((card) => ({
		slug: categorySlugOf(card),
		markets: listed.filter((market) => market.categorySlug === categorySlugOf(card)),
	}));
}

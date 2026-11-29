// What the market templates render, computed outside the components: the market page, the market directory, the
// category pages, the deployer pages, the deployer comparison and the migration notice. Every name, code, count and
// number comes from the catalog (registry, snapshot, fee example); every sentence from the `markets` dictionary; the
// sentences of the `common` dictionary (risk sentence, "Data as of") through the `common` function the caller passes.

import Big from "big.js";
import { BRAND_NAME } from "../../config/brand.ts";
import { formatIsoDate, formatUtcTimestamp } from "../../config/copy.ts";
import { getLocale, type LocaleCode, localePath } from "../../i18n/locales.ts";
import type { PageAnswer } from "../publication/types.ts";
import { coinSlot, terminalTradeUrl } from "../terminal-links.ts";
import {
	type CatalogMarket,
	type CategorySlug,
	CATEGORY_SLUGS,
	type DeployerInfo,
	type ListedMarket,
	type MarketBlocks,
	type MarketCatalog,
	type MarketQaItemView,
} from "./catalog.ts";
import { categoryLabel, marketsParts, marketsText, type TextPart } from "./dictionary.ts";
import type { MarketClass } from "./intents.ts";
import { FEE_EXAMPLE_NOTIONAL_USD, formatFactor, formatRatePercent, formatUsd } from "./fee-example.ts";
import { dexOfCoin, MAIN_DEX } from "./rules.ts";
import { breadcrumbList, collectionPage, itemList, webPage } from "./structured-data.ts";
import { marketClassOf } from "./catalog.ts";
import { normalizedUnit, type PreIpoMarketTerms, type QuoteUnit, type Settlement } from "./terms.ts";

export type CommonText = (key: string, params?: Readonly<Record<string, string>>) => string;

export interface ViewContext {
	locale: LocaleCode;
	catalog: MarketCatalog;
	/** Whether a page key is generated in this build and locale (Publication.isGenerated). */
	isGenerated: (key: string, locale: LocaleCode) => boolean;
	common: CommonText;
}

export interface Crumb {
	name: string;
	path: string | null;
}

/** One column of the fee table: an item of the fee (base rate, factors, protocol fee, builder fee, total). */
export interface FeeColumnView {
	labelParts: TextPart[];
	total?: boolean;
	/** A multiplier column (growth mode, deployer factor): its cells read ×N and are marked data-fee-factor (R5). */
	factor?: boolean;
}

/** One row of the fee table: taker or maker, with one cell per column. */
export interface FeeRowView {
	side: "taker" | "maker";
	label: string;
	cells: string[];
}

export interface LinkView {
	label: string;
	href: string;
	external?: boolean;
}

export interface MarketPageView {
	locale: LocaleCode;
	key: string;
	path: string;
	coin: string;
	name: string;
	referent: string;
	deployer: DeployerInfo | null;
	marketClass: MarketClass;
	title: string;
	titleParts: TextPart[];
	description: string;
	blocks: MarketBlocks;
	answers: PageAnswer[];
	overviewParts: TextPart[];
	notReviewed: string | null;
	overviewNotShares: string | null;
	/** R2 for Pre-IPO in the first paragraph's block. */
	overviewNotIpo: string | null;
	whatItIs: { referencesParts: TextPart[]; position: string; notShares: string | null; notIpo: string | null };
	facts: { label: string; value: string; ltr?: boolean; note?: string }[];
	/** R2 in the fact table's block: the table describes a company's contract. */
	factsNotShares: string | null;
	factsNotIpo: string | null;
	dataAsOf: string;
	howItWorks: {
		unit: TextPart[] | null;
		settlement: TextPart[] | null;
		sourceUrls: string[];
		sourceLabel: string | null;
		closed: string | null;
	};
	fees: {
		titleParts: TextPart[];
		introParts: TextPart[];
		hip3Note: string | null;
		sideLabel: string;
		columns: FeeColumnView[];
		rows: FeeRowView[];
		twapParts: TextPart[];
	} | null;
	qa: readonly MarketQaItemView[];
	links: LinkView[];
	terminalUrl: string;
	ctaLabelParts: TextPart[];
	risk: string;
	breadcrumbs: Crumb[];
	jsonLd: unknown[];
}

function listFormat(locale: LocaleCode, names: readonly string[]): string {
	return new Intl.ListFormat(getLocale(locale).lang, { style: "long", type: "conjunction" }).format(names);
}

/** "Data as of …" with the snapshot time: English as the home page writes it, other locales in their own order, UTC. */
export function formatDataAsOf(locale: LocaleCode, iso: string, common: CommonText): string {
	if (locale === "en") return common("date.dataAsOf", { time: formatUtcTimestamp(iso) });
	const time = new Intl.DateTimeFormat(getLocale(locale).lang, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "UTC",
		numberingSystem: "latn",
	}).format(new Date(iso));
	return common("date.dataAsOf", { time: `${time} UTC` });
}

function marketTitleParams(market: CatalogMarket): Record<string, string> {
	return {
		name: market.entry.name,
		coin: market.entry.coin,
		deployer: market.deployer?.fullName ?? "",
	};
}

/** The page title of a registered market in a locale, as the provider reports it. */
export function marketTitle(market: CatalogMarket, locale: LocaleCode): string {
	return marketsText(locale, market.deployer ? "page.titleHip3" : "page.title", marketTitleParams(market));
}

/** A UTC calendar day: English as the home page writes it, other locales in their own order, Latin digits. */
export function formatDay(locale: LocaleCode, isoDate: string): string {
	if (locale === "en") return formatIsoDate(isoDate);
	return new Intl.DateTimeFormat(getLocale(locale).lang, { dateStyle: "medium", timeZone: "UTC", numberingSystem: "latn" }).format(
		new Date(`${isoDate.slice(0, 10)}T00:00:00Z`),
	);
}

/**
 * A configured amount as it is configured, every digit kept, grouped the locale's way with Latin digits:
 * 1234567890 → "1,234,567,890" in English. Formatted from the decimal string, so no digit is rounded away (the
 * compact "1.2 billion" of the first version dropped them, review of 2026-11-29).
 */
export function formatConfiguredAmount(locale: LocaleCode, amount: string): string {
	if (!/^\d+(?:\.\d+)?$/.test(amount)) throw new Error(`amount ${amount} is not a decimal number`);
	const digits = amount.replace(".", "").replace(/^0+(?=\d)/, "").length;
	if (digits > 21) throw new Error(`amount ${amount} has more digits than a number format keeps`);
	return new Intl.NumberFormat(getLocale(locale).lang, {
		numberingSystem: "latn",
		maximumFractionDigits: 20,
		roundingMode: "trunc",
	}).format(amount as unknown as number);
}

/** A US dollar amount in a locale (`terms.usdAmount`): "US$1" in English, the whole of it isolated left to right. */
function usdAmount(locale: LocaleCode, amount: string): string {
	return marketsText(locale, "terms.usdAmount", { amount: formatConfiguredAmount(locale, amount) });
}

/** The sentence of a registry unit code (src/lib/markets/terms.ts) in a locale. */
export function unitParts(locale: LocaleCode, given: QuoteUnit): TextPart[] {
	const unit = normalizedUnit(given);
	const params: Record<string, string> = {};
	if (unit.currency !== undefined) {
		params.currency = unit.currency;
		// The currency pair as one parameter, so the whole of "USD/KRW" sits in one left-to-right isolate.
		params.pair = `USD/${unit.currency}`;
	}
	if (unit.ratio !== undefined) params.ratio = String(unit.ratio);
	return marketsParts(locale, `unit.${unit.code}`, params);
}

export function settlementParts(locale: LocaleCode, settlement: Settlement): TextPart[] {
	return marketsParts(locale, `settlement.${settlement.code}`);
}

/** A Pre-IPO unit from deployers.ts: the implied-valuation unit, or the per-share quote. */
export function preIpoUnitParts(locale: LocaleCode, terms: PreIpoMarketTerms): TextPart[] | null {
	if (terms.valuationPerPriceUsd !== null) {
		return marketsParts(locale, "terms.preIpoValuation", {
			price: usdAmount(locale, "1"),
			valuation: usdAmount(locale, terms.valuationPerPriceUsd),
		});
	}
	return terms.quotedPerShare ? marketsParts(locale, "terms.perShare") : null;
}

/** A Pre-IPO settlement from deployers.ts, or null when no date is configured (no date is ever written without one). */
export function preIpoSettlementParts(locale: LocaleCode, terms: PreIpoMarketTerms): TextPart[] | null {
	if (!terms.scheduledSettlement) return null;
	return marketsParts(locale, terms.earlySettlementOnNotice ? "terms.preIpoSettlementEarly" : "terms.preIpoSettlement", {
		date: formatDay(locale, terms.scheduledSettlement),
	});
}

function marketName(market: CatalogMarket, locale: LocaleCode): string {
	return market.entry.localNames?.[locale] ?? market.entry.name;
}

function directoryPath(locale: LocaleCode): string {
	return localePath(locale, "/markets/");
}

function categoryPath(locale: LocaleCode, slug: CategorySlug): string {
	return localePath(locale, `/markets/category/${slug}/`);
}

function deployerPath(locale: LocaleCode, dex: string): string {
	return localePath(locale, `/markets/deployers/${dex}/`);
}

export function marketPageView(context: ViewContext, coin: string): MarketPageView {
	const { locale, catalog, common } = context;
	const market = catalog.byCoin.get(coin);
	if (!market?.listing || !market.feeExample) throw new Error(`${coin} has no market page data`);
	const listing = market.listing;
	const params = { ...marketTitleParams(market), name: marketName(market, locale) };
	const blocks = catalog.blocks(coin, locale);
	const deployer = market.deployer;
	const notReviewed = deployer
		? marketsText(locale, "deployer.notReviewed", { deployer: deployer.fullName, brand: BRAND_NAME })
		: null;
	const notShares = blocks.notShares ? marketsText(locale, "whatItIs.notShares") : null;
	const fee = market.feeExample;
	const amount = formatUsd(FEE_EXAMPLE_NOTIONAL_USD, 0);
	// One row per side (taker, maker), one column per item of the fee.
	const items: { labelParts: TextPart[]; cell: (row: (typeof fee.rows)[number]) => string; total?: boolean; factor?: boolean }[] = [
		{ labelParts: marketsParts(locale, "fees.baseRate"), cell: (row) => formatRatePercent(row.baseRate) },
	];
	if (fee.hip3) {
		items.push(
			{
				labelParts: marketsParts(locale, fee.growthMode ? "fees.growthModeOn" : "fees.growthModeOff"),
				cell: (row) => formatFactor(row.growthModeFactor),
				factor: true,
			},
			{
				labelParts:
					fee.deployerFeeScale === null
						? marketsParts(locale, "fees.deployerFactorNone")
						: marketsParts(locale, "fees.deployerFactor", { scale: fee.deployerFeeScale }),
				cell: (row) => formatFactor(row.deployerFactor),
				factor: true,
			},
		);
	}
	items.push(
		{ labelParts: marketsParts(locale, "fees.protocolRate"), cell: (row) => formatRatePercent(row.protocolRate) },
		{ labelParts: marketsParts(locale, "fees.protocolFee"), cell: (row) => formatUsd(row.protocolFee) },
		{
			labelParts: marketsParts(locale, "fees.builderFee", { rate: formatRatePercent(fee.rows[0].builderRate) }),
			cell: (row) => formatUsd(row.builderFee),
		},
		{ labelParts: marketsParts(locale, "fees.total"), cell: (row) => formatUsd(row.totalFee), total: true },
	);
	const feeColumns: FeeColumnView[] = items.map((item) => ({
		labelParts: item.labelParts,
		...(item.total ? { total: true } : {}),
		...(item.factor ? { factor: true } : {}),
	}));
	const feeRows: FeeRowView[] = fee.rows.map((row) => ({
		side: row.side,
		label: marketsText(locale, row.side === "taker" ? "fees.taker" : "fees.maker"),
		cells: items.map((item) => item.cell(row)),
	}));
	const companyContract = blocks.notShares;

	const facts: MarketPageView["facts"] = [{ label: marketsText(locale, "facts.contract"), value: coin, ltr: true }];
	if (deployer) {
		facts.push({ label: marketsText(locale, "facts.deployer"), value: deployer.fullName, note: notReviewed ?? undefined });
	}
	facts.push(
		{ label: marketsText(locale, "facts.category"), value: categoryLabel(locale, market.categorySlug) },
		{
			label: marketsText(locale, "facts.isolatedOnly"),
			value: marketsText(locale, listing.onlyIsolated ? "facts.yes" : "facts.no"),
		},
		{ label: marketsText(locale, "facts.szDecimals"), value: String(listing.szDecimals), ltr: true },
		{ label: marketsText(locale, "facts.volume"), value: formatUsd(listing.dayNtlVlm, 0), ltr: true },
	);

	const links: LinkView[] = [];
	if (context.isGenerated("markets", locale)) links.push({ label: marketsText(locale, "links.directory"), href: directoryPath(locale) });
	if (market.categorySlug && context.isGenerated(`markets/category/${market.categorySlug}`, locale)) {
		links.push({
			label: marketsText(locale, "links.category", { category: categoryLabel(locale, market.categorySlug) }),
			href: categoryPath(locale, market.categorySlug),
		});
	}
	if (deployer && context.isGenerated(`markets/deployers/${deployer.dex}`, locale)) {
		links.push({ label: marketsText(locale, "links.deployer"), href: deployerPath(locale, deployer.dex) });
	}
	if (deployer?.docsUrl) {
		links.push({ label: marketsText(locale, "links.deployerDocs"), href: deployer.docsUrl, external: true });
	}

	const path = localePath(locale, `/${market.key}/`);
	const title = marketsText(locale, deployer ? "page.titleHip3" : "page.title", params);
	const description = marketsText(locale, deployer ? "page.descriptionHip3" : "page.description", { ...params, amount });
	const breadcrumbs: Crumb[] = [
		{ name: marketsText(locale, "breadcrumb.markets"), path: context.isGenerated("markets", locale) ? directoryPath(locale) : null },
	];
	if (market.categorySlug && context.isGenerated(`markets/category/${market.categorySlug}`, locale)) {
		breadcrumbs.push({ name: categoryLabel(locale, market.categorySlug), path: categoryPath(locale, market.categorySlug) });
	}
	breadcrumbs.push({ name: title, path });

	return {
		locale,
		key: market.key,
		path,
		coin,
		name: params.name,
		referent: market.entry.referent,
		deployer,
		marketClass: market.marketClass as MarketClass,
		title,
		titleParts: marketsParts(locale, deployer ? "page.titleHip3" : "page.title", params),
		description,
		blocks,
		answers: catalog.answers(coin, locale, blocks),
		overviewParts: marketsParts(locale, deployer ? "overview.hip3" : "overview.mainDex", params),
		notReviewed,
		overviewNotShares: blocks.notShares ? marketsText(locale, "overview.notShares") : null,
		overviewNotIpo: blocks.notIpo ? marketsText(locale, "whatItIs.notIpo") : null,
		whatItIs: {
			referencesParts: marketsParts(locale, "whatItIs.references", { coin, referent: market.entry.referent }),
			position: marketsText(locale, "whatItIs.position"),
			notShares,
			notIpo: blocks.notIpo ? marketsText(locale, "whatItIs.notIpo") : null,
		},
		facts,
		factsNotShares: companyContract ? marketsText(locale, "whatItIs.notShares") : null,
		factsNotIpo: blocks.notIpo ? marketsText(locale, "whatItIs.notIpo") : null,
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, common),
		howItWorks: {
			unit: market.preIpoTerms
				? preIpoUnitParts(locale, market.preIpoTerms)
				: market.entry.unit
					? unitParts(locale, market.entry.unit)
					: null,
			settlement: market.preIpoTerms
				? preIpoSettlementParts(locale, market.preIpoTerms)
				: market.entry.settlement
					? settlementParts(locale, market.entry.settlement)
					: null,
			sourceUrls: [
				...new Set([market.entry.sourceUrl, ...(market.entry.termsSourceUrls ?? []), ...(market.preIpoTerms?.sourceUrls ?? [])]),
			].filter((url) => url.startsWith("https://")),
			sourceLabel: deployer ? marketsText(locale, "howItWorks.source") : null,
			closed: blocks.closedPricing ? marketsText(locale, "howItWorks.closed") : null,
		},
		fees: blocks.fees
			? {
					titleParts: marketsParts(locale, "fees.title", { amount }),
					introParts: marketsParts(locale, "fees.intro", { amount }),
					hip3Note: fee.hip3 ? marketsText(locale, "fees.hip3") : null,
					sideLabel: marketsText(locale, "fees.side"),
					columns: feeColumns,
					rows: feeRows,
					twapParts: marketsParts(locale, "fees.twap", { taker: formatUsd(fee.twap.protocolFee) }),
				}
			: null,
		qa: blocks.qa ? (catalog.qaItems(coin, locale) ?? []) : [],
		links,
		terminalUrl: terminalTradeUrl(coin, `market_${coinSlot(coin)}`, { locale, pageType: "markets" }),
		ctaLabelParts: marketsParts(locale, "cta.trade", { coin }),
		risk: common("risk.sentence"),
		breadcrumbs,
		jsonLd: [
			webPage({ name: title, description, path, locale }),
			breadcrumbList(breadcrumbs.filter((crumb): crumb is { name: string; path: string } => crumb.path !== null)),
		],
	};
}

export interface MarketRowView {
	coin: string;
	name: string;
	deployer: string | null;
	/** R1 on the row itself: the deployer's full name sits next to it. */
	notReviewed: string | null;
	/** R2 on a stock or Pre-IPO row. */
	notShares: string | null;
	notIpo: string | null;
	/** R3 on a Pre-IPO row: the unit and the scheduled settlement deployers.ts configures. */
	unitParts: TextPart[] | null;
	settlementParts: TextPart[] | null;
	href: string;
	ownPage: boolean;
	isolatedOnly: boolean;
}

export interface MarketGroupView {
	id: string;
	title: string;
	/** R1 statement for a group of HIP-3 markets; null for the core perpetuals. */
	notReviewed: string | null;
	rows: MarketRowView[];
}

function byVolume(a: ListedMarket, b: ListedMarket): number {
	const difference = BigInt(b.dayNtlVlm) - BigInt(a.dayNtlVlm);
	if (difference !== 0n) return difference > 0n ? 1 : -1;
	return a.coin < b.coin ? -1 : 1;
}

function rowOf(context: ViewContext, market: ListedMarket): MarketRowView {
	const { locale } = context;
	const ownPage = market.key !== null && context.isGenerated(market.key, locale);
	const company = market.marketClass === "stocks" || market.marketClass === "preipo";
	const terms = market.preIpoTerms;
	return {
		coin: market.coin,
		name: market.name,
		deployer: market.deployer?.fullName ?? null,
		notReviewed: market.deployer ? marketsText(locale, "directory.rowNotReviewed", { brand: BRAND_NAME }) : null,
		notShares: company ? marketsText(locale, "directory.rowNotShares") : null,
		notIpo: market.marketClass === "preipo" ? marketsText(locale, "directory.rowNotIpo") : null,
		unitParts: terms ? preIpoUnitParts(locale, terms) : null,
		settlementParts: terms?.scheduledSettlement
			? marketsParts(locale, "directory.rowSettlement", { date: formatDay(locale, terms.scheduledSettlement) })
			: null,
		href: ownPage
			? localePath(context.locale, `/${market.key}/`)
			: terminalTradeUrl(market.coin, `directory_${coinSlot(market.coin)}`, { locale: context.locale, pageType: "markets" }),
		ownPage,
		isolatedOnly: market.onlyIsolated,
	};
}

function notReviewedFor(locale: LocaleCode, deployers: readonly string[]): string | null {
	if (deployers.length === 0) return null;
	return marketsText(locale, "deployer.notReviewedMany", { deployers: listFormat(locale, deployers), brand: BRAND_NAME });
}

/** Groups by deployer: the core perpetuals first, then each HIP-3 deployer in snapshot order. */
function groupsByDeployer(context: ViewContext, markets: readonly ListedMarket[], idPrefix: string): MarketGroupView[] {
	const { locale } = context;
	const dexes = [...new Set(markets.map((market) => market.dex))];
	return dexes.map((dex) => {
		const inDex = markets.filter((market) => market.dex === dex).sort(byVolume);
		const fullName = inDex[0]?.deployer?.fullName ?? null;
		return {
			id: `${idPrefix}-${dex === MAIN_DEX ? "core" : dex}`,
			title: fullName ?? marketsText(locale, "directory.coreMarkets"),
			notReviewed: fullName ? notReviewedFor(locale, [fullName]) : null,
			rows: inDex.map((market) => rowOf(context, market)),
		};
	});
}

export interface CategoryCardView {
	slug: CategorySlug;
	label: string;
	countParts: TextPart[];
	href: string | null;
	deployers: string[];
	notReviewed: string | null;
}

export interface CategorySectionView {
	id: string;
	title: string;
	intro: string | null;
	href: string | null;
	groups: MarketGroupView[];
}

export interface DirectoryView {
	locale: LocaleCode;
	path: string;
	title: string;
	description: string;
	introParts: TextPart[];
	dataAsOf: string;
	cards: CategoryCardView[];
	sections: CategorySectionView[];
	comparisonHref: string | null;
	risk: string;
	breadcrumbs: Crumb[];
	jsonLd: unknown[];
}

function deployerNames(markets: readonly ListedMarket[]): string[] {
	return [...new Set(markets.flatMap((market) => (market.deployer ? [market.deployer.fullName] : [])))];
}

export function directoryView(context: ViewContext): DirectoryView {
	const { locale, catalog } = context;
	const path = directoryPath(locale);
	const title = marketsText(locale, "directory.title");
	const description = marketsText(locale, "directory.description");
	const cards: CategoryCardView[] = [];
	const sections: CategorySectionView[] = [];
	for (const slug of CATEGORY_SLUGS) {
		const markets = catalog.listed.filter((market) => market.categorySlug === slug);
		if (markets.length === 0) continue;
		const href = context.isGenerated(`markets/category/${slug}`, locale) ? categoryPath(locale, slug) : null;
		const deployers = deployerNames(markets);
		cards.push({
			slug,
			label: categoryLabel(locale, slug),
			countParts: marketsParts(locale, "directory.categoryCount", { count: String(markets.length) }),
			href,
			deployers,
			notReviewed: notReviewedFor(locale, deployers),
		});
		sections.push({ id: `category-${slug}`, title: categoryLabel(locale, slug), intro: null, href, groups: groupsByDeployer(context, markets, slug) });
	}
	const others = catalog.listed.filter((market) => market.categorySlug === null);
	if (others.length > 0) {
		sections.push({
			id: "category-other",
			title: marketsText(locale, "directory.otherHip3"),
			intro: marketsText(locale, "directory.otherHip3Intro"),
			href: null,
			groups: groupsByDeployer(context, others, "other"),
		});
	}
	const breadcrumbs: Crumb[] = [{ name: marketsText(locale, "breadcrumb.markets"), path }];
	const items = cards.flatMap((card) => (card.href ? [{ name: card.label, path: card.href }] : []));
	return {
		locale,
		path,
		title,
		description,
		introParts: marketsParts(locale, "directory.intro", { count: String(catalog.listed.length) }),
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, context.common),
		cards,
		sections,
		comparisonHref: context.isGenerated("markets/deployers", locale) ? localePath(locale, "/markets/deployers/") : null,
		risk: context.common("risk.sentence"),
		breadcrumbs,
		jsonLd: [collectionPage({ name: title, description, path, locale }), itemList(items), breadcrumbList([{ name: title, path }])],
	};
}

export interface ListingPageView {
	locale: LocaleCode;
	path: string;
	title: string;
	description: string;
	introParts: TextPart[];
	notReviewed: string | null;
	dataAsOf: string;
	groups: MarketGroupView[];
	docs: LinkView | null;
	risk: string;
	breadcrumbs: Crumb[];
	jsonLd: unknown[];
}

function listingJsonLd(view: Omit<ListingPageView, "jsonLd">): unknown[] {
	const items = view.groups.flatMap((group) => group.rows.filter((row) => row.ownPage).map((row) => ({ name: row.name, path: row.href })));
	return [
		collectionPage({ name: view.title, description: view.description, path: view.path, locale: view.locale }),
		itemList(items),
		breadcrumbList(view.breadcrumbs.filter((crumb): crumb is { name: string; path: string } => crumb.path !== null)),
	];
}

export function categoryPageView(context: ViewContext, slug: CategorySlug): ListingPageView {
	const { locale, catalog } = context;
	const markets = catalog.listed.filter((market) => market.categorySlug === slug);
	const category = categoryLabel(locale, slug);
	const path = categoryPath(locale, slug);
	const title = marketsText(locale, "categoryPage.title", { category });
	const view = {
		locale,
		path,
		title,
		description: marketsText(locale, "categoryPage.description", { category }),
		introParts: marketsParts(locale, "categoryPage.intro", { count: String(markets.length) }),
		notReviewed: notReviewedFor(locale, deployerNames(markets)),
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, context.common),
		groups: groupsByDeployer(context, markets, slug),
		docs: null,
		risk: context.common("risk.sentence"),
		breadcrumbs: [
			{ name: marketsText(locale, "breadcrumb.markets"), path: context.isGenerated("markets", locale) ? directoryPath(locale) : null },
			{ name: title, path },
		],
	};
	return { ...view, jsonLd: listingJsonLd(view) };
}

export function deployerPageView(context: ViewContext, dex: string): ListingPageView {
	const { locale, catalog } = context;
	const stats = catalog.deployers.find((entry) => entry.dex === dex);
	if (!stats) throw new Error(`deployer ${dex} is not in the snapshot`);
	const markets = catalog.listed.filter((market) => market.dex === dex);
	const path = deployerPath(locale, dex);
	const title = marketsText(locale, "deployerPage.title", { deployer: stats.fullName });
	const view = {
		locale,
		path,
		title,
		description: marketsText(locale, "deployerPage.description", { deployer: stats.fullName }),
		introParts: marketsParts(locale, "deployerPage.intro", { deployer: stats.fullName, count: String(stats.markets) }),
		notReviewed: notReviewedFor(locale, [stats.fullName]),
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, context.common),
		groups: groupsByDeployer(context, markets, "deployer"),
		docs: stats.docsUrl
			? { label: marketsText(locale, "links.deployerDocs"), href: stats.docsUrl, external: true }
			: null,
		risk: context.common("risk.sentence"),
		breadcrumbs: [
			{ name: marketsText(locale, "breadcrumb.markets"), path: context.isGenerated("markets", locale) ? directoryPath(locale) : null },
			{
				name: marketsText(locale, "comparison.title"),
				path: context.isGenerated("markets/deployers", locale) ? localePath(locale, "/markets/deployers/") : null,
			},
			{ name: title, path },
		],
	};
	return { ...view, jsonLd: listingJsonLd(view) };
}

export interface ComparisonRowView {
	dex: string;
	deployer: string;
	href: string | null;
	markets: string;
	isolatedOnly: TextPart[];
	feeScales: TextPart[][];
	growthMode: TextPart[];
}

export interface ComparisonView {
	locale: LocaleCode;
	path: string;
	title: string;
	description: string;
	intro: string;
	notReviewed: string | null;
	dataAsOf: string;
	rows: ComparisonRowView[];
	breadcrumbs: Crumb[];
	jsonLd: unknown[];
}

/** `count` of `total` as a percentage with one decimal, rounded half up: 95 of 125 → "76.0%". */
export function sharePercent(count: number, total: number): string {
	if (total === 0) return "0.0%";
	return `${new Big(count).times(100).div(total).round(1, Big.roundHalfUp).toFixed(1)}%`;
}

export function comparisonView(context: ViewContext): ComparisonView {
	const { locale, catalog } = context;
	const path = localePath(locale, "/markets/deployers/");
	const title = marketsText(locale, "comparison.title");
	const description = marketsText(locale, "comparison.description");
	const share = (count: number, total: number) =>
		marketsParts(locale, "comparison.share", { count: String(count), total: String(total), percent: sharePercent(count, total) });
	const rows = catalog.deployers.map((stats) => ({
		dex: stats.dex,
		deployer: stats.fullName,
		href: context.isGenerated(`markets/deployers/${stats.dex}`, locale) ? deployerPath(locale, stats.dex) : null,
		markets: String(stats.markets),
		isolatedOnly: share(stats.onlyIsolated, stats.markets),
		feeScales: stats.feeScales.map((scale) =>
			marketsParts(locale, "comparison.scaleCount", {
				scale: scale.scale ?? marketsText(locale, "comparison.noScale"),
				factor: formatFactor(scale.multiplier),
				count: String(scale.count),
			}),
		),
		growthMode: share(stats.growthModeOn, stats.markets),
	}));
	const breadcrumbs: Crumb[] = [
		{ name: marketsText(locale, "breadcrumb.markets"), path: context.isGenerated("markets", locale) ? directoryPath(locale) : null },
		{ name: title, path },
	];
	return {
		locale,
		path,
		title,
		description,
		intro: marketsText(locale, "comparison.intro"),
		notReviewed: notReviewedFor(
			locale,
			catalog.deployers.map((stats) => stats.fullName),
		),
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, context.common),
		rows,
		breadcrumbs,
		jsonLd: [
			collectionPage({ name: title, description, path, locale }),
			itemList(rows.flatMap((row) => (row.href ? [{ name: row.deployer, path: row.href }] : []))),
			breadcrumbList(breadcrumbs.filter((crumb): crumb is { name: string; path: string } => crumb.path !== null)),
		],
	};
}

/** One contract a migration notice names, with the statements its class requires (R1, R2). */
export interface NoticeContractView {
	role: "old" | "new";
	coin: string;
	label: string;
	/** The new contract's link to its page; the old contract has none. */
	link: { href: string; parts: TextPart[] } | null;
	deployerLabel: string;
	/** The deployer's full name; notReviewed names it too and is what the page shows. */
	deployer: string | null;
	notReviewed: string | null;
	notShares: string | null;
	notIpo: string | null;
}

export interface NoticeView {
	locale: LocaleCode;
	path: string;
	/** The old contract's coin. */
	coin: string;
	title: string;
	textParts: TextPart[];
	/** The new contract (its link first, after "The market page of the new contract:"), then the old one, each with its deployer's statement and its class's statements. */
	contracts: NoticeContractView[];
}

export function noticeView(context: ViewContext, oldKey: string, targetKey: string): NoticeView {
	const { locale, catalog } = context;
	const old = catalog.byKey.get(oldKey);
	const target = catalog.byKey.get(targetKey);
	if (!old || !target) throw new Error(`notice ${oldKey} → ${targetKey}: both contracts must be registered`);
	const migration = catalog.migrationOf(old.entry.coin);
	if (!migration) throw new Error(`notice ${oldKey}: ${old.entry.coin} has no migration`);
	const params = { oldCoin: old.entry.coin, newCoin: target.entry.coin, date: formatDay(locale, migration.on) };
	// The old contract has usually left the snapshot: its class comes from the category the migration records.
	const oldClass = old.marketClass ?? marketClassOf(dexOfCoin(old.entry.coin), migration.fromCategory ?? null);
	// The old contract's deployer may have left the snapshot with it: its name then comes from the static deployer
	// table (catalog.historicDeployer), so the old side still names it with the not-reviewed statement (R1).
	const oldDeployer = catalog.historicDeployer(old.entry.coin);
	const contract = (market: CatalogMarket, role: "old" | "new", marketClass: MarketClass | null): NoticeContractView => {
		const company = marketClass === "stocks" || marketClass === "preipo";
		const deployer = role === "old" ? oldDeployer : market.deployer;
		return {
			role,
			coin: market.entry.coin,
			label: marketsText(locale, "facts.contract"),
			link:
				role === "new"
					? { href: localePath(locale, `/${market.key}/`), parts: marketsParts(locale, "notice.link", { name: marketName(market, locale), coin: market.entry.coin }) }
					: null,
			deployerLabel: marketsText(locale, "facts.deployer"),
			deployer: deployer?.fullName ?? null,
			notReviewed: deployer ? marketsText(locale, "deployer.notReviewed", { deployer: deployer.fullName, brand: BRAND_NAME }) : null,
			notShares: company ? marketsText(locale, "directory.rowNotShares") : null,
			notIpo: marketClass === "preipo" ? marketsText(locale, "directory.rowNotIpo") : null,
		};
	};
	return {
		locale,
		path: localePath(locale, `/${old.key}/`),
		coin: old.entry.coin,
		title: marketsText(locale, "notice.title"),
		textParts: oldDeployer
			? marketsParts(locale, "notice.text", { ...params, deployer: oldDeployer.fullName })
			: marketsParts(locale, "notice.textCore", params),
		contracts: [contract(target, "new", target.marketClass), contract(old, "old", oldClass)],
	};
}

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
	type MarketQaItem,
} from "./catalog.ts";
import { categoryLabel, marketsParts, marketsText, type TextPart } from "./dictionary.ts";
import type { MarketClass } from "./intents.ts";
import { FEE_EXAMPLE_NOTIONAL_USD, formatFactor, formatRatePercent, formatUsd } from "./fee-example.ts";
import { MAIN_DEX } from "./rules.ts";
import { breadcrumbList, collectionPage, itemList, webPage } from "./structured-data.ts";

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

export interface FeeRowView {
	label: string;
	taker: string;
	maker: string;
	total?: boolean;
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
	whatItIs: { referencesParts: TextPart[]; position: string; notShares: string | null; notIpo: string | null };
	facts: { label: string; value: string; ltr?: boolean; note?: string }[];
	dataAsOf: string;
	howItWorks: {
		unit: string | null;
		settlement: string | null;
		sourceUrls: string[];
		sourceLabel: string | null;
		closed: string | null;
	};
	fees: {
		title: string;
		intro: string;
		hip3Note: string | null;
		rows: FeeRowView[];
		twap: string;
	} | null;
	qa: readonly MarketQaItem[];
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
	const [taker, maker] = fee.rows;
	const amount = formatUsd(FEE_EXAMPLE_NOTIONAL_USD, 0);
	const feeRows: FeeRowView[] = [
		{ label: marketsText(locale, "fees.baseRate"), taker: formatRatePercent(taker.baseRate), maker: formatRatePercent(maker.baseRate) },
	];
	if (fee.hip3) {
		feeRows.push({
			label: marketsText(locale, fee.growthMode ? "fees.growthModeOn" : "fees.growthModeOff"),
			taker: formatFactor(taker.growthModeFactor),
			maker: formatFactor(maker.growthModeFactor),
		});
		feeRows.push({
			label:
				fee.deployerFeeScale === null
					? marketsText(locale, "fees.deployerFactorNone")
					: marketsText(locale, "fees.deployerFactor", { scale: fee.deployerFeeScale }),
			taker: formatFactor(taker.deployerFactor),
			maker: formatFactor(maker.deployerFactor),
		});
	}
	feeRows.push(
		{ label: marketsText(locale, "fees.protocolRate"), taker: formatRatePercent(taker.protocolRate), maker: formatRatePercent(maker.protocolRate) },
		{ label: marketsText(locale, "fees.protocolFee"), taker: formatUsd(taker.protocolFee), maker: formatUsd(maker.protocolFee) },
		{
			label: marketsText(locale, "fees.builderFee", { rate: formatRatePercent(taker.builderRate) }),
			taker: formatUsd(taker.builderFee),
			maker: formatUsd(maker.builderFee),
		},
		{ label: marketsText(locale, "fees.total"), taker: formatUsd(taker.totalFee), maker: formatUsd(maker.totalFee), total: true },
	);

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
		whatItIs: {
			referencesParts: marketsParts(locale, "whatItIs.references", { coin, referent: market.entry.referent }),
			position: marketsText(locale, "whatItIs.position"),
			notShares,
			notIpo: blocks.notIpo ? marketsText(locale, "whatItIs.notIpo") : null,
		},
		facts,
		dataAsOf: formatDataAsOf(locale, catalog.fetchedAt, common),
		howItWorks: {
			unit: market.entry.unit ?? null,
			settlement: market.entry.settlement ?? null,
			sourceUrls: [...new Set([market.entry.sourceUrl, ...(market.entry.termsSourceUrls ?? [])])].filter((url) =>
				url.startsWith("https://"),
			),
			sourceLabel: deployer ? marketsText(locale, "howItWorks.source") : null,
			closed: blocks.closedPricing ? marketsText(locale, "howItWorks.closed") : null,
		},
		fees: blocks.fees
			? {
					title: marketsText(locale, "fees.title", { amount }),
					intro: marketsText(locale, "fees.intro", { amount }),
					hip3Note: fee.hip3 ? marketsText(locale, "fees.hip3") : null,
					rows: feeRows,
					twap: marketsText(locale, "fees.twap", { taker: formatUsd(taker.twapTotalFee), maker: formatUsd(maker.twapTotalFee) }),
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
	const ownPage = market.key !== null && context.isGenerated(market.key, context.locale);
	return {
		coin: market.coin,
		name: market.name,
		deployer: market.deployer?.fullName ?? null,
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
	count: string;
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
	intro: string;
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
			count: marketsText(locale, "directory.categoryCount", { count: String(markets.length) }),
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
		intro: marketsText(locale, "directory.intro", { count: String(catalog.listed.length) }),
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
	intro: string;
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
		intro: marketsText(locale, "categoryPage.intro", { count: String(markets.length) }),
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
		intro: marketsText(locale, "deployerPage.intro", { deployer: stats.fullName, count: String(stats.markets) }),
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
	isolatedOnly: string;
	feeScales: string[];
	growthMode: string;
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
		marketsText(locale, "comparison.share", { count: String(count), total: String(total), percent: sharePercent(count, total) });
	const rows = catalog.deployers.map((stats) => ({
		dex: stats.dex,
		deployer: stats.fullName,
		href: context.isGenerated(`markets/deployers/${stats.dex}`, locale) ? deployerPath(locale, stats.dex) : null,
		markets: String(stats.markets),
		isolatedOnly: share(stats.onlyIsolated, stats.markets),
		feeScales: stats.feeScales.map((scale) =>
			marketsText(locale, "comparison.scaleCount", {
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

export interface NoticeView {
	locale: LocaleCode;
	path: string;
	title: string;
	textParts: TextPart[];
	target: { href: string; parts: TextPart[] };
}

export function noticeView(context: ViewContext, oldKey: string, targetKey: string): NoticeView {
	const { locale, catalog } = context;
	const old = catalog.byKey.get(oldKey);
	const target = catalog.byKey.get(targetKey);
	if (!old || !target) throw new Error(`notice ${oldKey} → ${targetKey}: both contracts must be registered`);
	const migration = catalog.migrationOf(old.entry.coin);
	return {
		locale,
		path: localePath(locale, `/${old.key}/`),
		title: marketsText(locale, "notice.title"),
		textParts: marketsParts(locale, "notice.text", {
			oldCoin: old.entry.coin,
			newCoin: target.entry.coin,
			date: migration ? formatIsoDate(migration.on) : "",
		}),
		target: {
			href: localePath(locale, `/${target.key}/`),
			parts: marketsParts(locale, "notice.link", { name: marketName(target, locale), coin: target.entry.coin }),
		},
	};
}

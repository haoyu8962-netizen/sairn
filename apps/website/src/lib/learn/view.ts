// What the article, term and directory templates render, computed outside the components: the transformed body,
// dates, breadcrumbs, related links and term links that only point to pages generated in the page's language, the
// editorial policy link, and the link into the terminal (contract §12, through terminalUrl).

import { RISK_PATH } from "../../config/copy.ts";
import { getLocale, localePath, type LocaleCode } from "../../i18n/locales.ts";
import type { Publication, ResolvedPage } from "../publication/types.ts";
import { fixturesEnabled } from "../publication/source.ts";
import { terminalUrl } from "../terminal-links.ts";
import { formatValue } from "../values/format.ts";
import { getValueDefinition, NUMERIC_KINDS, readValue, type ValueSource } from "../values/registry.ts";
import { GLOSSARY_CATALOG_KEY, LEARN_CATALOG_KEY } from "./catalog.ts";
import { formatDay, formatList } from "./dates.ts";
import { escapeHtml, type TokenOutput, transformHtml } from "./markdown.ts";
import { EDITORIAL_POLICY_SLUG, FIXTURE_EDITORIAL_POLICY_SLUG, formatText, type ContentDocument } from "./pages.ts";
import type { GlossaryPointerData } from "./schema.ts";
import { linkFirstMentions, type TermTarget } from "./terms.ts";
import { commonText, learnText } from "./ui.ts";

export interface Rendered extends ContentDocument {
	html: string;
}

export interface Pointer {
	id: string;
	data: GlossaryPointerData;
}

export interface ViewContext {
	publication: Publication;
	/** `<key>|<locale>` → document */
	documents: ReadonlyMap<string, Rendered>;
	pointers: readonly Pointer[];
	values: ValueSource;
}

export interface Link {
	title: string;
	href: string;
}

export interface DateView {
	datetime: string;
	label: string;
}

export interface TradeView {
	heading: string;
	button: string;
	href: string;
	risk: string;
	riskLink: Link;
}

export interface PageView {
	key: string;
	locale: LocaleCode;
	lang: string;
	path: string;
	title: string;
	description: string;
	breadcrumbs: { label: string; crumbs: { name: string; path: string | null }[] };
	published: DateView | null;
	updated: DateView | null;
	leadHtml: string;
	restHtml: string;
	keyPoints: string[];
	aliases: string | null;
	aliasNames: string[];
	related: Link[];
	trade: TradeView;
	editorialPolicyPath: string | null;
	labels: { keyPoints: string; related: string };
}

function tokenOutput(locale: string, values: ValueSource): (id: string) => TokenOutput {
	return (id) => {
		const text = formatValue(id, readValue(id, values), locale);
		const html = NUMERIC_KINDS.includes(getValueDefinition(id).kind)
			? `<bdi dir="ltr">${escapeHtml(text)}</bdi>`
			: escapeHtml(text);
		return { text, html };
	};
}

function documentOf(context: ViewContext, key: string, locale: string): Rendered {
	const document = context.documents.get(`${key}|${locale}`);
	if (!document) throw new Error(`no ${locale} file for ${key}`);
	return document;
}

export function editorialPolicyPath(publication: Publication, locale: string): string | null {
	const slug = fixturesEnabled() ? FIXTURE_EDITORIAL_POLICY_SLUG : EDITORIAL_POLICY_SLUG;
	const key = `learn/${slug}`;
	return publication.isGenerated(key, locale) ? localePath(locale, `/${key}/`) : null;
}

/**
 * Whether a pointer's section is there in this language: the target article is generated and its file in this
 * language has the anchor. pages.ts checks the anchor against the English file only; a translation still generated
 * while it is stale (translatedFrom below the English revision, §4.4) may not have a section the English file added.
 */
export function pointerReachable(context: ViewContext, pointer: Pointer, locale: string): boolean {
	if (!context.publication.isGenerated(pointer.data.target, locale)) return false;
	return context.documents.get(`${pointer.data.target}|${locale}`)?.analysis.anchors.includes(pointer.data.anchor) ?? false;
}

/** Term pages and pointers generated in this language, except the page's own term or article. */
export function termTargets(context: ViewContext, locale: string, currentKey: string): TermTarget[] {
	const targets: TermTarget[] = [];
	for (const document of context.documents.values()) {
		if (document.type !== "glossary" || document.locale !== locale || document.key === currentKey) continue;
		if (!context.publication.isGenerated(document.key, locale)) continue;
		const aliases = "aliases" in document.data ? document.data.aliases : [];
		targets.push({
			names: [document.data.title, ...aliases].map((name) => formatText(name, locale, context.values)),
			href: localePath(locale, `/${document.key}/`),
		});
	}
	for (const pointer of context.pointers) {
		const names = pointer.data.names[locale as LocaleCode];
		if (!names || pointer.data.target === currentKey || !pointerReachable(context, pointer, locale)) continue;
		targets.push({ names, href: `${localePath(locale, `/${pointer.data.target}/`)}#${pointer.data.anchor}` });
	}
	return targets;
}

function dateView(time: string | null, locale: string, key: "date.published" | "date.updated"): DateView | null {
	if (time === null) return null;
	return { datetime: time, label: commonText(locale, key, { date: formatDay(time, locale) }) };
}

function homePath(publication: Publication, locale: string): string | null {
	return publication.isGenerated("home", locale) ? localePath(locale, "/") : null;
}

export function pageView(page: ResolvedPage, context: ViewContext): PageView {
	const { publication, values } = context;
	const document = documentOf(context, page.key, page.locale);
	const locale = page.locale;
	const type = document.type;
	const catalogKey = type === "learn" ? LEARN_CATALOG_KEY : GLOSSARY_CATALOG_KEY;
	const catalogTitle = learnText(locale, type === "learn" ? "catalog.learn.title" : "catalog.glossary.title");
	const body = transformHtml(document.html, tokenOutput(locale, values));
	const terms = termTargets(context, locale, page.key);
	const linked = linkFirstMentions(`<p>${body.lead}</p>${body.rest}`, terms, locale);
	const lead = /^<p>([\s\S]*?)<\/p>/.exec(linked) as RegExpExecArray;
	const aliases = "aliases" in document.data ? document.data.aliases.map((alias) => formatText(alias, locale, values)) : [];
	const title = formatText(document.data.title, locale, values);
	const pageType = type === "learn" ? "learn" : "glossary";
	return {
		key: page.key,
		locale,
		lang: getLocale(locale).lang,
		path: page.path,
		title,
		description: formatText(document.data.description, locale, values),
		breadcrumbs: {
			label: learnText(locale, "nav.breadcrumb"),
			crumbs: [
				{ name: learnText(locale, "nav.home"), path: homePath(publication, locale) },
				{
					name: catalogTitle,
					path: publication.isGenerated(catalogKey, locale) ? localePath(locale, `/${catalogKey}/`) : null,
				},
				{ name: title, path: page.path },
			],
		},
		published: dateView(page.publishedAt, locale, "date.published"),
		updated: dateView(page.modifiedAt, locale, "date.updated"),
		leadHtml: lead[1] as string,
		restHtml: linked.slice(lead[0].length),
		keyPoints: (document.data.keyPoints ?? []).map((point) => formatText(point, locale, values)),
		aliases: aliases.length === 0 ? null : learnText(locale, "term.aliases", { aliases: formatList(aliases, locale) }),
		aliasNames: aliases,
		related: document.data.related
			.filter((key) => publication.isGenerated(key, locale))
			.map((key) => ({ title: publication.get(key, locale)?.title ?? key, href: localePath(locale, `/${key}/`) })),
		trade: tradeView(locale, pageType, type === "learn" ? "learn_article" : "glossary_term"),
		editorialPolicyPath: editorialPolicyPath(publication, locale),
		labels: { keyPoints: learnText(locale, "article.keyPoints"), related: learnText(locale, "article.related") },
	};
}

/** The glossary directory of this language for DefinedTerm.inDefinedTermSet, or null when it is not generated. */
export function termSetOf(publication: Publication, locale: LocaleCode): { name: string; path: string } | null {
	if (!publication.isGenerated(GLOSSARY_CATALOG_KEY, locale)) return null;
	return { name: learnText(locale, "catalog.glossary.title"), path: localePath(locale, `/${GLOSSARY_CATALOG_KEY}/`) };
}

export function tradeView(locale: LocaleCode, pageType: "learn" | "glossary", slot: string): TradeView {
	return {
		heading: learnText(locale, "trade.heading"),
		button: learnText(locale, "trade.button"),
		href: terminalUrl("/", slot, { locale, pageType }),
		risk: commonText(locale, "risk.sentence"),
		riskLink: { title: learnText(locale, "trade.riskLink"), href: RISK_PATH },
	};
}

export interface CatalogItem {
	name: string;
	description: string;
	path: string;
	hash?: string;
}

export interface CatalogView {
	key: string;
	locale: LocaleCode;
	lang: string;
	path: string;
	title: string;
	description: string;
	items: CatalogItem[];
	breadcrumbs: { label: string; crumbs: { name: string; path: string | null }[] };
}

function byPublishedThenTitle(publication: Publication, locale: string) {
	return (a: CatalogItem & { key: string }, b: CatalogItem & { key: string }) => {
		const first = publication.get(a.key, locale)?.publishedAt ?? "";
		const second = publication.get(b.key, locale)?.publishedAt ?? "";
		return second.localeCompare(first) || a.name.localeCompare(b.name);
	};
}

export function catalogView(page: ResolvedPage, context: ViewContext): CatalogView {
	const { publication, values } = context;
	const locale = page.locale;
	const isLearn = page.key === LEARN_CATALOG_KEY;
	const type = isLearn ? "learn" : "glossary";
	const documents = [...context.documents.values()].filter(
		(document) => document.type === type && document.locale === locale && publication.isGenerated(document.key, locale),
	);
	const entries = documents.map((document) => ({
		key: document.key,
		name: formatText(document.data.title, locale, values),
		description: formatText(document.data.description, locale, values),
		path: localePath(locale, `/${document.key}/`),
	}));
	let items: CatalogItem[];
	if (isLearn) {
		items = entries.sort(byPublishedThenTitle(publication, locale)).map(({ key: _key, ...item }) => item);
	} else {
		const pointerItems: CatalogItem[] = context.pointers.flatMap((pointer) => {
			const names = pointer.data.names[locale];
			if (!names || !pointerReachable(context, pointer, locale)) return [];
			const article = publication.get(pointer.data.target, locale)?.title ?? pointer.data.target;
			return [
				{
					name: names[0] as string,
					description: learnText(locale, "catalog.glossary.inArticle", { article }),
					path: localePath(locale, `/${pointer.data.target}/`),
					hash: pointer.data.anchor,
				},
			];
		});
		const collator = new Intl.Collator(getLocale(locale).lang);
		items = [...entries.map(({ key: _key, ...item }) => item), ...pointerItems].sort((a, b) => collator.compare(a.name, b.name));
	}
	const title = learnText(locale, isLearn ? "catalog.learn.title" : "catalog.glossary.title");
	return {
		key: page.key,
		locale,
		lang: getLocale(locale).lang,
		path: page.path,
		title,
		description: learnText(locale, isLearn ? "catalog.learn.description" : "catalog.glossary.description"),
		items,
		breadcrumbs: {
			label: learnText(locale, "nav.breadcrumb"),
			crumbs: [
				{ name: learnText(locale, "nav.home"), path: homePath(publication, locale) },
				{ name: title, path: page.path },
			],
		},
	};
}

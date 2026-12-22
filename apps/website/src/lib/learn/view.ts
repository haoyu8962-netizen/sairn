// What the article, term and directory templates render, computed outside the components: the transformed body (its
// images sized, images.ts; its Chinese headings with their line breaks, title.ts), key points cut at their bold runs
// (key-points.ts), dates, breadcrumbs, related links and term links that only point to pages generated in the page's
// language, the editorial policy link, return to the directory, and risk disclosure (the sentence an article's
// `riskSentence` picks, risk-sentence.ts).

import { RISK_PATH } from "../../config/copy.ts";
import { getLocale, localePath, type LocaleCode } from "../../i18n/locales.ts";
import type { Publication, ResolvedPage } from "../publication/types.ts";
import { fixturesEnabled } from "../publication/source.ts";
import type { ValueSource } from "../values/registry.ts";
import { GLOSSARY_CATALOG_KEY, LEARN_CATALOG_KEY } from "./catalog.ts";
import { formatDay, formatList } from "./dates.ts";
import { sizeBodyImages } from "./images.ts";
import { keyPointParts, type KeyPointPart } from "./key-points.ts";
import { transformHtml } from "./markdown.ts";
import { EDITORIAL_POLICY_SLUG, FIXTURE_EDITORIAL_POLICY_SLUG, formatText, tokenOutput, type ContentDocument } from "./pages.ts";
import { riskSentenceKey } from "./risk-sentence.ts";
import type { GlossaryPointerData } from "./schema.ts";
import { linkFirstMentions, type TermTarget } from "./terms.ts";
import { withHeadingBreaks } from "./title.ts";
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
	/** Each key point cut at its `**bold**` runs (key-points.ts), value tokens formatted; the template escapes the text. */
	keyPoints: KeyPointPart[][];
	aliases: string | null;
	aliasNames: string[];
	related: Link[];
	catalogLink: Link | null;
	risk: string;
	riskLink: Link;
	editorialPolicyPath: string | null;
	labels: { keyPoints: string; related: string };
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
	const linked = sizeBodyImages(linkFirstMentions(`<p>${body.lead}</p>${body.rest}`, terms, locale), document.images ?? new Map());
	const lead = /^<p>([\s\S]*?)<\/p>/.exec(linked) as RegExpExecArray;
	const rest = linked.slice(lead[0].length);
	const aliases = "aliases" in document.data ? document.data.aliases.map((alias) => formatText(alias, locale, values)) : [];
	const title = formatText(document.data.title, locale, values);
	const catalogPath = publication.isGenerated(catalogKey, locale) ? localePath(locale, `/${catalogKey}/`) : null;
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
					path: catalogPath,
				},
				{ name: title, path: page.path },
			],
		},
		published: dateView(page.publishedAt, locale, "date.published"),
		updated: dateView(page.modifiedAt, locale, "date.updated"),
		leadHtml: lead[1] as string,
		restHtml: locale === "zh-Hans" || locale === "zh-Hant" ? withHeadingBreaks(rest) : rest,
		keyPoints: (document.data.keyPoints ?? []).map((point) => keyPointParts(point).map((part) => ({ ...part, text: formatText(part.text, locale, values) }))),
		aliases: aliases.length === 0 ? null : learnText(locale, "term.aliases", { aliases: formatList(aliases, locale) }),
		aliasNames: aliases,
		related: document.data.related
			.filter((key) => publication.isGenerated(key, locale))
			.map((key) => ({ title: publication.get(key, locale)?.title ?? key, href: localePath(locale, `/${key}/`) })),
		catalogLink: catalogPath ? { title: learnText(locale, type === "learn" ? "catalog.learn.back" : "catalog.glossary.back"), href: catalogPath } : null,
		risk: commonText(locale, riskSentenceKey(document.data)),
		riskLink: { title: commonText(locale, "footer.riskDisclosure"), href: RISK_PATH },
		editorialPolicyPath: editorialPolicyPath(publication, locale),
		labels: { keyPoints: learnText(locale, "article.keyPoints"), related: learnText(locale, "article.related") },
	};
}

/** The glossary directory of this language for DefinedTerm.inDefinedTermSet, or null when it is not generated. */
export function termSetOf(publication: Publication, locale: LocaleCode): { name: string; path: string } | null {
	if (!publication.isGenerated(GLOSSARY_CATALOG_KEY, locale)) return null;
	return { name: learnText(locale, "catalog.glossary.title"), path: localePath(locale, `/${GLOSSARY_CATALOG_KEY}/`) };
}

export interface CatalogItem {
	name: string;
	published?: DateView | null;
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
	articlesLabel: string | null;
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
		name: formatText(document.data.title, locale, values),
		description: formatText(document.data.description, locale, values),
		path: localePath(locale, `/${document.key}/`),
		...(isLearn && { published: dateView(publication.get(document.key, locale)?.publishedAt ?? null, locale, "date.published") }),
	}));
	let items: CatalogItem[];
	if (isLearn) {
		items = entries.sort((a, b) => (b.published?.datetime ?? "").localeCompare(a.published?.datetime ?? "") || a.name.localeCompare(b.name));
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
		items = [...entries, ...pointerItems].sort((a, b) => collator.compare(a.name, b.name));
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
		articlesLabel: isLearn ? learnText(locale, "catalog.learn.articles") : null,
	};
}

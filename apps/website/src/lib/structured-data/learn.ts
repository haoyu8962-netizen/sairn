// Structured data of articles, terms and their directories (wp-c deliverable 9): Article with BreadcrumbList,
// DefinedTerm, CollectionPage with ItemList. Each carries inLanguage; dates are the full ledger times, the values of
// the page's <time datetime>. Author and publisher are the organisation from the brand config; the publisher links
// to the language's editorial policy page only when that page is generated. No FAQPage and no HowTo.

import { BRAND_NAME, SITE_URL } from "../../config/brand.ts";
import { SEO_DEFAULTS } from "../../config/seo.ts";
import { canonicalUrl } from "../seo.ts";

export interface Crumb {
	name: string;
	path: string;
}

export interface ArticleInput {
	title: string;
	description: string;
	path: string;
	lang: string;
	publishedAt: string | null;
	modifiedAt: string | null;
	/** Path of the editorial policy in this language, or null when it is not generated. */
	editorialPolicyPath: string | null;
}

function organization(editorialPolicyPath: string | null) {
	return {
		"@type": "Organization",
		name: BRAND_NAME,
		url: SITE_URL,
		logo: { "@type": "ImageObject", url: new URL(SEO_DEFAULTS.logoImage, SITE_URL).toString() },
		...(editorialPolicyPath === null ? {} : { publishingPrinciples: canonicalUrl(editorialPolicyPath) }),
	};
}

export function articleSchema(input: ArticleInput) {
	const url = canonicalUrl(input.path);
	return {
		"@context": "https://schema.org",
		"@type": "Article",
		headline: input.title,
		description: input.description,
		inLanguage: input.lang,
		url,
		mainEntityOfPage: { "@type": "WebPage", "@id": url },
		...(input.publishedAt === null ? {} : { datePublished: input.publishedAt }),
		...(input.modifiedAt === null ? {} : { dateModified: input.modifiedAt }),
		author: { "@type": "Organization", name: BRAND_NAME, url: SITE_URL },
		publisher: organization(input.editorialPolicyPath),
	};
}

export function breadcrumbListSchema(crumbs: readonly Crumb[]) {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: crumbs.map((crumb, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: crumb.name,
			item: canonicalUrl(crumb.path),
		})),
	};
}

export interface TermInput {
	name: string;
	description: string;
	path: string;
	lang: string;
	aliases: readonly string[];
	/** The glossary directory in this language, or null when it is not generated. */
	termSet: { name: string; path: string } | null;
}

export function definedTermSchema(input: TermInput) {
	return {
		"@context": "https://schema.org",
		"@type": "DefinedTerm",
		name: input.name,
		description: input.description,
		inLanguage: input.lang,
		url: canonicalUrl(input.path),
		...(input.aliases.length === 0 ? {} : { alternateName: [...input.aliases] }),
		...(input.termSet === null
			? {}
			: { inDefinedTermSet: { "@type": "DefinedTermSet", name: input.termSet.name, url: canonicalUrl(input.termSet.path) } }),
	};
}

export interface CollectionInput {
	name: string;
	description: string;
	path: string;
	lang: string;
	/** `hash` is a section anchor of the page (a glossary pointer into an article). */
	items: readonly { name: string; path: string; hash?: string }[];
}

export function collectionPageSchema(input: CollectionInput) {
	return {
		"@context": "https://schema.org",
		"@type": "CollectionPage",
		name: input.name,
		description: input.description,
		inLanguage: input.lang,
		url: canonicalUrl(input.path),
		mainEntity: {
			"@type": "ItemList",
			numberOfItems: input.items.length,
			itemListElement: input.items.map((item, index) => ({
				"@type": "ListItem",
				position: index + 1,
				name: item.name,
				url: item.hash === undefined ? canonicalUrl(item.path) : `${canonicalUrl(item.path)}#${item.hash}`,
			})),
		},
	};
}

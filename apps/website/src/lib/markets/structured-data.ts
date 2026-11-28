// Structured data of the market pages (content production plan §4.1): a market page is a WebPage with a
// BreadcrumbList, a directory page a CollectionPage with an ItemList. No datePublished: market pages show the snapshot
// time instead of a publication date (shared contract §6). No FAQPage: the Q&A is shown on the page only.

import { BRAND_NAME, SITE_URL } from "../../config/brand.ts";
import { getLocale, type LocaleCode } from "../../i18n/locales.ts";

interface PageInput {
	name: string;
	description: string;
	path: string;
	locale: LocaleCode;
}

/** The page's full URL on the primary domain; paths already end in a slash (shared contract §2). */
export function canonicalUrl(path: string): string {
	return new URL(path, SITE_URL).toString();
}

function website() {
	return { "@type": "WebSite", name: BRAND_NAME, url: SITE_URL };
}

export function webPage(page: PageInput) {
	return {
		"@context": "https://schema.org",
		"@type": "WebPage",
		name: page.name,
		description: page.description,
		url: canonicalUrl(page.path),
		inLanguage: getLocale(page.locale).lang,
		isPartOf: website(),
	};
}

export function collectionPage(page: PageInput) {
	return { ...webPage(page), "@type": "CollectionPage" };
}

export function itemList(items: readonly { name: string; path: string }[]) {
	return {
		"@context": "https://schema.org",
		"@type": "ItemList",
		numberOfItems: items.length,
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.name,
			url: canonicalUrl(item.path),
		})),
	};
}

export function breadcrumbList(items: readonly { name: string; path: string }[]) {
	return {
		"@context": "https://schema.org",
		"@type": "BreadcrumbList",
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.name,
			item: canonicalUrl(item.path),
		})),
	};
}

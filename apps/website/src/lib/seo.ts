import { SEO_BASE_KEYWORDS, SEO_DEFAULTS } from "@/config/seo";
import { getLocale, type LocaleCode } from "@/i18n/locales";

export interface PageSeo {
	title?: string;
	fullTitle?: boolean;
	ogTitle?: string;
	description?: string;
	path?: string;
	ogImage?: string;
	ogType?: "website" | "article";
	keywords?: readonly string[];
	noIndex?: boolean;
	publishedTime?: string;
	modifiedTime?: string;
	author?: string;
}

export interface ResolvedSeo {
	title: string;
	ogTitle: string;
	description: string;
	canonical?: string;
	ogImage: string;
	ogImageAlt: string;
	ogType: "website" | "article";
	keywords: string;
	noIndex: boolean;
	publishedTime?: string;
	modifiedTime?: string;
	author?: string;
}

export function resolveSeo(options: PageSeo = {}): ResolvedSeo {
	const {
		title,
		fullTitle = false,
		ogTitle,
		description = SEO_DEFAULTS.defaultDescription,
		path = "/",
		ogImage,
		ogType = "website",
		keywords = [],
		noIndex = false,
		publishedTime,
		modifiedTime,
		author,
	} = options;

	const pageTitle = title ? (fullTitle ? title : `${title} — ${SEO_DEFAULTS.siteName}`) : SEO_DEFAULTS.defaultTitle;
	const socialTitle = ogTitle ?? (title ? pageTitle : SEO_DEFAULTS.defaultOgTitle);

	const canonical = noIndex ? undefined : canonicalUrl(path);

	const resolvedImage = new URL(ogImage ?? SEO_DEFAULTS.ogImage, SEO_DEFAULTS.siteUrl).toString();

	const allKeywords = Array.from(new Set([...SEO_BASE_KEYWORDS, ...keywords])).join(", ");

	return {
		title: pageTitle,
		ogTitle: socialTitle,
		description,
		canonical,
		ogImage: resolvedImage,
		ogImageAlt: SEO_DEFAULTS.ogImageAlt,
		ogType,
		keywords: allKeywords,
		noIndex,
		publishedTime,
		modifiedTime,
		author,
	};
}

/** `og:locale` per locale (Open Graph writes language_TERRITORY). English keeps the `en_US` the site always had. */
export const OG_LOCALES: Readonly<Record<LocaleCode, string>> = {
	en: "en_US",
	"zh-Hans": "zh_CN",
	"zh-Hant": "zh_TW",
	ja: "ja_JP",
	es: "es_ES",
	fr: "fr_FR",
	hi: "hi_IN",
	ar: "ar_AR",
	ko: "ko_KR",
	de: "de_DE",
};

export interface HreflangLink {
	hreflang: string;
	href: string;
}

/**
 * The hreflang links of a page (shared contract §8) from its generated alternates, itself included: one per locale,
 * with the locale table's `lang` value and the absolute URL, plus `x-default` pointing at the English version when
 * that is among them. Empty when the page takes part in no group.
 */
export function hreflangLinks(alternates: readonly { locale: LocaleCode; path: string }[]): HreflangLink[] {
	const links = alternates.map((page) => ({ hreflang: getLocale(page.locale).lang, href: canonicalUrl(page.path) }));
	const english = alternates.find((page) => page.locale === "en");
	return english ? [...links, { hreflang: "x-default", href: canonicalUrl(english.path) }] : links;
}

/** Astro emits every page as `<route>/index.html`, and the sitemap lists `<route>/`; canonical URLs match it. */
export function canonicalUrl(path: string): string {
	const lastSegment = path.split("/").at(-1) ?? "";
	const directoryPath = path.endsWith("/") || lastSegment.includes(".") ? path : `${path}/`;
	return new URL(directoryPath, SEO_DEFAULTS.siteUrl).toString();
}

export function organizationSchema() {
	return {
		"@context": "https://schema.org",
		"@type": "Organization",
		name: SEO_DEFAULTS.siteName,
		url: SEO_DEFAULTS.siteUrl,
		logo: new URL(SEO_DEFAULTS.logoImage, SEO_DEFAULTS.siteUrl).toString(),
	};
}

export function websiteSchema() {
	return {
		"@context": "https://schema.org",
		"@type": "WebSite",
		name: SEO_DEFAULTS.siteName,
		url: SEO_DEFAULTS.siteUrl,
		inLanguage: "en",
	};
}

export function softwareApplicationSchema() {
	return {
		"@context": "https://schema.org",
		"@type": "SoftwareApplication",
		name: SEO_DEFAULTS.siteName,
		description: SEO_DEFAULTS.defaultDescription,
		url: SEO_DEFAULTS.appUrl,
		applicationCategory: "FinanceApplication",
		operatingSystem: "Web",
		offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
		isAccessibleForFree: true,
		image: new URL(SEO_DEFAULTS.ogImage, SEO_DEFAULTS.siteUrl).toString(),
	};
}

export function blogSchema() {
	return {
		"@context": "https://schema.org",
		"@type": "Blog",
		name: `${SEO_DEFAULTS.siteName} Blog`,
		url: canonicalUrl("/blog/"),
		publisher: { "@type": "Organization", name: SEO_DEFAULTS.siteName, url: SEO_DEFAULTS.siteUrl },
	};
}

interface BlogPostingInput {
	title: string;
	description: string;
	slug: string;
	publishedTime: string;
	modifiedTime?: string;
	author?: string;
}

export function blogPostingSchema(post: BlogPostingInput) {
	const url = canonicalUrl(`/blog/${post.slug}/`);
	return {
		"@context": "https://schema.org",
		"@type": "BlogPosting",
		headline: post.title,
		description: post.description,
		datePublished: post.publishedTime,
		dateModified: post.modifiedTime ?? post.publishedTime,
		author: { "@type": "Person", name: post.author ?? SEO_DEFAULTS.siteName },
		publisher: {
			"@type": "Organization",
			name: SEO_DEFAULTS.siteName,
			url: SEO_DEFAULTS.siteUrl,
			logo: {
				"@type": "ImageObject",
				url: new URL(SEO_DEFAULTS.logoImage, SEO_DEFAULTS.siteUrl).toString(),
			},
		},
		mainEntityOfPage: { "@type": "WebPage", "@id": url },
		image: new URL(SEO_DEFAULTS.ogImage, SEO_DEFAULTS.siteUrl).toString(),
		url,
	};
}

interface BreadcrumbItem {
	name: string;
	path: string;
}

export function breadcrumbSchema(items: BreadcrumbItem[]) {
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

export function faqSchema(faqs: ReadonlyArray<{ q: string; a: string }>) {
	return {
		"@context": "https://schema.org",
		"@type": "FAQPage",
		mainEntity: faqs.map((f) => ({
			"@type": "Question",
			name: f.q,
			acceptedAnswer: { "@type": "Answer", text: f.a },
		})),
	};
}

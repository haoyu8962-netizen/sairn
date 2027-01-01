/**
 * SEO utilities for generating meta tags in TanStack Router routes.
 *
 * Usage in route files:
 * ```ts
 * export const Route = createFileRoute("/")({
 *   head: () => buildPageHead({
 *     title: "Trade",
 *     description: "Trade perpetuals on Hyperliquid",
 *   }),
 *   component: App,
 * });
 * ```
 */

import { type OpenGraphLocale, SEO_BASE_KEYWORDS, SEO_DEFAULTS } from "@/config/seo";

export { SEO_DEFAULTS };

export interface PageSeoOptions {
	/** Page title (will be suffixed with site name unless `fullTitle` is true) */
	title?: string;
	/** Use title as-is without appending site name */
	fullTitle?: boolean;
	/** Open Graph and Twitter title when it should differ from the document title */
	ogTitle?: string;
	/** Locale of the Open Graph metadata, formatted as language_TERRITORY */
	ogLocale?: OpenGraphLocale;
	/** Meta description (max ~155 chars for search results) */
	description?: string;
	/** Canonical URL path (e.g., "/trade") */
	path?: string;
	/** Open Graph image URL (absolute) */
	ogImage?: string;
	/** Accessible description for the Open Graph image */
	ogImageAlt?: string;
	/** Open Graph image width in pixels */
	ogImageWidth?: number;
	/** Open Graph image height in pixels */
	ogImageHeight?: number;
	/** Open Graph image MIME type */
	ogImageType?: string;
	/** Page type for Open Graph */
	ogType?: "website" | "article";
	/** Additional keywords for meta keywords tag */
	keywords?: readonly string[];
	/** Prevent search engine indexing */
	noIndex?: boolean;
}

export function buildRootHead(
	fontPreloadUrls: readonly string[] = [],
	themeColor: string = SEO_DEFAULTS.themeColor,
): HeadOutput {
	return {
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
			},
			{ name: "theme-color", content: themeColor },
			{ name: "color-scheme", content: "dark light" },
			{ name: "author", content: SEO_DEFAULTS.siteName },
		],
		links: [
			{ rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
			{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml", sizes: "any" },
			{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
			{ rel: "manifest", href: "/manifest.json" },
			{ rel: "dns-prefetch", href: "https://app.hyperliquid.xyz" },
			...fontPreloadUrls.map(
				(href): LinkTag => ({ rel: "preload", href, as: "font", type: "font/woff2", crossOrigin: "anonymous" }),
			),
		],
	};
}

interface MetaTag {
	title?: string;
	name?: string;
	property?: string;
	content?: string;
	charSet?: string;
}

interface LinkTag {
	rel: string;
	href: string;
	type?: string;
	sizes?: string;
	as?: string;
	crossOrigin?: "anonymous" | "use-credentials" | "";
}

interface HeadOutput {
	meta: MetaTag[];
	links: LinkTag[];
}

/**
 * Builds the complete head configuration for a route.
 * Includes base meta tags, Open Graph, Twitter Cards, and links.
 */
export function buildPageHead(options: PageSeoOptions = {}): HeadOutput {
	const {
		title,
		fullTitle = false,
		ogTitle,
		ogLocale = SEO_DEFAULTS.locale,
		description = SEO_DEFAULTS.defaultDescription,
		path = "",
		ogImage = `${SEO_DEFAULTS.siteUrl}${SEO_DEFAULTS.ogImagePath}`,
		ogImageAlt = SEO_DEFAULTS.ogImageAlt,
		ogImageWidth = SEO_DEFAULTS.ogImageWidth,
		ogImageHeight = SEO_DEFAULTS.ogImageHeight,
		ogImageType = SEO_DEFAULTS.ogImageType,
		ogType = "website",
		keywords = [],
		noIndex = false,
	} = options;

	const pageTitle = title ? (fullTitle ? title : buildPageTitle(title)) : SEO_DEFAULTS.defaultTitle;
	const socialTitle = ogTitle ?? (title ? pageTitle : SEO_DEFAULTS.defaultOgTitle);

	const canonicalUrl = `${SEO_DEFAULTS.siteUrl}${path}`;

	const allKeywords = Array.from(new Set([...SEO_BASE_KEYWORDS, ...keywords]));

	const meta: MetaTag[] = [
		{ title: pageTitle },
		{ name: "description", content: description },
		{ name: "keywords", content: allKeywords.join(", ") },

		// Open Graph
		{ property: "og:type", content: ogType },
		{ property: "og:site_name", content: SEO_DEFAULTS.siteName },
		{ property: "og:title", content: socialTitle },
		{ property: "og:description", content: description },
		{ property: "og:url", content: canonicalUrl },
		{ property: "og:image", content: ogImage },
		{ property: "og:image:type", content: ogImageType },
		{ property: "og:image:width", content: String(ogImageWidth) },
		{ property: "og:image:height", content: String(ogImageHeight) },
		{ property: "og:image:alt", content: ogImageAlt },
		{ property: "og:locale", content: ogLocale },

		// Twitter Card
		{ name: "twitter:card", content: "summary_large_image" },
		{ name: "twitter:title", content: socialTitle },
		{ name: "twitter:description", content: description },
		{ name: "twitter:image", content: ogImage },
		{ name: "twitter:image:alt", content: ogImageAlt },
	];

	if (noIndex) {
		meta.push({ name: "robots", content: "noindex, nofollow" });
	}

	const links: LinkTag[] = [{ rel: "canonical", href: canonicalUrl }];

	return { meta, links };
}

export function buildPageTitle(title: string): string {
	return `${title} | ${SEO_DEFAULTS.siteName}`;
}

/**
 * Without a live price the title names the market alone. A spot pair already has its slash, and its token names can
 * hold a hyphen (`PUMP-26/USDC`); only a perp pair (`BTC-USDC`) has its separator replaced.
 */
export function buildMarketDocumentTitle(price: string | undefined, pairName: string): string {
	const displayPair = pairName.includes("/") ? pairName : pairName.replace(/-([^-]+)$/, "/$1");
	return `${price ? `${price} ` : ""}${displayPair} · ${SEO_DEFAULTS.siteName}`;
}

/**
 * Merges custom head configuration with defaults.
 * Useful for adding route-specific links or scripts.
 */
export function mergeHead(base: HeadOutput, overrides: Partial<HeadOutput>): HeadOutput {
	return {
		meta: [...base.meta, ...(overrides.meta ?? [])],
		links: [...base.links, ...(overrides.links ?? [])],
	};
}

// The sitemaps (shared contract §8; work package B deliverable 9), generated from the registry instead of
// @astrojs/sitemap: /sitemap-index.xml and one /sitemap-<locale file>.xml per locale that has indexable pages. The
// entries are exactly the registry's "generated and indexable" pages, the same set as the manifest's `pages`. Any
// problem throws, so the endpoint that serves the files fails the build; nothing is only logged.

import { LOCALES, type LocaleCode } from "../../i18n/locales.ts";
import type { Publication } from "./types.ts";

export const SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";
/** The protocol allows 50,000 URLs per file; the contract keeps a margin (§8). */
export const MAX_SITEMAP_ENTRIES = 45_000;
/** The protocol's limit for one uncompressed file. */
export const MAX_SITEMAP_BYTES = 50 * 1024 * 1024;
export const SITEMAP_INDEX_FILE = "sitemap-index.xml";

export interface SitemapEntry {
	locale: LocaleCode;
	/** Absolute page URL on the primary domain, with a trailing slash. */
	loc: string;
	/** The ledger's `modifiedAt`, else its `publishedAt`, written as the ledger writes it; absent without a ledger. */
	lastmod?: string;
}

export interface SitemapLimits {
	maxEntries?: number;
	maxBytes?: number;
}

export interface Sitemaps {
	/** `sitemap-index.xml` → its XML. */
	index: { file: string; xml: string };
	/** One file per locale that has an indexable page, in locale-table order: `sitemap-zh-hans.xml` → its XML. */
	files: { locale: LocaleCode; file: string; xml: string }[];
}

/** `sitemap-<file>.xml` of a locale, from the locale table's file-name column. */
export function sitemapFileName(locale: LocaleCode): string {
	const row = LOCALES.find((entry) => entry.code === locale);
	if (!row) throw new Error(`unknown locale "${locale}"`);
	return `sitemap-${row.file}.xml`;
}

/** The entries of the generated, indexable pages: the sitemap's whole content before it is written. */
export function sitemapEntries(publication: Publication, siteUrl: string): SitemapEntry[] {
	const origin = siteOrigin(siteUrl);
	return publication.indexablePages().map((page) => {
		const lastmod = page.ledger ? (page.modifiedAt ?? page.publishedAt ?? undefined) : undefined;
		return { locale: page.locale, loc: `${origin}${page.path}`, ...(lastmod ? { lastmod } : {}) };
	});
}

/**
 * Validates the entries and writes the index and the locale files. Throws when a URL is not on the primary domain,
 * lacks its trailing slash or appears twice, or a file would exceed the entry or byte limit. Entries are sorted by
 * URL and the index follows the locale table, and nothing depends on the clock, so equal input gives equal bytes.
 */
export function buildSitemaps(entries: readonly SitemapEntry[], siteUrl: string, limits: SitemapLimits = {}): Sitemaps {
	const origin = siteOrigin(siteUrl);
	const maxEntries = limits.maxEntries ?? MAX_SITEMAP_ENTRIES;
	const maxBytes = limits.maxBytes ?? MAX_SITEMAP_BYTES;
	const problems: string[] = [];
	const seen = new Set<string>();
	const byLocale = new Map<LocaleCode, SitemapEntry[]>();
	for (const entry of entries) {
		const problem = urlProblem(entry.loc, origin);
		if (problem) problems.push(problem);
		if (seen.has(entry.loc)) problems.push(`${entry.loc} is listed twice`);
		seen.add(entry.loc);
		if (entry.lastmod !== undefined && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(entry.lastmod)) {
			problems.push(`${entry.loc}: lastmod "${entry.lastmod}" is not a ledger time`);
		}
		const list = byLocale.get(entry.locale) ?? [];
		list.push(entry);
		byLocale.set(entry.locale, list);
	}
	const files: Sitemaps["files"] = [];
	for (const { code } of LOCALES) {
		const list = byLocale.get(code);
		if (!list || list.length === 0) continue;
		const file = sitemapFileName(code);
		if (list.length > maxEntries) problems.push(`${file} would list ${list.length} URLs, more than ${maxEntries}`);
		const xml = urlsetXml([...list].sort((a, b) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : 0)));
		const bytes = Buffer.byteLength(xml, "utf8");
		if (bytes > maxBytes) problems.push(`${file} would be ${bytes} bytes, more than ${maxBytes}`);
		files.push({ locale: code, file, xml });
	}
	if (problems.length > 0) throw new Error(`sitemap:\n  ${problems.slice(0, 20).join("\n  ")}`);
	const index = sitemapIndexXml(files.map(({ file }) => `${origin}/${file}`));
	return { index: { file: SITEMAP_INDEX_FILE, xml: index }, files };
}

function urlsetXml(entries: readonly SitemapEntry[]): string {
	const urls = entries.map(
		(entry) => `<url><loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ""}</url>`,
	);
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="${SITEMAP_NAMESPACE}">\n${urls.map((url) => `${url}\n`).join("")}</urlset>\n`;
}

function sitemapIndexXml(locations: readonly string[]): string {
	const items = locations.map((loc) => `<sitemap><loc>${escapeXml(loc)}</loc></sitemap>\n`);
	return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="${SITEMAP_NAMESPACE}">\n${items.join("")}</sitemapindex>\n`;
}

/** The five XML entities; sitemap URLs are entity-escaped (sitemaps.org, "Entity escaping"). */
export function escapeXml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

function siteOrigin(siteUrl: string): string {
	const url = new URL(siteUrl);
	if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) {
		throw new Error(`sitemap: the site URL "${siteUrl}" must be an https origin`);
	}
	return url.origin;
}

function urlProblem(loc: string, origin: string): string | null {
	let url: URL;
	try {
		url = new URL(loc);
	} catch {
		return `"${loc}" is not a URL`;
	}
	if (url.origin !== origin || !loc.startsWith(`${origin}/`)) return `${loc} is not on the primary domain ${origin}`;
	if (url.search || url.hash) return `${loc} carries a query or fragment`;
	if (!url.pathname.endsWith("/")) return `${loc} has no trailing slash`;
	return null;
}

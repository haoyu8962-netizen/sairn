// Links the shared header and footer draw from the registry (work package B, step 2): the directory entries of a
// locale, the language switcher and the language homes. Pure functions of a resolved publication, so node tests run
// them on the fixtures; the components only render what these return.

import { DEFAULT_LOCALE, LOCALES, type LocaleCode } from "../../i18n/locales.ts";
import type { Publication, ResolvedPage } from "./types.ts";

/**
 * Directory pages the navigation may link to, with the `common` dictionary key of their label. C declares `learn`
 * and `glossary`, D declares `markets`; an entry shows only in the locales where its directory is generated.
 * `fixture-learn` is the fixture provider's directory: it exists only while the fixture switch is on.
 */
export const NAV_DIRECTORIES: readonly { key: string; label: string }[] = [
	{ key: "learn", label: "nav.learn" },
	{ key: "glossary", label: "nav.glossary" },
	{ key: "markets", label: "nav.markets" },
	{ key: "fixture-learn", label: "nav.learn" },
];

/**
 * Work package B's fixture providers, whose pages B's fixture route renders; C and D render their own fixture
 * providers' pages. Every route takes its pages by `page.provider`, never by `page.type` or `page.fixture` alone.
 */
export const B_FIXTURE_PROVIDERS: readonly string[] = ["fixtures", "fixtures-site"];

/** The provider of the language homes (providers/home.ts); the route src/pages/[locale]/index.astro renders its pages only. */
export const LANGUAGE_HOME_PROVIDER = "language-home";

/** Every provider of work package B: its acceptance build runs these alone (WEBSITE_FIXTURE_PROVIDERS, source.ts). */
export const B_PROVIDERS: readonly string[] = ["existing", LANGUAGE_HOME_PROVIDER, ...B_FIXTURE_PROVIDERS];

export interface DirectoryLink {
	key: string;
	label: string;
	href: string;
}

/** The directories generated in `locale`, in NAV_DIRECTORIES order. */
export function directoryLinks(publication: Publication, locale: LocaleCode): DirectoryLink[] {
	return NAV_DIRECTORIES.flatMap(({ key, label }) => {
		const page = publication.get(key, locale);
		return page?.generated && page.type === "derived" ? [{ key, label, href: page.path }] : [];
	});
}

/** The English home page's anchors a generated directory takes the place of: `/#markets` once `/markets/` exists. */
export const REPLACED_HOME_ANCHORS: Readonly<Record<string, string>> = { "/#markets": "markets" };

/**
 * `anchors` without those a generated directory of `directories` replaces (REPLACED_HOME_ANCHORS): the one rule the
 * header and the footer share, so neither shows "Markets" twice (review of the integration branch, 2026-11-29: the
 * English footer listed /#markets and /markets/, both labelled Markets).
 */
export function withoutReplacedAnchors<Anchor extends { href: string }>(anchors: readonly Anchor[], directories: readonly DirectoryLink[]): Anchor[] {
	return anchors.filter((anchor) => {
		const key = REPLACED_HOME_ANCHORS[anchor.href];
		return key === undefined || !directories.some((link) => link.key === key);
	});
}

/** The home of a locale when it is generated: `/` for English, the language home `/<directory>/` otherwise. */
export function homePage(publication: Publication, locale: LocaleCode): ResolvedPage | undefined {
	const page = publication.get("home", locale);
	return page?.generated ? page : undefined;
}

export interface LanguageLink {
	locale: LocaleCode;
	href: string;
	/** `alternate`: the same content in that language; `home`: that language's home, for want of one. */
	kind: "alternate" | "home";
}

/**
 * The language switcher of a page (work package B, deliverable 6): for every other locale, the page's own version in
 * that locale when it is generated (same hreflang group), else that locale's home when it is generated, else nothing.
 * Plain links in locale-table order; the current locale is not listed.
 */
export function languageLinks(publication: Publication, current: { key?: string; locale: LocaleCode }): LanguageLink[] {
	// Every generated version of the group, indexable or not: a reader may switch to a version search engines skip.
	const alternates = current.key ? publication.groupVersions(current.key, current.locale) : [];
	return LOCALES.flatMap(({ code }) => {
		if (code === current.locale) return [];
		const alternate = alternates.find((page) => page.locale === code);
		if (alternate) return [{ locale: code, href: alternate.path, kind: "alternate" as const }];
		const home = homePage(publication, code);
		return home ? [{ locale: code, href: home.path, kind: "home" as const }] : [];
	});
}

/**
 * The pages the route src/pages/[locale]/index.astro renders: the generated `home` pages of the language-home
 * provider. By provider, as every other route (types.ts ResolvedPage.provider): a `home` another provider declares is
 * not this route's (review of the integration branch, 2026-11-29: the route checked only key and type).
 */
export function languageHomeRoutes(publication: Publication): ResolvedPage[] {
	return publication
		.generatedPages()
		.filter((page) => page.provider === LANGUAGE_HOME_PROVIDER && page.key === "home" && page.type === "derived");
}

/** Every generated language home, in locale-table order (the 404 page links to them). English is not one. */
export function languageHomes(publication: Publication): { locale: LocaleCode; href: string }[] {
	return LOCALES.flatMap(({ code }) => {
		if (code === DEFAULT_LOCALE) return [];
		const home = homePage(publication, code);
		return home ? [{ locale: code, href: home.path }] : [];
	});
}

/**
 * The generated page at a site path (paths are unique in the registry), for the shared footer, which is rendered
 * by every page and knows only its URL. `/blog/<post>/` and other subtree routes have no entry of their own.
 */
export function pageAtPath(publication: Publication, path: string): ResolvedPage | undefined {
	const normalized = normalizePath(path);
	return publication.generatedPages().find((page) => page.path === normalized);
}

/** `/zh-hans` → `/zh-hans/`, `/404` → `/404.html`; Astro hands pages their path with or without the slash. */
export function normalizePath(path: string): string {
	if (path === "/404" || path === "/404/") return "/404.html";
	const last = path.split("/").at(-1) ?? "";
	return path.endsWith("/") || last.includes(".") ? path : `${path}/`;
}

// Page keys and site paths (shared contract §2).

import { getLocale, LOCALES, localeOfPath } from "../../i18n/locales.ts";
/** Slugs that a market page may not take, because `/markets/<slug>/` hosts these directory pages. */
export const RESERVED_MARKET_SLUGS: readonly string[] = ["category", "deployers"];

/** Top-level path the bucket's version directories use; no page or public file may start with it. */
export const RESERVED_TOP_LEVEL = "releases";

/** `xyz:TSM` → `xyz-tsm`, `BTC` → `btc`: lowercase, runs of other characters become one `-`. */
export function marketSlug(coin: string): string {
	const slug = coin
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	if (slug === "") throw new Error(`coin "${coin}" has no slug`);
	return slug;
}

/** The file Astro writes for a path: `/` → `index.html`, `/terms/` → `terms/index.html`, `/404.html` → `404.html`. */
export function distFile(path: string): string {
	if (!path.startsWith("/")) throw new Error(`path "${path}" must start with /`);
	if (path.endsWith("/")) return `${path.slice(1)}index.html`;
	return path.slice(1);
}

const PATH_PATTERN = /^\/(?:[a-z0-9-]+\/)*$/;

/** Problems with a page's path in its locale, empty when it is valid. `allow404` allows the single `/404.html` exception (§2). */
export function pathProblems(path: string, locale: string, { allow404 = false } = {}): string[] {
	const problems: string[] = [];
	const valid = PATH_PATTERN.test(path) || (allow404 && path === "/404.html");
	if (!valid) problems.push(`path "${path}" must be lowercase a-z, 0-9 and - segments with a trailing slash`);
	const { segment } = getLocale(locale);
	if (segment === null) {
		if (localeOfPath(path) !== "en") problems.push(`English path "${path}" starts with a locale directory`);
	} else if (!path.startsWith(`/${segment}/`)) {
		problems.push(`path "${path}" of ${locale} must start with /${segment}/`);
	}
	if (path.split("/")[1] === RESERVED_TOP_LEVEL) problems.push(`path "${path}" uses the reserved /${RESERVED_TOP_LEVEL}/`);
	return problems;
}

/** Every locale directory, for tests that need to tell locale prefixes from page paths. */
export const LOCALE_SEGMENTS: readonly string[] = LOCALES.flatMap((locale) => (locale.segment ? [locale.segment] : []));

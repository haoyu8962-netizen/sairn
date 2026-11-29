// Whether a registry page is indexed has one source: the registry's `indexable` (shared contract §3, §8). The layout
// takes robots, the canonical URL and hreflang from it, the sitemaps and published.json take their set from it, so a
// template that passes Base a `noIndex` contradicting the registry would make the page and the manifests disagree.
// That fails the build instead of letting either side win.

import { normalizePath, pageAtPath } from "./navigation.ts";
import type { Publication, ResolvedPage } from "./types.ts";

/** `noIndex` for Base from the registry page; a template's own `noIndex` may only repeat it, else this throws. */
export function registryNoIndex(page: Pick<ResolvedPage, "key" | "locale" | "indexable">, noIndex: boolean | undefined): boolean {
	if (noIndex !== undefined && noIndex === page.indexable) {
		throw new Error(
			`Base: page ${page.key} ${page.locale} is ${page.indexable ? "indexable" : "not indexable"} in the registry, ` +
				`but the template passes noIndex={${noIndex}}; the registry's indexable decides, drop the prop or change the provider`,
		);
	}
	return !page.indexable;
}

/**
 * The registry page whose `indexable` governs a page Base renders without a page key (review of 2026-11-29, second
 * rework, item 2): the generated page at its URL (the existing pages: home, the legal pages, /blog/, 404), else the
 * generated subtree page its URL lies under (/blog/<post>/ under /blog/). Undefined for a URL the registry does not
 * know. Base checks the template's `noIndex` against it as it does for a page passed by key.
 */
export function governingPage(publication: Publication, pathname: string): ResolvedPage | undefined {
	const exact = pageAtPath(publication, pathname);
	if (exact) return exact;
	const path = normalizePath(pathname);
	return publication.generatedPages().find((page) => page.subtree && path.startsWith(page.path));
}

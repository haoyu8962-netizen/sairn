// Whether a registry page is indexed has one source: the registry's `indexable` (shared contract §3, §8). The layout
// takes robots, the canonical URL and hreflang from it, the sitemaps and published.json take their set from it, so a
// template that passes Base a `noIndex` contradicting the registry would make the page and the manifests disagree.
// That fails the build instead of letting either side win.

import type { ResolvedPage } from "./types.ts";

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

import type { PerpConciseAnnotationsResponse } from "@nktkas/hyperliquid";
import type { UnifiedMarket } from "@sairn/hl-react";
import { marketSearchConfig } from "@/config/search";
import { createSearcher, type Searcher } from "@/lib/search";

interface CachedCatalogSearch {
	annotations: PerpConciseAnnotationsResponse | undefined;
	locale: string;
	searcher: Searcher<UnifiedMarket>;
}

const cache = new WeakMap<readonly UnifiedMarket[], CachedCatalogSearch>();

export function getMarketSelectorSearcher(
	catalog: readonly UnifiedMarket[],
	annotations: PerpConciseAnnotationsResponse | undefined,
	locale: string,
) {
	const cached = cache.get(catalog);
	if (cached && cached.annotations === annotations && cached.locale === locale) return cached.searcher;

	const byName = new Map(annotations);
	const searcher = createSearcher([...catalog], {
		...marketSearchConfig,
		fields: {
			...marketSearchConfig.fields,
			annotationDisplayName: { extract: (market) => byName.get(market.name)?.displayName, weight: 1.8 },
			annotationKeywords: { extract: (market) => byName.get(market.name)?.keywords, weight: 1 },
		},
	});
	cache.set(catalog, { annotations, locale, searcher });
	return searcher;
}

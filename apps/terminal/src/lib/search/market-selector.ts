import type { PerpConciseAnnotationsResponse } from "@nktkas/hyperliquid";
import type { UnifiedMarket } from "@sairn/hl-react";
import { marketSearchConfig } from "@/config/search";
import { createSearcher, type SearchConfig, type Searcher } from "@/lib/search";

interface CachedCatalogSearch {
	annotations: PerpConciseAnnotationsResponse | undefined;
	locale: string;
	searcher: Searcher<UnifiedMarket>;
}

function createCatalogSearchCache(
	getConfig: (annotations: PerpConciseAnnotationsResponse | undefined) => SearchConfig<UnifiedMarket>,
) {
	const cache = new WeakMap<readonly UnifiedMarket[], CachedCatalogSearch>();
	return (
		catalog: readonly UnifiedMarket[],
		annotations: PerpConciseAnnotationsResponse | undefined,
		locale: string,
	) => {
		const cached = cache.get(catalog);
		if (cached && cached.annotations === annotations && cached.locale === locale) return cached.searcher;

		const searcher = createSearcher([...catalog], getConfig(annotations));
		cache.set(catalog, { annotations, locale, searcher });
		return searcher;
	};
}

export const getMarketSelectorSearcher = createCatalogSearchCache((annotations) => {
	const byName = new Map(annotations);
	return {
		...marketSearchConfig,
		fields: {
			...marketSearchConfig.fields,
			annotationDisplayName: { extract: (market) => byName.get(market.name)?.displayName, weight: 1.8 },
			annotationKeywords: { extract: (market) => byName.get(market.name)?.keywords, weight: 1 },
		},
	};
});

const commandMenuCache = createCatalogSearchCache(() => marketSearchConfig);

export function getCommandMenuSearcher(catalog: readonly UnifiedMarket[], locale: string) {
	return commandMenuCache(catalog, undefined, locale);
}

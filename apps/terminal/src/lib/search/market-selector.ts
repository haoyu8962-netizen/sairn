import type { PerpConciseAnnotationsResponse } from "@nktkas/hyperliquid";
import type { UnifiedMarket } from "@sairn/hl-react";
import { marketSearchConfig } from "@/config/search";
import { createSearcher, type SearchConfig, type Searcher, type SearchResult } from "@/lib/search";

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

const MARKET_IDENTITY_FIELDS: ReadonlySet<string> = new Set([
	"baseCoin",
	"pairName",
	"name",
	"baseTokenName",
	"annotationDisplayName",
]);
const MARKET_DESCRIPTION_FIELDS: ReadonlySet<string> = new Set(["baseTokenFullName", "annotationKeywords"]);

/**
 * Groups selector hits by how closely they name the market: 0 is the market itself, 1 a name that starts
 * with the query or a full description match, 2 any other textual hit, 3 a typo-tolerant guess. The active
 * column sort orders markets inside a group, so a hit on the quote token or the dex never outranks a name.
 */
export function getMarketMatchTier({ matches }: Pick<SearchResult<UnifiedMarket>, "matches">): number {
	const match = matches[0];
	if (!match || match.type === "fuzzy") return 3;
	const isIdentity = MARKET_IDENTITY_FIELDS.has(match.field);
	if (match.type === "exact" && isIdentity) return 0;
	if (match.type === "exact" && MARKET_DESCRIPTION_FIELDS.has(match.field)) return 1;
	if (match.type === "prefix" && isIdentity) return 1;
	return 2;
}

const commandMenuCache = createCatalogSearchCache(() => marketSearchConfig);

export function getCommandMenuSearcher(catalog: readonly UnifiedMarket[], locale: string) {
	return commandMenuCache(catalog, undefined, locale);
}

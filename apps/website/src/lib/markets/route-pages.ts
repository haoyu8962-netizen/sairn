// Which generated pages the market routes build (shared contract §15: every route takes its pages by page.provider).
// Pure, so node tests run it; routes.ts calls it with the build's publication. Another provider's page is never built
// here, whatever its type or key: B's fixture provider reports market pages (markets/fixture-alpha) that B's own
// fixture route renders, and a key or type filter alone would let two routes claim one URL.

import type { Publication, ResolvedPage } from "../publication/types.ts";

/** Work package D's providers: providers/markets.ts and providers/markets-fixtures.ts. */
export const MARKET_PROVIDERS: ReadonlySet<string> = new Set(["markets", "markets-fixtures"]);

export function ownedByMarkets(page: ResolvedPage): boolean {
	return MARKET_PROVIDERS.has(page.provider);
}

/** The generated pages of D's providers that pass `match`. */
export function marketRoutePages(publication: Publication, match: (page: ResolvedPage) => boolean): ResolvedPage[] {
	return publication.generatedPages().filter((page) => ownedByMarkets(page) && match(page));
}

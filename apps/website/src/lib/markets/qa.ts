// Market Q&A by contract and locale (shared contract §5): one market-qa file per market and language. Pure, so the
// build (site-qa.ts) and node tests use the same lookup.

import type { MarketQaFile, MarketQaLookup } from "./catalog.ts";

/** The lookup over `files`; two files for one market in one language fail. */
export function marketQaLookup(files: readonly MarketQaFile[]): MarketQaLookup {
	const byMarket = new Map<string, MarketQaFile>();
	for (const file of files) {
		const id = `${file.market}|${file.locale}`;
		if (byMarket.has(id)) throw new Error(`two market-qa files answer ${file.market} in ${file.locale}`);
		byMarket.set(id, file);
	}
	return (coin, locale) => byMarket.get(`${coin}|${locale}`) ?? null;
}

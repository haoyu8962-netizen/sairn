import { createMarketCatalogState, type MarketCatalogQuery } from "@/lib/hyperliquid/markets/market-catalog-state";

const pausedQuery = {
	data: undefined,
	status: "pending",
	fetchStatus: "paused",
	error: null,
	isStale: true,
	refetch: async () => undefined,
} satisfies MarketCatalogQuery<undefined>;

export const pausedCatalog = createMarketCatalogState({
	isRestoring: false,
	hasUsableMarkets: false,
	queries: { spotMeta: pausedQuery, perpDexs: pausedQuery, allPerpMetas: pausedQuery },
});

function idleQuery<T>(data: T): MarketCatalogQuery<T> {
	return { data, status: "success", fetchStatus: "idle", error: null, isStale: false, refetch: async () => undefined };
}

export const partialCatalog = createMarketCatalogState({
	isRestoring: false,
	hasUsableMarkets: true,
	queries: {
		spotMeta: idleQuery({ tokens: [], universe: [] }),
		perpDexs: idleQuery([null]),
		allPerpMetas: idleQuery([
			{
				universe: [{ name: "BTC", szDecimals: 5, maxLeverage: 40, marginTableId: 0 }],
				marginTables: [],
				collateralToken: 0,
			},
		]),
	},
});

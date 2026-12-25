/** The page's market price stream before its first frame; the fixtures that render account views open no connection. */
export function useFastMarketPrices() {
	return { data: undefined, status: "active", error: null, isStale: false, isAvailable: true };
}

import { useMemo } from "react";
import { HL_ALL_DEXS } from "@/config/app";
import { addSpotMarketPriceAliases } from "@/domain/trade/balances";
import { getFastMarketMids } from "@/domain/trade/market-price";
import { type AssetAvailabilityStatus, getStreamAvailabilityStatus } from "@/domain/trade/order/availability";
import { useMarkets, useSubscription } from "@/lib/hyperliquid";
import { useFastMarketPrices } from "@/lib/hyperliquid/hooks/use-fast-market-prices";
import { isSpotMetaValid } from "@/lib/hyperliquid/markets/market-catalog-state";
import type { MarketsContextValue } from "@/lib/hyperliquid/markets/use-markets";

interface SpotTokenUsdPriceState {
	prices: Record<string, string>;
	status: AssetAvailabilityStatus;
}

/**
 * Token prices come from the market price stream the page already keeps open, so a view that is shown again
 * finds them at once. `allMids` sends no snapshot on subscribing and a frame only about every twelve seconds;
 * it is the fallback for a page that cannot use that stream.
 */
export function useSpotTokenUsdPriceState(enabled: boolean): SpotTokenUsdPriceState {
	const markets = useMarkets();
	const fastPrices = useFastMarketPrices(enabled);
	const allMids = useSubscription("allMids", { dex: HL_ALL_DEXS }, { enabled: enabled && !fastPrices.isAvailable });
	const { status, isStale } = fastPrices.isAvailable ? fastPrices : allMids;
	const fastCtxs = fastPrices.isAvailable ? fastPrices.data : undefined;
	const fallbackMids = fastPrices.isAvailable ? undefined : allMids.data?.mids;
	const mids = useMemo(() => getFastMarketMids(fastCtxs) ?? fallbackMids, [fastCtxs, fallbackMids]);
	const prices = useMemo(() => addSpotMarketPriceAliases(mids, markets.spot) ?? {}, [mids, markets.spot]);
	const streamStatus = getStreamAvailabilityStatus({
		isConnected: enabled,
		hasData: mids !== undefined,
		subscriptionStatus: status,
		isStale,
	});

	return { prices, status: streamStatus === "success" ? getSpotCatalogStatus(markets) : streamStatus };
}

/**
 * A spot token's USD price comes from its market's mid, found through the spot catalog. Until the
 * catalog has loaded, a token without a price may simply be one whose market is not known yet, so the
 * prices count as current only once the catalog is ready; a failed catalog leaves them unavailable.
 */
function getSpotCatalogStatus(markets: MarketsContextValue): AssetAvailabilityStatus {
	if (markets.error) return "error";
	if (markets.isLoading) return "loading";
	return isSpotMetaValid(markets.catalogQueries.spotMeta.data) ? "success" : "error";
}

export function useSpotTokenUsdPrices(enabled: boolean): Record<string, string> {
	return useSpotTokenUsdPriceState(enabled).prices;
}

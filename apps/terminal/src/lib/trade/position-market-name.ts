import type { UnifiedMarket } from "@/lib/hyperliquid";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";

/**
 * The name a position dialog gives a position's market: the catalog name with its HIP-3 deployer (`TSLA (xyz)`), so
 * two deployers' markets on the same base stay distinct. For a listed market the position rows and cards write the
 * same name (`getPositionRowMarketName`). Before the catalog knows the market, the base of the protocol coin stands in
 * for its name.
 */
export function getPositionMarketName(market: UnifiedMarket | undefined, coin: string, dex: string): string {
	const label = market ? getMarketListLabel(market, coin) : (coin.split(":").pop() ?? coin);
	const dexLabel = getMarketDexLabel(market) ?? (dex || null);
	return dexLabel ? `${label} (${dexLabel})` : label;
}

/**
 * The name a desktop position row gives its market in its action names, as the phone position card writes it: the
 * label the row's market pill shows (`getMarketListLabel`, the protocol coin `xyz:TSLA` until the catalog knows the
 * market) with its HIP-3 deployer, so each name contains that label and two deployers' markets on the same base stay
 * distinct. For a listed market it equals `getPositionMarketName`.
 */
export function getPositionRowMarketName(market: UnifiedMarket | undefined, coin: string, dex: string): string {
	const label = getMarketListLabel(market, coin);
	const dexLabel = getMarketDexLabel(market) ?? (dex || null);
	return dexLabel ? `${label} (${dexLabel})` : label;
}

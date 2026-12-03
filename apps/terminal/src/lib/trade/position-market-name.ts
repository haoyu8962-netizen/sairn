import type { UnifiedMarket } from "@/lib/hyperliquid";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";

/**
 * The name a position's market takes in the desktop row's action names, on the phone position card and in the
 * position dialogs: the catalog name with its HIP-3 deployer (`TSLA (xyz)`), so two deployers' markets on the
 * same base stay distinct. Before the catalog knows the market, the base of the protocol coin stands in for its name.
 */
export function getPositionMarketName(market: UnifiedMarket | undefined, coin: string, dex: string): string {
	const label = market ? getMarketListLabel(market, coin) : (coin.split(":").pop() ?? coin);
	const dexLabel = getMarketDexLabel(market) ?? (dex || null);
	return dexLabel ? `${label} (${dexLabel})` : label;
}

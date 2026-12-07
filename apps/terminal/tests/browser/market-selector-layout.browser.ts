import type { MarketsContextValue } from "@/lib/hyperliquid/markets/use-markets";

const EMPTY_MARKETS = {
	getMarket: () => undefined,
	getToken: () => undefined,
} as unknown as MarketsContextValue;

export function useMarkets(): MarketsContextValue {
	return EMPTY_MARKETS;
}

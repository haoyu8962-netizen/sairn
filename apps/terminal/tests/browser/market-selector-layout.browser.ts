import { useSyncExternalStore } from "react";
import type { MarketRow } from "@/components/trade/chart/token-selector-categories";

/**
 * Stand-ins for the market catalog and the info client of the market selector fixture. The real
 * `TokenSelectorPopup`, `useTokenSelector`, `TokenSelectorContent` and rows render; only the catalog
 * (`@/lib/hyperliquid`, `@/lib/hyperliquid/markets/use-markets`) and `@sairn/hl-react`'s `useInfo`
 * (perp annotations) are replaced.
 */

let markets: MarketRow[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function getMarkets() {
	return markets;
}

export function setFixtureMarkets(next: MarketRow[]) {
	markets = next;
	for (const listener of listeners) listener();
}

function noop() {
	return undefined;
}

export function useMarkets() {
	const all = useSyncExternalStore(subscribe, getMarkets);
	return { all, getMarket: (name: string) => all.find((market) => market.name === name), getToken: noop };
}

export function useMarketsInfo() {
	const all = useSyncExternalStore(subscribe, getMarkets);
	return {
		markets: all,
		perpMarkets: all.filter((market) => market.kind === "perp"),
		spotMarkets: all.filter((market) => market.kind === "spot"),
		builderPerpMarkets: {},
		isLoading: false,
		error: null,
		catalogState: undefined,
		retryMarketCatalog: noop,
		getMarketInfo: noop,
	};
}

export function useInfo() {
	return { data: [], isPending: false, isFetching: false, isError: false, refetch: noop };
}

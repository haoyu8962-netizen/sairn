import type { PositionMarketCloseRef } from "@/components/trade/positions/position-dialog-types";
import { usePositionMarketCloseActions } from "@/stores/use-global-modal-store";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
	ORDER_FEE_RATE_MAKER,
	ORDER_FEE_RATE_SPOT_MAKER,
	ORDER_FEE_RATE_SPOT_TAKER,
	ORDER_FEE_RATE_TAKER,
} from "@/config/trade";
import {
	useGeoRestriction as useFixtureGeoRestriction,
	useInfo as useFixtureInfo,
	useMarkets as useFixtureMarkets,
	useMarketsInfo as useFixtureMarketsInfo,
} from "./account-tables.browser";

export * from "../../src/lib/hyperliquid/index";
export * from "../../src/hooks/trade/use-account-overview";
export * from "../../src/hooks/trade/use-deposit-availability";
export * from "../../src/hooks/trade/use-funds-action-availability";
export * from "../../src/hooks/trade/use-market-navigation";
export * from "../../src/hooks/trade/use-position-market-close-action";
export * from "../../src/hooks/trade/use-position-close-all-action";
export * from "../../src/hooks/trade/use-twap-cancel";
export * from "../../src/hooks/trade/use-twap-history";
export * from "../../src/hooks/trade/use-twap-slice-fills";
export * from "../../src/hooks/trade/use-twap-fill-history-csv";
export * from "../../src/hooks/trade/use-user-fills";
export * from "../../src/hooks/trade/use-trade-history";
export * from "../../src/hooks/trade/use-historical-orders";
export * from "../../src/hooks/trade/use-order-history";
export * from "../../src/hooks/trade/use-funding-history";
export * from "../../src/hooks/trade/use-user-funding";
export * from "../../src/hooks/trade/use-history-csv-export";
export { OWNER, getFixtureDefaultBalances, useWalletSession, useHyperliquid, useHyperliquidOptional, useMarkets, useSelectedMarketInfo, useUserPositions, useSubscription, useExchange, useTradingStatus, useLegalStatus, useTermsAcceptance, classifyLegalStatusError, getAccountLedgerRefreshKey, getExplorerTxUrl, getInfoClient, getSubscriptionClient, useAccountOverview, useDepositAvailability, useFundsActionAvailability, useMarketNavigation, usePositionCloseAllAction, useTwapCancel, useTwapHistory, useTwapSliceFills, useTwapFillHistoryCsv, useUserFills, useTradeHistory, useHistoricalOrders, useOrderHistory, useFundingHistory, useUserFunding, useFundingHistoryCsvExport, useHistoricalOrdersCsvExport, useUserFillsCsvExport } from "./account-tables.browser";

/** Opens the real Market Close confirmation session (the account-tables fixture only needs a no-op). */
export function usePositionMarketCloseAction() {
	const actions = usePositionMarketCloseActions();
	return {
		open: (position: PositionMarketCloseRef) => actions.open(position, "confirmation"),
		pendingAssetId: null,
	};
}

export function useSpotTokens() {
	const { tokens } = useFixtureMarkets();
	return {
		tokens,
		isLoading: false,
		error: null,
		getToken: (coin: string) => tokens.find((token) => token.name === coin),
	};
}

export function useTradingGuard() {
	return {
		isReady: true,
		isEnabling: false,
		needsTrading: false,
		needsOwnerApproval: false,
		enableTrading: () => {},
		guardAction: () => {},
		error: null,
		clearError: () => {},
	};
}

/** The default fee rates, without the account's `userFees` request (which needs the Hyperliquid transport). */
export function useFeeRates(marketKind?: string) {
	if (marketKind === "spot") return { takerRate: ORDER_FEE_RATE_SPOT_TAKER, makerRate: ORDER_FEE_RATE_SPOT_MAKER };
	return { takerRate: ORDER_FEE_RATE_TAKER, makerRate: ORDER_FEE_RATE_MAKER };
}

export function useMarketFeeRates(market: { kind?: string } | undefined) {
	return useFeeRates(market?.kind);
}

/** Spot markets with their fixture mark prices, so the Spot Swap dialog finds the HYPE/USDC pair (`@107`). */
export function useMarketsInfo() {
	const info = useFixtureMarketsInfo();
	const { spot } = useFixtureMarkets();
	return {
		...info,
		spotMarkets: spot.flatMap((market) => {
			const live = info.getMarketInfo(market.name);
			return live ? [live] : [];
		}),
	};
}

const SWAP_BOOK_COIN = "@107";
let swapAskDepth = "500";
const swapBookListeners = new Set<() => void>();

function subscribeSwapBook(listener: () => void) {
	swapBookListeners.add(listener);
	return () => swapBookListeners.delete(listener);
}

function getSwapAskDepth() {
	return swapAskDepth;
}

/**
 * Tests change the HYPE/USDC ask depth through `window.__localeDialogsFixture.setSwapAskDepth`, so the Spot Swap
 * quote can turn partial (docs/confirmation-surfaces.md: warnings that hold together are shown together; the Swap
 * button still moves 33px when one appears, pending an operator decision).
 */
Object.assign(window, {
	__localeDialogsFixture: {
		setSwapAskDepth(size: string) {
			swapAskDepth = size;
			for (const listener of swapBookListeners) listener();
		},
	},
});

export function useInfo(method?: string, params?: { coin?: string }) {
	const askDepth = useSyncExternalStore(subscribeSwapBook, getSwapAskDepth);
	const info = useFixtureInfo(method);
	const isSwapBook = method === "l2Book" && params?.coin === SWAP_BOOK_COIN;
	const [receivedAt, setReceivedAt] = useState(0);
	useEffect(() => {
		if (!isSwapBook) return;
		const poll = () => setReceivedAt(Date.now());
		poll();
		const timer = setInterval(poll, 3_000);
		return () => clearInterval(timer);
	}, [isSwapBook]);
	if (!isSwapBook || receivedAt === 0) return info;
	return {
		...info,
		data: {
			coin: SWAP_BOOK_COIN,
			time: receivedAt,
			levels: [[{ px: "34.55", sz: "500", n: 3 }], [{ px: "34.57", sz: askDepth, n: 3 }]],
		},
		dataUpdatedAt: receivedAt,
		fetchStatus: "idle",
		isSuccess: true,
		status: "success",
	};
}

/** `?geo=restricted` puts the fixture in a restricted region, for the Spot Swap warning combinations. */
export function useGeoRestriction() {
	const geo = useFixtureGeoRestriction();
	if (new URLSearchParams(location.search).get("geo") !== "restricted") return geo;
	return { ...geo, actionsBlocked: true, tradeRestricted: true };
}

import type { PositionMarketCloseRef } from "@/components/trade/positions/position-dialog-types";
import { usePositionMarketCloseActions } from "@/stores/use-global-modal-store";
import { useMarkets as useFixtureMarkets } from "./account-tables.browser";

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
export { OWNER, getFixtureDefaultBalances, useWalletSession, useGeoRestriction, useHyperliquid, useHyperliquidOptional, useMarkets, useMarketsInfo, useSelectedMarketInfo, useUserPositions, useSubscription, useInfo, useExchange, useTradingStatus, useLegalStatus, useTermsAcceptance, classifyLegalStatusError, getAccountLedgerRefreshKey, getExplorerTxUrl, getInfoClient, getSubscriptionClient, parseAssetId, useAccountOverview, useDepositAvailability, useFundsActionAvailability, useMarketNavigation, usePositionCloseAllAction, useTwapCancel, useTwapHistory, useTwapSliceFills, useTwapFillHistoryCsv, useUserFills, useTradeHistory, useHistoricalOrders, useOrderHistory, useFundingHistory, useUserFunding, useFundingHistoryCsvExport, useHistoricalOrdersCsvExport, useUserFillsCsvExport } from "./account-tables.browser";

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

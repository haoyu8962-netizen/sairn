import { useMemo } from "react";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import type { AccountModeSetupKind } from "@/domain/trade/account-mode-setup";
import {
	type BalanceRow,
	getManualPerpBalanceRows,
	getMarketQuoteToken,
	getPerpBalanceRows,
	getPerpDexAccounts,
	getSpotBalanceRows,
	isQuoteBalanceSharedWithPerps,
} from "@/domain/trade/balances";
import { getDirectionalAvailableToTrade } from "@/domain/trade/order/availability";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useMarkets } from "@/lib/hyperliquid";
import { useOrderSide } from "@/stores/use-order-entry-store";
import { type AccountAbstraction, isSupportedAccountAbstraction, useSelectedDexBalances } from "./use-account-balances";
import { useAccountModeSetupKind } from "./use-account-mode-setup";
import { useActiveAssetData } from "./use-active-asset-data";
import { useSpotTokenUsdPriceState } from "./use-spot-token-usd-prices";

interface BalanceRowsState {
	accountAbstraction: AccountAbstraction;
	accountDataReady: boolean;
	accountModeReady: boolean;
	accountModeSetup: AccountModeSetupKind;
	balances: BalanceRow[];
	hasAllDexsSnapshot: boolean;
	hasError: boolean;
	internalTransfersEnabled: boolean;
	isConnected: boolean;
	isDataReady: boolean;
	isDataStale: boolean;
	isLoading: boolean;
	isPending: boolean;
	/** For the shared row and the main DEX's row: a HIP-3 DEX's row never offers funds actions. */
	perpFundsActionsEnabled: boolean;
	perpBalances: BalanceRow[];
	showBalanceAccountType: boolean;
	spotBalanceRows: BalanceRow[];
}

export function useBalanceRows(): BalanceRowsState {
	const { address, isConnected } = useWalletSession();
	const side = useOrderSide();
	const { data: activeAssetData, market, status: activeAssetStatus } = useActiveAssetData();
	const { builderPerp } = useMarkets();
	const {
		dex,
		allDexClearinghouseStates,
		hasAllDexsSnapshot,
		marginSummary,
		perpSummary,
		spotBalances,
		accountAbstraction,
		withdrawable,
		spotStateStatus,
		perpStateStatus,
		isDataStale,
		isLoading,
		hasError,
	} = useSelectedDexBalances();
	const { prices: tokenUsdPrices, status: tokenUsdPriceStatus } = useSpotTokenUsdPriceState(isConnected);
	const tokenUsdPricesReady = tokenUsdPriceStatus === "success";
	const isPerpMarket = market?.kind === "perp" || market?.kind === "builderPerp";
	const isSpotMarket = market?.kind === "spot";
	const perpQuoteToken = isPerpMarket ? getMarketQuoteToken(market) : DEFAULT_QUOTE_TOKEN;
	const tradeAvailable = isSpotMarket
		? undefined
		: isPerpMarket && activeAssetStatus === "success"
			? getDirectionalAvailableToTrade(activeAssetData?.availableToTrade, side)
			: null;
	const accountModeReady = isSupportedAccountAbstraction(accountAbstraction);
	const accountModeSetup = useAccountModeSetupKind(accountAbstraction, address);
	const isManualAccount = accountAbstraction === "disabled";
	const isMainDexMissing =
		isManualAccount &&
		dex !== "" &&
		perpStateStatus === "success" &&
		!allDexClearinghouseStates.some(([entryDex]) => entryDex === "");
	const accountDataReady =
		perpStateStatus === "success" && spotStateStatus === "success" && !hasError && !isMainDexMissing;
	const isDataReady =
		!hasError &&
		!isLoading &&
		!isDataStale &&
		(accountModeReady || accountModeSetup === "awaiting-funds") &&
		accountDataReady;
	const isPending = isLoading || isMainDexMissing || (!accountModeReady && accountModeSetup === "pending");
	const quoteBalanceShared = isQuoteBalanceSharedWithPerps(accountAbstraction);

	const collateralTokenByDex = useMemo(
		() =>
			new Map([
				["", DEFAULT_QUOTE_TOKEN],
				...builderPerp.flatMap((entry): [string, string][] =>
					entry.quoteToken ? [[entry.dex, entry.quoteToken.name]] : [],
				),
			]),
		[builderPerp],
	);
	const perpBalances = useMemo(() => {
		if (!isManualAccount) {
			return getPerpBalanceRows(perpSummary, spotBalances, accountAbstraction, withdrawable, {
				marginSummary,
				quoteToken: perpQuoteToken,
				tokenUsdPrices,
				tokenUsdPricesReady,
				tradeAvailable,
			});
		}
		return getManualPerpBalanceRows({
			accounts: getPerpDexAccounts({ allDexClearinghouseStates, dex, marginSummary, perpSummary, withdrawable }),
			collateralTokenByDex,
			selectedDex: dex,
			tokenUsdPrices,
			tokenUsdPricesReady,
			tradeAvailable,
		});
	}, [
		accountAbstraction,
		allDexClearinghouseStates,
		collateralTokenByDex,
		dex,
		isManualAccount,
		marginSummary,
		tokenUsdPrices,
		tokenUsdPricesReady,
		perpSummary,
		perpQuoteToken,
		spotBalances,
		tradeAvailable,
		withdrawable,
	]);
	const spotBalanceRows = useMemo(
		() => getSpotBalanceRows(spotBalances, accountAbstraction, tokenUsdPrices, perpQuoteToken, tokenUsdPricesReady),
		[accountAbstraction, perpQuoteToken, spotBalances, tokenUsdPrices, tokenUsdPricesReady],
	);
	const balances = useMemo(() => [...perpBalances, ...spotBalanceRows], [perpBalances, spotBalanceRows]);

	return {
		accountAbstraction,
		accountDataReady,
		accountModeReady,
		accountModeSetup,
		balances,
		hasAllDexsSnapshot: Boolean(hasAllDexsSnapshot),
		hasError,
		internalTransfersEnabled: accountDataReady && accountModeReady && !quoteBalanceShared,
		isConnected,
		isDataReady,
		isDataStale,
		isLoading,
		isPending,
		perpFundsActionsEnabled: accountDataReady && accountModeReady,
		perpBalances,
		showBalanceAccountType: accountModeReady && !quoteBalanceShared,
		spotBalanceRows,
	};
}

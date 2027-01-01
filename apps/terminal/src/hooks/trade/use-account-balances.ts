import type { AllDexsClearinghouseStateWsEvent, SpotStateWsEvent, WebData3WsEvent } from "@nktkas/hyperliquid";
import { useMemo } from "react";
import { getPositionDex } from "@/domain/market";
import { isSupportedAccountAbstraction, type SupportedAccountAbstraction } from "@/domain/trade/account-abstraction";
import { getOpenInterestCappedCoins } from "@/domain/trade/open-interest-cap";
import { type AssetAvailabilityStatus, getStreamAvailabilityStatus } from "@/domain/trade/order/availability";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { getAccountLedgerRefreshKey, useInfo, useSubscription } from "@/lib/hyperliquid";
import { useSelectedMarketInfo } from "@/lib/hyperliquid/hooks/useMarketsInfo";

type RawClearinghouseState = AllDexsClearinghouseStateWsEvent["clearinghouseStates"][number][1];
type RawSpotState = SpotStateWsEvent["spotState"];

export type MarginSummary = RawClearinghouseState["marginSummary"];
export type PerpSummary = RawClearinghouseState["crossMarginSummary"];
export type PerpPosition = RawClearinghouseState["assetPositions"][number];
export type SpotBalance = RawSpotState["balances"][number];
export type TokenSpotBalance = Extract<SpotBalance, { token: number }>;
export type SpotAvailableAfterMaintenance = NonNullable<RawSpotState["tokenToAvailableAfterMaintenance"]>;
export type AccountAbstraction =
	| NonNullable<WebData3WsEvent["userState"]["abstraction"]>
	| "unifiedAccount"
	| "portfolioMargin"
	| "disabled"
	| "default"
	| "dexAbstraction"
	| "unknown"
	| null;

export { isSupportedAccountAbstraction, type SupportedAccountAbstraction };

export interface AccountBalances {
	dex: string;
	allDexClearinghouseStates: AllDexsAccountState["clearinghouseStates"];
	hasAllDexsSnapshot: boolean;
	hasSpotStateSnapshot: boolean;
	hasOwnerBalanceSnapshots: boolean;
	marginSummary: MarginSummary | null;
	perpSummary: PerpSummary | null;
	perpPositions: PerpPosition[];
	spotBalances: SpotBalance[];
	spotEvmEscrows?: RawSpotState["evmEscrows"];
	spotAvailableAfterMaintenance: SpotAvailableAfterMaintenance;
	portfolioMarginRatio: string | null;
	accountAbstraction: AccountAbstraction;
	perpsAtOpenInterestCap: readonly string[] | null;
	withdrawable: string;
	crossMaintenanceMarginUsed: string;
	spotStateStatus: AssetAvailabilityStatus;
	perpStateStatus: AssetAvailabilityStatus;
	spotStateReceivedAt: number | undefined;
	perpStateReceivedAt: number | undefined;
	isPerpStateStale: boolean;
	isSpotStateStale: boolean;
	isDataStale: boolean;
	isLoading: boolean;
	hasError: boolean;
	/** The same states without the selected DEX's REST answer, for a list that does not show that DEX's account. */
	snapshotAvailability: Pick<AllDexsAccountState, "perpStateStatus" | "isDataStale" | "isLoading" | "hasError">;
}

const DEX_FALLBACK_REFETCH_INTERVAL_MS = 10_000;
const DEX_FALLBACK_STALE_TIME_MS = 30_000;

const EMPTY_SPOT_BALANCES: SpotBalance[] = [];
const EMPTY_PERP_POSITIONS: PerpPosition[] = [];
const EMPTY_SPOT_AVAILABLE_AFTER_MAINTENANCE: SpotAvailableAfterMaintenance = [];

export function isTokenSpotBalance(balance: SpotBalance): balance is TokenSpotBalance {
	return "token" in balance && typeof balance.token === "number";
}

function normalizeDex(dex: string | null | undefined): string {
	return dex ?? "";
}

export function normalizeAccountAbstraction(value: unknown): AccountAbstraction {
	if (value === "unifiedAccount") return "unifiedAccount";
	if (value === "portfolioMargin") return "portfolioMargin";
	if (value === "disabled") return "disabled";
	if (value === "default") return "default";
	if (value === "dexAbstraction") return "dexAbstraction";
	return value === undefined ? null : "unknown";
}

export function resolveAccountAbstraction(infoValue: unknown, webDataValue: unknown): AccountAbstraction {
	const infoAbstraction = normalizeAccountAbstraction(infoValue);
	const webDataAbstraction = normalizeAccountAbstraction(webDataValue);
	if (infoAbstraction !== null && webDataAbstraction !== null && infoAbstraction !== webDataAbstraction) {
		return "unknown";
	}
	return infoAbstraction ?? webDataAbstraction;
}

export function useUserAbstraction(user: string | undefined, enabled: boolean) {
	return useInfo(
		"userAbstraction",
		{ user: user ?? "" },
		{
			enabled: enabled && !!user,
			refetchInterval: enabled && user ? 30_000 : false,
			refetchIntervalInBackground: false,
			refetchOnWindowFocus: true,
			staleTime: 30_000,
			retry: 1,
			select: normalizeAccountAbstraction,
		},
	);
}

export interface AllDexsAccountState {
	clearinghouseStates: AllDexsClearinghouseStateWsEvent["clearinghouseStates"];
	hasAllDexsSnapshot: boolean;
	hasSpotStateSnapshot: boolean;
	hasOwnerBalanceSnapshots: boolean;
	spotBalances: SpotBalance[];
	spotEvmEscrows?: RawSpotState["evmEscrows"];
	spotAvailableAfterMaintenance: SpotAvailableAfterMaintenance;
	portfolioMarginRatio: string | null;
	accountAbstraction: AccountAbstraction;
	perpsAtOpenInterestCap: readonly string[] | null;
	spotStateStatus: AssetAvailabilityStatus;
	perpStateStatus: AssetAvailabilityStatus;
	spotStateReceivedAt: number | undefined;
	perpStateReceivedAt: number | undefined;
	isPerpStateStale: boolean;
	isSpotStateStale: boolean;
	isDataStale: boolean;
	isLoading: boolean;
	hasError: boolean;
}

export function useAllDexsAccountState(): AllDexsAccountState {
	const { address, isConnected, isResolving } = useWalletSession();
	const enabled = isConnected && !!address;

	const { data: ledgerEvent } = useSubscription("userNonFundingLedgerUpdates", { user: address ?? "" }, { enabled });
	const ledgerRefreshKey = getAccountLedgerRefreshKey(ledgerEvent);

	const {
		data: webData3Event,
		status: webData3Status,
		isStale: isWebData3Stale,
	} = useSubscription("webData3", { user: address ?? "0x0" }, { enabled, refreshKey: ledgerRefreshKey });
	const { data: infoAccountAbstraction, status: accountAbstractionStatus } = useUserAbstraction(address, enabled);

	const accountAbstraction = resolveAccountAbstraction(infoAccountAbstraction, webData3Event?.userState.abstraction);
	const accountRefreshKey = [ledgerRefreshKey, accountAbstraction].filter(Boolean).join(":") || undefined;
	const {
		data: clearinghouseEvent,
		status: perpStatus,
		isStale: isPerpStateStale,
		lastMessageAt: perpStateReceivedAt,
	} = useSubscription("allDexsClearinghouseState", { user: address ?? "" }, { enabled, refreshKey: accountRefreshKey });
	const {
		data: spotEvent,
		status: spotStatus,
		isStale: isSpotStateStale,
		lastMessageAt: spotStateReceivedAt,
	} = useSubscription(
		"spotState",
		{ user: address ?? "0x0" },
		{
			enabled,
			refreshKey: ledgerRefreshKey,
		},
	);
	const spotState = spotEvent?.spotState;
	const portfolioMarginRatio = spotState?.portfolioMarginRatio ?? null;
	const spotAvailableAfterMaintenance = useMemo(
		() => spotState?.tokenToAvailableAfterMaintenance ?? EMPTY_SPOT_AVAILABLE_AFTER_MAINTENANCE,
		[spotState?.tokenToAvailableAfterMaintenance],
	);
	const spotBalances = spotState?.balances ?? EMPTY_SPOT_BALANCES;

	if (!enabled) {
		return {
			clearinghouseStates: [],
			hasAllDexsSnapshot: false,
			hasSpotStateSnapshot: false,
			hasOwnerBalanceSnapshots: false,
			spotBalances: EMPTY_SPOT_BALANCES,
			spotAvailableAfterMaintenance: EMPTY_SPOT_AVAILABLE_AFTER_MAINTENANCE,
			portfolioMarginRatio: null,
			accountAbstraction: null,
			perpsAtOpenInterestCap: null,
			spotStateStatus: "idle",
			perpStateStatus: "idle",
			spotStateReceivedAt: undefined,
			perpStateReceivedAt: undefined,
			isPerpStateStale: false,
			isSpotStateStale: false,
			isDataStale: false,
			isLoading: false,
			hasError: false,
		};
	}

	// Empty fallback arrays cannot prove the owner's account is empty.
	const owner = address.toLowerCase();
	const hasOwnerBalanceSnapshots =
		!isResolving &&
		clearinghouseEvent?.user?.toLowerCase() === owner &&
		spotEvent?.user?.toLowerCase() === owner &&
		Array.isArray(clearinghouseEvent.clearinghouseStates) &&
		Array.isArray(spotState?.balances);
	const clearinghouseStates = clearinghouseEvent?.clearinghouseStates ?? [];
	const accountAbstractionLoading =
		accountAbstraction === null &&
		(accountAbstractionStatus === "pending" || webData3Status === "subscribing" || webData3Status === "idle");

	const spotStateStatus = getStreamAvailabilityStatus({
		isConnected: enabled,
		hasData: !!spotState,
		subscriptionStatus: spotStatus,
		isStale: isSpotStateStale,
	});
	const perpStateStatus = getStreamAvailabilityStatus({
		isConnected: enabled,
		hasData: clearinghouseEvent !== undefined,
		subscriptionStatus: perpStatus,
		isStale: isPerpStateStale,
	});
	const isSpotStateLoading = spotStateStatus === "loading";
	const isLoading = perpStateStatus === "loading" || accountAbstractionLoading || isSpotStateLoading;
	const hasAccountAbstractionError =
		accountAbstractionStatus === "error" &&
		!isSupportedAccountAbstraction(normalizeAccountAbstraction(webData3Event?.userState.abstraction));
	const hasError = perpStateStatus === "error" || spotStateStatus === "error" || hasAccountAbstractionError;
	const perpsAtOpenInterestCap = getOpenInterestCappedCoins({
		enabled,
		user: address,
		event: webData3Event,
		status: webData3Status,
		isStale: isWebData3Stale,
	});

	return {
		clearinghouseStates,
		hasAllDexsSnapshot: clearinghouseEvent !== undefined,
		hasSpotStateSnapshot: spotEvent !== undefined,
		hasOwnerBalanceSnapshots,
		spotBalances,
		spotEvmEscrows: spotState?.evmEscrows,
		spotAvailableAfterMaintenance,
		portfolioMarginRatio,
		accountAbstraction,
		perpsAtOpenInterestCap,
		spotStateStatus,
		perpStateStatus,
		spotStateReceivedAt,
		perpStateReceivedAt,
		isPerpStateStale: perpStateStatus === "stale",
		isSpotStateStale: spotStateStatus === "stale",
		isDataStale: perpStateStatus === "stale" || spotStateStatus === "stale",
		isLoading,
		hasError,
	};
}

/** A cached answer outlives a failed or overdue refetch, so its presence alone never makes the fallback current. */
function getDexFallbackStatus(fallback: {
	isStale: boolean;
	status: "pending" | "success" | "error";
}): AssetAvailabilityStatus {
	if (fallback.status === "error") return "error";
	if (fallback.status === "pending") return "loading";
	return fallback.isStale ? "stale" : "success";
}

export function useDexBalances(dex: string | null | undefined): AccountBalances {
	const {
		clearinghouseStates,
		hasAllDexsSnapshot,
		hasSpotStateSnapshot,
		hasOwnerBalanceSnapshots,
		spotBalances,
		spotEvmEscrows,
		spotAvailableAfterMaintenance,
		portfolioMarginRatio,
		accountAbstraction,
		perpsAtOpenInterestCap,
		spotStateStatus,
		perpStateStatus: snapshotStatus,
		spotStateReceivedAt,
		perpStateReceivedAt: snapshotReceivedAt,
		isSpotStateStale,
		isDataStale: isSnapshotStale,
		isLoading,
		hasError,
	} = useAllDexsAccountState();
	const { address, isConnected } = useWalletSession();
	const enabled = isConnected && !!address;

	const selectedDex = normalizeDex(dex);
	const clearinghouseParams = selectedDex ? { user: address ?? "", dex: selectedDex } : { user: address ?? "" };
	const wsDexState = clearinghouseStates.find(([entryDex]) => entryDex === selectedDex)?.[1];
	const usesDexFallback = enabled && snapshotStatus === "success" && !wsDexState;
	const dexFallback = useInfo("clearinghouseState", clearinghouseParams, {
		enabled,
		staleTime: DEX_FALLBACK_STALE_TIME_MS,
		refetchInterval: usesDexFallback ? DEX_FALLBACK_REFETCH_INTERVAL_MS : false,
		retry: 1,
	});
	const infoDexStatus = dexFallback.status;
	const dexState = wsDexState ?? dexFallback.data;
	const perpStateStatus = usesDexFallback ? getDexFallbackStatus(dexFallback) : snapshotStatus;
	const perpStateReceivedAt = usesDexFallback ? dexFallback.dataUpdatedAt || undefined : snapshotReceivedAt;
	const isPerpStateStale = perpStateStatus === "stale";
	const marginSummary = dexState?.marginSummary ?? null;
	const perpSummary = dexState?.crossMarginSummary ?? null;
	const perpPositions = dexState?.assetPositions ?? EMPTY_PERP_POSITIONS;
	const withdrawable = dexState?.withdrawable ?? "0";
	const crossMaintenanceMarginUsed = dexState?.crossMaintenanceMarginUsed ?? "0";

	return {
		dex: selectedDex,
		allDexClearinghouseStates: clearinghouseStates,
		hasAllDexsSnapshot,
		hasSpotStateSnapshot,
		hasOwnerBalanceSnapshots,
		marginSummary,
		perpSummary,
		perpPositions,
		spotBalances,
		spotEvmEscrows,
		spotAvailableAfterMaintenance,
		portfolioMarginRatio,
		accountAbstraction,
		perpsAtOpenInterestCap,
		withdrawable,
		crossMaintenanceMarginUsed,
		spotStateStatus,
		perpStateStatus,
		spotStateReceivedAt,
		perpStateReceivedAt,
		isPerpStateStale,
		isSpotStateStale,
		isDataStale: isPerpStateStale || isSpotStateStale,
		isLoading: enabled && !dexState ? isLoading || infoDexStatus === "pending" : isLoading,
		hasError: hasError || perpStateStatus === "error" || (!dexState && infoDexStatus === "error"),
		snapshotAvailability: { perpStateStatus: snapshotStatus, isDataStale: isSnapshotStale, isLoading, hasError },
	};
}

export function useDefaultDexBalances(): AccountBalances {
	return useDexBalances("");
}

export function useSelectedDexBalances(): AccountBalances {
	const { data: market } = useSelectedMarketInfo();
	return useDexBalances(market ? getPositionDex(market) : "");
}

export { useDefaultDexBalances as useAccountBalances };

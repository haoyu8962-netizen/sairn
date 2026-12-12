import { create } from "zustand";
import {
	buildAccountLedgerRows,
	getAccountLedgerSubAccounts,
	getAccountLedgerUsdcBridge,
} from "../../src/lib/trade/account-ledger";
import { getFixtureDefaultBalances, OWNER, useSubscription as useTableSubscription } from "./account-tables.browser";

export * from "./account-tables.browser";

/**
 * State the account-control stability fixture switches at run time (docs/layout-integrity.md, 账户面板与账户页签
 * 的控件位置). The account tables keep the fixed data of account-tables.browser.tsx; only the wallet session, the
 * account mode, the bridge recovery entry and the deposits-and-withdrawals ledger change here. Nothing is sent:
 * every opened funds action and every export is recorded in `actions`.
 */
export type LedgerState = "loading" | "error" | "empty" | "rows" | "refreshing";

interface FixtureState {
	orderCount?: number;
	connected: boolean;
	ownerWallet: boolean;
	resolving: boolean;
	mode: "disabled" | "unifiedAccount";
	bridgeEntry: boolean;
	ledger: LedgerState;
	exporting: boolean;
	actions: string[];
}

export const useAccountControlFixture = create<FixtureState>(() => ({
	connected: true,
	ownerWallet: true,
	resolving: false,
	mode: "disabled",
	bridgeEntry: false,
	ledger: "loading",
	exporting: false,
	actions: [],
}));

function recordAction(action: string) {
	useAccountControlFixture.setState((state) => ({ actions: [...state.actions, action] }));
}

declare global {
	interface Window {
		__accountControl?: {
			set: (patch: Partial<Omit<FixtureState, "actions">>) => void;
			actions: () => string[];
		};
	}
}

window.__accountControl = {
	set: (patch) => useAccountControlFixture.setState(patch),
	actions: () => useAccountControlFixture.getState().actions,
};

export function useWalletSession() {
	const state = useAccountControlFixture();
	return {
		address: state.connected ? OWNER : undefined,
		authenticated: state.connected,
		hasWalletAccess: state.connected && state.ownerWallet,
		isConnected: state.connected,
		isResolving: state.resolving,
		ready: !state.resolving,
		sessionMode: state.connected ? (state.ownerWallet ? "wallet" : "agent") : null,
		user: null,
		walletAddress: state.connected && state.ownerWallet ? OWNER : undefined,
		walletIntent: "external",
	};
}

export function useAccountOverview() {
	const state = useAccountControlFixture();
	const shared = state.mode === "unifiedAccount";
	return {
		accountAbstraction: state.mode,
		accountEquityValue: "1403.71",
		accountMode: shared ? "unified" : "separate",
		accountRisk: { progressPercent: "25.05", tone: "safe" },
		crossLeverage: 5.01,
		defaultBalances: getFixtureDefaultBalances(),
		fundsActionsReady: true,
		maintenanceMarginRatio: "0.2505",
		marginRatioReady: true,
		riskSummary: { unrealizedPnl: "-28.15", crossMaintenanceMarginUsed: "351.59" },
		snapshotReady: true,
		status: "success",
		unrealizedPnlTone: "negative",
		usesSharedQuoteBalance: shared,
		valuationUnavailable: false,
	};
}

export function useFundsActionAvailability() {
	const state = useAccountControlFixture();
	const available = { available: true, reason: null, unavailableReason: null };
	const ownerOnly = state.ownerWallet
		? available
		: { available: false, reason: "wallet-session-required", unavailableReason: "Connect the owner wallet." };
	return { assertFreshGeoAllowed: async () => undefined, internalTransfer: ownerOnly, withdrawal: ownerOnly };
}

export function useHasExistingBridgeExecution() {
	return useAccountControlFixture((state) => state.bridgeEntry);
}

const LEDGER_ROWS = buildAccountLedgerRows(
	[
		{
			time: 1_764_000_000_000,
			hash: `0x${"ab".repeat(32)}`,
			delta: { type: "deposit", usdc: "1234.56" },
		} as never,
	],
	OWNER,
	getAccountLedgerUsdcBridge(false),
	getAccountLedgerSubAccounts(undefined),
);

export function useAccountLedger() {
	const state = useAccountControlFixture();
	const isConnected = state.connected;
	const rows = isConnected && state.ledger === "rows" ? LEDGER_ROWS : [];
	const status = !isConnected
		? "idle"
		: state.ledger === "loading"
			? "loading"
			: state.ledger === "error"
				? "error"
				: "ready";
	return {
		canConfirmEmpty: status === "ready" && state.ledger === "empty",
		earnRows: [],
		error: state.ledger === "error" ? new Error("fixture ledger failure") : null,
		isConnected,
		isRefreshing: state.ledger === "refreshing",
		retry: () => recordAction("ledger-retry"),
		rewardClaimRows: [],
		rows,
		status,
	};
}

/** An export that never finishes: the first call records itself and leaves the hook exporting. */
export function useAccountLedgerCsv() {
	const isExporting = useAccountControlFixture((state) => state.exporting);
	return {
		exportCsv: () => {
			recordAction("ledger-export");
			useAccountControlFixture.setState({ exporting: true });
			return new Promise<void>(() => {});
		},
		isExporting,
	};
}

/**
 * `?bigSizes=1` gives the xyz:SMALL2000 open orders nine-digit sizes (the samples of the 2026-12-07 audit), so the
 * open-orders Size and Original Size columns are measured with the widest amounts the audit used.
 */
/**
 * The fixture's exchange never answers, so a confirmed inline order change stays in flight and the open-orders tab
 * stays in its modification lock. Nothing is signed or sent: the call only records itself.
 */
export function useExchange() {
	return {
		error: null,
		isPending: false,
		mutate: () => recordAction("exchange"),
		mutateAsync: () => {
			recordAction("exchange");
			return new Promise<never>(() => {});
		},
		reset: () => {},
	};
}

type OpenOrderLike ={ oid: number; timestamp: number; coin: string; sz: string; origSz: string };
const repeatedOrders = new Map<number, OpenOrderLike[]>();

/**
 * `?orderCount=N` repeats the fixed open orders until there are N of them (new order ids, one minute apart), so the
 * open-orders toolbar can be read with a one-, two- and three-digit order count.
 */
function repeatOrders(orders: OpenOrderLike[], count: number) {
	const cached = repeatedOrders.get(count);
	if (cached) return cached;
	const repeated = Array.from({ length: count }, (_, index) => {
		const order = orders[index % orders.length] as OpenOrderLike;
		return { ...order, oid: 900_000 + index, timestamp: order.timestamp - index * 60_000 };
	});
	repeatedOrders.set(count, repeated);
	return repeated;
}

export function useSubscription(method: string) {
	const result = useTableSubscription(method);
	const params = new URLSearchParams(location.search);
	const orderCount = useAccountControlFixture((state) => state.orderCount) ?? Number(params.get("orderCount") ?? 0);
	if (method === "openOrders" && orderCount > 0) {
		const data = result.data as { orders: OpenOrderLike[] };
		return { ...result, data: { ...data, orders: repeatOrders(data.orders, orderCount) } };
	}
	if (method !== "openOrders" || params.get("bigSizes") !== "1") return result;
	const data = result.data as { orders: { coin: string; sz: string; origSz: string }[] };
	return {
		...result,
		data: {
			...data,
			orders: data.orders.map((order) =>
				order.coin === "xyz:SMALL2000" ? { ...order, sz: "123456789.123", origSz: "987654321.988" } : order,
			),
		},
	};
}

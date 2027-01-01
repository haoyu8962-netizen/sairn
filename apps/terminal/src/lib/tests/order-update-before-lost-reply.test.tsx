// @vitest-environment jsdom

// An order update can reach the page while its request is still waiting for a reply that never comes. The root host then
// settles the task as soon as the request fails, before the submitting surface continues. React must run on its own
// schedule for that order of events, so nothing here is wrapped in act().

import { i18n } from "@lingui/core";
import { HttpRequestError } from "@nktkas/hyperliquid";
import { createElement, type ReactNode, useEffect } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpotSwapModal } from "@/components/trade/components/spot-swap-modal";
import { OrderReconciliation } from "@/components/trade/order-reconciliation";
import { PositionTpSlModal } from "@/components/trade/positions/position-tpsl-modal";
import { usePositionCloseAllSubmit } from "@/hooks/trade/use-position-close-all-submit";
import { usePositionLimitCloseSubmit } from "@/hooks/trade/use-position-limit-close-submit";
import { usePositionMarketCloseSubmit } from "@/hooks/trade/use-position-market-close-submit";
import { usePositionReverseSubmit } from "@/hooks/trade/use-position-reverse-submit";
import { getNumberFormatters } from "@/lib/format";
import { getOrderNotificationCopy } from "@/lib/trade/order-notification-copy";
import { beginPositionMarketCloseAttempt } from "@/lib/trade/position-market-close-submitter";
import {
	discardPositionMarketCloseModal,
	getPositionMarketCloseActions,
	getPositionMarketCloseModal,
	useSwapModalActions,
} from "@/stores/use-global-modal-store";
import { getPendingOrderActions, hasPendingOrderForAssets } from "@/stores/use-pending-order-store";
import { createFakeLockManager, installFakeLockManager } from "./harness/fake-lock-manager";
import { clearFeedback, latestFeedback } from "./harness/order-feedback";
import { createI18nRoot } from "./harness/react";

interface SentOrders {
	orders: Array<{ c: string }>;
}

const { OWNER, COIN, PERP_ASSET_ID, SPOT_ASSET_ID, CTX_INDEX, position, stopLoss } = vi.hoisted(() => {
	const OWNER = "0x1111111111111111111111111111111111111111" as const;
	const COIN = "xyz:CXMT";
	const PERP_ASSET_ID = 120_031;
	const SPOT_ASSET_ID = 10_107;
	const CTX_INDEX = 31;

	const position = {
		coin: COIN,
		dex: "xyz",
		szi: "1",
		entryPx: "100",
		positionValue: "120",
		unrealizedPnl: "20",
		returnOnEquity: "4",
		liquidationPx: null,
		marginUsed: "6",
		maxLeverage: 20,
		leverage: { type: "cross", value: 20 },
		cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
	};

	const stopLoss = {
		coin: COIN,
		side: "A",
		limitPx: "82.8",
		sz: "0",
		oid: 7,
		timestamp: 1,
		origSz: "0",
		triggerCondition: "Price below 90",
		isTrigger: true,
		triggerPx: "90",
		children: [],
		isPositionTpsl: true,
		reduceOnly: true,
		orderType: "Stop Market",
		tif: null,
		cloid: null,
	};

	return { OWNER, COIN, PERP_ASSET_ID, SPOT_ASSET_ID, CTX_INDEX, position, stopLoss };
});

const mocks = vi.hoisted(() => ({
	orderUpdates: undefined as unknown,
	listeners: new Set<() => void>(),
	placeOrder: vi.fn(),
	cancelOrders: vi.fn(),
	orderStatus: vi.fn(),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, walletAddress: OWNER, isConnected: true, isResolving: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, tradeRestricted: false }),
}));
vi.mock("@/hooks/trade/use-fee-rates", () => ({ useFeeRates: () => ({ takerRate: 0.0007 }) }));
vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: () => true,
	useDefaultDexBalances: () => ({
		accountAbstraction: "default",
		spotBalances: [{ coin: "USDC", token: 0, total: "1000", hold: "0" }],
		spotStateStatus: "success",
		spotStateReceivedAt: Date.now(),
		isDataStale: false,
		hasError: false,
	}),
}));
vi.mock("@/stores/use-hip3-disclaimer-store", () => ({ hasAcceptedHip3Disclaimer: () => true }));
vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin }: { coin: string }) => createElement("span", null, coin),
}));
vi.mock("@/components/trade/components/token-selector-dropdown", () => ({ TokenSelectorDropdown: () => null }));
vi.mock("@/components/trade/components/trading-action-button", () => ({
	TradingActionButton: ({
		children,
		disabled,
		onClick,
	}: {
		children: ReactNode;
		disabled?: boolean;
		onClick: () => void;
	}) => createElement("button", { type: "button", "data-testid": "confirm", disabled, onClick }, children),
}));

vi.mock("@/lib/hyperliquid/hooks/useMarketsInfo", () => ({
	useMarketsInfo: () => ({
		spotMarkets: [
			{
				name: "@107",
				assetId: SPOT_ASSET_ID,
				szDecimals: 2,
				markPx: "25",
				isStablePair: false,
				tokensInfo: [
					{ name: "HYPE", displayName: "HYPE", szDecimals: 2 },
					{ name: "USDC", displayName: "USDC", szDecimals: 8 },
				],
			},
		],
	}),
}));

vi.mock("@/lib/hyperliquid", async () => {
	const { useEffect, useState, useSyncExternalStore } = await import("react");
	const universe = Array.from({ length: CTX_INDEX + 1 }, (_, index) => ({
		name: index === CTX_INDEX ? COIN : `OTHER-${index}`,
		szDecimals: 3,
	}));
	const info = {
		clearinghouseState: async () => ({ assetPositions: [{ type: "oneWay", position }] }),
		metaAndAssetCtxs: async () => [{ universe }, universe.map(() => ({ markPx: "120", midPx: null }))],
		frontendOpenOrders: async () => [stopLoss],
		orderStatus: mocks.orderStatus,
	};
	const market = {
		kind: "builderPerp",
		name: COIN,
		assetId: PERP_ASSET_ID,
		szDecimals: 3,
		dex: "xyz",
		ctxIndex: CTX_INDEX,
		dexIndex: 2,
		quoteToken: { name: "USDC", displayName: "USDC" },
	};
	function subscribe(listener: () => void) {
		mocks.listeners.add(listener);
		return () => mocks.listeners.delete(listener);
	}
	function subscriptionData(method: string, orderUpdates: unknown) {
		if (method === "orderUpdates") return orderUpdates;
		if (method === "activeAssetCtx") return { coin: COIN, ctx: { markPx: "120" } };
		if (method === "openOrders") return { orders: [stopLoss] };
		if (method === "twapStates") return { states: [] };
		return undefined;
	}
	return {
		useHyperliquid: () => ({ builderConfig: null, clientKey: OWNER, env: "Mainnet", info, sessionMode: "owner" }),
		useExchange: (method: string, options?: { executionGuard?: (params: unknown) => void }) => ({
			error: null,
			isPending: false,
			reset: () => {},
			mutateAsync: async (params: unknown) => {
				options?.executionGuard?.(params);
				return method === "order" ? mocks.placeOrder(params) : mocks.cancelOrders(params);
			},
		}),
		useInfo: (method: string) => {
			const [receivedAt, setReceivedAt] = useState(0);
			useEffect(() => setReceivedAt(Date.now()), []);
			if (method !== "l2Book" || receivedAt === 0) return { data: undefined, isSuccess: false, status: "pending" };
			const levels = [[{ px: "24.9", sz: "500" }], [{ px: "25", sz: "500" }]];
			return { data: { coin: "@107", levels }, dataUpdatedAt: receivedAt, fetchStatus: "idle", isError: false };
		},
		useMarkets: () => ({ error: null, isLoading: false, getMarket: () => market }),
		useMarketsInfo: () => ({ getMarketInfo: () => ({ markPx: "120" }) }),
		useSubscription: (method: string) => {
			const orderUpdates = useSyncExternalStore(subscribe, () => mocks.orderUpdates);
			const data = subscriptionData(method, orderUpdates);
			return { data, status: "active", isStale: false, lastMessageAt: Date.now() };
		},
		useUserPositions: () => ({
			positions: [position],
			getPosition: () => position,
			isLoading: false,
			hasError: false,
			isStale: false,
			receivedAt: Date.now(),
		}),
	};
});

const target = {
	owner: OWNER,
	env: "Mainnet",
	coin: COIN,
	dex: "xyz",
	assetId: PERP_ASSET_ID,
	szDecimals: 3,
	signedPositionSize: "1",
	marginMode: "cross",
} as const;

function createCloseAllSnapshot() {
	return {
		owner: OWNER,
		env: "Mainnet" as const,
		capturedAtMs: Date.now(),
		summaryTotals: [{ quoteSymbol: "USDC", totalNotional: "120", estimatedPnl: "20" }],
		targets: [{ ...target, quoteSymbol: "USDC" }],
	};
}

let closeAllSnapshot = createCloseAllSnapshot();

const session = { sessionId: "tpsl-1", position: { ...target, isLong: true } };

let submit: (() => void) | undefined;

/** Only a mounted surface can submit, so the entry is published by an effect. */
function useSubmit(entry: () => void) {
	useEffect(() => {
		submit = entry;
	});
}

function LimitClose() {
	const hook = usePositionLimitCloseSubmit(target);
	useSubmit(() => void hook.submit({ price: "130", size: "1" }));
	return null;
}

function CloseAll() {
	const hook = usePositionCloseAllSubmit(closeAllSnapshot);
	useSubmit(() => void hook.submit());
	return null;
}

function Reverse() {
	const hook = usePositionReverseSubmit(target);
	useSubmit(() => void hook.submit());
	return null;
}

function MarketClose() {
	const hook = usePositionMarketCloseSubmit();
	useSubmit(() => {
		const sessionId = getPositionMarketCloseActions().open(
			{ ...target, markPx: "120" },
			{ owner: OWNER, env: "Mainnet" },
			"confirmation",
		);
		const attempt = beginPositionMarketCloseAttempt({ sessionId: sessionId ?? "", confirmedCloseSize: "1" });
		if (attempt) void hook.execute(attempt);
	});
	return null;
}

function Swap() {
	const { open } = useSwapModalActions();
	useSubmit(() => open("USDC", "HYPE"));
	return createElement(SpotSwapModal);
}

function TpSl() {
	return createElement(PositionTpSlModal, { session, onSessionEnd: () => {} });
}

/** Browsers grant a lock in a later task, after the record it belongs to is stored. */
function createAsyncLockManager(): LockManager {
	const manager = createFakeLockManager();
	async function request(...args: Parameters<LockManager["request"]>) {
		await new Promise((resolve) => setTimeout(resolve, 0));
		return manager.request(...args);
	}
	return { request: request as LockManager["request"], query: manager.query };
}

async function submitMounted() {
	const entry = await vi.waitFor(() => {
		if (!submit) throw new Error("The surface is not mounted");
		return submit;
	});
	entry();
}

async function confirmDialog(selector: string, value: string) {
	const input = await vi.waitFor(() => {
		const found = document.querySelector<HTMLInputElement>(selector);
		if (!found) throw new Error(`${selector} not found`);
		return found;
	});
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	await vi.waitFor(() => {
		const confirm = document.querySelector<HTMLButtonElement>('[data-testid="confirm"]');
		if (!confirm || confirm.disabled) throw new Error("The confirm control is not ready");
		confirm.click();
	});
}

const SURFACES = [
	{
		name: "position TP/SL",
		Surface: TpSl,
		assetId: PERP_ASSET_ID,
		accepted: "open",
		start: () => confirmDialog('input[aria-label="Stop Loss"]', "95"),
	},
	{ name: "limit close", Surface: LimitClose, assetId: PERP_ASSET_ID, accepted: "open", start: submitMounted },
	{ name: "close all", Surface: CloseAll, assetId: PERP_ASSET_ID, accepted: "filled", start: submitMounted },
	{
		name: "market close",
		Surface: MarketClose,
		assetId: PERP_ASSET_ID,
		accepted: "filled",
		start: submitMounted,
	},
	{ name: "reverse", Surface: Reverse, assetId: PERP_ASSET_ID, accepted: "filled", start: submitMounted },
	{
		name: "spot swap",
		Surface: Swap,
		assetId: SPOT_ASSET_ID,
		accepted: "filled",
		start: async () => {
			await submitMounted();
			await confirmDialog('input[placeholder="0.00"]', "100");
		},
	},
] as const;

describe("an order update that arrives before the request loses its reply", () => {
	let container: HTMLDivElement;
	let root: Root;
	let restoreLocks: () => void;
	let sent: SentOrders | undefined;
	let loseReply: () => void;

	beforeEach(() => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
		i18n.loadAndActivate({ locale: "en", messages: {} });
		window.localStorage.clear();
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		clearFeedback();
		restoreLocks = installFakeLockManager(createAsyncLockManager());
		sent = undefined;
		submit = undefined;
		closeAllSnapshot = createCloseAllSnapshot();
		mocks.orderUpdates = undefined;
		mocks.orderStatus.mockReset().mockResolvedValue({ status: "unknownOid" });
		mocks.cancelOrders.mockReset().mockResolvedValue({
			status: "ok",
			response: { type: "cancel", data: { statuses: ["success"] } },
		});
		mocks.placeOrder.mockReset().mockImplementation(
			(params: SentOrders) =>
				new Promise((_, reject) => {
					sent = params;
					loseReply = () => reject(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
				}),
		);
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(async () => {
		root.unmount();
		await settle();
		container.remove();
		discardPositionMarketCloseModal();
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		clearFeedback();
		restoreLocks();
		vi.unstubAllGlobals();
	});

	function settle() {
		return new Promise((resolve) => setTimeout(resolve, 30));
	}

	async function publish(status: string) {
		mocks.orderUpdates = sent?.orders.map((order) => ({
			order: { cloid: order.c },
			status,
			statusTimestamp: Date.now(),
		}));
		for (const listener of mocks.listeners) listener();
		await settle();
	}

	describe.each(SURFACES)("$name", ({ Surface, assetId, accepted, start }) => {
		it.each([
			{ result: "rejected", final: "failed", order: "before" },
			{ result: "rejected", final: "failed", order: "after" },
			{ result: "accepted", final: "success", order: "before" },
			{ result: "accepted", final: "success", order: "after" },
		] as const)(
			"ends as $final when the $result update arrives $order the lost reply",
			async ({ result, final, order }) => {
				const status = result === "rejected" ? "reduceOnlyRejected" : accepted;
				root.render(createElement("div", null, createElement(OrderReconciliation), createElement(Surface)));
				await settle();
				await start();
				await vi.waitFor(() => expect(mocks.placeOrder).toHaveBeenCalledOnce());

				if (order === "before") {
					await publish(status);
					expect(latestFeedback()?.status).toBe("pending");
					loseReply();
					await settle();
				} else {
					loseReply();
					await settle();
					await vi.waitFor(() => expect(latestFeedback()?.status).toBe("confirming"));
					await publish(status);
				}

				await vi.waitFor(() => expect(hasPendingOrderForAssets("Mainnet", OWNER, [assetId])).toBe(false));
				await settle();
				expect(getPositionMarketCloseModal()).toBeNull();
				expect(latestFeedback()?.status).toBe(final);
				expect(mocks.placeOrder).toHaveBeenCalledOnce();
			},
		);
	});

	it("says that the old TP/SL was cancelled when the early update rejects its replacement", async () => {
		root.render(createElement("div", null, createElement(OrderReconciliation), createElement(TpSl)));
		await settle();
		await confirmDialog('input[aria-label="Stop Loss"]', "95");
		await vi.waitFor(() => expect(mocks.placeOrder).toHaveBeenCalledOnce());
		await publish("reduceOnlyRejected");
		loseReply();
		await settle();

		const item = latestFeedback();
		if (!item) throw new Error("Expected a notification task");
		const copy = getOrderNotificationCopy(item, (descriptor) => i18n._(descriptor), getNumberFormatters());
		expect(copy.summary).toContain("The existing TP/SL was cancelled, but the new TP/SL was not placed.");
		expect(copy.error).toBe("The exchange did not accept the order.");
	});
});

// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { IRequestTransport } from "@nktkas/hyperliquid";
import { createExchangeClient, setTransactionDelayProtectionReader } from "@sairn/hl-react/clients";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Big from "big.js";
import { IDBFactory } from "fake-indexeddb";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderConfirmationModal } from "@/components/trade/tradebox/order-confirmation-modal";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import {
	FORCED_REVIEW_ACTIVATION_DELAY_MS,
	type ForcedOrderReview,
	getForcedReviewWorstPrice,
	getReviewedMarginSettings,
	type LiveMarginSettings,
} from "@/domain/trade/forced-order-review";
import {
	assertEntryOrderExecutionAllowed,
	assertEntryTwapExecutionAllowed,
	type EntryOrderExecutionState,
} from "@/domain/trade/order/entry-execution-guard";
import type { OrderConfirmationDraft } from "@/domain/trade/order-confirmation";
import { buildOrderFeeQuote } from "@/domain/trade/order-fee-quote";
import { useAssetLeverage } from "@/hooks/trade/use-asset-leverage";
import { useOrderConfirmation } from "@/hooks/trade/use-order-confirmation";
import { type OrderSubmitDraftInput, type OrderSubmitOutcome, useOrderSubmit } from "@/hooks/trade/use-order-submit";
import { prepareAgentDraftSubmit } from "@/lib/agents/agent-draft-submit";
import { readDraftClaimState } from "@/lib/agents/draft-claims";
import {
	beginLeverageChange,
	LEVERAGE_CHANGE_SETTLE_MS,
	resetLeverageChangesForTests,
} from "@/lib/trade/leverage-change-tracker";
import { type AgentDraftContext, getAgentDraft, setAgentDraft, updateAgentDraft } from "@/stores/use-agent-draft-store";
import { getSkipOrderConfirmation, useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import { getOrderFormGeneration, useOrderEntryActions } from "@/stores/use-order-entry-store";
import { useOrderQueue } from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";
import { getPendingTwapActions } from "@/stores/use-pending-twap-store";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER_OWNER = "0x2222222222222222222222222222222222222222";
const DRAFT_ID = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";
const SPOT_ASSET_ID = 10_107;

const mocks = vi.hoisted(() => ({
	owner: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	order: vi.fn(),
	twapOrder: vi.fn(),
	updateLeverage: vi.fn(),
	/** The installed SDK client, whose transport answers with `updateLeverage`; `null` leaves the plain double. */
	sdkClient: null as unknown,
	readActiveAsset: vi.fn(),
	readOrderStatus: vi.fn(),
	activeAssetData: undefined as unknown,
	activeAssetReceivedAt: 0,
	toastError: vi.fn(),
	session: { id: Symbol("forced-review-integration"), active: true },
	trading: {
		isSignerReady: true,
		needsAgent: false,
		isBuilderFeeReady: true,
		needsBuilderFee: false,
	},
	authorize: vi.fn(async () => {}),
}));
vi.mock("sonner", async (importOriginal) => {
	const actual = await importOriginal<typeof import("sonner")>();
	return { ...actual, toast: Object.assign(vi.fn(), actual.toast, { error: mocks.toastError }) };
});
vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		trading: mocks.sdkClient ?? {
			order: mocks.order,
			twapOrder: mocks.twapOrder,
			updateLeverage: mocks.updateLeverage,
		},
		user: {},
		info: {},
		subscription: {},
		userWalletMismatch: false,
	}),
}));
vi.mock("../../../../../packages/hl-react/src/internal/exchange/server-clock", async (importOriginal) => ({
	...(await importOriginal<object>()),
	createServerClock: () => ({
		sync: async () => {},
		getExpiresAfter: async () => Date.now() + 15_000,
		estimateNow: () => Date.now(),
	}),
}));
const ownerSigner = { assertCurrent: () => {} };
vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => ownerSigner,
}));
vi.mock("../../../../../packages/hl-react/src/signing/use-trading-status", () => ({
	useTradingStatus: () => ({
		...mocks.trading,
		isReady: mocks.trading.isSignerReady && mocks.trading.isBuilderFeeReady,
		signaturesRequired: Number(mocks.trading.needsAgent) + Number(mocks.trading.needsBuilderFee),
		isLoading: false,
		isSignerLoading: false,
		isBuilderFeeLoading: false,
	}),
}));
vi.mock("../../../../../packages/hl-react/src/signing/use-trading-authorization", () => ({
	useTradingAuthorization: () => ({ authorize: mocks.authorize, status: "idle", error: null }),
}));
vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		clientKey: mocks.owner,
		env: mocks.env,
		sessionMode: "wallet",
		exchangeSession: mocks.session,
		exchangeLifecycle: mocks.session,
		enforceLegalActions: false,
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		info: { activeAssetData: mocks.readActiveAsset, orderStatus: mocks.readOrderStatus },
	}),
}));
vi.mock("@/lib/hyperliquid", async () => ({
	useExchange: (await import("@sairn/hl-react/hooks/useExchange")).useExchange,
	useHyperliquid: (await import("@sairn/hl-react/provider")).useHyperliquid,
	useTradingGuard: (await import("@sairn/hl-react/hooks/useTradingGuard")).useTradingGuard,
	getMarketCapabilities: () => ({ isOnlyIsolated: false, allowsCrossMargin: true }),
	useSelectedMarketInfo: () => ({ data: { kind: "perp", name: "BTC", assetId: 0, maxLeverage: 40 } }),
	useUserPositions: () => ({
		getPosition: () => null,
		isLoading: false,
		hasError: false,
		isStale: false,
		receivedAt: mocks.activeAssetReceivedAt,
	}),
	useSubscription: (method: string) => {
		if (method === "activeAssetData") {
			return {
				status: "active",
				isStale: false,
				data: mocks.activeAssetData,
				lastMessageAt: mocks.activeAssetReceivedAt,
			};
		}
		return {
			status: "active",
			isStale: false,
			data: method === "twapStates" ? { states: [] } : { history: [] },
		};
	},
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: mocks.owner, isConnected: true }),
}));
interface LivePrices {
	price: number;
	executionReferencePx: number;
	markPx: number;
}

let queue: ReturnType<typeof useOrderQueue>;
let state: EntryOrderExecutionState;
let live: LivePrices;
let liveMargin: LiveMarginSettings;
let leverageHook: ReturnType<typeof useAssetLeverage>;
let usesLeverageHook: boolean;
let exchangeLeverage: unknown;
let lockHook: ((name: string) => void) | null;
let sdkBoundaryHook: (() => void) | null;
let clock: number;
let hookValue: ReturnType<typeof useOrderSubmit>;
let confirmation: ReturnType<typeof useOrderConfirmation<OrderSubmitDraftInput>>;
let actions: ReturnType<typeof useOrderEntryActions>;
let settings: ReturnType<typeof useGlobalSettingsActions>;

function readMargin(): LiveMarginSettings {
	if (!usesLeverageHook) return liveMargin;
	return {
		...leverageHook.onChainLeverageSettings,
		status: leverageHook.subscriptionStatus,
		receivedAt: leverageHook.subscriptionReceivedAt,
		maxAgeMs: 20_000,
	};
}

function Probe() {
	leverageHook = useAssetLeverage();
	queue = useOrderQueue();
	actions = useOrderEntryActions();
	settings = useGlobalSettingsActions();
	hookValue = useOrderSubmit({
		executionGuard: (params) => {
			sdkBoundaryHook?.();
			assertEntryOrderExecutionAllowed(params, state);
		},
		twapExecutionGuard: (params) => assertEntryTwapExecutionAllowed(params, state),
		getMarginSettings: readMargin,
	});
	confirmation = useOrderConfirmation({
		execute: (input) => hookValue.handleSubmit({ ...input, ...live }),
		canExecute: (input) => hookValue.isDraftResetTokenCurrent(input.draftResetToken),
		getReviewIdentity: hookValue.getSessionIdentity,
	});
	const pending = confirmation.pending;
	return pending ? (
		<OrderConfirmationModal
			open
			draft={pending.draft}
			forcedReview={pending.forcedReview}
			isActivationLocked={confirmation.isActivationLocked}
			onTradingReady={confirmation.restartActivationLock}
			dontShowAgain={confirmation.dontShowAgain}
			onDontShowAgainChange={confirmation.setDontShowAgain}
			onOpenChange={() => confirmation.cancel()}
			onConfirm={() => void confirmation.confirm()}
		/>
	) : null;
}

const REVIEW: ForcedOrderReview = { network: "Mainnet", accountAddress: OWNER, source: "ai-draft" };

const BASE_DRAFT: OrderConfirmationDraft = {
	assetId: 0,
	marketLabel: "BTC-USDC",
	marketKind: "perp",
	isLeveraged: true,
	side: "buy",
	orderType: "market",
	tif: "Gtc",
	baseToken: "BTC",
	szDecimals: 3,
	sizeValue: 0.5,
	sizeForOrder: "0.5",
	orderValue: 50,
	limitPrice: null,
	triggerPrice: null,
	scaleStartPrice: null,
	scaleEndPrice: null,
	scaleLevels: null,
	scaleSkew: null,
	twapMinutes: null,
	twapRandomize: false,
	twapTriggerPrice: null,
	twapStopPrice: null,
	tpSlEnabled: false,
	tpPrice: null,
	slPrice: null,
	reduceOnly: false,
	leverage: 10,
	marginMode: "cross",
	marginRequired: 5,
	feeQuote: buildOrderFeeQuote({
		orderValue: 50,
		protocolRate: 0.00045,
		builderFeeTenthsBps: 10,
		marketKind: "perp",
		side: "buy",
		execution: "order",
	}),
	liqPrice: 90,
	liqWarning: false,
	slippagePercent: 2.5,
};

interface OrderSpec {
	side?: "buy" | "sell";
	orderType?: "market" | "limit";
	limitPrice?: string;
	reduceOnly?: boolean;
	tp?: number;
	sl?: number;
	slippageBps?: number;
	clientOrderId?: `0x${string}`;
	spot?: boolean;
}

function buildRequest(spec: OrderSpec = {}) {
	const side = spec.side ?? "buy";
	const orderType = spec.orderType ?? "market";
	const slippageBps = spec.slippageBps ?? 250;
	const spot = spec.spot === true;
	const tpSlEnabled = spec.tp !== undefined || spec.sl !== undefined;
	const reviewedMarginSettings = getReviewedMarginSettings(readMargin());
	const draftResetToken = hookValue.captureDraftResetToken();
	if (!draftResetToken) throw new Error("Expected a current draft reset token");
	const worstPrice = getForcedReviewWorstPrice({
		assetId: spot ? SPOT_ASSET_ID : 0,
		side,
		orderType,
		szDecimals: spot ? 2 : 3,
		referencePx: live.executionReferencePx,
		slippageBps,
	});
	const input: OrderSubmitDraftInput = {
		draftResetToken,
		market: spec.spot
			? { assetId: SPOT_ASSET_ID, kind: "spot", name: "@107", szDecimals: 2 }
			: { assetId: 0, kind: "perp", name: "BTC", szDecimals: 3 },
		baseToken: "BTC",
		quoteToken: "USDC",
		side,
		orderType,
		sizeValue: 0.5,
		sizeForOrder: "0.5",
		marginMode: "cross",
		slippageBps,
		reduceOnly: spec.reduceOnly ?? false,
		tif: "Gtc",
		limitPriceInput: spec.limitPrice ?? "",
		triggerPriceInput: "",
		scaleStartPriceInput: "",
		scaleEndPriceInput: "",
		scaleLevelsNum: null,
		scaleSkewInput: "",
		twapMinutesNum: null,
		twapRandomize: false,
		twapAdvancedEnabled: false,
		twapTriggerPx: null,
		twapStopPx: null,
		tpSlEnabled,
		canUseTpSl: tpSlEnabled,
		tpPriceNum: spec.tp ?? null,
		slPriceNum: spec.sl ?? null,
		twapOrder: false,
		scaleOrder: false,
		triggerOrder: false,
		clientOrderId: spec.clientOrderId ?? DRAFT_ID,
		...(orderType === "market" && { worstPriceLimit: worstPrice ?? "" }),
		...(!spot && { reviewedMarginSettings }),
	};
	const draft: OrderConfirmationDraft = {
		...BASE_DRAFT,
		side,
		orderType,
		reduceOnly: spec.reduceOnly ?? false,
		limitPrice: spec.limitPrice ? Number(spec.limitPrice) : null,
		tpSlEnabled,
		tpPrice: spec.tp ?? null,
		slPrice: spec.sl ?? null,
		quoteToken: "USDC",
		worstPrice,
		leverage: reviewedMarginSettings.leverage ?? 0,
		marginMode: reviewedMarginSettings.marginMode ?? "cross",
		...(spot && {
			assetId: SPOT_ASSET_ID,
			marketLabel: "HYPE/USDC",
			marketKind: "spot" as const,
			isLeveraged: false,
			baseToken: "HYPE",
			szDecimals: 2,
		}),
	};
	return { input, draft, worstPrice };
}

async function openForced(spec: OrderSpec = {}, onSettled?: (outcome: OrderSubmitOutcome) => void) {
	const request = buildRequest(spec);
	await act(async () => confirmation.requestSubmit(request.input, request.draft, { forcedReview: REVIEW, onSettled }));
	return request;
}

function findConfirmButton(): HTMLButtonElement | undefined {
	return [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
		.filter((button) => button.getAttribute("aria-label") !== "Close order confirmation")
		.at(-1);
}

function rows(): Array<[string, string]> {
	const list = document.querySelector('[data-testid="order-confirmation-rows"]');
	return [...(list?.children ?? [])].map((row) => [
		row.querySelector("dt")?.textContent ?? "",
		row.querySelector("dd")?.textContent ?? "",
	]);
}

function rowValue(label: string): string {
	const row = rows().find(([name]) => name === label);
	if (!row) throw new Error(`Missing row ${label}`);
	return row[1];
}

function displayedNumber(text: string): Big {
	return Big(text.replace(/[^0-9.]/g, ""));
}

async function press() {
	const button = findConfirmButton();
	if (!button) throw new Error("Missing confirm");
	await act(async () => {
		button.click();
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
}

async function pressAfterLock() {
	clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
	await press();
	await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
}

function freshReceipts() {
	return {
		availabilityReceivedAt: clock,
		positionReceivedAt: clock,
		markPriceReceivedAt: clock,
		executionPriceReceivedAt: clock,
	};
}

function pushActiveAsset(leverage: unknown) {
	mocks.activeAssetData = { coin: "BTC", user: mocks.owner, leverage };
	mocks.activeAssetReceivedAt = clock;
}

function moveReference(next: number) {
	live = { price: next, executionReferencePx: next, markPx: next };
	state.markPx = String(next);
	state.executionReferencePx = String(next);
}

describe("forced order review through the real dialog and submit path", () => {
	let root: Root;
	let container: HTMLDivElement;
	let query: QueryClient;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		sessionStorage.clear();
		mocks.owner = OWNER;
		mocks.env = "Mainnet";
		mocks.toastError.mockReset();
		clock = 1_800_000_000_000;
		vi.spyOn(Date, "now").mockImplementation(() => clock);
		localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${OWNER}`,
			JSON.stringify({ version: 1, epoch: "forced-review-test", state: "active" }),
		);
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: async (name: string, _options: LockOptions, callback: (lock: Lock) => unknown) => {
					lockHook?.(name);
					return callback({ name, mode: "exclusive" });
				},
			},
		});
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		getPendingTwapActions().prune(Number.MAX_SAFE_INTEGER);
		mocks.order.mockReset().mockImplementation(async (params) => ({
			status: "ok",
			response: { type: "order", data: { statuses: params.orders.map(() => ({ resting: { oid: 123 } })) } },
		}));
		mocks.twapOrder.mockReset();
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		live = { price: 100, executionReferencePx: 100, markPx: 100 };
		lockHook = null;
		sdkBoundaryHook = null;
		mocks.trading = { isSignerReady: true, needsAgent: false, isBuilderFeeReady: true, needsBuilderFee: false };
		mocks.authorize.mockReset().mockImplementation(async () => {});
		resetLeverageChangesForTests();
		usesLeverageHook = false;
		mocks.updateLeverage.mockReset().mockResolvedValue({ status: "ok", response: { type: "default" } });
		exchangeLeverage = undefined;
		mocks.readOrderStatus.mockReset().mockImplementation(async () => ({ status: "unknownOid" }));
		mocks.readActiveAsset.mockReset().mockImplementation(async ({ user, coin }: { user: string; coin: string }) => {
			const { leverage: value, marginMode: type } = readMargin();
			return { user, coin, leverage: exchangeLeverage ?? { type, value } };
		});
		pushActiveAsset({ type: "cross", value: 5 });
		liveMargin = {
			changeKey: "synthetic:BTC",
			accountAddress: OWNER,
			assetId: 0,
			status: "success",
			receivedAt: clock,
			maxAgeMs: 20000,
			leverage: 10,
			marginMode: "cross",
		};
		state = {
			active: true,
			assetId: 0,
			szDecimals: 3,
			availabilityStatus: "success",
			availabilityReceivedAt: clock,
			availabilityMaxAgeMs: 20000,
			availability: { kind: "perp", maxBaseBySide: { buy: "100", sell: "100" } },
			positionStateReady: true,
			positionReceivedAt: clock,
			positionSignedSize: "2",
			markPriceStatus: "success",
			markPx: "100",
			markPriceReceivedAt: clock,
			executionReferencePx: "100",
			executionPriceReceivedAt: clock,
			slippageBps: 250,
			openInterestCapped: false,
		};
		container = document.createElement("div");
		document.body.append(container);
		root = createI18nRoot(container);
		query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		act(() =>
			root.render(
				<QueryClientProvider client={query}>
					<Probe />
				</QueryClientProvider>,
			),
		);
		act(() => {
			settings.setSkipOrderConfirmation(false);
			actions.resetFormForMarket("synthetic:BTC");
			actions.resetForm();
		});
	});

	function rerender() {
		act(() =>
			root.render(
				<QueryClientProvider client={query}>
					<Probe />
				</QueryClientProvider>,
			),
		);
	}

	afterEach(() => {
		act(() => root.unmount());
		query.clear();
		container.remove();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("opens even when confirmations are turned off, hides the preference and leaves it unchanged", async () => {
		act(() => settings.setSkipOrderConfirmation(true));
		await openForced();
		expect(confirmation.pending?.forcedReview).toEqual(REVIEW);
		expect(document.querySelector('[data-testid="order-confirmation-preference"]')).toBeNull();
		expect(mocks.order).not.toHaveBeenCalled();
		await pressAfterLock();
		expect(mocks.order).toHaveBeenCalledTimes(1);
		expect(getSkipOrderConfirmation()).toBe(true);

		act(() => settings.setSkipOrderConfirmation(false));
		await openForced();
		await pressAfterLock();
		expect(getSkipOrderConfirmation()).toBe(false);
	});

	it("asks for a single device only when confirming an AI draft", async () => {
		const warning = "Confirm on one device only to avoid duplicate orders.";
		await openForced();
		expect(document.body.textContent).toContain(warning);
		await pressAfterLock();
		const { input } = buildRequest();
		await act(async () => confirmation.requestSubmit(input, { ...BASE_DRAFT }));
		expect(document.body.textContent).toContain("Review the order before it is sent to the exchange.");
		expect(document.body.textContent).not.toContain(warning);
	});

	it("puts market, action, size, order value, price and account first and lists every added row", async () => {
		await openForced({ tp: 120, sl: 90 });
		const labels = rows().map(([label]) => label);
		expect(labels.slice(0, 7)).toEqual(["Market", "Action", "Size", "Order Value", "Price", "Worst Price", "Account"]);
		expect(labels).toEqual(
			expect.arrayContaining(["Take Profit", "Stop Loss", "Leverage", "Est. Fee", "Estimated Liquidation Price"]),
		);
		expect(labels.at(-1)).toBe("Source");
		expect(rowValue("Market")).toBe("BTC-USDC · Perp");
		expect(rowValue("Account")).toBe("0x111111...1111 · Mainnet");
		expect(rowValue("Leverage")).toBe("10x · Cross");
		expect(rowValue("Order Value")).toBe("$50.00");
		expect(rowValue("Source")).toBe("AI draft");
	});

	it("sends the displayed size and worst price, with the draft ID on the entry order only", async () => {
		const { worstPrice } = await openForced({ tp: 120, sl: 90 });
		const displayedWorst = displayedNumber(rowValue("Worst Price"));
		const displayedSize = displayedNumber(rowValue("Size"));
		await pressAfterLock();
		expect(mocks.order).toHaveBeenCalledTimes(1);
		const [entry, ...children] = mocks.order.mock.calls[0][0].orders;
		expect(worstPrice).toBe("102.5");
		expect(Big(entry.p).eq(displayedWorst)).toBe(true);
		expect(Big(entry.s).eq(displayedSize)).toBe(true);
		expect(entry.c).toBe(DRAFT_ID);
		expect(children).toHaveLength(2);
		for (const child of children) expect(child.c).not.toBe(DRAFT_ID);
	});

	it("sends a limit draft at the displayed price without a worst-price row", async () => {
		live = { ...live, price: 99.5 };
		await openForced({ orderType: "limit", limitPrice: "99.5" });
		expect(rows().some(([label]) => label === "Worst Price")).toBe(false);
		const displayed = displayedNumber(rowValue("Price"));
		await pressAfterLock();
		const [entry] = mocks.order.mock.calls[0][0].orders;
		expect(Big(entry.p).eq(displayed)).toBe(true);
		expect(entry.c).toBe(DRAFT_ID);
	});

	it.each([
		["buy", 101],
		["sell", 99],
	] as const)("does not send a %s whose recomputed price is worse than the displayed one", async (side, next) => {
		const onSettled = vi.fn();
		await openForced({ side }, onSettled);
		moveReference(next);
		await pressAfterLock();
		expect(mocks.order).not.toHaveBeenCalled();
		expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
		expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
	});

	it.each([
		["buy", 99],
		["sell", 101],
	] as const)("sends a %s whose recomputed price is better, never past the displayed bound", async (side, next) => {
		const onSettled = vi.fn();
		const { worstPrice } = await openForced({ side }, onSettled);
		moveReference(next);
		await pressAfterLock();
		expect(mocks.order).toHaveBeenCalledTimes(1);
		const [entry] = mocks.order.mock.calls[0][0].orders;
		const bound = Big(worstPrice ?? "0");
		expect(side === "buy" ? Big(entry.p).lte(bound) : Big(entry.p).gte(bound)).toBe(true);
		expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
	});

	it("ignores presses during the first second, then accepts one", async () => {
		await openForced();
		await press();
		clock += FORCED_REVIEW_ACTIVATION_DELAY_MS - 1;
		await press();
		await act(async () => confirmation.confirm());
		expect(mocks.order).not.toHaveBeenCalled();
		expect(confirmation.pending).not.toBeNull();
		clock += 1;
		await press();
		await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
		expect(mocks.order).toHaveBeenCalledTimes(1);
	});

	it("keeps an ordinary review without the delay, the extra rows or a hidden preference", async () => {
		const { input, draft } = buildRequest();
		await act(async () => confirmation.requestSubmit(input, { ...BASE_DRAFT }));
		expect(draft.worstPrice).toBeDefined();
		expect(rows().map(([label]) => label)).toEqual(["Action", "Size", "Price", "Estimated Liquidation Price"]);
		expect(document.querySelector('[data-testid="order-confirmation-preference"]')).not.toBeNull();
		await press();
		await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
		expect(mocks.order).toHaveBeenCalledTimes(1);
	});

	it.each([false, true])(
		"submits a reduce-only draft once for a double press (reduce only: %s)",
		async (reduceOnly) => {
			await openForced({ side: "sell", reduceOnly });
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			const button = findConfirmButton();
			await act(async () => {
				button?.click();
				button?.click();
				void confirmation.confirm();
				await new Promise((resolve) => setTimeout(resolve, 20));
			});
			await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(mocks.order.mock.calls[0][0].orders[0].r).toBe(reduceOnly);
		},
	);

	it("sends nothing when the review is closed with its close button or Escape", async () => {
		const onSettled = vi.fn();
		await openForced({}, onSettled);
		const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close order confirmation"]');
		expect(close).not.toBeNull();
		await act(async () => close?.click());
		expect(confirmation.pending).toBeNull();

		await openForced({}, onSettled);
		await act(async () => {
			document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		});
		expect(confirmation.pending).toBeNull();
		clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
		await act(async () => confirmation.confirm());
		expect(mocks.order).not.toHaveBeenCalled();
		expect(onSettled).not.toHaveBeenCalled();
	});

	it.each([
		[
			"account",
			(): void => {
				mocks.owner = OTHER_OWNER;
			},
		],
		[
			"network",
			(): void => {
				mocks.env = "Testnet";
			},
		],
	] as const)("rejects the review when the %s changes while it is open", async (_name, change) => {
		const onSettled = vi.fn();
		await openForced({}, onSettled);
		change();
		rerender();
		await pressAfterLock();
		expect(mocks.order).not.toHaveBeenCalled();
		expect(mocks.toastError).toHaveBeenCalledTimes(1);
		expect(confirmation.pending).toBeNull();
		expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
	});

	it("refuses to open a review for an account other than the session's", async () => {
		const request = buildRequest();
		const onSettled = vi.fn();
		await act(async () =>
			confirmation.requestSubmit(request.input, request.draft, {
				forcedReview: { ...REVIEW, accountAddress: OTHER_OWNER },
				onSettled,
			}),
		);
		expect(confirmation.pending).toBeNull();
		expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
	});

	it("keeps the reviewed slippage and the review when settings change while it is open", async () => {
		const { worstPrice } = await openForced();
		act(() => {
			settings.setSkipOrderConfirmation(true);
			settings.setMarketOrderSlippagePercent(4);
			state.slippageBps = 400;
		});
		expect(confirmation.pending).not.toBeNull();
		await press();
		expect(mocks.order).not.toHaveBeenCalled();
		await pressAfterLock();
		expect(mocks.order).toHaveBeenCalledTimes(1);
		expect(mocks.order.mock.calls[0][0].orders[0].p).toBe(worstPrice);
	});

	describe("leverage and margin mode shown in the review", () => {
		it("shows the exchange's live settings and sends while they still match", async () => {
			liveMargin = { ...liveMargin, leverage: 7, marginMode: "isolated" };
			await openForced();
			expect(rowValue("Leverage")).toBe("7x · Isolated");
			clock += 500;
			liveMargin = { ...liveMargin, receivedAt: clock };
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
		});

		it.each([
			["leverage changed in another tab", (): Partial<LiveMarginSettings> => ({ leverage: 20 })],
			["margin mode changed in another tab", (): Partial<LiveMarginSettings> => ({ marginMode: "isolated" })],
			["snapshot unavailable", (): Partial<LiveMarginSettings> => ({ status: "loading" })],
			["leverage missing", (): Partial<LiveMarginSettings> => ({ leverage: null })],
			["snapshot too old", (): Partial<LiveMarginSettings> => ({ receivedAt: clock - 20_001 })],
			["snapshot of another account", (): Partial<LiveMarginSettings> => ({ accountAddress: OTHER_OWNER })],
			["snapshot of another market", (): Partial<LiveMarginSettings> => ({ assetId: 1 })],
		])("sends nothing when the %s before the press", async (_name, change) => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			liveMargin = { ...liveMargin, ...change() };
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("sends nothing when the settings change while the order waits for its lock", async () => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			lockHook = () => {
				liveMargin = { ...liveMargin, leverage: 3 };
			};
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		describe("asks the exchange before sending", () => {
			async function confirmAndExpectNothingSent(code: string) {
				const onSettled = vi.fn();
				await openForced({}, onSettled);
				await pressAfterLock();
				expect(mocks.readActiveAsset).toHaveBeenCalledTimes(1);
				expect(mocks.order).not.toHaveBeenCalled();
				expect(queue.at(-1)?.error).toMatchObject({ code });
				expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			}

			it("reads this account and market once per confirmation", async () => {
				await openForced();
				expect(mocks.readActiveAsset).not.toHaveBeenCalled();
				await pressAfterLock();
				expect(mocks.readActiveAsset).toHaveBeenCalledTimes(1);
				expect(mocks.readActiveAsset.mock.calls[0][0]).toEqual({ user: OWNER, coin: "BTC" });
				expect(mocks.order).toHaveBeenCalledTimes(1);
			});

			it.each([
				["another leverage", { type: "cross", value: 20 }],
				["another margin mode", { type: "isolated", value: 10, rawUsd: "0" }],
				["no margin mode", { value: 10 }],
			])("sends nothing when the exchange answers %s than the subscription", async (_name, leverage) => {
				exchangeLeverage = leverage;
				await confirmAndExpectNothingSent("order-conditions-changed");
			});

			it.each([
				["account", { user: OTHER_OWNER, coin: "BTC" }],
				["market", { user: OWNER, coin: "ETH" }],
			])("sends nothing when the answer is about another %s", async (_name, identity) => {
				mocks.readActiveAsset.mockResolvedValue({ ...identity, leverage: { type: "cross", value: 10 } });
				await confirmAndExpectNothingSent("order-conditions-changed");
			});

			it("sends nothing when the request fails", async () => {
				mocks.readActiveAsset.mockRejectedValue(new Error("offline"));
				await confirmAndExpectNothingSent("live-trading-data-unavailable");
			});

			it.each([
				[
					"the session ends",
					() => {
						mocks.session.active = false;
					},
				],
				[
					"a leverage change starts",
					() => {
						beginLeverageChange(liveMargin.changeKey);
					},
				],
				[
					"a leverage change starts and succeeds",
					() => {
						const change = beginLeverageChange(liveMargin.changeKey);
						change.markSent({ expires: true });
						change.succeed();
					},
				],
			])("sends nothing when %s while the exchange answers", async (_name, change) => {
				mocks.readActiveAsset.mockImplementation(async ({ user, coin }: { user: string; coin: string }) => {
					change();
					return { user, coin, leverage: { type: "cross", value: 10 } };
				});
				await confirmAndExpectNothingSent("order-conditions-changed");
				mocks.session.active = true;
			});

			it("sends nothing when the answer comes after the signing deadline", async () => {
				mocks.readActiveAsset.mockImplementation(async ({ user, coin }: { user: string; coin: string }) => {
					clock += 15_001;
					return { user, coin, leverage: { type: "cross", value: 10 } };
				});
				await openForced();
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
				expect(queue.at(-1)?.status).toBe("failed");
			});
		});

		it("sends nothing when a leverage change succeeds while the order waits for its lock", async () => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			lockHook = () => {
				const change = beginLeverageChange(liveMargin.changeKey);
				change.markSent({ expires: true });
				change.succeed();
			};
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("refuses to confirm a review opened without live settings", async () => {
			liveMargin = { ...liveMargin, status: "loading" };
			await openForced();
			expect(rowValue("Leverage")).toBe(FALLBACK_VALUE_PLACEHOLDER);
			liveMargin = { ...liveMargin, status: "success" };
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
		});

		describe("read through the real leverage hook", () => {
			async function changeLeverage(value: number) {
				await act(async () => leverageHook.applyMarginAndLeverage("cross", value).catch(() => {}));
			}

			function receive(leverage: unknown) {
				pushActiveAsset(leverage);
				rerender();
			}

			beforeEach(() => {
				usesLeverageHook = true;
				const request = async (_endpoint: string, { action }: { action: unknown }) => mocks.updateLeverage(action);
				const client = createExchangeClient(
					{ address: OWNER, signTypedData: async (_typedData: unknown) => `0x${"1".repeat(128)}1b` } as never,
					false,
					undefined,
					{ isTestnet: false, request } as unknown as IRequestTransport,
				);
				mocks.sdkClient = Object.assign(client, { order: mocks.order, twapOrder: mocks.twapOrder });
				rerender();
			});

			afterEach(() => {
				mocks.sdkClient = null;
				setTransactionDelayProtectionReader(() => true);
			});

			it("asks the exchange after an accepted change instead of trusting an old snapshot", async () => {
				await changeLeverage(20);
				expect(mocks.updateLeverage).toHaveBeenCalledTimes(1);
				exchangeLeverage = { type: "cross", value: 20 };
				await openForced();
				expect(rowValue("Leverage")).toBe("5x · Cross");
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
				expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });

				receive({ type: "cross", value: 20 });
				await openForced();
				expect(rowValue("Leverage")).toBe("20x · Cross");
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
			});

			it.each([100, 16_000])(
				"refuses a frame of the step in between that arrives %d ms after two changes",
				async (delay) => {
					await changeLeverage(10);
					await changeLeverage(5);
					exchangeLeverage = { type: "cross", value: 5 };
					clock += delay;
					receive({ type: "cross", value: 10 });
					state = { ...state, ...freshReceipts() };
					await openForced();
					expect(rowValue("Leverage")).toBe("10x · Cross");
					await pressAfterLock();
					expect(mocks.order).not.toHaveBeenCalled();

					receive({ type: "cross", value: 5 });
					await openForced();
					await pressAfterLock();
					expect(mocks.order).toHaveBeenCalledTimes(1);
				},
			);

			it("sends nothing while a change is in flight", async () => {
				let answer: (value: unknown) => void = () => {};
				mocks.updateLeverage.mockImplementation(
					() =>
						new Promise((resolve) => {
							answer = resolve;
						}),
				);
				let change: Promise<unknown> = Promise.resolve();
				await openForced();
				expect(rowValue("Leverage")).toBe("5x · Cross");
				await act(async () => {
					change = leverageHook.applyMarginAndLeverage("cross", 20);
					await new Promise((resolve) => setTimeout(resolve, 0));
				});
				expect(mocks.updateLeverage).toHaveBeenCalledTimes(1);
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
				await act(async () => {
					answer({ status: "ok", response: { type: "default" } });
					await change;
				});
			});

			it("does not wait out an expiry the unanswered request does not carry", async () => {
				setTransactionDelayProtectionReader(() => false);
				mocks.updateLeverage.mockRejectedValue(new Error("connection lost"));
				await changeLeverage(20);
				expect(mocks.updateLeverage).toHaveBeenCalledTimes(1);
				const monotonicNow = performance.now();
				const monotonic = vi
					.spyOn(performance, "now")
					.mockImplementation(() => monotonicNow + LEVERAGE_CHANGE_SETTLE_MS * 1_000);
				receive({ type: "cross", value: 5 });
				state = { ...state, ...freshReceipts() };
				await openForced();
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
				monotonic.mockRestore();
			});

			it("waits out the action expiry after a change whose outcome is unknown", async () => {
				mocks.updateLeverage.mockRejectedValue(new Error("connection lost"));
				await changeLeverage(20);
				clock += 100;
				receive({ type: "cross", value: 5 });
				await openForced();
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();

				const monotonicNow = performance.now();
				const monotonic = vi
					.spyOn(performance, "now")
					.mockImplementation(() => monotonicNow + LEVERAGE_CHANGE_SETTLE_MS);
				receive({ type: "cross", value: 5 });
				state = { ...state, ...freshReceipts() };
				await openForced();
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
				monotonic.mockRestore();
			});

			it("keeps accepting the snapshot after the exchange explicitly rejects a change", async () => {
				mocks.updateLeverage.mockRejectedValue(
					Object.assign(new Error("rejected"), { name: "ApiRequestError", response: {} }),
				);
				await changeLeverage(20);
				expect(mocks.updateLeverage).toHaveBeenCalledTimes(1);
				await openForced();
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
			});

			it.each([
				["no mode", { value: 5 }],
				["an unknown mode", { type: "portfolio", value: 5 }],
				["no leverage", { type: "cross" }],
				["a fractional leverage", { type: "cross", value: 2.5 }],
				["a zero leverage", { type: "cross", value: 0 }],
			])("treats a setting with %s as unknown and sends nothing", async (_name, leverage) => {
				receive(leverage);
				await openForced();
				expect(rowValue("Leverage")).toBe(FALLBACK_VALUE_PLACEHOLDER);
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
			});
		});

		describe("TWAP", () => {
			async function openTwap(onSettled?: (outcome: OrderSubmitOutcome) => void) {
				const { input, draft } = buildRequest();
				const { worstPriceLimit: _limit, ...twapInput } = input;
				await act(async () =>
					confirmation.requestSubmit(
						{ ...twapInput, orderType: "twap", sizeValue: 50, sizeForOrder: "50", twapOrder: true, twapMinutesNum: 30 },
						{ ...draft, orderType: "twap", sizeValue: 50, sizeForOrder: "50", orderValue: 5000, twapMinutes: 30 },
						{ forcedReview: REVIEW, onSettled },
					),
				);
			}

			beforeEach(() => {
				mocks.twapOrder.mockResolvedValue({
					status: "ok",
					response: { type: "twapOrder", data: { status: { running: { twapId: 7 } } } },
				});
			});

			it("sends once while the settings still match", async () => {
				const onSettled = vi.fn();
				await openTwap(onSettled);
				await pressAfterLock();
				expect(mocks.twapOrder).toHaveBeenCalledTimes(1);
				expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
			});

			it("sends nothing when the settings change while it waits for its lock", async () => {
				const onSettled = vi.fn();
				await openTwap(onSettled);
				lockHook = () => {
					liveMargin = { ...liveMargin, marginMode: "isolated" };
				};
				await pressAfterLock();
				expect(mocks.twapOrder).not.toHaveBeenCalled();
				expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
				expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			});

			it("reports a failure after the request started as handed off", async () => {
				mocks.twapOrder.mockRejectedValue(new Error("connection lost"));
				const onSettled = vi.fn();
				await openTwap(onSettled);
				await pressAfterLock();
				expect(mocks.twapOrder).toHaveBeenCalledTimes(1);
				expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
			});
		});

		it("does not bind spot orders or ordinary reviews to the settings", async () => {
			const spotState: EntryOrderExecutionState = {
				...state,
				assetId: 10_107,
				szDecimals: 2,
				availability: { kind: "spot", baseAvailable: "100", quoteAvailable: "100000" },
			};
			const perpState = state;
			liveMargin = { ...liveMargin, status: "error", leverage: null, marginMode: null };
			state = spotState;
			const spot = buildRequest({ orderType: "limit", limitPrice: "99" });
			live = { ...live, price: 99 };
			await act(async () =>
				confirmation.requestSubmit(
					{
						...spot.input,
						market: { assetId: 10_107, kind: "spot", name: "@107", szDecimals: 2 },
						baseToken: "HYPE",
						reviewedMarginSettings: { leverage: null, marginMode: null },
					},
					{ ...spot.draft, assetId: 10_107, marketKind: "spot", isLeveraged: false, szDecimals: 2 },
					{ forcedReview: REVIEW },
				),
			);
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(mocks.order.mock.calls[0][0].orders[0].a).toBe(10_107);
			expect(mocks.readActiveAsset).not.toHaveBeenCalled();

			state = perpState;
			live = { price: 100, executionReferencePx: 100, markPx: 100 };
			const ordinary = buildRequest();
			const { reviewedMarginSettings: _bound, ...ordinaryInput } = ordinary.input;
			await act(async () => confirmation.requestSubmit(ordinaryInput, { ...BASE_DRAFT }));
			await press();
			await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
			expect(mocks.order).toHaveBeenCalledTimes(2);
			expect(mocks.readActiveAsset).not.toHaveBeenCalled();
		});
	});

	describe("trading authorization inside the review", () => {
		function deferAuthorization() {
			let finish: () => void = () => {};
			mocks.authorize.mockImplementation(
				() =>
					new Promise<void>((resolve) => {
						finish = resolve;
					}),
			);
			return async () => {
				await act(async () => {
					finish();
					await new Promise((resolve) => setTimeout(resolve, 0));
				});
				mocks.trading = { isSignerReady: true, needsAgent: false, isBuilderFeeReady: true, needsBuilderFee: false };
				rerender();
			};
		}

		function confirmButton() {
			const button = findConfirmButton();
			if (!button) throw new Error("Missing confirm");
			return button;
		}

		it.each([
			["builder fee", { isBuilderFeeReady: false, needsBuilderFee: true }],
			["Agent", { isSignerReady: false, needsAgent: true }],
		] as const)(
			"only authorizes on Enable when the %s is missing, then needs a new confirm after a new delay",
			async (_name, missing) => {
				mocks.trading = { ...mocks.trading, ...missing };
				const finishAuthorization = deferAuthorization();
				const onSettled = vi.fn();
				await openForced({}, onSettled);
				expect(confirmButton().textContent).toBe("Enable");
				clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
				await press();
				await press();
				expect(mocks.authorize).toHaveBeenCalledTimes(1);
				await finishAuthorization();
				expect(mocks.order).not.toHaveBeenCalled();
				expect(confirmation.pending).not.toBeNull();
				expect(confirmButton().textContent).not.toBe("Enable");

				await press();
				clock += FORCED_REVIEW_ACTIVATION_DELAY_MS - 1;
				await press();
				expect(mocks.order).not.toHaveBeenCalled();
				expect(onSettled).not.toHaveBeenCalled();

				clock += 1;
				await press();
				await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
				expect(mocks.order).toHaveBeenCalledTimes(1);
				expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
			},
		);

		it("sends nothing when the review is closed while trading is being enabled", async () => {
			mocks.trading = { ...mocks.trading, isBuilderFeeReady: false, needsBuilderFee: true };
			const finishAuthorization = deferAuthorization();
			await openForced();
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await press();
			act(() => confirmation.cancel());
			await finishAuthorization();
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await act(async () => confirmation.confirm());
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(confirmation.pending).toBeNull();
			expect(mocks.order).not.toHaveBeenCalled();
		});

		it("ignores a confirm that belongs to a review already closed or replaced", async () => {
			await openForced({ side: "buy" });
			const staleConfirm = confirmation.confirm;
			act(() => confirmation.cancel());
			await openForced({ side: "sell" });
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await act(async () => staleConfirm());
			expect(mocks.order).not.toHaveBeenCalled();
			expect(confirmation.pending?.draft.side).toBe("sell");
			await press();
			await vi.waitFor(() => expect(confirmation.isConfirming).toBe(false));
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(mocks.order.mock.calls[0][0].orders[0].b).toBe(false);
		});

		it("does not send when the price gets worse while trading is being enabled", async () => {
			mocks.trading = { ...mocks.trading, isBuilderFeeReady: false, needsBuilderFee: true };
			const finishAuthorization = deferAuthorization();
			await openForced();
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await press();
			moveReference(101);
			await finishAuthorization();
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
		});

		it("does not send when the account changes while trading is being enabled", async () => {
			mocks.trading = { ...mocks.trading, isSignerReady: false, needsAgent: true };
			const finishAuthorization = deferAuthorization();
			await openForced();
			clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await press();
			mocks.owner = OTHER_OWNER;
			await finishAuthorization();
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(mocks.toastError).toHaveBeenCalledTimes(1);
		});

		it("keeps an ordinary review sending after Enable without a second press", async () => {
			mocks.trading = { ...mocks.trading, isBuilderFeeReady: false, needsBuilderFee: true };
			const finishAuthorization = deferAuthorization();
			const { input } = buildRequest();
			await act(async () => confirmation.requestSubmit(input, { ...BASE_DRAFT }));
			expect(confirmButton().textContent).toBe("Enable");
			await press();
			await finishAuthorization();
			await vi.waitFor(() => expect(mocks.order).toHaveBeenCalledTimes(1));
		});
	});

	describe("whether the order was handed to the exchange", () => {
		it("reports false when the execution guard rejects a tightened slippage", async () => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			state.slippageBps = 100;
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "order-conditions-changed" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("reports false when the asset locks are unavailable", async () => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "coordination-unavailable" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("reports false when the signing deadline passes while the order waits", async () => {
			const onSettled = vi.fn();
			await openForced({}, onSettled);
			lockHook = () => {
				clock += 16_000;
			};
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("reports false for a malformed draft ID", async () => {
			const onSettled = vi.fn();
			await openForced({ clientOrderId: "0x1234" }, onSettled);
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
		});

		it("reports true when the request fails after it was sent", async () => {
			const onSettled = vi.fn();
			mocks.order.mockRejectedValueOnce(new Error("socket hang up"));
			await openForced({}, onSettled);
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
		});

		it("reports true when the exchange explicitly rejects the order", async () => {
			const onSettled = vi.fn();
			mocks.order.mockResolvedValueOnce({
				status: "ok",
				response: { type: "order", data: { statuses: [{ error: "Insufficient margin to place order." }] } },
			});
			await openForced({}, onSettled);
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(queue.at(-1)?.status).toBe("failed");
			expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
		});
	});
	describe("an AI draft filled from an order link", () => {
		const INSTANCE = "0123456789abcdef0123456789abcdef";

		function filledDraft(patch: Partial<AgentDraftContext> = {}): AgentDraftContext {
			return {
				id: DRAFT_ID,
				instance: INSTANCE,
				draftedAt: clock,
				expiresAt: clock + 300_000,
				network: "mainnet",
				account: OWNER,
				draftAccount: OWNER,
				marketIdentity: "synthetic:BTC",
				assetId: 0,
				phase: "filled",
				idStatus: "unused",
				autoOpen: "done",
				autoOpenGate: "never",
				fill: {
					side: "buy",
					orderType: "market",
					sizeMode: "base",
					size: "0.5",
					limitPrice: "",
					tif: "Gtc",
					reduceOnly: false,
					tpSlEnabled: false,
					tpPrice: "",
					slPrice: "",
				},
				fillSignature: null,
				formGeneration: getOrderFormGeneration(),
				...patch,
			};
		}

		function holdDraft(patch: Partial<AgentDraftContext> = {}) {
			act(() => {
				const context = filledDraft(patch);
				actions.fillOrderForm(context.fill, context.instance);
				setAgentDraft(context);
			});
		}

		async function openFromSurface(
			onSettled?: (outcome: OrderSubmitOutcome) => void,
			options: { withoutMarginSettings?: boolean } = {},
		) {
			const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
			if (!forced || forced === "blocked") throw new Error("Expected a forced review");
			const request = buildRequest({ clientOrderId: forced.clientOrderId });
			if (options.withoutMarginSettings) request.input.reviewedMarginSettings = undefined;
			await act(async () =>
				confirmation.requestSubmit(
					{ ...request.input, clientOrderId: forced.clientOrderId, claimClientOrderId: forced.claimClientOrderId },
					request.draft,
					{
						forcedReview: forced.review,
						onSettled: (outcome) => {
							forced.onSettled?.(outcome);
							onSettled?.(outcome);
						},
					},
				),
			);
			return forced;
		}

		function claimState() {
			return readDraftClaimState(OWNER, DRAFT_ID);
		}

		it("sends the draft ID shown in the review once, then ends the draft and records the ID as submitted", async () => {
			holdDraft();
			await openFromSurface();
			expect(rowValue("Source")).toBe("AI draft");
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(mocks.order.mock.calls[0][0].orders[0].c).toBe(DRAFT_ID);
			expect(getAgentDraft()?.phase).toBe("submitted");
			await vi.waitFor(() => expect(claimState()).toBe("submitted"));
		});

		it("sends nothing while another tab holds the same draft ID, says why, and keeps the draft", async () => {
			holdDraft();
			localStorage.setItem(
				"agents-draft-claims-v1",
				JSON.stringify({
					[`${OWNER}:${DRAFT_ID}`]: { token: "another-tab", state: "pending", expiresAt: clock + 300_000 },
				}),
			);
			const onSettled = vi.fn();
			await openFromSurface(onSettled);
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unavailable" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(claimState()).toBe("pending");
		});

		it("sends nothing when the draft ID check changed between the click and the send", async () => {
			holdDraft();
			const onSettled = vi.fn();
			await openFromSurface(onSettled);
			act(() => updateAgentDraft(INSTANCE, { idStatus: "checking" }));
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unavailable" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			expect(claimState()).toBe("none");
		});

		describe("after the claim, up to the exchange call", () => {
			const changes: Array<[string, () => void]> = [
				["the ID check starts again", () => updateAgentDraft(INSTANCE, { idStatus: "checking" })],
				["the exchange says the ID was used", () => updateAgentDraft(INSTANCE, { idStatus: "used" })],
				["the draft ends", () => setAgentDraft(null)],
				["another opening of a link replaces it", () => setAgentDraft(filledDraft({ instance: "f".repeat(32) }))],
				["the draft is bound to another account", () => updateAgentDraft(INSTANCE, { account: OTHER_OWNER })],
				["the order form was reset", () => actions.resetFormForMarket("synthetic:ETH")],
			];

			async function expectNothingSent(onSettled: ReturnType<typeof vi.fn>) {
				expect(mocks.order).not.toHaveBeenCalled();
				expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unavailable" });
				expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
				await vi.waitFor(() => expect(claimState()).toBe("none"));
			}

			it.each(changes)("sends nothing when %s while the exchange answers the margin check", async (_name, change) => {
				holdDraft();
				mocks.readActiveAsset.mockImplementation(async ({ user, coin }: { user: string; coin: string }) => {
					change();
					return { user, coin, leverage: { type: "cross", value: 10 } };
				});
				const onSettled = vi.fn();
				await openFromSurface(onSettled);
				await pressAfterLock();
				expect(mocks.readActiveAsset).toHaveBeenCalledTimes(1);
				await expectNothingSent(onSettled);
			});

			it.each(changes)("sends nothing when %s while the order waits for its asset lock", async (_name, change) => {
				holdDraft();
				lockHook = (name) => {
					if (name.startsWith("sairn-order-asset-v1")) change();
				};
				const onSettled = vi.fn();
				await openFromSurface(onSettled);
				await pressAfterLock();
				await expectNothingSent(onSettled);
			});

			it.each(changes)("sends nothing when %s right before the exchange call", async (_name, change) => {
				holdDraft();
				sdkBoundaryHook = change;
				const onSettled = vi.fn();
				await openFromSurface(onSettled);
				await pressAfterLock();
				await expectNothingSent(onSettled);
			});

			it("checks the draft at the exchange call even without reviewed margin settings", async () => {
				holdDraft();
				sdkBoundaryHook = () => updateAgentDraft(INSTANCE, { idStatus: "checking" });
				const onSettled = vi.fn();
				await openFromSurface(onSettled, { withoutMarginSettings: true });
				await pressAfterLock();
				await expectNothingSent(onSettled);
			});

			it("still sends once when nothing changed", async () => {
				holdDraft();
				const onSettled = vi.fn();
				await openFromSurface(onSettled, { withoutMarginSettings: true });
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
				expect(onSettled).toHaveBeenCalledWith({ handedOff: true });
				// The confirmation can close before the claim journal updates shared storage.
				await vi.waitFor(() => expect(claimState()).toBe("submitted"));
			});
		});

		it("sends nothing and releases the ID when the draft changed while its claim waited for the lock", async () => {
			holdDraft();
			const onSettled = vi.fn();
			await openFromSurface(onSettled);
			lockHook = (name) => {
				if (name === "sairn-agent-draft-claims-v1" && getAgentDraft()?.idStatus === "unused")
					updateAgentDraft(INSTANCE, { idStatus: "used" });
			};
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unavailable" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			await vi.waitFor(() => expect(claimState()).toBe("none"));
		});

		it("sends nothing when Web Locks are unavailable, and says this browser cannot keep the record", async () => {
			holdDraft();
			Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
			await openFromSurface();
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unsupported" });
		});

		it("releases the claim when a check after it stops the order, so nothing was sent", async () => {
			holdDraft();
			mocks.readActiveAsset.mockRejectedValueOnce(new Error("network"));
			const onSettled = vi.fn();
			await openFromSurface(onSettled);
			await pressAfterLock();
			expect(mocks.order).not.toHaveBeenCalled();
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			await vi.waitFor(() => expect(claimState()).toBe("none"));
			expect(getAgentDraft()?.phase).toBe("filled");
		});

		it("keeps the ID blocked when the request failed after it was sent", async () => {
			holdDraft();
			mocks.order.mockRejectedValueOnce(new Error("socket hang up"));
			await openFromSurface();
			await pressAfterLock();
			expect(mocks.order).toHaveBeenCalledTimes(1);
			expect(getAgentDraft()?.phase).toBe("submitted");
			await vi.waitFor(() => expect(claimState()).toBe("submitted"));
		});

		it("keeps the draft and its ID when the order was not handed off", async () => {
			holdDraft();
			mocks.trading = { ...mocks.trading, isSignerReady: false };
			await openFromSurface();
			act(() => confirmation.cancel());
			expect(mocks.order).not.toHaveBeenCalled();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(claimState()).toBe("none");
		});

		it("does not open a review before the exchange said the ID is unused", () => {
			holdDraft({ idStatus: "checking" });
			expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toBe("blocked");
			act(() => updateAgentDraft(INSTANCE, { idStatus: "failed" }));
			expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toBe("blocked");
		});

		it("does not open a review for another account or network", () => {
			holdDraft({ account: OTHER_OWNER });
			expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toBe("blocked");
			act(() => setAgentDraft(filledDraft({ network: "testnet" })));
			expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toBe("blocked");
		});

		it.each(["twap", "scale"] as const)(
			"does not open a review for a %s order while the draft is filled, so no order goes out without its ID",
			(orderType) => {
				holdDraft();
				act(() => actions.setOrderType(orderType));
				expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toBe("blocked");
				expect(getAgentDraft()?.phase).toBe("filled");
				act(() => actions.setOrderType("market"));
				expect(prepareAgentDraftSubmit(hookValue.getSessionIdentity)).toMatchObject({ clientOrderId: DRAFT_ID });
			},
		);

		it("sends no TWAP through a review that carries the draft, even after the draft ended", async () => {
			mocks.twapOrder.mockResolvedValue({
				status: "ok",
				response: { type: "twapOrder", data: { status: { running: { twapId: 7 } } } },
			});
			holdDraft();
			const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
			if (!forced || forced === "blocked") throw new Error("Expected a forced review");
			const { input, draft } = buildRequest();
			const { worstPriceLimit: _limit, ...twapInput } = input;
			const onSettled = vi.fn();
			await act(async () =>
				confirmation.requestSubmit(
					{
						...twapInput,
						orderType: "twap",
						sizeValue: 50,
						sizeForOrder: "50",
						twapOrder: true,
						twapMinutesNum: 30,
						clientOrderId: forced.clientOrderId,
						claimClientOrderId: forced.claimClientOrderId,
					},
					{ ...draft, orderType: "twap", sizeValue: 50, sizeForOrder: "50", orderValue: 5000, twapMinutes: 30 },
					{ forcedReview: forced.review, onSettled },
				),
			);
			act(() => updateAgentDraft(INSTANCE, { phase: "ended", endReason: "used" }));
			await pressAfterLock();
			expect(mocks.twapOrder).not.toHaveBeenCalled();
			expect(queue.at(-1)?.error).toMatchObject({ code: "ai-draft-unavailable" });
			expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
			expect(claimState()).toBe("none");
		});

		describe("the signing deadline counts the wait for the draft ID claim", () => {
			function holdLocks() {
				lockHook = (name) => {
					if (name === "sairn-agent-draft-claims-v1") clock += 4_000;
					if (name.startsWith("sairn-order-asset-v1")) clock += 12_000;
					Object.assign(state, freshReceipts());
					liveMargin = { ...liveMargin, receivedAt: clock };
					pushActiveAsset(mocks.activeAssetData && (mocks.activeAssetData as { leverage: unknown }).leverage);
				};
			}

			function holdSpot() {
				state.assetId = SPOT_ASSET_ID;
				state.szDecimals = 2;
				state.availability = { kind: "spot", baseAvailable: "100", quoteAvailable: "100000" };
			}

			it.each([
				["a spot draft", true],
				["a perp draft", false],
			] as const)("sends nothing for %s when the claim and the asset lock together pass it", async (_name, spot) => {
				holdDraft(spot ? { assetId: SPOT_ASSET_ID } : {});
				if (spot) holdSpot();
				const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
				if (!forced || forced === "blocked") throw new Error("Expected a forced review");
				const request = buildRequest({ spot, clientOrderId: forced.clientOrderId });
				const onSettled = vi.fn();
				await act(async () =>
					confirmation.requestSubmit(
						{ ...request.input, claimClientOrderId: forced.claimClientOrderId },
						request.draft,
						{ forcedReview: forced.review, onSettled },
					),
				);
				holdLocks();
				await pressAfterLock();
				expect(mocks.order).not.toHaveBeenCalled();
				expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
				await vi.waitFor(() => expect(claimState()).toBe("none"));
				expect(getAgentDraft()?.phase).toBe("filled");
			});

			it("sends nothing when the exchange's answer about the draft ID comes after the deadline", async () => {
				holdDraft();
				const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
				if (!forced || forced === "blocked") throw new Error("Expected a forced review");
				const request = buildRequest({ clientOrderId: forced.clientOrderId });
				const onSettled = vi.fn();
				await act(async () =>
					confirmation.requestSubmit(
						{ ...request.input, claimClientOrderId: forced.claimClientOrderId },
						request.draft,
						{ forcedReview: forced.review, onSettled },
					),
				);
				mocks.readOrderStatus.mockImplementation(async () => {
					clock += 16_000;
					Object.assign(state, freshReceipts());
					liveMargin = { ...liveMargin, receivedAt: clock };
					return { status: "unknownOid" };
				});
				await pressAfterLock();
				expect(mocks.readOrderStatus).toHaveBeenCalledTimes(1);
				expect(mocks.order).not.toHaveBeenCalled();
				expect(onSettled).toHaveBeenCalledWith({ handedOff: false });
				await vi.waitFor(() => expect(claimState()).toBe("none"));
				expect(getAgentDraft()?.phase).toBe("filled");
			});

			it("reports a draft ID the exchange already knows and one it could not check, sending nothing", async () => {
				for (const [answer, code] of [
					[{ status: "order", order: { order: { oid: 1 }, status: "filled", statusTimestamp: 1 } }, "ai-draft-used"],
					[{ status: "error" }, "ai-draft-unchecked"],
				] as const) {
					holdDraft();
					const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
					if (!forced || forced === "blocked") throw new Error("Expected a forced review");
					const request = buildRequest({ clientOrderId: forced.clientOrderId });
					await act(async () =>
						confirmation.requestSubmit(
							{ ...request.input, claimClientOrderId: forced.claimClientOrderId },
							request.draft,
							{ forcedReview: forced.review },
						),
					);
					mocks.readOrderStatus.mockImplementation(async () => answer);
					await pressAfterLock();
					expect(mocks.order).not.toHaveBeenCalled();
					expect(queue.at(-1)?.error).toMatchObject({ code });
					await vi.waitFor(() => expect(claimState()).toBe("none"));
				}
			});

			it("still sends a spot draft whose claim and asset lock stay inside the deadline", async () => {
				holdDraft({ assetId: SPOT_ASSET_ID });
				holdSpot();
				const forced = prepareAgentDraftSubmit(hookValue.getSessionIdentity);
				if (!forced || forced === "blocked") throw new Error("Expected a forced review");
				const request = buildRequest({ spot: true, clientOrderId: forced.clientOrderId });
				await act(async () =>
					confirmation.requestSubmit(
						{ ...request.input, claimClientOrderId: forced.claimClientOrderId },
						request.draft,
						{ forcedReview: forced.review },
					),
				);
				lockHook = (name) => {
					if (name.startsWith("sairn-order-asset-v1")) clock += 12_000;
					Object.assign(state, freshReceipts());
				};
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
				expect(mocks.order.mock.calls[0][0].orders[0]).toMatchObject({ a: SPOT_ASSET_ID, c: DRAFT_ID });
				await vi.waitFor(() => expect(claimState()).toBe("submitted"));
			});

			it("leaves an ordinary spot order's deadline to the order call", async () => {
				holdSpot();
				const request = buildRequest({ spot: true });
				const { clientOrderId: _id, ...input } = request.input;
				await act(async () => confirmation.requestSubmit(input, request.draft));
				lockHook = (name) => {
					if (name.startsWith("sairn-order-asset-v1")) clock += 12_000;
					Object.assign(state, freshReceipts());
				};
				await pressAfterLock();
				expect(mocks.order).toHaveBeenCalledTimes(1);
			});
		});

		it("routes every order through the review while the draft is filled, even with confirmations off", async () => {
			act(() => settings.setSkipOrderConfirmation(true));
			holdDraft();
			await openFromSurface();
			expect(document.querySelector('[role="dialog"]')).not.toBeNull();
			expect(getSkipOrderConfirmation()).toBe(true);
		});
	});
});

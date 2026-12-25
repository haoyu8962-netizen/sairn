/** @vitest-environment jsdom */

import { IDBFactory } from "fake-indexeddb";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { encodeOrderFragment, type OrderDraft } from "@sairn/hl-core/order-link";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Big from "big.js";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The AI draft from the real order panels to the exchange boundary (ADR 0065, docs/confirmation-surfaces.md): the
 * real draft host fills the real order-entry store, the real `TradePanel` or `MobileTradeView` asks the real bridge,
 * opens the real confirmation dialog through the real `useOrderConfirmation`, and the real `useOrderSubmit` claims the
 * draft ID and calls the trading client, which this file replaces to read what would be sent. Children that do not
 * take part (summaries, settings dialogs, the token selector) and the account data hook are doubles.
 */

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER_OWNER = "0x2222222222222222222222222222222222222222";
const DRAFT_ID = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";
const NEWER_ID = "0x53410100bbbbbbbbbbbbbbbbbbbbbbbb";
const SPOT_ASSET_ID = 10_107;
const CLAIMS_KEY = "agents-draft-claims-v1";

const state = vi.hoisted(() => ({
	clock: 1_800_000_000_000,
	kind: "perp" as "perp" | "spot",
	markPx: "100000",
	midPx: null as string | null,
	position: null as null | Record<string, unknown>,
	order: vi.fn(),
	twapOrder: vi.fn(),
	updateLeverage: vi.fn(),
	readActiveAsset: vi.fn(),
	readOrderStatus: vi.fn(),
	owner: "0x1111111111111111111111111111111111111111",
	session: { id: Symbol("agent-draft-panel-submit"), active: true },
	margin: { leverage: 10 as number, marginMode: "cross" as "cross" | "isolated" },
	exchangeLeverage: null as null | { type: string; value: number },
	orderStatus: {} as Record<string, unknown>,
	toastInfo: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("@/config/agents-features", () => ({ AGENTS_FEATURES: { enabled: true, autoEnabled: false } }));

vi.mock("sonner", async (importOriginal) => {
	const actual = await importOriginal<typeof import("sonner")>();
	return {
		...actual,
		toast: Object.assign(vi.fn(), actual.toast, { info: state.toastInfo, error: state.toastError }),
	};
});

vi.mock("@sairn/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/ui")>()),
	Tooltip: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("wagmi", async () => {
	const { wagmiMock } = await import("@/lib/tests/harness/wallet-session-stage");
	return {
		useConnection: () => ({ ...wagmiMock.useConnection(), chainId: 42161 }),
		useSwitchChain: () => ({ isPending: false, mutate: vi.fn(), switchChain: vi.fn() }),
		useWalletClient: () => ({ data: { account: { address: OWNER } }, error: null, isLoading: false }),
	};
});
vi.mock("@privy-io/react-auth", async () => (await import("@/lib/tests/harness/wallet-session-stage")).privyMock);
vi.mock("@privy-io/wagmi", async () => (await import("@/lib/tests/harness/wallet-session-stage")).privyWagmiMock);

vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		trading: { order: state.order, twapOrder: state.twapOrder, updateLeverage: state.updateLeverage },
		user: {},
		info: {},
		subscription: {},
		userWalletMismatch: false,
	}),
}));
vi.mock("../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => ({ assertCurrent: () => {} }),
}));
vi.mock("../../../packages/hl-react/src/signing/use-trading-status", () => ({
	useTradingStatus: () => ({
		isSignerReady: true,
		needsAgent: false,
		isBuilderFeeReady: true,
		needsBuilderFee: false,
		isReady: true,
		signaturesRequired: 0,
		isLoading: false,
		isSignerLoading: false,
		isBuilderFeeLoading: false,
	}),
}));
vi.mock("../../../packages/hl-react/src/signing/use-trading-authorization", () => ({
	useTradingAuthorization: () => ({ authorize: vi.fn(async () => {}), status: "idle", error: null }),
}));

function hyperliquidValue() {
	return {
		clientKey: state.owner,
		env: "Mainnet" as const,
		sessionMode: "wallet" as const,
		exchangeSession: state.session,
		exchangeLifecycle: state.session,
		enforceLegalActions: false,
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		info: { activeAssetData: state.readActiveAsset, orderStatus: state.readOrderStatus },
	};
}

vi.mock("@sairn/hl-react/provider", () => ({ useHyperliquid: () => hyperliquidValue() }));
vi.mock("@sairn/hl-react", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react")>()),
	useConnectionWalletClient: () => ({ data: { account: { address: OWNER } }, error: null, isLoading: false }),
	useInfo: () => state.orderStatus,
}));

function market() {
	const spot = state.kind === "spot";
	return {
		assetId: spot ? SPOT_ASSET_ID : 0,
		kind: state.kind,
		name: spot ? "@107" : "BTC",
		pairName: spot ? "HYPE/USDC" : "BTC-USDC",
		szDecimals: spot ? 2 : 5,
		maxLeverage: 40,
		marginMetadataReady: true,
		markPx: state.markPx,
		midPx: state.midPx ?? state.markPx,
		prevDayPx: state.markPx,
		markPriceStatus: "success",
		markPriceReceivedAt: state.clock,
		midPriceReceivedAt: state.clock,
	};
}

vi.mock("@/lib/hyperliquid", async () => {
	const harness = await import("@/lib/tests/harness/wallet-session-stage");
	return {
		...harness.hyperliquidSessionMock,
		useHyperliquid: () => hyperliquidValue(),
		useExchange: (await import("@sairn/hl-react/hooks/useExchange")).useExchange,
		useTradingGuard: (await import("@sairn/hl-react/hooks/useTradingGuard")).useTradingGuard,
		getMarketCapabilities: () => ({
			isOnlyIsolated: false,
			allowsCrossMargin: true,
			hasReduceOnly: state.kind === "perp",
			hasTpSl: state.kind === "perp",
			isLeveraged: state.kind === "perp",
		}),
		useLegalStatus: () => ({ data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } }),
		useSelectedMarketInfo: () => ({ data: market() }),
		useMarketsInfo: () => ({
			spotMarkets: [],
			isLoading: false,
			error: null,
			getMarketByName: () => market(),
			getMarketInfo: () => market(),
		}),
		useTradingAuthorization: () => ({ authorize: vi.fn(async () => {}), status: "idle" }),
		useTradingStatus: () => ({
			isBuilderFeeLoading: false,
			isReady: true,
			isSignerLoading: false,
			isSignerReady: true,
			signerMode: "owner",
		}),
		useUserPositions: () => ({
			getPosition: () => state.position,
			hasError: false,
			isLoading: false,
			isStale: false,
			receivedAt: state.clock,
		}),
		useSubscription: (method: string) => ({
			status: "active",
			isStale: false,
			data: method === "twapStates" ? { states: [] } : { history: [] },
			lastMessageAt: state.clock,
		}),
		useInfo: () => ({ data: undefined }),
	};
});
vi.mock("@/lib/hyperliquid/markets", async () => {
	const { AUTHORITATIVE_CATALOG_STATE, catalogPerpMeta, catalogSpotMeta } = await import(
		"@/lib/tests/harness/agent-draft-catalog"
	);
	return {
		useMarkets: () => ({
			catalogState: AUTHORITATIVE_CATALOG_STATE,
			catalogQueries: {
				allPerpMetas: { data: [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])] },
				spotMeta: {
					data: catalogSpotMeta(
						[
							{ name: "USDC", index: 0, szDecimals: 8 },
							{ name: "HYPE", index: 150, szDecimals: 2 },
						],
						[{ name: "@107", index: 107, tokens: [150, 0] }],
					),
				},
			},
		}),
	};
});
vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: state.kind === "spot" ? "@107" : "BTC",
		marketName: state.kind === "spot" ? "@107" : "BTC",
		scope: state.kind,
		setScope: vi.fn(),
	}),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, isError: false, isResolved: true, tradeRestricted: false }),
}));

vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tif", () => ({ TradeFormTif: () => null }));
vi.mock("@/components/trade/tradebox/trade-header", () => ({ TradeHeader: () => null }));
vi.mock("@/components/trade/tradebox/order-summary", () => ({ OrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/scale-order-summary", () => ({ ScaleOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/twap-order-summary", () => ({ TwapOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-scale", () => ({ TradeFormScale: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-twap", () => ({ TradeFormTwap: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tp-sl", () => ({ TradeFormTpSl: () => null }));
vi.mock("@/components/trade/tradebox/margin-mode-modal", () => ({ MarginModeModal: () => null }));
vi.mock("@/components/trade/tradebox/lazy-trade-settings-modals", () => ({
	AccountModeModal: () => null,
	LeverageModal: () => null,
	MarginModeModal: () => null,
	MaxSlippageModal: () => null,
	warmTradeSettingsModals: vi.fn(),
}));
vi.mock("@/components/ui/lazy-dialog-host", () => ({ LazyDialogHost: () => null }));
vi.mock("@/components/trade/mobile/mobile-bottom-nav", () => ({ MobileBottomNavSpacer: () => null }));
vi.mock("@/lib/lazy", () => ({
	createLazyComponent: () => () => null,
	createRetryableLazyComponent: () => () => null,
	preloadLazyComponents: () => Promise.resolve(),
}));
vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: vi.fn() }),
	useEstablishConnectionModalActions: () => ({ open: vi.fn() }),
	useSettingsDialogActions: () => ({ open: vi.fn() }),
	useSwapModalActions: () => ({ open: vi.fn() }),
}));
vi.mock("@/hooks/trade/use-account-abstraction-control", () => ({
	useAccountAbstractionControl: () => ({
		accountAbstraction: "disabled",
		canSet: false,
		isLoading: false,
		isUpdating: false,
		portfolioMarginActivationEnabled: false,
		setAccountAbstraction: vi.fn(async () => false),
	}),
}));
vi.mock("@/hooks/trade/use-builder-fee-config", () => ({ useBuilderFeeTenthsBps: () => 0 }));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, unavailableReason: null }),
}));
vi.mock("@/hooks/trade/use-fee-rates", () => ({
	useMarketFeeRates: () => ({ makerRate: 0.0001, takerRate: 0.0002 }),
}));
vi.mock("@/hooks/trade/use-market-slippage-estimate", () => ({ useMarketSlippageEstimate: () => null }));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/hooks/trade/use-prospective-cross-margin-account", () => ({
	useProspectiveCrossMarginAccount: () => ({ account: null, existingPosition: null }),
}));
vi.mock("@/hooks/trade/use-order-entry-data", async (importOriginal) => {
	const { getConversionPrice } = await importOriginal<typeof import("@/hooks/trade/use-order-entry-data")>();
	const { getOrderValue, getSizeStringFromInput } = await import("@/domain/trade/order/size");
	function useOrderEntryData(input: {
		sizeInput: string;
		sizeMode: "base" | "quote";
		limitPx?: number;
		orderValueForSize?: (size: string) => number | undefined;
	}) {
		const spot = state.kind === "spot";
		const conversionPrice = getConversionPrice(Number(state.markPx), input.limitPx);
		const size = input.sizeMode === "quote"
			? getSizeStringFromInput({ ...input, price: conversionPrice, szDecimals: spot ? 2 : 5 })
			: input.sizeInput;
		const orderValue = input.orderValueForSize?.(size) ?? getOrderValue(Number(size), conversionPrice);
		return {
			accountAbstraction: "unifiedAccount",
			allowsIsolatedMarginRemoval: false,
			applyMarginAndLeverage: vi.fn(),
			applySizePercent: vi.fn(),
			beginSizePercentGesture: vi.fn(),
			endSizePercentGesture: vi.fn(),
			availabilityMaxAgeMs: 20_000,
			availabilityReceivedAt: state.clock,
			availabilityStatus: "success",
			availableBalance: 1_000_000,
			displayAvailableBalance: 1_000_000,
			availableBalanceToken: "USDC",
			baseToken: spot ? "HYPE" : "BTC",
			sizeModeLabel: input.sizeMode === "quote" ? "USDC" : spot ? "HYPE" : "BTC",
			capabilities: { hasReduceOnly: !spot, hasTpSl: !spot },
			committedLeverage: null,
			conversionPrice,
			currentLeverage: state.margin.leverage,
			executionAvailability: spot
				? { kind: "spot", baseAvailable: "1000000", quoteAvailable: "100000000" }
				: { kind: "perp", maxBaseBySide: { buy: "1000", sell: "1000" } },
			hasAvailabilityError: false,
			hasPosition: state.position !== null,
			isAvailabilityBlocked: false,
			isBalanceAvailabilityBlocked: false,
			isAwaitingFirstDeposit: false,
			isAvailabilityLoading: false,
			isAvailabilityStale: false,
			isLeverageUpdating: false,
			isOpenInterestCapped: false,
			isSpotMarket: spot,
			isSwitchingMode: false,
			leverage: state.margin.leverage,
			leverageInteractionIdentity: "Mainnet:BTC",
			liveMarginSettings: {
				changeKey: `Mainnet:${OWNER}:0`,
				accountAddress: OWNER,
				assetId: 0,
				status: "success",
				receivedAt: state.clock,
				maxAgeMs: 20_000,
				leverage: state.margin.leverage,
				marginMode: state.margin.marginMode,
			},
			marginMode: state.margin.marginMode,
			maxLeverage: 40,
			maxSize: 1000,
			orderValue,
			pendingLeverage: null,
			positionStateReady: true,
			quoteToken: "USDC",
			requiresAvailableBalance: true,
			resetPendingLeverage: vi.fn(),
			setPendingLeverage: vi.fn(),
			sideLabels: { buy: "Buy", sell: "Sell", buyAria: "Buy", sellAria: "Sell" },
			sizeForOrder: size,
			sizeValue: Number(size || 0),
			spotBalance: { baseAvailable: 1_000_000, quoteAvailable: 100_000_000 },
			spotBuyQuoteCost: orderValue,
			switchModeError: null,
			szDecimals: spot ? 2 : 5,
			toggleSizeDenomination: vi.fn(),
		};
	}
	return { useOrderEntryData };
});

import { AgentDraftHost } from "@/components/agents/order-draft/agent-draft-host";
import { MobileTradeView } from "@/components/trade/mobile/mobile-trade-view";
import { TradePanel } from "@/components/trade/tradebox/trade-panel";
import { FORCED_REVIEW_ACTIVATION_DELAY_MS } from "@/domain/trade/forced-order-review";
import { readDraftClaimState } from "@/lib/agents/draft-claims";
import {
	readStoredOrderDraft,
	resetOrderDraftSessionForTests,
	storeOpenedOrderLink,
	updateStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { createFakeLockManager, installFakeLockManager } from "@/lib/tests/harness/fake-lock-manager";
import { resetWalletSessionStage } from "@/lib/tests/harness/wallet-session-stage";
import { resetLeverageChangesForTests } from "@/lib/trade/leverage-change-tracker";
import { getDefaultOrderSubmissionFeedbackMessage } from "@/lib/trade/order-submission-feedback";
import { getAgentDraft, setAgentDraft } from "@/stores/use-agent-draft-store";
import { getSkipOrderConfirmation, useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import { getOrderEntryFormSnapshot, useOrderEntryActions, useSizeMode } from "@/stores/use-order-entry-store";
import { getOrderQueueItems } from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Surface = "desktop" | "mobile";

let actions: ReturnType<typeof useOrderEntryActions>;
let settings: ReturnType<typeof useGlobalSettingsActions>;
let renders = 0;

function ActionsProbe() {
	actions = useOrderEntryActions();
	settings = useGlobalSettingsActions();
	return null;
}

/** The phone surface as `MobileTradeLayout` mounts it; `revision` makes every test render reach the view. */
function MobileSurface({ revision }: { revision: number }) {
	const sizeMode = useSizeMode();
	const { setSizeMode } = useOrderEntryActions();
	return createElement(MobileTradeView, { key: "view", sizeMode, onSizeModeChange: setSizeMode, "data-revision": revision } as never);
}

function draft(patch: Partial<OrderDraft> = {}): OrderDraft {
	return {
		network: "mainnet",
		market: "perp:BTC",
		assetId: 0,
		side: "buy",
		type: "market",
		reduceOnly: false,
		size: "0.01",
		expiresAt: Math.floor(state.clock / 1000) + 300,
		id: DRAFT_ID,
		...patch,
	};
}

async function acceptLink(linkDraft: OrderDraft) {
	await act(async () => {
		storeOpenedOrderLink(encodeOrderFragment(linkDraft), state.clock);
		const instance = readStoredOrderDraft()?.instance as string;
		updateStoredOrderDraft(instance, { acceptedAt: state.clock, expiresAt: linkDraft.expiresAt * 1000 });
	});
}

function unusedAnswer() {
	return {
		data: { status: "unknownOid" },
		isSuccess: true,
		isError: false,
		fetchStatus: "idle",
		dataUpdatedAt: state.clock + 1,
		errorUpdatedAt: 0,
		refetch: vi.fn(),
	};
}

function rows(): Map<string, string> {
	const list = document.querySelector('[data-testid="order-confirmation-rows"]');
	return new Map(
		[...(list?.children ?? [])].map((row) => [
			row.querySelector("dt")?.textContent ?? "",
			row.querySelector("dd")?.textContent ?? "",
		]),
	);
}

function displayedNumber(text: string | undefined): Big {
	if (text === undefined) throw new Error("Missing row");
	return Big(text.replace(/[^0-9.]/g, ""));
}

function sentOrders() {
	return state.order.mock.calls.map((call) => call[0] as { orders: Array<Record<string, unknown>>; grouping: string });
}

/**
 * Each case mounts the real panels and waits through the dialog's transitions, so a loaded machine can take longer than
 * Vitest's five-second default. A case that still times out keeps running after Vitest moves on; `afterEach` waits for
 * it, so its confirmation cannot call the exchange double during the next case.
 */
const CASE_TIMEOUT_MS = 30_000;

describe("an AI draft from the real order panel to the exchange", { timeout: CASE_TIMEOUT_MS }, () => {
	let running: Promise<unknown> | null = null;

	function panelCase(name: string, body: () => Promise<void>) {
		it(name, () => {
			running = body();
			return running;
		});
	}

	let container: HTMLDivElement;
	let root: Root;
	let query: QueryClient;
	let surface: Surface;
	let locks: LockManager;
	let restoreLocks: () => void;

	function tree(current: Surface) {
		return createElement(
			QueryClientProvider,
			{ client: query },
			createElement(
				I18nProvider,
				{ i18n },
				createElement(ActionsProbe),
				createElement(AgentDraftHost, { orderEntryDraftReady: true }),
				current === "desktop"
					? createElement(TradePanel, { key: "desktop" })
					: createElement(MobileSurface, { key: "mobile", revision: ++renders }),
			),
		);
	}

	async function render(current: Surface = surface) {
		surface = current;
		await act(async () => root.render(tree(current)));
	}

	function orderButton(): HTMLButtonElement {
		const button =
			surface === "desktop"
				? container.querySelector<HTMLButtonElement>('[data-slot="trade-panel-footer"] button.select-none')
				: container.querySelector<HTMLButtonElement>('[data-slot="mobile-order-cta"] button');
		if (!button) throw new Error(`Missing the ${surface} order button`);
		return button;
	}

	async function pressOrderButton() {
		await act(async () => orderButton().click());
	}

	async function pressHint(name: string) {
		const button = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="agent-draft-hint"] button')].find(
			(candidate) => candidate.textContent === name,
		);
		if (button) await act(async () => button.click());
	}

	function confirmButton(): HTMLButtonElement {
		const button = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
			.filter((candidate) => candidate.getAttribute("aria-label") !== "Close order confirmation")
			.at(-1);
		if (!button) throw new Error("Missing the confirm button");
		return button;
	}

	async function confirmAfterLock() {
		state.clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
		const previous = getOrderQueueItems().at(-1)?.id;
		await act(async () => {
			confirmButton().click();
			await vi.waitFor(() => {
				const attempt = getOrderQueueItems().at(-1);
				expect(attempt?.id).toBeDefined();
				expect(attempt?.id).not.toBe(previous);
				expect(attempt?.status).not.toBe("pending");
			}, { interval: 5 });
		});
		// Once the queue reports the result, the submitter settles the claim in the background.
		await act(async () => locks.request("sairn-agent-draft-claims-v1", () => undefined));
	}

	beforeEach(async () => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		state.clock = 1_800_000_000_000;
		vi.spyOn(Date, "now").mockImplementation(() => state.clock);
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		sessionStorage.clear();
		localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${OWNER}`,
			JSON.stringify({ version: 1, epoch: "agent-draft-panel-submit", state: "active" }),
		);
		locks = createFakeLockManager();
		restoreLocks = installFakeLockManager(locks);
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		resetWalletSessionStage("connected");
		resetOrderDraftSessionForTests();
		resetLeverageChangesForTests();
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		setAgentDraft(null);
		state.kind = "perp";
		state.markPx = "100000";
		state.midPx = null;
		state.position = null;
		state.margin = { leverage: 10, marginMode: "cross" };
		state.exchangeLeverage = null;
		state.orderStatus = unusedAnswer();
		state.owner = OWNER;
		state.session = { id: Symbol("agent-draft-panel-submit"), active: true };
		state.readOrderStatus.mockReset().mockImplementation(async () => ({ status: "unknownOid" }));
		state.toastInfo.mockReset();
		state.toastError.mockReset();
		state.order.mockReset().mockImplementation(async (params: { orders: unknown[] }) => ({
			status: "ok",
			response: { type: "order", data: { statuses: params.orders.map(() => ({ resting: { oid: 123 } })) } },
		}));
		state.readActiveAsset.mockReset().mockImplementation(async ({ user, coin }: { user: string; coin: string }) => ({
			user,
			coin,
			leverage: state.exchangeLeverage ?? { type: state.margin.marginMode, value: state.margin.leverage },
		}));
		query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
		surface = "desktop";
	});

	afterEach(async () => {
		const unfinished = running;
		running = null;
		await unfinished?.catch(() => undefined);
		await act(async () => root?.unmount());
		container.remove();
		query.clear();
		restoreLocks();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	async function fillFromLink(linkDraft: OrderDraft, start: Surface) {
		await render(start);
		await act(async () => {
			settings.setSkipOrderConfirmation(true);
			actions.resetFormForMarket(state.kind === "spot" ? "Mainnet:@107" : "Mainnet:BTC");
			actions.resetForm();
		});
		expect(getSkipOrderConfirmation()).toBe(true);
		await acceptLink(linkDraft);
		await render(start);
		await render(start);
		expect(getAgentDraft()).toMatchObject({ id: linkDraft.id, phase: "filled", idStatus: "unused" });
		expect(getAgentDraft()?.autoOpen).toBe("done");
		const close = document.querySelector<HTMLButtonElement>('[aria-label="Close order confirmation"]');
		expect(close, "the one-time automatic review opened").not.toBeNull();
		await act(async () => {
			close?.click();
			await new Promise((resolve) => setTimeout(resolve, 300));
		});
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(state.order).not.toHaveBeenCalled();
	}

	interface Case {
		name: string;
		kind: "perp" | "spot";
		draft: OrderDraft;
		position?: Record<string, unknown>;
	}

	const CASES: Case[] = [
		{ name: "a perp market order", kind: "perp", draft: draft() },
		{
			name: "a perp limit order with TP/SL",
			kind: "perp",
			draft: draft({
				type: "limit",
				tif: "Gtc",
				limitPrice: "99000",
				takeProfit: "110000",
				stopLoss: "95000",
				size: "0.02",
			}),
		},
		{
			name: "a perp reduce-only market sell",
			kind: "perp",
			draft: draft({ side: "sell", reduceOnly: true, size: "0.01" }),
			position: {
				coin: "BTC",
				szi: "0.05",
				entryPx: "98000",
				positionValue: "5000",
				unrealizedPnl: "100",
				returnOnEquity: "0.2",
				liquidationPx: null,
				marginUsed: "500",
				maxLeverage: 40,
				leverage: { type: "cross", value: 10 },
				cumFunding: { allTime: "0", sinceOpen: "0", sinceChange: "0" },
			},
		},
		{
			name: "a spot limit order",
			kind: "spot",
			draft: draft({ market: "spot:HYPE/USDC", assetId: SPOT_ASSET_ID, type: "limit", tif: "Gtc", limitPrice: "29.9", size: "3" }),
		},
		{
			name: "a spot market order",
			kind: "spot",
			draft: draft({ market: "spot:HYPE/USDC", assetId: SPOT_ASSET_ID, size: "3" }),
		},
	];

	for (const { name, kind, draft: linkDraft, position } of CASES) {
		for (const [start, end] of [
			["desktop", "mobile"],
			["mobile", "desktop"],
		] as const) {
			panelCase(`sends ${name} once, as reviewed, with the draft ID, after switching ${start} to ${end}`, async () => {
				state.kind = kind;
				state.markPx = kind === "spot" ? "30" : "100000";
				state.position = position ?? null;
				await fillFromLink(linkDraft, start);
				await render(end);
				expect(getOrderEntryFormSnapshot().size).toBe(linkDraft.size);
				await pressOrderButton();
				const shown = rows();
				expect(shown.get("Source")).toBe("AI draft");
				expect(displayedNumber(shown.get("Size")).eq(linkDraft.size as string)).toBe(true);
				await confirmAfterLock();
				const sent = sentOrders();
				expect(sent).toHaveLength(1);
				const [entry, ...children] = sent[0].orders;
				expect(entry.c).toBe(DRAFT_ID);
				expect(entry.a).toBe(linkDraft.assetId);
				expect(entry.b).toBe(linkDraft.side === "buy");
				expect(Big(entry.s as string).eq(linkDraft.size as string)).toBe(true);
				expect(entry.r).toBe(linkDraft.reduceOnly);
				const sideLabels = kind === "spot" ? { buy: "Buy", sell: "Sell" } : { buy: "Long", sell: "Short" };
				expect(shown.get("Action")).toBe(entry.b ? sideLabels.buy : sideLabels.sell);
				expect(shown.get("Reduce Only") === "Yes").toBe(entry.r);
				const triggers = children.map((child) => (child.t as { trigger: { triggerPx: string } }).trigger.triggerPx);
				const shownTriggers = ["Take Profit", "Stop Loss"]
					.filter((label) => shown.has(label))
					.map((label) => displayedNumber(shown.get(label)).toString());
				expect(shownTriggers).toEqual(triggers.map((price) => Big(price).toString()));
				if (linkDraft.type === "limit") {
					expect(Big(entry.p as string).eq(linkDraft.limitPrice as string)).toBe(true);
					expect(displayedNumber(shown.get("Price")).eq(entry.p as string)).toBe(true);
					expect(entry.t).toMatchObject({ limit: { tif: linkDraft.tif } });
					if (kind === "spot") {
						expect(children).toEqual([]);
						expect(sent[0].grouping).toBe("na");
					} else {
						expect(children.map((child) => Big((child.t as { trigger: { triggerPx: string } }).trigger.triggerPx).toString())).toEqual([
							linkDraft.takeProfit,
							linkDraft.stopLoss,
						]);
						expect(sent[0].grouping).toBe("normalTpsl");
					}
				} else {
					expect(children).toEqual([]);
					expect(displayedNumber(shown.get("Worst Price")).eq(entry.p as string)).toBe(true);
				}
				if (kind === "perp") expect(shown.get("Leverage")).toBe("10x · Cross");
				expect(getAgentDraft()?.phase).toBe("submitted");
				await vi.waitFor(() => expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("submitted"));
				await pressOrderButton();
				expect(sentOrders()).toHaveLength(1);
			});
		}
	}

	for (const current of ["desktop", "mobile"] as const) {
		panelCase(`reviews the rounded size and the live price separately for a USDC market buy on ${current}`, async () => {
			state.kind = "spot";
			state.markPx = "30";
			state.midPx = "33";
			await fillFromLink(draft({ market: "spot:HYPE/USDC", assetId: SPOT_ASSET_ID, size: undefined, notional: "100" }), current);
			expect(getOrderEntryFormSnapshot()).toMatchObject({ sizeMode: "quote", size: "100" });
			await pressOrderButton();
			const shown = rows();
			expect(displayedNumber(shown.get("Size")).eq("3.33")).toBe(true);
			expect(displayedNumber(shown.get("Order Value")).eq("99.90")).toBe(true);
			const bound = displayedNumber(shown.get("Worst Price"));
			expect(bound.gt("33")).toBe(true);
			await confirmAfterLock();
			expect(sentOrders()).toHaveLength(1);
			const [entry] = sentOrders()[0].orders;
			expect(entry).toMatchObject({ c: DRAFT_ID, a: SPOT_ASSET_ID, s: "3.33", b: true });
			expect(bound.eq(entry.p as string)).toBe(true);
		});

		panelCase(`sends nothing from the ${current} panel when the market moved past the reviewed worst price`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			expect(rows().get("Worst Price")).toBeDefined();
			state.markPx = "103000";
			await render();
			await confirmAfterLock();
			expect(state.order).not.toHaveBeenCalled();
			expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("none");
		});

		panelCase(`sends nothing from the ${current} panel when the leverage changed after the review`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			expect(rows().get("Leverage")).toBe("10x · Cross");
			state.margin = { leverage: 20, marginMode: "cross" };
			await render();
			await confirmAfterLock();
			expect(state.order).not.toHaveBeenCalled();
		});

		panelCase(`sends nothing from the ${current} panel when another device submitted the draft ID after this page checked it`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			expect(rows().get("Source")).toBe("AI draft");
			state.readOrderStatus.mockImplementation(async () => ({
				status: "order",
				order: { order: { oid: 7, cloid: DRAFT_ID }, status: "filled", statusTimestamp: state.clock },
			}));
			await confirmAfterLock();
			expect(state.order).not.toHaveBeenCalled();
			expect(state.readOrderStatus).toHaveBeenCalledTimes(1);
			expect(state.readOrderStatus.mock.calls[0][0]).toEqual({ user: OWNER, oid: DRAFT_ID });
			expect(state.readOrderStatus.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
			expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("none");
			await render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
			await pressOrderButton();
			expect(document.querySelector('[role="dialog"]')).toBeNull();
			expect(state.order).not.toHaveBeenCalled();
		});

		panelCase(`keeps an edited ${current} form blocked once the exchange says the draft ID was used`, async () => {
			await fillFromLink(draft(), current);
			await act(async () => actions.setSize("0.02"));
			await pressOrderButton();
			state.readOrderStatus.mockImplementation(async () => ({
				status: "order",
				order: { order: { oid: 7, cloid: DRAFT_ID }, status: "canceled", statusTimestamp: state.clock },
			}));
			await confirmAfterLock();
			await render();
			expect(state.order).not.toHaveBeenCalled();
			expect(getAgentDraft()).toMatchObject({ phase: "ended", endReason: "used" });
			expect(getOrderEntryFormSnapshot().size).toBe("0.02");
			await pressOrderButton();
			expect(document.querySelector('[role="dialog"]')).toBeNull();
			expect(state.order).not.toHaveBeenCalled();
		});

		for (const failure of ["fails", "times out", "answers something unreadable"] as const) {
			panelCase(`sends nothing from the ${current} panel when the draft ID check ${failure}, then once on a retry`, async () => {
				await fillFromLink(draft(), current);
				await pressOrderButton();
				const timeouts: Array<{ ms: number; controller: AbortController }> = [];
				const timeout = AbortSignal.timeout.bind(AbortSignal);
				vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
					if (failure !== "times out") return timeout(ms);
					const controller = new AbortController();
					timeouts.push({ ms, controller });
					return controller.signal;
				});
				state.readOrderStatus.mockImplementation((_params: unknown, signal: AbortSignal) => {
					if (failure === "fails") return Promise.reject(new Error("network"));
					if (failure === "answers something unreadable") return Promise.resolve({ status: "maybe" });
					return new Promise((_resolve, reject) => {
						signal.addEventListener("abort", () => reject(signal.reason));
					});
				});
				state.clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
				await act(async () => {
					confirmButton().click();
					// The exchange check starts only after IndexedDB commits the claim.
					await vi.waitFor(() => expect(state.readOrderStatus).toHaveBeenCalledTimes(1), { interval: 5 });
				});
				if (failure === "times out") {
					expect(orderButton().disabled).toBe(true);
					await pressOrderButton();
					expect(state.readOrderStatus).toHaveBeenCalledTimes(1);
					expect(document.querySelector('[data-testid="order-confirmation-rows"]')).toBeNull();
					const signal = state.readOrderStatus.mock.calls[0]?.[1] as AbortSignal | undefined;
					const cap = timeouts.find((entry) => entry.controller.signal === signal);
					expect(cap, "the check carries its own time limit").toBeDefined();
					expect(cap?.ms).toBe(5_000);
					await act(async () => {
						cap?.controller.abort(new DOMException("timed out", "TimeoutError"));
					});
				}
				await act(async () => {
					// The mirror can be clear while the transaction and the first submission are still pending.
					await vi.waitFor(() => {
						expect(getOrderQueueItems().at(-1)).toMatchObject({ status: "failed", error: { code: "ai-draft-unchecked" } });
					}, { interval: 5 });
				});
				expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("none");
				expect(orderButton().disabled).toBe(false);
				expect(state.order).not.toHaveBeenCalled();
				expect(getAgentDraft()).toMatchObject({ phase: "filled", idStatus: "unused" });
				vi.mocked(AbortSignal.timeout).mockRestore();
				state.readOrderStatus.mockImplementation(async () => ({ status: "unknownOid" }));
				await pressOrderButton();
				await confirmAfterLock();
				expect(sentOrders()).toHaveLength(1);
				expect(sentOrders()[0].orders[0].c).toBe(DRAFT_ID);
				expect(state.readOrderStatus).toHaveBeenCalledTimes(2);
			});
		}

		const unreadableAnswers: Array<[string, unknown]> = [
			["without its order", { status: "order" }],
			["with an empty order", { status: "order", order: {} }],
			["as an array", []],
			["without the order's status", { status: "order", order: { order: { cloid: DRAFT_ID } } }],
			["with a status that is not text", { status: "order", order: { order: { cloid: DRAFT_ID }, status: 5 } }],
			["with an empty status", { status: "order", order: { order: { cloid: DRAFT_ID }, status: "" } }],
			["without the order itself", { status: "order", order: { status: "filled" } }],
			["about another order", { status: "order", order: { order: { cloid: `0x${"f".repeat(32)}` }, status: "filled" } }],
			["as null", null],
		];
		for (const [name, unreadable] of unreadableAnswers) {
			panelCase(`keeps the ${current} panel's draft and sends nothing when the check before sending answers ${name}`, async () => {
				await fillFromLink(draft(), current);
				await pressOrderButton();
				state.readOrderStatus.mockImplementation(async () => unreadable);
				await confirmAfterLock();
				await render();
				expect(state.order).not.toHaveBeenCalled();
				expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("none");
				expect(getAgentDraft()).toMatchObject({ phase: "filled", idStatus: "unused" });
				expect(getAgentDraft()?.idUsedBeforeSend).toBeFalsy();
				expect(getOrderEntryFormSnapshot().size).toBe("0.01");
				state.readOrderStatus.mockImplementation(async () => ({ status: "unknownOid" }));
				await pressOrderButton();
				await confirmAfterLock();
				expect(sentOrders()).toHaveLength(1);
				expect(sentOrders()[0].orders[0].c).toBe(DRAFT_ID);
			});
		}

		panelCase(`treats an order status the ${current} panel does not know as a used draft ID`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			state.readOrderStatus.mockImplementation(async () => ({
				status: "order",
				order: { order: { cloid: DRAFT_ID }, status: "someStatusFromTheFuture", statusTimestamp: state.clock },
			}));
			await confirmAfterLock();
			await render();
			expect(state.order).not.toHaveBeenCalled();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		const lostClaims: Array<[string, () => void]> = [
			["is removed", () => localStorage.removeItem(CLAIMS_KEY)],
			[
				"is taken over by another token",
				() => {
					const claims = JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}") as Record<string, object>;
					for (const key of Object.keys(claims)) claims[key] = { ...claims[key], token: "another-tab" };
					localStorage.setItem(CLAIMS_KEY, JSON.stringify(claims));
				},
			],
			["can no longer be read", () => localStorage.setItem(CLAIMS_KEY, "{")],
			[
				"cannot be read from storage",
				() => {
					const getItem = Storage.prototype.getItem;
					vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
						if (key === CLAIMS_KEY) throw new Error("denied");
						return getItem.call(this, key);
					});
				},
			],
		];
		for (const [name, lose] of lostClaims) {
			panelCase(`sends nothing from the ${current} panel when its claim ${name} while the draft ID is checked`, async () => {
				await fillFromLink(draft(), current);
				await pressOrderButton();
				state.readOrderStatus.mockImplementation(async () => {
					expect(localStorage.getItem(CLAIMS_KEY)).toContain('"pending"');
					lose();
					return { status: "unknownOid" };
				});
				await confirmAfterLock();
				expect(state.readOrderStatus).toHaveBeenCalledTimes(1);
				expect(state.order).not.toHaveBeenCalled();
			});

			panelCase(`sends nothing from the ${current} panel when its claim ${name} while the leverage is checked`, async () => {
				await fillFromLink(draft(), current);
				await pressOrderButton();
				const read = state.readActiveAsset.getMockImplementation();
				let lost = false;
				state.readActiveAsset.mockImplementation(async (params: { user: string; coin: string }) => {
					if (!lost && localStorage.getItem(CLAIMS_KEY)?.includes('"pending"')) {
						lost = true;
						lose();
					}
					return read?.(params);
				});
				await confirmAfterLock();
				expect(lost).toBe(true);
				expect(state.readOrderStatus).toHaveBeenCalledTimes(1);
				expect(state.order).not.toHaveBeenCalled();
			});
		}

		panelCase(`records the ${current} panel's handed-off draft ID again when its claim was removed meanwhile`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			const send = state.order.getMockImplementation();
			state.order.mockImplementation(async (params: { orders: unknown[] }) => {
				localStorage.removeItem(CLAIMS_KEY);
				return send?.(params);
			});
			await confirmAfterLock();
			expect(sentOrders()).toHaveLength(1);
			await vi.waitFor(() => expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("submitted"));
		});

		const unsupportedBrowsers: Array<[string, () => void]> = [
			["has no Web Locks", () => Object.defineProperty(navigator, "locks", { configurable: true, value: undefined })],
			["cannot read its draft claims", () => localStorage.setItem(CLAIMS_KEY, "{")],
		];
		for (const [name, breakBrowser] of unsupportedBrowsers) {
			panelCase(`does not fill or open the ${current} review when this browser ${name}, and says why`, async () => {
				await render(current);
				await act(async () => {
					settings.setSkipOrderConfirmation(true);
					actions.resetFormForMarket("Mainnet:BTC");
					actions.resetForm();
				});
				breakBrowser();
				await acceptLink(draft());
				await render(current);
				await render(current);
				expect(getAgentDraft()).toBeNull();
				expect(getOrderEntryFormSnapshot().size).toBe("");
				expect(document.querySelector('[role="dialog"]')).toBeNull();
				expect(state.toastInfo).toHaveBeenCalledWith(
					expect.stringContaining("This browser can't keep a record of AI drafts"),
					expect.anything(),
				);
				expect(String(state.toastInfo.mock.calls.at(-1)?.[0])).not.toMatch(/yourself|Ask your AI/);
				expect(state.order).not.toHaveBeenCalled();
			});
		}

		const brokenClaims: Array<[string, () => void]> = [
			["its claims become unreadable", () => localStorage.setItem(CLAIMS_KEY, "{")],
			[
				"the browser refuses the lock",
				() =>
					Object.defineProperty(navigator, "locks", {
						configurable: true,
						value: { request: () => Promise.reject(new DOMException("refused", "SecurityError")) },
					}),
			],
		];
		for (const [name, breakClaims] of brokenClaims) {
			panelCase(`tells the ${current} panel's user to open the link in another browser when ${name} after the fill`, async () => {
				await fillFromLink(draft(), current);
				breakClaims();
				await pressOrderButton();
				await confirmAfterLock();
				expect(state.order).not.toHaveBeenCalled();
				expect(state.readOrderStatus).not.toHaveBeenCalled();
				expect(getOrderQueueItems().at(-1)?.error).toMatchObject({ code: "ai-draft-unsupported" });
				expect(getDefaultOrderSubmissionFeedbackMessage({ kind: "order-submission", code: "ai-draft-unsupported" })).not.toMatch(
					/yourself|Ask your AI/,
				);
				expect(getAgentDraft()).toMatchObject({ phase: "filled", idStatus: "unused" });
			});
		}

		panelCase(`sends nothing from the ${current} panel when the account changes while the draft ID is checked`, async () => {
			await fillFromLink(draft(), current);
			await pressOrderButton();
			let answer: (value: unknown) => void = () => {};
			state.readOrderStatus.mockImplementation(
				() =>
					new Promise((resolve) => {
						answer = resolve;
					}),
			);
			state.clock += FORCED_REVIEW_ACTIVATION_DELAY_MS;
			await act(async () => {
				confirmButton().click();
				await vi.waitFor(() => expect(state.readOrderStatus).toHaveBeenCalledTimes(1), { interval: 5 });
			});
			expect(orderButton().disabled).toBe(true);
			state.owner = OTHER_OWNER;
			state.session.active = false;
			state.session = { id: Symbol("another account"), active: true };
			await render();
			await act(async () => {
				answer({ status: "unknownOid" });
				await vi.waitFor(() => expect(getOrderQueueItems().at(-1)?.status).toBe("failed"), { interval: 5 });
			});
			expect(state.order).not.toHaveBeenCalled();
			expect(readDraftClaimState(OWNER, DRAFT_ID)).toBe("none");
		});

		panelCase(`asks nothing about draft IDs for an ordinary order from the ${current} panel`, async () => {
			await render(current);
			await act(async () => {
				settings.setSkipOrderConfirmation(true);
				actions.resetFormForMarket("Mainnet:BTC");
				actions.resetForm();
				actions.setOrderType("limit");
				actions.setLimitPriceFromUser("Mainnet:BTC", "99000");
				actions.setSize("0.01");
			});
			await pressOrderButton();
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 30));
			});
			expect(sentOrders()).toHaveLength(1);
			expect(state.readOrderStatus).not.toHaveBeenCalled();
		});

		const newerLinks: Array<[string, () => OrderDraft]> = [
			["is ignored", () => draft({ id: NEWER_ID, size: "0.03" })],
			[
				"is refused",
				() => draft({ id: NEWER_ID, side: "sell", type: "limit", tif: "Gtc", limitPrice: "50000", size: "0.03" }),
			],
			[
				"cannot check its ID",
				() => {
					state.orderStatus = {
						...unusedAnswer(),
						data: undefined,
						isSuccess: false,
						isError: true,
						errorUpdatedAt: state.clock + 2,
					};
					return draft({ id: NEWER_ID, size: "0.03" });
				},
			],
			["waits for another account", () => draft({ id: NEWER_ID, size: "0.03", account: OTHER_OWNER })],
		];

		for (const [name, newer] of newerLinks) {
			panelCase(`keeps the ${current} panel's edited form off the exchange when a newer link ${name}`, async () => {
				await fillFromLink(draft({ type: "limit", tif: "Gtc", limitPrice: "99000" }), current);
				await act(async () => actions.setSize("0.05"));
				await acceptLink(newer());
				await render();
				await render();
				await pressOrderButton();
				await pressHint("Ignore");
				await render();
				await pressOrderButton();
				await act(async () => {
					await new Promise((resolve) => setTimeout(resolve, 30));
				});
				expect(document.querySelector('[role="dialog"]')).toBeNull();
				expect(state.order).not.toHaveBeenCalled();
				expect(getOrderEntryFormSnapshot().size).toBe("0.05");
				await pressHint("Clear");
				await render();
				state.orderStatus = unusedAnswer();
				await act(async () => {
					actions.setOrderType("limit");
					actions.setLimitPriceFromUser("Mainnet:BTC", "99000");
					actions.setSize("0.01");
				});
				await pressOrderButton();
				await act(async () => {
					await new Promise((resolve) => setTimeout(resolve, 30));
				});
				expect(document.querySelector('[role="dialog"]')).toBeNull();
				expect(sentOrders()).toHaveLength(1);
				expect(sentOrders()[0].orders[0].c).not.toBe(DRAFT_ID);
			});
		}
	}
});

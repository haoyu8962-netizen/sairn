/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The margin mode dialog opened before the account's settings arrive, from the real `TradePanel` and `MobileTradeView`
 * to the exchange boundary: the real header, dialog, `useAssetLeverage` and `useExchange` run, and only the market and
 * account feeds and the trading client's `updateLeverage` are doubles.
 */

const OWNER = "0x1111111111111111111111111111111111111111";

const state = vi.hoisted(() => ({
	clock: 1_800_000_000_000,
	markPx: "100000",
	maxLeverage: 40,
	trading: { updateLeverage: vi.fn() },
	/** What the exchange would answer now; the subscription frame stands in for it unless a test sets it apart. */
	exchangeLeverage: undefined as undefined | Record<string, unknown>,
	readActiveAsset: vi.fn(),
	owner: "0x1111111111111111111111111111111111111111",
	session: { id: Symbol("margin-mode-dialog"), active: true },
	layout: "desktop" as "desktop" | "mobile",
	activeAssetFrame: undefined as undefined | Record<string, unknown>,
}));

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
		trading: state.trading,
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
		info: { activeAssetData: state.readActiveAsset },
	};
}

vi.mock("@sairn/hl-react/provider", () => ({ useHyperliquid: () => hyperliquidValue() }));
vi.mock("@sairn/hl-react", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react")>()),
	useConnectionWalletClient: () => ({ data: { account: { address: OWNER } }, error: null, isLoading: false }),
	useInfo: () => ({ data: undefined }),
}));

function market() {
	return {
		assetId: 0,
		kind: "perp",
		name: "BTC",
		pairName: "BTC-USDC",
		szDecimals: 5,
		maxLeverage: state.maxLeverage,
		marginMetadataReady: true,
		markPx: state.markPx,
		midPx: state.markPx,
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
			hasReduceOnly: true,
			hasTpSl: true,
			isLeveraged: true,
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
			getPosition: () => null,
			hasError: false,
			isLoading: false,
			isStale: false,
			receivedAt: state.clock,
		}),
		useSubscription: (method: string) => ({
			status: "active",
			isStale: false,
			data: method === "activeAssetData" ? state.activeAssetFrame : method === "twapStates" ? { states: [] } : { history: [] },
			lastMessageAt: state.clock,
		}),
		useInfo: () => ({ data: undefined }),
	};
});
vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: "BTC",
		marketName: "BTC",
		scope: "perp",
		setScope: vi.fn(),
	}),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, isError: false, isResolved: true, tradeRestricted: false }),
}));

vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tif", () => ({ TradeFormTif: () => null }));
vi.mock("@/components/trade/tradebox/order-summary", () => ({ OrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/scale-order-summary", () => ({ ScaleOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/twap-order-summary", () => ({ TwapOrderSummary: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-scale", () => ({ TradeFormScale: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-twap", () => ({ TradeFormTwap: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tp-sl", () => ({ TradeFormTpSl: () => null }));
vi.mock("@/components/trade/tradebox/lazy-trade-settings-modals", async () => ({
	AccountModeModal: () => null,
	LeverageModal: () => null,
	MarginModeModal: (await import("@/components/trade/tradebox/margin-mode-modal")).MarginModeModal,
	MaxSlippageModal: () => null,
	warmTradeSettingsModals: vi.fn(),
	warmMobileTradeSettingsModals: vi.fn(),
	warmDesktopTradeSettingsModals: vi.fn(),
}));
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
	const actual = await importOriginal<typeof import("@/hooks/trade/use-order-entry-data")>();
	const { useAssetLeverage } = await import("@/hooks/trade/use-asset-leverage");
	function useOrderEntryData() {
		const real = useAssetLeverage(state.layout);
		return {
			accountAbstraction: "unifiedAccount",
			allowsIsolatedMarginRemoval: real.allowsIsolatedMarginRemoval,
			applyMarginAndLeverage: real.applyMarginAndLeverage,
			applySizePercent: vi.fn(),
			beginSizePercentGesture: vi.fn(),
			endSizePercentGesture: vi.fn(),
			availabilityMaxAgeMs: 20_000,
			availabilityReceivedAt: state.clock,
			availabilityStatus: "success",
			availableBalance: 1_000,
			availableBalanceToken: "USDC",
			baseToken: "BTC",
			capabilities: {
				hasReduceOnly: true,
				hasTpSl: true,
				isLeveraged: true,
				allowsCrossMargin: true,
				isOnlyIsolated: false,
			},
			committedLeverage: real.committedLeverage,
			conversionPrice: Number(state.markPx),
			currentLeverage: real.currentLeverage,
			displayAvailableBalance: 1_000,
			executionAvailability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } },
			hasAccountLeverageSettings: real.hasAccountLeverageSettings,
			hasAvailabilityError: false,
			hasPosition: real.hasPosition,
			isAvailabilityBlocked: false,
			isAvailabilityLoading: false,
			isAvailabilityStale: false,
			isAwaitingFirstDeposit: false,
			isBalanceAvailabilityBlocked: false,
			isLeverageUpdating: real.isUpdating,
			isOpenInterestCapped: false,
			isSpotMarket: false,
			isSwitchingMode: real.isSwitchingMode,
			leverage: real.displayLeverage,
			leverageInteractionIdentity: real.transactionIdentity,
			marginMode: real.marginMode,
			maxLeverage: real.maxLeverage,
			maxSize: 10,
			orderValue: 0,
			pendingLeverage: real.pendingLeverage,
			positionStateReady: real.positionStateReady,
			quoteToken: "USDC",
			requiresAvailableBalance: true,
			resetPendingLeverage: real.resetPending,
			setPendingLeverage: real.setPendingLeverage,
			sideLabels: { buy: "Buy", sell: "Sell", buyAria: "Buy", sellAria: "Sell" },
			sizeForOrder: "",
			sizeModeLabel: "BTC",
			sizeValue: 0,
			spotBalance: { baseAvailable: 0, quoteAvailable: 0 },
			spotBuyQuoteCost: 0,
			switchModeError: real.switchModeError,
			szDecimals: 5,
			toggleSizeDenomination: vi.fn(),
		};
	}
	return { ...actual, useOrderEntryData };
});

import type { ExchangeClient } from "@nktkas/hyperliquid";
import { scheduleExchangeRequest } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { IDBFactory } from "fake-indexeddb";
import { MobileTradeView } from "@/components/trade/mobile/mobile-trade-view";
import { TradePanel } from "@/components/trade/tradebox/trade-panel";
import { createFakeLockManager, installFakeLockManager } from "@/lib/tests/harness/fake-lock-manager";
import { resetWalletSessionStage, setWalletSessionStage } from "@/lib/tests/harness/wallet-session-stage";
import { useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import { useOrderEntryActions, useSizeMode } from "@/stores/use-order-entry-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Surface = "desktop" | "mobile";
type Mode = "cross" | "isolated";

const LABELS = { cross: "Cross", isolated: "Isolated" } as const;

let setMarginMode: ReturnType<typeof useGlobalSettingsActions>["setMarginMode"];

function ActionsProbe() {
	setMarginMode = useGlobalSettingsActions().setMarginMode;
	return null;
}

function MobileSurface({ revision }: { revision: number }) {
	const sizeMode = useSizeMode();
	const { setSizeMode } = useOrderEntryActions();
	const props = { sizeMode, onSizeModeChange: setSizeMode, "data-revision": revision };
	return <MobileTradeView {...props} />;
}

describe("margin mode dialog opened before the account's settings arrive", { timeout: 30_000 }, () => {
	let container: HTMLDivElement;
	let root: Root;
	let query: QueryClient;
	let revision = 0;

	async function render(surface: Surface) {
		state.layout = surface;
		revision += 1;
		const panelProps = { "data-revision": revision };
		await act(async () =>
			root.render(
				<QueryClientProvider client={query}>
					<I18nProvider i18n={i18n}>
						<ActionsProbe />
						{surface === "desktop" ? <TradePanel {...panelProps} /> : <MobileSurface revision={revision} />}
					</I18nProvider>
				</QueryClientProvider>,
			),
		);
	}

	async function receiveSettings(surface: Surface, type: Mode, value: number) {
		await receiveLeverage(surface, type === "isolated" ? { type, value, rawUsd: "0" } : { type, value });
	}

	async function receiveLeverage(surface: Surface, leverage: Record<string, unknown>) {
		state.activeAssetFrame = {
			user: OWNER,
			coin: "BTC",
			leverage,
			maxTradeSzs: ["10", "10"],
			availableToTrade: ["1000", "1000"],
			markPx: state.markPx,
		};
		await render(surface);
	}

	function findDialogButton(name: string): HTMLButtonElement | undefined {
		return [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) =>
			button.textContent?.startsWith(name),
		);
	}

	function dialogButton(name: string): HTMLButtonElement {
		const button = findDialogButton(name);
		if (!button) throw new Error(`No ${name} in the dialog`);
		return button;
	}

	function pressedModes(): Mode[] {
		return (["cross", "isolated"] as const).filter(
			(mode) => findDialogButton(LABELS[mode])?.getAttribute("aria-pressed") === "true",
		);
	}

	async function openDialog() {
		const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find((item) =>
			/^(margin mode|cross|isolated)/i.test(item.getAttribute("aria-label") ?? item.textContent?.trim() ?? ""),
		);
		if (!button) throw new Error(`No margin mode button in: ${container.textContent}`);
		await act(async () => button.click());
		await vi.waitFor(() => expect(findDialogButton("Confirm")).toBeTruthy());
	}

	async function pressConfirm() {
		await act(async () => {
			dialogButton("Confirm").click();
			await new Promise((resolve) => setTimeout(resolve, 50));
		});
	}

	function storedMarginMode(): Mode | undefined {
		return JSON.parse(localStorage.getItem("global-settings-v2") ?? "{}").state?.marginMode;
	}

	/** Keeps the trading client busy with another request, so that what is confirmed next waits in the queue. */
	function occupyQueue() {
		let release = () => {};
		const occupied = scheduleExchangeRequest(
			state.trading as unknown as ExchangeClient,
			"normal",
			() => new Promise<void>((resolve) => (release = resolve)),
		);
		return async () => {
			await act(async () => {
				release();
				await occupied;
				await new Promise((resolve) => setTimeout(resolve, 50));
			});
		};
	}

	function sentUpdates() {
		return state.trading.updateLeverage.mock.calls.map(([params]) => params);
	}

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.spyOn(Date, "now").mockImplementation(() => state.clock);
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		sessionStorage.clear();
		localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${OWNER}`,
			JSON.stringify({ version: 1, epoch: "margin-mode-dialog", state: "active" }),
		);
		state.session = { id: Symbol("margin-mode-dialog"), active: true };
		installFakeLockManager(createFakeLockManager());
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		resetWalletSessionStage("connected");
		state.activeAssetFrame = undefined;
		state.maxLeverage = 40;
		state.trading.updateLeverage.mockReset().mockResolvedValue({ status: "ok", response: { type: "default" } });
		state.exchangeLeverage = undefined;
		state.readActiveAsset.mockReset().mockImplementation(async ({ user, coin }: { user: string; coin: string }) => ({
			...state.activeAssetFrame,
			...(state.exchangeLeverage ? { leverage: state.exchangeLeverage } : {}),
			user,
			coin,
		}));
		query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		query.clear();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	describe.each(["desktop", "mobile"] as const)("%s", (surface) => {
		it.each([
			["cross", "isolated"],
			["isolated", "cross"],
		] as const)("follows the account from the stored %s to its own %s and sends nothing", async (stored, actual) => {
			await render(surface);
			await act(async () => setMarginMode(stored));
			await openDialog();
			await receiveSettings(surface, actual, 4);
			await pressConfirm();
			expect(sentUpdates()).toEqual([]);

			expect(pressedModes()).toEqual([actual]);
			expect(dialogButton(LABELS[actual]).textContent).toContain("Current");
			expect(dialogButton("Confirm").disabled).toBe(true);
		});

		it.each([
			["cross", "isolated"],
			["isolated", "cross"],
		] as const)("sends the switch the user picks from %s to %s once the settings are known", async (actual, picked) => {
			await render(surface);
			await act(async () => setMarginMode(picked));
			await openDialog();
			await receiveSettings(surface, actual, 4);
			await act(async () => dialogButton(LABELS[picked]).click());
			expect(pressedModes()).toEqual([picked]);
			expect(dialogButton("Confirm").disabled).toBe(false);
			await pressConfirm();
			expect(sentUpdates()).toEqual([{ asset: 0, isCross: picked === "cross", leverage: 4 }]);
		});

		it("shows no mode as chosen and takes no pick while the settings are missing", async () => {
			await render(surface);
			await openDialog();
			expect(pressedModes()).toEqual([]);
			expect(dialogButton("Confirm").disabled).toBe(true);
			for (const mode of ["cross", "isolated"] as const) {
				const option = findDialogButton(LABELS[mode]);
				if (option) await act(async () => option.click());
			}
			expect(pressedModes()).toEqual([]);
			await receiveSettings(surface, "cross", 4);
			expect(pressedModes()).toEqual(["cross"]);
			expect(dialogButton("Confirm").disabled).toBe(true);
		});

		it.each([
			["no margin mode", { value: 4 }],
			["an unknown margin mode", { type: "portfolio", value: 4 }],
			["leverage 0", { type: "cross", value: 0 }],
		])("marks no mode as current and sends nothing for settings with %s", async (_case, leverage) => {
			await receiveLeverage(surface, leverage);
			await openDialog();
			for (const mode of ["isolated", "cross"] as const) {
				const option = findDialogButton(LABELS[mode]);
				if (!option) continue;
				expect(option.textContent).not.toContain("Current");
				expect(option.disabled).toBe(true);
				await act(async () => option.click());
			}
			expect(pressedModes()).toEqual([]);
			expect(dialogButton("Confirm").disabled).toBe(true);
			await pressConfirm();
			expect(sentUpdates()).toEqual([]);
		});

		it("never lowers the leverage to the market's reduced maximum with a mode the user picks", async () => {
			await receiveSettings(surface, "cross", 40);
			await openDialog();
			state.maxLeverage = 20;
			await render(surface);
			await act(async () => dialogButton("Isolated").click());
			await pressConfirm();
			expect(sentUpdates()).toEqual([]);

			state.maxLeverage = 40;
			await render(surface);
			if (!findDialogButton("Confirm")) await openDialog();
			expect(pressedModes()).toEqual(["cross"]);
			await act(async () => dialogButton("Isolated").click());
			await pressConfirm();
			expect(sentUpdates()).toEqual([{ asset: 0, isCross: false, leverage: 40 }]);
		});

		it("follows a change made elsewhere after the user picks the current mode again", async () => {
			await receiveSettings(surface, "cross", 4);
			await openDialog();
			await act(async () => dialogButton("Isolated").click());
			await act(async () => dialogButton("Cross").click());
			await receiveSettings(surface, "isolated", 4);
			expect(pressedModes()).toEqual(["isolated"]);
			expect(dialogButton("Confirm").disabled).toBe(true);
			await pressConfirm();
			expect(sentUpdates()).toEqual([]);
		});
	});

	describe.each([
		["desktop", "mobile"],
		["mobile", "desktop"],
	] as const)("a switch queued on %s while the page changes to %s", (before, after) => {
		it.each([
			["cross", "isolated"],
			["isolated", "cross"],
		] as const)("is not sent from %s to %s when the account's leverage changed meanwhile", async (from, to) => {
			await receiveSettings(before, from, 20);
			const releaseQueue = occupyQueue();
			await openDialog();
			await act(async () => dialogButton(LABELS[to]).click());
			await pressConfirm();
			await render(after);
			await receiveSettings(after, from, 30);
			await releaseQueue();
			expect(sentUpdates()).toEqual([]);
		});

		it("is sent when the account's leverage is still the same", async () => {
			await receiveSettings(before, "cross", 20);
			const releaseQueue = occupyQueue();
			await openDialog();
			await act(async () => dialogButton("Isolated").click());
			await pressConfirm();
			await render(after);
			expect(sentUpdates()).toEqual([]);
			await releaseQueue();
			expect(sentUpdates()).toEqual([{ asset: 0, isCross: false, leverage: 20 }]);
		});
	});

	describe.each(["desktop", "mobile"] as const)("%s: the exchange's answer right before signing", (surface) => {
		async function confirmSwitch(from: Mode, to: Mode) {
			await receiveSettings(surface, from, 30);
			await openDialog();
			await act(async () => dialogButton(LABELS[to]).click());
			await pressConfirm();
		}

		it.each([
			["cross", "isolated"],
			["isolated", "cross"],
		] as const)("stops a switch from %s to %s that an older snapshot would send with its leverage", async (from, to) => {
			state.exchangeLeverage = { type: from, value: 40 };
			await confirmSwitch(from, to);
			expect(sentUpdates()).toEqual([]);
		});

		it.each([
			["is for another account", { user: "0x2222222222222222222222222222222222222222" }],
			["is for another market", { coin: "ETH" }],
			["has no margin mode", { leverage: { value: 30 } }],
			["has leverage 0", { leverage: { type: "cross", value: 0 } }],
			["has no leverage", { leverage: undefined }],
		])("sends nothing when it %s", async (_case, answer) => {
			state.readActiveAsset.mockImplementation(async (params: object) => ({
				...state.activeAssetFrame,
				...params,
				...answer,
			}));
			await confirmSwitch("cross", "isolated");
			expect(state.readActiveAsset).toHaveBeenCalledOnce();
			expect(sentUpdates()).toEqual([]);
		});

		it("sends nothing when it cannot be had", async () => {
			state.readActiveAsset.mockRejectedValue(new Error("offline"));
			await confirmSwitch("cross", "isolated");
			expect(sentUpdates()).toEqual([]);
		});

		it("is asked once, for this account and market, and then the switch is sent", async () => {
			await confirmSwitch("cross", "isolated");
			expect(state.readActiveAsset.mock.calls.map(([params]) => params)).toEqual([{ user: OWNER, coin: "BTC" }]);
			expect(sentUpdates()).toEqual([{ asset: 0, isCross: false, leverage: 30 }]);
		});
	});

	it("desktop: takes no pick and stores none while the wallet session resolves, then works again", async () => {
		await receiveSettings("desktop", "cross", 4);
		await act(async () => setMarginMode("cross"));
		await openDialog();
		await act(async () => setWalletSessionStage("activating"));

		for (const mode of ["cross", "isolated"] as const) expect(dialogButton(LABELS[mode]).disabled).toBe(true);
		await act(async () => dialogButton("Isolated").click());
		expect(dialogButton("Confirm").disabled).toBe(true);
		await pressConfirm();
		expect(storedMarginMode()).toBe("cross");
		expect(sentUpdates()).toEqual([]);

		await act(async () => setWalletSessionStage("connected"));
		expect(pressedModes()).toEqual(["cross"]);
		await act(async () => dialogButton("Isolated").click());
		expect(dialogButton("Confirm").disabled).toBe(false);
	});

	it("desktop: a disconnected visitor still chooses the mode of the local preview", async () => {
		resetWalletSessionStage("signed-out");
		await render("desktop");
		await act(async () => setMarginMode("cross"));
		await openDialog();
		expect(pressedModes()).toEqual(["cross"]);
		await act(async () => dialogButton("Isolated").click());
		expect(dialogButton("Confirm").disabled).toBe(false);
		await pressConfirm();
		expect(sentUpdates()).toEqual([]);
		await openDialog();
		expect(pressedModes()).toEqual(["isolated"]);
	});
});

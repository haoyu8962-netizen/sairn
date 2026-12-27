/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import type { OrderParameters } from "@nktkas/hyperliquid";
import { I18nProvider } from "@lingui/react";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
	twapAdvancedEnabled: false,
	twapTriggerPrice: "",
	twapStopPrice: "",
	hasWalletAccess: true,
	hasAccountLeverageSettings: false,
	isolatedOnly: false,
	isSignerLoading: false,
	signerMode: "owner" as "owner" | "agent",
	availableBalance: 100,
	baseAvailable: 100,
	availabilityStatus: "success" as "success" | "loading" | "stale" | "error",
	isAwaitingFirstDeposit: false,
	openDeposit: vi.fn(),
	kind: "perp" as "perp" | "spot",
	limitPrice: "",
	triggerPrice: "",
	markPx: "100",
	prevDayPx: undefined as string | undefined,
	formatLocale: "en-US",
	markPriceStatus: "success" as "success" | "loading" | "stale" | "error",
	maxSize: 10,
	openInterestCapped: false,
	orderType: "market",
	selectedPrice: null as { marketName: string; price: string } | null,
	sizeModeRequest: null as { marketName: string; mode: "base" | "quote" } | null,
	toggleSizeDenomination: vi.fn(),
	orderValue: 100,
	quoteAvailable: 100,
	spotBuyQuoteCost: undefined as number | undefined,
	reduceOnly: false,
	side: "buy" as "buy" | "sell",
	sizeValue: 1,
	scaleStart: "",
	scaleEnd: "",
	scaleLevels: null as number | null,
	scaleSkew: "",
	orderEntryInput: undefined as unknown,
	requestSubmit: vi.fn(),
	submitOrder: vi.fn(),
	executionGuard: undefined as ((params: OrderParameters) => void) | undefined,
	tradingReady: true,
	isSubmitting: false,
	registerStatus: "idle" as "idle" | "approving_fee" | "approving_agent" | "verifying",
	authorize: vi.fn(async () => {}),
	actions: {
		markDraftEdited: vi.fn(),
		setLimitPriceFromPrefill: vi.fn(),
		setLimitPriceFromUser: vi.fn(),
		setOrderType: vi.fn(),
		setReduceOnly: vi.fn(),
		setSide: vi.fn(),
		setSize: vi.fn(),
		setSlPrice: vi.fn(),
		setTpPrice: vi.fn(),
		setTpSlEnabled: vi.fn(),
		setTriggerPrice: vi.fn(),
	},
}));

vi.mock("@sairn/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/ui")>()),
	Button: ({
		children,
		iconLeft: _iconLeft,
		intent: _intent,
		size: _size,
		variant: _variant,
		...props
	}: Record<string, unknown>) => createElement("button", { type: "button", ...props }, children as ReactNode),
	Tooltip: ({ children }: { children: ReactNode }) => children,
}));

const wagmiState = vi.hoisted(() => ({
	connectionChainId: 42161 as number,
	walletClientError: null as Error | null,
	walletClientLoading: false,
	walletClientMissing: false,
	switchChain: vi.fn(),
}));

vi.mock("wagmi", async () => {
	const { wagmiMock } = await import("@/lib/tests/harness/wallet-session-stage");
	return {
	useConnection: () => ({ ...wagmiMock.useConnection(), chainId: wagmiState.connectionChainId }),
	useSwitchChain: () => ({ isPending: false, switchChain: wagmiState.switchChain }),
	useWalletClient: (parameters?: { chainId?: number }) => {
		const matchesConnection = parameters?.chainId === wagmiState.connectionChainId;
		const data =
			matchesConnection && !wagmiState.walletClientLoading && !wagmiState.walletClientMissing
				? { account: { address: "0xabc" } }
				: undefined;
		const error = matchesConnection ? null : wagmiState.walletClientError;
		return { data, error, isLoading: wagmiState.walletClientLoading };
	},
};
});

vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/tradebox/margin-mode-modal", () => ({ MarginModeModal: () => null }));
vi.mock("@/components/trade/tradebox/order-confirmation-modal", () => ({ OrderConfirmationModal: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-scale", () => ({ TradeFormScale: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tif", () => ({ TradeFormTif: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tp-sl", () => ({ TradeFormTpSl: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-twap", () => ({ TradeFormTwap: () => null }));
vi.mock("@/components/trade/tradebox/trade-option-checkboxes", () => ({
	TradeOptionCheckboxes: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/trade/mobile/mobile-bottom-nav", () => ({ MobileBottomNavSpacer: () => null }));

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

vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, unavailableReason: null }),
}));

vi.mock("@/hooks/trade/use-fee-rates", () => ({
	useMarketFeeRates: () => ({ makerRate: 0.0001, takerRate: 0.0002 }),
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));

vi.mock("@/hooks/trade/use-order-confirmation", () => ({
	useOrderConfirmation: () => ({
		cancel: vi.fn(),
		confirm: vi.fn(),
		dontShowAgain: false,
		isConfirming: false,
		pending: null,
		requestSubmit: testState.requestSubmit,
		setDontShowAgain: vi.fn(),
	}),
}));

vi.mock("@/hooks/trade/use-order-entry-data", () => ({
	useOrderEntryData: (input: { orderValueForSize?: (size: string) => number | undefined }) => {
		testState.orderEntryInput = input;
		return {
			accountAbstraction: "disabled",
			allowsIsolatedMarginRemoval: false,
			applyMarginAndLeverage: vi.fn(),
			availabilityMaxAgeMs: 10_000,
			availabilityReceivedAt: Date.now(),
			availabilityStatus: testState.availabilityStatus,
			availableBalance: testState.availableBalance,
			availableBalanceToken: testState.side === "sell" && testState.kind === "spot" ? "BTC" : "USDC",
			baseToken: "BTC",
			capabilities: {
				allowsCrossMargin: true,
				hasReduceOnly: false,
				hasTpSl: false,
				isLeveraged: testState.kind === "perp",
			},
			committedLeverage: null,
			hasAccountLeverageSettings: testState.hasAccountLeverageSettings,
			toggleSizeDenomination: testState.toggleSizeDenomination,
			currentLeverage: 10,
			executionAvailability: { kind: "perp", maxBaseBySide: { buy: "10", sell: "10" } },
			applySizePercent: vi.fn(),
			beginSizePercentGesture: vi.fn(),
			endSizePercentGesture: vi.fn(),
			hasAvailabilityError: testState.availabilityStatus === "error",
			isAwaitingFirstDeposit: testState.isAwaitingFirstDeposit,
			hasPosition: false,
			isAvailabilityBlocked: testState.availabilityStatus !== "success",
			isBalanceAvailabilityBlocked: testState.availabilityStatus !== "success",
			conversionPrice: 100,
			isAvailabilityLoading: testState.availabilityStatus === "loading",
			isAvailabilityStale: testState.availabilityStatus === "stale",
			isSpotMarket: testState.kind === "spot",
			isOpenInterestCapped: testState.openInterestCapped,
			isSwitchingMode: false,
			leverage: 10,
			marginMode: testState.isolatedOnly ? "isolated" : "cross",
			maxLeverage: 50,
			maxSize: testState.maxSize,
			orderValue: input.orderValueForSize?.(String(testState.sizeValue)) ?? testState.orderValue,
			pendingLeverage: null,
			positionStateReady: true,
			quoteToken: "USDC",
			resetPendingLeverage: vi.fn(),
			setPendingLeverage: vi.fn(),
			sideLabels: { buy: "Buy", sell: "Sell" },
			sizeForOrder: String(testState.sizeValue),
			sizeValue: testState.sizeValue,
			spotBalance: {
				baseAvailable: testState.baseAvailable,
				quoteAvailable: testState.quoteAvailable,
			},
			spotBuyQuoteCost: testState.spotBuyQuoteCost ?? testState.orderValue,
			switchModeError: null,
			szDecimals: 3,
		};
	},
}));

vi.mock("@/hooks/trade/use-order-submit", () => ({
	useOrderSubmit: (options: { executionGuard?: (params: OrderParameters) => void }) => {
		testState.executionGuard = options.executionGuard;
		return {
			captureDraftResetToken: () => ({
				orderEntry: { marketIdentity: "Mainnet:BTC", draftRevision: 0 },
				exchangeSession: {
					id: Symbol("mobile-size-validation-session"),
					env: "Mainnet",
					clientKey: "0xabc",
					sessionMode: "wallet",
					active: true,
				},
			}),
			isDraftResetTokenCurrent: () => true,
			handleSubmit: testState.submitOrder,
			isSubmitting: testState.isSubmitting,
		};
	},
}));

vi.mock("@/hooks/trade/use-prospective-cross-margin-account", () => ({
	useProspectiveCrossMarginAccount: () => ({ account: null, existingPosition: null }),
}));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({
		actionsBlocked: false,
		isError: false,
		isResolved: true,
		tradeRestricted: false,
	}),
}));

vi.mock("@privy-io/react-auth", async () => (await import("@/lib/tests/harness/wallet-session-stage")).privyMock);
vi.mock("@privy-io/wagmi", async () => (await import("@/lib/tests/harness/wallet-session-stage")).privyWagmiMock);

vi.mock("@/lib/hyperliquid", async () => ({
	...(await import("@/lib/tests/harness/wallet-session-stage")).hyperliquidSessionMock,
	getMarketCapabilities: () => ({
		isOnlyIsolated: testState.isolatedOnly,		allowsCrossMargin: true,
		hasReduceOnly: false,
		hasTpSl: false,
		isLeveraged: testState.kind === "perp",
	}),
	useTradingStatus: () => ({
		isSignerLoading: testState.isSignerLoading,
		isSignerReady: !testState.isSignerLoading,
		isBuilderFeeLoading: false,
		isReady: testState.tradingReady,
		signerMode: testState.signerMode,
	}),
	useSelectedMarketInfo: () => ({
		data: {
			assetId: testState.kind === "spot" ? 10_000 : 0,
			kind: testState.kind,
			markPriceReceivedAt: Date.now(),
			markPriceStatus: testState.markPriceStatus,
			markPx: testState.markPx,
			midPriceReceivedAt: Date.now(),
			midPx: testState.markPx,
			name: testState.kind === "spot" ? "BTC/USDC" : "BTC",
			pairName: "BTC/USDC",
			prevDayPx: testState.prevDayPx ?? testState.markPx,
			szDecimals: 3,
		},
	}),
	useInfo: () => ({ data: undefined }),
	useTradingAuthorization: () => ({ authorize: testState.authorize, status: testState.registerStatus }),
	useUserPositions: () => ({
		getPosition: () => null,
		hasError: false,
		isLoading: false,
		isStale: false,
	}),
}));

const walletDrawer = vi.hoisted(() => ({ importFails: false }));

vi.mock("@/lib/lazy", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/lazy")>()),
	createLazyComponent: () => () => null,
}));
vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: vi.fn() }));
vi.mock("@/components/trade/components/wallet-modal", () => {
	if (walletDrawer.importFails) throw new Error("Failed to fetch dynamically imported module: /assets/wallet-modal.js");
	return { WalletModal: () => <p>Wallet choices</p> };
});

vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: testState.openDeposit }),
	useEstablishConnectionModalActions: () => ({ open: vi.fn() }),
	useSettingsDialogActions: () => ({ open: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => testState.formatLocale,
	useMarketOrderSlippageBps: () => 50,
	useMarketOrderSlippagePercent: () => 0.5,
}));

vi.mock("@/stores/use-order-entry-store", () => ({
	useLimitPrice: () => testState.limitPrice,
	useOrderEntryActions: () => testState.actions,
	useOrderSide: () => testState.side,
	useOrderSize: () => String(testState.sizeValue),
	useOrderSizeSource: () => null,
	useOrderType: () => testState.orderType,
	useReduceOnly: () => testState.reduceOnly,
	useScaleEnd: () => testState.scaleEnd,
	useScaleLevels: () => testState.scaleLevels,
	useScaleSkew: () => testState.scaleSkew,
	useScaleStart: () => testState.scaleStart,
	useSlPrice: () => "",
	useTif: () => "Gtc",
	useTpPrice: () => "",
	useTpSlEnabled: () => false,
	useTpSlReturnInvalid: () => false,
	useTriggerPrice: () => testState.triggerPrice,
	useTwapAdvancedEnabled: () => testState.twapAdvancedEnabled,
	useTwapDurationDraft: () => null,
	useTwapMinutes: () => null,
	useTwapRandomize: () => false,
	useTwapStopPrice: () => testState.twapStopPrice,
	useTwapTriggerPrice: () => testState.twapTriggerPrice,
}));

vi.mock("@/stores/use-orderbook-actions-store", () => ({
	getOrderbookActionsStore: () => ({
		actions: { clearSelectedPrice: vi.fn(), clearSizeModeRequest: vi.fn(), takeSizeModeRequest: () => true },
	}),
	getSelectedPriceForMarket: (selection: { marketName: string; price: string } | null, marketName?: string) =>
		selection && selection.marketName === marketName ? selection.price : null,
	useSelectedPrice: () => testState.selectedPrice,
	useSizeModeRequest: () => testState.sizeModeRequest,
}));

import { MobileTradeView } from "@/components/trade/mobile/mobile-trade-view";
import {
	resetWalletSessionStage,
	setWalletSessionStage,
	type WalletSessionStage,
} from "@/lib/tests/harness/wallet-session-stage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("MobileTradeView order button while the wallet session resolves", () => {
	let container: HTMLDivElement;
	let root: Root;

	async function show(stage: WalletSessionStage) {
		await act(async () => setWalletSessionStage(stage));
	}

	function ctaButton(): HTMLButtonElement {
		const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button.w-full"));
		const button = buttons.find((candidate) => ["Buy", "Connect Wallet", "Deposit"].includes(candidate.textContent?.trim() ?? ""));
		if (!button) throw new Error("Expected the order button");
		return button;
	}

	function sizeInput() {
		const input = container.querySelector('input[aria-label="Size"]');
		if (!(input instanceof HTMLInputElement)) throw new Error("Expected the size input");
		return input;
	}

	beforeEach(async () => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		window.sessionStorage.clear();
		resetWalletSessionStage("connected");
		testState.sizeValue = 1;
		testState.hasAccountLeverageSettings = false;
		testState.isolatedOnly = false;
		testState.orderType = "market";
		testState.limitPrice = "";
		testState.availableBalance = 100;
		testState.availabilityStatus = "success";
		testState.requestSubmit.mockClear();
		testState.submitOrder.mockClear();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		await act(async () => {
			root.render(
				<I18nProvider i18n={i18n}>
					<MobileTradeView sizeMode="base" onSizeModeChange={vi.fn()} />
				</I18nProvider>,
			);
		});
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		vi.clearAllMocks();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	// Runs first: the drawer's code loads once per module, so a later case would find it already loaded.
	it("keeps the page and the typed size when the wallet drawer's code does not load, and loads it on retry", async () => {
		walletDrawer.importFails = true;
		vi.spyOn(console, "error").mockImplementation(() => {});
		testState.actions.setSize.mockImplementationOnce((value: string) => {
			testState.sizeValue = Number(value);
		});
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		await show("signed-out");
		const input = sizeInput();
		await act(async () => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "12");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});

		await act(async () => ctaButton().click());
		await vi.waitFor(() => expect(document.body.textContent).toContain("This panel could not be loaded."), 3_000);
		expect(Object.keys(window.sessionStorage).filter((key) => key.startsWith("tanstack_router_reload"))).toEqual([]);
		expect(sizeInput()).toBe(input);
		expect(input.value).toBe("12");

		walletDrawer.importFails = false;
		const retry = [...document.querySelectorAll("button")].find((button) => button.textContent === "Try again");
		await act(async () => retry?.click());
		await vi.waitFor(() => expect(document.body.textContent).toContain("Wallet choices"), 3_000);
		expect(input.value).toBe("12");
	});

	it("shows account settings only when known and preserves the disconnected draft defaults", async () => {
		const headerSettings = () =>
			[...container.querySelectorAll('button[aria-haspopup="dialog"]')].map((button) => button.textContent?.trim());
		expect(headerSettings()).toEqual(["-", "-"]);
		expect(container.querySelector('button[aria-label="Margin mode"]')).toBeTruthy();
		expect(container.querySelector('button[aria-label="Leverage"]')).toBeTruthy();

		await show("signed-out");
		expect(headerSettings()).toEqual(["Cross", "10x"]);
		await show("reconnecting");
		expect(headerSettings()).toEqual(["-", "-"]);

		testState.isolatedOnly = true;
		await show("connected");
		expect(headerSettings()).toEqual(["Isolated", "-"]);
		const draft = sizeInput();
		await show("reconnecting");
		testState.hasAccountLeverageSettings = true;
		await show("connected");
		expect(headerSettings()).toEqual(["Isolated", "10x"]);
		expect(sizeInput()).toBe(draft);
	});

	it("checks the disconnected draft's tick and validates its size against the account on connection", async () => {
		testState.orderType = "limit";
		testState.limitPrice = "100.123456";
		testState.actions.setSize.mockImplementationOnce((value: string) => {
			testState.sizeValue = Number(value);
		});
		await show("signed-out");
		const input = sizeInput();
		expect(input.disabled).toBe(false);
		await act(async () => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "12");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
		expect(testState.actions.setSize).toHaveBeenCalledWith("12");
		await show("wallet-missing");
		expect(input.value).toBe("12");
		expect(container.textContent).toContain("Price must be a multiple of the tick size");
		expect(container.textContent).not.toContain("Exceeds max size");
		await act(async () => ctaButton().click());
		expect(testState.requestSubmit).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();

		await show("connected");
		expect(sizeInput()).toBe(input);
		expect(input.value).toBe("12");
		expect(container.textContent).toContain("Exceeds max size");
	});

	it("allows a draft with zero balance and locks it when availability is blocked", async () => {
		await show("signed-out");
		testState.availableBalance = 0;
		await show("connected");
		expect(sizeInput().disabled).toBe(false);
		expect(ctaButton().textContent?.trim()).toBe("Deposit");

		await show("signed-out");
		testState.availabilityStatus = "stale";
		await show("connected");
		expect(sizeInput().disabled).toBe(true);
	});

	it("offers the order to the exact owner", async () => {
		const button = ctaButton();
		expect(button.textContent?.trim()).toBe("Buy");
		expect(button.disabled).toBe(false);
		await act(async () => button.click());
		expect(testState.requestSubmit).toHaveBeenCalledOnce();
	});

	it.each([
		"authentication-initialising",
		"directory-initialising",
		"activating",
		"connecting",
		"reconnecting",
	] as const)("keeps the action name, disabled, while the session is %s", async (stage) => {
		await show(stage);
		expect(sizeInput().disabled).toBe(true);

		const button = ctaButton();
		expect(button.textContent?.trim()).toBe("Buy");
		expect(button.disabled).toBe(true);
		expect(container.textContent).not.toContain("Connect Wallet");
		await act(async () => button.click());
		expect(testState.requestSubmit).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();
		expect(testState.authorize).not.toHaveBeenCalled();

		await show("connected");
		expect(ctaButton().textContent?.trim()).toBe("Buy");
		expect(ctaButton().disabled).toBe(false);
	});

	it.each(["signed-out", "wallet-missing", "connected-other-account", "authentication-initialising-first-visit"] as const)("offers Connect Wallet once the session is %s", async (stage) => {
		await show(stage);
		expect(sizeInput().disabled).toBe(false);
		expect(sizeInput().getAttribute("aria-invalid")).toBeNull();

		const button = ctaButton();
		expect(button.textContent?.trim()).toBe("Connect Wallet");
		expect(button.disabled).toBe(false);
		await act(async () => button.click());
		expect(testState.requestSubmit).not.toHaveBeenCalled();
	});

	it("offers Connect Wallet when a reconnect ends without a wallet", async () => {
		await show("reconnecting");
		expect(ctaButton().textContent?.trim()).toBe("Buy");

		await show("wallet-missing");
		expect(ctaButton().textContent?.trim()).toBe("Connect Wallet");
		expect(ctaButton().disabled).toBe(false);
	});
});

/** @vitest-environment jsdom */

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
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
	isSignerLoading: false,
	agentStatus: "ready" as "ready" | "loading" | "missing" | "failed",
	builderFeeStatus: "resolved" as "resolved" | "loading" | "refreshing" | "paused" | "failed" | "failedRefresh",
	signerMode: "owner" as "owner" | "agent",
	availableBalance: 100,
	displayAvailableBalance: undefined as string | number | undefined,
	baseAvailable: 100,
	availabilityStatus: "success" as "success" | "loading" | "stale" | "error",
	isAwaitingFirstDeposit: false,
	openDeposit: vi.fn(),
	openEstablishConnection: vi.fn(),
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

vi.mock("wagmi", () => ({
	useConnection: () => ({ chainId: wagmiState.connectionChainId }),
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
}));

vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/tradebox/margin-mode-modal", () => ({ MarginModeModal: () => null }));
vi.mock("@/components/trade/tradebox/order-confirmation-modal", () => ({ OrderConfirmationModal: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-scale", () => ({ TradeFormScale: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tif", () => ({ TradeFormTif: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-tp-sl", () => ({ TradeFormTpSl: () => null }));
vi.mock("@/components/trade/tradebox/trade-form-twap", () => ({ TradeFormTwap: () => null }));
vi.mock("@/components/trade/tradebox/trade-header", () => ({ TradeHeader: () => null }));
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
			displayAvailableBalance: testState.displayAvailableBalance ?? testState.availableBalance,
			availableBalanceToken: testState.side === "sell" && testState.kind === "spot" ? "BTC" : "USDC",
			baseToken: "BTC",
			capabilities: {
				allowsCrossMargin: true,
				hasReduceOnly: false,
				hasTpSl: false,
				isLeveraged: testState.kind === "perp",
			},
			committedLeverage: null,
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
			marginMode: "cross",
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

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: "0xabc",
		isConnected: true,
		hasWalletAccess: testState.hasWalletAccess,
		sessionMode: testState.hasWalletAccess ? "wallet" : "agent-only",
	}),
}));

vi.mock("@/lib/hyperliquid", () => ({
	getMarketCapabilities: () => ({
		allowsCrossMargin: true,
		hasReduceOnly: false,
		hasTpSl: false,
		isLeveraged: testState.kind === "perp",
	}),
	useTradingStatus: () => ({
		isSignerLoading: testState.isSignerLoading || testState.agentStatus === "loading",
		isSignerReady: !testState.isSignerLoading && testState.agentStatus === "ready",
		isBuilderFeeLoading: testState.builderFeeStatus === "loading",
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

vi.mock("@/lib/lazy", () => ({
	createLazyComponent: () => () => null,
	createRetryableLazyComponent: () => () => null,
	preloadLazyComponents: () => Promise.resolve(),
}));

vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open: testState.openDeposit }),
	useEstablishConnectionModalActions: () => ({ open: testState.openEstablishConnection }),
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
import { deriveOrderEntry } from "@/domain/trade/order/derive";
import { EntryExecutionError } from "@/domain/trade/order/entry-execution-guard";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { LOADING_INDICATOR_SELECTOR } from "@/lib/tests/harness/loading-indicator";
import { getScaleOrderNotional } from "@/domain/trade/orders";

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const OPEN_INTEREST_CAP_COPY =
	"The limit order would be canceled after resting because open interest is capped. Use market orders to close positions.";
type Locale = (typeof LOCALES)[number];

function getMessageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

function getLocaleMessages(locale: Locale): Messages {
	if (locale === "en") return {};
	return {
		[getMessageId("Enter limit price")]: `${locale}: price required`,
		[getMessageId("Exceeds max size")]: `${locale}: max size`,
		[getMessageId("Insufficient {0} balance")]: `${locale}: insufficient balance`,
		[getMessageId("Min order $10")]: `${locale}: perp minimum`,
		[getMessageId(OPEN_INTEREST_CAP_COPY)]: `${locale}: open interest cap`,
	};
}

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("MobileTradeView order-size validation accessibility", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		setValidPerpScenario();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	it.each(LOCALES)("links every size-related error to all size controls in %s", async (locale) => {
		activateLocale(locale);

		setPerpMinimumScenario();
		await renderView(root);
		expectSizeErrorLinked(container);

		setPerpMaximumScenario();
		await renderView(root);
		expectSizeErrorLinked(container);

		setSpotBuyBalanceScenario();
		await renderView(root);
		expectSizeErrorLinked(container);

		setSpotSellBalanceScenario();
		await renderView(root);
		expectSizeErrorLinked(container);
	});

	it.each(LOCALES)("clears corrected size errors and ARIA together immediately in %s", async (locale) => {
		activateLocale(locale);
		setPerpMaximumScenario();
		await renderView(root);
		expectSizeErrorLinked(container);

		setValidPerpScenario();
		await renderView(root);
		expect(getValidationError(container)).toBeNull();
		for (const control of getSizeControls(container)) expectDescriptionCleared(control);
		expect(getOrderButton(container).disabled).toBe(false);
	});

	it.each(LOCALES)("keeps an empty limit quiet but prevents submission in %s", async (locale) => {
		activateLocale(locale);
		testState.orderType = "limit";
		await renderView(root);

		expect(getPriceInput(container).value).toBe("");
		expect(getValidationError(container)).toBeNull();
		for (const control of getSizeControls(container)) expectDescriptionCleared(control);
		await expectSubmissionBlocked(container);
	});

	it("blocks a limit price off the market tick and names a valid price", async () => {
		testState.orderType = "limit";
		testState.limitPrice = "100.1234";
		await renderView(root);

		expect(getValidationError(container)?.textContent).toContain(
			"Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 100.12",
		);
		expect(describedText(getPriceInput(container))).toBe(
			"Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 100.12",
		);
		await expectSubmissionBlocked(container);

		testState.limitPrice = "100.12";
		await renderView(root);
		expect(getPriceInput(container).getAttribute("aria-describedby")).toBeNull();
	});

	it("blocks a TWAP price limit off the market tick on its own", async () => {
		testState.orderType = "twap";
		testState.twapStopPrice = "101.1234";
		testState.twapAdvancedEnabled = true;
		await renderView(root);

		expect(getValidationError(container)?.textContent).toContain("E.g., 101.12");
		await expectSubmissionBlocked(container);
	});

	it("blocks a TWAP trigger price off the market tick while the advanced settings are on", async () => {
		testState.orderType = "twap";
		testState.twapTriggerPrice = "100.1234";
		testState.twapAdvancedEnabled = true;
		await renderView(root);

		expect(getValidationError(container)?.textContent).toContain("E.g., 100.12");
		await expectSubmissionBlocked(container);
	});

	it("blocks a trigger price off the market tick and names a valid price", async () => {
		testState.orderType = "stopMarket";
		testState.triggerPrice = "100.1234";
		await renderView(root);

		expect(getValidationError(container)?.textContent).toContain(
			"Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 100.12",
		);
		expect(
			describedText(container.querySelector<HTMLInputElement>('input[aria-label="Trigger Price (USDC)"]')),
		).toBe("Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 100.12");
		await expectSubmissionBlocked(container);
	});

	it("estimates a scale order's margin from the value of its lot-rounded levels", async () => {
		testState.orderType = "scale";
		testState.scaleStart = "100000";
		testState.scaleEnd = "20000";
		testState.scaleLevels = 2;
		testState.scaleSkew = "1";
		testState.sizeValue = 0.003;
		await renderView(root);

		const summaryValue = (label: string) =>
			[...container.querySelectorAll("div")].find(
				(element) => element.children.length === 2 && element.children[0]?.textContent === label,
			)?.children[1]?.textContent;
		expect(summaryValue("Order Value")).toBe("$220.00");
		expect(summaryValue("Margin Req.")).toBe("$22.00");
	});

	it("checks a spot market buy against what it locks at the slippage limit before it is sent", async () => {
		testState.kind = "spot";
		testState.orderType = "market";
		testState.orderValue = 100;
		testState.quoteAvailable = 100;
		testState.spotBuyQuoteCost = 102.5;
		await renderView(root);

		expect(getValidationError(container)?.textContent).toContain("Insufficient USDC balance at max slippage");
		await expectSubmissionBlocked(container);
	});

	it("hands order entry the margin a resting limit order reserves at the official terminal's price", async () => {
		testState.orderType = "limit";
		testState.limitPrice = "125";
		testState.side = "sell";
		await renderView(root);

		const marginForSize = (testState.orderEntryInput as { marginNotionalForSize?: (size: string) => number | undefined })
			.marginNotionalForSize;
		expect(marginForSize?.("2")).toBe(250);
	});

	it("sizes a scale order at the size-weighted average of its levels instead of the mark price", async () => {
		testState.orderType = "scale";
		testState.scaleStart = "80";
		testState.scaleEnd = "60";
		testState.scaleLevels = 4;
		testState.scaleSkew = "3";
		await renderView(root);

		const limitPx = (testState.orderEntryInput as { limitPx?: number } | undefined)?.limitPx;
		expect(limitPx).toBeCloseTo((80 * 3 + 73.333 * 5 + 66.667 * 7 + 60 * 9) / 24, 10);
		const valueForSize = (testState.orderEntryInput as { orderValueForSize?: (size: string) => number | undefined })
			.orderValueForSize;
		const levels = {
			assetId: 0,
			szDecimals: 3,
			scaleStartPriceInput: "80",
			scaleEndPriceInput: "60",
			scaleLevelsNum: 4,
			scaleSkew: "3",
		};
		expect(valueForSize?.("1.003")).toBe(getScaleOrderNotional({ ...levels, sizeValue: "1.003" })?.toNumber());
		expect(valueForSize?.("1.003")).not.toBeUndefined();
	});

	it("offers Deposit to a new account awaiting its first deposit and never submits its valid-looking draft", async () => {
		activateLocale("en");
		testState.availabilityStatus = "error";
		await renderView(root);
		await expectSubmissionBlocked(container);

		testState.isAwaitingFirstDeposit = true;
		await act(async () => root.unmount());
		root = createRoot(container);
		await renderView(root);
		const button = getCtaButton(container, "Deposit");
		expect(button.disabled).toBe(false);

		await act(async () => button.click());

		expect(testState.openDeposit).toHaveBeenCalledWith("deposit");
		expect(testState.requestSubmit).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();
	});

	it("ignores the order button while the size slider is held without disabling it", async () => {
		activateLocale("en");
		await renderView(root);
		const control = container.querySelector<HTMLElement>("[data-trade-slider-control]");
		if (!control) throw new Error("Expected the size slider control");
		control.getBoundingClientRect = () => new DOMRect(0, 0, 200, 20);
		const classNameAtRest = getOrderButton(container).className;

		await act(async () => {
			control.dispatchEvent(sliderPointer("pointerdown", 100));
		});
		expect(control.dataset.dragging).toBe("true");
		expect(getOrderButton(container).disabled).toBe(false);
		expect(getOrderButton(container).className).toBe(classNameAtRest);
		await act(async () => getOrderButton(container).click());
		expect(testState.requestSubmit).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();

		await act(async () => {
			document.dispatchEvent(sliderPointer("pointercancel", 100));
		});
		expect(control.dataset.dragging).toBeUndefined();
		await act(async () => getOrderButton(container).click());
		expect(testState.requestSubmit).toHaveBeenCalledTimes(1);
	});

	it.each(["loading", "resolved"] as const)(
		"keeps the order direction and desktop approval reason for an Agent-only session while the builder fee status is %s",
		async (status) => {
			activateLocale("en");
			testState.tradingReady = false;
			testState.hasWalletAccess = false;
			testState.builderFeeStatus = status;
			try {
				await renderView(root);
				const order = getOrderButton(container);
				expect(container.textContent).not.toContain("Enable Trading");
				expect(container.querySelector("output")?.textContent).toContain("Finish trading authorization on desktop");
				expect(order.disabled).toBe(true);
				await act(async () => order.click());
				expect(testState.authorize).not.toHaveBeenCalled();
			} finally {
				testState.hasWalletAccess = true;
			}
		},
	);

	it("keeps the order direction while the exact owner signer is still being established", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		testState.isSignerLoading = true;
		try {
			await renderView(root);
			const order = getOrderButton(container);
			expect(container.textContent).not.toContain("Enable Trading");
			expect(order.disabled).toBe(true);
			await act(async () => order.click());
			expect(testState.authorize).not.toHaveBeenCalled();
		} finally {
			testState.isSignerLoading = false;
		}
	});

	it("keeps a sell order inert while the builder fee status loads for the first time", async () => {
		testState.side = "sell";
		testState.tradingReady = false;
		testState.builderFeeStatus = "loading";
		await renderView(root);
		const order = getCtaButton(container, "Sell");
		expect(container.textContent).not.toContain("Enable Trading");
		expect(order.disabled).toBe(true);
		await act(async () => order.click());
		expect(testState.authorize).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();
	});

	it.each(["resolved", "refreshing", "paused", "failed", "failedRefresh"] as const)(
		"keeps Enable Trading available after the first builder fee check while its status is %s",
		async (status) => {
			testState.side = "sell";
			testState.tradingReady = false;
			testState.builderFeeStatus = status;
			await renderView(root);
			const enable = getCtaButton(container, "Enable Trading");
			expect(enable.disabled).toBe(false);
			await act(async () => enable.click());
			expect(testState.authorize).toHaveBeenCalledTimes(1);
			expect(testState.submitOrder).not.toHaveBeenCalled();
		},
	);

	it.each(["missing", "failed"] as const)(
		"opens external wallet connection setup once the first Agent check settles as %s",
		async (status) => {
			testState.tradingReady = false;
			testState.agentStatus = "loading";
			testState.signerMode = "agent";
			try {
				await renderView(root);
				const order = getOrderButton(container);
				expect(container.textContent).not.toContain("Enable Trading");
				expect(order.disabled).toBe(true);
				await act(async () => order.click());
				expect(testState.openEstablishConnection).not.toHaveBeenCalled();

				testState.agentStatus = status;
				await renderView(root);
				const enable = getCtaButton(container, "Enable Trading");
				expect(enable.disabled).toBe(false);
				await act(async () => enable.click());
				expect(testState.openEstablishConnection).toHaveBeenCalledOnce();
				expect(testState.authorize).not.toHaveBeenCalled();
			} finally {
				testState.signerMode = "owner";
			}
		},
	);

	it("offers Enable Trading on the wallet's current network instead of a switch to Arbitrum", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		testState.signerMode = "agent";
		wagmiState.connectionChainId = 999_999;
		wagmiState.walletClientError = new Error(
			"The current chain of the connector (id: 999999) does not match the connection's chain (id: 42161).",
		);
		try {
			await renderView(root);
			const enable = getCtaButton(container, "Enable Trading");
			expect(enable.disabled).toBe(false);

			await act(async () => enable.click());

			expect(testState.authorize).toHaveBeenCalledTimes(1);
			expect(wagmiState.switchChain).not.toHaveBeenCalled();
		} finally {
			testState.signerMode = "owner";
			wagmiState.connectionChainId = 42161;
			wagmiState.walletClientError = null;
		}
	});

	it("announces a failed Enable Trading request once and keeps its reason readable", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		testState.signerMode = "owner";
		testState.authorize.mockRejectedValueOnce(new Error("User rejected the request."));
		await renderView(root);
		expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);

		await act(async () => getCtaButton(container, "Enable Trading").click());

		const alerts = [...container.querySelectorAll('[role="alert"]')];
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.textContent?.trim()).not.toBe("");
		expect(getCtaButton(container, "Enable Trading").disabled).toBe(false);
	});

	it("names the available balance by the amount it shows and describes the Max action", async () => {
		activateLocale("en");
		await renderView(root);
		const available = container.querySelector<HTMLButtonElement>('button[title="Use max available balance"]');
		expect(available?.getAttribute("aria-label")).toBeNull();
		expect(available?.textContent).toMatch(/^Available \S+ USDC$/);
	});

	it.each([
		["sell", 1.9996, "Available 1.999 BTC"],
		["sell", 1.5, "Available 1.500 BTC"],
		["buy", 99.996, "Available 99.99 USDC"],
	] as const)("never rounds the spot balance a %s can use up past %s", async (side, balance, expected) => {
		activateLocale("en");
		testState.kind = "spot";
		testState.side = side;
		testState.availableBalance = balance;
		await renderView(root);
		const available = container.querySelector<HTMLButtonElement>('button[title="Use max available balance"]');
		expect(available?.textContent).toBe(expected);
	});

	it.each([
		["sell", "Available 200000000.999 BTC"],
		["buy", "Available 200000000.99 USDC"],
	] as const)("keeps the balance a spot %s can use exact beyond double precision", async (side, expected) => {
		activateLocale("en");
		const { availableBalance, displayAvailableBalance } = deriveOrderEntry({
			isConnected: true,
			market: {
				assetId: 10_000,
				kind: "spot",
				name: "BTC/USDC",
				pairName: "BTC/USDC",
				quoteToken: { name: "USDC" },
				szDecimals: 3,
				tokensInfo: [{ name: "BTC" }, { name: "USDC" }],
			} as never,
			side,
			conversionPrice: 20,
			markPx: 20,
			sizeMode: "base",
			sizeInput: "",
			spotBalances: [
				{ coin: "BTC", token: 1, total: "200000001", hold: "0.00000001", entryNtl: "1" },
				{ coin: "USDC", token: 0, total: "200000001", hold: "0.00000001", entryNtl: "0" },
			] as never,
			accountAbstraction: "unifiedAccount",
			maxTradeSzs: null,
			availableToTrade: null,
			marketOrderSizing: null,
		});
		testState.kind = "spot";
		testState.side = side;
		testState.availableBalance = availableBalance;
		testState.displayAvailableBalance = displayAvailableBalance;
		await renderView(root);
		const available = container.querySelector<HTMLButtonElement>('button[title="Use max available balance"]');
		expect(available?.textContent?.replaceAll(",", "")).toBe(expected);
	});

	it("lets the Privy owner enable trading without any wagmi client", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		testState.signerMode = "owner";
		wagmiState.walletClientMissing = true;
		try {
			await renderView(root);
			const enable = getCtaButton(container, "Enable Trading");
			expect(enable.disabled).toBe(false);
			await act(async () => enable.click());
			expect(testState.authorize).toHaveBeenCalledTimes(1);
			expect(wagmiState.switchChain).not.toHaveBeenCalled();
		} finally {
			wagmiState.walletClientMissing = false;
		}
	});

	it("waits for the external wallet client before offering Enable Trading", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		testState.signerMode = "agent";
		wagmiState.walletClientLoading = true;
		try {
			await renderView(root);
			const pending = getOrderButton(container);
			expect(pending.disabled).toBe(true);
			await act(async () => pending.click());
			expect(testState.authorize).not.toHaveBeenCalled();

			wagmiState.walletClientLoading = false;
			wagmiState.walletClientMissing = true;
			await renderView(root);
			const missing = getOrderButton(container);
			expect(missing.disabled).toBe(true);
			await act(async () => missing.click());
			expect(testState.authorize).not.toHaveBeenCalled();

			wagmiState.walletClientMissing = false;
			await renderView(root);
			const ready = getCtaButton(container, "Enable Trading");
			expect(ready.disabled).toBe(false);
			await act(async () => ready.click());
			expect(testState.authorize).toHaveBeenCalledTimes(1);
		} finally {
			testState.signerMode = "owner";
			wagmiState.walletClientLoading = false;
			wagmiState.walletClientMissing = false;
		}
	});

	it("ignores the Enable Trading step while the size slider is held", async () => {
		activateLocale("en");
		testState.tradingReady = false;
		await renderView(root);
		const control = container.querySelector<HTMLElement>("[data-trade-slider-control]");
		if (!control) throw new Error("Expected the size slider control");
		control.getBoundingClientRect = () => new DOMRect(0, 0, 200, 20);
		const enable = Array.from(container.querySelectorAll<HTMLButtonElement>("button.w-full")).find(
			(candidate) => candidate.textContent?.trim() === "Enable Trading",
		);
		if (!enable) throw new Error("Expected the Enable Trading button");
		expect(enable.disabled).toBe(false);

		await act(async () => {
			control.dispatchEvent(sliderPointer("pointerdown", 100));
		});
		expect(control.dataset.dragging).toBe("true");
		expect(enable.disabled).toBe(false);
		await act(async () => enable.click());
		expect(testState.authorize).not.toHaveBeenCalled();

		await act(async () => {
			document.dispatchEvent(sliderPointer("pointercancel", 100));
		});
		await act(async () => enable.click());
		expect(testState.authorize).toHaveBeenCalledTimes(1);
	});

	it("opens confirmation for a valid spot limit without an unsupported shared reduce-only flag", async () => {
		activateLocale("en");
		testState.kind = "spot";
		testState.orderType = "limit";
		testState.limitPrice = "100";
		testState.reduceOnly = true;
		await renderView(root);

		expect(getPriceInput(container).value).toBe("100");
		expect(getValidationError(container)).toBeNull();
		expect(getOrderButton(container).disabled).toBe(false);
		await act(async () => getOrderButton(container).click());
		expect(testState.requestSubmit).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ orderType: "limit", limitPriceInput: "100", reduceOnly: false }),
			expect.objectContaining({ marketKind: "spot", limitPrice: 100, reduceOnly: false }),
		);
		expect(testState.submitOrder).not.toHaveBeenCalled();
	});

	for (const invalidPrice of ["0", "."]) {
		it.each(LOCALES)(
			`shows the nonempty invalid limit ${invalidPrice} without invalidating size in %s`,
			async (locale) => {
				activateLocale(locale);
				setPerpMaximumScenario();
				await renderView(root);
				expectSizeErrorLinked(container);
				const errorId = getValidationError(container)?.id;

				setValidPerpScenario();
				testState.orderType = "limit";
				testState.limitPrice = invalidPrice;
				await renderView(root);

				expect(getPriceInput(container).value).toBe(invalidPrice);
				expect(getValidationError(container)?.id).toBe(errorId);
				expect(getValidationError(container)?.textContent).toBe(
					locale === "en" ? "Enter limit price" : `${locale}: price required`,
				);
				for (const control of getSizeControls(container)) expectDescriptionCleared(control);
				await expectSubmissionBlocked(container);
			},
		);
	}

	it.each(LOCALES)("explains a confirmed open-interest cap on a limit order and blocks it in %s", async (locale) => {
		activateLocale(locale);
		testState.orderType = "limit";
		testState.limitPrice = "100";
		testState.openInterestCapped = true;
		await renderView(root);

		expect(getPriceInput(container).value).toBe("100");
		expect(getValidationError(container)?.textContent).toBe(
			locale === "en" ? OPEN_INTEREST_CAP_COPY : `${locale}: open interest cap`,
		);
		for (const control of getSizeControls(container)) expectDescriptionCleared(control);
		expect(getOrderButton(container).textContent?.trim()).toBe("Buy");
		await expectSubmissionBlocked(container);
	});

	it("shows the cap restriction before a limit price is typed", async () => {
		activateLocale("en");
		testState.orderType = "limit";
		testState.openInterestCapped = true;
		await renderView(root);

		expect(getPriceInput(container).value).toBe("");
		expect(getValidationError(container)?.textContent).toBe(OPEN_INTEREST_CAP_COPY);
		await expectSubmissionBlocked(container);
	});

	it("keeps a market order on a capped market available and quiet", async () => {
		activateLocale("en");
		testState.openInterestCapped = true;
		await renderView(root);

		expect(getValidationError(container)).toBeNull();
		expect(getOrderButton(container).disabled).toBe(false);
		await act(async () => getOrderButton(container).click());
		expect(testState.requestSubmit).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ orderType: "market" }),
			expect.anything(),
		);
	});

	it("keeps an uncapped or unknown limit order unchanged", async () => {
		activateLocale("en");
		testState.orderType = "limit";
		testState.limitPrice = "100";
		await renderView(root);

		expect(getValidationError(container)).toBeNull();
		expect(getOrderButton(container).disabled).toBe(false);
	});

	it("re-checks the latest cap state in the SDK execution guard", async () => {
		activateLocale("en");
		const limitOrder: OrderParameters = {
			orders: [{ a: 0, b: true, p: "100", s: "1", r: false, t: { limit: { tif: "Alo" } } }],
			grouping: "na",
		};
		testState.orderType = "limit";
		testState.limitPrice = "100";
		await renderView(root);
		expect(testState.executionGuard).toBeTypeOf("function");
		expect(() => testState.executionGuard?.(limitOrder)).not.toThrow();

		testState.openInterestCapped = true;
		await renderView(root);

		let failure: unknown;
		try {
			testState.executionGuard?.(limitOrder);
		} catch (error) {
			failure = error;
		}
		expect(failure).toBeInstanceOf(EntryExecutionError);
		expect(failure).toMatchObject({ reason: "open-interest-capped" });
	});

	it("keeps the cap restriction on the same node when the language changes", async () => {
		activateLocale("en");
		testState.orderType = "limit";
		testState.limitPrice = "100";
		testState.openInterestCapped = true;
		await renderView(root);
		const restriction = getValidationError(container);
		expect(restriction?.textContent).toBe(OPEN_INTEREST_CAP_COPY);

		await act(async () => activateLocale("zh"));

		expect(getValidationError(container)).toBe(restriction);
		expect(getPriceInput(container).value).toBe("100");
		expect(restriction?.textContent).toBe("zh: open interest cap");
		await expectSubmissionBlocked(container);
	});

	for (const source of ["account", "market"] as const) {
		it.each(["loading", "stale", "error"] as const)(
			`blocks an otherwise valid draft while ${source} data is %s without passive error text`,
			async (status) => {
				activateLocale("en");
				if (source === "account") testState.availabilityStatus = status;
				else testState.markPriceStatus = status;
				await renderView(root);

				expect(getSizeControls(container)[0].value).toBe("1");
				expect(getValidationError(container)).toBeNull();
				for (const control of getSizeControls(container)) expectDescriptionCleared(control);
				await expectSubmissionBlocked(container);

				testState.availabilityStatus = "success";
				testState.markPriceStatus = "success";
				await renderView(root);
				expect(getSizeControls(container)[0].value).toBe("1");
				expect(getValidationError(container)).toBeNull();
				expect(getOrderButton(container).disabled).toBe(false);
			},
		);
	}

	it.each([
		["account", "stale"],
		["account", "error"],
		["market", "stale"],
		["market", "error"],
	] as const)(
		"keeps %s %s recovery quiet, preserves the draft and restores current validation",
		async (source, status) => {
			activateLocale("en");
			setPerpMaximumScenario();
			await renderView(root);
			expectSizeErrorLinked(container);
			const errorId = getValidationError(container)?.id;

			if (source === "account") testState.availabilityStatus = status;
			else testState.markPriceStatus = status;
			await renderView(root);
			expect(getSizeControls(container)[0].value).toBe("2");
			expect(getValidationError(container)).toBeNull();
			for (const control of getSizeControls(container)) expectDescriptionCleared(control);
			await expectSubmissionBlocked(container);

			testState.availabilityStatus = "success";
			testState.markPriceStatus = "success";
			await renderView(root);
			expect(getSizeControls(container)[0].value).toBe("2");
			expectSizeErrorLinked(container);
			expect(getValidationError(container)?.id).toBe(errorId);
			await expectSubmissionBlocked(container);

			setValidPerpScenario();
			await renderView(root);
			expect(getValidationError(container)).toBeNull();
			for (const control of getSizeControls(container)) expectDescriptionCleared(control);
			expect(getOrderButton(container).disabled).toBe(false);
		},
	);
});

describe("MobileTradeView order book price clicks", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		setValidPerpScenario();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		testState.selectedPrice = null;
		testState.sizeModeRequest = null;
		vi.clearAllMocks();
	});

	it.each([
		["market", "limit"],
		["limit", "limit"],
		["stopMarket", "stopLimit"],
		["stopLimit", "stopLimit"],
		["takeProfitLimit", "takeProfitLimit"],
	] as const)("prices a %s order at a clicked book level as a %s order, like the official terminal", async (orderType, expected) => {
		testState.orderType = orderType;
		testState.selectedPrice = { marketName: "BTC", price: "98.5" };
		await renderView(root);

		expect(testState.actions.setOrderType.mock.calls).toEqual(expected === orderType ? [] : [[expected]]);
		expect(testState.actions.setLimitPriceFromUser).toHaveBeenCalledWith(`BTC|${expected}`, "98.500");
	});

	it.each(["takeProfitMarket", "twap", "scale"] as const)(
		"leaves a %s order unchanged when a book level is clicked",
		async (orderType) => {
			testState.orderType = orderType;
			testState.selectedPrice = { marketName: "BTC", price: "98.5" };
			await renderView(root);

			expect(testState.actions.setOrderType).not.toHaveBeenCalled();
			expect(testState.actions.setLimitPriceFromUser).not.toHaveBeenCalled();
		},
	);

	it("converts the entered size once through the form's own unit toggle when the book picks the other unit", async () => {
		testState.sizeModeRequest = { marketName: "BTC", mode: "quote" };
		await renderView(root);

		expect(testState.toggleSizeDenomination).toHaveBeenCalledTimes(1);
	});

	it.each([
		["the unit already in use", { marketName: "BTC", mode: "base" as const }],
		["another market's book", { marketName: "ETH", mode: "quote" as const }],
	])("ignores a unit request from %s", async (_name, request) => {
		testState.sizeModeRequest = request;
		await renderView(root);

		expect(testState.toggleSizeDenomination).not.toHaveBeenCalled();
	});
});

describe("MobileTradeView order button status", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		setValidPerpScenario();
		activateLocale("en");
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		vi.clearAllMocks();
	});

	it("keeps the order button name static and shows no indicator while an order is submitting", async () => {
		await renderView(root);
		const button = getOrderButton(container);
		expect(button.disabled).toBe(false);
		expect(button.querySelector(LOADING_INDICATOR_SELECTOR)).toBeNull();

		testState.isSubmitting = true;
		await renderView(root);

		expect(getOrderButton(container)).toBe(button);
		expect(button.textContent?.trim()).toBe("Buy");
		expect(button.disabled).toBe(true);
		expect(button.querySelector("svg")).toBeNull();
		expect(button.querySelector(LOADING_INDICATOR_SELECTOR)).toBeNull();
		await act(async () => button.click());
		expect(testState.requestSubmit).not.toHaveBeenCalled();
		expect(testState.submitOrder).not.toHaveBeenCalled();
	});

	it.each(["approving_fee", "approving_agent", "verifying"] as const)(
		"shows the Sairn button indicator instead of a spinner while trading is enabled (%s)",
		async (status) => {
			testState.tradingReady = false;
			await renderView(root);
			const enable = getCtaButton(container, "Enable Trading");
			expect(enable.querySelector(LOADING_INDICATOR_SELECTOR)).toBeNull();

			testState.registerStatus = status;
			await renderView(root);

			const signing = getCtaButton(container, "Signing...");
			expect(signing.disabled).toBe(true);
			const indicator = signing.querySelector('svg[data-brand-motion="button-loading"]');
			expect(indicator?.getAttribute("data-appearance")).toBe("mono");
			expect(indicator?.getAttribute("aria-hidden")).toBe("true");
			expect(signing.querySelectorAll(LOADING_INDICATOR_SELECTOR)).toHaveLength(1);
			expect(signing.querySelector(".animate-spin")).toBeNull();
			await act(async () => signing.click());
			expect(testState.authorize).not.toHaveBeenCalled();
		},
	);
});

function sliderPointer(type: string, clientX: number): MouseEvent {
	const event = new MouseEvent(type, { bubbles: true, button: 0, buttons: type === "pointerdown" ? 1 : 0, clientX });
	Object.defineProperties(event, {
		pointerId: { value: 1 },
		pointerType: { value: "touch" },
		isPrimary: { value: true },
	});
	return event;
}

function activateLocale(locale: Locale) {
	i18n.loadAndActivate({ locale, messages: getLocaleMessages(locale) });
}

describe("MobileTradeView header number format", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		setValidPerpScenario();
		activateLocale("en");
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(async () => {
		await act(async () => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	function getChangePercent(): string | null | undefined {
		return container.querySelector(".text-right > div:nth-child(2)")?.textContent;
	}

	it("writes the 24h change percent with the number-format decimal sign", async () => {
		testState.markPx = "112.5";
		testState.prevDayPx = "100";
		await renderView(root);
		expect(getChangePercent()).toBe("+12.50%");

		testState.formatLocale = "de-DE";
		await act(async () => notifyNumberFormatChange());
		expect(getChangePercent()).toBe("+12,50%");

		testState.markPx = "87.65";
		await renderView(root);
		expect(getChangePercent()).toBe("-12,35%");

		testState.formatLocale = "fr-FR";
		await act(async () => notifyNumberFormatChange());
		expect(getChangePercent()).toBe("-12,35%");
	});

	it("writes the editable maximum slippage with the number-format decimal sign", async () => {
		testState.formatLocale = "de-DE";
		await renderView(root);
		expect(container.querySelector('button[aria-label="Slippage"]')?.textContent).toContain("0,5%");
	});
});

async function renderView(root: Root) {
	await act(async () => {
		root.render(
			<I18nProvider i18n={i18n}>
				<MobileTradeView sizeMode="base" onSizeModeChange={vi.fn()} />
			</I18nProvider>,
		);
	});
}

function expectSizeErrorLinked(container: HTMLElement) {
	const error = getValidationError(container);
	expect(error).not.toBeNull();
	expect(error?.id).not.toBe("");
	expect(error?.getAttribute("role")).toBe("alert");
	expect(error?.textContent?.trim()).not.toBe("");
	for (const control of getSizeControls(container)) {
		expect(control.getAttribute("aria-invalid")).toBe("true");
		expect(control.getAttribute("aria-describedby")?.split(/\s+/)).toContain(error?.id);
		expect(document.getElementById(error?.id ?? "")?.textContent?.trim()).not.toBe("");
	}
}

function getValidationError(container: HTMLElement): HTMLParagraphElement | null {
	return container.querySelector<HTMLParagraphElement>('p[id][role="alert"]');
}

function getPriceInput(container: HTMLElement): HTMLInputElement {
	const input = container.querySelector<HTMLInputElement>('input[aria-label="Price (USDC)"]');
	if (!input) throw new Error("Expected the limit price input");
	return input;
}

function getOrderButton(container: HTMLElement): HTMLButtonElement {
	return getCtaButton(container, "Buy");
}

function getCtaButton(container: HTMLElement, label: string): HTMLButtonElement {
	const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button.w-full")).find(
		(candidate) => candidate.textContent?.trim() === label,
	);
	if (!button) throw new Error(`Expected the ${label} button`);
	return button;
}

async function expectSubmissionBlocked(container: HTMLElement) {
	const button = getOrderButton(container);
	expect(button.disabled).toBe(true);
	await act(async () => button.click());
	expect(testState.requestSubmit).not.toHaveBeenCalled();
	expect(testState.submitOrder).not.toHaveBeenCalled();
}

function getSizeControls(container: HTMLElement): HTMLInputElement[] {
	const sizeInput = container.querySelector<HTMLInputElement>('input[aria-label="Size"]');
	const slider = container.querySelector<HTMLInputElement>('input[type="range"]');
	const percentInput = container.querySelector<HTMLInputElement>('input[aria-label="Size (%)"]:not([type="range"])');
	if (!sizeInput || !slider || !percentInput) throw new Error("Expected all mobile size controls");
	return [sizeInput, slider, percentInput];
}

function expectDescriptionCleared(control: HTMLInputElement) {
	expect(control.getAttribute("aria-invalid")).toBeNull();
	for (const id of control.getAttribute("aria-describedby")?.split(/\s+/).filter(Boolean) ?? []) {
		expect(document.getElementById(id)?.closest('[role="alert"]')).toBeNull();
	}
}

function describedText(element: Element | null | undefined): string {
	const ids = element?.getAttribute("aria-describedby")?.split(/\s+/).filter(Boolean) ?? [];
	return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

function setValidPerpScenario() {
	testState.builderFeeStatus = "resolved";
	testState.agentStatus = "ready";
	testState.tradingReady = true;
	testState.isSubmitting = false;
	testState.registerStatus = "idle";
	testState.availableBalance = 100;
	testState.displayAvailableBalance = undefined;
	testState.baseAvailable = 100;
	testState.availabilityStatus = "success";
	testState.isAwaitingFirstDeposit = false;
	testState.kind = "perp";
	testState.limitPrice = "";
	testState.triggerPrice = "";
	testState.markPx = "100";
	testState.prevDayPx = undefined;
	testState.formatLocale = "en-US";
	testState.markPriceStatus = "success";
	testState.maxSize = 10;
	testState.openInterestCapped = false;
	testState.orderType = "market";
	testState.orderValue = 100;
	testState.quoteAvailable = 100;
	testState.spotBuyQuoteCost = undefined;
	testState.reduceOnly = false;
	testState.side = "buy";
	testState.sizeValue = 1;
	testState.scaleStart = "";
	testState.scaleEnd = "";
	testState.scaleLevels = null;
	testState.scaleSkew = "";
	testState.twapAdvancedEnabled = false;
	testState.twapTriggerPrice = "";
	testState.twapStopPrice = "";
	testState.orderEntryInput = undefined;
}

function setPerpMinimumScenario() {
	setValidPerpScenario();
	testState.orderValue = 5;
	testState.sizeValue = 0.05;
}

function setPerpMaximumScenario() {
	setValidPerpScenario();
	testState.maxSize = 1;
	testState.orderValue = 200;
	testState.sizeValue = 2;
}

function setSpotBuyBalanceScenario() {
	setValidPerpScenario();
	testState.kind = "spot";
	testState.orderValue = 200;
	testState.quoteAvailable = 100;
	testState.sizeValue = 2;
}

function setSpotSellBalanceScenario() {
	setValidPerpScenario();
	testState.availableBalance = 1;
	testState.baseAvailable = 1;
	testState.kind = "spot";
	testState.orderValue = 200;
	testState.side = "sell";
	testState.sizeValue = 2;
}

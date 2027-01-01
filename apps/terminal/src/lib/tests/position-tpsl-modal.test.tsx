// @vitest-environment jsdom

import { i18n, type MessageDescriptor } from "@lingui/core";
import {
	ApiRequestError,
	type FrontendOpenOrdersResponse,
	HttpRequestError,
	type MaxMarketOrderNtlsResponse,
} from "@nktkas/hyperliquid";
import { ExchangeActionDeadlineError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { act, type ComponentProps, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TradeSizeSlider } from "@/components/trade/components/trade-size-slider";
import type { TpSlPositionTarget } from "@/components/trade/positions/position-dialog-types";
import { PositionTpSlModal } from "@/components/trade/positions/position-tpsl-modal";
import { formatActionFailure } from "@/lib/errors/action-error";
import { getNumberFormatters } from "@/lib/format";
import type { Position } from "@/lib/hyperliquid";
import type { OpenOrder } from "@/lib/trade/open-orders";
import { getOrderAssetLockName, reserveOrderAssets, runWithOrderAssetLocks } from "@/lib/trade/order-asset-lock";
import { formatPositionSubmitFeedback } from "@/lib/trade/position-submit-feedback";
import { getActiveTwapReservationId } from "@/lib/trade/twap-order-asset-reservation";
import * as queueStore from "@/stores/use-order-queue-store";
import { createExchangeHarness } from "./harness/hyperliquid-exchange";
import { createI18nRoot } from "./harness/react";

const addQueueItemSpy = vi.spyOn(queueStore, "addOrderQueueItem");

function lastQueueItem() {
	return queueStore.getOrderQueueItem(addQueueItemSpy.mock.results.at(-1)?.value);
}

function lastQueueMessage(): string {
	const error = lastQueueItem()?.error;
	if (!error) return "";
	if (typeof error === "string") return error;
	if (!("kind" in error)) return i18n._(error);
	if (error.kind === "exchange-error" || error.kind === "action-error") {
		return formatActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters()) ?? "";
	}
	if (error.kind === "order-reconciliation" || error.kind === "spot-swap") throw new Error("Unexpected feedback kind");
	return formatPositionSubmitFeedback(error, (descriptor) => i18n._(descriptor), getNumberFormatters());
}

const testState = vi.hoisted(() => ({
	isActivationLocked: undefined as (() => boolean) | undefined,
	connected: true,
	walletAddress: "0x1111111111111111111111111111111111111111",
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	markPx: "28595.5" as string | undefined,
	marketMarkPx: "28000" as string | undefined,
	markStatus: "active" as "idle" | "subscribing" | "active" | "error",
	markStale: false,
	markReceivedAt: Date.now(),
	openOrdersStatus: "active" as "idle" | "subscribing" | "active" | "error",
	openOrdersStale: false,
	hasOpenOrdersSnapshot: true,
	marketLoading: false,
	marketError: null as Error | null,
	marketAssetId: 120000,
	marketSzDecimals: 3,
	marketDex: "xyz",
	marketQuoteToken: { name: "USDC", displayName: "USDC" } as { name: string; displayName: string } | undefined,
	isResolving: false,
	positionLoading: false,
	positionError: false,
	positionStale: false,
	position: {
		dex: "xyz",
		coin: "xyz:XYZ100",
		szi: "-0.301",
		entryPx: "28600.68",
		positionValue: "8608.80468",
		unrealizedPnl: "-1.11",
		returnOnEquity: "-0.004",
		liquidationPx: null,
		marginUsed: "430.44",
		maxLeverage: 20,
		leverage: { type: "cross", value: 20 },
		cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
	} as Position | null,
	orders: [] as FrontendOpenOrdersResponse,
	getPosition: vi.fn(),
	getMarket: vi.fn(),
	subscriptions: [] as Array<{ method: string; params: unknown }>,
	placeOrder: vi.fn(),
	cancelOrders: vi.fn(),
	frontendOpenOrders: vi.fn(),
	clearinghouseState: vi.fn(),
	trackedOrderOptions: [] as unknown[],
	isMobile: false,
	pendingMethods: new Set<string>(),
	executionGuards: {} as Record<string, ((params: unknown) => void) | undefined>,
	amountSliderProps: null as ComponentProps<typeof TradeSizeSlider> | null,
	infoCalls: [] as Array<{ method: string; params: unknown; options: unknown }>,
	maxMarketOrderNtlsQuery: {
		data: undefined as unknown,
		isSuccess: false,
		status: "pending" as "pending" | "error" | "success",
	},
	infoListeners: new Set<() => void>(),
	keepClosedDialogMounted: false,
}));

vi.mock("@/components/trade/components/trade-size-slider", async (importOriginal) => {
	const original = await importOriginal<typeof import("@/components/trade/components/trade-size-slider")>();
	return {
		TradeSizeSlider: (props: ComponentProps<typeof TradeSizeSlider>) => {
			testState.amountSliderProps = props;
			return createElement(original.TradeSizeSlider, props);
		},
	};
});

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({
		children,
		dismissible,
		onOpenChange,
		open,
		presentation,
		showHandle,
	}: {
		children: ReactNode;
		dismissible: boolean;
		onOpenChange: (open: boolean) => void;
		open: boolean;
		presentation: string;
		showHandle: boolean;
	}) =>
		open || testState.keepClosedDialogMounted
			? createElement(
					"section",
					{
						"data-testid": "position-risk-dialog",
						"data-open": String(open),
						"data-presentation": presentation,
						"data-dismissible": String(dismissible),
						"data-show-handle": String(showHandle),
					},
					createElement("button", {
						"aria-label": "Request adaptive dismiss",
						type: "button",
						onClick: () => onOpenChange(false),
					}),
					children,
				)
			: null,
	Button: ({ children, ...props }: { children: ReactNode; [key: string]: unknown }) =>
		createElement("button", { ...props, type: "button" }, children),
	Checkbox: ({
		checked,
		disabled,
		label,
		onCheckedChange,
	}: {
		checked: boolean;
		disabled?: boolean;
		label: string;
		onCheckedChange: (checked: boolean) => void;
	}) =>
		createElement(
			"label",
			null,
			createElement("input", {
				"aria-label": label,
				checked,
				disabled,
				onChange: (event: { currentTarget: { checked: boolean } }) => onCheckedChange(event.currentTarget.checked),
				type: "checkbox",
			}),
			label,
		),
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalFooter: ({ children }: { children: ReactNode }) => createElement("footer", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: testState.connected ? testState.walletAddress : undefined,
		isConnected: testState.connected,
		isResolving: testState.isResolving,
	}),
}));

vi.mock("@/hooks/use-mobile", () => ({
	useIsMobile: () => testState.isMobile,
}));

vi.mock("@/hooks/trade/use-tracked-order", () => ({
	useTrackedOrder: (options?: { executionGuard?: (params: unknown) => void }) => {
		testState.executionGuards.order = options?.executionGuard;
		return {
			error: null,
			isPending: testState.pendingMethods.has("order"),
			submitOrder: async (params: unknown, submitOptions: unknown) => {
				options?.executionGuard?.(params);
				testState.trackedOrderOptions.push(submitOptions);
				return { state: "confirmed" as const, result: await testState.placeOrder(params) };
			},
		};
	},
}));

vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin }: { coin: string }) => createElement("span", null, coin),
}));

vi.mock("@/components/trade/components/trading-action-button", () => ({
	TradingActionButton: ({
		children,
		containerClassName: _containerClassName,
		isActivationLocked,
		...props
	}: {
		children: ReactNode;
		containerClassName?: string;
		isActivationLocked?: () => boolean;
		[key: string]: unknown;
	}) => {
		testState.isActivationLocked = isActivationLocked;
		return createElement("button", { ...props, type: "button" }, children);
	},
}));

vi.mock("@/components/trade/tradebox/tp-sl-section", () => ({
	TpSlSection: ({
		leverage,
		linkedReturnInputs,
		disabled,
		onSlPriceChange,
		onTpPriceChange,
		pnlCollateralSymbol,
		preserveFinancialPrecision,
		referencePrice,
		size,
		slPrice,
		slError,
		tpPrice,
		tpError,
	}: {
		disabled?: boolean;
		leverage?: number;
		linkedReturnInputs?: {
			unitLabel: string;
			onUnitToggle: () => void;
			tp: { ariaLabel: string; value: string; onBlur?: () => void; onChange: (value: string) => void };
			sl: { ariaLabel: string; value: string; onBlur?: () => void; onChange: (value: string) => void };
		};
		onSlPriceChange: (value: string) => void;
		onTpPriceChange: (value: string) => void;
		pnlCollateralSymbol?: string | null;
		preserveFinancialPrecision?: boolean;
		referencePrice: string | number;
		size: string | number;
		slPrice: string;
		slError?: string | null;
		tpPrice: string;
		tpError?: string | null;
	}) =>
		createElement(
			"div",
			null,
			createElement("input", {
				"aria-label": "Take Profit",
				disabled,
				onChange: (event: { currentTarget: { value: string } }) => onTpPriceChange(event.currentTarget.value),
				value: tpPrice,
			}),
			createElement("input", {
				"aria-label": "Stop Loss",
				disabled,
				onChange: (event: { currentTarget: { value: string } }) => onSlPriceChange(event.currentTarget.value),
				value: slPrice,
			}),
			createElement("span", { "data-testid": "leverage" }, String(leverage)),
			createElement("span", { "data-testid": "reference-price" }, String(referencePrice)),
			createElement("span", { "data-testid": "position-size" }, String(size)),
			createElement("span", { "data-testid": "precision-mode" }, String(preserveFinancialPrecision)),
			createElement("span", { "data-testid": "pnl-collateral" }, String(pnlCollateralSymbol)),
			tpError ? createElement("span", { "data-testid": "tp-error" }, tpError) : null,
			slError ? createElement("span", { "data-testid": "sl-error" }, slError) : null,
			linkedReturnInputs
				? createElement(
						"div",
						null,
						createElement("input", {
							"aria-label": linkedReturnInputs.tp.ariaLabel,
							disabled,
							onBlur: linkedReturnInputs.tp.onBlur,
							onChange: (event: { currentTarget: { value: string } }) =>
								linkedReturnInputs.tp.onChange(event.currentTarget.value),
							value: linkedReturnInputs.tp.value,
						}),
						createElement("input", {
							"aria-label": linkedReturnInputs.sl.ariaLabel,
							disabled,
							onBlur: linkedReturnInputs.sl.onBlur,
							onChange: (event: { currentTarget: { value: string } }) =>
								linkedReturnInputs.sl.onChange(event.currentTarget.value),
							value: linkedReturnInputs.sl.value,
						}),
						createElement(
							"button",
							{ disabled, onClick: linkedReturnInputs.onUnitToggle, type: "button" },
							linkedReturnInputs.unitLabel,
						),
					)
				: null,
		),
}));

vi.mock("@/lib/hyperliquid", async () => {
	const { useSyncExternalStore } = await import("react");
	const idleInfoQuery = { data: undefined, isSuccess: false, status: "pending" as const };
	function subscribeToInfo(listener: () => void) {
		testState.infoListeners.add(listener);
		return () => {
			testState.infoListeners.delete(listener);
		};
	}
	return {
		useInfo: (method: string, params: unknown, options: unknown) => {
			testState.infoCalls.push({ method, params, options });
			return useSyncExternalStore(subscribeToInfo, () =>
				method === "maxMarketOrderNtls" ? testState.maxMarketOrderNtlsQuery : idleInfoQuery,
			);
		},
		useExchange: (method: string, options?: { executionGuard?: (params: unknown) => void }) => {
			testState.executionGuards[method] = options?.executionGuard;
			const mutation = method === "order" ? testState.placeOrder : testState.cancelOrders;
			return {
				error: null,
				isPending: testState.pendingMethods.has(method),
				mutateAsync: async (params: unknown) => {
					options?.executionGuard?.(params);
					return mutation(params);
				},
				reset: vi.fn(),
			};
		},
		useHyperliquid: () => ({
			clientKey: testState.connected ? testState.clientKey : "disconnected",
			env: testState.env,
			info: {
				frontendOpenOrders: testState.frontendOpenOrders,
				clearinghouseState: testState.clearinghouseState,
			},
		}),
		useMarketsInfo: () => ({
			getMarketInfo: () => (testState.marketMarkPx ? { markPx: testState.marketMarkPx } : undefined),
		}),
		useMarkets: () => ({
			error: testState.marketError,
			isLoading: testState.marketLoading,
			getMarket: (coin: string) => {
				testState.getMarket(coin);
				return {
					kind: "builderPerp",
					assetId: testState.marketAssetId,
					szDecimals: testState.marketSzDecimals,
					dex: testState.marketDex,
					quoteToken: testState.marketQuoteToken,
				};
			},
		}),
		useSubscription: (method: string, params: unknown) => {
			testState.subscriptions.push({ method, params });
			if (method === "activeAssetCtx") {
				return {
					data: testState.markPx ? { coin: positionRef.coin, ctx: { markPx: testState.markPx } } : undefined,
					status: testState.markStatus,
					isStale: testState.markStale,
					lastMessageAt: testState.markReceivedAt,
				};
			}
			if (method === "openOrders") {
				return {
					data: testState.hasOpenOrdersSnapshot ? { orders: testState.orders } : undefined,
					status: testState.openOrdersStatus,
					isStale: testState.openOrdersStale,
				};
			}
			return { data: undefined, status: "idle" };
		},
		useUserPositions: () => ({
			getPosition: (coin: string, dex: string) => {
				testState.getPosition(coin, dex);
				return testState.position;
			},
			hasError: testState.positionError,
			isLoading: testState.positionLoading,
			isStale: testState.positionStale,
		}),
	};
});

const MAX_MARKET_ORDER_NTLS: MaxMarketOrderNtlsResponse = [
	[25, "30000000.0"],
	[20, "5000000.0"],
	[10, "2000000.0"],
	[1, "500000.0"],
];

const SLIPPAGE_WARNING_TEXT =
	"A market TP/SL may fill with large slippage because of this position's size. To reduce slippage, use limit execution with a limit price, or configure a smaller amount.";

function setMaxMarketOrderNtlsQuery(query: typeof testState.maxMarketOrderNtlsQuery) {
	testState.maxMarketOrderNtlsQuery = query;
	for (const listener of testState.infoListeners) listener();
}

const positionRef: TpSlPositionTarget = {
	owner: "0x1111111111111111111111111111111111111111",
	env: "Mainnet",
	coin: "xyz:XYZ100",
	dex: "xyz",
	assetId: 120000,
	isLong: false,
	szDecimals: 3,
	marginMode: "cross",
};

function openOrder(overrides: Partial<OpenOrder> = {}): OpenOrder {
	return {
		coin: positionRef.coin,
		side: "B",
		limitPx: "33000",
		sz: "0",
		oid: 7,
		timestamp: 1,
		origSz: "0",
		triggerCondition: "Price below 30000",
		isTrigger: true,
		triggerPx: "30000",
		children: [],
		isPositionTpsl: true,
		reduceOnly: true,
		orderType: "Take Profit Market",
		tif: null,
		cloid: null,
		...overrides,
	};
}

function getButton(container: HTMLElement, label: string): HTMLButtonElement {
	const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
	if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button not found`);
	return button;
}

function getInput(container: HTMLElement, label: string): HTMLInputElement {
	const input = container.querySelector(`input[aria-label="${label}"]`);
	if (!(input instanceof HTMLInputElement)) throw new Error(`${label} input not found`);
	return input;
}

function getInfoRowValue(container: HTMLElement, label: string): string | null {
	const row = [...container.querySelectorAll<HTMLElement>('[data-slot="info-row"]')].find(
		(candidate) => candidate.querySelector('[data-slot="info-row-label"]')?.textContent === label,
	);
	return row?.querySelector('[data-slot="info-row-value"]')?.textContent ?? null;
}

function setInputValue(input: HTMLInputElement, value: string) {
	const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	if (!valueSetter) throw new Error("Native input value setter not found");
	valueSetter.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function installExclusiveLockManager(): void {
	const queues = new Map<string, Promise<void>>();
	const busy = new Set<string>();
	const manager = {
		async request<T>(
			name: string,
			options: LockOptions,
			callback: (lock: Lock | null) => T | PromiseLike<T>,
		): Promise<T> {
			if (options.ifAvailable) {
				if (busy.has(name)) return callback(null);
				busy.add(name);
				try {
					return await callback({ name, mode: "exclusive" } as Lock);
				} finally {
					busy.delete(name);
				}
			}
			const previous = queues.get(name) ?? Promise.resolve();
			let release = () => {};
			const current = new Promise<void>((resolve) => {
				release = resolve;
			});
			queues.set(
				name,
				previous.then(() => current),
			);
			await previous;
			busy.add(name);
			try {
				return await callback({ name, mode: "exclusive" } as Lock);
			} finally {
				busy.delete(name);
				release();
			}
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

describe("PositionTpSlModal live data", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		window.localStorage.clear();
		installExclusiveLockManager();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		testState.connected = true;
		testState.walletAddress = "0x1111111111111111111111111111111111111111";
		testState.clientKey = "0x1111111111111111111111111111111111111111";
		testState.env = "Mainnet";
		testState.markPx = "28595.5";
		testState.marketMarkPx = "28000";
		testState.markStatus = "active";
		testState.markStale = false;
		testState.markReceivedAt = Date.now();
		testState.openOrdersStatus = "active";
		testState.openOrdersStale = false;
		testState.hasOpenOrdersSnapshot = true;
		testState.marketLoading = false;
		testState.marketError = null;
		testState.marketAssetId = positionRef.assetId;
		testState.marketSzDecimals = positionRef.szDecimals;
		testState.marketDex = positionRef.dex;
		testState.marketQuoteToken = { name: "USDC", displayName: "USDC" };
		testState.isResolving = false;
		testState.positionLoading = false;
		testState.positionError = false;
		testState.positionStale = false;
		testState.position = {
			dex: "xyz",
			coin: positionRef.coin,
			szi: "-0.301",
			entryPx: "28600.68",
			positionValue: "8608.80468",
			unrealizedPnl: "-1.11",
			returnOnEquity: "-0.004",
			liquidationPx: null,
			marginUsed: "430.44",
			maxLeverage: 20,
			leverage: { type: "cross", value: 20 },
			cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
		} as Position;
		testState.orders = [];
		testState.isMobile = false;
		testState.pendingMethods.clear();
		testState.subscriptions = [];
		testState.getPosition.mockReset();
		testState.getMarket.mockReset();
		testState.placeOrder.mockReset().mockImplementation(async (params: { orders?: unknown[] }) => ({
			status: "ok",
			response: {
				type: "order",
				data: { statuses: (params.orders ?? []).map((_, index) => ({ resting: { oid: 100 + index } })) },
			},
		}));
		testState.cancelOrders.mockReset().mockImplementation(async (params: { cancels?: unknown[] }) => ({
			status: "ok",
			response: { type: "cancel", data: { statuses: (params.cancels ?? []).map(() => "success") } },
		}));
		testState.frontendOpenOrders.mockReset().mockImplementation(async () => testState.orders);
		testState.clearinghouseState.mockReset().mockImplementation(async () => ({
			assetPositions: testState.position ? [{ type: "oneWay", position: testState.position }] : [],
		}));
		testState.trackedOrderOptions = [];
		testState.executionGuards = {};
		testState.amountSliderProps = null;
		testState.infoCalls = [];
		testState.infoListeners.clear();
		testState.maxMarketOrderNtlsQuery = { data: MAX_MARKET_ORDER_NTLS, isSuccess: true, status: "success" };
		testState.keepClosedDialogMounted = false;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
		for (const result of addQueueItemSpy.mock.results) {
			if (result.type === "return") queueStore.removeOrderQueueItem(result.value);
		}
		vi.clearAllMocks();
	});

	function modalElement(
		position: TpSlPositionTarget,
		onOpenChange: (open: boolean) => void = vi.fn(),
		sessionId = "tpsl-1",
	) {
		return createElement(PositionTpSlModal, {
			session: { sessionId, position },
			onSessionEnd: () => onOpenChange(false),
		});
	}

	function expectDismissedWith(status: string, message: string) {
		expect(lastQueueItem()?.status).toBe(status);
		expect(lastQueueMessage()).toContain(message);
		expect(container.textContent).not.toContain(message);
		expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();
	}

	function renderModal(onOpenChange = vi.fn()) {
		act(() => {
			root.render(modalElement({ ...positionRef }, onOpenChange));
		});
		return onOpenChange;
	}

	it("uses the terminal breakpoint for a touch-safe mobile bottom sheet while retaining the desktop modal", () => {
		testState.isMobile = true;
		renderModal();

		let dialog = container.querySelector<HTMLElement>('[data-testid="position-risk-dialog"]');
		expect(dialog?.dataset.presentation).toBe("drawer");
		expect(dialog?.dataset.dismissible).toBe("true");
		expect(dialog?.dataset.showHandle).toBe("true");
		expect(getButton(container, "Cancel").className).toContain("max-[1001px]:min-h-11");
		expect(getButton(container, "Confirm").className).toContain("max-[1001px]:min-h-11");

		testState.isMobile = false;
		act(() => {
			root.render(modalElement(positionRef));
		});
		dialog = container.querySelector<HTMLElement>('[data-testid="position-risk-dialog"]');
		expect(dialog?.dataset.presentation).toBe("modal");
		expect(dialog?.dataset.showHandle).toBe("false");
	});

	it("blocks adaptive dismissal while a TP/SL mutation is pending", () => {
		testState.isMobile = true;
		testState.pendingMethods.add("cancel");
		const onOpenChange = renderModal();

		const dialog = container.querySelector<HTMLElement>('[data-testid="position-risk-dialog"]');
		expect(dialog?.dataset.dismissible).toBe("false");
		expect(dialog?.dataset.showHandle).toBe("false");
		act(() => container.querySelector<HTMLButtonElement>('[aria-label="Request adaptive dismiss"]')?.click());
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(getButton(container, "Cancel").disabled).toBe(true);
	});

	it("queries the exact HIP-3 dex and accepts a negative short size as an active position", () => {
		renderModal();

		expect(testState.getPosition).toHaveBeenCalledWith(positionRef.coin, positionRef.dex);
		expect(testState.getMarket).toHaveBeenCalled();
		expect(testState.getMarket.mock.calls.every(([coin]) => coin === positionRef.coin)).toBe(true);
		expect(testState.subscriptions).toContainEqual({ method: "activeAssetCtx", params: { coin: positionRef.coin } });
		expect(container.textContent).toContain("Short position");
		expect(container.textContent).toContain("Mark Price$28,596");
		expect(container.textContent).not.toContain("No active positions.");
	});

	it.each(["0", "0.0", "-0", "", "abc"])(
		"shows no position instead of a form for a position whose size is zero or unreadable: %j",
		(szi) => {
			if (testState.position) testState.position = { ...testState.position, szi };
			renderModal();

			expect(container.textContent).toContain("No active positions.");
			expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
		},
	);

	it("passes exchange strings to the precision-preserving TP/SL path", () => {
		if (testState.position) {
			testState.position = {
				...testState.position,
				entryPx: "9007199254740993.123",
				szi: "-0.301000000000000001",
			};
		}
		renderModal();

		expect(container.querySelector('[data-testid="reference-price"]')?.textContent).toBe("9007199254740993.123");
		expect(container.querySelector('[data-testid="position-size"]')?.textContent).toBe("0.301000000000000001");
		expect(container.querySelector('[data-testid="precision-mode"]')?.textContent).toBe("true");
	});

	it("links the editable ROE target back to the trigger price and can switch to quote PnL", () => {
		renderModal();

		act(() => setInputValue(getInput(container, "Take profit return"), "25"));
		expect(getInput(container, "Take Profit").value).toBe("28243");

		const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent === "%",
		);
		act(() => unitToggle?.click());
		expect(getInput(container, "Take profit return").value).toBe("107.66");
	});

	it.each([
		{ side: "long", leg: "sl", markPx: "120", sameSide: "110", ownSide: "95", ownPnl: "5" },
		{ side: "long", leg: "tp", markPx: "80", sameSide: "90", ownSide: "105", ownPnl: "5" },
		{ side: "short", leg: "sl", markPx: "80", sameSide: "90", ownSide: "105", ownPnl: "5" },
		{ side: "short", leg: "tp", markPx: "120", sameSide: "110", ownSide: "95", ownPnl: "5" },
	] as const)(
		"leaves the $leg return of a $side blank in both units when its trigger is on the other side of entry",
		({ side, leg, markPx, sameSide, ownSide, ownPnl }) => {
			const isLong = side === "long";
			testState.position = {
				...testState.position,
				szi: isLong ? "1" : "-1",
				entryPx: "100",
				positionValue: markPx,
			} as Position;
			testState.markPx = markPx;
			act(() => root.render(modalElement({ ...positionRef, isLong })));
			const [priceLabel, returnLabel] =
				leg === "tp" ? ["Take Profit", "Take profit return"] : ["Stop Loss", "Stop loss return"];

			act(() => setInputValue(getInput(container, priceLabel), sameSide));
			expect(getInput(container, returnLabel).value).toBe("");
			act(() => getButton(container, "%").click());
			expect(getInput(container, returnLabel).value).toBe("");
			expect(getInput(container, priceLabel).value).toBe(sameSide);
			expect(getButton(container, "Confirm").disabled).toBe(false);

			act(() => setInputValue(getInput(container, priceLabel), "100"));
			expect(getInput(container, returnLabel).value).toBe("");

			act(() => setInputValue(getInput(container, priceLabel), ownSide));
			expect(getInput(container, returnLabel).value).toBe(ownPnl);
			act(() => setInputValue(getInput(container, returnLabel), ownPnl));
			expect(getInput(container, priceLabel).value).toBe(ownSide);
		},
	);

	it.each([
		{ name: "USDH", displayName: "USDH" },
		{ name: "USDT0", displayName: "USDT" },
	])("names the quote-PnL return unit after the collateral its PnL rows use for $name", (quoteToken) => {
		testState.marketQuoteToken = quoteToken;
		renderModal();

		const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent === "%",
		);
		act(() => unitToggle?.click());
		expect(unitToggle?.textContent).toBe(quoteToken.displayName);
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe(`-1.11 ${quoteToken.displayName}(-0.4%)`);
	});

	it("keeps USDC on the quote-PnL return unit while the collateral is unknown", () => {
		testState.marketQuoteToken = undefined;
		renderModal();

		const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent === "%",
		);
		act(() => unitToggle?.click());
		expect(unitToggle?.textContent).toBe("USDC");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-1.11(-0.4%)");
	});

	it.each([
		{ shown: { name: "USDT0", displayName: "USDT" }, later: undefined, unit: "USDT" },
		{ shown: undefined, later: { name: "USDH", displayName: "USDH" }, unit: "USDC" },
	])(
		"keeps the return unit a held form showed ($unit) when its market's quote token changes while the wallet resolves",
		({ shown, later, unit }) => {
			testState.marketQuoteToken = shown;
			renderModal();
			const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
				(button) => button.textContent === "%",
			);
			act(() => unitToggle?.click());
			expect(unitToggle?.textContent).toBe(unit);

			testState.isResolving = true;
			testState.marketQuoteToken = later;
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getButton(container, "Confirm").disabled).toBe(true);
			expect(unitToggle?.isConnected).toBe(true);
			expect(unitToggle?.textContent).toBe(unit);
		},
	);

	it("keeps a quote-PnL draft as the source of truth when the configured size changes", () => {
		renderModal();

		act(() => setInputValue(getInput(container, "Take profit return"), "25"));
		const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent === "%",
		);
		act(() => unitToggle?.click());
		act(() => setInputValue(getInput(container, "Take profit return"), "100"));
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), "0.1"));

		expect(getInput(container, "Take profit return").value).toBe("100");
		expect(getInput(container, "Take Profit").value).toBe("27601");
		expect(container.querySelector('[data-testid="position-size"]')?.textContent).toBe("0.1");
		expect(getButton(container, "Confirm").disabled).toBe(false);
	});

	it.each([false, true])("shows percentage sizing only for a configured amount on mobile=%s", (isMobile) => {
		testState.isMobile = isMobile;
		renderModal();
		expect(container.querySelector('input[type="range"]')).toBeNull();

		act(() => getInput(container, "Configure amount").click());
		expect(container.querySelectorAll('input[type="range"]')).toHaveLength(1);
		expect(getInput(container, "Size (%)").value).toBe("100");

		act(() => setInputValue(getInput(container, "Size (%)"), "63"));
		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.189");
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();

		act(() => getInput(container, "Configure amount").click());
		expect(container.querySelector('input[type="range"]')).toBeNull();
		expect(container.querySelector('input[aria-label="Size (%)"]')).toBeNull();
	});

	it.each([
		[false, "0"],
		[true, "0.301"],
	])("submits the distinct configured=%s protection intent", async (configured, expectedSize) => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		if (configured) {
			act(() => getInput(container, "Configure amount").click());
			act(() => setInputValue(getInput(container, "Size (%)"), "100"));
		}

		expect(testState.placeOrder).not.toHaveBeenCalled();
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.placeOrder).toHaveBeenCalledExactlyOnceWith({
			orders: [expect.objectContaining({ s: expectedSize, r: true })],
			grouping: "positionTpsl",
		});
	});

	it.each([
		{ percent: null, executionMode: "market", expectedSize: "0", expectedPrice: "30250" },
		{ percent: "63", executionMode: "market", expectedSize: "0.189", expectedPrice: "30250" },
		{ percent: "100", executionMode: "market", expectedSize: "0.301", expectedPrice: "30250" },
		{ percent: null, executionMode: "limit", expectedSize: "0", expectedPrice: "27600" },
		{ percent: "63", executionMode: "limit", expectedSize: "0.189", expectedPrice: "27600" },
		{ percent: "100", executionMode: "limit", expectedSize: "0.301", expectedPrice: "27600" },
	])("serializes configured $percent% $executionMode protection through the real SDK", async (sample) => {
		const exchange = createExchangeHarness(false);
		testState.placeOrder.mockImplementation((params) => exchange.client.order(params));
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		if (sample.percent !== null) {
			act(() => getInput(container, "Configure amount").click());
			act(() => setInputValue(getInput(container, "Size (%)"), sample.percent ?? ""));
		}
		if (sample.executionMode === "limit") {
			act(() => getInput(container, "Limit execution").click());
			act(() => setInputValue(getInput(container, "Take profit limit price"), "27600"));
		}
		expect(exchange.signTypedData).not.toHaveBeenCalled();
		expect(exchange.request).not.toHaveBeenCalled();

		await act(async () => getButton(container, "Confirm").click());

		expect(exchange.request).toHaveBeenCalledOnce();
		expect(exchange.getAction()).toEqual({
			type: "order",
			grouping: "positionTpsl",
			orders: [
				{
					a: positionRef.assetId,
					b: true,
					p: sample.expectedPrice,
					s: sample.expectedSize,
					r: true,
					t: { trigger: { isMarket: sample.executionMode === "market", triggerPx: "27500", tpsl: "tp" } },
				},
			],
		});
		expect(testState.cancelOrders).not.toHaveBeenCalled();
	});

	it("serializes a fixed-size replacement as cancel then order through the real SDK", async () => {
		const exchange = createExchangeHarness(false);
		testState.orders = [openOrder({ triggerPx: "27500", limitPx: "30250" })];
		testState.placeOrder.mockImplementation((params) => exchange.client.order(params));
		testState.cancelOrders.mockImplementation((params) => exchange.client.cancel(params));
		renderModal();
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Size (%)"), "63"));

		await act(async () => getButton(container, "Confirm").click());

		expect(exchange.request).toHaveBeenCalledTimes(2);
		expect(exchange.getAction(0)).toEqual({ type: "cancel", cancels: [{ a: positionRef.assetId, o: 7 }] });
		expect(exchange.getAction(1)).toMatchObject({
			type: "order",
			grouping: "positionTpsl",
			orders: [{ a: positionRef.assetId, b: true, s: "0.189", r: true }],
		});
	});

	it("links each editable field to its own error and drops the link once corrected", () => {
		renderModal();
		const describedText = (input: HTMLInputElement) =>
			(input.getAttribute("aria-describedby") ?? "")
				.split(/\s+/)
				.filter(Boolean)
				.map((id) => document.getElementById(id)?.textContent ?? "")
				.join(" ");
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), "31000"));
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), "999"));
		act(() => getInput(container, "Limit execution").click());
		act(() => setInputValue(getInput(container, "Take profit limit price"), "27400"));
		act(() => setInputValue(getInput(container, "Stop loss limit price"), "30000"));

		expect(describedText(getInput(container, "Configured TP/SL amount"))).toBe(
			"Amount must be greater than zero and no more than the current position.",
		);
		expect(describedText(getInput(container, "Take profit limit price"))).toBe(
			"Take profit limit must be at or above its trigger.",
		);
		expect(describedText(getInput(container, "Stop loss limit price"))).toBe(
			"Stop loss limit must be at or above its trigger.",
		);
		expect(getButton(container, "Confirm").disabled).toBe(true);

		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), "0.1"));
		act(() => setInputValue(getInput(container, "Take profit limit price"), "27600"));
		act(() => setInputValue(getInput(container, "Stop loss limit price"), "31100"));
		for (const label of ["Configured TP/SL amount", "Take profit limit price", "Stop loss limit price"]) {
			expect(getInput(container, label).getAttribute("aria-describedby")).toBeNull();
		}
	});

	it.each([
		["a new leg", false],
		["a replacement leg", true],
	] as const)(
		"position_tpsl_rejects_off_tick_limit_before_cancel: blocks an off-tick execution limit for %s",
		async (_label, existing) => {
			if (existing) testState.orders = [openOrder()];
			renderModal();
			const describedText = (input: HTMLInputElement) =>
				(input.getAttribute("aria-describedby") ?? "")
					.split(/\s+/)
					.filter(Boolean)
					.map((id) => document.getElementById(id)?.textContent ?? "")
					.join(" ");
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			act(() => setInputValue(getInput(container, "Stop Loss"), "31000"));
			act(() => getInput(container, "Limit execution").click());
			act(() => setInputValue(getInput(container, "Take profit limit price"), "27600.5"));
			act(() => setInputValue(getInput(container, "Stop loss limit price"), "31100.5"));

			expect(describedText(getInput(container, "Take profit limit price"))).toBe(
				"Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 27,600",
			);
			expect(describedText(getInput(container, "Stop loss limit price"))).toBe(
				"Price must be a multiple of the tick size, with at most 5 significant figures. E.g., 31,100",
			);
			const confirm = getButton(container, "Confirm");
			expect(confirm.disabled).toBe(true);
			await act(async () => confirm.click());
			expect(testState.cancelOrders).not.toHaveBeenCalled();
			expect(testState.placeOrder).not.toHaveBeenCalled();

			act(() => setInputValue(getInput(container, "Take profit limit price"), "27600"));
			act(() => setInputValue(getInput(container, "Stop loss limit price"), "31100"));
			expect(getButton(container, "Confirm").disabled).toBe(false);
			await act(async () => getButton(container, "Confirm").click());
			const placed = testState.placeOrder.mock.calls.at(-1)?.[0] as { orders: { p: string }[] } | undefined;
			expect(placed?.orders.map((order) => order.p)).toEqual(["27600", "31100"]);
		},
	);

	it("blocks zero percent without replacing or deleting existing protection", () => {
		testState.orders = [openOrder({ triggerPx: "27500" })];
		renderModal();
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Size (%)"), "0"));
		act(() => getButton(container, "Confirm").click());

		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.000");
		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).toContain("Amount must be greater than zero");
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();
	});

	it("preserves the exact quantity text and quote-PnL draft when a preview is canceled", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take profit return"), "25"));
		act(() => getButton(container, "%").click());
		act(() => setInputValue(getInput(container, "Take profit return"), "100"));
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), ".100"));
		const slider = testState.amountSliderProps;
		if (!slider) throw new Error("Expected the configured amount slider");

		act(() => slider.onPercentInteractionStart?.(slider.value));
		act(() => slider.onPercentChange(33));
		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.099");
		expect(getInput(container, "Take profit return").value).toBe("100");
		expect(getInput(container, "Take Profit").value).toBe("27591");
		act(() => testState.amountSliderProps?.onPercentCancel(slider.value));
		act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());

		expect(getInput(container, "Configured TP/SL amount").value).toBe(".100");
		expect(getInput(container, "Take profit return").value).toBe("100");
		expect(getInput(container, "Take Profit").value).toBe("27601");
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();
	});

	it.each([
		["phone", true],
		["desktop", false],
	])(
		"holds the %s form's messages for the length of an amount gesture and keeps validating underneath",
		(_, isMobile) => {
			testState.isMobile = isMobile;
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			act(() => getInput(container, "Configure amount").click());
			const message = "Amount must be greater than zero";
			const confirm = getButton(container, "Confirm");
			const amount = getInput(container, "Configured TP/SL amount");

			act(() => testState.amountSliderProps?.onPercentInteractionStart?.(100));
			act(() => testState.amountSliderProps?.onPercentChange(0));
			expect(amount.value).toBe("0.000");
			expect(confirm.disabled).toBe(true);
			expect(testState.amountSliderProps?.ariaInvalid).toBe(true);
			expect(testState.amountSliderProps?.ariaDescribedBy).toBeUndefined();
			expect(container.textContent).not.toContain(message);
			act(() => testState.amountSliderProps?.onPercentCommit(0, { reason: "drag", event: new Event("pointerup") }));
			act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());
			expect(container.textContent).toContain(message);
			expect(testState.amountSliderProps?.ariaDescribedBy).toBeDefined();

			act(() => testState.amountSliderProps?.onPercentInteractionStart?.(0));
			act(() => testState.amountSliderProps?.onPercentChange(50));
			expect(confirm.disabled).toBe(false);
			expect(container.textContent).toContain(message);
			act(() => testState.amountSliderProps?.onPercentCommit(50, { reason: "drag", event: new Event("pointerup") }));
			act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());
			expect(container.textContent).not.toContain(message);
			expect(testState.placeOrder).not.toHaveBeenCalled();
		},
	);

	it("ignores confirmation until a quantity gesture ends without greying the button", async () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => getInput(container, "Configure amount").click());
		const slider = testState.amountSliderProps;
		if (!slider) throw new Error("Expected the configured amount slider");
		const confirm = getButton(container, "Confirm");
		expect(testState.isActivationLocked?.()).toBe(false);
		await act(async () => {
			slider.onPercentInteractionStart?.(slider.value);
			confirm.click();
		});

		expect(confirm.disabled).toBe(false);
		expect(testState.isActivationLocked?.()).toBe(true);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		act(() => slider.onPercentChange(50));
		await act(async () => confirm.click());
		expect(confirm.disabled).toBe(false);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();

		act(() => testState.amountSliderProps?.onPercentCommit(25, { reason: "drag", event: new Event("pointerup") }));
		act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());
		expect(confirm.disabled).toBe(false);
		expect(testState.isActivationLocked?.()).toBe(false);
		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.075");
		await act(async () => confirm.click());
		expect(testState.placeOrder).toHaveBeenCalledExactlyOnceWith({
			orders: [expect.objectContaining({ s: "0.075" })],
			grouping: "positionTpsl",
		});
	});

	it("releases the confirmation lock when a quantity gesture ends without moving", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => getInput(container, "Configure amount").click());
		const slider = testState.amountSliderProps;
		if (!slider) throw new Error("Expected the configured amount slider");
		act(() => slider.onPercentInteractionStart?.(slider.value));
		expect(getButton(container, "Confirm").disabled).toBe(false);
		expect(testState.isActivationLocked?.()).toBe(true);
		act(() => slider.onPercentInteractionEnd?.());

		expect(getButton(container, "Confirm").disabled).toBe(false);
		expect(testState.isActivationLocked?.()).toBe(false);
		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.301");
		expect(testState.placeOrder).not.toHaveBeenCalled();
	});

	it.each(["position size", "stale snapshot", "submitting"])(
		"ignores pending percentage callbacks after %s disables editing",
		(change) => {
			renderModal();
			act(() => getInput(container, "Configure amount").click());
			act(() => setInputValue(getInput(container, "Configured TP/SL amount"), ".100"));
			const slider = testState.amountSliderProps;
			if (!slider) throw new Error("Expected the configured amount slider");
			act(() => slider.onPercentInteractionStart?.(slider.value));
			act(() => slider.onPercentChange(33));
			if (change === "position size" && testState.position) testState.position = { ...testState.position, szi: "-0.3" };
			if (change === "stale snapshot") testState.positionStale = true;
			if (change === "submitting") testState.pendingMethods.add("order");
			renderModal();
			act(() => {
				slider.onPercentChange(100);
				slider.onPercentCommit(100, { reason: "drag", event: new Event("pointerup") });
				slider.onPercentCancel(slider.value);
			});

			expect(testState.amountSliderProps?.disabled).toBe(true);
			expect(getInput(container, "Configured TP/SL amount").value).toBe("0.099");
			expect(getButton(container, "Confirm").disabled).toBe(true);
			expect(testState.placeOrder).not.toHaveBeenCalled();
			expect(testState.cancelOrders).not.toHaveBeenCalled();
		},
	);

	it("ignores a pending amount commit after a close request before the parent unmounts", () => {
		const onOpenChange = renderModal();
		act(() => getInput(container, "Configure amount").click());
		const slider = testState.amountSliderProps;
		if (!slider) throw new Error("Expected the configured amount slider");
		act(() => slider.onPercentInteractionStart?.(slider.value));
		act(() => getButton(container, "Cancel").click());
		act(() => slider.onPercentCommit(25, { reason: "drag", event: new Event("pointerup") }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(getInput(container, "Configured TP/SL amount").value).toBe("0.301");
		expect(testState.placeOrder).not.toHaveBeenCalled();
	});

	it.each(["0", "."])("blocks a stale trigger while the linked return draft is invalid: %s", (invalidValue) => {
		renderModal();

		act(() => setInputValue(getInput(container, "Take profit return"), "25"));
		expect(getButton(container, "Confirm").disabled).toBe(false);
		act(() => setInputValue(getInput(container, "Take profit return"), invalidValue));

		expect(getInput(container, "Take profit return").value).toBe(invalidValue);
		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).toContain("Enter a valid TP/SL order configuration.");
	});

	it("keeps an impossible quote-PnL draft invalid after blur instead of submitting the previous trigger", () => {
		renderModal();

		act(() => setInputValue(getInput(container, "Take profit return"), "25"));
		const unitToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(button) => button.textContent === "%",
		);
		act(() => unitToggle?.click());
		const returnInput = getInput(container, "Take profit return");
		act(() => setInputValue(returnInput, "999999"));
		act(() => returnInput.blur());

		expect(returnInput.value).toBe("999999");
		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).toContain("Enter a valid TP/SL order configuration.");
	});

	it("updates live mark and position values without replacing the user's TP draft", () => {
		renderModal();
		const tpInput = getInput(container, "Take Profit");

		act(() => {
			setInputValue(tpInput, "27500");
		});
		expect(getInput(container, "Take Profit").value).toBe("27500");

		testState.markPx = "28001.25";
		if (testState.position) testState.position = { ...testState.position, unrealizedPnl: "10.5" };
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).toContain("Mark Price$28,001");
		expect(container.textContent).toContain("+$10.50");
		expect(getInput(container, "Take Profit").value).toBe("27500");
	});

	it("blocks submission when the live TP/SL order changed after opening", () => {
		testState.orders = [openOrder()];
		renderModal();
		expect(getInput(container, "Take Profit").value).toBe("30000");

		testState.orders = [openOrder({ oid: 8, triggerPx: "29500" })];
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).toContain("Trading data changed while this dialog was open.");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	it("prefills an existing TP at the official price decimals without reading it as a change", () => {
		testState.orders = [openOrder({ triggerPx: "295.5", limitPx: "325.05", triggerCondition: "Price below 295.5" })];
		renderModal();
		expect(getInput(container, "Take Profit").value).toBe("295.50");
		expect(getButton(container, "Confirm").disabled).toBe(true);

		act(() => setInputValue(getInput(container, "Take Profit"), "295.6"));
		expect(getButton(container, "Confirm").disabled).toBe(false);
	});

	it("prefills existing trigger-limit TP and SL prices at the official decimals without reading them as a change", () => {
		const limitLeg = { sz: "0.1", origSz: "0.1" };
		testState.orders = [
			openOrder({
				...limitLeg,
				orderType: "Take Profit Limit",
				triggerPx: "295.5",
				limitPx: "296.5",
				triggerCondition: "Price below 295.5",
			}),
			openOrder({
				...limitLeg,
				oid: 8,
				orderType: "Stop Limit",
				triggerPx: "31000",
				limitPx: "31100",
				triggerCondition: "Price above 31000",
			}),
		];
		renderModal();

		expect(getInput(container, "Take Profit").value).toBe("295.50");
		expect(getInput(container, "Stop Loss").value).toBe("31000");
		expect(getInput(container, "Take profit limit price").value).toBe("296.50");
		expect(getInput(container, "Stop loss limit price").value).toBe("31100");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	it("fails closed when existing TP/SL orders use the wrong close side for the live position", () => {
		testState.orders = [openOrder({ side: "A" })];
		renderModal();

		expect(container.textContent).toContain("unsupported mixed or duplicate configuration");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	it.each([".", "0", "-1", "abc"])(
		"does not turn an invalid non-empty trigger draft into a protective-order cancellation: %s",
		(invalidValue) => {
			testState.orders = [openOrder()];
			renderModal();

			act(() => setInputValue(getInput(container, "Take Profit"), invalidValue));

			expect(getButton(container, "Confirm").disabled).toBe(true);
			expect(container.querySelector('[data-testid="tp-error"]')?.textContent).toBe(
				"Enter a valid TP/SL order configuration.",
			);
			expect(testState.cancelOrders).not.toHaveBeenCalled();
		},
	);

	it("rejects a short-position stop at or beyond the live liquidation price", () => {
		if (testState.position) testState.position = { ...testState.position, liquidationPx: "30000" };
		renderModal();

		act(() => setInputValue(getInput(container, "Stop Loss"), "31000"));

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.querySelector('[data-testid="sl-error"]')?.textContent).toBe(
			"Stop trigger must be below liquidation price",
		);
	});

	it("validates the exchange-normalized trigger instead of the unrounded draft", () => {
		testState.markPx = "100";
		testState.marketMarkPx = "100";
		if (testState.position) testState.position = { ...testState.position, entryPx: "110" };
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "99.9995"));

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.querySelector('[data-testid="tp-error"]')?.textContent).toBe(
			"Take profit trigger must be below mark",
		);
	});

	it("replaces an existing leg with cancel-then-place using the fixed partial-size trigger-limit order", async () => {
		testState.orders = [openOrder()];
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), "0.1"));
		act(() => getInput(container, "Limit execution").click());
		act(() => setInputValue(getInput(container, "Take profit limit price"), "27600"));

		const confirm = getButton(container, "Confirm");
		expect(confirm.disabled).toBe(false);
		await act(async () => confirm.click());

		expect(testState.frontendOpenOrders, container.textContent ?? undefined).toHaveBeenCalledWith({
			user: positionRef.owner,
			dex: positionRef.dex,
		});
		expect(testState.clearinghouseState).toHaveBeenCalledWith({ user: positionRef.owner, dex: positionRef.dex });
		expect(testState.cancelOrders).toHaveBeenCalledWith({
			cancels: [{ a: positionRef.assetId, o: 7 }],
		});
		expect(testState.placeOrder).toHaveBeenCalledWith({
			grouping: "positionTpsl",
			orders: [
				{
					a: positionRef.assetId,
					b: true,
					p: "27600",
					r: true,
					s: "0.1",
					t: { trigger: { isMarket: false, tpsl: "tp", triggerPx: "27500" } },
				},
			],
		});
		expect(testState.cancelOrders.mock.invocationCallOrder[0]).toBeLessThan(
			testState.placeOrder.mock.invocationCallOrder[0],
		);
	});

	it("fails closed when the lock-time REST snapshot reports a stale TP/SL oid", async () => {
		testState.orders = [openOrder()];
		testState.frontendOpenOrders.mockResolvedValueOnce([openOrder({ oid: 8 })]);
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).not.toHaveBeenCalled();
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("failed", "Trading data changed while this dialog was open.");
	});

	it("fails closed when the lock-time REST position size differs from the confirmed dialog size", async () => {
		testState.orders = [openOrder()];
		testState.clearinghouseState.mockResolvedValueOnce({
			assetPositions: [
				{
					type: "oneWay",
					position: { ...testState.position, szi: "-0.2" },
				},
			],
		});
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).not.toHaveBeenCalled();
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("failed", "Trading data changed while this dialog was open.");
	});

	it("fails closed when the live position size changes while the dialog remains open", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		if (testState.position) testState.position = { ...testState.position, szi: "-0.2" };

		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).toContain("Trading data changed while this dialog was open.");
		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(testState.frontendOpenOrders).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();
		expect(testState.placeOrder).not.toHaveBeenCalled();
	});

	it("rejects a competing tab before reading or mutating the same asset", async () => {
		testState.orders = [openOrder()];
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		const lockName = getOrderAssetLockName({ env: positionRef.env, owner: positionRef.owner }, positionRef.assetId);

		await window.navigator.locks.request(lockName, { mode: "exclusive" }, async () => {
			await act(async () => getButton(container, "Confirm").click());
		});

		expect(testState.frontendOpenOrders).not.toHaveBeenCalled();
		expect(testState.cancelOrders).not.toHaveBeenCalled();
		expectDismissedWith("failed", "Another order for this market is still being confirmed.");
	});

	it("names a running TWAP as the reason the TP/SL is not changed", async () => {
		await runWithOrderAssetLocks(
			{ env: positionRef.env, owner: positionRef.owner, assetIds: [positionRef.assetId] },
			async (lease) =>
				reserveOrderAssets(lease, {
					submissionId: getActiveTwapReservationId(9),
					intentKey: "running-twap",
					exclusiveAssetLock: false,
					isRiskReducing: false,
					createdAt: Date.now(),
				}),
		);
		testState.orders = [openOrder()];
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));

		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).not.toHaveBeenCalled();
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("failed", "A TWAP is active for one of these markets.");
	});

	it("does not place a replacement and blocks retries when the cancel response is lost", async () => {
		testState.orders = [openOrder()];
		testState.cancelOrders.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out" }));
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("unconfirmed", "Review this position's TP/SL before retrying.");

		act(() => {
			root.render(modalElement(positionRef, vi.fn(), "tpsl-2"));
		});
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(lastQueueMessage()).toEqual("Another order for this market is still being confirmed.");
	});

	it.each([
		[
			"the account changes",
			() => {
				testState.clientKey = "0x2222222222222222222222222222222222222222";
				testState.walletAddress = "0x2222222222222222222222222222222222222222";
			},
			"Trading data changed while this dialog was open.",
		],
		[
			"the position closes",
			() => {
				testState.position = null;
			},
			"No active positions.",
		],
	])("keeps a confirmed TP/SL hidden and mounted until it settles when %s", async (_label, change, statusText) => {
		testState.orders = [openOrder()];
		let resolveCancel: (value: unknown) => void = () => {};
		testState.cancelOrders.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveCancel = resolve;
				}),
		);
		const onOpenChange = renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());
		expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();

		change();
		act(() => {
			root.render(modalElement({ ...positionRef }, onOpenChange));
		});
		expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();
		expect(container.textContent).not.toContain(statusText);
		expect(onOpenChange).not.toHaveBeenCalled();

		await act(async () => {
			resolveCancel({ status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } });
		});

		expect(testState.placeOrder).not.toHaveBeenCalled();
		expect(lastQueueItem()?.status).not.toBe("pending");
		expect(onOpenChange).toHaveBeenCalledTimes(1);
		expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();
	});

	it("reports a confirmed TP/SL start once and ends the session once when nothing changes", async () => {
		const onSessionSubmit = vi.fn();
		const onSessionEnd = vi.fn();
		act(() => {
			root.render(
				createElement(PositionTpSlModal, {
					session: { sessionId: "tpsl-1", position: { ...positionRef } },
					onSessionEnd,
					onSessionSubmit,
				}),
			);
		});
		const input = getInput(container, "Take Profit");
		act(() => setInputValue(input, "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(onSessionSubmit).toHaveBeenCalledTimes(1);
		expect(onSessionSubmit).toHaveBeenCalledWith("tpsl-1");
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(onSessionEnd).toHaveBeenCalledTimes(1);
		expect(onSessionEnd).toHaveBeenCalledWith("tpsl-1");
	});

	it("does not place replacements after a partial cancel response", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		testState.cancelOrders.mockRejectedValueOnce(
			new ApiRequestError({
				status: "ok",
				response: { type: "cancel", data: { statuses: ["success", { error: "second leg rejected" }] } },
			}),
		);
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), "32000"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("unconfirmed", "Review this position's TP/SL before retrying.");
	});

	it("treats a single cancel error as a definitive whole-batch rejection and permits a safe retry", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		testState.cancelOrders.mockRejectedValueOnce(
			new ApiRequestError(
				{
					status: "ok",
					response: { type: "cancel", data: { statuses: [{ error: "batch rejected" }] } },
				},
				"cancel 0: batch rejected",
			),
		);
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), "32000"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("failed", "batch rejected");

		act(() => {
			root.render(modalElement(positionRef, vi.fn(), "tpsl-2"));
		});
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), "32000"));
		await act(async () => getButton(container, "Confirm").click());
		await vi.waitFor(() => expect(testState.placeOrder).toHaveBeenCalledTimes(1));
		expect(testState.cancelOrders).toHaveBeenCalledTimes(2);
	});

	it("reports each rejected cancel leg in the active language", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		const rejection = "Order was never placed, already canceled, or filled.";
		testState.cancelOrders.mockResolvedValueOnce({
			status: "ok",
			response: { type: "cancel", data: { statuses: [{ error: rejection }, { error: "A new cancel rule" }] } },
		});
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), "32000"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith(
			"failed",
			"Order 1: The order was never placed, was already canceled, or has filled.; Order 2: A new cancel rule",
		);
	});

	it.each([{}, { status: "ok", response: { type: "cancel", data: { statuses: ["unexpected"] } } }])(
		"does not place a replacement after a malformed cancel response",
		async (cancelResponse) => {
			testState.orders = [openOrder()];
			testState.cancelOrders.mockResolvedValueOnce(cancelResponse);
			renderModal();

			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			await act(async () => getButton(container, "Confirm").click());

			expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
			expect(testState.placeOrder).not.toHaveBeenCalled();
			expectDismissedWith("unconfirmed", "Review this position's TP/SL before retrying.");
		},
	);

	it("passes the active workflow lease into tracked placement", async () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));

		await act(async () => getButton(container, "Confirm").click());

		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(testState.trackedOrderOptions).toHaveLength(1);
		expect(testState.trackedOrderOptions[0]).toEqual(
			expect.objectContaining({
				assetLockLease: expect.objectContaining({ assetIds: [positionRef.assetId] }),
				exclusiveAssetLock: true,
			}),
		);
	});

	it("blocks a configured TP/SL amount larger than the live position", () => {
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => getInput(container, "Configure amount").click());
		act(() => setInputValue(getInput(container, "Configured TP/SL amount"), "0.302"));

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).toContain("no more than the current position");
		expect(testState.placeOrder).not.toHaveBeenCalled();
	});

	it.each(["owner", "environment"] as const)("binds the open TP/SL session to its original %s", (identityPart) => {
		renderModal();
		const executionGuard = testState.executionGuards.order;
		expect(executionGuard).toBeTypeOf("function");

		if (identityPart === "owner") {
			testState.clientKey = "0x2222222222222222222222222222222222222222";
			testState.walletAddress = "0x2222222222222222222222222222222222222222";
		} else {
			testState.env = "Testnet";
		}
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).toContain("Trading data changed while this dialog was open.");
		expect(container.querySelector("button[disabled]")?.textContent).not.toBe("Confirm");
		expect(() =>
			executionGuard?.({
				grouping: "positionTpsl",
				orders: [{ a: positionRef.assetId }],
			}),
		).toThrow("Trading data changed while this dialog was open.");
	});

	it.each(["position", "open orders"] as const)(
		"fails closed when the %s snapshot becomes stale before TP/SL execution",
		(snapshot) => {
			renderModal();
			if (snapshot === "position") {
				testState.positionStale = true;
			} else {
				testState.openOrdersStatus = "subscribing";
			}
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getButton(container, "Confirm").disabled).toBe(true);
			expect(container.textContent).not.toContain(
				snapshot === "position" ? "Live position data is stale." : "Loading...",
			);
			expect(() =>
				testState.executionGuards.order?.({
					grouping: "positionTpsl",
					orders: [{ a: positionRef.assetId }],
				}),
			).toThrow("Trading data changed while this dialog was open.");
		},
	);

	it.each(["mark", "open orders"] as const)("fails closed when the active %s subscription is stale", (snapshot) => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		if (snapshot === "mark") testState.markStale = true;
		else testState.openOrdersStale = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).not.toContain("Loading...");
		expect(() =>
			testState.executionGuards.order?.({
				grouping: "positionTpsl",
				orders: [
					{
						a: positionRef.assetId,
						b: true,
						p: "30250",
						r: true,
						s: "0",
						t: { trigger: { isMarket: true, tpsl: "tp", triggerPx: "27500" } },
					},
				],
			}),
		).toThrow("Trading data changed while this dialog was open.");
	});

	it("stays busy from the subscription's acknowledgement until its first open-orders snapshot", () => {
		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "subscribing";
		renderModal();
		const pendingBusy = () => container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy");
		expect(pendingBusy()).toBe("true");

		testState.openOrdersStatus = "active";
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
		expect(pendingBusy()).toBe("true");

		testState.hasOpenOrdersSnapshot = true;
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(container.querySelector('[data-slot="data-pending"]')).toBeNull();
		expect(getInput(container, "Take Profit").value).toBe("");
	});

	it.each(["failed", "stale"] as const)(
		"marks the pending status busy while the orders stream resubscribes over a %s positions snapshot",
		(state) => {
			testState.position = null;
			if (state === "failed") testState.positionError = true;
			else testState.positionStale = true;
			testState.openOrdersStatus = "subscribing";
			renderModal();
			const pendingBusy = () => container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy");
			expect(pendingBusy()).toBe("true");

			testState.openOrdersStatus = "active";
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
			expect(pendingBusy()).toBe("false");
		},
	);

	it.each(["position snapshot", "wallet session"] as const)(
		"marks the pending status busy while the %s is awaited although the orders stream failed",
		(awaited) => {
			const position = testState.position;
			testState.openOrdersStatus = "error";
			if (awaited === "position snapshot") {
				testState.positionLoading = true;
				testState.position = null;
			} else testState.isResolving = true;
			renderModal();
			const pendingBusy = () => container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy");
			expect(pendingBusy()).toBe("true");

			testState.positionLoading = false;
			testState.position = position;
			testState.isResolving = false;
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
			expect(pendingBusy()).toBe("false");
		},
	);

	it.each(["stale", "errored"] as const)(
		"waits for a current open-orders snapshot before seeding the draft from a %s one",
		(state) => {
			testState.orders = [openOrder()];
			if (state === "stale") testState.openOrdersStale = true;
			else testState.openOrdersStatus = "error";
			renderModal();

			expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
			const pending = container.querySelector('[data-slot="data-pending"]');
			expect(pending).not.toBeNull();
			expect(pending?.getAttribute("aria-busy")).toBe(state === "stale" ? "true" : "false");
			expect(container.textContent).not.toContain("Trading data changed while this dialog was open.");

			testState.openOrdersStale = false;
			testState.openOrdersStatus = "active";
			testState.orders = [];
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getInput(container, "Take Profit").value).toBe("");
			expect(container.textContent).not.toContain("Trading data changed while this dialog was open.");
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			expect(getButton(container, "Confirm").disabled).toBe(false);
		},
	);

	it.each(["stale", "errored"] as const)(
		"holds the shown form while the open-orders snapshot is %s and reports a real change once current",
		(state) => {
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			const input = getInput(container, "Take Profit");

			if (state === "stale") testState.openOrdersStale = true;
			else testState.openOrdersStatus = "error";
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getInput(container, "Take Profit")).toBe(input);
			expect(input.value).toBe("27500");
			expect(getButton(container, "Confirm").disabled).toBe(true);
			expect(container.textContent).not.toContain("Trading data changed while this dialog was open.");

			testState.openOrdersStale = false;
			testState.openOrdersStatus = "active";
			testState.orders = [openOrder()];
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getInput(container, "Take Profit")).toBe(input);
			expect(input.value).toBe("27500");
			expect(container.textContent).toContain("Trading data changed while this dialog was open.");
			expect(getButton(container, "Confirm").disabled).toBe(true);
		},
	);

	it("keeps the closing form as it was when the orders stream reports its disabled state", () => {
		testState.keepClosedDialogMounted = true;
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		const input = getInput(container, "Take Profit");
		expect(getInfoRowValue(container, "Entry Price")).toBe("$28,601");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-$1.11(-0.4%)");

		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "idle";
		testState.openOrdersStale = false;
		for (let render = 0; render < 2; render += 1) {
			act(() => {
				root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
			});

			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(getInfoRowValue(container, "Entry Price")).toBe("$28,601");
			expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-$1.11(-0.4%)");
			expect(getInput(container, "Take Profit")).toBe(input);
			expect(input.value).toBe("27500");
			expect(container.querySelector('[data-slot="data-pending"]')).toBeNull();
			expect(container.textContent).not.toContain("Trading data changed while this dialog was open.");
			expect(getButton(container, "Confirm").disabled).toBe(true);
		}
	});

	it("keeps the position values of a form that closes on Confirm while its request runs", async () => {
		vi.useFakeTimers();
		try {
			testState.keepClosedDialogMounted = true;
			let settleOrder: () => void = () => {};
			let orderSettled = false;
			testState.placeOrder.mockImplementationOnce(
				(params: { orders?: unknown[] }) =>
					new Promise((resolve) => {
						settleOrder = () => {
							orderSettled = true;
							resolve({
								status: "ok",
								response: {
									type: "order",
									data: { statuses: (params.orders ?? []).map((_, index) => ({ resting: { oid: 100 + index } })) },
								},
							});
						};
					}),
			);
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			const labels = ["Entry Price", "Liquidation Price", "Unrealized P&L"];
			const shown = labels.map((label) => getInfoRowValue(container, label));
			expect(shown[0]).toBe("$28,601");
			expect(shown[2]).toBe("-$1.11(-0.4%)");

			await act(async () => getButton(container, "Confirm").click());

			expect(testState.placeOrder).toHaveBeenCalledTimes(1);
			expect(orderSettled).toBe(false);
			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(labels.map((label) => getInfoRowValue(container, label))).toEqual(shown);

			act(() => {
				root.render(modalElement(positionRef));
			});
			expect(orderSettled).toBe(false);
			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(labels.map((label) => getInfoRowValue(container, label))).toEqual(shown);

			await act(async () => settleOrder());
			testState.hasOpenOrdersSnapshot = false;
			testState.openOrdersStatus = "idle";
			act(() => {
				root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
			});
			expect(orderSettled).toBe(true);
			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(labels.map((label) => getInfoRowValue(container, label))).toEqual(shown);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps the placeholders of a form that closes while the wallet session resolves", () => {
		testState.keepClosedDialogMounted = true;
		renderModal();
		expect(getInfoRowValue(container, "Entry Price")).toBe("$28,601");

		testState.isResolving = true;
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(getInfoRowValue(container, "Entry Price")).toBe("-");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-");

		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "idle";
		act(() => {
			root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
		});

		expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
		expect(getInfoRowValue(container, "Entry Price")).toBe("-");
		expect(getInfoRowValue(container, "Liquidation Price")).toBe("-");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-");
	});

	it("keeps the closing status message when the orders stream reports its disabled state", () => {
		testState.keepClosedDialogMounted = true;
		renderModal();
		testState.position = null;
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(container.textContent).toContain("No active positions.");

		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "idle";
		testState.openOrdersStale = false;
		for (let render = 0; render < 2; render += 1) {
			act(() => {
				root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
			});

			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(container.textContent).toContain("No active positions.");
			expect(container.querySelector('[data-slot="data-pending"]')).toBeNull();
		}
	});

	it("keeps a closing pending status that was not busy when the orders stream reports its disabled state", () => {
		testState.keepClosedDialogMounted = true;
		testState.openOrdersStatus = "error";
		renderModal();
		const pendingBusy = () => container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy");
		expect(pendingBusy()).toBe("false");

		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "idle";
		for (let render = 0; render < 2; render += 1) {
			act(() => {
				root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
			});

			expect(container.querySelector('[data-testid="position-risk-dialog"][data-open="false"]')).not.toBeNull();
			expect(pendingBusy()).toBe("false");
		}
	});

	it("lets a shown status follow live data when the open-orders snapshot goes stale", () => {
		renderModal();
		testState.position = null;
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(container.textContent).toContain("No active positions.");

		testState.openOrdersStale = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).not.toContain("No active positions.");
		expect(container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy")).toBe("true");
		expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
	});

	it("does not bring back the form of a closed position while the wallet session resolves", () => {
		renderModal();
		testState.position = null;
		act(() => {
			root.render(modalElement(positionRef));
		});
		expect(container.textContent).toContain("No active positions.");

		testState.isResolving = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
		expect(container.textContent).not.toContain("No active positions.");
		expect(container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy")).toBe("true");
	});

	it("shows the status for another account when the switch also drops the open-orders snapshot", () => {
		renderModal();
		expect(getInput(container, "Take Profit").value).toBe("");

		testState.clientKey = "0x2222222222222222222222222222222222222222";
		testState.walletAddress = "0x2222222222222222222222222222222222222222";
		testState.hasOpenOrdersSnapshot = false;
		testState.openOrdersStatus = "idle";
		testState.openOrdersStale = false;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(container.textContent).toContain("Trading data changed while this dialog was open.");
		expect(container.querySelector('input[aria-label="Take Profit"]')).toBeNull();
	});

	it.each(["failed", "stale"] as const)(
		"holds the shown form when a %s positions snapshot has no current position",
		(state) => {
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			const input = getInput(container, "Take Profit");

			testState.position = null;
			if (state === "failed") testState.positionError = true;
			else testState.positionStale = true;
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getInput(container, "Take Profit")).toBe(input);
			expect(input.value).toBe("27500");
			expect(container.textContent).not.toContain("No active positions.");
			expect(getButton(container, "Confirm").disabled).toBe(true);
		},
	);

	it("fails closed when the exact mark receipt expires before the watchdog marks it stale", () => {
		testState.markReceivedAt = Date.now() - 10_001;
		renderModal();

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(() =>
			testState.executionGuards.order?.({
				grouping: "positionTpsl",
				orders: [
					{
						a: positionRef.assetId,
						b: true,
						p: "30250",
						r: true,
						s: "0",
						t: { trigger: { isMarket: true, tpsl: "tp", triggerPx: "27500" } },
					},
				],
			}),
		).toThrow("Trading data changed while this dialog was open.");
	});

	it.each([
		["asset", { marketAssetId: positionRef.assetId + 1 }],
		["size precision", { marketSzDecimals: positionRef.szDecimals + 1 }],
		["dex", { marketDex: "other" }],
	] as const)("fails closed when live market %s no longer matches the captured position", (_label, change) => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		Object.assign(testState, change);
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(getButton(container, "Confirm").disabled).toBe(true);
		expect(container.textContent).toContain("Trading data changed while this dialog was open.");
	});

	it("revalidates a partial order size against the live position at the SDK boundary", () => {
		renderModal();
		const executionGuard = testState.executionGuards.order;
		if (testState.position) testState.position = { ...testState.position, szi: "-0.05" };
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(() =>
			executionGuard?.({
				grouping: "positionTpsl",
				orders: [
					{
						a: positionRef.assetId,
						b: true,
						p: "27600",
						r: true,
						s: "0.1",
						t: { trigger: { isMarket: false, tpsl: "tp", triggerPx: "27500" } },
					},
				],
			}),
		).toThrow("Trading data changed while this dialog was open.");
	});

	it("revalidates the normalized trigger against the latest mark at the SDK boundary", () => {
		testState.markPx = "100";
		testState.marketMarkPx = "100";
		renderModal();
		const executionGuard = testState.executionGuards.order;

		testState.markPx = "85";
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(() =>
			executionGuard?.({
				grouping: "positionTpsl",
				orders: [
					{
						a: positionRef.assetId,
						b: true,
						p: "99",
						r: true,
						s: "0",
						t: { trigger: { isMarket: true, tpsl: "tp", triggerPx: "90" } },
					},
				],
			}),
		).toThrow("Trading data changed while this dialog was open.");
	});

	it("allows a cancel-only update when no mark price is available", async () => {
		testState.markPx = undefined;
		testState.marketMarkPx = undefined;
		testState.orders = [openOrder()];
		renderModal();

		const tpInput = getInput(container, "Take Profit");
		act(() => {
			setInputValue(tpInput, "");
		});

		const confirm = getButton(container, "Confirm");
		expect(confirm.disabled).toBe(false);
		await act(async () => confirm.click());
		expect(testState.cancelOrders).toHaveBeenCalledWith({ cancels: [{ a: positionRef.assetId, o: 7 }] });
		expect(testState.placeOrder).not.toHaveBeenCalled();
	});

	it.each([
		{
			leg: "take profit",
			field: "Take Profit",
			existing: openOrder(),
			trigger: "27500",
			crossedMark: "27000",
		},
		{
			leg: "stop loss",
			field: "Stop Loss",
			existing: openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
			trigger: "30000",
			crossedMark: "30500",
		},
	])(
		"keeps the existing $leg when the mark crosses the new trigger before the cancel is sent",
		async ({ field, existing, trigger, crossedMark }) => {
			testState.orders = [existing];
			testState.frontendOpenOrders.mockImplementation(async () => {
				testState.markPx = crossedMark;
				act(() => root.render(modalElement({ ...positionRef })));
				return testState.orders;
			});
			renderModal();
			act(() => setInputValue(getInput(container, field), trigger));

			await act(async () => getButton(container, "Confirm").click());

			expect(testState.frontendOpenOrders).toHaveBeenCalled();
			expect(testState.cancelOrders).not.toHaveBeenCalled();
			expect(testState.placeOrder).not.toHaveBeenCalled();
			expectDismissedWith("failed", "Trading data changed while this dialog was open.");
			expect(lastQueueItem()?.message).toBeUndefined();
		},
	);

	it("continues a cancel-then-create workflow only after strict cancel success", async () => {
		testState.orders = [
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		const onOpenChange = renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), ""));

		const confirm = getButton(container, "Confirm");
		expect(confirm.disabled, container.textContent ?? undefined).toBe(false);
		await act(async () => confirm.click());

		expect(testState.cancelOrders).toHaveBeenCalledWith({ cancels: [{ a: positionRef.assetId, o: 8 }] });
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(testState.cancelOrders.mock.invocationCallOrder[0]).toBeLessThan(
			testState.placeOrder.mock.invocationCallOrder[0],
		);
		await vi.waitFor(() => expect(onOpenChange, container.textContent ?? undefined).toHaveBeenCalledWith(false));
	});

	it.each([
		{ change: "replaces an existing TP", existing: true },
		{ change: "adds a first TP", existing: false },
	])("records before the placement whether the old TP/SL is gone when it $change", async ({ existing }) => {
		testState.orders = existing ? [openOrder()] : [];
		const recorded: unknown[] = [];
		const readRecord = () => recorded.push(lastQueueItem()?.existingTpSlCancelled);
		const { cancelOrders, placeOrder } = testState;
		const confirmCancel = cancelOrders.getMockImplementation();
		const confirmPlacement = placeOrder.getMockImplementation();
		cancelOrders.mockImplementation((params: unknown) => {
			readRecord();
			return confirmCancel?.(params);
		});
		placeOrder.mockImplementation((params: { orders?: unknown[] }) => {
			readRecord();
			return confirmPlacement?.(params);
		});
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(placeOrder).toHaveBeenCalledOnce();
		expect(recorded).toEqual(existing ? [undefined, true] : [undefined]);
		expect(lastQueueItem()?.status).toBe("success");
	});

	it("blocks retries when replacement placement fails after a confirmed cancel", async () => {
		testState.orders = [
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		testState.placeOrder.mockRejectedValueOnce(new Error("place failed"));
		const onOpenChange = renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), ""));

		const confirm = getButton(container, "Confirm");
		expect(confirm.disabled, container.textContent ?? undefined).toBe(false);
		await act(async () => confirm.click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expectDismissedWith("unconfirmed", "Review this position's TP/SL before retrying.");

		act(() => {
			root.render(modalElement(positionRef, vi.fn(), "tpsl-2"));
		});
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());
		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(lastQueueMessage()).toEqual("Another order for this market is still being confirmed.");
	});

	it("reports a replacement the exchange refused after the cancel as a known failure and keeps the market usable", async () => {
		testState.orders = [openOrder()];
		testState.placeOrder.mockRejectedValueOnce(
			new ApiRequestError(
				{
					status: "ok",
					response: { type: "order", data: { statuses: [{ error: "Order price cannot be more than 95% away" }] } },
				},
				"order 0: Order price cannot be more than 95% away",
			),
		);
		const onOpenChange = renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expectDismissedWith("failed", "Order price cannot be more than 95% away");
		expect(lastQueueItem()?.message && i18n._(lastQueueItem()?.message as MessageDescriptor)).toBe(
			"The existing TP/SL was cancelled, but the new TP/SL was not placed.",
		);

		act(() => {
			root.render(modalElement(positionRef, vi.fn(), "tpsl-2"));
		});
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());
		await vi.waitFor(() => expect(testState.placeOrder).toHaveBeenCalledTimes(2));
		expect(lastQueueItem()?.status).toBe("success");
	});

	describe("when a request would be sent long after the click", () => {
		const NOT_SENT = "The checks before this request took too long. Nothing was signed or sent. Try again.";
		const REPLACEMENT_NOT_PLACED = "The existing TP/SL was cancelled, but the new TP/SL was not placed.";

		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function resolveAfter<T>(ms: number, value: () => T) {
			return () => new Promise<T>((resolve) => setTimeout(() => resolve(value()), ms));
		}

		async function advance(ms: number) {
			await act(async () => {
				await vi.advanceTimersByTimeAsync(ms);
			});
		}

		function readClocks() {
			return { wall: Date.now(), monotonic: performance.now() };
		}

		function elapsedSince(clickedAt: ReturnType<typeof readClocks>) {
			return { wall: Date.now() - clickedAt.wall, monotonic: performance.now() - clickedAt.monotonic };
		}

		// The mark stream keeps delivering while the workflow waits, so only the age of the click can stop it.
		function deliverFreshMark(onOpenChange: (open: boolean) => void) {
			testState.markReceivedAt = Date.now();
			act(() => {
				root.render(modalElement({ ...positionRef }, onOpenChange));
			});
		}

		async function confirmTakeProfit() {
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			const clickedAt = readClocks();
			await act(async () => getButton(container, "Confirm").click());
			return clickedAt;
		}

		async function retryInNewSession() {
			testState.markReceivedAt = Date.now();
			act(() => {
				root.render(modalElement(positionRef, vi.fn(), "tpsl-2"));
			});
			await confirmTakeProfit();
			await advance(0);
		}

		it.each([
			{ change: "replacing an existing TP", orders: [openOrder()], retryCancels: 1 },
			{ change: "adding a first TP", orders: [], retryCancels: 0 },
		])(
			"sends nothing when the lock-time snapshot arrives 16 seconds after the click, $change",
			async ({ orders, retryCancels }) => {
				testState.orders = orders;
				testState.frontendOpenOrders.mockImplementationOnce(resolveAfter(16_000, () => testState.orders));
				const onOpenChange = renderModal();

				const clickedAt = await confirmTakeProfit();
				await advance(12_000);
				deliverFreshMark(onOpenChange);
				expect(onOpenChange).not.toHaveBeenCalled();
				await advance(4_000);

				expect(elapsedSince(clickedAt).wall).toBeGreaterThanOrEqual(16_000);
				expect(elapsedSince(clickedAt).monotonic).toBeGreaterThanOrEqual(16_000);
				expect(testState.frontendOpenOrders).toHaveBeenCalledOnce();
				expect(testState.cancelOrders).not.toHaveBeenCalled();
				expect(testState.placeOrder).not.toHaveBeenCalled();
				expect(testState.trackedOrderOptions).toHaveLength(0);
				expect(onOpenChange).toHaveBeenCalledWith(false);
				expectDismissedWith("failed", NOT_SENT);
				expect(lastQueueItem()?.message).toBeUndefined();

				await retryInNewSession();
				expect(testState.cancelOrders).toHaveBeenCalledTimes(retryCancels);
				expect(testState.placeOrder).toHaveBeenCalledOnce();
				expect(lastQueueItem()?.status).toBe("success");
			},
		);

		it("still places the replacement when the cancel itself completes 16 seconds after the click", async () => {
			testState.orders = [openOrder()];
			testState.cancelOrders.mockImplementationOnce(
				resolveAfter(16_000, () => ({
					status: "ok",
					response: { type: "cancel", data: { statuses: ["success"] } },
				})),
			);
			const onOpenChange = renderModal();

			const clickedAt = await confirmTakeProfit();
			expect(testState.cancelOrders).toHaveBeenCalledExactlyOnceWith({ cancels: [{ a: positionRef.assetId, o: 7 }] });
			await advance(12_000);
			deliverFreshMark(onOpenChange);
			expect(onOpenChange).not.toHaveBeenCalled();
			await advance(4_000);

			expect(elapsedSince(clickedAt).wall).toBeGreaterThanOrEqual(16_000);
			expect(elapsedSince(clickedAt).monotonic).toBeGreaterThanOrEqual(16_000);
			expect(testState.cancelOrders).toHaveBeenCalledOnce();
			expect(testState.placeOrder).toHaveBeenCalledOnce();
			expect(onOpenChange).toHaveBeenCalledWith(false);
			expect(lastQueueItem()?.status).toBe("success");
		});

		it("reports the cancelled TP/SL when the exchange scheduler refuses the replacement as too old", async () => {
			testState.orders = [openOrder()];
			testState.placeOrder.mockRejectedValueOnce(new ExchangeActionDeadlineError());
			const onOpenChange = renderModal();

			await confirmTakeProfit();
			await advance(0);

			expect(testState.cancelOrders).toHaveBeenCalledExactlyOnceWith({ cancels: [{ a: positionRef.assetId, o: 7 }] });
			expect(testState.placeOrder).toHaveBeenCalledOnce();
			expect(onOpenChange).toHaveBeenCalledWith(false);
			expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();
			expect(lastQueueItem()?.status).toBe("failed");
			expect(i18n._(lastQueueItem()?.message as MessageDescriptor)).toBe(REPLACEMENT_NOT_PLACED);
			expect(lastQueueItem()?.error).toBeUndefined();
			expect(lastQueueMessage()).toBe("");

			testState.orders = [];
			await retryInNewSession();
			expect(testState.cancelOrders).toHaveBeenCalledOnce();
			expect(testState.placeOrder).toHaveBeenCalledTimes(2);
			expect(lastQueueItem()?.status).toBe("success");
		});

		it("says nothing was sent when the exchange scheduler refuses a first TP as too old", async () => {
			testState.placeOrder.mockRejectedValueOnce(new ExchangeActionDeadlineError());
			const onOpenChange = renderModal();

			await confirmTakeProfit();
			await advance(0);

			expect(testState.cancelOrders).not.toHaveBeenCalled();
			expect(testState.placeOrder).toHaveBeenCalledOnce();
			expect(onOpenChange).toHaveBeenCalledWith(false);
			expectDismissedWith("failed", NOT_SENT);
			expect(lastQueueItem()?.message).toBeUndefined();

			await retryInNewSession();
			expect(testState.placeOrder).toHaveBeenCalledTimes(2);
			expect(lastQueueItem()?.status).toBe("success");
		});

		it("still cancels and places once when the lock-time snapshot arrives 14 seconds after the click", async () => {
			testState.orders = [openOrder()];
			testState.frontendOpenOrders.mockImplementationOnce(resolveAfter(14_000, () => testState.orders));
			const onOpenChange = renderModal();

			const clickedAt = await confirmTakeProfit();
			await advance(12_000);
			deliverFreshMark(onOpenChange);
			expect(testState.cancelOrders).not.toHaveBeenCalled();
			await advance(2_000);

			expect(elapsedSince(clickedAt).wall).toBeGreaterThanOrEqual(14_000);
			expect(elapsedSince(clickedAt).monotonic).toBeGreaterThanOrEqual(14_000);
			expect(elapsedSince(clickedAt).wall).toBeLessThan(15_000);
			expect(elapsedSince(clickedAt).monotonic).toBeLessThan(15_000);
			expect(testState.cancelOrders).toHaveBeenCalledExactlyOnceWith({ cancels: [{ a: positionRef.assetId, o: 7 }] });
			expect(testState.placeOrder).toHaveBeenCalledExactlyOnceWith({
				grouping: "positionTpsl",
				orders: [expect.objectContaining({ a: positionRef.assetId, r: true })],
			});
			expect(testState.cancelOrders.mock.invocationCallOrder[0]).toBeLessThan(
				testState.placeOrder.mock.invocationCallOrder[0],
			);
			expect(onOpenChange).toHaveBeenCalledWith(false);
			expect(lastQueueItem()?.status).toBe("success");
			expect(lastQueueItem()?.error).toBeUndefined();
		});
	});

	it("replaces an existing position TP without the unsafe batch-modify flag", async () => {
		testState.orders = [openOrder()];
		renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledWith({
			cancels: [{ a: positionRef.assetId, o: 7 }],
		});
		expect(testState.placeOrder).toHaveBeenCalledWith({
			grouping: "positionTpsl",
			orders: [
				{
					a: positionRef.assetId,
					b: true,
					p: "30250",
					r: true,
					s: "0",
					t: { trigger: { isMarket: true, tpsl: "tp", triggerPx: "27500" } },
				},
			],
		});
		expect(testState.cancelOrders.mock.invocationCallOrder[0]).toBeLessThan(
			testState.placeOrder.mock.invocationCallOrder[0],
		);
	});

	it("locks the whole workflow synchronously against duplicate confirmation and dismissal", async () => {
		testState.orders = [openOrder()];
		let resolveCancel: ((value: unknown) => void) | undefined;
		testState.cancelOrders.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveCancel = resolve;
				}),
		);
		const onOpenChange = renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		const confirm = getButton(container, "Confirm");

		act(() => {
			confirm.click();
			confirm.click();
			container.querySelector<HTMLButtonElement>('[aria-label="Request adaptive dismiss"]')?.click();
		});

		await vi.waitFor(() => expect(testState.cancelOrders).toHaveBeenCalledTimes(1));
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(addQueueItemSpy).toHaveBeenCalledOnce();
		expect(lastQueueItem()).toMatchObject({ status: "pending", owner: positionRef.owner, env: positionRef.env });
		expect(container.querySelector('[data-testid="position-risk-dialog"]')).toBeNull();
		expect(container.textContent).not.toContain("Submitting");
		await act(async () => {
			resolveCancel?.({ status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } });
			await Promise.resolve();
		});
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => expect(onOpenChange, container.textContent ?? undefined).toHaveBeenCalledWith(false));
	});

	it("keeps placement feedback associated with its task after the dialog unmounts", async () => {
		let resolvePlacement: ((value: unknown) => void) | undefined;
		testState.placeOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolvePlacement = resolve;
				}),
		);
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => getButton(container, "Confirm").click());
		await vi.waitFor(() => expect(testState.placeOrder).toHaveBeenCalledOnce());
		const queueId = lastQueueItem()?.id;
		expect(testState.trackedOrderOptions[0]).toMatchObject({ queueId });
		expect(lastQueueItem()).toMatchObject({ status: "pending", owner: positionRef.owner, env: positionRef.env });
		act(() => root.render(null));
		await act(async () => {
			resolvePlacement?.({
				status: "ok",
				response: { type: "order", data: { statuses: [{ resting: { oid: 100 } }] } },
			});
		});
		expect(queueStore.getOrderQueueItem(queueId)).toMatchObject({ status: "success", owner: positionRef.owner });
	});

	it("reports a failed placement after a successful cancellation and ends the session", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		testState.placeOrder.mockRejectedValueOnce(new Error("place failed"));
		const onOpenChange = renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), ""));
		await act(async () => getButton(container, "Confirm").click());

		expect(testState.cancelOrders).toHaveBeenCalledTimes(1);
		expect(testState.placeOrder).toHaveBeenCalledTimes(1);
		expect(testState.cancelOrders.mock.invocationCallOrder[0]).toBeLessThan(
			testState.placeOrder.mock.invocationCallOrder[0],
		);
		expect(onOpenChange).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expectDismissedWith("unconfirmed", "Review this position's TP/SL before retrying.");
		expect(lastQueueItem()?.status).not.toBe("success");
	});

	it("allows placement to observe the subscription update caused by successful cancellation", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		let resolveCancel: ((value: unknown) => void) | undefined;
		testState.cancelOrders.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveCancel = resolve;
				}),
		);
		const onOpenChange = renderModal();

		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), ""));
		act(() => getButton(container, "Confirm").click());
		await vi.waitFor(() => expect(testState.cancelOrders).toHaveBeenCalledTimes(1));

		testState.orders = [];
		act(() => {
			root.render(modalElement({ ...positionRef }, onOpenChange));
		});
		await act(async () => {
			resolveCancel?.({
				status: "ok",
				response: { type: "cancel", data: { statuses: ["success", "success"] } },
			});
			await Promise.resolve();
		});

		await vi.waitFor(() => expect(testState.placeOrder).toHaveBeenCalledTimes(1));
		await vi.waitFor(() => expect(onOpenChange, container.textContent ?? undefined).toHaveBeenCalledWith(false));
	});

	it("rejects an external TP/SL change between successful workflow steps", async () => {
		testState.orders = [
			openOrder(),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 31000",
				triggerPx: "31000",
			}),
		];
		let resolveCancel: ((value: unknown) => void) | undefined;
		testState.cancelOrders.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveCancel = resolve;
				}),
		);
		const onOpenChange = renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
		act(() => setInputValue(getInput(container, "Stop Loss"), ""));
		act(() => getButton(container, "Confirm").click());
		await vi.waitFor(() => expect(testState.cancelOrders).toHaveBeenCalledTimes(1));

		testState.orders = [
			openOrder({ limitPx: "30250", triggerPx: "27500" }),
			openOrder({
				oid: 8,
				orderType: "Stop Market",
				triggerCondition: "Price above 32000",
				triggerPx: "32000",
			}),
		];
		act(() => {
			root.render(modalElement(positionRef, onOpenChange));
		});
		await act(async () => {
			resolveCancel?.({
				status: "ok",
				response: { type: "cancel", data: { statuses: ["success", "success"] } },
			});
			await Promise.resolve();
		});

		await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(testState.placeOrder).not.toHaveBeenCalled();
		expectDismissedWith("failed", "Trading data changed while this dialog was open.");
		expect(lastQueueItem()?.message && i18n._(lastQueueItem()?.message as MessageDescriptor)).toBe(
			"The existing TP/SL was cancelled, but the new TP/SL was not placed.",
		);
	});

	it("shows a stable disconnected state instead of an endless loading screen", () => {
		testState.connected = false;
		renderModal();

		expect(container.textContent).toContain("Connect wallet to view positions");
		expect(container.textContent).not.toContain("Loading...");
	});

	it("preserves draft inputs while subscriptions reconnect and blocks stale submission", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));

		testState.openOrdersStatus = "subscribing";
		testState.positionLoading = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(getInput(container, "Take Profit").value).toBe("27500");
		expect(container.textContent).not.toContain("Loading...");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	it("writes a HIP-3 position's prices and PnL in its collateral and its size in the market's name", () => {
		testState.marketQuoteToken = { name: "USDH", displayName: "USDH" };
		if (testState.position) testState.position = { ...testState.position, liquidationPx: "30000.5" };
		renderModal();

		expect(getInfoRowValue(container, "Size")).toBe("0.301 XYZ100");
		expect(getInfoRowValue(container, "Entry Price")).toBe("28,601");
		expect(getInfoRowValue(container, "Mark Price")).toBe("28,596");
		expect(getInfoRowValue(container, "Liquidation Price")).toBe("30,001");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-1.11 USDH(-0.4%)");
	});

	it("writes a HIP-3 position's PnL as a bare number while its collateral is unknown", () => {
		testState.marketQuoteToken = undefined;
		renderModal();

		expect(getInfoRowValue(container, "Entry Price")).toBe("28,601");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-1.11(-0.4%)");
	});

	it("estimates TP/SL PnL in the collateral its Unrealized P&L row uses", () => {
		testState.marketQuoteToken = undefined;
		renderModal();
		expect(container.querySelector('[data-testid="pnl-collateral"]')?.textContent).toBe("null");

		act(() => root.unmount());
		root = createI18nRoot(container);
		testState.marketQuoteToken = { name: "USDT0", displayName: "USDT" };
		renderModal();
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-1.11 USDT(-0.4%)");
		expect(container.querySelector('[data-testid="pnl-collateral"]')?.textContent).toBe("USDT");
	});

	it("keeps dollar prices and PnL for a USDC-settled market", () => {
		if (testState.position) testState.position = { ...testState.position, liquidationPx: "30000.5" };
		renderModal();

		expect(getInfoRowValue(container, "Entry Price")).toBe("$28,601");
		expect(getInfoRowValue(container, "Liquidation Price")).toBe("$30,001");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-$1.11(-0.4%)");
	});

	it.each(["failed", "stale", "loading"] as const)(
		"shows placeholders for position values from a %s snapshot while keeping the draft",
		(state) => {
			if (testState.position) testState.position = { ...testState.position, liquidationPx: "30000.5" };
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			expect(getInfoRowValue(container, "Entry Price")).toBe("$28,601");

			if (state === "failed") testState.positionError = true;
			if (state === "stale") testState.positionStale = true;
			if (state === "loading") testState.positionLoading = true;
			act(() => {
				root.render(modalElement(positionRef));
			});

			expect(getInfoRowValue(container, "Entry Price")).toBe("-");
			expect(getInfoRowValue(container, "Liquidation Price")).toBe("-");
			expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-");
			expect(getInfoRowValue(container, "Size")).toBe("0.301 XYZ100");
			expect(getInput(container, "Take Profit").value).toBe("27500");
			expect(getButton(container, "Confirm").disabled).toBe(true);
		},
	);

	it("shows placeholders for the held form's position values while the wallet session resolves", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));

		testState.isResolving = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(getInfoRowValue(container, "Entry Price")).toBe("-");
		expect(getInfoRowValue(container, "Liquidation Price")).toBe("-");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-");
		expect(getInput(container, "Take Profit").value).toBe("27500");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	it("preserves cached form data across transient subscription errors", () => {
		renderModal();
		act(() => setInputValue(getInput(container, "Take Profit"), "27500"));

		testState.openOrdersStatus = "error";
		testState.positionError = true;
		act(() => {
			root.render(modalElement(positionRef));
		});

		expect(getInput(container, "Take Profit").value).toBe("27500");
		expect(container.textContent).not.toContain("Failed to load positions.");
		expect(getInfoRowValue(container, "Entry Price")).toBe("-");
		expect(getInfoRowValue(container, "Unrealized P&L")).toBe("-");
		expect(getButton(container, "Confirm").disabled).toBe(true);
	});

	describe("large-slippage advisory", () => {
		const successQuery: typeof testState.maxMarketOrderNtlsQuery = {
			data: MAX_MARKET_ORDER_NTLS,
			isSuccess: true,
			status: "success",
		};

		function setPositionSize(positionValue: string, leverage = 20, maxLeverage = 20) {
			if (!testState.position) throw new Error("Position fixture missing");
			testState.position = {
				...testState.position,
				positionValue,
				maxLeverage,
				leverage: { type: "cross", value: leverage },
			} as Position;
		}

		function slippageWarning(): HTMLElement | null {
			return container.querySelector<HTMLElement>('[data-testid="position-tpsl-slippage-warning"]');
		}

		function renderSession(sessionId: string) {
			act(() => {
				root.render(modalElement({ ...positionRef }, vi.fn(), sessionId));
			});
		}

		function follows(earlier: Node, later: Node): boolean {
			return Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
		}

		it.each([false, true])("warns when the whole position exceeds its leverage tier on mobile=%s", (isMobile) => {
			testState.isMobile = isMobile;
			setPositionSize("6000000");
			renderModal();

			const dialog = container.querySelector<HTMLElement>('[data-testid="position-risk-dialog"]');
			expect(dialog?.dataset.presentation).toBe(isMobile ? "drawer" : "modal");
			const notice = slippageWarning();
			expect(notice?.textContent).toBe(SLIPPAGE_WARNING_TEXT);
			expect(notice?.textContent).not.toMatch(/\d/);
			expect(notice?.getAttribute("aria-live")).toBeNull();
			expect(notice?.getAttribute("role")).toBeNull();
			expect(notice?.className).toContain("border-stroke-warning-weak");
			expect(container.textContent).not.toContain("Loading...");
			expect(testState.infoCalls.length).toBeGreaterThan(0);
			expect(testState.infoCalls.every((call) => call.method === "maxMarketOrderNtls")).toBe(true);
			expect(testState.infoCalls[0]).toEqual({
				method: "maxMarketOrderNtls",
				params: undefined,
				options: { enabled: true, staleTime: 30 * 60_000, gcTime: 30 * 60_000 },
			});

			expect(getButton(container, "Confirm").disabled).toBe(true);
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			expect(getButton(container, "Confirm").disabled).toBe(false);
			expect(slippageWarning()).not.toBeNull();
		});

		it("commits the same TP/SL payload with or without the notice", async () => {
			async function submitWithPositionValue(positionValue: string, sessionId: string) {
				setPositionSize(positionValue);
				renderSession(sessionId);
				const noticeShown = slippageWarning() !== null;
				act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
				const confirm = getButton(container, "Confirm");
				const confirmEnabled = !confirm.disabled;
				await act(async () => confirm.click());
				return { noticeShown, confirmEnabled, params: testState.placeOrder.mock.calls.at(-1)?.[0] };
			}

			const large = await submitWithPositionValue("6000000", "tpsl-large");
			const small = await submitWithPositionValue("4000000", "tpsl-small");

			expect(large.noticeShown).toBe(true);
			expect(small.noticeShown).toBe(false);
			expect(large.confirmEnabled).toBe(true);
			expect(small.confirmEnabled).toBe(true);
			expect(testState.placeOrder).toHaveBeenCalledTimes(2);
			expect(testState.cancelOrders).not.toHaveBeenCalled();
			expect(large.params).toEqual(small.params);
			expect(large.params).toEqual({
				orders: [expect.objectContaining({ a: positionRef.assetId, s: "0", r: true })],
				grouping: "positionTpsl",
			});
		});

		it("selects the tier by the position's current leverage rather than the asset maximum", () => {
			setPositionSize("3000000", 10, 20);
			renderSession("tpsl-10x");
			expect(slippageWarning()).not.toBeNull();

			setPositionSize("3000000", 20, 20);
			renderSession("tpsl-20x");
			expect(slippageWarning()).toBeNull();
		});

		it.each<[string, typeof testState.maxMarketOrderNtlsQuery]>([
			["pending", { data: undefined, isSuccess: false, status: "pending" }],
			["failed", { data: undefined, isSuccess: false, status: "error" }],
			["failed on refetch with older data", { data: MAX_MARKET_ORDER_NTLS, isSuccess: false, status: "error" }],
			["malformed", { data: [...MAX_MARKET_ORDER_NTLS, [20, "5e6"]], isSuccess: true, status: "success" }],
			["not an array", { data: { 20: "5000000.0" }, isSuccess: true, status: "success" }],
		])("renders nothing extra while the tier table is %s", (_label, query) => {
			testState.maxMarketOrderNtlsQuery = query;
			setPositionSize("6000000");
			renderSession("tpsl-silent");
			const silentText = container.textContent;
			const silentConfirmDisabled = getButton(container, "Confirm").disabled;
			expect(slippageWarning()).toBeNull();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			expect(getButton(container, "Confirm").disabled).toBe(false);

			testState.maxMarketOrderNtlsQuery = successQuery;
			setPositionSize("4000000");
			renderSession("tpsl-baseline");
			expect(slippageWarning()).toBeNull();
			expect(container.textContent).toBe(silentText);
			expect(getButton(container, "Confirm").disabled).toBe(silentConfirmDisabled);
		});

		it("stays visible through limit execution and amount changes", () => {
			setPositionSize("6000000");
			renderModal();
			expect(slippageWarning()).not.toBeNull();

			act(() => getInput(container, "Limit execution").click());
			expect(getInput(container, "Limit execution").checked).toBe(true);
			expect(slippageWarning()).not.toBeNull();

			act(() => getButton(container, "Partial amount").click());
			act(() => setInputValue(getInput(container, "Size (%)"), "10"));
			expect(getInput(container, "Configured TP/SL amount").value).toBe("0.030");
			expect(slippageWarning()).not.toBeNull();

			act(() => getButton(container, "Whole position").click());
			expect(container.querySelector('input[aria-label="Configured TP/SL amount"]')).toBeNull();
			expect(slippageWarning()).not.toBeNull();

			act(() => getInput(container, "Configure amount").click());
			expect(slippageWarning()).not.toBeNull();
		});

		it("sits below the amount slider and above the guard message and footer", () => {
			setPositionSize("6000000");
			renderModal();
			act(() => getInput(container, "Configure amount").click());

			const notice = slippageWarning();
			const slider = container.querySelector('input[type="range"]');
			const explanation = [...container.querySelectorAll("p")].find((paragraph) =>
				paragraph.textContent?.startsWith("By default, TP/SL applies"),
			);
			const footer = container.querySelector("footer");
			if (!notice || !slider || !explanation || !footer) throw new Error("Advisory layout nodes missing");
			expect(testState.amountSliderProps).not.toBeNull();
			expect(follows(slider, notice)).toBe(true);
			expect(follows(getInput(container, "Limit execution"), notice)).toBe(true);
			expect(follows(explanation, notice)).toBe(true);
			expect(follows(notice, footer)).toBe(true);
			expect(footer.contains(notice)).toBe(false);

			testState.orders = [openOrder({ oid: 8 })];
			act(() => {
				root.render(modalElement(positionRef));
			});
			const guardMessage = [...container.querySelectorAll("div")].find(
				(element) =>
					element.textContent ===
					"Trading data changed while this dialog was open. Close and reopen it before submitting.",
			);
			const currentNotice = slippageWarning();
			if (!guardMessage || !currentNotice) throw new Error("Guard message or advisory missing");
			expect(follows(currentNotice, guardMessage)).toBe(true);
			expect(getButton(container, "Confirm").disabled).toBe(true);
		});

		it.each<[string, () => void, string]>([
			[
				"disconnected",
				() => {
					testState.connected = false;
				},
				"Connect wallet to view positions",
			],
			[
				"without a live position",
				() => {
					testState.position = null;
				},
				"No active positions.",
			],
		])("does not request the tier table while the dialog is %s", (_label, arrange, message) => {
			arrange();
			renderModal();

			expect(container.textContent).toContain(message);
			expect(testState.infoCalls).toHaveLength(0);
			expect(slippageWarning()).toBeNull();
		});

		it.each([false, true])(
			"holds the notice's presence through an amount gesture on mobile=%s and applies the live result on release",
			(isMobile) => {
				testState.isMobile = isMobile;
				testState.maxMarketOrderNtlsQuery = { data: undefined, isSuccess: false, status: "pending" };
				setPositionSize("6000000");
				renderModal();
				act(() => getInput(container, "Configure amount").click());
				const slider = testState.amountSliderProps;
				if (!slider) throw new Error("Expected the configured amount slider");
				expect(slippageWarning()).toBeNull();

				act(() => slider.onPercentInteractionStart?.(slider.value));
				act(() => setMaxMarketOrderNtlsQuery(successQuery));
				expect(slippageWarning()).toBeNull();
				act(() => testState.amountSliderProps?.onPercentChange(50));
				expect(getInput(container, "Configured TP/SL amount").value).toBe("0.150");
				expect(slippageWarning()).toBeNull();
				act(() => testState.amountSliderProps?.onPercentCommit(50, { reason: "drag", event: new Event("pointerup") }));
				expect(slippageWarning()).toBeNull();
				act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());
				expect(slippageWarning()?.textContent).toBe(SLIPPAGE_WARNING_TEXT);
				expect(getInput(container, "Configured TP/SL amount").value).toBe("0.150");

				const nextSlider = testState.amountSliderProps;
				if (!nextSlider) throw new Error("Expected the configured amount slider");
				act(() => nextSlider.onPercentInteractionStart?.(nextSlider.value));
				setPositionSize("4000000");
				act(() => {
					root.render(modalElement(positionRef));
				});
				expect(slippageWarning()?.textContent).toBe(SLIPPAGE_WARNING_TEXT);
				act(() => testState.amountSliderProps?.onPercentCancel(nextSlider.value));
				expect(slippageWarning()).not.toBeNull();
				act(() => testState.amountSliderProps?.onPercentInteractionEnd?.());
				expect(slippageWarning()).toBeNull();
				expect(getInput(container, "Configured TP/SL amount").value).toBe("0.150");
				expect(testState.placeOrder).not.toHaveBeenCalled();
				expect(testState.cancelOrders).not.toHaveBeenCalled();
			},
		);

		it("follows the tier table and live position value without touching the TP draft", () => {
			testState.maxMarketOrderNtlsQuery = { data: undefined, isSuccess: false, status: "pending" };
			setPositionSize("6000000");
			renderModal();
			act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
			expect(slippageWarning()).toBeNull();
			expect(getButton(container, "Confirm").disabled).toBe(false);

			act(() => setMaxMarketOrderNtlsQuery(successQuery));
			expect(slippageWarning()?.textContent).toBe(SLIPPAGE_WARNING_TEXT);
			expect(getInput(container, "Take Profit").value).toBe("27500");
			expect(getButton(container, "Confirm").disabled).toBe(false);

			act(() => setMaxMarketOrderNtlsQuery({ data: MAX_MARKET_ORDER_NTLS, isSuccess: false, status: "error" }));
			expect(slippageWarning()).toBeNull();
			expect(getInput(container, "Take Profit").value).toBe("27500");

			act(() => setMaxMarketOrderNtlsQuery(successQuery));
			expect(slippageWarning()).not.toBeNull();
			setPositionSize("4000000");
			act(() => {
				root.render(modalElement(positionRef));
			});
			expect(slippageWarning()).toBeNull();
			expect(getInput(container, "Take Profit").value).toBe("27500");
			expect(getButton(container, "Confirm").disabled).toBe(false);
			expect(testState.placeOrder).not.toHaveBeenCalled();
			expect(testState.cancelOrders).not.toHaveBeenCalled();
		});

		const closePaths: Array<[string, () => Promise<void>]> = [
			[
				"the session ends",
				async () => {
					act(() => {
						root.render(createElement(PositionTpSlModal, { session: null, onSessionEnd: vi.fn() }));
					});
				},
			],
			[
				"the confirmation submits",
				async () => {
					await act(async () => getButton(container, "Confirm").click());
					expect(testState.placeOrder).toHaveBeenCalledTimes(1);
				},
			],
		];

		function closingDialog(): HTMLElement | null {
			return container.querySelector<HTMLElement>('[data-testid="position-risk-dialog"][data-open="false"]');
		}

		it.each(closePaths)(
			"keeps a hidden notice hidden when the tier table arrives after %s",
			async (_label, closeDialog) => {
				vi.useFakeTimers();
				try {
					testState.keepClosedDialogMounted = true;
					testState.maxMarketOrderNtlsQuery = { data: undefined, isSuccess: false, status: "pending" };
					setPositionSize("6000000");
					renderModal();
					act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
					expect(slippageWarning()).toBeNull();

					await closeDialog();
					expect(closingDialog()).not.toBeNull();
					act(() => setMaxMarketOrderNtlsQuery(successQuery));
					expect(closingDialog()).not.toBeNull();
					expect(slippageWarning()).toBeNull();
				} finally {
					vi.useRealTimers();
				}
			},
		);

		it.each(closePaths)(
			"keeps a visible notice visible when the tier table refresh fails after %s",
			async (_label, closeDialog) => {
				vi.useFakeTimers();
				try {
					testState.keepClosedDialogMounted = true;
					setPositionSize("6000000");
					renderModal();
					act(() => setInputValue(getInput(container, "Take Profit"), "27500"));
					expect(slippageWarning()?.textContent).toBe(SLIPPAGE_WARNING_TEXT);

					await closeDialog();
					expect(closingDialog()).not.toBeNull();
					act(() => setMaxMarketOrderNtlsQuery({ data: MAX_MARKET_ORDER_NTLS, isSuccess: false, status: "error" }));
					expect(closingDialog()).not.toBeNull();
					expect(slippageWarning()?.textContent).toBe(SLIPPAGE_WARNING_TEXT);
				} finally {
					vi.useRealTimers();
				}
			},
		);
	});
});

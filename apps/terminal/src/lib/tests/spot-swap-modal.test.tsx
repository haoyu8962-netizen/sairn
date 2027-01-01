// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { ApiRequestError } from "@nktkas/hyperliquid";
import Big from "big.js";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { OrderBatchResolutionError } from "@/domain/trade/order-tracking";
import { createI18nRoot } from "./harness/react";
import { resetWalletSessionStage, SESSION_OWNER, setWalletSessionStage } from "./harness/wallet-session-stage";

const SPOT_BALANCE_REJECTION = "Order has insufficient spot balance to trade";

function spotBalanceRejection() {
	return new ApiRequestError(
		{ status: "ok", response: { type: "order", data: { statuses: [{ error: SPOT_BALANCE_REJECTION }] } } },
		`order 0: ${SPOT_BALANCE_REJECTION}`,
	);
}

const mocks = vi.hoisted(() => ({
	listBalances: {} as Record<string, string>,
	spotTotal: "1000",
	spotHold: "0",
	spotAvailableAfterMaintenance: undefined as [number, string][] | undefined,
	bookLevels: [[{ px: "24.9", sz: "500" }], [{ px: "25", sz: "500" }]],
	bookAgeMs: 0,
	bookFailed: false,
	bookFetchStatus: "idle",
	pollListeners: new Set<() => void>(),
	closeSwap: vi.fn(),
	opening: "swap:1" as string | null,
	owner: "0x1111111111111111111111111111111111111111",
	executionGuard: null as null | ((params: unknown) => void),
	ownerFromStage: false,
	realTrackedOrder: false,
	sdkOrder: vi.fn(),
	modalType: "swap" as string | null,
	submitOrder: vi.fn(),
	geo: { actionsBlocked: false, tradeRestricted: false },
	geoListeners: new Set<() => void>(),
}));

vi.mock("@/hooks/use-geo-restriction", async () => {
	const { useSyncExternalStore } = await import("react");
	return {
		useGeoRestriction: () =>
			useSyncExternalStore(
				(listener) => {
					mocks.geoListeners.add(listener);
					return () => mocks.geoListeners.delete(listener);
				},
				() => mocks.geo,
			),
	};
});

vi.mock("@sairn/ui", () => ({
	Button: ({ children, ...props }: { children: ReactNode; [key: string]: unknown }) =>
		createElement("button", { ...props, type: "button" }, children),
	Modal: ({ children, open }: { children: ReactNode; open: boolean }) =>
		open ? createElement("div", { role: "dialog" }, children) : null,
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalPopup: ({ children }: { children: ReactNode }) => createElement("section", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));

vi.mock("@/components/ui/number-input", () => ({
	NumberInput: ({
		value,
		onChange,
		disabled,
	}: {
		value: string;
		onChange?: (event: unknown) => void;
		disabled?: boolean;
	}) => createElement("input", { "aria-label": "Swap amount", value, disabled, readOnly: !onChange, onChange }),
}));

vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin, isToken }: { coin: string; isToken?: boolean }) =>
		createElement("span", { "data-asset-display": coin, "data-token-name": isToken ? coin : undefined }, coin),
}));

vi.mock("@/components/trade/components/token-selector-dropdown", () => ({
	TokenSelectorDropdown: ({
		selectedToken,
		getBalance,
	}: {
		selectedToken: string;
		getBalance: (token: string) => string;
	}) => {
		mocks.listBalances[selectedToken] = getBalance(selectedToken);
		return null;
	},
}));

vi.mock("@/components/trade/components/trading-action-button", () => ({
	TradingActionButton: ({
		children,
		disabled,
		onClick,
	}: {
		children: ReactNode;
		disabled?: boolean;
		onClick: () => void;
	}) => createElement("button", { type: "button", "data-testid": "swap-confirm", disabled, onClick }, children),
}));

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: () => true,
	useDefaultDexBalances: () => ({
		accountAbstraction: "default",
		spotBalances: [{ coin: "USDC", token: 0, total: mocks.spotTotal, hold: mocks.spotHold }],
		spotAvailableAfterMaintenance: mocks.spotAvailableAfterMaintenance,
		spotStateStatus: "success",
		spotStateReceivedAt: Date.now(),
		isDataStale: false,
		hasError: false,
	}),
}));

vi.mock("@/hooks/trade/use-fee-rates", () => ({ useFeeRates: () => ({ takerRate: 0.0007 }) }));

function stubTrackedOrder(_options: unknown) {
	return { submitOrder: mocks.submitOrder, isPending: false };
}

vi.mock("@/hooks/trade/use-tracked-order", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/trade/use-tracked-order")>();
	return {
		useTrackedOrder: (options: { executionGuard: (params: unknown) => void }) => {
			mocks.executionGuard = options.executionGuard;
			const trackedOrder = mocks.realTrackedOrder ? actual.useTrackedOrder : stubTrackedOrder;
			return trackedOrder(options);
		},
	};
});

vi.mock("@privy-io/react-auth", async () => (await import("./harness/wallet-session-stage")).privyMock);
vi.mock("wagmi", async () => (await import("./harness/wallet-session-stage")).wagmiMock);
vi.mock("@privy-io/wagmi", async () => (await import("./harness/wallet-session-stage")).privyWagmiMock);

vi.mock("@/lib/hyperliquid", async () => {
	const { useEffect, useState } = await import("react");
	const harness = await import("./harness/wallet-session-stage");
	function useHyperliquid() {
		const session = harness.useHyperliquidSession();
		if (mocks.ownerFromStage) return { ...session, builderConfig: null };
		return { builderConfig: null, clientKey: mocks.owner, env: "Mainnet", sessionMode: "owner" };
	}
	return {
		...harness.hyperliquidSessionMock,
		useHyperliquid,
		useExchange: (_method: string, options?: { executionGuard?: (params: unknown) => void }) => ({
			error: null,
			isPending: false,
			reset: () => {},
			mutateAsync: async (params: unknown) => {
				options?.executionGuard?.(params);
				return mocks.sdkOrder(params);
			},
		}),
		useInfo: () => {
			const [receivedAt, setReceivedAt] = useState(0);
			useEffect(() => {
				const poll = () => setReceivedAt(Date.now() - mocks.bookAgeMs);
				poll();
				mocks.pollListeners.add(poll);
				return () => {
					mocks.pollListeners.delete(poll);
				};
			}, []);
			return {
				data: receivedAt === 0 ? undefined : { coin: "@107", levels: mocks.bookLevels },
				dataUpdatedAt: receivedAt,
				fetchStatus: mocks.bookFetchStatus,
				isError: mocks.bookFailed,
			};
		},
	};
});

vi.mock("@/lib/hyperliquid/hooks/useMarketsInfo", () => ({
	useMarketsInfo: () => ({
		spotMarkets: [
			{
				name: "@107",
				assetId: 10_107,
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

vi.mock("@/stores/use-global-modal-store", () => ({
	useGlobalModalType: () => mocks.modalType,
	getGlobalModalOpening: () => mocks.opening,
	useGlobalModalOpening: () => mocks.opening,
	useSwapModalActions: () => ({ close: mocks.closeSwap }),
	useSwapModalFromToken: () => "USDC",
	useSwapModalMode: () => "spot",
	useSwapModalOpen: () => mocks.modalType === "swap",
	useSwapModalToToken: () => "HYPE",
}));

import { SpotSwapModal } from "@/components/trade/components/spot-swap-modal";
import { DEFAULT_SWAP_SLIPPAGE_BPS, getMaxSwapInput } from "@/domain/trade/swap";
import { type ActionFailure, describeActionFailure } from "@/lib/errors/action-error";
import { getNumberFormatters } from "@/lib/format";
import { getOrderNotificationCopy } from "@/lib/trade/order-notification-copy";
import { getOrderNotificationGlyph } from "@/lib/trade/order-notification-glyph";
import { getSpotSwapFeedback } from "@/lib/trade/spot-swap-feedback";
import {
	getOrderQueueItem,
	getOrderQueueItems,
	removeOrderQueueItem,
	updateOrderQueueItem,
} from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";

function setInputValue(input: HTMLInputElement, value: string) {
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	setter?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("SpotSwapModal submission", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		window.sessionStorage.clear();
		resetWalletSessionStage("connected");
		mocks.ownerFromStage = false;
		mocks.realTrackedOrder = false;
		mocks.opening = "swap:1";
		mocks.geo = { actionsBlocked: false, tradeRestricted: false };
		mocks.modalType = "swap";
		mocks.owner = "0x1111111111111111111111111111111111111111";
		mocks.spotTotal = "1000";
		mocks.spotHold = "0";
		mocks.spotAvailableAfterMaintenance = undefined;
		Object.assign(mocks, { bookAgeMs: 0, bookFailed: false, bookFetchStatus: "idle" });
		mocks.bookLevels = [[{ px: "24.9", sz: "500" }], [{ px: "25", sz: "500" }]];
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		act(() => root.render(createElement(SpotSwapModal)));
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "100"));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		for (const call of mocks.submitOrder.mock.calls) {
			if (call[1]?.queueId) removeOrderQueueItem(call[1].queueId);
		}
		vi.clearAllMocks();
	});

	function deliverPoll() {
		expect(mocks.pollListeners.size).toBe(1);
		act(() => {
			for (const poll of mocks.pollListeners) poll();
		});
	}

	function confirm(): HTMLButtonElement {
		const button = container.querySelector<HTMLButtonElement>('[data-testid="swap-confirm"]');
		if (!button) throw new Error("Expected the swap confirm control");
		return button;
	}

	function queuedItem() {
		return getOrderQueueItem(mocks.submitOrder.mock.calls.at(-1)?.[1]?.queueId);
	}

	function filledResponse(size?: string) {
		return {
			state: "submitted",
			result: {
				status: "ok",
				response: {
					type: "order",
					data: {
						statuses: [
							{
								filled: { totalSz: size ?? mocks.submitOrder.mock.calls.at(-1)?.[0].orders[0].s, avgPx: "25", oid: 1 },
							},
						],
					},
				},
			},
		};
	}

	it.each([
		["restricted", { actionsBlocked: true, tradeRestricted: true }],
		["not yet verified", { actionsBlocked: true, tradeRestricted: false }],
	])("submits nothing while trading is %s in the region", (_case, geo) => {
		act(() => root.unmount());
		mocks.geo = geo;
		root = createI18nRoot(container);
		act(() => root.render(createElement(SpotSwapModal)));
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "100"));

		expect(confirm().disabled).toBe(true);
		act(() => confirm().click());
		expect(mocks.submitOrder).not.toHaveBeenCalled();
		expect(container.textContent?.includes("Trading is not available in your region")).toBe(geo.tradeRestricted);
	});

	it.each([
		{ name: "keeps quoting through one failed refresh", patch: { bookFailed: true, bookAgeMs: 6_000 }, quoted: true },
		{ name: "stops quoting a book older than fifteen seconds", patch: { bookAgeMs: 15_001 }, quoted: false },
		{ name: "stops quoting while the refresh is paused offline", patch: { bookFetchStatus: "paused" }, quoted: false },
	])("$name", ({ patch, quoted }) => {
		expect(confirm().disabled).toBe(false);
		Object.assign(mocks, patch);
		deliverPoll();
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "101"));

		expect(confirm().disabled).toBe(!quoted);
	});

	it("shows every warning that applies at once, never only the first", () => {
		mocks.bookLevels = [[{ px: "24.9", sz: "500" }], [{ px: "25", sz: "0.1" }]];
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "9"));

		expect(container.textContent).toContain("Minimum order value is");
		expect(container.textContent).toContain("Available order book liquidity can only fill part of this swap.");
		expect(confirm().disabled).toBe(true);

		act(() => root.unmount());
		mocks.spotTotal = "1";
		mocks.bookLevels = [[{ px: "24.9", sz: "500" }], []];
		root = createI18nRoot(container);
		act(() => root.render(createElement(SpotSwapModal)));
		const nextAmount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!nextAmount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(nextAmount, "100"));

		expect(container.textContent).toContain("Insufficient");
		expect(container.textContent).toContain("No liquidity was available within the");
		expect(confirm().disabled).toBe(true);

		act(() => root.unmount());
		mocks.spotTotal = "1000";
		mocks.geo = { actionsBlocked: true, tradeRestricted: true };
		mocks.bookLevels = [[{ px: "24.9", sz: "500" }], [{ px: "25", sz: "1" }]];
		root = createI18nRoot(container);
		act(() => root.render(createElement(SpotSwapModal)));
		const restrictedAmount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!restrictedAmount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(restrictedAmount, "100"));

		expect(container.textContent).toContain("Trading is not available in your region");
		expect(container.textContent).toContain("Available order book liquidity can only fill part of this swap.");
		expect(confirm().disabled).toBe(true);
		for (const warning of container.querySelectorAll("p.text-warning")) {
			for (let element: Element | null = warning; element && element !== container; element = element.parentElement) {
				expect(element.getAttribute("style") ?? "").not.toMatch(/visibility|display|opacity/);
				expect(element.hasAttribute("hidden")).toBe(false);
			}
		}
	});

	it("names the swapped tokens as tokens, never by a market with the same coin", () => {
		act(() => root.render(createElement(SpotSwapModal)));
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "100"));

		const labels = [...container.querySelectorAll("[data-asset-display]")];
		expect(labels.length).toBeGreaterThan(0);
		expect(labels.filter((label) => !label.hasAttribute("data-token-name"))).toEqual([]);
	});

	it("fills Max from the exact protocol balance instead of a JavaScript number", () => {
		const exactBalance = "100000000000.123454";
		mocks.spotTotal = exactBalance;
		act(() => root.render(createElement(SpotSwapModal, { key: "exact" })));
		const maxButton = [...container.querySelectorAll("button")].find((button) =>
			button.textContent?.startsWith("Available:"),
		);
		if (!maxButton) throw new Error("Expected the Max balance control");

		act(() => maxButton.click());

		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		const expected = getMaxSwapInput(exactBalance, true, DEFAULT_SWAP_SLIPPAGE_BPS, 8);
		expect(amount?.value).toBe(expected);
		expect(getMaxSwapInput(Number(exactBalance), true, DEFAULT_SWAP_SLIPPAGE_BPS, 8)).not.toBe(expected);
	});

	it("shows the available balance cut off at four decimals, never rounded up past what is held", () => {
		mocks.spotTotal = "99.99996";
		act(() => root.render(createElement(SpotSwapModal, { key: "rounding" })));
		const maxButton = [...container.querySelectorAll("button")].find((button) =>
			button.textContent?.startsWith("Available:"),
		);
		expect(maxButton?.textContent).toBe("Available: 99.9999 USDC");
	});

	it("keeps the balance exact beyond double precision in the balance row and the token list", () => {
		mocks.spotTotal = "200000001";
		mocks.spotHold = "0.00000001";
		act(() => root.render(createElement(SpotSwapModal, { key: "precise" })));
		const maxButton = [...container.querySelectorAll("button")].find((button) =>
			button.textContent?.startsWith("Available:"),
		);
		expect(maxButton?.textContent).toBe("Available: 200,000,000.9999 USDC");
		expect(mocks.listBalances.USDC).toBe("200000000.99999999");
	});

	it("offers only the balance that margin and orders do not hold", () => {
		mocks.spotTotal = "488.239063";
		mocks.spotHold = "388.239063";
		mocks.spotAvailableAfterMaintenance = [[0, "363.646903"]];
		act(() => root.render(createElement(SpotSwapModal, { key: "held" })));
		const maxButton = [...container.querySelectorAll("button")].find((button) =>
			button.textContent?.startsWith("Available:"),
		);

		act(() => maxButton?.click());

		expect(container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]')?.value).toBe(
			getMaxSwapInput("100", true, DEFAULT_SWAP_SLIPPAGE_BPS, 8),
		);

		mocks.submitOrder.mockImplementationOnce(() => new Promise(() => {}));
		act(() => confirm().click());
		const params = mocks.submitOrder.mock.calls[0]?.[0];
		expect(Big(params.orders[0].s).times(params.orders[0].p).lte(100)).toBe(true);
		expect(() => mocks.executionGuard?.(params)).not.toThrow();
	});

	it("signs the slippage bound rounded toward the user, the same price that sized the confirmed debit", () => {
		mocks.bookLevels = [[{ px: "24.9", sz: "500" }], [{ px: "24.95", sz: "500" }]];
		act(() => root.render(createElement(SpotSwapModal)));
		const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
		if (!amount) throw new Error("Expected the swap amount input");
		act(() => setInputValue(amount, "101"));
		act(() => setInputValue(amount, "100"));
		mocks.submitOrder.mockImplementationOnce(() => new Promise(() => {}));

		act(() => confirm().click());

		const params = mocks.submitOrder.mock.calls[0]?.[0];
		expect(params?.orders[0]).toMatchObject({ b: true, p: "25.199", s: "4" });
		expect(() => mocks.executionGuard?.(params)).not.toThrow();
	});

	it("hides the dialog at click and creates one scoped pending task before receiving the outcome", async () => {
		let resolveSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubmission = resolve;
				}),
		);
		expect(confirm().textContent).toBe("Swap");
		act(() => {
			confirm().click();
			container.querySelector<HTMLButtonElement>('[data-testid="swap-confirm"]')?.click();
		});
		expect(mocks.submitOrder).toHaveBeenCalledOnce();
		expect(container.querySelector('[role="dialog"]')).toBeNull();
		expect(queuedItem()).toMatchObject({
			owner: mocks.owner,
			env: "Mainnet",
			operation: "spot-swap",
			status: "pending",
		});
		expect(mocks.closeSwap).not.toHaveBeenCalled();
		await act(async () => {
			resolveSubmission?.(filledResponse());
		});
		expect(queuedItem()).toMatchObject({ status: "success", outcome: "filled" });
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
	});

	it.each(["unmount", "identity"])(
		"records the original account outcome after %s and ends its own opening at once",
		async (change) => {
			let resolveSubmission: ((value: unknown) => void) | undefined;
			mocks.submitOrder.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolveSubmission = resolve;
					}),
			);
			act(() => confirm().click());
			const originalOwner = mocks.owner;
			const guard = mocks.executionGuard;
			expect(() => guard?.(mocks.submitOrder.mock.calls[0]?.[0])).not.toThrow();
			if (change === "unmount") act(() => root.render(null));
			else {
				mocks.owner = "0x2222222222222222222222222222222222222222";
				act(() => root.render(createElement(SpotSwapModal, { key: mocks.owner })));
			}
			if (change === "unmount") expect(() => guard?.(mocks.submitOrder.mock.calls[0]?.[0])).toThrow();
			expect(mocks.closeSwap).toHaveBeenCalledOnce();
			await act(async () => {
				resolveSubmission?.(filledResponse());
			});
			expect(queuedItem()).toMatchObject({ owner: originalOwner, status: "success" });
			expect(mocks.closeSwap).toHaveBeenCalledOnce();
		},
	);

	it("closes its hidden dialog after a transient identity change that leaves it mounted", async () => {
		let resolveSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubmission = resolve;
				}),
		);
		act(() => confirm().click());
		const originalOwner = mocks.owner;
		mocks.owner = "disconnected";
		act(() => root.render(createElement(SpotSwapModal)));
		mocks.owner = originalOwner;
		act(() => root.render(createElement(SpotSwapModal)));
		await act(async () => {
			resolveSubmission?.(filledResponse());
		});
		expect(queuedItem()).toMatchObject({ owner: originalOwner, status: "success" });
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
	});

	it("shows a later opening of Swap once an earlier submission settles, without disturbing it", async () => {
		let resolveSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubmission = resolve;
				}),
		);
		act(() => confirm().click());
		expect(container.querySelector('[data-testid="swap-confirm"]')).toBeNull();
		const firstQueueId = mocks.submitOrder.mock.calls[0]?.[1]?.queueId;

		mocks.opening = "swap:2";
		act(() => root.render(createElement(SpotSwapModal)));
		expect(container.querySelector('[data-testid="swap-confirm"]')).toBeNull();
		expect(() => mocks.executionGuard?.(mocks.submitOrder.mock.calls[0]?.[0])).not.toThrow();
		await act(async () => {
			resolveSubmission?.(filledResponse());
		});
		expect(getOrderQueueItem(firstQueueId)).toMatchObject({ status: "success" });
		expect(mocks.closeSwap).not.toHaveBeenCalled();
		expect(container.querySelector('[data-testid="swap-confirm"]')).not.toBeNull();
	});

	it.each([
		["restricted", { actionsBlocked: true, tradeRestricted: true }, "Trading is not available in your region"],
		[
			"not yet verified",
			{ actionsBlocked: true, tradeRestricted: false },
			"Unable to verify regional availability. Trading is temporarily unavailable.",
		],
	])("refuses at the SDK boundary when the region becomes %s after the click", async (_case, geo, message) => {
		let resolveSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubmission = resolve;
				}),
		);
		act(() => confirm().click());
		const guard = mocks.executionGuard;
		const params = mocks.submitOrder.mock.calls[0]?.[0];
		expect(() => guard?.(params)).not.toThrow();

		act(() => {
			mocks.geo = geo;
			for (const listener of mocks.geoListeners) listener();
		});
		let refusal: unknown;
		try {
			guard?.(params);
		} catch (error) {
			refusal = error;
		}

		expect(refusal).toBeInstanceOf(Error);
		expect(
			describeActionFailure(
				getSpotSwapFeedback(refusal) as ActionFailure,
				(descriptor) => i18n._(descriptor),
				getNumberFormatters(),
			),
		).toBe(message);
		await act(async () => {
			resolveSubmission?.(filledResponse());
		});
	});

	describe("with the real order coordination waiting for its asset lock", () => {
		function holdAssetLock(): () => void {
			let grant!: () => void;
			const granted = new Promise<void>((resolve) => {
				grant = resolve;
			});
			const previous = Object.getOwnPropertyDescriptor(navigator, "locks");
			Object.defineProperty(navigator, "locks", {
				configurable: true,
				value: {
					async request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
						await granted;
						return callback({ name, mode: "exclusive" } as Lock);
					},
				},
			});
			onTestFinished(() => {
				if (previous) Object.defineProperty(navigator, "locks", previous);
				else Reflect.deleteProperty(navigator, "locks");
			});
			return grant;
		}

		function show(stage: Parameters<typeof setWalletSessionStage>[0]) {
			act(() => setWalletSessionStage(stage));
		}

		async function clickWhileTheLockWaits() {
			act(() => root.unmount());
			mocks.ownerFromStage = true;
			mocks.realTrackedOrder = true;
			mocks.owner = SESSION_OWNER;
			mocks.sdkOrder.mockImplementation(async (params: { orders: Array<{ s: string }> }) => ({
				status: "ok",
				response: {
					type: "order",
					data: { statuses: [{ filled: { totalSz: params.orders[0]?.s, avgPx: "25", oid: 1 } }] },
				},
			}));
			const grant = holdAssetLock();
			root = createI18nRoot(container);
			act(() => root.render(createElement(SpotSwapModal)));
			const amount = container.querySelector<HTMLInputElement>('input[aria-label="Swap amount"]');
			if (!amount) throw new Error("Expected the swap amount input");
			act(() => setInputValue(amount, "100"));
			const queuedBefore = new Set(getOrderQueueItems().map((item) => item.id));
			await act(async () => {
				confirm().click();
			});
			expect(container.querySelector('[role="dialog"]')).toBeNull();
			const queued = getOrderQueueItems().filter((item) => !queuedBefore.has(item.id));
			expect(queued).toHaveLength(1);
			const queueId = queued[0]?.id ?? "";
			onTestFinished(() => removeOrderQueueItem(queueId));
			return { grant, queueId };
		}

		async function settle(grant: () => void) {
			await act(async () => {
				grant();
				await vi.waitFor(() => expect(mocks.closeSwap).toHaveBeenCalledOnce());
			});
		}

		it("does not submit a swap whose lock is granted after the wallet left and came back on the same account", async () => {
			const { grant, queueId } = await clickWhileTheLockWaits();
			show("wallet-missing");
			show("connected");
			await settle(grant);

			expect(mocks.sdkOrder).not.toHaveBeenCalled();
			expect(getOrderQueueItem(queueId)).toMatchObject({ owner: SESSION_OWNER, status: "failed" });
			expect(getOrderQueueItem(queueId)?.error).toMatchObject({ code: "identity-changed" });
		});

		it("does not submit a swap whose lock is granted after a reconnect to the same account", async () => {
			const { grant, queueId } = await clickWhileTheLockWaits();
			show("reconnecting");
			show("connected");
			await settle(grant);

			expect(mocks.sdkOrder).not.toHaveBeenCalled();
			expect(getOrderQueueItem(queueId)).toMatchObject({ owner: SESSION_OWNER, status: "failed" });
			expect(getOrderQueueItem(queueId)?.error).toMatchObject({ code: "identity-changed" });
		});

		it("submits the reviewed order when the polled book moves while the lock waits", async () => {
			const reviewed = () => mocks.sdkOrder.mock.calls[0]?.[0].orders[0];
			const { grant, queueId } = await clickWhileTheLockWaits();
			mocks.bookLevels = [[{ px: "25.9", sz: "500" }], [{ px: "26", sz: "500" }]];
			deliverPoll();
			await settle(grant);

			expect(reviewed()).toMatchObject({ p: "25.25", s: "4" });
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "success", outcome: "filled" });
		});

		it("still refuses the reviewed book once it is older than fifteen seconds", async () => {
			mocks.bookAgeMs = 14_000;
			const { grant, queueId } = await clickWhileTheLockWaits();
			mocks.bookAgeMs = 0;
			deliverPoll();
			const later = Date.now() + 1_500;
			const clock = vi.spyOn(Date, "now").mockImplementation(() => later);
			onTestFinished(() => clock.mockRestore());
			await settle(grant);

			expect(mocks.sdkOrder).not.toHaveBeenCalled();
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "failed" });
		});

		it("submits a swap once its lock is granted when the session stayed connected", async () => {
			const { grant, queueId } = await clickWhileTheLockWaits();
			await settle(grant);

			expect(mocks.sdkOrder).toHaveBeenCalledOnce();
			expect(getOrderQueueItem(queueId)).toMatchObject({ owner: SESSION_OWNER, status: "success" });
		});

		it("keeps confirming a swap whose reply names another client order ID", async () => {
			onTestFinished(() => {
				getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
				window.localStorage.clear();
			});
			const { grant, queueId } = await clickWhileTheLockWaits();
			mocks.sdkOrder.mockImplementation(async (params: { orders: Array<{ s: string }> }) => ({
				status: "ok",
				response: {
					type: "order",
					data: {
						statuses: [
							{ filled: { totalSz: params.orders[0]?.s, avgPx: "25", oid: 1, cloid: `0x${"ab".repeat(16)}` } },
						],
					},
				},
			}));
			await settle(grant);

			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "confirming", children: [{ status: "pending" }] });
		});
	});

	it("records a late error after the original controller has unmounted", async () => {
		let rejectSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					rejectSubmission = reject;
				}),
		);
		act(() => confirm().click());
		act(() => root.render(null));
		await act(async () => {
			rejectSubmission?.(spotBalanceRejection());
		});
		expect(queuedItem()).toMatchObject({
			status: "failed",
			error: { kind: "exchange-error", entries: [{ index: 0, text: SPOT_BALANCE_REJECTION }] },
		});
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
	});

	it("does not come back empty on the next page while its order is in flight, nor after the result", async () => {
		let resolveSubmission: ((value: unknown) => void) | undefined;
		mocks.submitOrder.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSubmission = resolve;
				}),
		);
		mocks.closeSwap.mockImplementationOnce(() => {
			mocks.modalType = null;
		});
		act(() => confirm().click());
		act(() => root.render(null));
		act(() => root.render(createElement(SpotSwapModal)));
		expect(container.querySelector('[role="dialog"]')).toBeNull();

		await act(async () => resolveSubmission?.(filledResponse()));
		expect(container.querySelector('[role="dialog"]')).toBeNull();
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
		expect(queuedItem()).toMatchObject({ status: "success", outcome: "filled" });
	});

	it("leaves a Swap opened again during the request open when the page unmounts", async () => {
		mocks.submitOrder.mockImplementationOnce(() => new Promise(() => {}));
		act(() => confirm().click());
		mocks.opening = "swap:reopened";
		act(() => root.render(createElement(SpotSwapModal)));
		act(() => root.render(null));
		expect(mocks.closeSwap).not.toHaveBeenCalled();
	});

	it("leaves an unsubmitted Swap to the store when the page unmounts", () => {
		act(() => root.render(null));
		expect(mocks.closeSwap).not.toHaveBeenCalled();
	});

	it.each([
		["blocked", "failed"],
		["reconciling", "confirming"],
	] as const)("keeps a %s submission in the same notification task", async (state, status) => {
		mocks.submitOrder.mockImplementationOnce(async (_params: unknown, options: { queueId: string }) => {
			if (state === "reconciling") updateOrderQueueItem(options.queueId, { status: "confirming" });
			return { state };
		});
		await act(async () => confirm().click());
		expect(queuedItem()).toMatchObject({ status });
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
	});

	it("does not describe a partial fill as complete", async () => {
		mocks.submitOrder.mockImplementationOnce(() => Promise.resolve(filledResponse("1")));
		await act(async () => confirm().click());
		const item = queuedItem();
		expect(item).toMatchObject({ status: "partial", children: [{ status: "partial", filledSize: "1" }] });
		if (!item) throw new Error("Expected the swap notification");
		expect(getOrderNotificationGlyph(item).id).toBe("partial");
		const copy = getOrderNotificationCopy(item, (descriptor) => i18n._(descriptor), getNumberFormatters());
		expect(copy.summary).toMatch(/ · Partially filled$/);
		expect(copy.count).toBeUndefined();
	});

	it.each([
		[
			new Error("Order could not immediately match against any resting orders"),
			{ kind: "spot-swap", code: "no-liquidity" },
		],
		[spotBalanceRejection(), { kind: "exchange-error", entries: [{ index: 0, text: SPOT_BALANCE_REJECTION }] }],
		[
			new OrderBatchResolutionError({
				status: "rejected",
				totalCount: 1,
				acceptedCount: 0,
				rejectedCount: 1,
				errors: [{ text: "A rejection the terminal does not know yet" }],
			}),
			{ kind: "exchange-error", entries: [{ text: "A rejection the terminal does not know yet" }] },
		],
		[new Error("Swap request no longer matches the quote"), { kind: "spot-swap", code: "failed" }],
		["not an error", { kind: "spot-swap", code: "failed" }],
	])("keeps a stable semantic error in the failed task: %s", async (cause, error) => {
		mocks.submitOrder.mockRejectedValueOnce(cause);
		await act(async () => confirm().click());
		expect(queuedItem()).toMatchObject({ status: "failed", error });
		expect(mocks.closeSwap).toHaveBeenCalledOnce();
	});
});

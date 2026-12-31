/** @vitest-environment jsdom */

import { createHash } from "node:crypto";
import { i18n } from "@lingui/core";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LimitClosePositionTarget } from "@/components/trade/positions/position-dialog-types";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	actionButtonProps: null as Record<string, unknown> | null,
	adaptiveProps: null as Record<string, unknown> | null,
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	error: null as string | null,
	hip3Required: false,
	isMobile: false,
	isPending: false,
	isReconciling: false,
	isResolving: false,
	livePosition: {
		szi: "2.5",
		entryPx: "100",
		unrealizedPnl: "2.5",
	} as { szi: string; entryPx: string; unrealizedPnl: string } | null,
	marketInfo: {
		markPx: "101" as string | undefined,
		midPx: "100.5" as string | null | undefined,
		shortName: "BTC",
		kind: undefined as string | undefined,
		quoteToken: undefined as { displayName: string } | undefined,
		markPriceStatus: "success" as "idle" | "loading" | "success" | "stale" | "error",
		markPriceReceivedAt: Date.now() as number | undefined,
		midPriceReceivedAt: Date.now() as number | undefined,
	},
	numberInputs: new Map<string, Record<string, unknown>>(),
	phase: "idle" as "idle" | "validating" | "submitting" | "reconciling",
	positionHasError: false,
	positionIsLoading: false,
	positionIsStale: false,
	priceInputProps: null as Record<string, unknown> | null,
	resetError: vi.fn(),
	sliderProps: null as Record<string, unknown> | null,
	submit: vi.fn(),
	submitTarget: null as Record<string, unknown> | null,
	toastError: vi.fn(),
	toastInfo: vi.fn(),
	toastSuccess: vi.fn(),
	toastWarning: vi.fn(),
}));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => {
		testState.adaptiveProps = props;
		return createElement("div", { "data-testid": "adaptive-modal" }, children);
	},
	Button: ({ children, variant: _variant, intent: _intent, size: _size, ...props }: Record<string, unknown>) =>
		createElement("button", { type: "button", ...props }, children as ReactNode),
	ModalContent: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("div", props, children),
	ModalDescription: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("p", props, children),
	ModalFooter: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("footer", props, children),
	ModalHeader: ({ children, divider: _divider, ...props }: { children: ReactNode; divider?: boolean }) =>
		createElement("header", props, children),
	ModalTitle: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("h2", props, children),
}));

vi.mock("@/components/ui/number-input", () => ({
	NumberInput: (props: Record<string, unknown>) => {
		const ariaLabel = String(props["aria-label"]);
		testState.numberInputs.set(ariaLabel, props);
		return createElement("input", {
			"aria-label": ariaLabel,
			"aria-describedby": props["aria-describedby"],
			"aria-invalid": props["aria-invalid"],
			value: String(props.value ?? ""),
			disabled: Boolean(props.disabled),
			onChange: props.onChange,
			onBlur: props.onBlur,
		});
	},
}));

vi.mock("@/components/ui/price-input", () => ({
	PriceInput: (props: Record<string, unknown>) => {
		testState.priceInputProps = props;
		return createElement("input", {
			id: props.id,
			"aria-label": "Limit Price",
			"aria-describedby": props["aria-describedby"],
			"aria-invalid": props["aria-invalid"],
			value: String(props.value ?? ""),
			disabled: Boolean(props.disabled),
			onChange: props.onChange,
			onBlur: props.onBlur,
		});
	},
}));

vi.mock("@/components/trade/components/trade-size-slider", () => ({
	TradeSizeSlider: (props: Record<string, unknown>) => {
		testState.sliderProps = props;
		return createElement("div", {
			role: "slider",
			"aria-label": props.ariaLabel,
			"aria-valuenow": props.value,
			"aria-valuetext": props.ariaValueText,
			"aria-disabled": props.disabled,
		});
	},
}));

vi.mock("@/components/trade/components/trading-action-button", () => ({
	TradingActionButton: (props: { children: ReactNode; onClick: () => void } & Record<string, unknown>) => {
		testState.actionButtonProps = props;
		return createElement(
			"button",
			{
				type: "button",
				"data-testid": "submit",
				disabled: Boolean(props.disabled),
				onClick: props.onClick,
			},
			props.children,
		);
	},
}));

vi.mock("@/components/trade/components/hip3-deployer-disclaimer", () => ({
	Hip3DeployerDisclaimer: ({ open, exit, onExit }: { open: boolean; exit: string; onExit: () => void }) =>
		createElement(
			"button",
			{ type: "button", "data-testid": "hip3-cancel", "data-open": String(open), "data-exit": exit, onClick: onExit },
			"HIP-3",
		),
}));

vi.mock("@/hooks/trade/use-hip3-disclaimer", () => ({
	useHip3DisclaimerRequirement: () => ({
		isRequired: testState.hip3Required,
		dex: testState.hip3Required ? "xyz" : undefined,
		documentationUrl: undefined,
	}),
}));

vi.mock("@/hooks/trade/use-position-limit-close-submit", () => ({
	usePositionLimitCloseSubmit: (target: Record<string, unknown>) => {
		testState.submitTarget = target;
		return {
			submit: testState.submit,
			phase: testState.phase,
			isPending: testState.isPending,
			isReconciling: testState.isReconciling,
			error: testState.error,
			resetError: testState.resetError,
		};
	},
}));

vi.mock("@/hooks/use-mobile", () => ({
	useIsMobile: () => testState.isMobile,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		isResolving: testState.isResolving,
		walletAddress: testState.isResolving ? undefined : "0x1111111111111111111111111111111111111111",
		connectedWalletAddress: "0x1111111111111111111111111111111111111111",
		walletConnected: !testState.isResolving,
	}),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({
		clientKey: testState.clientKey,
		env: testState.env,
	}),
	useMarketsInfo: () => ({ getMarketInfo: () => testState.marketInfo }),
	useUserPositions: () => ({
		getPosition: () => testState.livePosition,
		isLoading: testState.positionIsLoading,
		hasError: testState.positionHasError,
		isStale: testState.positionIsStale,
	}),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => "en-US",
}));

vi.mock("sonner", () => ({
	toast: {
		error: testState.toastError,
		info: testState.toastInfo,
		success: testState.toastSuccess,
		warning: testState.toastWarning,
	},
}));

import { PositionLimitCloseModal } from "@/components/trade/positions/position-limit-close-modal";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const position: LimitClosePositionTarget = {
	owner: "0x1111111111111111111111111111111111111111",
	env: "Mainnet",
	coin: "BTC",
	dex: "",
	assetId: 0,
	signedPositionSize: "2.5",
	entryPx: "100",
	markPx: "101",
	szDecimals: 4,
	marginMode: "cross",
};

const SESSION_ID = "limit-close:1";

describe("PositionLimitCloseModal", () => {
	let container: HTMLDivElement;
	let root: Root;
	let onSessionEnd: ReturnType<typeof vi.fn<(sessionId: string) => void>>;

	function render() {
		renderSession({ sessionId: SESSION_ID, position: { ...position } });
	}

	function renderSession(session: { sessionId: string; position: typeof position } | null) {
		act(() => {
			root.render(createElement(PositionLimitCloseModal, { session, onSessionEnd }));
		});
	}

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		onSessionEnd = vi.fn<(sessionId: string) => void>();
		testState.actionButtonProps = null;
		testState.adaptiveProps = null;
		testState.clientKey = "0x1111111111111111111111111111111111111111";
		testState.env = "Mainnet";
		testState.error = null;
		testState.hip3Required = false;
		testState.isMobile = false;
		testState.isPending = false;
		testState.isReconciling = false;
		testState.isResolving = false;
		testState.livePosition = { szi: "2.5", entryPx: "100", unrealizedPnl: "2.5" };
		testState.marketInfo.markPx = "101";
		testState.marketInfo.midPx = "100.5";
		testState.marketInfo.shortName = "BTC";
		testState.marketInfo.kind = undefined;
		testState.marketInfo.quoteToken = undefined;
		testState.marketInfo.markPriceStatus = "success";
		testState.marketInfo.markPriceReceivedAt = Date.now();
		testState.marketInfo.midPriceReceivedAt = Date.now();
		testState.numberInputs.clear();
		testState.phase = "idle";
		testState.positionHasError = false;
		testState.positionIsLoading = false;
		testState.positionIsStale = false;
		testState.priceInputProps = null;
		testState.resetError.mockReset();
		testState.sliderProps = null;
		testState.submit.mockReset().mockResolvedValue({ state: "confirmed", result: {} });
		testState.submitTarget = null;
		testState.toastError.mockReset();
		testState.toastInfo.mockReset();
		testState.toastSuccess.mockReset();
		testState.toastWarning.mockReset();
	});

	function enterPrice(value: string) {
		act(() => {
			(testState.priceInputProps?.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
		});
	}

	function getSummaryValue(label: string): HTMLElement | null {
		const summary = container.querySelector<HTMLElement>('[data-testid="position-limit-close-summary"]');
		const labelElement = [...(summary?.querySelectorAll<HTMLElement>("span") ?? [])].find(
			(element) => element.textContent === label,
		);
		return labelElement?.parentElement?.querySelectorAll<HTMLElement>("span").item(1) ?? null;
	}

	function expectPositionValuesPlaceholder() {
		expect(getSummaryValue("Entry price")?.textContent).toBe("-");
		const pnl = getSummaryValue("Estimated PnL");
		expect(pnl?.textContent).toBe("-");
		expect(pnl?.className).not.toContain("text-market-close-success");
		expect(pnl?.className).not.toContain("text-market-close-danger");
		expect(getSummaryValue("Mark price")?.textContent).toBe("$101.00");
	}

	function getSubmitButton(): HTMLButtonElement {
		const button = container.querySelector<HTMLButtonElement>('[data-testid="submit"]');
		if (!button) throw new Error("Expected the submit button");
		return button;
	}

	function holdSubmission(): (outcome: Record<string, unknown>) => void {
		let settle: (outcome: Record<string, unknown>) => void = () => {};
		testState.submit.mockImplementation(
			() =>
				new Promise((resolve) => {
					settle = resolve;
				}),
		);
		return (outcome) => settle(outcome);
	}

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("shows a sizing error in the active language after a language switch", () => {
		render();
		act(() => {
			(testState.numberInputs.get("Close size")?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "5" },
			});
		});
		const alert = container.querySelector<HTMLElement>('[role="alert"]');
		expect(alert?.textContent).toBe("Close size exceeds current position");

		act(() =>
			i18n.loadAndActivate({
				locale: "zh",
				messages: {
					[createHash("sha256").update("Close size exceeds current position\x1f").digest("base64").slice(0, 6)]:
						"平仓数量超过当前仓位",
				},
			}),
		);

		expect(container.querySelector('[role="alert"]')).toBe(alert);
		expect(alert?.textContent).toBe("平仓数量超过当前仓位");
	});

	it("binds the submit target to the account and network the session was opened for", () => {
		testState.clientKey = "disconnected";
		testState.env = "Testnet";
		render();
		expect(testState.submitTarget).toMatchObject({
			owner: "0x1111111111111111111111111111111111111111",
			env: "Mainnet",
		});
	});

	it("reports the confirmed session to the host before the request settles", async () => {
		const settle = holdSubmission();
		const onSessionSubmit = vi.fn();
		act(() => {
			root.render(
				createElement(PositionLimitCloseModal, {
					session: { sessionId: SESSION_ID, position: { ...position } },
					onSessionEnd,
					onSessionSubmit,
				}),
			);
		});
		enterPrice("102");
		await act(async () => getSubmitButton().click());
		expect(onSessionSubmit).toHaveBeenCalledWith(SESSION_ID);
		expect(onSessionEnd).not.toHaveBeenCalled();
		await act(async () => settle({ state: "confirmed", result: {} }));
		expect(onSessionEnd).toHaveBeenCalledWith(SESSION_ID);
	});

	it("reuses the desktop close shell and renders limit-specific price and GTC semantics", () => {
		render();

		expect(testState.adaptiveProps).toMatchObject({
			presentation: "modal",
			dismissible: true,
			showClose: true,
			showHandle: false,
		});
		expect(testState.adaptiveProps?.className).toContain("min-[1001px]:max-w-[27.5rem]");
		expect(testState.submitTarget).toEqual({
			owner: "0x1111111111111111111111111111111111111111",
			env: "Mainnet",
			coin: "BTC",
			dex: "",
			assetId: 0,
			szDecimals: 4,
			signedPositionSize: "2.5",
			marginMode: "cross",
		});
		expect(testState.priceInputProps).toMatchObject({ value: "", midPrice: "100.5", maxAllowedDecimals: 2 });
		expect(container.querySelector('[data-testid="position-limit-close-summary"]')?.textContent).toContain(
			"Estimated PnL-",
		);
		expect(container.textContent).toContain("Order will rest until filled or canceled.");
		expect(container.querySelector('input[type="checkbox"]')).toBeNull();
		expect(testState.actionButtonProps?.holdDurationMs).toBeUndefined();
		expect(testState.actionButtonProps?.requireReadyConfirmation).toBe(true);
	});

	it("writes a HIP-3 position's estimated PnL in its collateral and its prices without dollars", () => {
		testState.marketInfo.shortName = "GOLD";
		testState.marketInfo.kind = "builderPerp";
		testState.marketInfo.quoteToken = { displayName: "USDH" };
		renderSession({ sessionId: SESSION_ID, position: { ...position, coin: "xyz:GOLD", dex: "xyz" } });
		enterPrice("110");

		const summary = container.querySelector('[data-testid="position-limit-close-summary"]')?.textContent;
		expect(summary).toContain("Estimated PnL+25.00 USDH");
		expect(summary).toContain("Entry price100.00");
		expect(summary).toContain("Mark price101.00");
		expect(summary).not.toContain("$");
	});

	it("starts blank and never auto-overwrites the user's price", () => {
		testState.marketInfo.markPriceStatus = "stale";
		render();

		expect(testState.priceInputProps).toMatchObject({ value: "", midPrice: undefined });
		expect(testState.priceInputProps?.onMidClick).toBeUndefined();
		expect(container.querySelector('[data-testid="position-limit-close-summary"]')?.textContent).toContain(
			"Mark price$101",
		);
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);

		testState.marketInfo.markPriceStatus = "success";
		testState.marketInfo.markPx = "102";
		testState.marketInfo.midPx = "101.5";
		testState.marketInfo.markPriceReceivedAt = Date.now();
		testState.marketInfo.midPriceReceivedAt = Date.now();
		render();
		expect(testState.priceInputProps?.value).toBe("");

		act(() => {
			(testState.priceInputProps?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "99" },
			});
		});
		testState.marketInfo.markPx = "103";
		testState.marketInfo.midPx = "102.5";
		testState.marketInfo.markPriceReceivedAt = Date.now();
		testState.marketInfo.midPriceReceivedAt = Date.now();
		render();

		expect(testState.priceInputProps).toMatchObject({ value: "99", midPrice: "102.5" });
	});

	it("does not substitute mark price for an unavailable Mid shortcut", () => {
		testState.marketInfo.midPriceReceivedAt = undefined;
		render();

		expect(testState.priceInputProps).toMatchObject({ value: "", midPrice: undefined });
		expect(testState.priceInputProps?.onMidClick).toBeUndefined();
	});

	it("uses the terminal mobile breakpoint presentation", () => {
		testState.isMobile = true;
		render();

		expect(testState.adaptiveProps).toMatchObject({
			presentation: "drawer",
			dismissible: true,
			showClose: true,
			showHandle: true,
		});
		const titleRow = container.querySelector("h2")?.parentElement;
		expect(titleRow?.children).toHaveLength(1);
		expect(titleRow?.className).not.toContain("pe-10");
		expect(container.querySelector('[data-testid="position-limit-close-summary"]')?.textContent).toContain("2.5000");
	});

	it("keeps price text while editing and links quantity, percentage, chips, and slider through one intent", () => {
		render();
		const priceInput = container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]');

		act(() => {
			priceInput?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "" }));
			(testState.priceInputProps?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "123.456" },
			});
		});
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("123.456");

		act(() => (testState.priceInputProps?.onBlur as () => void)());
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("123.46");

		act(() => {
			(testState.numberInputs.get("Close size")?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "1.25" },
			});
		});
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close percentage"]')?.value).toBe("50");

		expect(container.querySelectorAll("button[aria-pressed]")).toHaveLength(0);
		act(() => {
			(testState.numberInputs.get("Close percentage")?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "75" },
			});
		});
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("1.8750");

		act(() => (testState.sliderProps?.onPercentChange as (value: number) => void)(25));
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("0.6250");
		expect(container.querySelector('[role="slider"]')?.getAttribute("aria-valuetext")).toBe("25%");
	});

	it("closes at the click, submits exact strings once and leaves order feedback to the submit hook", async () => {
		const settle = holdSubmission();
		render();
		enterPrice("101");

		await act(async () => getSubmitButton().click());
		expect(testState.submit).toHaveBeenCalledExactlyOnceWith({ price: "101", size: "2.5" });
		expect(testState.adaptiveProps?.open).toBe(false);
		expect(onSessionEnd).not.toHaveBeenCalled();
		expect(testState.toastSuccess).not.toHaveBeenCalled();

		await act(async () => getSubmitButton().click());
		act(() => (testState.adaptiveProps?.onOpenChange as (open: boolean) => void)(false));
		expect(testState.submit).toHaveBeenCalledTimes(1);
		expect(onSessionEnd).not.toHaveBeenCalled();

		await act(async () => settle({ state: "confirmed", result: {} }));
		expect(testState.toastSuccess).not.toHaveBeenCalled();
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
	});

	it("submits once when the submit control is activated twice in the same tick", async () => {
		render();
		enterPrice("101");
		await act(async () => {
			const onClick = testState.actionButtonProps?.onClick as () => Promise<void>;
			void onClick();
			void onClick();
		});
		expect(testState.submit).toHaveBeenCalledTimes(1);
	});

	it.each(["cancel", "commit", "no-move"])(
		"ignores confirm during a slider gesture ending with %s without greying the button",
		async (ending) => {
			render();
			act(() => {
				(testState.priceInputProps?.onChange as (event: { target: { value: string } }) => void)({
					target: { value: "101" },
				});
				(testState.numberInputs.get("Close size")?.onChange as (event: { target: { value: string } }) => void)({
					target: { value: "1.0000" },
				});
			});
			const submitBeforeStart = testState.actionButtonProps?.onClick as () => void;
			const getSubmitButton = () => container.querySelector<HTMLButtonElement>('[data-testid="submit"]');
			const isLocked = () => (testState.actionButtonProps?.isActivationLocked as () => boolean)();
			expect(isLocked()).toBe(false);

			act(() => {
				(testState.sliderProps?.onPercentInteractionStart as () => void)();
				submitBeforeStart();
			});
			await act(async () => {
				getSubmitButton()?.click();
			});
			expect(testState.submit).not.toHaveBeenCalled();
			expect(testState.actionButtonProps?.disabled).toBe(false);
			expect(isLocked()).toBe(true);
			expect(testState.sliderProps?.disabled).toBe(false);

			if (ending !== "no-move") {
				act(() => (testState.sliderProps?.onPercentChange as (value: number) => void)(75));
				await act(async () => {
					getSubmitButton()?.click();
				});
				act(() => {
					const callback = ending === "cancel" ? "onPercentCancel" : "onPercentCommit";
					(testState.sliderProps?.[callback] as (value: number) => void)(75);
				});
				if (ending === "cancel") {
					expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("1.0000");
				}
				await act(async () => {
					getSubmitButton()?.click();
				});
				expect(testState.submit).not.toHaveBeenCalled();
				expect(testState.actionButtonProps?.disabled).toBe(false);
			}

			act(() => (testState.sliderProps?.onPercentInteractionEnd as () => void)());
			expect(testState.actionButtonProps?.disabled).toBe(false);
			expect(isLocked()).toBe(false);
			expect(testState.submit).not.toHaveBeenCalled();

			await act(async () => {
				getSubmitButton()?.click();
			});
			expect(testState.submit).toHaveBeenCalledTimes(1);
			expect(testState.submit).toHaveBeenCalledWith({
				price: "101",
				size: ending === "commit" ? "1.875" : "1",
			});
		},
	);

	it("includes the live account and network in the slider identity and rejects the old drag", () => {
		render();
		const previousIdentity = testState.sliderProps?.interactionIdentity;
		act(() => (testState.sliderProps?.onPercentInteractionStart as () => void)());
		testState.clientKey = "0x2222222222222222222222222222222222222222";
		testState.env = "Testnet";
		render();
		expect(testState.sliderProps?.interactionIdentity).not.toBe(previousIdentity);
		expect(testState.sliderProps?.interactionIdentity).toContain(testState.clientKey);
		expect(testState.sliderProps?.interactionIdentity).toContain("Testnet");
		act(() => {
			(testState.sliderProps?.onPercentCommit as (value: number) => void)(75);
			(testState.sliderProps?.onPercentInteractionEnd as () => void)();
		});
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("2.5000");
	});

	it("normalizes the Mid shortcut to the exact protocol price before displaying or submitting", async () => {
		testState.marketInfo.midPx = "123.4567";
		render();

		act(() => (testState.priceInputProps?.onMidClick as (value: string) => void)("123.4567"));
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("123.46");

		await act(async () => {
			container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.click();
		});
		expect(testState.submit).toHaveBeenCalledWith({ price: "123.46", size: "2.5" });
	});

	it("asks for a price only after the press that left the field is released", () => {
		vi.useFakeTimers();
		try {
			render();
			const blur = () => act(() => (testState.priceInputProps?.onBlur as () => void)());
			const press = (type: string) => act(() => void window.dispatchEvent(new MouseEvent(type, { button: 0 })));

			press("pointerdown");
			press("mousedown");
			blur();
			expect(container.textContent).not.toContain("Enter limit price");
			press("pointerup");
			press("mouseup");
			expect(container.textContent).not.toContain("Enter limit price");
			act(() => void vi.runAllTimers());
			expect(container.textContent).toContain("Enter limit price");
			expect(testState.priceInputProps?.["aria-invalid"]).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("asks for a price at once when the keyboard leaves the field", () => {
		render();
		act(() => (testState.priceInputProps?.onBlur as () => void)());
		expect(container.textContent).toContain("Enter limit price");
	});

	it("holds the size message for the length of a slider gesture and keeps validating underneath", () => {
		testState.livePosition = { szi: "0.005", entryPx: "100", unrealizedPnl: "0" };
		render();
		enterPrice("101");
		const message = "Close size is below market precision";
		const slide = (value: number) =>
			act(() => (testState.sliderProps?.onPercentChange as (value: number) => void)(value));

		act(() => (testState.sliderProps?.onPercentInteractionStart as () => void)());
		slide(1);
		expect(container.textContent).not.toContain(message);
		expect(testState.sliderProps?.ariaDescribedBy).toBeUndefined();
		expect(testState.sliderProps?.ariaInvalid).toBe(true);
		expect(testState.actionButtonProps?.disabled).toBe(true);
		act(() => (testState.sliderProps?.onPercentInteractionEnd as () => void)());
		expect(container.textContent).toContain(message);

		act(() => (testState.sliderProps?.onPercentInteractionStart as () => void)());
		slide(50);
		expect(container.textContent).toContain(message);
		expect(testState.actionButtonProps?.disabled).toBe(false);
		act(() => (testState.sliderProps?.onPercentInteractionEnd as () => void)());
		expect(container.textContent).not.toContain(message);
	});

	it("keeps a closed position's message live during a slider gesture", () => {
		render();
		act(() => (testState.sliderProps?.onPercentInteractionStart as () => void)());
		testState.livePosition = { szi: "0", entryPx: "100", unrealizedPnl: "0" };
		render();
		expect(container.textContent).toContain("This position is no longer open.");
	});

	it("keeps a legal typed price as typed on blur and pads a price the tick rounds", () => {
		render();
		const priceValue = () => container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value;
		const blur = () => act(() => (testState.priceInputProps?.onBlur as () => void)());

		enterPrice("100.5");
		blur();
		expect(priceValue()).toBe("100.5");
		enterPrice("100.499");
		blur();
		expect(priceValue()).toBe("100.50");
	});

	it("keeps the Mid shortcut's trailing zeros after the price field loses focus", async () => {
		testState.marketInfo.midPx = "100.5";
		render();
		const priceValue = () => container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value;

		act(() => (testState.priceInputProps?.onMidClick as (value: string) => void)("100.5"));
		expect(priceValue()).toBe("100.50");
		act(() => (testState.priceInputProps?.onBlur as () => void)());
		expect(priceValue()).toBe("100.50");

		await act(async () => {
			container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.click();
		});
		expect(testState.submit).toHaveBeenCalledWith({ price: "100.50", size: "2.5" });
	});

	it.each([
		{ state: "reconciling", submissionId: "submission-1" },
		{ state: "blocked" },
		{ state: "confirmed", result: {} },
	] as const)("leaves %o feedback to its submit hook without a duplicate toast", async (outcome) => {
		testState.submit.mockResolvedValue({ ...outcome });
		render();
		enterPrice("101");
		await act(async () => getSubmitButton().click());

		for (const name of ["toastError", "toastInfo", "toastSuccess", "toastWarning"] as const) {
			expect(testState[name]).not.toHaveBeenCalled();
		}
		expect(testState.adaptiveProps?.open).toBe(false);
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
	});

	it("ends a failed submission without duplicating feedback", async () => {
		testState.submit.mockRejectedValue(new Error("Trading data changed"));
		render();
		enterPrice("101");
		await act(async () => getSubmitButton().click());

		expect(testState.toastError).not.toHaveBeenCalled();
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
	});

	it.each(["validating", "submitting", "reconciling"] as const)("never shows the %s phase in the dialog", (phase) => {
		testState.phase = phase;
		testState.isPending = phase !== "reconciling";
		testState.isReconciling = phase === "reconciling";
		testState.error = "Order submitted. Confirming exchange status; do not retry.";
		render();
		expect(getSubmitButton().textContent).toBe("Place Limit Close");
		expect(testState.adaptiveProps).toMatchObject({ open: true, dismissible: true, showClose: true });
		expect(container.textContent).not.toContain("Confirming exchange status");
		expect(container.textContent).not.toContain("Closing this dialog will not cancel it.");
	});

	it("fails closed when the live position is loading, stale or changes direction", () => {
		render();
		enterPrice("110");
		expect(getSummaryValue("Entry price")?.textContent).toBe("$100.00");
		expect(getSummaryValue("Estimated PnL")?.textContent).toBe("+$25.00");

		testState.positionIsLoading = true;
		render();
		expect(container.querySelector('[role="status"], [role="alert"], .animate-spin')).toBeNull();
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);
		expect(testState.sliderProps).toMatchObject({ paused: true, disabled: false });
		expectPositionValuesPlaceholder();

		testState.livePosition = null;
		render();
		expectPositionValuesPlaceholder();
		testState.livePosition = { szi: "2.5", entryPx: "100", unrealizedPnl: "2.5" };

		testState.positionIsLoading = false;
		testState.positionIsStale = true;
		render();
		expect(container.textContent).not.toContain("Live position data is stale");
		expect(container.querySelector('[role="status"], [role="alert"], .animate-spin')).toBeNull();
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);
		expect(testState.sliderProps).toMatchObject({ paused: true, disabled: false });
		expectPositionValuesPlaceholder();

		testState.positionIsStale = false;
		testState.positionHasError = true;
		render();
		expect(container.querySelector('[role="status"], [role="alert"], .animate-spin')).toBeNull();
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);
		expectPositionValuesPlaceholder();

		testState.positionHasError = false;
		testState.livePosition = null;
		render();
		expect(container.querySelector('[role="alert"]')?.textContent).toContain("This position is no longer open");
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);
		expectPositionValuesPlaceholder();

		testState.livePosition = { szi: "-2.5", entryPx: "90", unrealizedPnl: "2.5" };
		render();
		expect(container.querySelector('[role="alert"]')?.textContent).toContain("This position changed sides");
		expect(container.querySelector('[role="alert"]')?.getAttribute("aria-live")).toBe("assertive");
		expect(container.querySelector('[role="status"], .animate-spin')).toBeNull();
		expect(container.querySelector<HTMLButtonElement>('[data-testid="submit"]')?.disabled).toBe(true);
		expect(testState.sliderProps).toMatchObject({ paused: false, disabled: true });
		expectPositionValuesPlaceholder();
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("110");
	});

	it("neither says the position is gone nor enables anything while the wallet session resolves, and keeps the drafts", () => {
		render();
		enterPrice("110");
		act(() => {
			(testState.numberInputs.get("Close size")?.onChange as (event: { target: { value: string } }) => void)({
				target: { value: "1.25" },
			});
		});
		expect(getSubmitButton().disabled).toBe(false);
		const settledIdentity = testState.sliderProps?.interactionIdentity;

		testState.isResolving = true;
		testState.clientKey = "disconnected";
		testState.livePosition = null;
		render();

		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(container.textContent).not.toContain("This position is no longer open");
		expect(getSubmitButton().disabled).toBe(true);
		expect(testState.sliderProps).toMatchObject({ paused: true, disabled: false });
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.disabled).toBe(true);
		expect(testState.numberInputs.get("Close size")?.disabled).toBe(true);
		expect(testState.sliderProps?.interactionIdentity).toBe(settledIdentity);
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("110");
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("1.25");

		testState.isResolving = false;
		testState.clientKey = "0x1111111111111111111111111111111111111111";
		testState.livePosition = { szi: "2.5", entryPx: "100", unrealizedPnl: "2.5" };
		render();

		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(testState.sliderProps?.interactionIdentity).toBe(settledIdentity);
		expect(testState.sliderProps).toMatchObject({ paused: false, disabled: false });
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("110");
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.disabled).toBe(false);
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Close size"]')?.value).toBe("1.25");
		expect(testState.numberInputs.get("Close size")?.disabled).toBe(false);
		expect(getSubmitButton().disabled).toBe(false);
	});

	it("says the position is gone once the wallet session settles without it", () => {
		render();
		enterPrice("110");

		testState.isResolving = true;
		testState.clientKey = "disconnected";
		testState.livePosition = null;
		render();
		expect(container.querySelector('[role="alert"]')).toBeNull();

		testState.isResolving = false;
		testState.clientKey = "0x1111111111111111111111111111111111111111";
		render();
		expect(container.querySelector('[role="alert"]')?.textContent).toContain("This position is no longer open");
		expect(getSubmitButton().disabled).toBe(true);
		expect(container.querySelector<HTMLInputElement>('input[aria-label="Limit Price"]')?.value).toBe("110");
	});

	it("shows the target HIP-3 disclaimer before mounting the order controller", () => {
		testState.hip3Required = true;
		render();

		expect(testState.submitTarget).toBeNull();
		const disclaimer = container.querySelector<HTMLButtonElement>('[data-testid="hip3-cancel"]');
		expect(disclaimer?.getAttribute("data-exit")).toBe("cancel");
		expect(disclaimer?.getAttribute("data-open")).toBe("true");
		act(() => disclaimer?.click());
		expect(onSessionEnd).toHaveBeenCalledWith(SESSION_ID);
	});

	it("captures owner and environment before the HIP-3 disclaimer can switch accounts", () => {
		vi.useFakeTimers();
		try {
			testState.hip3Required = true;
			render();
			expect(testState.submitTarget).toBeNull();

			testState.clientKey = "0x2222222222222222222222222222222222222222";
			testState.env = "Testnet";
			testState.hip3Required = false;
			render();
			expect(container.querySelector('[data-testid="hip3-cancel"]')?.getAttribute("data-open")).toBe("false");
			expect(testState.submitTarget).toBeNull();

			act(() => {
				vi.advanceTimersByTime(250);
			});
			expect(container.querySelector('[data-testid="hip3-cancel"]')).toBeNull();
			expect(testState.submitTarget).toMatchObject({
				owner: "0x1111111111111111111111111111111111111111",
				env: "Mainnet",
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps the dialog mounted closed for its exit transition and never submits while closing", async () => {
		vi.useFakeTimers();
		try {
			render();
			enterPrice("101");
			expect(testState.adaptiveProps?.open).toBe(true);
			expect(getSubmitButton().disabled).toBe(false);

			renderSession(null);
			expect(container.querySelector('[data-testid="adaptive-modal"]')).not.toBeNull();
			expect(testState.adaptiveProps?.open).toBe(false);
			expect(getSubmitButton().disabled).toBe(true);
			await act(async () => getSubmitButton().click());
			expect(testState.submit).not.toHaveBeenCalled();

			act(() => {
				vi.advanceTimersByTime(250);
			});
			expect(container.querySelector('[data-testid="adaptive-modal"]')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it("fades the HIP-3 disclaimer out after its Cancel ends the session", () => {
		vi.useFakeTimers();
		try {
			testState.hip3Required = true;
			render();
			act(() => container.querySelector<HTMLButtonElement>('[data-testid="hip3-cancel"]')?.click());
			expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);

			renderSession(null);
			expect(container.querySelector('[data-testid="hip3-cancel"]')?.getAttribute("data-open")).toBe("false");
			expect(testState.submitTarget).toBeNull();

			act(() => {
				vi.advanceTimersByTime(250);
			});
			expect(container.querySelector('[data-testid="hip3-cancel"]')).toBeNull();
			expect(testState.submitTarget).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});

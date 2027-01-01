// @vitest-environment jsdom

import { act, type ReactNode, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeverageModal } from "@/components/trade/tradebox/leverage-modal";
import { MarginModeModal } from "@/components/trade/tradebox/margin-mode-modal";
import { useAssetLeverage } from "@/hooks/trade/use-asset-leverage";
import { clearFeedback } from "./harness/order-feedback";
import { createI18nRoot } from "./harness/react";

const { OWNER, mocks } = vi.hoisted(() => {
	const OWNER = "0x1111111111111111111111111111111111111111";
	return {
		OWNER,
		mocks: {
			updateLeverage: vi.fn(),
			reset: vi.fn(),
			setMarginMode: vi.fn(),
			assetData: { coin: "ETH", user: OWNER, leverage: { type: "cross", value: 10 } },
			market: { kind: "perp", name: "ETH", assetId: 1, maxLeverage: 40 },
			receivedAt: 0,
		},
	};
});

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	useMarginMode: () => "cross",
	useNetwork: () => "mainnet",
	useGlobalSettingsActions: () => ({ setMarginMode: mocks.setMarginMode }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	getMarketCapabilities: () => ({ isOnlyIsolated: false, allowsCrossMargin: true }),
	useExchange: (_method: string, options?: { executionGuard?: (params: unknown) => void }) => ({
		mutateAsync: async (params: unknown) => {
			options?.executionGuard?.(params);
			return mocks.updateLeverage(params);
		},
		isPending: false,
		error: null,
		reset: mocks.reset,
	}),
	useHyperliquid: () => ({ clientKey: OWNER, env: "Mainnet" }),
	useSelectedMarketInfo: () => ({ data: mocks.market }),
	useSubscription: () => ({
		data: mocks.assetData,
		status: "active",
		isStale: false,
		lastMessageAt: mocks.receivedAt,
	}),
	useUserPositions: () => ({
		getPosition: () => null,
		isLoading: false,
		hasError: false,
		isStale: false,
		receivedAt: mocks.receivedAt,
	}),
}));
vi.mock("@/components/trade/components/trading-action-button", () => ({
	TradingActionButton: ({
		children,
		disabled,
		isActivationLocked,
		onClick,
	}: {
		children: ReactNode;
		disabled?: boolean;
		isActivationLocked?: () => boolean;
		onClick: () => void;
	}) => (
		<button
			type="button"
			data-testid="confirm"
			disabled={disabled}
			onClick={() => {
				if (!isActivationLocked?.()) onClick();
			}}
		>
			{children}
		</button>
	),
}));

const MAX_LEVERAGE = 40;
const CONTROL_WIDTH = 390;

function DesktopLeverageDialog() {
	const leverage = useAssetLeverage();
	const [open, setOpen] = useState(true);
	return (
		<LeverageModal
			open={open}
			onOpenChange={setOpen}
			currentLeverage={leverage.currentLeverage}
			pendingLeverage={leverage.pendingLeverage}
			committedLeverage={leverage.committedLeverage}
			maxLeverage={leverage.maxLeverage}
			onPendingLeverageChange={leverage.setPendingLeverage}
			isUpdating={leverage.isUpdating}
			onApply={(value) => leverage.applyMarginAndLeverage(leverage.marginMode, value)}
		/>
	);
}

function MarginDialog({ presentation }: { presentation: "modal" | "drawer" }) {
	const leverage = useAssetLeverage(presentation === "drawer" ? "mobile" : "desktop");
	const [open, setOpen] = useState(true);
	return (
		<MarginModeModal
			open={open}
			onOpenChange={setOpen}
			presentation={presentation}
			mobileView={presentation === "drawer" ? "leverage" : undefined}
			currentMode={leverage.marginMode}
			currentLeverage={leverage.currentLeverage}
			pendingLeverage={leverage.pendingLeverage}
			committedLeverage={leverage.committedLeverage}
			maxLeverage={leverage.maxLeverage}
			onPendingLeverageChange={leverage.setPendingLeverage}
			hasPosition={leverage.hasPosition}
			positionStateReady={leverage.positionStateReady}
			allowsCrossMargin={leverage.allowsCrossMargin}
			allowsIsolatedMarginRemoval={leverage.allowsIsolatedMarginRemoval}
			isUpdating={leverage.isUpdating}
			showLeverage
			onApply={leverage.applyMarginAndLeverage}
		/>
	);
}

const SURFACES = [
	{ name: "desktop leverage dialog", render: () => <DesktopLeverageDialog /> },
	{ name: "margin mode dialog", render: () => <MarginDialog presentation="modal" /> },
	{ name: "phone leverage drawer", render: () => <MarginDialog presentation="drawer" /> },
];

describe.each(SURFACES)("rejected leverage text in the $name", ({ render }) => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(async () => {
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		mocks.receivedAt = Date.now();
		mocks.market = { kind: "perp", name: "ETH", assetId: 1, maxLeverage: MAX_LEVERAGE };
		mocks.assetData = { coin: "ETH", user: OWNER, leverage: { type: "cross", value: 10 } };
		mocks.updateLeverage.mockReset().mockResolvedValue({ status: "ok", response: { type: "default" } });
		clearFeedback();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		await act(async () => root.render(render()));
		expect(textInput().value).toBe("10");
		await act(async () => {
			await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body));
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		clearFeedback();
		vi.unstubAllGlobals();
	});

	function textInput(): HTMLInputElement {
		const input = document.querySelector<HTMLInputElement>('input[aria-label="Leverage"]:not([type="range"])');
		if (!input) throw new Error("Leverage input not rendered");
		return input;
	}

	function confirmButton(): HTMLButtonElement {
		const button = document.querySelector<HTMLButtonElement>('[data-testid="confirm"]');
		if (!button) throw new Error("Confirm button not rendered");
		return button;
	}

	function type(...texts: string[]) {
		act(() => textInput().focus());
		for (const text of texts) {
			act(() => {
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(textInput(), text);
				textInput().dispatchEvent(new Event("input", { bubbles: true }));
			});
		}
	}

	function showsRiskWarning(): boolean {
		return document.body.textContent?.includes("High leverage significantly increases liquidation risk") ?? false;
	}

	function press(key: string) {
		act(() => {
			textInput().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
		});
	}

	function pointer(target: EventTarget, type: string, leverage: number) {
		const clientX = ((leverage - 1) / (MAX_LEVERAGE - 1)) * CONTROL_WIDTH;
		const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX });
		Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
		act(() => void target.dispatchEvent(event));
	}

	function sliderThumb(): HTMLElement {
		const control = document.querySelector<HTMLElement>("[data-trade-slider-control]");
		const thumb = control?.querySelector<HTMLElement>("[data-trade-slider-thumb]");
		if (!control || !thumb) throw new Error("Leverage slider not rendered");
		control.getBoundingClientRect = () => new DOMRect(0, 0, CONTROL_WIDTH, 33);
		return thumb;
	}

	async function rerender() {
		await act(async () => root.render(render()));
	}

	async function changeAccountLeverage(value: number) {
		mocks.assetData = { ...mocks.assetData, leverage: { type: "cross", value } };
		mocks.receivedAt += 1;
		await rerender();
		expect(document.activeElement).toBe(textInput());
	}

	async function expectNothingToConfirm(leverage = "10") {
		expect(textInput().value).toBe(leverage);
		expect(textInput().getAttribute("aria-invalid")).toBe("false");
		expect(confirmButton().disabled).toBe(true);
		await act(async () => confirmButton().click());
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
	}

	async function expectConfirmSends(leverage: number) {
		expect(textInput().value).toBe(String(leverage));
		expect(confirmButton().disabled).toBe(false);
		await act(async () => confirmButton().click());
		expect(mocks.updateLeverage).toHaveBeenCalledExactlyOnceWith({ asset: 1, isCross: true, leverage });
	}

	it.each([
		["above the maximum", ["5", "50"]],
		["one above the maximum", ["4", "41"]],
		["deleted digit by digit", ["1", ""]],
	])("returns to the leverage before the edit on blur: %s", async (_label, texts) => {
		type(...texts);
		expect(confirmButton().disabled).toBe(true);
		act(() => textInput().blur());
		await expectNothingToConfirm();
	});

	it.each(["blur", "Escape"])("returns to the leverage before the first of several valid digits on %s", async (end) => {
		type("1", "12", "125");
		if (end === "blur") act(() => textInput().blur());
		else press(end);
		await expectNothingToConfirm();
	});

	it.each([
		["10", ["1", "12", "125"], false],
		["25", ["5", "50"], true],
	] as const)("keeps the risk warning as it is when rejected text from %sx ends", async (start, texts, warned) => {
		type(start);
		act(() => textInput().blur());
		type(...texts);
		expect(textInput().getAttribute("aria-invalid")).toBe("true");
		expect(showsRiskWarning()).toBe(warned);
		act(() => textInput().blur());
		expect(textInput().value).toBe(start);
		expect(showsRiskWarning()).toBe(warned);
	});

	it("commits the text again once it is corrected, and still remembers the leverage before the edit", async () => {
		type("1", "12", "125", "12");
		expect(confirmButton().disabled).toBe(false);
		type("125");
		act(() => textInput().blur());
		await expectNothingToConfirm();
	});

	it("confirms a leverage chosen earlier when the maximum drops while the text is rejected", async () => {
		type("25");
		act(() => textInput().blur());
		type("2", "");
		expect(confirmButton().disabled).toBe(true);
		mocks.market = { ...mocks.market, maxLeverage: 30 };
		await rerender();
		await expectConfirmSends(25);
	});

	it.each([
		["right after the text was rejected", ["1", "12", "125"], ["1255"]],
		["while the text was still valid", ["1", "12"], ["125"]],
		["and the text is corrected and rejected again", ["1", "12", "125"], ["12", "125"]],
	])("follows an account leverage that changes %s", async (_label, before, after) => {
		type(...before);
		await changeAccountLeverage(20);
		type(...after);
		act(() => textInput().blur());
		await expectNothingToConfirm("20");
	});

	it("keeps a leverage chosen earlier when the account leverage changes during a rejected text", async () => {
		type("25");
		act(() => textInput().blur());
		type("5", "50");
		await changeAccountLeverage(20);
		type("500");
		act(() => textInput().blur());
		await expectConfirmSends(25);
	});

	it("returns to the leverage before the edit on Escape", async () => {
		type("5", "50");
		press("Escape");
		await expectNothingToConfirm();
	});

	it("keeps the rejected text on Enter and restores on the following blur", async () => {
		type("5", "50");
		press("Enter");
		expect(textInput().value).toBe("50");
		expect(confirmButton().disabled).toBe(true);
		act(() => textInput().blur());
		await expectNothingToConfirm();
	});

	it("restores a leverage chosen earlier in the dialog, not the account's", async () => {
		type("2", "25");
		act(() => textInput().blur());
		type("5", "50");
		act(() => textInput().blur());
		await expectConfirmSends(25);
	});

	it("starts a new edit after Enter accepts a value", async () => {
		type("2", "25");
		press("Enter");
		type("3", "");
		act(() => textInput().blur());
		await expectConfirmSends(25);
	});

	it.each(["blur", "Escape"])("keeps valid text, the maximum included, on %s", async (end) => {
		type("4", "40");
		if (end === "blur") act(() => textInput().blur());
		else press(end);
		await expectConfirmSends(MAX_LEVERAGE);
	});

	it("keeps the slider's value after a rejected text edit", async () => {
		type("5", "50");
		const thumb = sliderThumb();
		pointer(thumb, "pointerdown", 5);
		pointer(document, "pointermove", 20);
		pointer(document, "pointerup", 20);
		await expectConfirmSends(20);
	});

	it.each([
		["released where it was pressed", "pointerup"],
		["cancelled", "pointercancel"],
	])("returns to the leverage before the edit when a slider press is %s", async (_label, end) => {
		type("5", "50");
		const thumb = sliderThumb();
		pointer(thumb, "pointerdown", 5);
		pointer(document, end, 5);
		await expectNothingToConfirm();
	});

	it("does not act on Confirm while the slider is held after a rejected text edit", async () => {
		type("2", "25");
		act(() => textInput().blur());
		type("5", "50");
		const thumb = sliderThumb();
		pointer(thumb, "pointerdown", 5);
		await act(async () => confirmButton().click());
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
		pointer(document, "pointerup", 5);
		await expectConfirmSends(25);
	});
});

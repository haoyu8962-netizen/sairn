// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { ApiRequestError, HttpRequestError } from "@nktkas/hyperliquid";
import { ExchangeResponseUnverifiedError } from "@sairn/hl-react/internal/exchange/action-acknowledgement";
import { ExchangeRequestInvalidatedError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, Fragment, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SendModal } from "@/components/trade/positions/send-modal";
import { TransferModal } from "@/components/trade/positions/transfer-modal";
import { AccountAbstractionExecutionError } from "@/hooks/trade/use-account-abstraction-guard";
import { FundsActionGeoExecutionError } from "@/hooks/trade/use-funds-action-availability";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { clearAccountModeSetup, publishAccountModeSetup } from "@/stores/use-account-mode-setup-store";
import { resetSendDraft } from "@/stores/use-send-draft-store";
import { LOADING_INDICATOR_SELECTOR } from "./harness/loading-indicator";
import { outcomeToastText } from "./harness/outcome-toast";
import { createI18nRoot } from "./harness/react";
import { installScheduledExchange } from "./harness/scheduled-exchange";
import { unknownStatusToastIcon } from "./harness/status-glyph";

const BALANCE_UNAVAILABLE = "Balance data is unavailable. Try again after the connection recovers.";
const BALANCE_UNAVAILABLE_AR = "بيانات الرصيد غير متاحة. حاول مرة أخرى بعد استعادة الاتصال.";
const BALANCE_CHANGED = "Balance changed before submission. Review the updated balance and try again.";
const BALANCE_CHANGED_AR = "تغيّر الرصيد قبل الإرسال. راجع الرصيد المحدّث وحاول مرة أخرى.";
const ACCOUNT_MODE_CHANGED = "Account mode changed before the request was submitted. Review balances and try again.";
const ACCOUNT_MODE_CHANGED_AR = "تغيّر وضع الحساب قبل إرسال الطلب. راجع الأرصدة وحاول مرة أخرى.";
const GEO_UNAVAILABLE = "Unable to verify regional availability. This funds action was not submitted.";
const GEO_UNAVAILABLE_AR = "تعذّر التحقق من التوفر في منطقتك. لم يتم إرسال عملية إدارة الأموال هذه.";
const INVALID_DESTINATION = "Enter a valid Ethereum address.";
const INVALID_DESTINATION_AR = "أدخل عنوان Ethereum صالحًا.";
const SYSTEM_ADDRESS_DESTINATION =
	"This is a HyperCore system address used for transfers to HyperEVM. Send cannot transfer to it.";
const HYPE_SYSTEM_ADDRESS = "0x2222222222222222222222222222222222222222";
const USDC_SYSTEM_ADDRESS = "0x2000000000000000000000000000000000000000";
const RAW_EXCHANGE_ERROR = "Exchange rejected the funds action with code TEST-RAW";
const STATUS_UNKNOWN_DESCRIPTION = "Check your balances and the Deposits & Withdrawals history before retrying.";

function getMessageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

const arabicMessages: Messages = {
	[getMessageId(BALANCE_UNAVAILABLE)]: BALANCE_UNAVAILABLE_AR,
	[getMessageId(BALANCE_CHANGED)]: BALANCE_CHANGED_AR,
	[getMessageId(ACCOUNT_MODE_CHANGED)]: ACCOUNT_MODE_CHANGED_AR,
	[getMessageId(GEO_UNAVAILABLE)]: GEO_UNAVAILABLE_AR,
	[getMessageId(INVALID_DESTINATION)]: INVALID_DESTINATION_AR,
};

const toastMocks = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastMocks.error } }));
const scopedOutcomes = vi.hoisted(() => vi.fn());
vi.mock("@/components/funds-action/account-outcome-toast", async () => {
	const { withRenderedTitles } = await import("./harness/outcome-toast");
	return {
		accountOutcomeToast: (...args: unknown[]) => {
			scopedOutcomes(...args);
			return withRenderedTitles(toastMocks);
		},
	};
});

const numberFormatSetting = vi.hoisted(() => ({ locale: "en-US" }));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => numberFormatSetting.locale,
}));

const testState = vi.hoisted(() => ({
	pendingMethods: new Set<string>(),
	exchangeIdentity: {
		clientKey: "0x1111111111111111111111111111111111111111",
		env: "Mainnet" as "Mainnet" | "Testnet",
		exchangeLifecycle: { active: true, id: Symbol("exchange-lifecycle") },
		sessionMode: "wallet" as "wallet" | "agent-only" | "disconnected",
		info: { preTransferCheck: vi.fn() },
	},
	walletSession: {
		address: "0x1111111111111111111111111111111111111111" as string | undefined,
		hasWalletAccess: true,
		sessionMode: "wallet" as "wallet" | "agent-only" | "disconnected",
		walletAddress: "0x1111111111111111111111111111111111111111" as string | undefined,
		walletIntent: "embedded" as "embedded" | "external",
	},
	balances: {
		accountAbstraction: "disabled" as string | null,
		marginSummary: {
			accountValue: "1620.34",
			totalMarginUsed: "1564.34",
			totalRawUsd: "1620.34",
		},
		perpSummary: {
			accountValue: "1620.34",
			totalMarginUsed: "1564.34",
		},
		spotAvailableAfterMaintenance: [[0, "4947.18019669"]],
		spotBalances: [
			{
				coin: "USDC",
				entryNtl: "0",
				hold: "3140.833333",
				token: 0,
				total: "8105.34686269",
			},
		],
		withdrawable: "40",
		spotStateStatus: "success",
		perpStateStatus: "success",
		spotStateReceivedAt: Date.now(),
		perpStateReceivedAt: Date.now(),
		isDataStale: false,
		hasError: false,
	},
	exchangeMutations: {
		sendAsset: vi.fn(),
		spotSend: vi.fn(),
		usdClassTransfer: vi.fn(),
	},
	exchangeGuards: new Map<string, (_params: unknown, signal: AbortSignal) => Promise<void>>(),
	beforeSdk: vi.fn(),
	runGuardsOnMutation: false,
	assertAccountAbstraction: vi.fn(),
	assertFreshGeoAllowed: vi.fn(),
}));

function renderChildren(children: ReactNode) {
	return createElement(Fragment, null, children);
}

const modalLinger = vi.hoisted(() => ({ keepMounted: false }));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
		open || modalLinger.keepMounted ? createElement("section", null, children) : null,
	Button: ({ children, ...props }: { children: ReactNode; [key: string]: unknown }) =>
		createElement("button", { ...props, type: "button" }, children),
	ButtonIcon: ({ children, ...props }: { children: ReactNode; [key: string]: unknown }) =>
		createElement("button", { ...props, type: "button" }, children),
	Checkbox: ({
		checked,
		disabled,
		label,
		onCheckedChange,
	}: {
		checked: boolean;
		disabled?: boolean;
		label: ReactNode;
		onCheckedChange: (checked: boolean) => void;
	}) =>
		createElement(
			"label",
			null,
			createElement("input", {
				type: "checkbox",
				checked,
				disabled,
				onChange: (event: { target: { checked: boolean } }) => onCheckedChange(event.target.checked),
			}),
			label,
		),
	Modal: ({ children, open }: { children: ReactNode; open: boolean }) => (open ? renderChildren(children) : null),
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalPopup: ({ children }: { children: ReactNode }) => createElement("section", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
	Select: ({
		options,
		triggerAriaLabel,
		value,
	}: {
		options: Array<{ label: string; value: string }>;
		triggerAriaLabel?: string;
		value: string;
	}) =>
		createElement(
			"select",
			{ "aria-label": triggerAriaLabel, value, onChange: () => {} },
			options.map((option) => createElement("option", { key: option.value, value: option.value }, option.label)),
		),
	TextInput: ({ error, mobileSafe: _mobileSafe, ...props }: Record<string, unknown>) =>
		createElement(
			"div",
			null,
			createElement("input", { ...props, "aria-invalid": error ? "true" : undefined }),
			error ? createElement("span", { "data-testid": "field-error" }, error as ReactNode) : null,
		),
}));

vi.mock("@/components/ui/number-input", () => ({
	NumberInput: ({
		"aria-describedby": ariaDescribedBy,
		disabled,
		label,
		labelValue,
		onChange,
		onLabelValueClick,
		value,
	}: {
		label: string;
		labelValue: ReactNode;
		onChange: (event: { target: { value: string } }) => void;
		onLabelValueClick: () => void;
		value: string;
		"aria-describedby"?: string;
		disabled?: boolean;
	}) =>
		createElement(
			"div",
			null,
			createElement("span", null, label),
			createElement(
				"button",
				{ "data-testid": "available-balance", onClick: onLabelValueClick, type: "button" },
				labelValue,
			),
			createElement("input", {
				"aria-describedby": ariaDescribedBy,
				"aria-label": label,
				disabled,
				onChange,
				value,
			}),
		),
}));

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: (value: unknown) =>
		value === "disabled" || value === "unifiedAccount" || value === "portfolioMargin",
	isTokenSpotBalance: (balance: object) => "token" in balance,
	useDefaultDexBalances: () => testState.balances,
}));

vi.mock("@/hooks/trade/use-account-abstraction-guard", () => ({
	AccountAbstractionExecutionError: class AccountAbstractionExecutionError extends Error {
		constructor(readonly reason: "changed" | "unavailable") {
			super(reason);
		}
	},
	useAccountAbstractionPreExecutionGuard: () => testState.assertAccountAbstraction,
}));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ isResolved: true, proxy: false, tradeRestricted: false, isError: false }),
}));

vi.mock(import("../../hooks/trade/use-funds-action-availability"), async (importOriginal) => {
	const actual = await importOriginal();
	return {
		...actual,
		useFundsActionAvailability: (input: Parameters<typeof actual.useFundsActionAvailability>[0]) => ({
			...actual.useFundsActionAvailability(input),
			assertFreshGeoAllowed: testState.assertFreshGeoAllowed,
		}),
	};
});

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => testState.walletSession,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => testState.exchangeIdentity,
	useExchange: (
		method: keyof typeof testState.exchangeMutations,
		options?: {
			executionGuard?: (_params: unknown) => void;
			preExecutionGuard?: (_params: unknown, signal: AbortSignal) => Promise<void>;
		},
	) => {
		if (options?.preExecutionGuard) testState.exchangeGuards.set(method, options.preExecutionGuard);
		return {
			isPending: testState.pendingMethods.has(method),
			mutateAsync: (params: unknown) => {
				if (!testState.runGuardsOnMutation) return testState.exchangeMutations[method](params);
				return (async () => {
					const requestParams = { ...(params as Record<string, unknown>) };
					options?.executionGuard?.(requestParams);
					await options?.preExecutionGuard?.(requestParams, new AbortController().signal);
					await testState.beforeSdk(method, requestParams);
					options?.executionGuard?.(requestParams);
					return testState.exchangeMutations[method](requestParams);
				})();
			},
		};
	},
}));

vi.mock("@/lib/hyperliquid/markets/use-spot-tokens", () => ({
	useSpotTokens: () => ({
		getToken: (coin: string) => ({
			name: coin,
			displayName: coin === "UBTC" ? "BTC" : coin,
			tokenId: 0,
			transferDecimals: 6,
		}),
	}),
}));

function getAmountInput(container: HTMLElement): HTMLInputElement {
	const input = container.querySelector('input[aria-label="Amount"]');
	if (!(input instanceof HTMLInputElement)) throw new Error("Amount input not found");
	return input;
}

function clickAvailableBalance(container: HTMLElement) {
	const button = container.querySelector<HTMLButtonElement>('[data-testid="available-balance"]');
	if (!button) throw new Error("Available balance button not found");
	act(() => button.click());
}

function setInputValue(input: HTMLInputElement, value: string) {
	const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	if (!valueSetter) throw new Error("Native input value setter not found");
	valueSetter.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function getButton(container: HTMLElement, label: string): HTMLButtonElement {
	const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
	if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button not found`);
	return button;
}

describe("funds action balance wiring", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		numberFormatSetting.locale = "en-US";
		i18n.loadAndActivate({ locale: "en", messages: {} });
		testState.exchangeIdentity.clientKey = "0x1111111111111111111111111111111111111111";
		testState.exchangeIdentity.env = "Mainnet";
		testState.exchangeIdentity.exchangeLifecycle = { active: true, id: Symbol("exchange-lifecycle") };
		testState.exchangeIdentity.sessionMode = "wallet";
		testState.walletSession.address = "0x1111111111111111111111111111111111111111";
		testState.walletSession.hasWalletAccess = true;
		testState.walletSession.sessionMode = "wallet";
		testState.walletSession.walletAddress = "0x1111111111111111111111111111111111111111";
		testState.walletSession.walletIntent = "embedded";
		testState.pendingMethods.clear();
		resetSendDraft();
		testState.balances.accountAbstraction = "disabled";
		testState.balances.hasError = false;
		testState.balances.isDataStale = false;
		testState.balances.withdrawable = "40";
		testState.balances.spotBalances[0].hold = "3140.833333";
		testState.balances.spotBalances[0].total = "8105.34686269";
		testState.balances.spotStateReceivedAt = Date.now();
		testState.balances.perpStateReceivedAt = Date.now();
		testState.balances.spotStateStatus = "success";
		testState.balances.perpStateStatus = "success";
		testState.balances.isDataStale = false;
		testState.balances.hasError = false;
		testState.exchangeGuards.clear();
		testState.beforeSdk.mockReset();
		testState.beforeSdk.mockResolvedValue(undefined);
		testState.runGuardsOnMutation = false;
		testState.assertAccountAbstraction.mockReset();
		testState.assertAccountAbstraction.mockResolvedValue(undefined);
		testState.assertFreshGeoAllowed.mockReset();
		testState.assertFreshGeoAllowed.mockResolvedValue(undefined);
		testState.exchangeIdentity.info.preTransferCheck.mockReset();
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "0.0",
			isSanctioned: false,
			userExists: true,
			userHasSentTx: true,
		});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		modalLinger.keepMounted = false;
		act(() => root.unmount());
		container.remove();
		clearAccountModeSetup("0x1111111111111111111111111111111111111111");
		vi.clearAllMocks();
	});

	it("uses clearinghouseState.withdrawable for Perp to Spot transfers", () => {
		act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));

		expect(container.textContent).toContain("40.00 USDC");
		expect(container.textContent).not.toContain("56.00 USDC");
		clickAvailableBalance(container);
		expect(getAmountInput(container).value).toBe("40.00");
	});

	it("uses settled Spot total minus hold for Spot to Perp transfers", () => {
		act(() =>
			root.render(createElement(TransferModal, { initialDirection: "toPerp", onOpenChange: vi.fn(), open: true })),
		);

		expect(container.textContent).toContain("4,964.51 USDC");
		expect(container.textContent).not.toContain("4,947.18 USDC");
		clickAvailableBalance(container);
		expect(getAmountInput(container).value).toBe("4964.51");
	});

	it.each(["toSpot", "toPerp"] as const)(
		"keeps Max, validation and SDK amounts exact for %s",
		async (initialDirection) => {
			testState.balances.withdrawable = "1000000000000000.999999";
			testState.balances.spotBalances[0].total = "1000000000000001.000001";
			testState.balances.spotBalances[0].hold = "0.000002";
			testState.runGuardsOnMutation = true;
			act(() => root.render(createElement(TransferModal, { initialDirection, onOpenChange: vi.fn(), open: true })));
			clickAvailableBalance(container);
			expect(getAmountInput(container).value).toBe("1000000000000000.99");
			await act(async () => getButton(container, "Transfer").click());
			expect(testState.exchangeMutations.usdClassTransfer).toHaveBeenCalledExactlyOnceWith({
				amount: "1000000000000000.99",
				toPerp: initialDirection === "toPerp",
			});
		},
	);

	it.each(["spot", "perp"] as const)(
		"keeps Send Max and the over-balance check exact from the %s account",
		(accountType) => {
			testState.balances.withdrawable = "1000000000000000.999999";
			testState.balances.spotBalances[0].total = "1000000000000001.000001";
			testState.balances.spotBalances[0].hold = "0.000002";
			act(() =>
				root.render(createElement(SendModal, { initialAccountType: accountType, onOpenChange: vi.fn(), open: true })),
			);

			expect(container.querySelector('[data-testid="available-balance"] span')?.textContent).toBe(
				"1,000,000,000,000,000.99 USDC",
			);
			const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
			if (!destinationInput) throw new Error("Destination input not found");
			act(() => setInputValue(destinationInput, "0x4444444444444444444444444444444444444444"));
			clickAvailableBalance(container);
			expect(getAmountInput(container).value).toBe("1000000000000000.99");
			expect(getButton(container, "Send").disabled).toBe(false);
			act(() => setInputValue(getAmountInput(container), "1000000000000001"));
			expect(getButton(container, "Send").disabled).toBe(true);
		},
	);

	it.each(["transfer", "send"] as const)(
		"submits nothing from a %s dialog that is closing but still mounted for its exit",
		async (dialog) => {
			modalLinger.keepMounted = true;
			act(() =>
				root.render(
					dialog === "transfer"
						? createElement(TransferModal, { onOpenChange: vi.fn(), open: false })
						: createElement(SendModal, { initialAccountType: "perp", onOpenChange: vi.fn(), open: false }),
				),
			);
			if (dialog === "send") {
				const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
				if (!destinationInput) throw new Error("Destination input not found");
				act(() => setInputValue(destinationInput, "0x4444444444444444444444444444444444444444"));
			}
			act(() => setInputValue(getAmountInput(container), "1"));
			const submit = getButton(container, dialog === "transfer" ? "Transfer" : "Send");
			expect(submit.disabled).toBe(true);
			await act(async () => submit.click());

			expect(testState.exchangeMutations.usdClassTransfer).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(testState.exchangeIdentity.info.preTransferCheck).not.toHaveBeenCalled();
		},
	);

	it.each(["transfer", "send"] as const)(
		"describes an amount above the confirmed balance in text for %s, and only while the balance is confirmed",
		(dialog) => {
			const render = () =>
				act(() =>
					root.render(
						dialog === "transfer"
							? createElement(TransferModal, { onOpenChange: vi.fn(), open: true })
							: createElement(SendModal, { initialAccountType: "perp", onOpenChange: vi.fn(), open: true }),
					),
				);
			const describedText = () =>
				(getAmountInput(container).getAttribute("aria-describedby") ?? "")
					.split(/\s+/)
					.filter(Boolean)
					.map((id) => document.getElementById(id)?.textContent ?? "")
					.join(" ");
			render();
			act(() => setInputValue(getAmountInput(container), "40"));
			expect(getAmountInput(container).getAttribute("aria-describedby")).toBeNull();

			act(() => setInputValue(getAmountInput(container), "40.01"));
			expect(describedText()).toBe("Insufficient balance");
			expect(container.querySelector('[role="alert"]')).toBeNull();

			testState.balances.isDataStale = true;
			render();
			expect(getAmountInput(container).getAttribute("aria-describedby")).toBeNull();
		},
	);

	it("writes available balances with the number-format separators while Max fills the protocol amount", () => {
		act(() =>
			root.render(createElement(TransferModal, { initialDirection: "toPerp", onOpenChange: vi.fn(), open: true })),
		);
		const available = () => container.querySelector('[data-testid="available-balance"] span')?.textContent;
		expect(available()).toBe("4,964.51 USDC");

		numberFormatSetting.locale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(available()).toBe("4.964,51 USDC");
		clickAvailableBalance(container);
		expect(getAmountInput(container).value).toBe("4964.51");

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		expect(available()).toBe("4.964,51 USDC");
		numberFormatSetting.locale = "fr-FR";
		act(() => notifyNumberFormatChange());
		expect(available()).toBe("4\u00a0964,51 USDC");
	});

	it("uses clearinghouseState.withdrawable for sends from the Perps account", () => {
		act(() => root.render(createElement(SendModal, { initialAccountType: "perp", onOpenChange: vi.fn(), open: true })));

		expect(container.textContent).toContain("40.00 USDC");
		expect(container.textContent).not.toContain("56.00 USDC");
		clickAvailableBalance(container);
		expect(getAmountInput(container).value).toBe("40.00");
	});

	it("uses settled Spot total minus hold for spot sends", () => {
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));

		expect(container.textContent).toContain("4,964.51 USDC");
		expect(container.textContent).not.toContain("4,947.18 USDC");
		expect(container.querySelector('select[aria-label="Account"]')).not.toBeNull();
		expect(container.querySelector('select[aria-label="Asset"]')).not.toBeNull();
		clickAvailableBalance(container);
		expect(getAmountInput(container).value).toBe("4964.51");
	});

	it("uses the unified trading account and the generalized spot-to-spot send action", async () => {
		testState.balances.accountAbstraction = "unifiedAccount";
		testState.runGuardsOnMutation = true;
		testState.exchangeMutations.sendAsset.mockResolvedValueOnce({ status: "ok" });

		act(() => root.render(createElement(SendModal, { initialAccountType: "perp", onOpenChange: vi.fn(), open: true })));

		expect(container.textContent).toContain("Trading Account");
		expect(container.textContent).not.toContain("Perps Account");

		const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		if (!destinationInput) throw new Error("Destination input not found");
		act(() => {
			setInputValue(destinationInput, "0x4444444444444444444444444444444444444444");
			setInputValue(getAmountInput(container), "1");
		});

		await act(async () => getButton(container, "Send").click());

		expect(testState.exchangeMutations.sendAsset).toHaveBeenCalledWith({
			amount: "1",
			destination: "0x4444444444444444444444444444444444444444",
			destinationDex: "spot",
			sourceDex: "spot",
			token: "USDC:0",
		});
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	it.each(["stale", "error"])("blocks transfer controls quietly with a preserved draft during %s data", (status) => {
		const renderTransfer = () =>
			act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));
		renderTransfer();
		act(() => setInputValue(getAmountInput(container), "1"));
		testState.balances.isDataStale = status === "stale";
		testState.balances.hasError = status === "error";
		renderTransfer();
		expect(getAmountInput(container).value).toBe("1");
		expect(getAmountInput(container).disabled).toBe(true);
		expect(container.querySelector<HTMLButtonElement>('button[aria-label="Flip transfer direction"]')?.disabled).toBe(
			true,
		);
		expect(container.textContent).not.toContain("Balance data is unavailable");
		expect(getButton(container, "Transfer").disabled).toBe(true);
		act(() => getButton(container, "Transfer").click());
		expect(testState.exchangeMutations.usdClassTransfer).not.toHaveBeenCalled();
	});

	it.each(["default", "dexAbstraction"])(
		"explains confirmed unsupported %s mode without enabling fund actions",
		(mode) => {
			testState.balances.accountAbstraction = mode;
			publishAccountModeSetup("0x1111111111111111111111111111111111111111", "manual");
			act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));

			expect(container.textContent).toContain("Select a supported account mode before moving funds.");
			expect(container.textContent).not.toContain("40.00 USDC");
			expect(container.textContent).not.toContain("4,964.51 USDC");
			expect(container.querySelector('input[aria-label="Amount"]')).toBeNull();
			expect(getButton(container, "Transfer").disabled).toBe(true);

			act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
			expect(container.textContent).toContain("Select a supported account mode before moving funds.");
			expect(container.textContent).not.toContain("40.00 USDC");
			expect(container.textContent).not.toContain("4,964.51 USDC");
			expect(getButton(container, "Send").disabled).toBe(true);
		},
	);

	it.each(["awaiting-funds", "pending", undefined] as const)(
		"tells a new account whose setup is %s that its mode is set automatically instead of asking for one",
		(setup) => {
			testState.balances.accountAbstraction = "default";
			if (setup) publishAccountModeSetup("0x1111111111111111111111111111111111111111", setup);
			act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));

			expect(container.textContent).toContain(
				"New accounts are set to Unified account automatically after the first deposit.",
			);
			expect(container.textContent).not.toContain("Select a supported account mode before moving funds.");
			expect(container.querySelector('input[aria-label="Amount"]')).toBeNull();
			expect(getButton(container, "Transfer").disabled).toBe(true);
			act(() => getButton(container, "Transfer").click());
			expect(testState.exchangeMutations.usdClassTransfer).not.toHaveBeenCalled();
		},
	);

	it.each([null, "unknown"])("keeps unresolved %s mode quiet while disabling transfer and send", (mode) => {
		testState.balances.accountAbstraction = mode;
		act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));
		expect(container.textContent).not.toContain("Select a supported account mode before moving funds.");
		expect(getButton(container, "Transfer").disabled).toBe(true);
		act(() => getButton(container, "Transfer").click());
		expect(testState.exchangeMutations.usdClassTransfer).not.toHaveBeenCalled();
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		expect(container.textContent).not.toContain("Select a supported account mode before moving funds.");
		expect(getButton(container, "Send").disabled).toBe(true);
	});

	it("identifies an invalid destination with an associated field error", () => {
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		if (!destinationInput) throw new Error("Destination input not found");
		expect(destinationInput.dir).toBe("auto");
		expect(destinationInput.getAttribute("autocapitalize")).toBe("none");

		act(() => setInputValue(destinationInput, "not-an-address"));

		expect(destinationInput.getAttribute("aria-invalid")).toBe("true");
		expect(container.querySelector('[data-testid="field-error"]')?.textContent).toBe(INVALID_DESTINATION);

		act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));
		expect(container.querySelector('[data-testid="field-error"]')?.textContent).toBe(INVALID_DESTINATION_AR);
	});

	it("updates mode restrictions without replacing the open transfer dialog or losing its draft", () => {
		const renderTransfer = () =>
			act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));
		renderTransfer();
		act(() => setInputValue(getAmountInput(container), "1"));
		const title = container.querySelector("h2");
		act(() => publishAccountModeSetup("0x1111111111111111111111111111111111111111", "manual"));
		for (const mode of [null, "unknown", "default", "dexAbstraction"]) {
			testState.balances.accountAbstraction = mode;
			renderTransfer();
			expect(container.querySelector("h2")).toBe(title);
			expect(getButton(container, "Transfer").disabled).toBe(true);
			expect(container.textContent?.includes("Select a supported account mode before moving funds.")).toBe(
				mode === "default" || mode === "dexAbstraction",
			);
		}
		testState.balances.accountAbstraction = "disabled";
		renderTransfer();
		expect(getAmountInput(container).value).toBe("1");
		expect(getButton(container, "Transfer").disabled).toBe(false);
		expect(container.querySelector("h2")).toBe(title);
	});

	it("wires the fresh mode and region checks into each mode-dependent SDK boundary, and refuses a send guard without a current submission", async () => {
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const signal = new AbortController().signal;

		await expect(
			testState.exchangeGuards.get("sendAsset")?.({ amount: "1", sourceDex: "spot", token: "USDC:0" }, signal),
		).rejects.toBeInstanceOf(ExchangeRequestInvalidatedError);
		await expect(
			testState.exchangeGuards.get("spotSend")?.({ amount: "1", token: "USDC:0" }, signal),
		).rejects.toBeInstanceOf(ExchangeRequestInvalidatedError);
		expect(testState.exchangeIdentity.info.preTransferCheck).not.toHaveBeenCalled();
		expect(testState.assertAccountAbstraction).toHaveBeenCalledTimes(2);
		expect(testState.assertAccountAbstraction).toHaveBeenNthCalledWith(1, signal);
		expect(testState.assertAccountAbstraction).toHaveBeenNthCalledWith(2, signal);
		expect(testState.assertFreshGeoAllowed).toHaveBeenCalledTimes(2);

		act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));
		await testState.exchangeGuards.get("usdClassTransfer")?.({ amount: "1", toPerp: false }, signal);
		expect(testState.assertAccountAbstraction).toHaveBeenNthCalledWith(3, signal);
		expect(testState.assertFreshGeoAllowed).toHaveBeenCalledTimes(3);
		for (const call of testState.assertFreshGeoAllowed.mock.calls) expect(call).toEqual([signal]);
	});

	it("fails the send SDK boundaries closed when fresh geo cannot be verified", async () => {
		testState.assertFreshGeoAllowed.mockRejectedValue(new FundsActionGeoExecutionError("restricted"));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const signal = new AbortController().signal;

		await expect(
			testState.exchangeGuards.get("sendAsset")?.({ amount: "1", sourceDex: "spot", token: "USDC:0" }, signal),
		).rejects.toThrow("Funds actions are not available in your region");
		await expect(testState.exchangeGuards.get("spotSend")?.({ amount: "1", token: "USDC:0" }, signal)).rejects.toThrow(
			"Funds actions are not available in your region",
		);
		expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	it("fails the internal-transfer SDK boundary closed when fresh geo cannot be verified", async () => {
		testState.assertFreshGeoAllowed.mockRejectedValueOnce(
			new Error("Unable to verify regional availability. This funds action was not submitted."),
		);
		act(() => root.render(createElement(TransferModal, { onOpenChange: vi.fn(), open: true })));

		const signal = new AbortController().signal;
		await expect(
			testState.exchangeGuards.get("usdClassTransfer")?.({ amount: "1", toPerp: false }, signal),
		).rejects.toThrow("Unable to verify regional availability");
		expect(testState.assertFreshGeoAllowed).toHaveBeenCalledWith(signal);
		expect(testState.exchangeMutations.usdClassTransfer).not.toHaveBeenCalled();
	});

	it("rechecks the exact balance after an async account preflight", async () => {
		let releasePreflight!: () => void;
		const preflight = new Promise<void>((resolve) => {
			releasePreflight = resolve;
		});
		testState.assertAccountAbstraction.mockReturnValueOnce(preflight);
		testState.runGuardsOnMutation = true;
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const signal = new AbortController().signal;
		const guardPromise = testState.exchangeGuards.get("sendAsset")?.(
			{ amount: "1", sourceDex: "spot", token: "USDC:0" },
			signal,
		);
		await vi.waitFor(() => expect(testState.assertAccountAbstraction).toHaveBeenCalledOnce());

		testState.balances.spotBalances[0].hold = "8104.84686269";
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		releasePreflight();

		await expect(guardPromise).rejects.toThrow(BALANCE_CHANGED);
	});

	const guardedMethods = ["spotSend", "sendAsset", "usdClassTransfer"] as const;
	function renderGuardedModal(method: (typeof guardedMethods)[number], onOpenChange = vi.fn()) {
		if (method === "usdClassTransfer") renderValidTransfer(root, container, onOpenChange);
		else renderValidSend(root, container, onOpenChange, method === "sendAsset" ? "perp" : "spot");
	}
	function rerenderGuardedModal(method: (typeof guardedMethods)[number], onOpenChange = vi.fn()) {
		const rerenderOnOpenChange = (open: boolean) => onOpenChange(open);
		act(() => {
			root.render(
				method === "usdClassTransfer"
					? createElement(TransferModal, { open: true, onOpenChange: rerenderOnOpenChange })
					: createElement(SendModal, {
							open: true,
							onOpenChange: rerenderOnOpenChange,
							initialAccountType: method === "sendAsset" ? "perp" : "spot",
						}),
			);
		});
	}
	function getGuardedSubmitButton(method: (typeof guardedMethods)[number]) {
		return getButton(container, method === "usdClassTransfer" ? "Transfer" : "Send");
	}

	it.each(["spotSend", "usdClassTransfer"] as const)(
		"runs %s balance revalidation inside the real funds lock",
		async (method) => {
			const exchange = await installScheduledExchange();
			const releaseLegal = exchange.delayLegalCheck();
			const client = new QueryClient();
			const modalRoot = root;
			root = {
				render: (children) => modalRoot.render(createElement(QueryClientProvider, { client }, children)),
				unmount: () => {
					modalRoot.unmount();
					client.clear();
				},
			};
			const onOpenChange = vi.fn();
			renderGuardedModal(method, onOpenChange);
			act(() => getGuardedSubmitButton(method).click());
			try {
				await vi.waitFor(() => expect(exchange.legalCheck).toHaveBeenCalledOnce());
				expect(exchange.heldLocks.has(`hyperliquid_funds_action:Mainnet:${testState.exchangeIdentity.clientKey}`)).toBe(
					true,
				);
				expect(client.getMutationCache().getAll().at(-1)?.options.mutationKey).toContain(method);
				if (method === "spotSend") testState.balances.spotBalances[0].total = "3141.333333";
				else testState.balances.withdrawable = "0.5";
				rerenderGuardedModal(method, onOpenChange);
			} finally {
				await act(async () => releaseLegal());
			}
			await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(BALANCE_CHANGED));
			expect(exchange.signTypedData).not.toHaveBeenCalled();
			expect(exchange.request).not.toHaveBeenCalled();
		},
	);

	it.each(guardedMethods)("blocks %s when the balance changes during the final legal check", async (method) => {
		let releaseLegal!: () => void;
		testState.beforeSdk.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				releaseLegal = resolve;
			}),
		);
		testState.runGuardsOnMutation = true;
		const onOpenChange = vi.fn();
		renderGuardedModal(method, onOpenChange);
		act(() => getGuardedSubmitButton(method).click());
		await vi.waitFor(() => expect(testState.beforeSdk).toHaveBeenCalledOnce());
		expect(testState.exchangeMutations[method]).not.toHaveBeenCalled();
		if (method === "spotSend") testState.balances.spotBalances[0].total = "3141.333333";
		else testState.balances.withdrawable = "0.5";
		rerenderGuardedModal(method, onOpenChange);
		expect(container.textContent).toContain("0.50 USDC");
		await act(async () => {
			releaseLegal();
		});
		expect(testState.exchangeMutations[method]).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(BALANCE_CHANGED));
		expect(container.textContent).not.toContain(BALANCE_CHANGED);
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
		if (method === "spotSend") testState.balances.spotBalances[0].total = "8105.34686269";
		else testState.balances.withdrawable = "40";
		rerenderGuardedModal(method, onOpenChange);
		await clickAndFlush(getGuardedSubmitButton(method));
		expect(testState.exchangeMutations[method]).toHaveBeenCalledOnce();
		expect(toastMocks.success).toHaveBeenCalledOnce();
		expect(onOpenChange).toHaveBeenCalledTimes(2);
	});

	it("reports a confirmed transfer through a notification and closes only after it settles", async () => {
		let settleMutation!: () => void;
		testState.exchangeMutations.usdClassTransfer.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					settleMutation = resolve;
				}),
		);
		const onOpenChange = vi.fn();
		renderValidTransfer(root, container, onOpenChange);

		act(() => getGuardedSubmitButton("usdClassTransfer").click());
		await vi.waitFor(() => expect(testState.exchangeMutations.usdClassTransfer).toHaveBeenCalledOnce());
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(toastMocks.success).not.toHaveBeenCalled();

		await act(async () => settleMutation());
		await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false));
		expect(scopedOutcomes).toHaveBeenCalledWith(
			{ env: "Mainnet", owner: testState.exchangeIdentity.clientKey },
			{ waitsForAccount: true },
		);
		expect(toastMocks.success).toHaveBeenCalledExactlyOnceWith("Transfer confirmed", expect.anything());
		const options = toastMocks.success.mock.calls[0]?.[1] as { description: ReactNode };
		const host = document.createElement("div");
		const descriptionRoot = createI18nRoot(host);
		act(() => descriptionRoot.render(createElement(Fragment, null, options.description)));
		expect(host.textContent).toContain("1 USDC");
		expect(host.querySelector('bdi[dir="ltr"]')?.textContent).toBe("1 USDC");
		act(() => descriptionRoot.unmount());
	});

	it("reports a confirmed send with the amount and token it sent", async () => {
		const onOpenChange = vi.fn();
		renderValidSend(root, container, onOpenChange);

		await clickAndFlush(getGuardedSubmitButton("spotSend"));

		await vi.waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Sent 1 USDC"));
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
	});

	it("reports a large confirmed send with the exact amount it sent", async () => {
		testState.balances.withdrawable = "1000000000000000.999999";
		const onOpenChange = vi.fn();
		renderValidSend(root, container, onOpenChange, "perp");
		act(() => setInputValue(getAmountInput(container), "99999999999999.99"));

		await clickAndFlush(getButton(container, "Send"));

		await vi.waitFor(() =>
			expect(toastMocks.success).toHaveBeenCalledExactlyOnceWith("Sent 99,999,999,999,999.99 USDC"),
		);
		expect(testState.exchangeMutations.sendAsset).toHaveBeenCalledWith(
			expect.objectContaining({ amount: "99999999999999.99" }),
		);
	});

	it("reports a large confirmed transfer with the exact amount it moved", async () => {
		testState.balances.withdrawable = "1000000000000000.999999";
		const onOpenChange = vi.fn();
		renderValidTransfer(root, container, onOpenChange);
		act(() => setInputValue(getAmountInput(container), "99999999999999.99"));

		await clickAndFlush(getGuardedSubmitButton("usdClassTransfer"));

		await vi.waitFor(() => expect(toastMocks.success).toHaveBeenCalledOnce());
		const options = toastMocks.success.mock.calls[0]?.[1] as { description: ReactNode };
		const host = document.createElement("div");
		const descriptionRoot = createI18nRoot(host);
		act(() => descriptionRoot.render(createElement(Fragment, null, options.description)));
		expect(host.querySelector('bdi[dir="ltr"]')?.textContent).toBe("99,999,999,999,999.99 USDC");
		act(() => descriptionRoot.unmount());
	});

	it("shows a renamed spot token by its display name and sends it by its protocol name", async () => {
		const spotBalances = testState.balances.spotBalances;
		spotBalances.push({ coin: "UBTC", entryNtl: "0", hold: "0", token: 197, total: "2" });
		try {
			act(() => root.render(createElement(SendModal, { initialAsset: "UBTC", onOpenChange: vi.fn(), open: true })));
			const assetOption = container.querySelector<HTMLOptionElement>('select[aria-label="Asset"] option[value="UBTC"]');
			expect(assetOption?.textContent).toBe("BTC");
			expect(container.querySelector('[data-testid="available-balance"] span')?.textContent).toBe("2.000000 BTC");

			const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
			if (!destinationInput) throw new Error("Destination input not found");
			act(() => {
				setInputValue(destinationInput, "0x4444444444444444444444444444444444444444");
				setInputValue(getAmountInput(container), "1");
			});
			await clickAndFlush(getGuardedSubmitButton("spotSend"));

			expect(testState.exchangeMutations.spotSend).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ amount: "1", token: "UBTC:0" }),
			);
			await vi.waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Sent 1 BTC"));
		} finally {
			spotBalances.pop();
		}
	});

	it("restores the destination and amount of a failed send for the same account only", async () => {
		testState.exchangeMutations.spotSend.mockRejectedValueOnce(new Error(RAW_EXCHANGE_ERROR));
		renderValidSend(root, container);
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledOnce());

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const restored = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		expect(restored?.value).toBe("0x4444444444444444444444444444444444444444");
		expect(getAmountInput(container).value).toBe("1");

		testState.exchangeIdentity.clientKey = "0x3333333333333333333333333333333333333333";
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const otherAccount = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		expect(otherAccount?.value).toBe("");
		expect(getAmountInput(container).value).toBe("");
	});

	it("forgets the send draft once a send is confirmed", async () => {
		testState.exchangeMutations.spotSend.mockRejectedValueOnce(new Error(RAW_EXCHANGE_ERROR));
		renderValidSend(root, container);
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledOnce());

		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.success).toHaveBeenCalledOnce());

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const destination = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		expect(destination?.value).toBe("");
	});

	it.each([
		["send", "spotSend", "Send status unknown", "timed out"],
		["transfer", "usdClassTransfer", "Transfer status unknown", "timed out"],
		["send", "spotSend", "Send status unknown", "unacknowledged"],
		["transfer", "usdClassTransfer", "Transfer status unknown", "unacknowledged"],
	] as const)(
		"keeps an unconfirmed %s on screen as a warning until it is dismissed (%s, %s)",
		async (kind, method, title, cause) => {
			testState.exchangeMutations[method].mockRejectedValueOnce(
				cause === "timed out"
					? new HttpRequestError({ detail: "Request timed out" })
					: new ExchangeResponseUnverifiedError(method),
			);
			const onOpenChange = vi.fn();
			if (kind === "send") renderValidSend(root, container, onOpenChange);
			else renderValidTransfer(root, container, onOpenChange);

			await clickAndFlush(getGuardedSubmitButton(method));

			await vi.waitFor(() =>
				expect(toastMocks.warning).toHaveBeenCalledExactlyOnceWith(title, {
					closeButton: true,
					description: expect.anything(),
					duration: Number.POSITIVE_INFINITY,
					icon: unknownStatusToastIcon(),
				}),
			);
			const options = toastMocks.warning.mock.calls[0]?.[1] as { description: ReactNode };
			expect(outcomeToastText(options.description)).toBe(STATUS_UNKNOWN_DESCRIPTION);
			expect(toastMocks.error).not.toHaveBeenCalled();
			expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
		},
	);

	it("forgets a restored send draft when the resend's outcome is unknown", async () => {
		testState.exchangeMutations.spotSend
			.mockRejectedValueOnce(new Error(RAW_EXCHANGE_ERROR))
			.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out" }));
		renderValidSend(root, container);
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledOnce());

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		expect(getAmountInput(container).value).toBe("1");
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.warning).toHaveBeenCalledOnce());

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const destination = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		expect(destination?.value).toBe("");
		expect(getAmountInput(container).value).toBe("");
		expect(testState.exchangeMutations.spotSend).toHaveBeenCalledTimes(2);
		expect(toastMocks.error).toHaveBeenCalledOnce();
	});

	it("keeps the draft of a send the exchange rejected before accepting it", async () => {
		testState.exchangeMutations.spotSend.mockRejectedValueOnce(
			new HttpRequestError({ response: new Response("slow down", { status: 429 }) }),
		);
		renderValidSend(root, container);
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledOnce());
		expect(toastMocks.warning).not.toHaveBeenCalled();

		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		expect(getAmountInput(container).value).toBe("1");
	});

	it("forgets the draft of a replaced send whose outcome is unknown without reporting it", async () => {
		testState.exchangeMutations.spotSend.mockRejectedValueOnce(new Error(RAW_EXCHANGE_ERROR));
		renderValidSend(root, container);
		await clickAndFlush(getGuardedSubmitButton("spotSend"));
		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledOnce());

		let rejectMutation!: (error: unknown) => void;
		testState.exchangeMutations.spotSend.mockReturnValueOnce(
			new Promise<void>((_resolve, reject) => {
				rejectMutation = reject;
			}),
		);
		act(() => getButton(container, "Send").click());
		await vi.waitFor(() => expect(testState.exchangeMutations.spotSend).toHaveBeenCalledTimes(2));
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
		await act(async () => {
			rejectMutation(new HttpRequestError({ detail: "Request timed out" }));
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(toastMocks.warning).not.toHaveBeenCalled();
		expect(toastMocks.error).toHaveBeenCalledOnce();
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		expect(getAmountInput(container).value).toBe("");
	});

	it.each([
		["external", "Confirm in wallet"],
		["embedded", "Transfer"],
	] as const)("names the pending transfer control for an %s wallet", (walletIntent, label) => {
		testState.walletSession.walletIntent = walletIntent;
		testState.pendingMethods.add("usdClassTransfer");
		renderValidTransfer(root, container);

		const control = [...container.querySelectorAll<HTMLButtonElement>("button")].at(-1);
		expect(control?.textContent?.trim()).toBe(label);
		expect(control?.disabled).toBe(true);
		expect(container.textContent).not.toContain("Transferring");
		expect(container.querySelector(LOADING_INDICATOR_SELECTOR)).toBeNull();
	});

	it.each([
		["external", "Confirm in wallet"],
		["embedded", "Send"],
	] as const)("names the pending send control for an %s wallet", (walletIntent, label) => {
		testState.walletSession.walletIntent = walletIntent;
		testState.pendingMethods.add("spotSend");
		renderValidSend(root, container);

		const control = [...container.querySelectorAll<HTMLButtonElement>("button")].at(-1);
		expect(control?.textContent?.trim()).toBe(label);
		expect(control?.disabled).toBe(true);
		expect(container.textContent).not.toContain("Sending");
	});

	it.each(guardedMethods)("blocks %s if its surface unmounts during the final legal check", async (method) => {
		let releaseLegal!: () => void;
		testState.beforeSdk.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				releaseLegal = resolve;
			}),
		);
		testState.runGuardsOnMutation = true;
		const onOpenChange = vi.fn();
		renderGuardedModal(method, onOpenChange);
		act(() => getGuardedSubmitButton(method).click());
		await vi.waitFor(() => expect(testState.beforeSdk).toHaveBeenCalledOnce());
		act(() => root.render(null));
		await act(async () => {
			releaseLegal();
		});
		expect(testState.exchangeMutations[method]).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it.each(guardedMethods)(
		"keeps an old %s request from adopting an identical replacement after the legal check",
		async (method) => {
			let releaseOldLegal!: () => void;
			let releaseCurrentLegal!: () => void;
			testState.beforeSdk
				.mockReturnValueOnce(
					new Promise<void>((resolve) => {
						releaseOldLegal = resolve;
					}),
				)
				.mockReturnValueOnce(
					new Promise<void>((resolve) => {
						releaseCurrentLegal = resolve;
					}),
				);
			testState.runGuardsOnMutation = true;
			const oldOnOpenChange = vi.fn();
			const currentOnOpenChange = vi.fn();
			renderGuardedModal(method, oldOnOpenChange);
			act(() => getGuardedSubmitButton(method).click());
			await vi.waitFor(() => expect(testState.beforeSdk).toHaveBeenCalledTimes(1));
			testState.exchangeIdentity.exchangeLifecycle = { active: true, id: Symbol("replacement") };
			rerenderGuardedModal(method, currentOnOpenChange);
			act(() => getGuardedSubmitButton(method).click());
			await vi.waitFor(() => expect(testState.beforeSdk).toHaveBeenCalledTimes(2));
			expect(testState.beforeSdk.mock.calls[0]?.[1]).toEqual(testState.beforeSdk.mock.calls[1]?.[1]);
			expect(testState.beforeSdk.mock.calls[0]?.[1]).not.toBe(testState.beforeSdk.mock.calls[1]?.[1]);
			await act(async () => {
				releaseOldLegal();
			});
			expect(testState.exchangeMutations[method]).not.toHaveBeenCalled();
			expect(oldOnOpenChange).not.toHaveBeenCalled();
			expect(currentOnOpenChange).not.toHaveBeenCalled();
			await act(async () => {
				releaseCurrentLegal();
			});
			expect(testState.exchangeMutations[method]).toHaveBeenCalledOnce();
			expect(currentOnOpenChange).toHaveBeenCalledExactlyOnceWith(false);
		},
	);

	it.each(guardedMethods)("submits %s once after all guards pass", async (method) => {
		testState.runGuardsOnMutation = true;
		const onOpenChange = vi.fn();
		renderGuardedModal(method, onOpenChange);
		await clickAndFlush(getGuardedSubmitButton(method));
		expect(testState.exchangeMutations[method]).toHaveBeenCalledOnce();
		expect(testState.assertAccountAbstraction).toHaveBeenCalledOnce();
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
	});

	it("rechecks and submits the Spot to Perp transfer using its original direction", async () => {
		testState.runGuardsOnMutation = true;
		const onOpenChange = vi.fn();
		act(() => root.render(createElement(TransferModal, { initialDirection: "toPerp", open: true, onOpenChange })));
		act(() => setInputValue(getAmountInput(container), "1"));
		await clickAndFlush(getButton(container, "Transfer"));
		expect(testState.exchangeMutations.usdClassTransfer).toHaveBeenCalledExactlyOnceWith({ amount: "1", toPerp: true });
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
	});

	it.each(guardedMethods)("rejects modified %s request parameters after the final legal check", async (method) => {
		testState.runGuardsOnMutation = true;
		testState.beforeSdk.mockImplementationOnce((_method, params) => {
			params.amount = "2";
		});
		const onOpenChange = vi.fn();
		renderGuardedModal(method, onOpenChange);
		await clickAndFlush(getGuardedSubmitButton(method));
		expect(testState.exchangeMutations[method]).not.toHaveBeenCalled();
		expect(toastMocks.error).toHaveBeenCalledOnce();
		expect(toastMocks.success).not.toHaveBeenCalled();
		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
	});

	it.each([
		["send", () => renderValidSend(root, container), "spotSend"],
		["transfer", () => renderValidTransfer(root, container), "usdClassTransfer"],
	] as const)(
		"reports a %s balance-change guard in the locale that is active when it fails",
		async (_, render, method) => {
			let releasePreflight!: () => void;
			const preflight = new Promise<void>((resolve) => {
				releasePreflight = resolve;
			});
			testState.assertAccountAbstraction.mockReturnValueOnce(preflight);
			testState.runGuardsOnMutation = true;
			render();

			act(() => getButton(container, method === "spotSend" ? "Send" : "Transfer").click());
			await vi.waitFor(() => expect(testState.assertAccountAbstraction).toHaveBeenCalledOnce());

			if (method === "spotSend") {
				testState.balances.spotBalances[0].total = "3141.333333";
			} else {
				testState.balances.withdrawable = "0.5";
			}
			act(() => {
				root.render(
					method === "spotSend"
						? createElement(SendModal, { onOpenChange: vi.fn(), open: true })
						: createElement(TransferModal, { onOpenChange: vi.fn(), open: true }),
				);
			});
			act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));
			await act(async () => {
				releasePreflight();
				await preflight;
				await Promise.resolve();
				await Promise.resolve();
			});

			await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(BALANCE_CHANGED_AR));
			expect(toastMocks.error).not.toHaveBeenCalledWith(BALANCE_CHANGED);
		},
	);

	it("reports a send account-mode guard from its stable code instead of its Error.message", async () => {
		testState.assertAccountAbstraction.mockRejectedValueOnce(new AccountAbstractionExecutionError("changed"));
		testState.runGuardsOnMutation = true;
		renderValidSend(root, container);
		act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));

		await clickAndFlush(getGuardedSubmitButton("spotSend"));

		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(ACCOUNT_MODE_CHANGED_AR));
		expect(toastMocks.error).not.toHaveBeenCalledWith(ACCOUNT_MODE_CHANGED);
	});

	it("reports a transfer geo guard from its stable code instead of its Error.message", async () => {
		testState.assertFreshGeoAllowed.mockRejectedValueOnce(new FundsActionGeoExecutionError("unavailable"));
		testState.runGuardsOnMutation = true;
		renderValidTransfer(root, container);
		act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));

		await clickAndFlush(getGuardedSubmitButton("usdClassTransfer"));

		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(GEO_UNAVAILABLE_AR));
		expect(toastMocks.error).not.toHaveBeenCalledWith(GEO_UNAVAILABLE);
	});

	it.each([
		["send", () => renderValidSend(root, container), "spotSend"],
		["transfer", () => renderValidTransfer(root, container), "usdClassTransfer"],
	] as const)("reports a raw %s exchange error unchanged in any locale", async (_, render, method) => {
		testState.exchangeMutations[method].mockRejectedValueOnce(
			new ApiRequestError({ status: "err", response: RAW_EXCHANGE_ERROR }, RAW_EXCHANGE_ERROR),
		);
		testState.runGuardsOnMutation = true;
		render();
		act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));

		await clickAndFlush(getGuardedSubmitButton(method));

		await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith(expect.stringContaining(RAW_EXCHANGE_ERROR)));
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it.each([
		["send", "spotSend"],
		["transfer", "usdClassTransfer"],
	] as const)("ignores a stale %s completion after its modal surface is replaced", async (kind, method) => {
		let settleMutation!: () => void;
		const mutation = new Promise<void>((resolve) => {
			settleMutation = resolve;
		});
		testState.exchangeMutations[method].mockReturnValueOnce(mutation);
		const staleOnOpenChange = vi.fn();
		const currentOnOpenChange = vi.fn();

		if (kind === "send") {
			renderValidSend(root, container, staleOnOpenChange);
		} else {
			renderValidTransfer(root, container, staleOnOpenChange);
		}
		act(() => getButton(container, kind === "send" ? "Send" : "Transfer").click());
		await vi.waitFor(() => expect(testState.exchangeMutations[method]).toHaveBeenCalledOnce());

		act(() => {
			root.render(
				kind === "send"
					? createElement(SendModal, { onOpenChange: currentOnOpenChange, open: false })
					: createElement(TransferModal, { onOpenChange: currentOnOpenChange, open: false }),
			);
		});
		act(() => {
			root.render(
				kind === "send"
					? createElement(SendModal, { onOpenChange: currentOnOpenChange, open: true })
					: createElement(TransferModal, { onOpenChange: currentOnOpenChange, open: true }),
			);
		});

		await act(async () => {
			settleMutation();
			await mutation;
			await Promise.resolve();
		});

		expect(staleOnOpenChange).not.toHaveBeenCalled();
		expect(currentOnOpenChange).not.toHaveBeenCalled();
	});

	const identityChanges = [
		[
			"owner account",
			() => {
				testState.exchangeIdentity.clientKey = "0x3333333333333333333333333333333333333333";
				testState.walletSession.address = "0x3333333333333333333333333333333333333333";
				testState.walletSession.walletAddress = "0x3333333333333333333333333333333333333333";
			},
		],
		[
			"network",
			() => {
				testState.exchangeIdentity.env = "Testnet";
			},
		],
		[
			"signing session",
			() => {
				testState.exchangeIdentity.sessionMode = "agent-only";
				testState.walletSession.sessionMode = "agent-only";
			},
		],
		[
			"provider lifecycle",
			() => {
				testState.exchangeIdentity.exchangeLifecycle = {
					active: true,
					id: Symbol("replacement-exchange-lifecycle"),
				};
			},
		],
	] as const;

	it.each(
		identityChanges.flatMap(([identity, changeIdentity]) =>
			(["resolve", "reject"] as const).flatMap(
				(outcome) =>
					[
						["send", identity, outcome, changeIdentity, "spotSend"],
						["transfer", identity, outcome, changeIdentity, "usdClassTransfer"],
					] as const,
			),
		),
	)("ignores an in-flight %s after the %s changes (%s)", async (kind, _, outcome, changeIdentity, method) => {
		let resolveMutation!: () => void;
		let rejectMutation!: (reason: Error) => void;
		const mutation = new Promise<void>((resolve, reject) => {
			resolveMutation = resolve;
			rejectMutation = reject;
		});
		testState.exchangeMutations[method].mockReturnValueOnce(mutation);
		const staleOnOpenChange = vi.fn();
		const currentOnOpenChange = vi.fn();

		if (kind === "send") {
			renderValidSend(root, container, staleOnOpenChange);
		} else {
			renderValidTransfer(root, container, staleOnOpenChange);
		}
		act(() => getButton(container, kind === "send" ? "Send" : "Transfer").click());
		await vi.waitFor(() => expect(testState.exchangeMutations[method]).toHaveBeenCalledOnce());

		act(() => {
			changeIdentity();
			flushSync(() => {
				root.render(
					kind === "send"
						? createElement(SendModal, { onOpenChange: currentOnOpenChange, open: true })
						: createElement(TransferModal, { onOpenChange: currentOnOpenChange, open: true }),
				);
			});
		});

		await act(async () => {
			if (outcome === "resolve") resolveMutation();
			else rejectMutation(new Error("Stale request failed"));
			await mutation.catch(() => {});
			await Promise.resolve();
		});

		expect(staleOnOpenChange).not.toHaveBeenCalled();
		expect(currentOnOpenChange).not.toHaveBeenCalled();
		expect(getAmountInput(container).value).toBe("1");
		expect(container.textContent).not.toContain("Stale request failed");
		expect(container.querySelector('[role="alert"]')).toBeNull();
		if (kind === "send") {
			expect(container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]')?.value).toBe(
				"0x4444444444444444444444444444444444444444",
			);
		}
	});

	it("checks the destination and sends at once when no fee or warning applies", async () => {
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));

		expect(testState.exchangeIdentity.info.preTransferCheck).toHaveBeenCalledWith(
			{
				user: "0x4444444444444444444444444444444444444444",
				source: "0x1111111111111111111111111111111111111111",
			},
			expect.any(AbortSignal),
		);
		expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce();
	});

	it("asks for an acknowledged review before sending to a new account with an activation fee", async () => {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "1.0",
			isSanctioned: false,
			userExists: false,
			userHasSentTx: false,
		});
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));

		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
		expect(container.textContent).toContain(
			"This transfer will incur a one-time fee of 1.0 in a USD stablecoin to activate the destination account.",
		);
		expect(container.textContent).toContain("The destination address has never sent a transaction on Hyperliquid.");
		expect(container.textContent).toContain("0x4444444444444444444444444444444444444444");
		const confirm = getButton(container, "Send with Fee");
		expect(confirm.disabled).toBe(true);

		const acknowledgement = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
		act(() => acknowledgement?.click());
		expect(confirm.disabled).toBe(false);
		await clickAndFlush(confirm);

		expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce();
		expect(testState.exchangeMutations.spotSend).toHaveBeenCalledWith(
			expect.objectContaining({ amount: "1", destination: "0x4444444444444444444444444444444444444444" }),
		);
	});

	it("locks the draft while the destination check runs and drops its answer once the account changed", async () => {
		let resolveCheck!: (value: unknown) => void;
		testState.exchangeIdentity.info.preTransferCheck.mockReturnValueOnce(
			new Promise((resolve) => {
				resolveCheck = resolve;
			}),
		);
		renderValidSend(root, container);
		act(() => getButton(container, "Send").click());

		expect(getAmountInput(container).disabled).toBe(true);
		expect(container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]')?.disabled).toBe(true);

		act(() => {
			testState.walletSession.address = "0x3333333333333333333333333333333333333333";
			testState.exchangeIdentity.clientKey = "0x3333333333333333333333333333333333333333";
			root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true }));
		});
		await act(async () => {
			resolveCheck({ fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true });
			for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
		});

		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
	});

	it("discards an acknowledged review when the account changes, even after switching back", async () => {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "1.0",
			isSanctioned: false,
			userExists: false,
			userHasSentTx: false,
		});
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));
		act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
		expect(getButton(container, "Send with Fee").disabled).toBe(false);

		act(() => {
			testState.exchangeIdentity.clientKey = "0x3333333333333333333333333333333333333333";
			testState.walletSession.address = "0x3333333333333333333333333333333333333333";
			root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true }));
		});
		expect(container.textContent).not.toContain("one-time fee");

		act(() => {
			testState.exchangeIdentity.clientKey = "0x1111111111111111111111111111111111111111";
			testState.walletSession.address = "0x1111111111111111111111111111111111111111";
			root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true }));
		});
		expect(container.textContent).not.toContain("one-time fee");
		expect(container.querySelector('input[placeholder="Destination address"]')).not.toBeNull();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	it("discards an acknowledged review when only the provider lifecycle is replaced", async () => {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "1.0",
			isSanctioned: false,
			userExists: false,
			userHasSentTx: false,
		});
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));
		act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
		expect(getButton(container, "Send with Fee").disabled).toBe(false);

		act(() => {
			testState.exchangeIdentity.exchangeLifecycle = { active: true, id: Symbol("replacement") };
			root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true }));
		});

		expect(container.textContent).not.toContain("one-time fee");
		expect(container.querySelector('input[placeholder="Destination address"]')).not.toBeNull();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	async function openFeeReview(amount: string) {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "1.0",
			isSanctioned: false,
			userExists: false,
			userHasSentTx: true,
		});
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		act(() => {
			if (destinationInput) setInputValue(destinationInput, "0x4444444444444444444444444444444444444444");
			setInputValue(getAmountInput(container), amount);
		});
		await clickAndFlush(getButton(container, "Send"));
		const amountRow = [...container.querySelectorAll("div")].find(
			(element) => element.children.length === 2 && element.children[0]?.textContent === "Amount",
		);
		act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
		return amountRow?.children[1]?.textContent ?? "";
	}

	it("sends exactly once, through the execution guards, the amount and token the review shows", async () => {
		testState.runGuardsOnMutation = true;
		const shownAmount = await openFeeReview("1.25");
		await clickAndFlush(getButton(container, "Send with Fee"));

		await vi.waitFor(() => expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce());
		const sent = testState.exchangeMutations.spotSend.mock.calls[0]?.[0] as { amount: string; token: string };
		expect(shownAmount).toBe(`${sent.amount} USDC`);
		expect(sent.amount).toBe("1.25");
		expect(sent.token).toContain("USDC");
	});

	it("sends nothing when the account changes while a reviewed send waits before the SDK", async () => {
		let release!: () => void;
		testState.beforeSdk.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				release = resolve;
			}),
		);
		testState.runGuardsOnMutation = true;
		await openFeeReview("1.25");
		act(() => getButton(container, "Send with Fee").click());
		await vi.waitFor(() => expect(testState.beforeSdk).toHaveBeenCalledOnce());

		act(() => {
			testState.exchangeIdentity.clientKey = "0x3333333333333333333333333333333333333333";
			testState.walletSession.address = "0x3333333333333333333333333333333333333333";
			root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true }));
		});
		await act(async () => {
			release();
			for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
		});

		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
	});

	it("returns from the review to the form without sending", async () => {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "0.0",
			isSanctioned: false,
			userExists: true,
			userHasSentTx: false,
		});
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));

		expect(container.textContent).not.toContain("one-time fee");
		expect(getButton(container, "Send").disabled).toBe(true);
		act(() => getButton(container, "Back").click());

		expect(container.querySelector('input[placeholder="Destination address"]')).not.toBeNull();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
	});

	it("refuses a sanctioned destination without sending", async () => {
		testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
			fee: "0.0",
			isSanctioned: true,
			userExists: true,
			userHasSentTx: true,
		});
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));

		expect(toastMocks.error).toHaveBeenCalledWith("Unable to send funds to this address.");
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	describe("when the destination answer changes before signing", () => {
		const KNOWN_DESTINATION = { fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true };
		const ACTIVATION_FEE_CHANGED =
			"The account activation fee changed before signing. Review the updated fee and try again.";

		async function sendWithRecheckAnswer(answer: unknown, initialAccountType: "spot" | "perp" = "spot") {
			testState.runGuardsOnMutation = true;
			testState.exchangeIdentity.info.preTransferCheck
				.mockResolvedValueOnce(KNOWN_DESTINATION)
				.mockResolvedValueOnce(answer);
			const onOpenChange = vi.fn();
			renderValidSend(root, container, onOpenChange, initialAccountType);
			await clickAndFlush(getButton(container, "Send"));
			await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false));
		}

		it.each(["spot", "perp"] as const)(
			"asks again inside the funds lock and sends nothing from the %s account when a fee appeared",
			async (accountType) => {
				await sendWithRecheckAnswer(
					{ fee: "1.0", isSanctioned: false, userExists: false, userHasSentTx: false },
					accountType,
				);

				const check = testState.exchangeIdentity.info.preTransferCheck;
				expect(check).toHaveBeenCalledTimes(2);
				expect(check.mock.calls[1]?.[0]).toEqual({
					user: "0x4444444444444444444444444444444444444444",
					source: "0x1111111111111111111111111111111111111111",
				});
				expect(check.mock.calls[1]?.[1]).toBeInstanceOf(AbortSignal);
				expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
				expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
				expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(ACTIVATION_FEE_CHANGED);
				expect(toastMocks.success).not.toHaveBeenCalled();
			},
		);

		it("sends nothing when the destination became sanctioned", async () => {
			await sendWithRecheckAnswer({ ...KNOWN_DESTINATION, isSanctioned: true });

			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith("Unable to send funds to this address.");
		});

		it.each([
			["a failed request", new Error("down")],
			["an answer without userExists", { fee: "0.0", isSanctioned: false, userHasSentTx: true }],
		])("sends nothing after %s inside the funds lock", async (_case, answer) => {
			testState.runGuardsOnMutation = true;
			testState.exchangeIdentity.info.preTransferCheck.mockResolvedValueOnce(KNOWN_DESTINATION);
			if (answer instanceof Error) testState.exchangeIdentity.info.preTransferCheck.mockRejectedValueOnce(answer);
			else testState.exchangeIdentity.info.preTransferCheck.mockResolvedValueOnce(answer);
			renderValidSend(root, container);
			await clickAndFlush(getButton(container, "Send"));

			await vi.waitFor(() =>
				expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(
					"Unable to check the destination address. Nothing was sent.",
				),
			);
			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
		});

		it("keeps the draft of a send stopped by the recheck", async () => {
			await sendWithRecheckAnswer({ fee: "1.0", isSanctioned: false, userExists: false, userHasSentTx: false });

			act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: false })));
			act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
			expect(container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]')?.value).toBe(
				"0x4444444444444444444444444444444444444444",
			);
			expect(getAmountInput(container).value).toBe("1");
		});

		it("sends a reviewed fee send once when the fresh answer still shows the reviewed fee", async () => {
			testState.runGuardsOnMutation = true;
			await openFeeReview("1");
			await clickAndFlush(getButton(container, "Send with Fee"));

			await vi.waitFor(() => expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce());
			expect(testState.exchangeIdentity.info.preTransferCheck).toHaveBeenCalledTimes(2);
		});
	});

	it("refuses the zero address as a Send destination without checking or sending", async () => {
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
		if (!destinationInput) throw new Error("Destination input not found");
		act(() => {
			setInputValue(destinationInput, "0x0000000000000000000000000000000000000000");
			setInputValue(getAmountInput(container), "1");
		});

		expect(container.querySelector('[data-testid="field-error"]')?.textContent).toBe(INVALID_DESTINATION);
		expect(getButton(container, "Send").disabled).toBe(true);
		await clickAndFlush(getButton(container, "Send"));
		expect(testState.exchangeIdentity.info.preTransferCheck).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	it.each([
		["the Perps account", "disabled", "perp", USDC_SYSTEM_ADDRESS],
		["the Perps account", "disabled", "perp", HYPE_SYSTEM_ADDRESS],
		["the Spot account", "disabled", "spot", HYPE_SYSTEM_ADDRESS],
		["the Spot account", "disabled", "spot", USDC_SYSTEM_ADDRESS],
		["the Spot account", "disabled", "spot", "0x20000000000000000000000000000000000000C8"],
		["the unified Trading Account", "unifiedAccount", "spot", USDC_SYSTEM_ADDRESS],
		["the unified Trading Account", "unifiedAccount", "perp", HYPE_SYSTEM_ADDRESS],
	] as const)(
		"refuses a HyperCore system address as a Send destination from %s (%s mode, %s entry, %s) without checking or sending",
		async (_account, mode, initialAccountType, systemAddress) => {
			testState.balances.accountAbstraction = mode;
			testState.runGuardsOnMutation = true;
			act(() => root.render(createElement(SendModal, { initialAccountType, onOpenChange: vi.fn(), open: true })));
			const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
			if (!destinationInput) throw new Error("Destination input not found");
			act(() => {
				setInputValue(destinationInput, systemAddress);
				setInputValue(getAmountInput(container), "1");
			});

			expect(container.querySelector('[data-testid="field-error"]')?.textContent).toBe(SYSTEM_ADDRESS_DESTINATION);
			expect(destinationInput.getAttribute("aria-invalid")).toBe("true");
			expect(getButton(container, "Send").disabled).toBe(true);
			await clickAndFlush(getButton(container, "Send"));
			expect(testState.exchangeIdentity.info.preTransferCheck).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(toastMocks.error).not.toHaveBeenCalled();

			act(() => setInputValue(destinationInput, "0x4444444444444444444444444444444444444444"));
			expect(container.querySelector('[data-testid="field-error"]')).toBeNull();
			expect(getButton(container, "Send").disabled).toBe(false);
		},
	);

	it("refuses a HyperCore system address in both send pre-execution guards before asking about the destination", async () => {
		act(() => root.render(createElement(SendModal, { onOpenChange: vi.fn(), open: true })));
		const signal = new AbortController().signal;

		await expect(
			testState.exchangeGuards.get("sendAsset")?.(
				{
					amount: "1",
					destination: HYPE_SYSTEM_ADDRESS,
					destinationDex: "spot",
					sourceDex: "spot",
					token: "USDC:0",
				},
				signal,
			),
		).rejects.toMatchObject({ name: "LocalizedActionError", message: SYSTEM_ADDRESS_DESTINATION });
		await expect(
			testState.exchangeGuards.get("spotSend")?.(
				{ amount: "1", destination: USDC_SYSTEM_ADDRESS, token: "USDC:0" },
				signal,
			),
		).rejects.toMatchObject({ name: "LocalizedActionError", message: SYSTEM_ADDRESS_DESTINATION });
		expect(testState.exchangeIdentity.info.preTransferCheck).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	it.each([
		["spotSend", "disabled", "spot"],
		["sendAsset", "disabled", "perp"],
		["sendAsset", "unifiedAccount", "spot"],
	] as const)(
		"refuses at the %s SDK boundary (%s mode, %s entry) a destination that became a HyperCore system address after the form check",
		async (method, mode, initialAccountType) => {
			testState.balances.accountAbstraction = mode;
			testState.runGuardsOnMutation = true;
			testState.beforeSdk.mockImplementationOnce(async (_method: string, params: { destination?: string }) => {
				params.destination = HYPE_SYSTEM_ADDRESS;
			});
			const onOpenChange = vi.fn();
			renderValidSend(root, container, onOpenChange, initialAccountType);
			await clickAndFlush(getButton(container, "Send"));

			await vi.waitFor(() => expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(SYSTEM_ADDRESS_DESTINATION));
			expect(testState.beforeSdk).toHaveBeenCalledExactlyOnceWith(method, expect.any(Object));
			expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(toastMocks.success).not.toHaveBeenCalled();
			expect(toastMocks.warning).not.toHaveBeenCalled();
			expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

			act(() => root.render(createElement(SendModal, { initialAccountType, onOpenChange: vi.fn(), open: false })));
			act(() => root.render(createElement(SendModal, { initialAccountType, onOpenChange: vi.fn(), open: true })));
			expect(container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]')?.value).toBe(
				"0x4444444444444444444444444444444444444444",
			);
		},
	);

	it.each([
		["a failed request", () => testState.exchangeIdentity.info.preTransferCheck.mockRejectedValue(new Error("down"))],
		[
			"an unexpected answer",
			() =>
				testState.exchangeIdentity.info.preTransferCheck.mockResolvedValue({
					fee: "unknown",
					isSanctioned: false,
					userHasSentTx: true,
				}),
		],
	])("sends nothing after %s from the destination check", async (_case, arrange) => {
		arrange();
		renderValidSend(root, container);
		await clickAndFlush(getButton(container, "Send"));

		expect(toastMocks.error).toHaveBeenCalledWith("Unable to check the destination address. Nothing was sent.");
		expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
	});

	describe("when the destination check answers long after the Send click", () => {
		const DESTINATION = "0x4444444444444444444444444444444444444444";
		const KNOWN_DESTINATION = { fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true };
		const answerAfter = (ms: number, answer: object) => () =>
			new Promise<object>((resolve) => setTimeout(() => resolve(answer), ms));

		beforeEach(() => {
			vi.useFakeTimers({
				toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
			});
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		async function clickSendAndWait(ms: number) {
			const wallClock = Date.now();
			const monotonicClock = performance.now();
			await act(async () => {
				getButton(container, "Send").click();
				await vi.advanceTimersByTimeAsync(ms);
				for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
			});
			expect(Date.now() - wallClock).toBeGreaterThanOrEqual(ms);
			expect(performance.now() - monotonicClock).toBeGreaterThanOrEqual(ms);
		}

		it("sends nothing and says so when the check answered 16 seconds after the click", async () => {
			testState.exchangeIdentity.info.preTransferCheck.mockImplementation(answerAfter(16_000, KNOWN_DESTINATION));
			renderValidSend(root, container);
			await clickSendAndWait(16_000);

			expect(testState.exchangeIdentity.info.preTransferCheck).toHaveBeenCalledOnce();
			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
			expect(toastMocks.error).toHaveBeenCalledOnce();
			expect(toastMocks.error).toHaveBeenCalledWith("Unable to check the destination address. Nothing was sent.");
			expect(toastMocks.success).not.toHaveBeenCalled();
			expect(toastMocks.warning).not.toHaveBeenCalled();
			expect(container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]')?.value).toBe(
				DESTINATION,
			);
			expect(getAmountInput(container).value).toBe("1");

			testState.exchangeIdentity.info.preTransferCheck.mockImplementation(answerAfter(1_000, KNOWN_DESTINATION));
			await clickSendAndWait(1_000);

			expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce();
			expect(toastMocks.error).toHaveBeenCalledOnce();
		});

		it("sends once when the check answered 14 seconds after the click", async () => {
			testState.exchangeIdentity.info.preTransferCheck.mockImplementation(answerAfter(14_000, KNOWN_DESTINATION));
			renderValidSend(root, container);
			await clickSendAndWait(14_000);

			expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce();
			expect(testState.exchangeMutations.spotSend).toHaveBeenCalledWith(
				expect.objectContaining({ amount: "1", destination: DESTINATION }),
			);
			expect(testState.exchangeMutations.sendAsset).not.toHaveBeenCalled();
			expect(toastMocks.error).not.toHaveBeenCalled();
		});

		it("still asks for the review after a late answer and sends once on the new confirmation", async () => {
			testState.exchangeIdentity.info.preTransferCheck.mockImplementation(
				answerAfter(16_000, { fee: "1.0", isSanctioned: false, userExists: false, userHasSentTx: true }),
			);
			renderValidSend(root, container);
			await clickSendAndWait(16_000);

			expect(testState.exchangeMutations.spotSend).not.toHaveBeenCalled();
			expect(toastMocks.error).not.toHaveBeenCalled();
			expect(container.textContent).toContain("one-time fee of 1.0");

			act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click());
			await clickAndFlush(getButton(container, "Send with Fee"));

			expect(testState.exchangeMutations.spotSend).toHaveBeenCalledOnce();
			expect(toastMocks.error).not.toHaveBeenCalled();
		});
	});
});

function renderValidSend(
	root: Root,
	container: HTMLElement,
	onOpenChange = vi.fn(),
	initialAccountType: "spot" | "perp" = "spot",
) {
	act(() => root.render(createElement(SendModal, { onOpenChange, open: true, initialAccountType })));
	const destinationInput = container.querySelector<HTMLInputElement>('input[placeholder="Destination address"]');
	if (!destinationInput) throw new Error("Destination input not found");
	act(() => {
		setInputValue(destinationInput, "0x4444444444444444444444444444444444444444");
		setInputValue(getAmountInput(container), "1");
	});
}

function renderValidTransfer(root: Root, container: HTMLElement, onOpenChange = vi.fn()) {
	act(() => root.render(createElement(TransferModal, { onOpenChange, open: true })));
	act(() => setInputValue(getAmountInput(container), "1"));
}

async function clickAndFlush(button: HTMLButtonElement) {
	await act(async () => {
		button.click();
		for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
	});
}

// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { ApiRequestError, HttpRequestError } from "@nktkas/hyperliquid";
import { ExchangeRequestInvalidatedError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { act, type ButtonHTMLAttributes, createElement, type ReactNode, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountOutcomeHost } from "@/components/funds-action/account-outcome-toast";
import { GlobalModals } from "@/components/trade/components/global-modals";
import { MobileBalancesTab } from "@/components/trade/mobile/mobile-balances-tab";
import { BalancesTab } from "@/components/trade/positions/balances-tab";
import { defaultNumberFormatLocale } from "@/config/i18n";
import {
	getGlobalModalOpening,
	useDepositModalActions,
	useGlobalModalType,
	useSendModalActions,
	useTransferModalActions,
} from "@/stores/use-global-modal-store";
import { useGlobalSettingsActions } from "@/stores/use-global-settings-store";
import { getSendDraft, resetSendDraft } from "@/stores/use-send-draft-store";
import { createI18nRoot } from "./harness/react";
import {
	resetWalletSessionStage,
	SESSION_OWNER,
	setWalletSessionStage,
	type WalletSessionStage,
} from "./harness/wallet-session-stage";

// A Send, Transfer or Withdraw request that is in flight while its dialog unmounts, through the real GlobalModals,
// dialogs, legal gate, legal status query, useExchange (scheduler, funds lock, legal re-check), modal store,
// accountOutcomeToast and a TanStack router. The SDK client, info answers, wallet libraries and Sonner are fakes.

const ALLOWED = { acceptedTerms: true, userAllowed: true, restrictions: "n" };
const DESTINATION = "0x4444444444444444444444444444444444444444";

const notices = vi.hoisted(() => ({
	list: [] as Array<{ id: string; kind: string; title: unknown; description: unknown }>,
	dismissed: [] as string[],
	listeners: new Set<() => void>(),
}));
vi.mock("sonner", () => {
	const publish = (kind: string) => (title: unknown, options?: { id?: string; description?: unknown }) => {
		notices.list = [...notices.list, { id: options?.id ?? "", kind, title, description: options?.description }];
		for (const listener of notices.listeners) listener();
	};
	return {
		toast: {
			dismiss: (id: string) => notices.dismissed.push(id),
			error: publish("error"),
			success: publish("success"),
			warning: publish("warning"),
		},
	};
});

const balances = vi.hoisted(() => ({ accountAbstraction: "disabled" }));
const pageState = vi.hoisted(() => {
	const listeners = new Set<() => void>();
	let current: { env: "Mainnet" | "Testnet"; tab: "desktop" | "phone" | null } = { env: "Mainnet", tab: null };
	return {
		get: () => current,
		set: (next: Partial<typeof current>) => {
			current = { ...current, ...next };
			for (const listener of listeners) listener();
		},
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
});
const sdk = vi.hoisted(() => ({
	legalCheck: vi.fn(),
	preTransferCheck: vi.fn(),
	userAbstraction: vi.fn(),
	assertFreshGeoAllowed: vi.fn(),
	user: { sendAsset: vi.fn(), spotSend: vi.fn(), usdClassTransfer: vi.fn(), withdraw3: vi.fn() },
}));

vi.mock("@sairn/ui", () => {
	const box = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
	const button = ({ children, disabled, onClick }: ButtonHTMLAttributes<HTMLButtonElement>) =>
		createElement("button", { disabled, onClick, type: "button" }, children);
	return {
		Table: box,
		TableBody: box,
		TableCell: box,
		TableHead: box,
		TableHeader: box,
		TableRow: box,
		Tooltip: box,
		AdaptiveModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
			open ? createElement("section", { role: "dialog" }, children) : null,
		Button: button,
		ButtonIcon: button,
		Checkbox: () => null,
		ModalContent: box,
		ModalDescription: box,
		ModalHeader: box,
		ModalTitle: box,
		Select: () => null,
		TextInput: ({ value, onChange, "aria-label": label }: Record<string, unknown>) =>
			createElement("input", { value, onChange, "aria-label": label } as object),
	};
});
vi.mock("@/components/ui/number-input", () => ({
	NumberInput: ({ label, value, onChange }: { label: string; value: string; onChange: () => void }) =>
		createElement("input", { "aria-label": label, value, onChange }),
}));

vi.mock("@privy-io/react-auth", async () => (await import("./harness/wallet-session-stage")).privyMock);
vi.mock("wagmi", async () => (await import("./harness/wallet-session-stage")).wagmiMock);
vi.mock("@privy-io/wagmi", async () => (await import("./harness/wallet-session-stage")).privyWagmiMock);
vi.mock("@sairn/hl-react/provider", async () => {
	const { useHyperliquidSession } = await import("./harness/wallet-session-stage");
	const exchangeLifecycle = { active: true, id: Symbol("exchange-lifecycle") };
	return {
		useHyperliquid: () => ({
			exchangeLifecycle,
			...useHyperliquidSession(),
			env: useSyncExternalStore(pageState.subscribe, pageState.get).env,
			builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
			enforceLegalActions: true,
			exchangeSession: { active: true },
			info: { legalCheck: sdk.legalCheck, preTransferCheck: sdk.preTransferCheck },
		}),
	};
});
vi.mock("@sairn/hl-react/transport-provider", () => ({
	useHyperliquidTransport: () => ({ env: "Mainnet", info: { legalCheck: sdk.legalCheck } }),
}));
vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({ agentPublicKey: null, trading: null, user: sdk.user, userWalletMismatch: false }),
}));
vi.mock("@/lib/hyperliquid", async () => {
	const { hyperliquidSessionMock } = await import("./harness/wallet-session-stage");
	const { useHyperliquid } = await import("@sairn/hl-react/provider");
	const { useExchange } = await import("@sairn/hl-react/hooks/useExchange");
	const { useLegalStatus } = await import("@sairn/hl-react/signing/use-legal-status");
	const { classifyLegalStatusError } = await import("@sairn/hl-react/legal");
	return {
		...hyperliquidSessionMock,
		classifyLegalStatusError,
		infoQueryOptions: () => ({ queryKey: [] }),
		useExchange,
		useHyperliquid,
		useInfo: () => ({
			data: undefined,
			isError: false,
			isFetching: false,
			isSuccess: false,
			refetch: async () => ({}),
		}),
		useLegalStatus,
	};
});
vi.mock("@/lib/hyperliquid/markets/use-spot-tokens", () => ({
	useSpotTokens: () => ({
		getToken: (name: string) => ({ name, displayName: name, tokenId: 0, transferDecimals: 6 }),
	}),
}));

vi.mock("@/hooks/trade/use-account-balances", async () => {
	const { useHyperliquidSession } = await import("./harness/wallet-session-stage");
	return {
		isSupportedAccountAbstraction: (value: unknown) => value === "disabled" || value === "unifiedAccount",
		isTokenSpotBalance: (balance: object) => "token" in balance,
		useDefaultDexBalances: () => {
			const connected = useHyperliquidSession().clientKey !== "disconnected";
			return {
				accountAbstraction: connected ? balances.accountAbstraction : null,
				marginSummary: null,
				perpSummary: null,
				spotAvailableAfterMaintenance: null,
				spotBalances: connected ? [{ coin: "USDC", entryNtl: "0", hold: "0", token: 0, total: "100" }] : [],
				withdrawable: connected ? "40" : "0",
				spotStateStatus: connected ? "success" : "idle",
				perpStateStatus: connected ? "success" : "idle",
				spotStateReceivedAt: Date.now(),
				perpStateReceivedAt: Date.now(),
				isDataStale: false,
				hasError: false,
			};
		},
	};
});
vi.mock("@/hooks/trade/use-balance-rows", async () => {
	const { useWalletSession } = await import("@/hooks/wallet/use-wallet-session");
	const row = { asset: "USDC", type: "spot", available: "100", transferable: "100", total: "100", usdValue: "100" };
	return {
		useBalanceRows: () => {
			const { isConnected } = useWalletSession();
			const rows = isConnected ? [row] : [];
			return {
				accountAbstraction: balances.accountAbstraction,
				accountDataReady: isConnected,
				accountModeReady: isConnected,
				balances: rows,
				hasError: false,
				internalTransfersEnabled: isConnected,
				isConnected,
				isDataStale: false,
				isLoading: false,
				perpBalances: [],
				perpFundsActionsEnabled: isConnected,
				spotBalanceRows: rows,
			};
		},
	};
});
vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin }: { coin: string }) => createElement("span", null, coin),
}));
vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));
vi.mock("@/hooks/trade/use-account-abstraction-guard", () => ({
	AccountAbstractionExecutionError: class AccountAbstractionExecutionError extends Error {},
	useAccountAbstractionPreExecutionGuard: () => async () => {},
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
			assertFreshGeoAllowed: sdk.assertFreshGeoAllowed,
		}),
	};
});
vi.mock("@/hooks/wallet/use-email-embedded-wallet", () => ({
	useEmailEmbeddedWallet: () => ({
		emailAddress: null,
		embeddedWalletAddress: undefined,
		embeddedWalletError: null,
		ensureEmailEmbeddedWallet: async () => {},
		isCreatingEmbeddedWallet: false,
		needsEmbeddedWallet: false,
		shouldUseEmbeddedWallet: false,
	}),
}));
vi.mock("@/hooks/wallet/use-explicit-terms-acceptance", () => ({
	useExplicitTermsAcceptance: () => ({ isPending: false, mutateAsync: async () => {}, error: null, reset: () => {} }),
}));

vi.mock("@/hooks/trade/use-usdc-routing", async (importOriginal) => {
	const data = { depositRoute: "bridge", withdrawalRoute: "bridge" };
	return {
		...(await importOriginal<typeof import("@/hooks/trade/use-usdc-routing")>()),
		useFreshUsdcRouting: () => async () => data,
		useUsdcRouting: () => ({ data, isError: false, isFetching: false, refetch: async () => ({ data }) }),
	};
});
vi.mock("@/hooks/trade/use-cctp-withdrawal-fee", () => ({
	useCctpWithdrawalFee: () => ({ data: "1", isError: false, isFetching: false, isSuccess: true }),
}));
vi.mock("@/hooks/trade/use-cctp-deposit-fee", () => ({
	useCctpDepositFee: () => ({ data: undefined, isError: false, isLoading: false }),
}));
vi.mock("@/hooks/trade/use-cctp-deposit-tracking", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/trade/use-cctp-deposit-tracking")>()),
	useCctpDepositTracking: () => ({ data: undefined, isError: false, recoveryRecord: null, unacknowledgedOutcomes: [] }),
}));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, path: "external", reason: null, unavailableReason: null }),
}));
vi.mock("@/lib/hyperliquid/use-deposit", () => ({
	useDeposit: () => ({
		balance: "0",
		balanceStatus: "idle",
		maxAmount: "0",
		reset: () => {},
		sponsoredCctpReadiness: { failure: null, retry: () => {}, status: "ready" },
		status: "idle",
		validate: () => ({ error: null, valid: false }),
		walletProviderStatus: "ready",
	}),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/lazy", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/lazy")>()),
	createLazyComponent: () => () => null,
}));
vi.mock("@/lib/lifi/bridge-execution-state", () => ({ useHasExistingBridgeExecution: () => false }));
vi.mock("@/hooks/trade/use-privy-fiat-funding-offer", () => ({ usePrivyFiatFundingOffer: () => null }));
vi.mock("@/lib/trade/privy-fiat-funding-launch", () => ({ warmPrivyFiatFundingHost: () => {} }));
vi.mock("@/components/trade/tradebox/deposit/deposit-form", () => ({ DepositForm: () => null }));
vi.mock("@/components/trade/tradebox/deposit/withdraw-form", () => ({
	WithdrawForm: (props: { amount: string; onAmountChange: (amount: string) => void; onSubmit: () => void }) =>
		createElement(
			"div",
			null,
			createElement("input", {
				"aria-label": "Amount",
				value: props.amount,
				onChange: (event: { target: { value: string } }) => props.onAmountChange(event.target.value),
			}),
			createElement("button", { onClick: props.onSubmit, type: "button" }, "Withdraw"),
		),
}));

vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: () => {} }));
vi.mock("@/components/trade/components/legal-acceptance-modal", () => ({
	LegalAcceptanceModal: ({ state, onRetryStatus }: { state: string; onRetryStatus: () => void }) =>
		createElement("button", { type: "button", "data-legal-state": state, onClick: () => onRetryStatus() }, "Try again"),
}));
vi.mock("@/components/trade/components/position-dialog-host-gate", () => ({ PositionDialogHostGate: () => null }));
vi.mock("@/components/trade/components/position-market-close-submit-host-gate", () => ({
	PositionMarketCloseSubmitHostGate: () => null,
}));
vi.mock("@/components/trade/components/lazy-global-modals", async () => {
	const Stub = () => null;
	return {
		CommandMenu: Stub,
		DepositModal: (await import("@/components/trade/tradebox/deposit-modal")).DepositModal,
		GlobalSettingsModal: Stub,
		PositionMarketCloseModal: Stub,
		SendModal: (await import("@/components/trade/positions/send-modal")).SendModal,
		SpotSwapModal: Stub,
		TransferModal: (await import("@/components/trade/positions/transfer-modal")).TransferModal,
		useIdleGlobalModalPreload: () => {},
	};
});

interface ModalActions {
	send: ReturnType<typeof useSendModalActions>;
	transfer: ReturnType<typeof useTransferModalActions>;
	deposit: ReturnType<typeof useDepositModalActions>;
}

let modalActions: ModalActions;
let storedModal: string | null = null;
let setNumberFormatLocale: ReturnType<typeof useGlobalSettingsActions>["setNumberFormatLocale"];

function Page() {
	storedModal = useGlobalModalType();
	setNumberFormatLocale = useGlobalSettingsActions().setNumberFormatLocale;
	modalActions = {
		send: useSendModalActions(),
		transfer: useTransferModalActions(),
		deposit: useDepositModalActions(),
	};
	const { tab } = useSyncExternalStore(pageState.subscribe, pageState.get);
	return createElement(
		"main",
		null,
		tab === "desktop" && createElement(BalancesTab),
		tab === "phone" && createElement(MobileBalancesTab),
		createElement(GlobalModals, { enableLegalGate: true }),
	);
}

function openDialog(dialog: Dialog) {
	if (dialog === "Send") modalActions.send.open("USDC", "spot");
	else if (dialog === "Transfer") modalActions.transfer.open("toPerp");
	else modalActions.deposit.open("withdraw");
}

function Notices() {
	const list = useSyncExternalStore(
		(listener) => {
			notices.listeners.add(listener);
			return () => notices.listeners.delete(listener);
		},
		() => notices.list,
	);
	return createElement(
		"aside",
		null,
		list.map((notice, index) =>
			createElement(
				"div",
				{ key: `${notice.id}:${index}` },
				createElement("p", { "data-kind": notice.kind }, notice.title as ReactNode),
				createElement("small", null, notice.description as ReactNode),
			),
		),
	);
}

const DIALOGS = {
	Send: { method: "spotSend", success: "Sent 10 USDC", unknown: "Send status unknown" },
	Transfer: { method: "usdClassTransfer", success: "Transfer confirmed", unknown: "Transfer status unknown" },
	Withdraw: { method: "withdraw3", success: "Withdrawal submitted", unknown: "Withdrawal status unknown" },
} as const;
type Dialog = keyof typeof DIALOGS;
type Outcome = "success" | "unknown" | "rejection" | "stopped";
const DIALOG_NAMES = Object.keys(DIALOGS) as Dialog[];
const OUTCOMES: Outcome[] = ["success", "unknown", "rejection"];
const REJECTION = "Exchange says no";
const STOPPED = "The active wallet or network changed. Review the account and try again.";
const CHECK_HISTORY = "Check your balances and the Deposits & Withdrawals history before retrying.";

function messageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

const CHINESE: Messages = {
	[messageId("Sent {sentAmount} {sentToken}")]: [["sentAmount"], " ", ["sentToken"], " 已发送"],
	[messageId("Send status unknown")]: "发送状态未知",
	[messageId("Transfer confirmed")]: "划转已确认",
	[messageId("Transfer status unknown")]: "划转状态未知",
	[messageId("Perp")]: "永续",
	[messageId("Spot")]: "现货",
	[messageId("Withdrawal submitted")]: "提款已提交",
	[messageId("Withdrawal status unknown")]: "提款状态未知",
	[messageId(`You'll receive <0>\${netReceived}</0> on Arbitrum after confirmation.`)]: [
		"您将收到 <0>$",
		["netReceived"],
		"</0>。",
	],
	[messageId(CHECK_HISTORY)]: "重试前请核对记录。",
	[messageId(STOPPED)]: "当前钱包或网络已变化。",
};
const CHINESE_NOTICES: Record<Dialog, Record<"success" | "unknown" | "stopped", [string, string]>> = {
	Send: {
		success: ["success: 12,5 USDC 已发送", ""],
		unknown: ["warning: 发送状态未知", "重试前请核对记录。"],
		stopped: ["error: 当前钱包或网络已变化。", ""],
	},
	Transfer: {
		success: ["success: 划转已确认", "12,5 USDC · 现货 → 永续"],
		unknown: ["warning: 划转状态未知", "重试前请核对记录。"],
		stopped: ["error: 当前钱包或网络已变化。", ""],
	},
	Withdraw: {
		success: ["success: 提款已提交", "您将收到 $11,50。"],
		unknown: ["warning: 提款状态未知", "重试前请核对记录。"],
		stopped: ["error: 当前钱包或网络已变化。", ""],
	},
};

describe("a funds request in flight while its dialog unmounts", () => {
	let container: HTMLDivElement;
	let root: Root;
	let client: QueryClient;
	let history: ReturnType<typeof createMemoryHistory>;
	let previousLocks: PropertyDescriptor | undefined;
	let settleHeld: (outcome: Outcome) => void = () => {};

	async function flush(ms = 0) {
		for (let round = 0; round < 12; round += 1) {
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, ms));
			});
		}
	}

	beforeEach(async () => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		const tails = new Map<string, Promise<unknown>>();
		previousLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				request: (name: string, ...rest: unknown[]) => {
					const callback = rest.at(-1) as (lock: unknown) => unknown;
					const run = (tails.get(name) ?? Promise.resolve()).then(() => callback({ name, mode: "exclusive" }));
					tails.set(
						name,
						run.catch(() => {}),
					);
					return run;
				},
			},
		});
		window.localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${SESSION_OWNER}`,
			JSON.stringify({ version: 1, epoch: "11111111-1111-4111-8111-111111111111", state: "active" }),
		);
		resetWalletSessionStage("connected");
		balances.accountAbstraction = "disabled";
		pageState.set({ env: "Mainnet", tab: null });
		resetSendDraft();
		notices.list = [];
		notices.dismissed = [];
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.spyOn(window, "scrollTo").mockImplementation(() => {});
		sdk.legalCheck.mockResolvedValue(ALLOWED);
		sdk.preTransferCheck.mockResolvedValue({ fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true });
		sdk.assertFreshGeoAllowed.mockResolvedValue(undefined);
		client = new QueryClient({ defaultOptions: { mutations: { networkMode: "always" } } });

		const rootRoute = createRootRoute({ component: Outlet });
		const page = (path: string) =>
			createRoute({ getParentRoute: () => rootRoute, path, component: () => createElement(Page) });
		history = createMemoryHistory({ initialEntries: ["/portfolio", "/trade"], initialIndex: 1 });
		const router = createRouter({ routeTree: rootRoute.addChildren([page("/portfolio"), page("/trade")]), history });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		await act(async () =>
			root.render(
				createElement(
					QueryClientProvider,
					{ client },
					createElement(Notices),
					createElement(AccountOutcomeHost),
					createElement(RouterProvider, { router: router as never }),
				),
			),
		);
		await flush();
	});

	afterEach(async () => {
		await act(async () => settleHeld("success"));
		await flush();
		act(() => {
			for (const actions of Object.values(modalActions)) actions.close();
		});
		act(() => root.unmount());
		client.clear();
		container.remove();
		window.localStorage.clear();
		if (previousLocks) Object.defineProperty(window.navigator, "locks", previousLocks);
		else Reflect.deleteProperty(window.navigator, "locks");
		vi.useRealTimers();
		vi.resetAllMocks();
	});

	function input(label: string): HTMLInputElement | null {
		return container.querySelector(`input[aria-label="${label}"]`);
	}

	function type(label: string, value: string) {
		const field = input(label);
		if (!field) throw new Error(`Missing ${label} input`);
		act(() => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
			field.dispatchEvent(new Event("input", { bubbles: true }));
		});
	}

	function press(label: string) {
		const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
		if (!button) throw new Error(`Missing ${label} button`);
		act(() => button.click());
	}

	function shownNotices() {
		return [...container.querySelectorAll("aside p")].map(
			(notice) => `${notice.getAttribute("data-kind")}: ${notice.textContent}`,
		);
	}

	function shownDescriptions() {
		return [...container.querySelectorAll("aside small")].map((description) => description.textContent);
	}

	async function openAndSubmit(dialog: Dialog, amount = "10") {
		act(() => openDialog(dialog));
		await flush();
		if (dialog === "Send") type("Destination address", DESTINATION);
		type("Amount", amount);
		press(dialog);
		await flush();
	}

	async function submitHeld(
		dialog: Dialog,
		method: keyof typeof sdk.user = DIALOGS[dialog].method,
		amount: string | undefined = undefined,
	) {
		const call = sdk.user[method];
		call.mockReturnValue(
			new Promise((resolve, reject) => {
				settleHeld = (outcome) => {
					if (outcome === "success") resolve({ status: "ok", response: { type: "default" } });
					else if (outcome === "unknown") reject(new HttpRequestError({ detail: "Request timed out" }));
					else if (outcome === "stopped") reject(new ExchangeRequestInvalidatedError());
					else reject(new ApiRequestError({ status: "err", response: REJECTION }));
				};
			}),
		);
		await openAndSubmit(dialog, amount);
		expect(call).toHaveBeenCalledOnce();
		expect(notices.list).toEqual([]);
		return async (outcome: Outcome) => {
			await act(async () => settleHeld(outcome));
			await flush();
			expect(call).toHaveBeenCalledOnce();
		};
	}

	async function failLegalCheck() {
		vi.setSystemTime(Date.now() + 31_000);
		sdk.legalCheck.mockRejectedValue(new HttpRequestError());
		act(() => {
			window.dispatchEvent(new Event("visibilitychange"));
		});
		await vi.waitFor(
			async () => {
				await flush(20);
				expect(container.querySelector("[data-legal-state]")?.getAttribute("data-legal-state")).toBe("error");
			},
			{ timeout: 10_000, interval: 50 },
		);
	}

	async function goBack() {
		await act(async () => history.back());
		await flush();
	}

	const INTERRUPTIONS: Record<string, { run: () => Promise<void>; cases: Array<[Dialog, Outcome]> }> = {
		"the legal check fails": {
			run: failLegalCheck,
			cases: [
				["Send", "success"],
				["Transfer", "unknown"],
				["Withdraw", "rejection"],
			],
		},
		"the user goes back": {
			run: goBack,
			cases: DIALOG_NAMES.flatMap((dialog) => OUTCOMES.map((outcome): [Dialog, Outcome] => [dialog, outcome])),
		},
	};

	function expectReported(dialog: Dialog, outcome: Outcome) {
		const { success, unknown } = DIALOGS[dialog];
		expect(shownNotices()).toHaveLength(1);
		if (outcome === "success") expect(shownNotices()).toEqual([`success: ${success}`]);
		if (outcome === "unknown") expect(shownNotices()).toEqual([`warning: ${unknown}`]);
		if (outcome === "rejection") expect(shownNotices()).toEqual([`error: ${REJECTION}`]);
		if (outcome === "stopped") expect(shownNotices()).toEqual([`error: ${STOPPED}`]);
	}

	it.each(DIALOG_NAMES)("%s reports the result and closes when nothing interrupts it", async (dialog) => {
		const settle = await submitHeld(dialog);
		await settle("success");

		expectReported(dialog, "success");
		expect(storedModal).toBeNull();
	});

	describe.each(Object.keys(INTERRUPTIONS))("when %s", (interruption) => {
		it.each(INTERRUPTIONS[interruption].cases)(
			"%s still reports a %s once and no empty dialog comes back",
			async (dialog, outcome) => {
				const settle = await submitHeld(dialog);
				await INTERRUPTIONS[interruption].run();
				await settle(outcome);

				expectReported(dialog, outcome);
				if (interruption === "the legal check fails") {
					sdk.legalCheck.mockResolvedValue(ALLOWED);
					press("Try again");
					await flush();
				}
				expect(container.querySelector("[data-legal-state]")).toBeNull();
				expect(storedModal).toBeNull();
				expect(input("Amount")).toBeNull();
				expect(shownNotices()).toHaveLength(1);
			},
			20_000,
		);
	});

	it.each(DIALOG_NAMES)("%s leaves a dialog opened after it, and what was typed there, alone", async (dialog) => {
		const settle = await submitHeld(dialog);
		await goBack();
		act(() => openDialog(dialog));
		await flush();
		type("Amount", "7");
		const opening = getGlobalModalOpening();
		await settle("rejection");

		expectReported(dialog, "rejection");
		expect(getGlobalModalOpening()).toBe(opening);
		expect(opening).not.toBeNull();
		expect(input("Amount")?.value).toBe("7");
	});

	it.each(DIALOG_NAMES)("%s does not show its result to another account", async (dialog) => {
		const settle = await submitHeld(dialog);
		act(() => setWalletSessionStage("connected-other-owner" as WalletSessionStage));
		await flush();
		await settle("success");

		expect(notices.list).toEqual([]);
		act(() => setWalletSessionStage("connected"));
		await flush();
		expectReported(dialog, "success");
	});

	describe.each(["wallet-missing", "signed-out", "reconnecting-other-account"] as const)(
		"when the answer arrives during %s",
		(away) => {
			it.each(DIALOG_NAMES.flatMap((dialog) => OUTCOMES.map((outcome): [Dialog, Outcome] => [dialog, outcome])))(
				"%s shows a %s once the same account is back, and never to another one",
				async (dialog, outcome) => {
					const settle = await submitHeld(dialog);
					act(() => setWalletSessionStage(away));
					await flush();
					await settle(outcome);
					expect(notices.list).toEqual([]);

					for (const stage of ["connected-other-owner", "reconnecting-other-account", away] as const) {
						act(() => setWalletSessionStage(stage));
						await flush();
						expect(notices.list).toEqual([]);
					}

					act(() => setWalletSessionStage("connected"));
					await flush();
					expectReported(dialog, outcome);
					expect(storedModal).toBeNull();

					act(() => setWalletSessionStage(away));
					act(() => setWalletSessionStage("connected"));
					await flush();
					expect(notices.list).toHaveLength(1);
				},
			);
		},
	);

	describe("when the language and the number format change while a result waits for its account", () => {
		afterEach(() => act(() => setNumberFormatLocale(defaultNumberFormatLocale)));

		it.each(
			DIALOG_NAMES.flatMap((dialog) =>
				(["success", "unknown", "stopped"] as const).map((outcome) => [dialog, outcome] as const),
			),
		)("%s writes a %s in the language and number format it is shown in", async (dialog, outcome) => {
			const settle = await submitHeld(dialog, DIALOGS[dialog].method, "12.5");
			await goBack();
			act(() => setWalletSessionStage("connected-other-owner"));
			await flush();
			await settle(outcome);
			expect(notices.list).toEqual([]);

			act(() => {
				i18n.loadAndActivate({ locale: "zh", messages: CHINESE });
				setNumberFormatLocale("de-DE");
			});
			act(() => setWalletSessionStage("connected"));
			await flush();

			const [title, description] = CHINESE_NOTICES[dialog][outcome];
			expect(shownNotices()).toEqual([title]);
			expect(shownDescriptions()).toEqual([description]);
		});
	});

	it.each(DIALOG_NAMES)("%s reports a started request that stops unsent after its dialog unmounts", async (dialog) => {
		const settle = await submitHeld(dialog);
		await goBack();
		await settle("stopped");

		expectReported(dialog, "stopped");
		expect(storedModal).toBeNull();
	});

	describe("from a unified account", () => {
		beforeEach(async () => {
			balances.accountAbstraction = "unifiedAccount";
			act(() => setWalletSessionStage("connected"));
			await flush();
		});

		it.each(OUTCOMES)("Send still reports a %s once through sendAsset", async (outcome) => {
			const settle = await submitHeld("Send", "sendAsset");
			expect(sdk.user.spotSend).not.toHaveBeenCalled();
			await goBack();
			await settle(outcome);

			expectReported("Send", outcome);
			expect(storedModal).toBeNull();
			expect(input("Amount")).toBeNull();
		});
	});

	it.each(DIALOG_NAMES)("%s sends and reports nothing when the dialog unmounts before the SDK call", async (dialog) => {
		let release: () => void = () => {};
		sdk.assertFreshGeoAllowed.mockReturnValue(
			new Promise<void>((resolve) => {
				release = resolve;
			}),
		);
		await openAndSubmit(dialog);
		expect(sdk.assertFreshGeoAllowed).toHaveBeenCalled();
		await goBack();
		await act(async () => release());
		await flush();

		expect(sdk.user[DIALOGS[dialog].method]).not.toHaveBeenCalled();
		expect(notices.list).toEqual([]);
	});

	describe.each([
		["Transfer", "the phone", "phone", "Transfer"],
		["Transfer", "the desktop", "desktop", "To Perp"],
		["Send", "the desktop", "desktop", "Send"],
	] as const)("%s opened from a row of %s Balances tab", (dialog, _surface, tab, rowAction) => {
		function dialogNode() {
			return container.querySelector('[role="dialog"]');
		}

		function pressIn(scope: Element | null, label: string) {
			const button = [...(scope?.querySelectorAll("button") ?? [])].find((item) => item.textContent?.trim() === label);
			if (!button) throw new Error(`Missing ${label} button`);
			act(() => button.click());
		}

		async function changeStage(stage: WalletSessionStage) {
			act(() => setWalletSessionStage(stage));
			await flush();
		}

		function expectDraft(amount: string) {
			expect(input("Amount")?.value ?? "").toBe(amount);
			if (dialog === "Send") expect(input("Destination address")?.value ?? "").toBe(amount && DESTINATION);
		}

		beforeEach(async () => {
			act(() => pageState.set({ tab }));
			await flush();
			expect(dialogNode()).toBeNull();
			pressIn(container.querySelector("main"), rowAction);
			await flush();
			if (dialog === "Send") type("Destination address", DESTINATION);
			type("Amount", "10");
			expectDraft("10");
		});

		it.each(OUTCOMES)(
			"reports a %s that arrives during a reconnect once, and no empty form comes back",
			async (outcome) => {
				const call = sdk.user[DIALOGS[dialog].method];
				call.mockReturnValue(
					new Promise((resolve, reject) => {
						settleHeld = (result) => {
							if (result === "success") resolve({ status: "ok", response: { type: "default" } });
							else if (result === "unknown") reject(new HttpRequestError({ detail: "Request timed out" }));
							else reject(new ApiRequestError({ status: "err", response: REJECTION }));
						};
					}),
				);
				pressIn(dialogNode(), dialog);
				await flush();
				expect(call).toHaveBeenCalledOnce();

				await changeStage("reconnecting");
				await act(async () => settleHeld(outcome));
				await flush();
				await changeStage("connected");

				expectReported(dialog, outcome);
				expect(dialogNode()).toBeNull();
				expect(call).toHaveBeenCalledOnce();
			},
		);

		it.each(["reconnecting", "connecting", "directory-initialising"] as const)(
			"keeps an unsent draft through %s of the same wallet",
			async (stage) => {
				await changeStage(stage);
				await changeStage("connected");
				expectDraft("10");
			},
		);

		it.each([
			["another account", ["connected-other-owner"]],
			["another account after a reconnect", ["reconnecting", "connected-other-owner"]],
			["a sign-out", ["signed-out", "connected"]],
			["an Agent-only session", ["agent-only"]],
		] as const)("shows nothing typed before %s", async (_change, stages) => {
			for (const stage of stages) await changeStage(stage);
			expectDraft("");
		});

		it("shows nothing typed on another network", async () => {
			act(() => pageState.set({ env: "Testnet" }));
			await flush();
			expectDraft("");
		});
	});

	it("keeps a rejected Send as the retry draft of the account that sent it", async () => {
		const settle = await submitHeld("Send");
		await goBack();
		await settle("rejection");

		expect(getSendDraft(`Mainnet:${SESSION_OWNER}`)).toMatchObject({ amount: "10", destination: DESTINATION });
	});
});

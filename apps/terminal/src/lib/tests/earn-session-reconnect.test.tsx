// @vitest-environment jsdom
// Real: EarnPage, EarnActionModal, useEarnData, useWalletSession (driven by harness/wallet-session-stage), useExchange
// (scheduler, funds lock, registration lease) and the account scope of the notices. Fake: the SDK client, info answers,
// balances, geo and account-mode checks, Sonner and the UI primitives.

import { i18n } from "@lingui/core";
import { ApiRequestError, HttpRequestError } from "@nktkas/hyperliquid";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EarnPage } from "@/components/earn/earn-page";
import { AccountOutcomeHost } from "@/components/funds-action/account-outcome-toast";
import { createI18nRoot } from "./harness/react";
import {
	resetWalletSessionStage,
	SESSION_OWNER,
	setWalletSessionStage,
	type WalletSessionStage,
} from "./harness/wallet-session-stage";

const toastMocks = vi.hoisted(() => ({ dismiss: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMocks }));
const sdk = vi.hoisted(() => ({
	borrowLend: vi.fn(),
	lifecycle: { active: true, id: Symbol("exchange-lifecycle") },
	info: {} as Record<string, unknown>,
}));
const account = vi.hoisted(() => ({
	env: "Mainnet" as "Mainnet" | "Testnet",
	mode: "unifiedAccount" as "unifiedAccount" | "portfolioMargin" | null,
	assertFreshGeoAllowed: vi.fn(),
}));
const AGENT = "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
		createElement("section", { "data-open": String(open) }, children),
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
	Select: ({
		options,
		triggerAriaLabel,
		value,
		onValueChange,
	}: {
		options: Array<{ label: string; value?: string; options?: Array<{ label: string; value: string }> }>;
		triggerAriaLabel?: string;
		value: string | null;
		onValueChange?: (value: string | null) => void;
	}) =>
		createElement(
			"select",
			{
				"aria-label": triggerAriaLabel,
				value: value ?? "",
				onChange: (event: { target: { value: string } }) => onValueChange?.(event.target.value),
			},
			options
				.flatMap((option) => option.options ?? [{ label: option.label, value: option.value ?? "" }])
				.map((option) => createElement("option", { key: option.value, value: option.value }, option.label)),
		),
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
	}) => createElement("button", { type: "button", disabled, onClick, "data-testid": "submit" }, children),
}));

vi.mock("@/components/ui/number-input", () => ({
	NumberInput: ({
		disabled,
		label,
		labelValue,
		onChange,
		onLabelValueClick,
		value,
		"aria-describedby": describedBy,
		"aria-invalid": invalid,
	}: {
		"aria-describedby"?: string;
		"aria-invalid"?: boolean;
		label: string;
		labelValue: ReactNode;
		onChange: (event: { target: { value: string } }) => void;
		onLabelValueClick: () => void;
		value: string;
		disabled?: boolean;
	}) =>
		createElement(
			"div",
			null,
			createElement("button", { "data-testid": "max", onClick: onLabelValueClick, type: "button" }, labelValue),
			createElement("input", {
				"aria-label": label,
				"aria-describedby": describedBy,
				"aria-invalid": invalid,
				disabled,
				onChange,
				value,
			}),
		),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false, useOnlineStatus: () => true }));
vi.mock("@/components/dashboard/dashboard-chrome", () => ({
	DashboardHeader: () => null,
	FooterBar: () => null,
	GlobalModals: () => null,
}));
vi.mock("@/components/dashboard/dashboard-frame-view", () => ({
	DashboardFrameView: ({ main }: { main: ReactNode }) => main,
}));
vi.mock("@/components/earn/earn-view", () => ({
	EarnView: ({ onOpenAction }: { onOpenAction: (operation: string, token: number) => void }) =>
		["supply", "withdraw"].map((operation) =>
			createElement("button", {
				key: operation,
				type: "button",
				"data-testid": `open-${operation}`,
				onClick: () => onOpenAction(operation, 0),
			}),
		),
}));
vi.mock("@privy-io/react-auth", async () => (await import("./harness/wallet-session-stage")).privyMock);
vi.mock("wagmi", async () => (await import("./harness/wallet-session-stage")).wagmiMock);
vi.mock("@privy-io/wagmi", async () => (await import("./harness/wallet-session-stage")).privyWagmiMock);
vi.mock("@/hooks/wallet/use-email-embedded-wallet", () => ({ useEmailEmbeddedWallet: () => ({}) }));
vi.mock("@/hooks/trade/use-account-ledger", () => ({
	accountLedgerQueryKey: () => ["ledger"],
	useAccountLedger: () => ({ status: "ready", isRefreshing: false, earnRows: [], retry: () => {} }),
}));
vi.mock("@/hooks/trade/use-account-abstraction-guard", () => ({
	AccountAbstractionExecutionError: class extends Error {},
	useAccountAbstractionPreExecutionGuard: () => async () => {},
}));
vi.mock("@/hooks/trade/use-funds-action-availability", () => ({
	FundsActionGeoExecutionError: class extends Error {},
	useFundsActionAvailability: ({ hasWalletAccess }: { hasWalletAccess: boolean }) => {
		const state = { available: hasWalletAccess, reason: null, unavailableReason: null };
		return { assertFreshGeoAllowed: account.assertFreshGeoAllowed, internalTransfer: state, withdrawal: state };
	},
}));
vi.mock("@/hooks/trade/use-account-balances", async (importOriginal) => {
	const { useHyperliquidSession } = await import("./harness/wallet-session-stage");
	return {
		...(await importOriginal<typeof import("@/hooks/trade/use-account-balances")>()),
		useDefaultDexBalances: () =>
			useHyperliquidSession().clientKey === "disconnected"
				? {
						accountAbstraction: null,
						isSpotStateStale: false,
						spotAvailableAfterMaintenance: [],
						spotBalances: [],
						spotStateReceivedAt: undefined,
						spotStateStatus: "idle",
					}
				: {
						accountAbstraction: account.mode,
						isSpotStateStale: false,
						spotAvailableAfterMaintenance: [[0, "700"]],
						spotBalances: [{ coin: "USDC", token: 0, total: "700", hold: "0", entryNtl: "0" }],
						spotStateReceivedAt: Date.now(),
						spotStateStatus: "success",
					},
	};
});
vi.mock("@sairn/hl-react/provider", async () => {
	const { useHyperliquidSession } = await import("./harness/wallet-session-stage");
	return {
		useHyperliquid: () => ({
			...useHyperliquidSession(),
			env: account.env,
			builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
			enforceLegalActions: false,
			exchangeLifecycle: sdk.lifecycle,
			exchangeSession: sdk.lifecycle,
			info: sdk.info,
		}),
	};
});
vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		agentPublicKey: "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf",
		trading: sdk,
		user: null,
		userWalletMismatch: false,
	}),
}));
vi.mock("@/lib/hyperliquid", async () => {
	const { hyperliquidSessionMock } = await import("./harness/wallet-session-stage");
	const { useHyperliquid } = await import("@sairn/hl-react/provider");
	const { useExchange } = await import("@sairn/hl-react/hooks/useExchange");
	const { infoQueryOptions } = await import("@sairn/hl-react/query/info");
	const { useQuery } = await import("@tanstack/react-query");
	return {
		...hyperliquidSessionMock,
		useHyperliquid,
		useHyperliquidOptional: useHyperliquid,
		useExchange,
		infoQueryOptions,
		useInfo: (method: never, params: never, options: { enabled?: boolean }) =>
			useQuery({
				...infoQueryOptions(sdk.info as never, method, params, "Mainnet"),
				enabled: options.enabled ?? true,
				retry: false,
			}),
		useSpotTokens: () => ({ tokens: SPOT_TOKENS }),
	};
});
const SPOT_TOKENS = [
	{ index: 0, name: "USDC", displayName: "USDC", weiDecimals: 8, szDecimals: 8 },
	{ index: 150, name: "HYPE", displayName: "HYPE", weiDecimals: 8, szDecimals: 2 },
];
const RESERVES = [
	[
		0,
		{
			borrowYearlyRate: "0.05",
			supplyYearlyRate: "0.0285",
			utilization: "0.63",
			oraclePx: "1.0",
			ltv: "0.0",
			totalSupplied: "547176704.26",
			totalBorrowed: "347478659.20",
			balance: "199698045.06",
		},
	],
	[
		150,
		{
			borrowYearlyRate: "0.05",
			supplyYearlyRate: "0.0",
			utilization: "0.0",
			oraclePx: "92.76",
			ltv: "0.65",
			totalSupplied: "12011368.80",
			totalBorrowed: "0.0",
			balance: "12011368.80",
		},
	],
];

const USER_STATE = {
	tokenToState: [
		[0, { borrow: { basis: "0", value: "0" }, supply: { basis: "10", value: "10" } }],
		[150, { borrow: { basis: "0", value: "0" }, supply: { basis: "100", value: "100" } }],
	],
	healthFactor: null,
};
function getInput(container: HTMLElement): HTMLInputElement {
	const input = container.querySelector("input");
	if (!(input instanceof HTMLInputElement)) throw new Error("Amount input not found");
	return input;
}

function getSubmit(container: HTMLElement): HTMLButtonElement {
	const button = container.querySelector<HTMLButtonElement>('[data-testid="submit"]');
	if (!button) throw new Error("Submit button not found");
	return button;
}

function setInputValue(input: HTMLInputElement, value: string) {
	const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	valueSetter?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

const REJECTION = "Borrow lend is paused";

type Outcome = "success" | "unknown" | "rejection";

const NOTICES: Record<Outcome, string> = {
	success: "Supplied \u206820 USDC\u2069",
	unknown: "Earn request status unknown",
	rejection: REJECTION,
};

describe("the Earn dialog and its result across a wallet reconnect", () => {
	let container: HTMLDivElement;
	let root: Root;
	let client: QueryClient;
	let noticeRoots: Root[];

	async function flush() {
		for (let tick = 0; tick < 15; tick += 1) {
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 0));
			});
		}
	}

	function renderPage(shown = true) {
		act(() =>
			root.render(
				createElement(
					QueryClientProvider,
					{ client },
					createElement(AccountOutcomeHost),
					shown ? createElement(EarnPage) : null,
				),
			),
		);
	}

	function click(testId: string) {
		act(() => container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click());
	}

	async function goTo(stage: WalletSessionStage) {
		act(() => setWalletSessionStage(stage));
		await flush();
	}

	async function reconnect() {
		await goTo("reconnecting");
		await goTo("connected");
	}

	async function openSupply(amount: string) {
		renderPage();
		await flush();
		click("open-supply");
		await flush();
		act(() => setInputValue(getInput(container), amount));
	}

	async function sendSupply() {
		let resolveRequest: (value: unknown) => void = () => {};
		let rejectRequest: (error: unknown) => void = () => {};
		sdk.borrowLend.mockReturnValueOnce(
			new Promise((resolve, reject) => {
				resolveRequest = resolve;
				rejectRequest = reject;
			}),
		);
		await openSupply("20");
		click("submit");
		await flush();
		expect(sdk.borrowLend).toHaveBeenCalledOnce();
		expect(publishedNotices()).toHaveLength(0);
		return async (outcome: Outcome) => {
			if (outcome === "success") resolveRequest({ status: "ok", response: { type: "default" } });
			else if (outcome === "unknown") rejectRequest(new HttpRequestError());
			else rejectRequest(new ApiRequestError({ status: "err", response: REJECTION }));
			await flush();
		};
	}

	function publishedNotices(): ReactNode[] {
		return [toastMocks.success, toastMocks.warning, toastMocks.error].flatMap((kind) =>
			kind.mock.calls.map((call) => call[0] as ReactNode),
		);
	}

	function showNotice(): HTMLElement {
		const [notice, ...others] = publishedNotices();
		expect(others).toHaveLength(0);
		const host = document.createElement("div");
		const noticeRoot = createI18nRoot(host);
		noticeRoots.push(noticeRoot);
		act(() => noticeRoot.render(createElement(QueryClientProvider, { client }, notice)));
		return host;
	}

	const dialogOpen = () => container.querySelector("section")?.getAttribute("data-open");

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.clearAllMocks();
		sdk.borrowLend.mockReset();
		account.env = "Mainnet";
		account.mode = "unifiedAccount";
		account.assertFreshGeoAllowed.mockReset().mockResolvedValue(undefined);
		noticeRoots = [];
		const tails = new Map<string, Promise<unknown>>();
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				request: (name: string, ...rest: unknown[]) => {
					const callback = rest[rest.length - 1] as (lock: unknown) => unknown;
					const run = (tails.get(name) ?? Promise.resolve()).then(() => callback({ name, mode: "exclusive" }));
					tails.set(
						name,
						run.catch(() => {}),
					);
					return run;
				},
			},
		});
		window.localStorage.clear();
		window.localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${SESSION_OWNER}`,
			JSON.stringify({ version: 1, epoch: "11111111-1111-4111-8111-111111111111", state: "active" }),
		);
		window.localStorage.setItem(
			`hyperliquid_agent_Mainnet_${SESSION_OWNER}`,
			JSON.stringify({ privateKey: `0x${"0".repeat(63)}1`, publicKey: AGENT }),
		);
		sdk.info.allBorrowLendReserveStates = async () => RESERVES;
		sdk.info.borrowLendUserState = async () => USER_STATE;
		sdk.info.userBorrowLendInterest = async () => [];
		resetWalletSessionStage("connected");
		client = new QueryClient({ defaultOptions: { mutations: { networkMode: "always" } } });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => {
			for (const noticeRoot of noticeRoots) noticeRoot.unmount();
			root.unmount();
		});
		client.clear();
		container.remove();
	});

	describe("the draft", () => {
		it("keeps the typed amount, disabled and without an error, while the same wallet reconnects", async () => {
			await openSupply("20");
			expect(getSubmit(container).disabled).toBe(false);

			await goTo("reconnecting");
			expect(getInput(container).value).toBe("20");
			expect(getSubmit(container).disabled).toBe(true);
			expect(container.querySelector('[role="alert"]')).toBeNull();

			await goTo("connected");
			expect(getInput(container).value).toBe("20");
			expect(getSubmit(container).disabled).toBe(false);
			expect(dialogOpen()).toBe("true");
		});

		it("still withdraws the whole supply after Max and a reconnect", async () => {
			sdk.borrowLend.mockResolvedValue({ status: "ok", response: { type: "default" } });
			renderPage();
			await flush();
			click("open-withdraw");
			await flush();
			click("max");
			expect(container.textContent).toContain("Withdraws your entire USDC supply");
			const maxAmount = getInput(container).value;
			expect(Number(maxAmount)).toBe(10);

			await goTo("reconnecting");
			expect(container.querySelector('[role="alert"]')).toBeNull();
			await goTo("connected");
			expect(getInput(container).value).toBe(maxAmount);
			expect(container.textContent).toContain("Withdraws your entire USDC supply");

			click("submit");
			await flush();
			expect(sdk.borrowLend).toHaveBeenCalledExactlyOnceWith({ operation: "withdraw", token: 0, amount: null });
		});

		it("says that the position changed when it did so during the reconnect", async () => {
			await openSupply("20");
			await goTo("reconnecting");
			sdk.info.borrowLendUserState = async () => ({
				...USER_STATE,
				tokenToState: [
					[0, { borrow: { basis: "0", value: "0" }, supply: { basis: "50", value: "50" } }],
					USER_STATE.tokenToState[1],
				],
			});
			await goTo("connected");

			expect(getInput(container).value).toBe("20");
			expect(container.textContent).toContain("Your position changed since you opened this dialog.");
		});

		it.each(["connected-other-owner", "connected-other-account", "reconnecting-other-account", "signed-out"] as const)(
			"clears the draft for %s, also after coming back",
			async (stage) => {
				await openSupply("20");
				await goTo("reconnecting");
				await goTo(stage);
				expect(getInput(container).value).toBe("");

				await goTo("connected");
				expect(getInput(container).value).toBe("");
			},
		);

		it("clears the draft when the network changes while the wallet reconnects", async () => {
			await openSupply("20");
			await goTo("reconnecting");
			account.env = "Testnet";
			renderPage();
			await flush();
			expect(getInput(container).value).toBe("");
		});
	});

	describe("a request that was sent", () => {
		it.each(["success", "unknown", "rejection"] as const)(
			"reports a %s once and closes when nothing interrupts it",
			async (outcome) => {
				const settle = await sendSupply();
				await settle(outcome);

				expect(showNotice().textContent).toBe(NOTICES[outcome]);
				expect(dialogOpen()).toBe("false");
			},
		);

		it.each(["success", "unknown", "rejection"] as const)(
			"reports a %s once and closes after the same wallet reconnected",
			async (outcome) => {
				const settle = await sendSupply();
				await reconnect();
				expect(getSubmit(container).disabled).toBe(true);
				await settle(outcome);

				expect(showNotice().textContent).toBe(NOTICES[outcome]);
				expect(dialogOpen()).toBe("false");
				expect(sdk.borrowLend).toHaveBeenCalledOnce();
			},
		);

		it("reports a result that arrives while the wallet is still reconnecting and keeps it afterwards", async () => {
			const settle = await sendSupply();
			await goTo("reconnecting");
			await settle("unknown");
			const notice = showNotice();
			expect(notice.textContent).toBe(NOTICES.unknown);
			expect(dialogOpen()).toBe("false");

			await goTo("connected");
			expect(notice.textContent).toBe(NOTICES.unknown);
			expect(toastMocks.dismiss).not.toHaveBeenCalled();
		});

		it("reports the result after the account mode became unknown", async () => {
			const settle = await sendSupply();
			account.mode = null;
			renderPage();
			await flush();
			await settle("success");

			expect(showNotice().textContent).toBe(NOTICES.success);
			expect(dialogOpen()).toBe("false");
		});

		it.each(["success", "unknown", "rejection"] as const)("reports a %s after leaving the page", async (outcome) => {
			const settle = await sendSupply();
			renderPage(false);
			await settle(outcome);

			expect(showNotice().textContent).toBe(NOTICES[outcome]);
		});

		it("does not close or report into a dialog opened after coming back to the page", async () => {
			const settle = await sendSupply();
			renderPage(false);
			await flush();
			await openSupply("7");
			await settle("success");

			expect(showNotice().textContent).toBe(NOTICES.success);
			expect(dialogOpen()).toBe("true");
			expect(getInput(container).value).toBe("7");
		});

		it.each(["connected-other-owner", "reconnecting-other-account", "wallet-missing", "signed-out"] as const)(
			"shows nothing and closes nothing for %s, and reports once the account is back",
			async (stage) => {
				const settle = await sendSupply();
				await goTo(stage);
				await settle("unknown");

				expect(publishedNotices()).toHaveLength(0);
				expect(dialogOpen()).toBe("true");
				expect(getInput(container).value).toBe("");

				await goTo("connected");
				expect(showNotice().textContent).toBe(NOTICES.unknown);
			},
		);

		it("shows no result to another account after leaving the page", async () => {
			const settle = await sendSupply();
			renderPage(false);
			await goTo("connected-other-owner");
			await settle("success");

			expect(publishedNotices()).toHaveLength(0);
			await goTo("connected");
			expect(showNotice().textContent).toBe(NOTICES.success);
		});
	});

	describe("a request that was not sent", () => {
		async function submitHeldBeforeSending() {
			let release: () => void = () => {};
			account.assertFreshGeoAllowed.mockReturnValue(
				new Promise<void>((resolve) => {
					release = resolve;
				}),
			);
			await openSupply("20");
			click("submit");
			await flush();
			expect(account.assertFreshGeoAllowed).toHaveBeenCalledOnce();
			return async () => {
				release();
				await flush();
			};
		}

		it("is dropped by a reconnect without a notice, and the dialog keeps the draft", async () => {
			const release = await submitHeldBeforeSending();
			await reconnect();
			await release();

			expect(sdk.borrowLend).not.toHaveBeenCalled();
			expect(publishedNotices()).toHaveLength(0);
			expect(dialogOpen()).toBe("true");
			expect(getInput(container).value).toBe("20");
			expect(getSubmit(container).disabled).toBe(false);
		});

		it("is dropped without a notice when the page is left", async () => {
			const release = await submitHeldBeforeSending();
			renderPage(false);
			await release();

			expect(sdk.borrowLend).not.toHaveBeenCalled();
			expect(publishedNotices()).toHaveLength(0);
		});
	});

	describe("the persistent unknown-status warning", () => {
		async function showUnknownWarning() {
			const settle = await sendSupply();
			await settle("unknown");
			expect(toastMocks.warning.mock.calls[0]?.[1]).toMatchObject({ duration: Number.POSITIVE_INFINITY });
			return showNotice();
		}

		it("stays through a reconnect of the same wallet", async () => {
			const notice = await showUnknownWarning();
			await goTo("reconnecting");
			expect(notice.textContent).toBe(NOTICES.unknown);
			await goTo("connected");
			expect(notice.textContent).toBe(NOTICES.unknown);
			expect(toastMocks.dismiss).not.toHaveBeenCalled();
		});

		it.each(["connected-other-owner", "connected-other-account", "reconnecting-other-account", "signed-out"] as const)(
			"is withdrawn for %s and does not come back",
			async (stage) => {
				const notice = await showUnknownWarning();
				await goTo(stage);
				expect(notice.textContent).toBe("");
				expect(toastMocks.dismiss).toHaveBeenCalledOnce();

				await goTo("connected");
				expect(notice.textContent).toBe("");
			},
		);
	});
});

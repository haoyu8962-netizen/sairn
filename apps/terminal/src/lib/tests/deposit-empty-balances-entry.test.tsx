// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalModals } from "@/components/trade/components/global-modals";
import { MobileBalancesTab } from "@/components/trade/mobile/mobile-balances-tab";
import { BalancesTab } from "@/components/trade/positions/balances-tab";
import { closeGlobalModal, getGlobalModalOpening } from "@/stores/use-global-modal-store";
import { stubReducedMotion } from "./harness/media-query";

vi.mock("@/components/trade/components/asset-display", () => ({
	AssetDisplay: ({ coin, isToken }: { coin: string; isToken?: boolean }) => (
		<span data-token-name={isToken ? coin : undefined}>{coin}</span>
	),
}));

vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const testState = vi.hoisted(() => ({
	depositAvailable: true,
	depositPath: "external" as "external" | "sponsored",
	depositUnavailableReason: null as string | null,
	fundsActionAvailable: true,
	agentOnlySession: false,
	geoReason: null as null | "geo-unresolved" | "geo-restricted",
	accountDataReady: true,
	accountModeReady: true,
	accountModeSetup: "not-applicable" as "not-applicable" | "awaiting-funds" | "pending" | "manual",
	isLoading: false,
	isDataStale: false,
	hasError: false,
	hasBalance: false,
	isConnected: true,
	tradingBlocked: false,
	openDeposit: vi.fn(),
}));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: testState.tradingBlocked }),
}));

vi.mock("@/hooks/trade/use-balance-rows", () => ({
	useBalanceRows: () => {
		const rows = testState.hasBalance
			? [
					{
						asset: "USDC",
						available: "10",
						entryNtl: "0",
						inOrder: "0",
						total: "10",
						transferable: "10",
						type: "spot" as const,
						usdValue: "10",
					},
				]
			: [];
		return {
			accountDataReady: testState.accountDataReady,
			accountModeReady: testState.accountModeReady,
			accountModeSetup: testState.accountModeSetup,
			balances: rows,
			hasError: testState.hasError,
			internalTransfersEnabled: true,
			isConnected: testState.isConnected,
			isDataStale: testState.isDataStale,
			isLoading: testState.isLoading,
			perpBalances: [],
			perpFundsActionsEnabled: true,
			showBalanceAccountType: false,
			spotBalanceRows: rows,
		};
	},
}));

vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({
		available: testState.depositAvailable,
		path: testState.depositPath,
		unavailableLabel: "Deposit unavailable",
		unavailableReason: testState.depositUnavailableReason,
	}),
}));

const AGENT_ONLY_FUNDS_REASON =
	"This phone uses a desktop-approved trading key. Deposits, withdrawals and transfers need the master wallet on desktop.";

const REGION_UNRESOLVED_REASON = "Checking regional availability. Funds actions are temporarily unavailable.";
const REGION_RESTRICTED_REASON = "Funds actions are not available in your region.";

function getFundsReason() {
	if (testState.fundsActionAvailable) return null;
	if (testState.geoReason) return testState.geoReason;
	return testState.agentOnlySession ? "agent-only-session" : "geo-unresolved";
}

function getFundsUnavailableReason() {
	if (testState.fundsActionAvailable) return null;
	if (testState.geoReason === "geo-restricted") return REGION_RESTRICTED_REASON;
	if (testState.geoReason === "geo-unresolved") return REGION_UNRESOLVED_REASON;
	return testState.agentOnlySession ? AGENT_ONLY_FUNDS_REASON : REGION_UNRESOLVED_REASON;
}

vi.mock("@/hooks/trade/use-funds-action-availability", () => ({
	useFundsActionAvailability: () => ({
		assertFreshGeoAllowed: vi.fn(),
		internalTransfer: {
			available: testState.fundsActionAvailable,
			reason: getFundsReason(),
			unavailableReason: getFundsUnavailableReason(),
		},
		withdrawal: {
			available: testState.fundsActionAvailable,
			reason: getFundsReason(),
			unavailableReason: getFundsUnavailableReason(),
		},
	}),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		hasWalletAccess: testState.isConnected,
		sessionMode: testState.agentOnlySession ? "agent-only" : "wallet",
	}),
}));

vi.mock("@/lib/hyperliquid/markets/use-spot-tokens", () => ({
	useSpotTokens: () => ({ getToken: () => undefined }),
}));

vi.mock("@/stores/use-global-modal-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-modal-store")>()),
	useDepositModalActions: () => ({ open: testState.openDeposit }),
	useSwapModalActions: () => ({ open: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => "en-US",
	useGlobalSettingsActions: () => ({ setHideSmallBalances: vi.fn() }),
	useHideSmallBalances: () => true,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: "0xabc", env: "Mainnet", sessionMode: "wallet" }),
}));
vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: vi.fn() }));
vi.mock("@/hooks/trade/use-legal-gate", () => ({ useLegalGate: () => ({ state: "inactive" }) }));
vi.mock("@/hooks/trade/use-hip3-disclaimer", () => ({ useHip3DisclaimerRequirement: () => ({ isRequired: false }) }));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/components/trade/components/deposit-modal-host", () => ({ DepositModalHost: () => null }));
vi.mock("@/components/trade/components/hip3-deployer-disclaimer", () => ({ Hip3DeployerDisclaimer: () => null }));
vi.mock("@/components/trade/components/legal-acceptance-modal", () => ({ LegalAcceptanceModal: () => null }));
vi.mock("@/components/trade/components/position-dialog-host-gate", () => ({ PositionDialogHostGate: () => null }));
vi.mock("@/components/trade/components/position-market-close-submit-host-gate", () => ({
	PositionMarketCloseSubmitHostGate: () => null,
}));
vi.mock("@/components/trade/components/trading-onboarding-gate", () => ({ TradingOnboardingGate: () => null }));
function mockTransferModule() {
	return { TransferModal: ({ open }: { open: boolean }) => (open ? <input aria-label="Transfer draft" /> : null) };
}
vi.mock("@/components/trade/positions/transfer-modal", () => mockTransferModule());

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("empty balance Deposit entries", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		testState.depositAvailable = true;
		testState.depositPath = "external";
		testState.depositUnavailableReason = null;
		testState.fundsActionAvailable = true;
		testState.agentOnlySession = false;
		testState.geoReason = null;
		testState.hasBalance = false;
		testState.accountDataReady = true;
		testState.accountModeReady = true;
		testState.accountModeSetup = "not-applicable";
		testState.isLoading = false;
		testState.isDataStale = false;
		testState.hasError = false;
		testState.isConnected = true;
		testState.tradingBlocked = false;
		testState.openDeposit.mockReset();
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => closeGlobalModal());
		act(() => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	});

	function renderEntries() {
		act(() => {
			root.render(
				<I18nProvider i18n={i18n}>
					<BalancesTab />
					<MobileBalancesTab />
				</I18nProvider>,
			);
		});
	}

	it("names each balance as a token on both surfaces, never by a market with the same coin", () => {
		testState.hasBalance = true;
		renderEntries();

		expect(
			Array.from(container.querySelectorAll("[data-token-name]"), (node) => node.getAttribute("data-token-name")),
		).toEqual(["USDC", "USDC"]);
	});

	it.each([{ isLoading: true }, { hasError: true }, { isDataStale: true }, { accountDataReady: false }])(
		"keeps an incomplete desktop snapshot quiet without a deposit suggestion: %o",
		(state) => {
			Object.assign(testState, state);
			act(() =>
				root.render(
					<I18nProvider i18n={i18n}>
						<BalancesTab />
					</I18nProvider>,
				),
			);
			expect(container.querySelector('[data-slot="passive-data-placeholder"]')).not.toBeNull();
			expect(container.textContent).not.toMatch(
				/Loading balances|Failed to load balances|No balances found|Deposit funds/,
			);
			expect(testState.openDeposit).not.toHaveBeenCalled();
			Object.assign(testState, { isLoading: false, hasError: false, isDataStale: false, accountDataReady: true });
			act(() =>
				root.render(
					<I18nProvider i18n={i18n}>
						<BalancesTab />
					</I18nProvider>,
				),
			);
			expect(container.querySelector('[data-slot="passive-data-placeholder"]')).toBeNull();
			expect(container.textContent).toContain("Deposit");
		},
	);

	it.each([
		{ isLoading: true },
		{ hasError: true },
		{ isDataStale: true },
		{ accountModeReady: false },
		{ accountDataReady: false },
	])("keeps an incomplete mobile balance snapshot quiet without an empty-account deposit CTA: %o", (state) => {
		Object.assign(testState, state);
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<MobileBalancesTab />
				</I18nProvider>,
			),
		);
		expect(container.querySelector('[data-slot="data-pending"]')).not.toBeNull();
		expect(container.textContent).toBe("");
		expect(container.querySelector("button")).toBeNull();
		expect(testState.openDeposit).not.toHaveBeenCalled();
		Object.assign(testState, {
			isLoading: false,
			hasError: false,
			isDataStale: false,
			accountModeReady: true,
			accountDataReady: true,
		});
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<MobileBalancesTab />
				</I18nProvider>,
			),
		);
		expect(container.querySelector('[data-slot="data-pending"]')).toBeNull();
		expect(container.textContent).toContain("Deposit");
	});

	it("presents a new account that has no funds yet as an ordinary empty account on both surfaces", () => {
		testState.accountModeReady = false;
		testState.accountModeSetup = "awaiting-funds";
		renderEntries();

		expect(container.textContent).not.toContain("Select a supported account mode to view balances.");
		expect(container.querySelector('[data-slot="passive-data-placeholder"]')).toBeNull();
		expect(container.querySelector('[data-slot="data-pending"]')).toBeNull();
		expect(container.textContent?.split("No balances found. Deposit funds to start trading.")).toHaveLength(3);
		const depositButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(
			(button) => button.textContent === "Deposit",
		);
		expect(depositButtons).toHaveLength(2);
		for (const button of depositButtons) act(() => button.click());
		expect(testState.openDeposit).toHaveBeenCalledTimes(2);
		expect(testState.openDeposit).toHaveBeenCalledWith("deposit");
	});

	it("keeps both surfaces passively busy while a funded new account is being set up", () => {
		testState.accountModeReady = false;
		testState.accountModeSetup = "pending";
		renderEntries();

		const desktopPlaceholder = container.querySelector('[data-slot="passive-data-placeholder"]');
		expect(desktopPlaceholder?.getAttribute("aria-busy")).toBe("true");
		expect(container.querySelector('[data-slot="data-pending"]')?.getAttribute("aria-busy")).toBe("true");
		expect(container.textContent).not.toMatch(/Select a supported account mode|No balances found|Deposit funds/);
		expect(container.querySelector("button")).toBeNull();
		expect(testState.openDeposit).not.toHaveBeenCalled();
	});

	it.each(["manual", "not-applicable"] as const)(
		"keeps the supported-mode notice on desktop and a quiet mobile list when the setup is %s",
		(accountModeSetup) => {
			testState.accountModeReady = false;
			testState.accountModeSetup = accountModeSetup;
			renderEntries();

			expect(container.textContent?.split("Select a supported account mode to view balances.")).toHaveLength(2);
			expect(container.textContent).not.toMatch(/No balances found|Deposit funds/);
			expect(container.querySelector('[data-slot="passive-data-placeholder"]')).toBeNull();
			const mobilePending = container.querySelector('[data-slot="data-pending"]');
			expect(mobilePending).not.toBeNull();
			expect(mobilePending?.getAttribute("aria-busy")).not.toBe("true");
			expect(testState.openDeposit).not.toHaveBeenCalled();
		},
	);

	it("shows desktop and mobile funds actions disabled with one desktop-required reason in an Agent-only session", () => {
		testState.hasBalance = true;
		testState.fundsActionAvailable = false;
		testState.agentOnlySession = true;
		renderEntries();

		const fundsButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((button) =>
			["To Perp", "Send", "Withdraw", "Transfer"].includes(button.textContent ?? ""),
		);
		expect(fundsButtons.map((button) => button.textContent).sort()).toEqual([
			"Send",
			"To Perp",
			"Transfer",
			"Withdraw",
		]);
		for (const button of fundsButtons) {
			expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true);
			const reasonId = button.getAttribute("aria-describedby");
			expect(reasonId ? document.getElementById(reasonId)?.textContent : null).toBe(AGENT_ONLY_FUNDS_REASON);
			act(() => button.click());
		}
		expect(getGlobalModalOpening()).toBeNull();
		expect(testState.openDeposit).not.toHaveBeenCalled();
		expect(container.textContent).not.toContain("Connect");
	});

	it.each([
		["geo-unresolved", null],
		["geo-restricted", REGION_RESTRICTED_REASON],
	] as const)(
		"keeps Agent-only funds actions disabled while %s takes precedence and never shows a passive reason",
		(geoReason, expectedReason) => {
			testState.hasBalance = true;
			testState.fundsActionAvailable = false;
			testState.agentOnlySession = true;
			testState.geoReason = geoReason;
			renderEntries();

			const fundsButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((button) =>
				["To Perp", "Send", "Withdraw", "Transfer"].includes(button.textContent ?? ""),
			);
			expect(fundsButtons.map((button) => button.textContent).sort()).toEqual([
				"Send",
				"To Perp",
				"Transfer",
				"Withdraw",
			]);
			for (const button of fundsButtons) {
				expect(button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true);
				const reasonId = button.getAttribute("aria-describedby");
				expect(reasonId ? document.getElementById(reasonId)?.textContent : null).toBe(expectedReason);
				act(() => button.click());
			}
			expect(container.textContent).not.toContain(REGION_UNRESOLVED_REASON);
			expect(getGlobalModalOpening()).toBeNull();
		},
	);

	it("retries a failed mobile transfer download with the order draft intact, then preserves the transfer draft across reconnects", async () => {
		testState.hasBalance = true;
		stubReducedMotion();
		vi.stubGlobal("requestIdleCallback", () => 0);
		vi.stubGlobal("cancelIdleCallback", () => {});
		const modulePath = "@/components/trade/positions/transfer-modal";
		const failedImport = vi.fn(() => {
			throw new Error("Failed to fetch dynamically imported module: /assets/transfer-modal.js");
		});
		vi.doMock(modulePath, failedImport);
		const renderMobile = () =>
			act(() =>
				root.render(
					<I18nProvider i18n={i18n}>
						<input aria-label="Order draft" />
						<MobileBalancesTab />
						<GlobalModals />
					</I18nProvider>,
				),
			);
		renderMobile();
		const orderDraft = container.querySelector<HTMLInputElement>('input[aria-label="Order draft"]');
		if (!orderDraft) throw new Error("Missing order input");
		orderDraft.value = "12.50";
		await vi.dynamicImportSettled();
		expect(failedImport).not.toHaveBeenCalled();
		const transfer = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent === "Transfer",
		);
		expect(transfer).toBeDefined();
		const caughtError = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await act(async () => {
				transfer?.click();
				await vi.dynamicImportSettled();
			});
		} finally {
			caughtError.mockRestore();
			vi.doMock(modulePath, mockTransferModule);
		}
		expect(failedImport).toHaveBeenCalledOnce();
		expect(orderDraft.isConnected).toBe(true);
		expect(orderDraft.value).toBe("12.50");
		expect(Object.keys(sessionStorage).some((key) => key.startsWith("tanstack_router_reload:"))).toBe(false);
		const retry = Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Try again");
		if (!retry) throw new Error("Missing retry action");
		await act(async () => {
			retry.click();
			await vi.dynamicImportSettled();
		});
		expect(orderDraft.value).toBe("12.50");
		const draft = container.querySelector<HTMLInputElement>('input[aria-label="Transfer draft"]');
		if (!draft) throw new Error("Transfer form not opened");
		draft.value = "1.25";
		testState.isDataStale = true;
		renderMobile();
		expect(container.querySelector('input[aria-label="Transfer draft"]')).toBe(draft);
		expect(draft.value).toBe("1.25");
		expect(container.querySelector('[data-slot="data-pending"]')).not.toBeNull();
		testState.isDataStale = false;
		renderMobile();
		expect(container.querySelector('input[aria-label="Transfer draft"]')).toBe(draft);
	});

	it("opens Transfer and Send through the global funds dialogs on both surfaces", () => {
		testState.hasBalance = true;
		renderEntries();
		for (const [label, opening] of [
			["To Perp", /^internalTransfer:/],
			["Send", /^send:/],
			["Transfer", /^internalTransfer:/],
		] as const) {
			const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === label);
			act(() => button?.click());
			expect(getGlobalModalOpening()).toMatch(opening);
			act(() => closeGlobalModal());
		}
	});

	it("opens Deposit from both desktop and mobile when the path is available", () => {
		renderEntries();
		const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(
			(button) => button.textContent === "Deposit",
		);
		expect(buttons).toHaveLength(2);
		for (const button of buttons) act(() => button.click());
		expect(testState.openDeposit).toHaveBeenCalledTimes(2);
	});

	it("shows a reason and cannot open Deposit when the release path is unavailable", () => {
		testState.depositAvailable = false;
		testState.depositUnavailableReason = "Deposits from external wallets are not enabled on Mainnet.";
		renderEntries();

		const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(
			(button) => button.textContent === "Deposit unavailable" || button.textContent === "Deposit",
		);
		expect(buttons).toHaveLength(2);
		for (const button of buttons) {
			expect(button.disabled).toBe(true);
			expect(["Deposit", "Deposit unavailable"]).toContain(button.getAttribute("aria-label") ?? button.textContent);
			act(() => button.click());
		}
		expect(container.textContent?.match(/Deposits from external wallets are not enabled on Mainnet\./g)).toHaveLength(
			2,
		);
		expect(testState.openDeposit).not.toHaveBeenCalled();
	});

	it("offers the sponsored Deposit path before the email signer is connected", () => {
		testState.depositPath = "sponsored";
		testState.isConnected = false;
		renderEntries();

		const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(
			(button) => button.textContent === "Deposit",
		);
		expect(buttons).toHaveLength(2);
		for (const button of buttons) act(() => button.click());
		expect(testState.openDeposit).toHaveBeenCalledTimes(2);
	});

	it("does not expose transfer, send or withdrawal entries while funds actions are blocked", () => {
		testState.fundsActionAvailable = false;
		testState.hasBalance = true;
		renderEntries();

		const labels = Array.from(container.querySelectorAll<HTMLButtonElement>("button"), (button) => button.textContent);
		expect(labels).not.toContain("Transfer");
		expect(labels).not.toContain("To Perp");
		expect(labels).not.toContain("Withdraw");
		expect(labels).not.toContain("Send");
	});

	it("offers Swap only while trading is allowed in the region", () => {
		testState.hasBalance = true;
		renderEntries();
		const labels = () =>
			Array.from(container.querySelectorAll<HTMLButtonElement>("button"), (button) => button.textContent);
		expect(labels()).toContain("Swap");
		expect(labels()).toContain("Send");

		act(() => root.unmount());
		testState.tradingBlocked = true;
		root = createRoot(container);
		renderEntries();
		expect(labels()).not.toContain("Swap");
	});
});

// @vitest-environment jsdom

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import type { Address } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

const LOGIN_WALLET = "0x1111111111111111111111111111111111111111";
const OTHER_WALLET = "0x3333333333333333333333333333333333333333";
const EMBEDDED_WALLET = "0x5555555555555555555555555555555555555555";
const IMPORTED_OWNER = "0x7777777777777777777777777777777777777777";
const USER_ID = "did:privy:test-user";
const OWNER_UNVERIFIED = "Disconnect failed: the active trading account could not be verified. Please retry.";

const state = vi.hoisted(() => ({
	logout: vi.fn(),
	login: vi.fn(),
	connectWallet: vi.fn(),
	setActiveWallet: vi.fn(),
	toastError: vi.fn(),
	closeRegistration: vi.fn(),
	identityReplaced: vi.fn(),
	connected: undefined as string | undefined,
	importedOwner: undefined as string | undefined,
	linkedAccounts: [] as Array<Record<string, unknown>>,
}));

function hyperliquidSession() {
	if (state.importedOwner) return { clientKey: state.importedOwner, env: "Mainnet", sessionMode: "agent-only" };
	if (state.connected && state.connected === loginOwner()) {
		return { clientKey: state.connected, env: "Mainnet", sessionMode: "wallet" };
	}
	return { clientKey: "disconnected", env: "Mainnet", sessionMode: "disconnected" };
}

function loginOwner() {
	return getPrivyLoginIntent(USER_ID)?.walletAddress ?? state.linkedAccounts[0]?.address;
}

vi.mock("@privy-io/react-auth", () => ({
	usePrivy: () => ({
		authenticated: true,
		ready: true,
		isModalOpen: false,
		login: state.login,
		logout: state.logout,
		user: {
			id: "did:privy:test-user",
			wallet: state.linkedAccounts.find((account) => account.type === "wallet"),
			linkedAccounts: state.linkedAccounts,
		},
	}),
	useConnectWallet: () => ({ connectWallet: state.connectWallet }),
	useWallets: () => ({
		ready: true,
		wallets: state.connected
			? [{ address: state.connected, walletClientType: "metamask", connectorType: "injected" }]
			: [],
	}),
}));
vi.mock("@privy-io/wagmi", () => ({ useSetActiveWallet: () => ({ setActiveWallet: state.setActiveWallet }) }));
vi.mock("wagmi", () => ({
	useConnection: () => ({
		address: state.connected,
		isConnected: !!state.connected,
		isConnecting: false,
		isReconnecting: false,
	}),
}));
vi.mock("@sairn/hl-react/internal/exchange/request-scheduler", () => ({
	markExchangeIdentityReplaced: state.identityReplaced,
}));
vi.mock("@/hooks/wallet/use-email-embedded-wallet", () => ({
	useEmailEmbeddedWallet: () => ({
		needsEmbeddedWallet: false,
		isCreatingEmbeddedWallet: false,
		embeddedWalletError: null,
		ensureEmailEmbeddedWallet: vi.fn(),
	}),
}));
vi.mock("@/hooks/wallet/use-explicit-terms-acceptance", () => ({
	useExplicitTermsAcceptance: () => ({ mutateAsync: vi.fn(), reset: vi.fn(), error: null, isPending: false }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	closeAgentRegistrationSessionAndRemove: state.closeRegistration,
	getActiveAgentOwner: () => null,
	classifyLegalStatusError: () => "unknown",
	useLegalStatus: () => ({ data: undefined, error: null, isError: false, isPending: true, refetch: vi.fn() }),
	useHyperliquid: hyperliquidSession,
	useHyperliquidOptional: hyperliquidSession,
}));
vi.mock("sonner", () => ({ toast: { error: state.toastError } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

const { LegalAcceptanceModal } = await import("@/components/trade/components/legal-acceptance-modal");
const { useLegalGate } = await import("@/hooks/trade/use-legal-gate");
const { clearVerifiedExternalWalletOwner, useDisconnectWallet, useReconnectWallet } = await import(
	"@/hooks/wallet/use-wallet-session"
);
const { getPrivyLoginIntent, recordPrivyLoginMethod } = await import("@/lib/wallet/privy-login-method");

function PolicyGate() {
	const gate = useLegalGate();
	if (gate.state !== "wallet_required") return createElement("output", { "data-state": gate.state });
	return createElement(LegalAcceptanceModal, {
		state: gate.state,
		acceptanceError: null,
		onAccept: gate.accept,
		onRetryStatus: gate.retryStatus,
		onRetryWalletSetup: gate.retryWalletSetup,
		onResetAcceptance: gate.resetAcceptance,
	});
}

function MenuDisconnect() {
	const { disconnectWallet } = useDisconnectWallet();
	return createElement("button", { onClick: () => void disconnectWallet(), type: "button" }, "Disconnect");
}

function Reconnect() {
	const { reconnectWallet } = useReconnectWallet();
	return createElement("button", { onClick: () => void reconnectWallet(), type: "button" }, "Reconnect");
}

function walletAccount(address: string, embedded = false) {
	return {
		type: "wallet",
		chainType: "ethereum",
		address,
		walletClientType: embedded ? "privy" : "metamask",
		connectorType: embedded ? "embedded" : "injected",
	};
}

describe("Disconnect after a page load that never saw the login wallet", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		window.localStorage.clear();
		window.sessionStorage.clear();
		vi.clearAllMocks();
		clearVerifiedExternalWalletOwner();
		state.logout.mockReset().mockResolvedValue(undefined);
		state.closeRegistration.mockReset().mockResolvedValue({ status: "closed" });
		state.connected = undefined;
		state.importedOwner = undefined;
		state.linkedAccounts = [walletAccount(LOGIN_WALLET)];
		window.matchMedia = ((media: string) => ({
			matches: false,
			media,
			addEventListener() {},
			removeEventListener() {},
		})) as never;
		Element.prototype.getAnimations ??= () => [];
		container = document.body.appendChild(document.createElement("div"));
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		window.sessionStorage.clear();
		clearVerifiedExternalWalletOwner();
	});

	async function render(component: () => unknown) {
		await act(async () => root.render(createElement(component as never)));
	}

	function buttonNamed(name: string) {
		const buttons = [...document.querySelectorAll("button")].filter((button) => button.textContent?.trim() === name);
		expect(buttons).toHaveLength(1);
		return buttons[0] as HTMLButtonElement;
	}

	async function pressDisconnect() {
		await act(async () => buttonNamed("Disconnect").click());
	}

	function expectDisconnected(owner: string) {
		expect(state.closeRegistration.mock.calls).toEqual([["Mainnet", owner]]);
		expect(state.identityReplaced.mock.calls).toEqual([["Mainnet", owner]]);
		expect(state.logout).toHaveBeenCalledTimes(1);
		expect(state.closeRegistration.mock.invocationCallOrder[0]).toBeLessThan(
			state.logout.mock.invocationCallOrder[0] as number,
		);
		expect(state.toastError).not.toHaveBeenCalled();
		expectNoWalletRequest();
	}

	function expectRefused() {
		expect(state.closeRegistration).not.toHaveBeenCalled();
		expect(state.logout).not.toHaveBeenCalled();
		expect(state.toastError.mock.calls).toEqual([[OWNER_UNVERIFIED]]);
		expectNoWalletRequest();
	}

	function expectNoWalletRequest() {
		expect(state.login).not.toHaveBeenCalled();
		expect(state.connectWallet).not.toHaveBeenCalled();
		expect(state.setActiveWallet).not.toHaveBeenCalled();
	}

	it.each([
		["is locked or its permission was removed", undefined],
		["was switched to another account", OTHER_WALLET],
	])("leaves the policy dialog when the login wallet %s", async (_case, connected) => {
		state.connected = connected;

		await render(PolicyGate);
		await pressDisconnect();

		expectDisconnected(LOGIN_WALLET);
	});

	it("closes the login wallet this tab recorded, not the first linked or the connected one", async () => {
		state.linkedAccounts = [walletAccount(OTHER_WALLET), walletAccount(LOGIN_WALLET)];
		state.connected = OTHER_WALLET;
		recordPrivyLoginMethod(USER_ID, "siwe", LOGIN_WALLET);

		await render(PolicyGate);
		await pressDisconnect();

		expectDisconnected(LOGIN_WALLET);
	});

	it("names the login wallet, not the connected or the embedded one, when the policy dialog reconnects", async () => {
		state.linkedAccounts = [
			walletAccount(EMBEDDED_WALLET, true),
			walletAccount(OTHER_WALLET),
			walletAccount(LOGIN_WALLET),
		];
		state.connected = OTHER_WALLET;
		recordPrivyLoginMethod(USER_ID, "siwe", LOGIN_WALLET);

		await render(PolicyGate);
		await act(async () => buttonNamed("Reconnect wallet").click());

		expect(state.connectWallet.mock.calls).toStrictEqual([
			[{ walletChainType: "ethereum-only", description: "Connect the wallet with address 0x1111...1111" }],
		]);
		expect(state.setActiveWallet).not.toHaveBeenCalled();
		expect(state.toastError).not.toHaveBeenCalled();
	});

	it("opens no wallet window until the login wallet is linked again", async () => {
		state.linkedAccounts = [walletAccount(OTHER_WALLET)];
		recordPrivyLoginMethod(USER_ID, "siwe", LOGIN_WALLET);
		await render(Reconnect);
		await act(async () => buttonNamed("Reconnect").click());
		expectNoWalletRequest();
		expect(state.toastError).toHaveBeenCalledTimes(1);

		state.linkedAccounts = [walletAccount(OTHER_WALLET), walletAccount(LOGIN_WALLET.replace("0x", "0X"))];
		await render(Reconnect);
		await act(async () => buttonNamed("Reconnect").click());

		expect(state.connectWallet.mock.calls).toStrictEqual([
			[{ walletChainType: "ethereum-only", description: "Connect the wallet with address 0x1111...1111" }],
		]);
		expect(state.toastError).toHaveBeenCalledTimes(1);
	});

	it.each([
		["several wallets are linked and none is recorded", [walletAccount(LOGIN_WALLET), walletAccount(OTHER_WALLET)]],
		[
			"an e-mail is linked too and no login is recorded",
			[walletAccount(LOGIN_WALLET), { type: "email", address: "user@example.test" }],
		],
	])("refuses while %s", async (_case, linkedAccounts) => {
		state.linkedAccounts = linkedAccounts;
		state.connected = OTHER_WALLET;

		await render(MenuDisconnect);
		await pressDisconnect();

		expectRefused();
	});

	it("refuses when the recorded login wallet is no longer linked", async () => {
		recordPrivyLoginMethod(USER_ID, "siwe", OTHER_WALLET);

		await render(MenuDisconnect);
		await pressDisconnect();

		expectRefused();
	});

	it("stays logged in when the key cannot be removed, and a retry finishes", async () => {
		state.closeRegistration.mockResolvedValueOnce({ status: "failed", reason: "remove_failed" });

		await render(PolicyGate);
		await pressDisconnect();

		expect(state.closeRegistration).toHaveBeenCalledWith("Mainnet", LOGIN_WALLET);
		expect(state.logout).not.toHaveBeenCalled();
		expect(state.toastError.mock.calls).toEqual([
			["Disconnect failed: the local trading key could not be removed. Please retry."],
		]);

		await pressDisconnect();
		expect(state.logout).toHaveBeenCalledTimes(1);
	});

	it.each([
		["the login wallet", LOGIN_WALLET],
		["another wallet", OTHER_WALLET],
	])("finishes one disconnect of the login wallet when %s connects meanwhile", async (_case, returning) => {
		let finishClose: (result: { status: string }) => void = () => {};
		state.closeRegistration.mockImplementation(
			(_env: string, _owner: Address) =>
				new Promise((resolve) => {
					finishClose = resolve;
				}),
		);

		await render(MenuDisconnect);
		await pressDisconnect();
		await pressDisconnect();
		state.connected = returning;
		await render(MenuDisconnect);
		await pressDisconnect();
		await act(async () => finishClose({ status: "closed" }));

		expectDisconnected(LOGIN_WALLET);
	});

	it("closes only the embedded owner of an e-mail session that also has an external wallet linked", async () => {
		state.linkedAccounts = [
			walletAccount(LOGIN_WALLET),
			walletAccount(EMBEDDED_WALLET, true),
			{ type: "email", address: "user@example.test" },
		];
		recordPrivyLoginMethod(USER_ID, "email");

		await render(MenuDisconnect);
		await pressDisconnect();

		expectDisconnected(EMBEDDED_WALLET);
	});

	it("removes only an imported key and keeps the wallet login behind it", async () => {
		state.importedOwner = IMPORTED_OWNER;

		await render(MenuDisconnect);
		await pressDisconnect();

		expect(state.closeRegistration.mock.calls).toEqual([["Mainnet", IMPORTED_OWNER]]);
		expect(state.logout).not.toHaveBeenCalled();
		expect(state.toastError).not.toHaveBeenCalled();
	});
});

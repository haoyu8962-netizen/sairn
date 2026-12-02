// @vitest-environment jsdom

import { act, createElement, Fragment, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	ready: true,
	authenticated: false,
	isMobileQrSurface: false,
	importEnabled: true,
	login: vi.fn(),
	reconnectWallet: vi.fn(),
	promptInstall: vi.fn(),
	pwaCapability: "unsupported" as "browser-prompt" | "ios-instructions" | "installed" | "unsupported",
	walletsReady: true,
	isReconnecting: false,
}));

vi.mock("@privy-io/react-auth", () => ({
	usePrivy: () => ({
		ready: testState.ready,
		authenticated: testState.authenticated,
		login: testState.login,
	}),
}));

vi.mock("@lingui/react/macro", () => ({
	Trans: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
}));

vi.mock("@phosphor-icons/react", () => ({
	ArrowLeftIcon: () => null,
	DesktopIcon: () => null,
	DownloadSimpleIcon: () => null,
	EnvelopeSimpleIcon: () => null,
	SpinnerGapIcon: () => null,
	WalletIcon: () => null,
}));

vi.mock("@/hooks/use-mobile", () => ({
	useIsMobileQrSurface: () => testState.isMobileQrSurface,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useReconnectWallet: () => ({
		reconnectWallet: testState.reconnectWallet,
		walletsReady: testState.walletsReady,
		isReconnecting: testState.isReconnecting,
	}),
}));

vi.mock("@/providers/pwa-install", () => ({
	usePwaInstall: () => ({
		capability: testState.pwaCapability,
		promptInstall: testState.promptInstall,
	}),
}));

vi.mock("@/config/mobile-pairing", () => ({
	MOBILE_PAIRING_FEATURES: {
		get enabled() {
			return testState.importEnabled;
		},
	},
}));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
		open ? createElement("div", null, children) : null,
	Button: ({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) =>
		createElement("button", { disabled, onClick, type: "button" }, children),
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalHeader: ({ children, className }: { children: ReactNode; className?: string }) =>
		createElement("header", { className }, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));

vi.mock("@/components/trade/components/mobile-agent-qr-scanner", () => ({
	MobileAgentQrScanner: ({ onCancel }: { onCancel: () => void }) =>
		createElement(
			"div",
			null,
			"In-app QR scanner",
			createElement("button", { onClick: onCancel, type: "button" }, "Back"),
		),
}));

function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
	return [...container.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
}

function getButtonLabels(container: HTMLElement): string[] {
	return [...container.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
}

describe("WalletModal", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		testState.ready = true;
		testState.authenticated = false;
		testState.isMobileQrSurface = false;
		testState.importEnabled = true;
		testState.login.mockReset();
		testState.reconnectWallet.mockReset();
		testState.promptInstall.mockReset();
		testState.promptInstall.mockResolvedValue("accepted");
		testState.pwaCapability = "unsupported";
		testState.walletsReady = true;
		testState.isReconnecting = false;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.clearAllMocks();
	});

	it("preserves the immediate Privy login flow on desktop", async () => {
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		expect(testState.login).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(container.textContent).toBe("");
	});

	it("reconnects an authenticated desktop session instead of closing without an action", async () => {
		testState.authenticated = true;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		expect(testState.reconnectWallet).toHaveBeenCalledTimes(1);
		expect(testState.login).not.toHaveBeenCalled();
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("blocks an unavailable wallet runtime and launches desktop reconnect only once per opening", async () => {
		testState.authenticated = true;
		testState.walletsReady = false;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		expect(testState.reconnectWallet).not.toHaveBeenCalled();

		testState.walletsReady = true;
		const launchedOnOpenChange = vi.fn();
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: launchedOnOpenChange }));
		});

		expect(testState.reconnectWallet).toHaveBeenCalledTimes(1);
		expect(launchedOnOpenChange).toHaveBeenCalledWith(false);

		testState.isReconnecting = true;
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});
		testState.isReconnecting = false;
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});
		expect(testState.reconnectWallet).toHaveBeenCalledTimes(1);

		act(() => {
			root.render(createElement(WalletModal, { open: false, onOpenChange }));
		});
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		expect(testState.reconnectWallet).toHaveBeenCalledTimes(2);
	});

	it("opens the QR scanner from the last mobile connection method", async () => {
		testState.isMobileQrSurface = true;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		expect(testState.login).not.toHaveBeenCalled();
		expect(getButtonLabels(container)).toEqual(["Log in with Email", "WalletConnect", "Link Desktop Wallet"]);
		expect(container.querySelector("h2")?.textContent).toBe("Connect");

		act(() => findButton(container, "Link Desktop Wallet")?.click());
		expect(container.textContent).toContain("In-app QR scanner");
		expect(testState.login).not.toHaveBeenCalled();
	});

	it("places desktop linking after login or reconnect and before the available PWA offer in DOM order", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "ios-instructions";
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");
		for (const authenticated of [false, true]) {
			testState.authenticated = authenticated;
			act(() => root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() })));
			const choices = container.querySelectorAll("button, div[aria-hidden='true']");
			expect(Array.from(choices, (choice) => choice.textContent?.trim())).toEqual([
				...(authenticated ? ["Reconnect wallet"] : ["Log in with Email", "OR", "WalletConnect"]),
				"Link Desktop Wallet",
				"Prefer an app-like experience? Try the PWA.",
			]);
		}
	});

	it("starts only the Privy email flow after closing the mobile chooser", async () => {
		testState.isMobileQrSurface = true;
		testState.walletsReady = false;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		expect(findButton(container, "Log in with Email")?.disabled).toBe(false);

		act(() => findButton(container, "Log in with Email")?.click());

		expect(testState.login).toHaveBeenCalledWith({ loginMethods: ["email"] });
		expect(testState.reconnectWallet).not.toHaveBeenCalled();
		expect(onOpenChange.mock.invocationCallOrder[0]).toBeLessThan(testState.login.mock.invocationCallOrder[0]);
	});

	it("starts only the Privy EVM wallet flow after closing the mobile chooser", async () => {
		testState.isMobileQrSurface = true;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		act(() => findButton(container, "WalletConnect")?.click());

		expect(testState.login).toHaveBeenCalledWith({
			loginMethods: ["wallet"],
			walletChainType: "ethereum-only",
		});
		expect(testState.reconnectWallet).not.toHaveBeenCalled();
		expect(onOpenChange.mock.invocationCallOrder[0]).toBeLessThan(testState.login.mock.invocationCallOrder[0]);
	});

	it("keeps the scanner reachable for an already authenticated mobile session", async () => {
		testState.isMobileQrSurface = true;
		testState.authenticated = true;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		expect(findButton(container, "Link Desktop Wallet")).toBeDefined();
		expect(findButton(container, "Log in with Email")).toBeUndefined();
		expect(findButton(container, "WalletConnect")).toBeUndefined();
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(testState.login).not.toHaveBeenCalled();

		act(() => findButton(container, "Reconnect wallet")?.click());
		expect(testState.reconnectWallet).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("hides the scanner entry while QR import is gated off", async () => {
		testState.isMobileQrSurface = true;
		testState.importEnabled = false;
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});

		expect(getButtonLabels(container)).toEqual(["Log in with Email", "WalletConnect"]);
		expect(findButton(container, "Link Desktop Wallet")).toBeUndefined();
	});

	it("blocks reconnect while the Privy wallet runtime is unavailable or reconnecting", async () => {
		testState.isMobileQrSurface = true;
		testState.authenticated = true;
		testState.walletsReady = false;
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		expect(findButton(container, "Reconnect wallet")?.disabled).toBe(true);

		testState.walletsReady = true;
		testState.isReconnecting = true;
		act(() => {
			root.render(createElement(WalletModal, { open: false, onOpenChange }));
		});
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		expect(findButton(container, "Connecting...")?.disabled).toBe(true);
		expect(testState.reconnectWallet).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("shows iOS Home Screen instructions without invoking a wallet or browser prompt", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "ios-instructions";
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});
		act(() => findButton(container, "Try the PWA.")?.click());

		expect(container.querySelector("h2")?.textContent).toBe("Install Sairn");
		expect(container.textContent).toContain("open the Share menu");
		expect(findButton(container, "Install app")).toBeUndefined();
		expect(findButton(container, "Back")).toBeDefined();
		expect(testState.promptInstall).not.toHaveBeenCalled();
		expect(testState.login).not.toHaveBeenCalled();
		expect(testState.reconnectWallet).not.toHaveBeenCalled();
	});

	it("invokes the captured browser install prompt only after explicit confirmation", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "browser-prompt";
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		act(() => findButton(container, "Try the PWA.")?.click());
		await act(async () => {
			findButton(container, "Install app")?.click();
			await Promise.resolve();
		});

		expect(testState.promptInstall).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(testState.login).not.toHaveBeenCalled();
		expect(testState.reconnectWallet).not.toHaveBeenCalled();
	});

	it("hides the PWA entry when the app is already installed", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "installed";
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});

		expect(findButton(container, "Try the PWA.")).toBeUndefined();
		expect(testState.promptInstall).not.toHaveBeenCalled();
	});

	it("preserves logical end clearance on the mobile choice header so the RTL title cannot overlap the close button", async () => {
		testState.isMobileQrSurface = true;
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange: vi.fn() }));
		});

		const header = container.querySelector("header");
		expect(header?.className).toContain("pe-14");
		expect(header?.className).not.toContain("px-4");
	});

	it("keeps the drawer open with a failure notice and back navigation when browser PWA installation fails", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "browser-prompt";
		testState.promptInstall.mockResolvedValueOnce("failed");
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		act(() => findButton(container, "Try the PWA.")?.click());
		await act(async () => {
			findButton(container, "Install app")?.click();
			await Promise.resolve();
		});

		expect(testState.promptInstall).toHaveBeenCalledTimes(1);
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/install/i);
		expect(findButton(container, "Back")).toBeDefined();

		act(() => findButton(container, "Back")?.click());
		expect(container.querySelector("h2")?.textContent).toBe("Connect");
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it("ignores stale PWA install outcomes after navigating back to the connect view", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "browser-prompt";
		let resolveInstall!: (outcome: "accepted" | "dismissed" | "failed") => void;
		testState.promptInstall.mockImplementationOnce(
			() =>
				new Promise<"accepted" | "dismissed" | "failed">((resolve) => {
					resolveInstall = resolve;
				}),
		);
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		act(() => findButton(container, "Try the PWA.")?.click());
		act(() => findButton(container, "Install app")?.click());
		act(() => findButton(container, "Back")?.click());
		expect(container.querySelector("h2")?.textContent).toBe("Connect");

		await act(async () => {
			resolveInstall("dismissed");
			await Promise.resolve();
		});

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(container.querySelector("h2")?.textContent).toBe("Connect");
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it("ignores stale PWA install outcomes after closing and reopening or remounting the wallet drawer", async () => {
		testState.isMobileQrSurface = true;
		testState.pwaCapability = "browser-prompt";
		let resolveInstall!: (outcome: "accepted" | "dismissed" | "failed") => void;
		testState.promptInstall.mockImplementationOnce(
			() =>
				new Promise<"accepted" | "dismissed" | "failed">((resolve) => {
					resolveInstall = resolve;
				}),
		);
		const onOpenChange = vi.fn();
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");

		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});
		act(() => findButton(container, "Try the PWA.")?.click());
		act(() => findButton(container, "Install app")?.click());

		act(() => {
			root.render(createElement(WalletModal, { open: false, onOpenChange }));
		});
		act(() => {
			root.render(createElement(WalletModal, { open: true, onOpenChange }));
		});

		await act(async () => {
			resolveInstall("accepted");
			await Promise.resolve();
		});

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(container.querySelector("h2")?.textContent).toBe("Connect");
	});
});

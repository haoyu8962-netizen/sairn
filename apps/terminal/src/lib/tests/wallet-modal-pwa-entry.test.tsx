// @vitest-environment jsdom

import { act, createElement, Fragment, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PwaInstallProvider } from "@/providers/pwa-install";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	installOutcome: "dismissed" as "accepted" | "dismissed" | "reject",
}));

vi.mock("@privy-io/react-auth", () => ({
	usePrivy: () => ({ ready: true, authenticated: false, login: vi.fn() }),
}));

vi.mock("@lingui/react/macro", () => ({
	Trans: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
	useLingui: () => ({ t: (strings: TemplateStringsArray) => strings.join("") }),
}));

vi.mock("@/hooks/use-mobile", () => ({
	MOBILE_QR_SURFACE_MEDIA_QUERY: "(max-width: 1000px), (pointer: coarse), (display-mode: standalone)",
	useIsMobileQrSurface: () => true,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useReconnectWallet: () => ({ reconnectWallet: vi.fn(), walletsReady: true, isReconnecting: false }),
}));

vi.mock("@/config/mobile-pairing", () => ({ MOBILE_PAIRING_FEATURES: { enabled: true } }));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, open }: { children: ReactNode; open: boolean }) =>
		open ? createElement("div", { "data-testid": "drawer" }, children) : null,
	Button: ({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) =>
		createElement("button", { disabled, onClick, type: "button" }, children),
	ModalContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));

vi.mock("@/components/trade/components/mobile-agent-qr-scanner", () => ({
	MobileAgentQrScanner: () => createElement("div", null, "scanner"),
}));

type Step = "open" | "close" | "prompt" | "installed" | "consume";

const STEPS: readonly Step[] = ["open", "close", "prompt", "installed", "consume"];
const ENTRY_LABEL = "Try the PWA.";

function createInstallPromptEvent() {
	const event = new Event("beforeinstallprompt", { cancelable: true });
	Object.defineProperties(event, {
		prompt: {
			value: vi.fn(() =>
				testState.installOutcome === "reject" ? Promise.reject(new Error("blocked")) : Promise.resolve(),
			),
		},
		userChoice: {
			value: Promise.resolve({ outcome: testState.installOutcome === "accepted" ? "accepted" : "dismissed" }),
		},
	});
	return event;
}

function nextRandom(seed: number): number {
	return (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
	return [...container.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
}

describe("WalletModal PWA entry is decided when the drawer opens", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.defineProperty(window, "matchMedia", {
			configurable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				addEventListener: vi.fn(),
				matches: query !== "(display-mode: standalone)",
				removeEventListener: vi.fn(),
			})),
		});
		Object.defineProperty(navigator, "userAgent", {
			configurable: true,
			value: "Mozilla/5.0 (Linux; Android 14) Chrome/140.0.0.0 Mobile Safari/537.36",
		});
		Object.defineProperty(navigator, "platform", { configurable: true, value: "Linux armv8l" });
		Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
		Object.defineProperty(navigator, "standalone", { configurable: true, value: false });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		testState.installOutcome = "dismissed";
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
	});

	async function mount() {
		const { WalletModal } = await import("@/components/trade/components/wallet-modal");
		let open = false;
		function render() {
			root.render(
				createElement(
					PwaInstallProvider,
					null,
					createElement(WalletModal, {
						open,
						onOpenChange: (next: boolean) => {
							open = next;
							render();
						},
					}),
				),
			);
		}
		act(render);
		return {
			setOpen(next: boolean) {
				open = next;
				act(render);
			},
			isOpen: () => open,
		};
	}

	it("does not insert the entry when the install prompt arrives while the drawer is open", async () => {
		const modal = await mount();
		modal.setOpen(true);
		expect(findButton(container, "Log in with Email")).toBeDefined();
		expect(findButton(container, ENTRY_LABEL)).toBeUndefined();

		act(() => window.dispatchEvent(createInstallPromptEvent()));
		expect(findButton(container, ENTRY_LABEL)).toBeUndefined();

		modal.setOpen(false);
		modal.setOpen(true);
		expect(findButton(container, ENTRY_LABEL)).toBeDefined();
	}, 30_000);

	it("removes an entry offered at opening once the prompt is no longer usable", async () => {
		const modal = await mount();
		act(() => window.dispatchEvent(createInstallPromptEvent()));
		modal.setOpen(true);
		expect(findButton(container, ENTRY_LABEL)).toBeDefined();

		act(() => window.dispatchEvent(new Event("appinstalled")));
		expect(findButton(container, ENTRY_LABEL)).toBeUndefined();
		expect(findButton(container, "Log in with Email")).toBeDefined();
	});

	it("offers the iOS instructions decided at opening and drops them once the app is installed", async () => {
		Object.defineProperty(navigator, "userAgent", {
			configurable: true,
			value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari",
		});
		Object.defineProperty(navigator, "platform", { configurable: true, value: "iPhone" });
		const modal = await mount();
		modal.setOpen(true);
		const entry = findButton(container, ENTRY_LABEL);
		expect(entry).toBeDefined();
		act(() => entry?.click());
		expect(container.textContent).toContain("Add to Home Screen");
		expect(findButton(container, "Install app")).toBeUndefined();
		act(() => findButton(container, "Back")?.click());

		act(() => window.dispatchEvent(new Event("appinstalled")));
		expect(findButton(container, ENTRY_LABEL)).toBeUndefined();
		modal.setOpen(false);
		modal.setOpen(true);
		expect(findButton(container, "Log in with Email")).toBeDefined();
		expect(findButton(container, ENTRY_LABEL)).toBeUndefined();
	});

	it("keeps the entry consistent with the prompt captured at opening across random event sequences", async () => {
		let seed = 0x5eed_b14;
		for (let run = 0; run < 40; run += 1) {
			act(() => root.unmount());
			root = createI18nRoot(container);
			const modal = await mount();
			let hasPrompt = false;
			let installed = false;
			let offeredAtOpen = false;
			for (let index = 0; index < 14; index += 1) {
				seed = nextRandom(seed);
				const step = STEPS[seed % STEPS.length];
				seed = nextRandom(seed);
				testState.installOutcome = (["accepted", "dismissed", "reject"] as const)[seed % 3];
				if (step === "open" && !modal.isOpen()) {
					modal.setOpen(true);
					offeredAtOpen = hasPrompt && !installed;
				} else if (step === "close" && modal.isOpen()) {
					modal.setOpen(false);
				} else if (step === "prompt") {
					act(() => window.dispatchEvent(createInstallPromptEvent()));
					hasPrompt = true;
				} else if (step === "installed") {
					act(() => window.dispatchEvent(new Event("appinstalled")));
					installed = true;
					hasPrompt = false;
				} else if (step === "consume") {
					const entry = findButton(container, ENTRY_LABEL);
					if (!entry) continue;
					act(() => entry.click());
					const install = findButton(container, "Install app");
					expect(install).toBeDefined();
					const outcome = testState.installOutcome;
					await act(async () => {
						install?.click();
						await Promise.resolve();
					});
					await act(async () => {
						await new Promise((resolve) => setTimeout(resolve, 0));
					});
					hasPrompt = false;
					if (outcome === "reject") {
						expect(modal.isOpen()).toBe(true);
						const back = findButton(container, "Back");
						act(() => back?.click());
					} else {
						expect(modal.isOpen()).toBe(false);
					}
				}

				const entry = findButton(container, ENTRY_LABEL);
				const canOfferNow = hasPrompt && !installed;
				if (!modal.isOpen()) {
					expect(entry).toBeUndefined();
					continue;
				}
				if (!findButton(container, "Log in with Email")) continue;
				expect(Boolean(entry), `run ${run} step ${index} ${step}`).toBe(offeredAtOpen && canOfferNow);
				if (entry) {
					expect(canOfferNow).toBe(true);
					expect(offeredAtOpen).toBe(true);
				}
			}
		}
	});
});

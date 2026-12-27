/** @vitest-environment jsdom */

import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "@/lib/tests/harness/react";

const mocks = vi.hoisted(() => ({ importFails: true, imports: 0 }));

vi.mock("@/components/trade/components/command-menu", () => {
	mocks.imports += 1;
	if (mocks.importFails) throw new Error("Failed to fetch dynamically imported module: /assets/command-menu.js");
	return { CommandMenu: () => <p data-testid="command-menu">Search</p> };
});
vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: vi.fn() }));
vi.mock("@/hooks/trade/use-funds-session-key", () => ({ useFundsSessionKey: () => "session" }));
vi.mock("@/hooks/trade/use-funds-session-hold", () => ({ useFundsSessionHold: () => false }));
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
vi.mock("@/lib/hyperliquid", () => ({ useHyperliquid: () => ({ clientKey: "disconnected", env: "Mainnet" }) }));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({
		children,
		open,
		onOpenChange,
	}: {
		children: ReactNode;
		open: boolean;
		onOpenChange: (open: boolean) => void;
	}) =>
		open ? (
			<div role="dialog">
				<button type="button" onClick={() => onOpenChange(false)}>
					Close
				</button>
				{children}
			</div>
		) : null,
	Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
		<button type="button" onClick={onClick}>
			{children}
		</button>
	),
	ModalContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	ModalFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	ModalHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	ModalTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));

import { GlobalModals } from "@/components/trade/components/global-modals";
import { CommandMenu } from "@/components/trade/components/lazy-global-modals";

describe("a global dialog whose code did not load", () => {
	let container: HTMLDivElement;
	let root: ReturnType<typeof createI18nRoot>;

	async function waitForText(text: string) {
		await vi.waitFor(() => expect(container.textContent).toContain(text), 3_000);
	}

	function pressCommandK() {
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
	}

	beforeEach(() => {
		mocks.importFails = true;
		mocks.imports = 0;
		window.sessionStorage.clear();
		vi.spyOn(console, "error").mockImplementation(() => {});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		root.unmount();
		container.remove();
		vi.restoreAllMocks();
	});

	it("keeps the page after a failed preload and a failed open, closes, and loads the dialog on the next open", async () => {
		flushSync(() => root.render(<GlobalModals />));
		await CommandMenu.preload?.();
		expect(mocks.imports).toBeGreaterThan(0);

		pressCommandK();
		await waitForText("This panel could not be loaded.");
		expect(Object.keys(window.sessionStorage).filter((key) => key.startsWith("tanstack_router_reload"))).toEqual([]);

		[...container.querySelectorAll("button")].find((button) => button.textContent === "Close")?.click();
		await vi.waitFor(() => expect(container.innerHTML).toBe(""));

		mocks.importFails = false;
		pressCommandK();
		await waitForText("Search");
	});
});

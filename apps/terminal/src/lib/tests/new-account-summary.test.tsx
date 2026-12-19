// @vitest-environment jsdom

import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileAccountView } from "@/components/trade/mobile/mobile-account-view";
import { AccountPanel } from "@/components/trade/tradebox/account-panel";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { clearAccountModeSetup, publishAccountModeSetup } from "@/stores/use-account-mode-setup-store";
import { createI18nRoot } from "./harness/react";

const session = { address: "owner", isResolving: false };
const data = {
	mode: "default",
	locale: "en-US",
	perps: { user: "OWNER", clearinghouseStates: [] as [] | undefined },
	spot: {
		user: "owner",
		spotState: {
			balances: [] as { total: string; hold: string; entryNtl: string; coin: string; token: number }[] | undefined,
			evmEscrows: undefined as { coin: string; token: number; total: string }[] | undefined,
		},
	},
	spotStale: false,
};
const open = vi.fn();

vi.mock("boneyard-js/react", () => ({
	Skeleton: ({ children, fallback, loading }: { children: ReactNode; fallback?: ReactNode; loading?: boolean }) =>
		loading ? fallback : children,
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ ...session, isConnected: true, hasWalletAccess: true, sessionMode: "wallet" }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	getAccountLedgerRefreshKey: () => undefined,
	useMarkets: () => ({ getToken: () => ({ index: 0 }), builderPerp: [] }),
	useInfo: (method: string) => ({ status: "success", data: method === "userAbstraction" ? data.mode : undefined }),
	useSubscription: (method: string) => ({
		data: method === "allDexsClearinghouseState" ? data.perps : method === "spotState" ? data.spot : undefined,
		isStale: method === "spotState" && data.spotStale,
		status: "active",
		lastMessageAt: 1,
	}),
}));
vi.mock("@/lib/hyperliquid/hooks/useMarketsInfo", () => ({ useSelectedMarketInfo: () => ({ data: undefined }) }));
vi.mock("@/hooks/trade/use-spot-token-usd-prices", () => ({
	useSpotTokenUsdPriceState: () => ({ prices: {}, status: "success" }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, isError: false, isResolved: true, tradeRestricted: false }),
}));
vi.mock("@/hooks/trade/use-deposit-availability", () => ({
	useDepositAvailability: () => ({ available: true, path: "external", reason: null }),
}));
vi.mock("@/lib/lifi/bridge-execution-state", () => ({ useHasExistingBridgeExecution: () => false }));
vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalActions: () => ({ open }),
	useTransferModalActions: () => ({ open }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => data.locale,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe.each([
	["desktop", AccountPanel],
	["mobile", MobileAccountView],
] as const)("%s first-deposit summary", (_, Panel) => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		session.address = "owner";
		session.isResolving = false;
		data.mode = "default";
		data.locale = "en-US";
		data.spotStale = false;
		data.spot.spotState.balances = [];
		data.spot.spotState.evmEscrows = undefined;
		data.perps.user = "OWNER";
		data.perps.clearinghouseStates = [];
		data.spot.user = "owner";
		Object.defineProperty(window, "matchMedia", {
			configurable: true,
			value: () => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() }),
		});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		clearAccountModeSetup("owner");
		open.mockReset();
	});

	function render() {
		act(() => root.render(<Panel />));
		return container.querySelector("section[aria-labelledby]");
	}

	it("keeps the section and funding buttons through confirmation, formatting and the first deposit", () => {
		const section = render();
		const deposit = container.querySelector<HTMLButtonElement>('[aria-label="Deposit"]');
		expect(section?.querySelector('[role="progressbar"]')).toBeTruthy();
		act(() => publishAccountModeSetup("owner", "awaiting-funds"));
		expect(section?.querySelector("h2, h3")?.textContent).toBe("Account Value");
		expect(section?.textContent).toContain("$0.00");
		expect(section?.textContent).toContain("No open positions");
		expect(section?.querySelector('[role="progressbar"]')).toBeNull();
		expect(section?.textContent).not.toContain("Unrealized PNL");
		data.locale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(section?.textContent).toContain("$0,00");
		expect(container.querySelector('[aria-label="Deposit"]')).toBe(deposit);
		act(() => deposit?.click());
		expect(open).toHaveBeenCalledExactlyOnceWith("deposit");
		const withdraw = container.querySelector<HTMLButtonElement>('[aria-label="Withdraw"]');
		expect(withdraw?.disabled || withdraw?.getAttribute("aria-disabled") === "true").toBe(true);
		data.spot.spotState.balances = [{ total: "10", hold: "0", entryNtl: "0", coin: "USDC", token: 0 }];
		expect(render()).toBe(section);
		expect(section?.textContent).not.toContain("No open positions");
		data.mode = "unifiedAccount";
		expect(render()).toBe(section);
		expect(section?.textContent).toContain("Unified Account Summary");
		expect(section?.textContent).toContain("$10,00");
		expect(section?.querySelector('[role="progressbar"]')).toBeTruthy();
		expect(container.querySelector('[aria-label="Deposit"]')).toBe(deposit);
	});

	it("requires any escrowed spot balances to be zero as well", () => {
		publishAccountModeSetup("owner", "awaiting-funds");
		const spot = data.spot.spotState;
		const escrow = { coin: "USDC", token: 0, total: "0.00" };
		spot.evmEscrows = [escrow];
		expect(render()?.textContent).toContain("No open positions");
		for (const total of ["0.000001", "invalid"]) {
			spot.evmEscrows = [escrow, { coin: "HYPE", token: 150, total }];
			expect(render()?.textContent).not.toContain("No open positions");
			expect(container.querySelector('[role="progressbar"]')).toBeTruthy();
		}
		spot.evmEscrows = [];
		expect(render()?.textContent).toContain("No open positions");
	});

	it("withdraws the empty conclusion when a snapshot, session or setup owner no longer matches", () => {
		publishAccountModeSetup("owner", "awaiting-funds");
		expect(render()?.textContent).toContain("No open positions");
		data.spotStale = true;
		expect(render()?.textContent).not.toContain("No open positions");
		data.spotStale = false;
		data.spot.spotState.balances = undefined;
		expect(render()?.textContent).not.toContain("No open positions");
		data.spot.spotState.balances = [];
		data.perps.clearinghouseStates = undefined;
		expect(render()?.textContent).not.toContain("No open positions");
		data.perps.clearinghouseStates = [];
		data.perps.user = "other";
		expect(render()?.textContent).not.toContain("No open positions");
		data.perps.user = "owner";
		data.spot.user = "other";
		expect(render()?.textContent).not.toContain("No open positions");
		data.spot.user = "owner";
		session.isResolving = true;
		expect(render()?.textContent).not.toContain("No open positions");
		session.isResolving = false;
		expect(render()?.textContent).toContain("No open positions");
		session.address = "other";
		data.perps.user = "other";
		data.spot.user = "other";
		expect(render()?.textContent).not.toContain("No open positions");
	});
});

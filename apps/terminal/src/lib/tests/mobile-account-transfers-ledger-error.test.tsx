// @vitest-environment jsdom

import type { UserNonFundingLedgerUpdatesResponse, UserNonFundingLedgerUpdatesWsEvent } from "@nktkas/hyperliquid";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileAccountTransfersTab } from "@/components/trade/mobile/mobile-account-transfers-tab";
import { useAccountLedger } from "@/hooks/trade/use-account-ledger";
import { createI18nRoot } from "./harness/react";

const ADDRESS = "0x1111111111111111111111111111111111111111" as const;
const NOW = 1_800_000_000_000;

const mocks = vi.hoisted(() => ({
	subscription: {
		data: undefined as UserNonFundingLedgerUpdatesWsEvent | undefined,
		error: undefined as unknown,
		isStale: false,
		status: "idle" as "active" | "error" | "idle" | "subscribing",
	},
	subAccounts: vi.fn(),
	userNonFundingLedgerUpdates: vi.fn(),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x1111111111111111111111111111111111111111", isConnected: true }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useOnlineStatus: () => true }));
vi.mock("@/hooks/trade/use-account-ledger-csv", () => ({
	useAccountLedgerCsv: () => ({ exportCsv: vi.fn(), isExporting: false }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({
		env: "Mainnet",
		info: { subAccounts: mocks.subAccounts, userNonFundingLedgerUpdates: mocks.userNonFundingLedgerUpdates },
	}),
	useMarkets: () => ({ getTokenDisplayName: (token: string) => token }),
	useSubscription: () => mocks.subscription,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let ledger: ReturnType<typeof useAccountLedger> | null = null;

function LedgerProbe() {
	ledger = useAccountLedger();
	return null;
}

function createDeposit(time: number): UserNonFundingLedgerUpdatesResponse[number] {
	return { delta: { type: "deposit", usdc: "5" }, hash: `0x${time.toString(16).padStart(64, "0")}`, time };
}

/**
 * The phone Transfers title row shows the record count only while the records are listed. With a valid cached
 * history and a malformed realtime update the real ledger hook reports `error` with one retained row; the tab then
 * shows its pending placeholder, so the count stays out, as it did before the title row moved to the top.
 */
describe("MobileAccountTransfersTab with the real account ledger hook", () => {
	let container: HTMLDivElement;
	let root: Root;
	let queryClient: QueryClient;

	beforeEach(() => {
		vi.spyOn(Date, "now").mockReturnValue(NOW);
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
		ledger = null;
		mocks.subscription.data = undefined;
		mocks.subscription.error = undefined;
		mocks.subscription.isStale = false;
		mocks.subscription.status = "idle";
		mocks.userNonFundingLedgerUpdates.mockReset().mockResolvedValue([createDeposit(NOW - 1_000)]);
		mocks.subAccounts.mockReset().mockResolvedValue(null);
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
		vi.restoreAllMocks();
	});

	function render() {
		act(() => {
			root.render(
				<QueryClientProvider client={queryClient}>
					<LedgerProbe />
					<MobileAccountTransfersTab scrollMode="page" />
				</QueryClientProvider>,
			);
		});
	}

	function titleRow() {
		return container.querySelector('button[aria-label="Export CSV"]')?.parentElement?.textContent?.trim();
	}

	it("counts the listed records and drops the count when a malformed update turns the ledger into an error", async () => {
		render();
		await act(async () => {
			await vi.waitFor(() => expect(ledger?.status).toBe("ready"));
		});
		mocks.subscription.status = "active";
		render();
		await act(async () => {
			await vi.waitFor(() => expect(container.textContent).toContain("Completed"));
		});
		expect(titleRow()).toBe("Deposits & Withdrawals1");

		mocks.subscription.data = { user: ADDRESS, nonFundingLedgerUpdates: [{ invalid: true }] } as never;
		render();
		expect(ledger?.status).toBe("error");
		expect(ledger?.rows).toHaveLength(1);
		expect(container.textContent).not.toContain("Completed");
		expect(container.querySelector('[data-slot="data-pending"]')).not.toBeNull();
		expect(titleRow()).toBe("Deposits & Withdrawals");
	});
});

/** @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileVaultFundsAction } from "@/components/funds-action/funds-action-reconciliation";
import { MobileAccountTransfersTab } from "@/components/trade/mobile/mobile-account-transfers-tab";
import { AccountTransfersTab } from "@/components/trade/positions/account-transfers-tab";
import { useAccountLedgerCsv } from "@/hooks/trade/use-account-ledger-csv";
import { clearHistoryWalkPacersForTests } from "@/lib/trade/history-walk-pacer";
import { createI18nRoot } from "./harness/react";

// One vault withdrawal through the real ledger hook, both Transfers tabs, the real CSV export and the completion
// notice's own reading of the entry; only the info client, the subscription and the download are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const VAULT = "0x3333333333333333333333333333333333333333";

const mocks = vi.hoisted(() => ({
	downloadCsv: vi.fn(),
	info: { subAccounts: vi.fn(), userNonFundingLedgerUpdates: vi.fn() },
	subscription: { data: undefined as unknown, error: undefined, isStale: false, status: "active" },
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock("@/hooks/use-mobile", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/use-mobile")>()),
	useOnlineStatus: () => true,
}));

vi.mock("@/lib/csv", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/csv")>()),
	downloadCsv: mocks.downloadCsv,
}));

vi.mock("@/lib/hyperliquid", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid")>()),
	getInfoClient: () => mocks.info,
	useHyperliquid: () => ({ env: "Mainnet", info: mocks.info }),
	useMarkets: () => ({ getTokenDisplayName: (name: string) => name }),
	useSubscription: () => mocks.subscription,
}));

vi.mock("sonner", () => ({
	toast: { dismiss: vi.fn(), error: vi.fn(), loading: vi.fn(() => "toast-id"), success: vi.fn(), warning: vi.fn() },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function createWithdrawal({ closingCost = "0", commission = "10", netWithdrawnUsd = "190" } = {}) {
	return {
		delta: {
			basis: "100",
			closingCost,
			commission,
			netWithdrawnUsd,
			requestedUsd: "200",
			type: "vaultWithdraw",
			user: OWNER,
			vault: VAULT,
		},
		hash: `0x${"a".repeat(64)}`,
		time: Date.now() - 60_000,
	};
}

let exportCsv: (() => Promise<void>) | undefined;

function CsvProbe() {
	exportCsv = useAccountLedgerCsv().exportCsv;
	return null;
}

describe("vault withdrawal in the transfer history", () => {
	let container: HTMLDivElement;
	let queryClient: QueryClient;
	let root: Root;

	beforeEach(() => {
		clearHistoryWalkPacersForTests();
		mocks.downloadCsv.mockReset();
		mocks.info.subAccounts.mockReset().mockResolvedValue([]);
		mocks.subscription.data = { nonFundingLedgerUpdates: [], user: OWNER };
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
	});

	function render(node: ReactNode, update: unknown) {
		mocks.info.userNonFundingLedgerUpdates.mockReset().mockResolvedValue([update]);
		act(() => root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>));
	}

	it.each([
		["desktop", <AccountTransfersTab key="desktop" />],
		["phone", <MobileAccountTransfersTab key="phone" scrollMode="page" />],
	])("shows the net amount received and the commission as the fee on %s", async (_surface, node) => {
		render(node, createWithdrawal());

		await act(async () => {
			await vi.waitFor(() => expect(container.textContent).toContain("190 USDC"));
		});
		expect(container.textContent).toContain("+190 USDC");
		expect(container.textContent).toMatch(/(?<!\d)10 USDC/);
		expect(container.textContent).not.toContain("200 USDC");
	});

	it.each([
		{ name: "with a commission", input: {}, amount: "190 USDC", fee: "10 USDC" },
		{ name: "without a commission", input: { commission: "0", netWithdrawnUsd: "200" }, amount: "200 USDC", fee: "--" },
		{
			name: "with a closing cost, which is not part of the fee",
			input: { closingCost: "5", netWithdrawnUsd: "185" },
			amount: "185 USDC",
			fee: "10 USDC",
		},
	])("exports the same values as the completion notice $name", async ({ input, amount, fee }) => {
		const update = createWithdrawal(input);
		render(<CsvProbe />, update);
		await act(async () => exportCsv?.());

		const rows = mocks.downloadCsv.mock.calls.at(-1)?.[1] as string[][];
		expect(rows).toHaveLength(2);
		expect(rows[1]?.slice(-2)).toEqual([amount, fee]);

		const notice = reconcileVaultFundsAction(
			{
				direction: "withdraw",
				displayAmount: "200",
				historyBaseline: { hashes: [], paginated: true },
				method: "vaultTransfer",
				owner: OWNER,
				startedAt: Date.now() - 120_000,
				target: VAULT,
			} as unknown as Parameters<typeof reconcileVaultFundsAction>[0],
			[update],
		);
		expect(`${notice?.finalAmount} USDC`).toBe(amount);
	});
});

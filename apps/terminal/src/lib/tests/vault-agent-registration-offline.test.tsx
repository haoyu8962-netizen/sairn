// @vitest-environment jsdom

import { useHyperliquid } from "@sairn/hl-react/provider";
import { HyperliquidAgentApprovalProvider } from "@sairn/hl-react/signing/agent-approval-provider";
import { useAgentRegistration } from "@sairn/hl-react/signing/use-agent-registration";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { expect, it, vi } from "vitest";
import type { VaultDetail } from "@/components/vaults/domain/vaults";
import { useVaultActionController } from "@/components/vaults/use-vault-action-controller";
import { getGeoQueryKey } from "@/lib/geo/trading-region";
import { createI18nRoot } from "@/lib/tests/harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const VAULT = "0x2222222222222222222222222222222222222222";
const GEO = { country: "SG", proxy: false, tradeRestricted: false };
const SNAPSHOT = { accountValueHistory: [], pnlHistory: [], volume: "0" };
const DETAIL: VaultDetail = {
	name: "Fixture",
	vaultAddress: VAULT,
	leader: OWNER,
	description: "",
	portfolio: { day: SNAPSHOT, week: SNAPSHOT, month: SNAPSHOT, allTime: SNAPSHOT },
	apr: "0",
	followerState: null,
	leaderFraction: "0",
	leaderCommission: "0",
	followers: [],
	maxDistributable: "0",
	maxWithdrawable: "0",
	isClosed: false,
	relationship: "normal",
	allowDeposits: true,
	alwaysCloseOnWithdraw: false,
};

const mocks = vi.hoisted(() => ({
	getGeo: vi.fn(),
	approveAgent: vi.fn(),
	sendVaultTransfer: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("@/lib/geo/get-geo", () => ({ getGeo: mocks.getGeo }));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useReconnectWallet: () => ({}),
	useWalletSession: () => ({ hasWalletAccess: true, walletAddress: OWNER }),
}));
vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({ clientKey: OWNER, env: "Testnet", sessionMode: "wallet" }),
}));
vi.mock("@sairn/hl-react/signing/use-agent-status", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react/signing/use-agent-status")>()),
	useAgentStatus: () => ({
		refetchAgent: async (address?: string) => ({ needsAgent: !address, isAgentReady: !!address }),
	}),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useAgentRegistration,
	useHyperliquid,
	useLegalStatus: () => ({
		refetch: async () => ({ data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } }),
	}),
	useActiveAgentOwner: () => null,
	useTradingStatus: () => ({
		signerMode: "agent",
		refetchSigner: async (address?: string) => ({ needsAgent: !address, isSignerReady: !!address }),
	}),
	readPersistTradingConnection: () => false,
	useInfo: () => ({ isSuccess: false }),
	useExchange: () => ({ mutateAsync: mocks.sendVaultTransfer }),
}));

function DepositButton() {
	const controller = useVaultActionController({ vaultAddress: VAULT, detail: DETAIL, owner: { status: "loading" } });
	return (
		<button
			type="button"
			disabled={!controller.actionAvailability.deposit.available}
			onClick={() => void controller.requestAction("deposit")}
		>
			Deposit
		</button>
	);
}

it("does not start an Agent approval after reconnecting from an offline Vault deposit click", async () => {
	vi.useFakeTimers();
	const client = new QueryClient({ defaultOptions: { mutations: { networkMode: "always", retry: false } } });
	const container = document.createElement("div");
	const root = createI18nRoot(container);
	const wasOnline = onlineManager.isOnline();
	const previousLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
	try {
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => callback({}),
			},
		});
		onlineManager.setOnline(true);
		client.setQueryData(getGeoQueryKey(null), GEO);
		mocks.getGeo.mockResolvedValue(GEO);
		mocks.approveAgent.mockResolvedValue({ status: "ok", response: { type: "default" } });
		await act(async () =>
			root.render(
				<QueryClientProvider client={client}>
					<HyperliquidAgentApprovalProvider mutateAsync={mocks.approveAgent}>
						<DepositButton />
					</HyperliquidAgentApprovalProvider>
				</QueryClientProvider>,
			),
		);
		const button = container.querySelector("button");
		if (!button) throw new Error("Missing Vault deposit button");
		expect(button.disabled).toBe(false);
		act(() => onlineManager.setOnline(false));
		await act(async () => {
			button.click();
			await vi.advanceTimersByTimeAsync(5_000);
		});
		expect(client.getQueryState(getGeoQueryKey(null))?.fetchStatus).toBe("paused");
		expect(mocks.getGeo).not.toHaveBeenCalled();
		expect(mocks.approveAgent).not.toHaveBeenCalled();
		await act(async () => {
			onlineManager.setOnline(true);
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(mocks.approveAgent.mock.calls.length).toBe(0);
		expect(mocks.sendVaultTransfer).not.toHaveBeenCalled();
		expect(mocks.toastError).toHaveBeenCalledWith("Trading could not be enabled. Try again.");
		await act(async () => {
			button.click();
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(mocks.approveAgent).toHaveBeenCalledOnce();
		expect(mocks.sendVaultTransfer).not.toHaveBeenCalled();
	} finally {
		act(() => root.unmount());
		client.clear();
		onlineManager.setOnline(wasOnline);
		if (previousLocks) Object.defineProperty(navigator, "locks", previousLocks);
		else Reflect.deleteProperty(navigator, "locks");
		localStorage.clear();
		sessionStorage.clear();
		vi.useRealTimers();
	}
});

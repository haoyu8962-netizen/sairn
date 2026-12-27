// @vitest-environment jsdom

import type { ExchangeParams } from "@sairn/hl-react";
import { useExchange } from "@sairn/hl-react/hooks/useExchange";
import { HyperliquidTransportContext } from "@sairn/hl-react/provider";
import { HyperliquidSessionProvider } from "@sairn/hl-react/session-provider";
import { HyperliquidAgentApprovalProvider } from "@sairn/hl-react/signing/agent-approval-provider";
import { useAgentRegistration } from "@sairn/hl-react/signing/use-agent-registration";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { UserRejectedRequestError } from "viem";
import { expect, it, vi } from "vitest";
import { installFakeLockManager } from "./harness/fake-lock-manager";

const OWNER = "0x1111111111111111111111111111111111111111";
const SESSION_STORAGE_KEY = `hyperliquid_agent_registration_session_Mainnet_${OWNER}`;
const WITHDRAWAL = { destination: OWNER, amount: "5" } as ExchangeParams<"withdraw3">;

const withdraw3 = vi.hoisted(() => vi.fn(async () => ({ status: "ok", response: { type: "default" } })));

vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		agentPublicKey: null,
		info: {},
		subscription: {},
		trading: null,
		user: { withdraw3 },
		userWalletMismatch: false,
	}),
}));

vi.mock("@sairn/hl-react/signing/use-agent-status", () => ({
	useAgentStatus: () => ({
		agentAddress: null,
		agentMissingReason: "not_approved",
		isLoading: false,
		isReady: false,
		needsAgent: true,
		needsBuilderFee: false,
		refetchAgent: async () => ({ agentAddress: null, isAgentReady: false, needsAgent: true }),
		signaturesRequired: 1,
	}),
}));

async function rejectApproval(): Promise<never> {
	throw new UserRejectedRequestError(new Error("User rejected the request."));
}

let register: ReturnType<typeof useAgentRegistration>["register"];
let withdraw: () => Promise<unknown>;

function Probe() {
	const registration = useAgentRegistration();
	const { mutateAsync } = useExchange("withdraw3");
	register = registration.register;
	withdraw = () => mutateAsync(WITHDRAWAL);
	return null;
}

it("leaves withdrawals usable after the Enable Trading prompt is rejected, without a remount", async () => {
	window.localStorage.clear();
	const restoreLocks = installFakeLockManager();
	const root = createRoot(document.createElement("div"));
	const transport = { env: "Mainnet", info: {}, isTestnet: false, subscription: {} } as unknown as ContextType<
		typeof HyperliquidTransportContext
	>;
	act(() =>
		root.render(
			<QueryClientProvider client={new QueryClient()}>
				<HyperliquidTransportContext.Provider value={transport}>
					<HyperliquidSessionProvider userAddress={OWNER} builderConfig={undefined}>
						<HyperliquidAgentApprovalProvider mutateAsync={rejectApproval}>
							<Probe />
						</HyperliquidAgentApprovalProvider>
					</HyperliquidSessionProvider>
				</HyperliquidTransportContext.Provider>
			</QueryClientProvider>,
		),
	);
	await vi.waitFor(() => expect(window.localStorage.getItem(SESSION_STORAGE_KEY)).toContain('"active"'));

	await act(async () => {
		await expect(register()).rejects.toBeInstanceOf(UserRejectedRequestError);
	});
	await act(async () => {
		await expect(withdraw()).resolves.toMatchObject({ status: "ok" });
	});

	expect(withdraw3).toHaveBeenCalledOnce();
	act(() => root.unmount());
	restoreLocks();
});

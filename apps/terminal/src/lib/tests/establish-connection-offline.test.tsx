// @vitest-environment jsdom

import { webcrypto } from "node:crypto";
import { useHyperliquid } from "@sairn/hl-react/provider";
import {
	type AgentApprovalMutateAsync,
	HyperliquidAgentApprovalProvider,
} from "@sairn/hl-react/signing/agent-approval-provider";
import {
	readPersistTradingConnection,
	writeAgentToStorage,
	writePersistTradingConnection,
} from "@sairn/hl-react/signing/agent-storage";
import { useAgentRegistration } from "@sairn/hl-react/signing/use-agent-registration";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EstablishConnectionModal } from "@/components/trade/components/establish-connection-modal";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const mocks = vi.hoisted(() => ({ userRole: vi.fn() }));

vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({ env: "Mainnet", clientKey: OWNER, info: { userRole: mocks.userRole } }),
}));
vi.mock("@sairn/hl-react/transport-provider", () => ({
	useHyperliquidTransport: () => ({ env: "Mainnet", info: { userRole: mocks.userRole } }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	readPersistTradingConnection,
	writePersistTradingConnection,
	useAgentRegistration,
	useHyperliquid,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({ useWalletSession: () => ({ walletIntent: "external" }) }));

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;
let wasOnline: boolean;

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
	wasOnline = onlineManager.isOnline();
	onlineManager.setOnline(true);
	Object.defineProperty(navigator, "locks", {
		configurable: true,
		value: {
			request: async (_name: string, _options: LockOptions, run: () => unknown) => run(),
		},
	});
	queryClient = new QueryClient({
		defaultOptions: { mutations: { networkMode: "always" }, queries: { retry: false } },
	});
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createI18nRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	queryClient.clear();
	onlineManager.setOnline(wasOnline);
	window.localStorage.clear();
	window.sessionStorage.clear();
	container.remove();
	Reflect.deleteProperty(navigator, "locks");
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function confirm() {
	const button = Array.from(document.querySelectorAll("button")).find(
		(item) => item.textContent === "Establish Connection",
	);
	if (!button || button.disabled) throw new Error("Expected enabled Establish Connection button");
	button.click();
}

it.each(["query", "browser"] as const)(
	"rejects a click while %s is offline and only requests approval on a new online click",
	async (source) => {
		const oldKey = `0x${"11".repeat(32)}` as const;
		writeAgentToStorage("Mainnet", OWNER, oldKey, privateKeyToAccount(oldKey).address, {
			source: "local-registration",
		});
		let approvedAddress: string | undefined;
		mocks.userRole.mockImplementation(async ({ user }: { user: string }) =>
			user.toLowerCase() === approvedAddress ? { role: "agent", data: { user: OWNER } } : { role: "missing" },
		);
		const keyEntropy = vi.spyOn(webcrypto, "getRandomValues").mockImplementation((bytes) => {
			new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).fill(0x22);
			return bytes;
		});
		const send = vi.fn();
		const approve = vi.fn<AgentApprovalMutateAsync>(async ({ agentAddress }) => {
			send();
			approvedAddress = agentAddress.toLowerCase();
			return { status: "ok", response: { type: "default" } };
		});
		const connected = vi.fn();
		await act(async () =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<HyperliquidAgentApprovalProvider mutateAsync={approve}>
						<EstablishConnectionModal onClose={vi.fn()} onConnected={connected} />
					</HyperliquidAgentApprovalProvider>
				</QueryClientProvider>,
			),
		);
		await act(async () => vi.advanceTimersByTimeAsync(1));
		expect(mocks.userRole).toHaveBeenCalled();

		const browserOnline = vi.spyOn(navigator, "onLine", "get");
		if (source === "query") act(() => onlineManager.setOnline(false));
		else browserOnline.mockReturnValue(false);
		await act(async () => confirm());
		await act(async () => vi.advanceTimersByTimeAsync(1));
		const offlineAlert = document.querySelector('[role="alert"]')?.textContent;
		await act(async () => vi.advanceTimersByTimeAsync(5_000));
		browserOnline.mockReturnValue(true);
		await act(async () => onlineManager.setOnline(true));
		await act(async () => vi.advanceTimersByTimeAsync(1));

		expect(approve.mock.calls.length).toBe(0);
		expect(send).not.toHaveBeenCalled();
		expect(keyEntropy.mock.calls.length).toBe(0);
		expect(connected).not.toHaveBeenCalled();
		expect(offlineAlert).toContain("No wallet signature was requested");

		await act(async () => confirm());
		await act(async () => vi.advanceTimersByTimeAsync(1));
		expect(keyEntropy.mock.calls.length).toBeGreaterThan(0);
		expect(approve.mock.calls.length).toBe(1);
		expect(send).toHaveBeenCalledOnce();
		expect(connected).toHaveBeenCalledOnce();
	},
);

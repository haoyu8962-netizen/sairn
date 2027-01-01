// @vitest-environment jsdom

import type { ExchangeParams } from "@sairn/hl-react";
import { useExchange } from "@sairn/hl-react/hooks/useExchange";
import { ExchangeActionDeadlineError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { AgentRegistrationPreExecutionGuardTimeoutError } from "@sairn/hl-react/signing/agent-registration-session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeLockManager, installFakeLockManager } from "./harness/fake-lock-manager";

const OWNER = "0x1234567890abcdef1234567890abcdef12345678";
const AGENT = "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";
const SESSION_LOCK_NAME = `hyperliquid_agent_registration_session:Mainnet:${OWNER}`;
const SESSION_STORAGE_KEY = `hyperliquid_agent_registration_session_Mainnet_${OWNER}`;
const AGENT_STORAGE_KEY = `hyperliquid_agent_Mainnet_${OWNER}`;
const ACTIVE_OWNER_STORAGE_KEY = "hyperliquid_active_agent_owner";
const SWITCH: ExchangeParams<"updateLeverage"> = { asset: 0, isCross: false, leverage: 20 };
const CANCEL: ExchangeParams<"cancel"> = { cancels: [{ a: 0, o: 1 }] };

const state = vi.hoisted(() => ({
	steps: [] as string[],
	sessionMode: "wallet" as "wallet" | "agent-only",
	agentPublicKey: null as string | null,
	ownerSigner: null as unknown,
	lifecycle: { id: Symbol("leverage-guard-test"), active: true },
	legalCheck: vi.fn(),
	guard: vi.fn(),
	executionGuard: vi.fn(),
	trading: { updateLeverage: vi.fn(), cancel: vi.fn() },
}));

vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		agentPublicKey: state.agentPublicKey,
		info: {},
		subscription: {},
		trading: state.trading,
		user: {},
		userWalletMismatch: false,
	}),
}));
vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => state.ownerSigner,
}));
vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		clientKey: OWNER,
		enforceLegalActions: true,
		env: "Mainnet",
		exchangeLifecycle: state.lifecycle,
		info: { legalCheck: state.legalCheck },
		sessionMode: state.sessionMode,
	}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Mutations {
	updateLeverage: (params: ExchangeParams<"updateLeverage">) => Promise<unknown>;
	cancel: (params: ExchangeParams<"cancel">) => Promise<unknown>;
}

function Probe({ onRender }: { onRender: (mutations: Mutations) => void }) {
	const { mutateAsync: updateLeverage } = useExchange("updateLeverage", {
		executionGuard: state.executionGuard,
		preExecutionGuard: state.guard,
	});
	const { mutateAsync: cancel } = useExchange("cancel");
	useLayoutEffect(() => onRender({ updateLeverage, cancel }));
	return null;
}

type Signer = "owner" | "agent" | "agent-only";

describe.each<Signer>(["owner", "agent", "agent-only"])("updateLeverage guard with the %s signer", (signer) => {
	let container: HTMLDivElement;
	let root: Root;
	let queryClient: QueryClient;
	let restoreLocks: () => void;
	let mutations: Mutations;

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
		localStorage.clear();
		sessionStorage.clear();
		state.steps = [];
		state.sessionMode = signer === "agent-only" ? "agent-only" : "wallet";
		state.ownerSigner = signer === "owner" ? { assertCurrent: () => {} } : null;
		state.agentPublicKey = signer === "owner" ? null : AGENT;
		localStorage.setItem(
			SESSION_STORAGE_KEY,
			JSON.stringify({ version: 1, epoch: "11111111-1111-4111-8111-111111111111", state: "active" }),
		);
		if (signer !== "owner") {
			localStorage.setItem(
				AGENT_STORAGE_KEY,
				JSON.stringify({ privateKey: `0x${"0".repeat(63)}1`, publicKey: AGENT, source: "local-registration" }),
			);
		}
		if (signer === "agent-only") {
			localStorage.setItem(
				ACTIVE_OWNER_STORAGE_KEY,
				JSON.stringify({ env: "Mainnet", address: OWNER, activationEpoch: "33333333-3333-4333-8333-333333333333" }),
			);
		}
		state.legalCheck.mockReset().mockImplementation(async () => {
			state.steps.push("legal");
			return { acceptedTerms: true, userAllowed: true, restrictions: "n" };
		});
		state.guard.mockReset().mockImplementation(async () => {
			state.steps.push("guard");
		});
		state.executionGuard.mockReset().mockImplementation(() => {
			state.steps.push("execution guard");
		});
		state.trading.updateLeverage.mockReset().mockImplementation(async () => {
			state.steps.push("send");
			return { status: "ok", response: { type: "default" } };
		});
		state.trading.cancel
			.mockReset()
			.mockResolvedValue({ status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } });
		restoreLocks = installFakeLockManager(createFakeLockManager());
		queryClient = new QueryClient();
		container = document.createElement("div");
		root = createRoot(container);
		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<Probe
						onRender={(next) => {
							mutations = next;
						}}
					/>
				</QueryClientProvider>,
			),
		);
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		restoreLocks();
		localStorage.clear();
		vi.useRealTimers();
	});

	function track(promise: Promise<unknown>): Promise<unknown> {
		return promise.then(
			() => "sent",
			(error: unknown) => error,
		);
	}

	async function advance(ms: number): Promise<void> {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(ms);
		});
	}

	async function settle(promise: Promise<unknown>): Promise<unknown> {
		const outcome = track(promise);
		await advance(0);
		return outcome;
	}

	it("runs after the queue and the legal check and before the final guard", async () => {
		let release = () => {};
		state.trading.cancel.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					release = () => resolve({ status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } });
				}),
		);
		const first = mutations.cancel(CANCEL);
		const second = track(mutations.updateLeverage(SWITCH));
		await advance(0);
		expect(state.guard).not.toHaveBeenCalled();
		state.steps = [];
		await act(async () => release());
		await first;
		expect(await second).toBe("sent");
		expect(state.steps.filter((step) => step !== "legal")).toEqual(["guard", "execution guard", "send"]);
		expect(state.guard.mock.calls[0]?.[0]).toEqual(SWITCH);
	});

	it("asks the legal status first", async () => {
		expect(await settle(mutations.updateLeverage(SWITCH))).toBe("sent");
		expect(state.steps).toEqual(["execution guard", "legal", "guard", "execution guard", "send"]);
	});

	it("sends nothing when the guard refuses, and the next request goes out", async () => {
		const refusal = new Error("leverage changed");
		state.guard.mockRejectedValueOnce(refusal);
		expect(await settle(mutations.updateLeverage(SWITCH))).toBe(refusal);
		expect(state.trading.updateLeverage).not.toHaveBeenCalled();
		expect(await settle(mutations.cancel(CANCEL))).toBe("sent");
	});

	it("does not hold the signing-session lock while the guard waits", async () => {
		let release = () => {};
		state.guard.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);
		const pending = track(mutations.updateLeverage(SWITCH));
		await advance(0);
		expect(state.guard).toHaveBeenCalledOnce();
		const otherTab = vi.fn();
		await navigator.locks.request(SESSION_LOCK_NAME, otherTab);
		expect(otherTab).toHaveBeenCalledOnce();
		await act(async () => release());
		expect(await pending).toBe("sent");
	});

	it("gives up on a guard that never answers and lets the queue continue", async () => {
		let signal: AbortSignal | undefined;
		state.guard.mockImplementationOnce((_params: unknown, guardSignal: AbortSignal) => {
			signal = guardSignal;
			return new Promise<void>(() => {});
		});
		const pending = track(mutations.updateLeverage(SWITCH));
		const queued = track(mutations.cancel(CANCEL));
		await advance(10_000);
		expect(await pending).toBeInstanceOf(AgentRegistrationPreExecutionGuardTimeoutError);
		expect(signal?.aborted).toBe(true);
		expect(await queued).toBe("sent");
		expect(state.trading.updateLeverage).not.toHaveBeenCalled();
	});

	it("counts the wait for the guard toward the 15-second start limit", async () => {
		state.trading.cancel.mockImplementationOnce(async () => {
			await new Promise((resolve) => setTimeout(resolve, 6_000));
			return { status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } };
		});
		state.guard.mockImplementationOnce(() => new Promise<void>((resolve) => setTimeout(resolve, 9_500)));
		const first = mutations.cancel(CANCEL);
		const pending = track(mutations.updateLeverage(SWITCH));
		await advance(15_000);
		await first;
		expect(state.guard).toHaveBeenCalledOnce();
		expect(await pending).toBeInstanceOf(ExchangeActionDeadlineError);
		await advance(5_000);
		expect(state.trading.updateLeverage).not.toHaveBeenCalled();
		expect(await settle(mutations.cancel(CANCEL))).toBe("sent");
	});

	it("sends nothing when the signing session was replaced while the guard waited", async () => {
		state.guard.mockImplementationOnce(async () => {
			localStorage.setItem(
				SESSION_STORAGE_KEY,
				JSON.stringify({ version: 1, epoch: "22222222-2222-4222-8222-222222222222", state: "active" }),
			);
		});
		expect(await settle(mutations.updateLeverage(SWITCH))).toBeInstanceOf(Error);
		expect(state.trading.updateLeverage).not.toHaveBeenCalled();
	});
});

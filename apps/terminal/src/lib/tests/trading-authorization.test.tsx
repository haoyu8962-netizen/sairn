// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { useTradingGuard } from "@sairn/hl-react/hooks/useTradingGuard";
import { BuilderFeeApprovalInProgressError } from "@sairn/hl-react/internal/exchange/builder-fee-approval-errors";
import {
	assertExchangeSigningDeadline,
	ExchangeActionDeadlineError,
	ExchangeRequestInvalidatedError,
	type ExchangeSigningDeadlineSlot,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { PERSIST_TRADING_CONNECTION_STORAGE_KEY } from "@sairn/hl-react/signing/agent-storage";
import { AgentStatusError, deriveAgentRequirements } from "@sairn/hl-react/signing/use-agent-status";
import { useTradingAuthorization } from "@sairn/hl-react/signing/use-trading-authorization";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isExchangeRequestNotSentError } from "@/lib/errors/action-error";
import { formatTransferError } from "@/lib/errors/format";
import { getNumberFormatters } from "@/lib/format";

const AGENT = "0x3333333333333333333333333333333333333333" as const;
const BUILDER = "0x2222222222222222222222222222222222222222" as const;

const testState = vi.hoisted(() => ({
	agentAddress: null as `0x${string}` | null,
	approveBuilderFee: vi.fn(),
	builderError: null as Error | null,
	builderStatus: "idle" as "idle" | "approving_fee" | "error",
	registerAgent: vi.fn(),
	refetch: vi.fn(),
	refetchAgent: vi.fn(),
}));

vi.mock("@sairn/hl-react/signing/use-agent-status", async (importOriginal) => {
	const original = await importOriginal<typeof import("@sairn/hl-react/signing/use-agent-status")>();
	return {
		...original,
		useAgentStatus: () => ({
			agentAddress: testState.agentAddress,
			refetch: testState.refetch,
			refetchAgent: testState.refetchAgent,
		}),
	};
});

vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		clientKey: "0x1111111111111111111111111111111111111111",
		env: "Mainnet",
		sessionMode: "wallet",
	}),
}));

vi.mock("@sairn/hl-react/signing/use-agent-registration", () => ({
	useAgentRegistration: () => ({
		error: null,
		register: testState.registerAgent,
		status: "idle",
	}),
}));

vi.mock("@sairn/hl-react/signing/use-builder-fee-approval", () => ({
	useBuilderFeeApproval: () => ({
		approve: testState.approveBuilderFee,
		error: testState.builderError,
		status: testState.builderStatus,
	}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let hookValue: ReturnType<typeof useTradingAuthorization> | null = null;

function Probe({ requiresBuilderFee = true }: { requiresBuilderFee?: boolean }) {
	hookValue = useTradingAuthorization({ requiresBuilderFee });
	return null;
}

let guardValue: ReturnType<typeof useTradingGuard> | null = null;

function GuardProbe() {
	guardValue = useTradingGuard();
	return null;
}

function requirements(needsBuilderFee: boolean, needsAgent: boolean) {
	return {
		isAgentReady: !needsAgent,
		isBuilderFeeReady: !needsBuilderFee,
		isReady: !needsBuilderFee && !needsAgent,
		needsAgent,
		needsBuilderFee,
		signaturesRequired: Number(needsBuilderFee) + Number(needsAgent),
	};
}

describe("trading authorization contracts", () => {
	let container: HTMLDivElement;
	let root: Root;
	let queryClient: QueryClient;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		queryClient = new QueryClient({
			defaultOptions: {
				mutations: { retry: false },
				queries: { retry: false },
			},
		});
		hookValue = null;
		testState.agentAddress = null;
		testState.approveBuilderFee.mockReset();
		testState.approveBuilderFee.mockResolvedValue(undefined);
		testState.builderError = null;
		testState.builderStatus = "idle";
		testState.registerAgent.mockReset();
		testState.registerAgent.mockResolvedValue(AGENT);
		testState.refetch.mockReset();
		testState.refetchAgent.mockReset();
		localStorage.removeItem(PERSIST_TRADING_CONNECTION_STORAGE_KEY);
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
		vi.clearAllMocks();
	});

	function renderHook(requiresBuilderFee = true) {
		act(() => {
			root.render(
				createElement(QueryClientProvider, { client: queryClient }, createElement(Probe, { requiresBuilderFee })),
			);
		});
		if (!hookValue) throw new Error("Missing trading authorization hook value");
		return hookValue;
	}

	it("derives Agent and builder readiness independently", () => {
		const owner = "0x1111111111111111111111111111111111111111" as const;
		const localAgent = { privateKey: "0x01" as const, publicKey: AGENT, source: "local-registration" as const };
		const approvedKey = { agentAddress: AGENT, role: { role: "agent" as const, data: { user: owner } } };

		expect(
			deriveAgentRequirements(
				0,
				{ owner, localAgent, keyRole: approvedKey, extraAgents: undefined },
				{ b: BUILDER, f: 10 },
			),
		).toMatchObject({
			isAgentReady: true,
			isBuilderFeeReady: false,
			isReady: false,
			needsAgent: false,
			needsBuilderFee: true,
		});
		expect(
			deriveAgentRequirements(
				10,
				{ owner, localAgent, keyRole: undefined, extraAgents: undefined },
				{ b: BUILDER, f: 10 },
			),
		).toMatchObject({
			isAgentReady: false,
			isBuilderFeeReady: true,
			isReady: false,
			needsAgent: false,
			needsBuilderFee: false,
		});
		expect(
			deriveAgentRequirements(
				10,
				{ owner, localAgent: null, keyRole: approvedKey, extraAgents: undefined },
				{ b: BUILDER, f: 10 },
				Date.now(),
				AGENT,
			),
		).toMatchObject({
			isAgentReady: true,
			isBuilderFeeReady: true,
			isReady: true,
			needsAgent: false,
			needsBuilderFee: false,
		});
	});

	it("authorizes the Agent before requesting the independent builder fee", async () => {
		testState.refetch
			.mockResolvedValueOnce(requirements(true, true))
			.mockResolvedValueOnce(requirements(true, false))
			.mockResolvedValueOnce(requirements(false, false));
		const hook = renderHook();

		await act(async () => {
			await expect(hook.authorize()).resolves.toBe(AGENT);
		});

		expect(testState.approveBuilderFee).toHaveBeenCalledOnce();
		expect(testState.registerAgent).toHaveBeenCalledExactlyOnceWith({
			persistConnection: false,
			deadline: expect.objectContaining({ current: expect.any(Object) }),
		});
		expect(testState.registerAgent.mock.invocationCallOrder[0]).toBeLessThan(
			testState.approveBuilderFee.mock.invocationCallOrder[0] ?? 0,
		);
		expect(testState.refetch).toHaveBeenCalledTimes(3);
		expect(testState.refetch).toHaveBeenNthCalledWith(1);
		expect(testState.refetch).toHaveBeenNthCalledWith(2, AGENT);
		expect(testState.refetch).toHaveBeenNthCalledWith(3, AGENT);
	});

	it("skips builder approval when only Agent registration is required", async () => {
		localStorage.setItem(PERSIST_TRADING_CONNECTION_STORAGE_KEY, "true");
		testState.refetch
			.mockResolvedValueOnce(requirements(false, true))
			.mockResolvedValueOnce(requirements(false, false))
			.mockResolvedValueOnce(requirements(false, false));
		const hook = renderHook();

		await act(async () => {
			await expect(hook.authorize()).resolves.toBe(AGENT);
		});

		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
		expect(testState.registerAgent).toHaveBeenCalledExactlyOnceWith({
			persistConnection: true,
			deadline: expect.objectContaining({ current: expect.any(Object) }),
		});
	});

	it("does not request builder approval for an Agent-only trading action", async () => {
		testState.agentAddress = AGENT;
		testState.builderError = new Error("Stale builder approval error");
		testState.builderStatus = "error";
		testState.refetch.mockRejectedValue(new Error("Builder fee status unavailable"));
		testState.refetchAgent.mockResolvedValue(requirements(true, false));
		const hook = renderHook(false);
		expect(hook.status).toBe("idle");
		expect(hook.error).toBeNull();

		await act(async () => {
			await expect(hook.authorize()).resolves.toBe(AGENT);
		});

		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
		expect(testState.registerAgent).not.toHaveBeenCalled();
		expect(testState.refetch).not.toHaveBeenCalled();
		expect(testState.refetchAgent).toHaveBeenCalledTimes(2);
	});

	it("fails closed when the final server state is not fully authorized", async () => {
		testState.refetch.mockResolvedValue(requirements(false, true));
		const hook = renderHook();

		await act(async () => {
			await expect(hook.authorize()).rejects.toThrow("Trading authorization could not be confirmed");
		});
	});

	it("reports a builder fee dropped by the scheduler after the Agent approval as an incomplete authorization", async () => {
		testState.refetch.mockResolvedValueOnce(requirements(true, true)).mockResolvedValue(requirements(true, false));
		const dropped = new ExchangeRequestInvalidatedError("before-start");
		testState.approveBuilderFee.mockRejectedValue(dropped);
		const hook = renderHook();

		let failure: unknown;
		await act(async () => {
			failure = await hook.authorize().then(
				() => undefined,
				(error: unknown) => error,
			);
		});

		expect(testState.registerAgent).toHaveBeenCalledOnce();
		expect(failure).toMatchObject({ name: "TradingAuthorizationIncompleteError" });
		expect((failure as Error).cause).toBe(dropped);
		expect(isExchangeRequestNotSentError(failure)).toBe(false);
		expect(formatTransferError(failure as Error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(
			"Failed to enable trading",
		);
	});

	it("reports an incomplete authorization when another builder fee approval is pending after Agent approval", async () => {
		testState.refetch.mockResolvedValueOnce(requirements(true, true)).mockResolvedValue(requirements(true, false));
		const pending = new BuilderFeeApprovalInProgressError();
		testState.approveBuilderFee.mockRejectedValue(pending);
		const hook = renderHook();
		await act(async () => {
			await expect(hook.authorize()).rejects.toMatchObject({
				name: "TradingAuthorizationIncompleteError",
				cause: pending,
			});
		});
		expect(testState.registerAgent).toHaveBeenCalledOnce();
	});

	it("keeps a builder fee dropped by the scheduler as not sent when no Agent was approved", async () => {
		testState.refetch.mockResolvedValue(requirements(true, false));
		const dropped = new ExchangeRequestInvalidatedError("before-start");
		testState.approveBuilderFee.mockRejectedValue(dropped);
		const hook = renderHook();

		let failure: unknown;
		await act(async () => {
			failure = await hook.authorize().then(
				() => undefined,
				(error: unknown) => error,
			);
		});

		expect(testState.registerAgent).not.toHaveBeenCalled();
		expect(failure).toBe(dropped);
		expect(isExchangeRequestNotSentError(failure)).toBe(true);
	});

	describe("one deadline from the explicit authorization", () => {
		const signBuilderFee = vi.fn();
		const signAgent = vi.fn();

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
			signBuilderFee.mockReset();
			signAgent.mockReset();
			queryClient.mount();
			testState.approveBuilderFee.mockImplementation(async (deadline?: ExchangeSigningDeadlineSlot) => {
				if (!deadline) throw new Error("The authorization deadline was not passed");
				assertExchangeSigningDeadline(deadline);
				signBuilderFee();
			});
			testState.registerAgent.mockImplementation(async (options?: { deadline?: ExchangeSigningDeadlineSlot }) => {
				if (!options?.deadline) throw new Error("The authorization deadline was not passed");
				assertExchangeSigningDeadline(options.deadline);
				signAgent();
				return AGENT;
			});
		});

		afterEach(() => {
			onlineManager.setOnline(true);
			queryClient.unmount();
			vi.useRealTimers();
		});

		function slowFirstStatus(
			first: ReturnType<typeof requirements>,
			then: ReturnType<typeof requirements>,
			ms: number,
		) {
			testState.refetch
				.mockImplementationOnce(() =>
					queryClient.fetchQuery({
						queryKey: ["authorization-status"],
						queryFn: async () => {
							await new Promise((resolve) => setTimeout(resolve, ms));
							return first;
						},
					}),
				)
				.mockResolvedValue(then);
		}

		async function authorizeAndAdvance(ms: number) {
			const hook = renderHook();
			let failure: unknown;
			await act(async () => {
				hook.authorize().catch((error: unknown) => {
					failure = error;
				});
				await vi.advanceTimersByTimeAsync(ms);
			});
			return failure;
		}

		function disconnectOnAgentApproval() {
			testState.registerAgent.mockImplementationOnce(async () => {
				signAgent();
				onlineManager.setOnline(false);
				return AGENT;
			});
		}

		it("rejects an offline authorization before the Agent status check and only signs after a new online click", async () => {
			testState.refetch.mockImplementation(() =>
				queryClient.fetchQuery({
					queryKey: ["authorization-status"],
					queryFn: async () => requirements(false, signAgent.mock.calls.length === 0),
				}),
			);
			const hook = renderHook();
			onlineManager.setOnline(false);
			let offlineFailure: unknown;
			await act(async () => {
				hook.authorize().catch((error: unknown) => {
					offlineFailure = error;
				});
				await vi.advanceTimersByTimeAsync(0);
			});
			const failureBeforeReconnect = offlineFailure;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(5_000);
				onlineManager.setOnline(true);
				await vi.advanceTimersByTimeAsync(0);
			});
			expect(signAgent).not.toHaveBeenCalled();
			expect(signBuilderFee).not.toHaveBeenCalled();
			expect(failureBeforeReconnect).toMatchObject({ name: "AgentStatusError", reason: "network" });
			expect(testState.refetch).not.toHaveBeenCalled();

			await act(async () => {
				await expect(hook.authorize()).resolves.toBe(AGENT);
			});
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).not.toHaveBeenCalled();
		});

		it("captures the offline click even if the mutation starts after reconnection", async () => {
			testState.refetch.mockResolvedValueOnce(requirements(false, true)).mockResolvedValue(requirements(false, false));
			const hook = renderHook();
			await act(async () => {
				onlineManager.setOnline(false);
				const attempt = hook.authorize();
				onlineManager.setOnline(true);
				await expect(attempt).rejects.toMatchObject({ name: "AgentStatusError", reason: "network" });
			});
			expect(testState.refetch).not.toHaveBeenCalled();
			expect(signAgent).not.toHaveBeenCalled();
		});

		it("does not approve the builder fee when an online status check takes 120 seconds", async () => {
			slowFirstStatus(requirements(true, false), requirements(false, false), 120_000);
			const failure = await authorizeAndAdvance(120_000);
			expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
			expect(signBuilderFee).not.toHaveBeenCalled();
		});

		it("does not approve the Agent when an online status check takes 120 seconds", async () => {
			slowFirstStatus(requirements(false, true), requirements(false, false), 120_000);
			const failure = await authorizeAndAdvance(120_000);
			expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
			expect(signAgent).not.toHaveBeenCalled();
		});

		it("still asks for the builder fee after an Agent approval that took 20 seconds in the wallet", async () => {
			testState.refetch
				.mockResolvedValueOnce(requirements(true, true))
				.mockResolvedValueOnce(requirements(true, false))
				.mockResolvedValue(requirements(false, false));
			testState.registerAgent.mockImplementation(async (options?: { deadline?: ExchangeSigningDeadlineSlot }) => {
				if (!options?.deadline) throw new Error("The authorization deadline was not passed");
				assertExchangeSigningDeadline(options.deadline);
				signAgent();
				await new Promise((resolve) => setTimeout(resolve, 20_000));
				return AGENT;
			});
			const hook = renderHook();
			let outcome: unknown;
			await act(async () => {
				hook.authorize().then(
					(value) => {
						outcome = value;
					},
					(error: unknown) => {
						outcome = error;
					},
				);
				await vi.advanceTimersByTimeAsync(20_000);
			});

			expect(outcome).toBe(AGENT);
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).toHaveBeenCalledOnce();
		});

		it("holds the builder fee to the time since the Agent approval, not to a new limit of its own", async () => {
			testState.refetch.mockResolvedValueOnce(requirements(true, true)).mockImplementationOnce(async () => {
				await new Promise((resolve) => setTimeout(resolve, 16_000));
				return requirements(true, false);
			});
			const hook = renderHook();
			let failure: unknown;
			await act(async () => {
				hook.authorize().catch((error: unknown) => {
					failure = error;
				});
				await vi.advanceTimersByTimeAsync(16_000);
			});

			expect(failure).toMatchObject({ name: "TradingAuthorizationIncompleteError" });
			expect((failure as Error).cause).toBeInstanceOf(ExchangeActionDeadlineError);
			expect(formatTransferError(failure as Error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(
				"Failed to enable trading",
			);
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).not.toHaveBeenCalled();
		});

		it("requires a new Enable after the Agent returns offline with a builder fee approval still due", async () => {
			testState.refetch.mockImplementation(() =>
				queryClient.fetchQuery({
					queryKey: ["authorization-status"],
					queryFn: async () => requirements(signBuilderFee.mock.calls.length === 0, signAgent.mock.calls.length === 0),
				}),
			);
			disconnectOnAgentApproval();
			const hook = renderHook();
			let failure: unknown;
			await act(async () => {
				hook.authorize().catch((error: unknown) => {
					failure = error;
				});
				await vi.advanceTimersByTimeAsync(0);
			});
			const failureBeforeReconnect = failure;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(5_000);
				onlineManager.setOnline(true);
				await vi.advanceTimersByTimeAsync(0);
			});

			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).not.toHaveBeenCalled();
			expect(testState.refetch).toHaveBeenCalledOnce();
			expect(failureBeforeReconnect).toMatchObject({
				name: "TradingAuthorizationIncompleteError",
				cause: { name: "AgentStatusError", reason: "network" },
			});
			expect(isExchangeRequestNotSentError(failureBeforeReconnect)).toBe(false);
			expect(
				formatTransferError(failureBeforeReconnect as Error, (descriptor) => i18n._(descriptor), getNumberFormatters()),
			).toBe("Failed to enable trading");

			await act(async () => {
				await hook.authorize();
			});
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).toHaveBeenCalledOnce();
		});

		it("reports a fee approval first found on reconnection as incomplete when its step started offline", async () => {
			disconnectOnAgentApproval();
			testState.refetch.mockResolvedValueOnce(requirements(false, true)).mockImplementation(() =>
				queryClient.fetchQuery({
					queryKey: ["authorization-status"],
					queryFn: async () => requirements(true, false),
				}),
			);
			const offline = new AgentStatusError("network");
			testState.approveBuilderFee.mockImplementation(async (deadline: ExchangeSigningDeadlineSlot) => {
				if (deadline.startedOffline) throw offline;
				signBuilderFee();
			});
			const hook = renderHook();
			await act(async () => {
				const outcome = hook.authorize().catch((error: unknown) => error);
				await vi.advanceTimersByTimeAsync(5_000);
				onlineManager.setOnline(true);
				expect(await outcome).toMatchObject({ name: "TradingAuthorizationIncompleteError", cause: offline });
			});
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).not.toHaveBeenCalled();
		});

		it.each([true, false])(
			"can confirm the Agent after reconnecting when no fee signature is due (requiresBuilderFee=%s)",
			async (requiresBuilderFee) => {
				disconnectOnAgentApproval();
				const refetch = requiresBuilderFee ? testState.refetch : testState.refetchAgent;
				refetch.mockImplementation(() =>
					queryClient.fetchQuery({
						queryKey: ["authorization-status"],
						queryFn: async () => requirements(!requiresBuilderFee, signAgent.mock.calls.length === 0),
					}),
				);
				const hook = renderHook(requiresBuilderFee);
				await act(async () => {
					const outcome = hook.authorize().catch((error: unknown) => error);
					await vi.advanceTimersByTimeAsync(5_000);
					onlineManager.setOnline(true);
					expect(await outcome).toBe(AGENT);
				});
				expect(signAgent).toHaveBeenCalledOnce();
				expect(testState.approveBuilderFee).not.toHaveBeenCalled();
			},
		);

		it("still says that nothing was signed when the builder fee alone was refused as too late", async () => {
			slowFirstStatus(requirements(true, false), requirements(false, false), 120_000);
			const failure = await authorizeAndAdvance(120_000);
			expect(formatTransferError(failure as Error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(
				"The checks before this request took too long. Nothing was signed or sent. Try again.",
			);
		});

		it("approves both when the checks return within the limit", async () => {
			slowFirstStatus(requirements(true, true), requirements(true, false), 2_000);
			testState.refetch.mockResolvedValueOnce(requirements(true, false)).mockResolvedValue(requirements(false, false));
			const failure = await authorizeAndAdvance(2_000);
			expect(failure).toBeUndefined();
			expect(signAgent).toHaveBeenCalledOnce();
			expect(signBuilderFee).toHaveBeenCalledOnce();
		});
	});

	it("keeps the Enable control busy while the authorization checks wait and releases it afterwards", async () => {
		let answer = (_value: ReturnType<typeof requirements>) => {};
		testState.refetch
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answer = resolve;
					}),
			)
			.mockResolvedValue(requirements(false, false));
		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(GuardProbe)));
		});
		const action = vi.fn();
		act(() => guardValue?.guardAction(action));
		await act(async () => {
			await vi.waitFor(() => expect(guardValue?.isEnabling).toBe(true));
		});
		expect(testState.refetch).toHaveBeenCalledOnce();

		await act(async () => {
			answer(requirements(false, false));
			await vi.waitFor(() => expect(guardValue?.isEnabling).toBe(false));
		});
		expect(action).toHaveBeenCalledOnce();
	});
});

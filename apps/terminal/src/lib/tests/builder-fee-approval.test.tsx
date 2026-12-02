// @vitest-environment jsdom

import {
	ExchangeActionDeadlineError,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { useBuilderFeeApproval } from "@sairn/hl-react/signing/use-builder-fee-approval";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "0x1111111111111111111111111111111111111111";
const BUILDER = "0x2222222222222222222222222222222222222222";

const testState = vi.hoisted(() => ({
	clientKey: "0x1111111111111111111111111111111111111111",
	exchangeSession: { active: true },
	info: { maxBuilderFee: vi.fn() },
	approveBuilderFee: vi.fn(),
	refetchBuilderFee: vi.fn(),
}));

vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		builderConfig: { b: BUILDER, f: 10 },
		clientKey: testState.clientKey,
		env: "Mainnet",
		exchangeSession: testState.exchangeSession,
		info: testState.info,
	}),
}));

vi.mock("@sairn/hl-react/hooks/useExchange", () => ({
	useExchange: () => ({ mutateAsync: testState.approveBuilderFee }),
}));

vi.mock("../../../../../packages/hl-react/src/signing/use-trading-status", () => ({
	useTradingStatus: () => ({ refetchBuilderFee: testState.refetchBuilderFee }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let hookValue: ReturnType<typeof useBuilderFeeApproval> | null = null;

function Probe() {
	hookValue = useBuilderFeeApproval();
	return null;
}

function requirements(needsBuilderFee: boolean) {
	return {
		isSignerReady: false,
		isBuilderFeeReady: !needsBuilderFee,
		isReady: false,
		needsAgent: true,
		needsBuilderFee,
		signaturesRequired: needsBuilderFee ? 2 : 1,
	};
}

describe("useBuilderFeeApproval", () => {
	let container: HTMLDivElement;
	let root: Root;
	let queryClient: QueryClient;

	beforeEach(() => {
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: async (name: string, _options: LockOptions, callback: LockGrantedCallback) =>
					callback({ name, mode: "exclusive" }),
			},
		});
		testState.info.maxBuilderFee.mockResolvedValue(0);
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
		testState.clientKey = OWNER;
		testState.approveBuilderFee.mockReset();
		testState.approveBuilderFee.mockResolvedValue(undefined);
		testState.refetchBuilderFee.mockReset();
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, "locks");
		onlineManager.setOnline(true);
		vi.useRealTimers();
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
		vi.clearAllMocks();
	});

	function renderHook() {
		act(() => {
			root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
		});
		if (!hookValue) throw new Error("Missing builder fee approval hook value");
		return hookValue;
	}

	it("submits the configured fee and confirms it from the info endpoint", async () => {
		testState.refetchBuilderFee.mockResolvedValueOnce(requirements(true)).mockResolvedValueOnce(requirements(false));
		const hook = renderHook();

		await act(async () => {
			await hook.approve();
		});

		expect(testState.info.maxBuilderFee).toHaveBeenCalledWith(
			{ user: OWNER, builder: BUILDER },
			expect.any(AbortSignal),
		);
		expect(testState.approveBuilderFee).toHaveBeenCalledWith({
			builder: BUILDER,
			maxFeeRate: "0.01%",
		});
		expect(testState.refetchBuilderFee).toHaveBeenCalledTimes(2);
	});

	it("does not request a wallet signature when the configured fee is already approved", async () => {
		testState.refetchBuilderFee.mockResolvedValue(requirements(false));
		const hook = renderHook();

		await act(async () => {
			await hook.approve();
		});

		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
		expect(testState.refetchBuilderFee).toHaveBeenCalledOnce();
		expect(testState.info.maxBuilderFee).not.toHaveBeenCalled();
	});

	it("rejects a confirmation for the previous wallet when the final query settles", async () => {
		let finish!: (value: ReturnType<typeof requirements>) => void;
		testState.refetchBuilderFee.mockResolvedValueOnce(requirements(true)).mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		const hook = renderHook();
		let pending!: Promise<void>;
		await act(async () => {
			pending = hook.approve();
			await vi.waitFor(() => expect(testState.refetchBuilderFee).toHaveBeenCalledTimes(2));
		});
		testState.clientKey = "0x3333333333333333333333333333333333333333";
		renderHook();
		await act(async () => {
			finish(requirements(false));
			await expect(pending).rejects.toThrow("Wallet changed during builder fee approval");
		});
		expect(testState.approveBuilderFee).toHaveBeenCalledOnce();
	});

	it("fails closed when the approval cannot be confirmed", async () => {
		testState.refetchBuilderFee.mockResolvedValue(requirements(true));
		const hook = renderHook();

		await act(async () => {
			await expect(hook.approve()).rejects.toThrow("Builder fee approval could not be confirmed");
		});

		expect(testState.approveBuilderFee).toHaveBeenCalledOnce();
		expect(testState.refetchBuilderFee).toHaveBeenCalledTimes(2);
	});

	it.each(["always", "online"] as const)(
		"rejects a direct offline fee approval immediately with host mutation networkMode %s",
		async (networkMode) => {
			vi.useFakeTimers();
			queryClient.setDefaultOptions({ mutations: { retry: false, networkMode }, queries: { retry: false } });
			testState.refetchBuilderFee.mockImplementation(() =>
				queryClient.fetchQuery({
					queryKey: ["builder-fee-status"],
					queryFn: async () => requirements(testState.approveBuilderFee.mock.calls.length === 0),
				}),
			);
			const hook = renderHook();
			onlineManager.setOnline(false);
			let failure: unknown;
			await act(async () => {
				hook.approve().catch((error: unknown) => {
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
			expect(testState.approveBuilderFee.mock.calls.length).toBe(0);
			expect(failureBeforeReconnect).toMatchObject({ name: "AgentStatusError", reason: "network" });
			expect(testState.refetchBuilderFee).not.toHaveBeenCalled();

			await act(async () => hook.approve());
			expect(testState.approveBuilderFee).toHaveBeenCalledOnce();
		},
	);

	it("remembers a direct offline fee approval when the connection returns before the mutation starts", async () => {
		testState.refetchBuilderFee.mockResolvedValueOnce(requirements(true)).mockResolvedValueOnce(requirements(false));
		const hook = renderHook();
		await act(async () => {
			onlineManager.setOnline(false);
			const approval = hook.approve();
			onlineManager.setOnline(true);
			await expect(approval).rejects.toMatchObject({ name: "AgentStatusError", reason: "network" });
		});
		expect(testState.refetchBuilderFee).not.toHaveBeenCalled();
		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
	});

	it("does not sign when the fee status query pauses after an online click and answers 120 seconds later", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
		queryClient.setDefaultOptions({ mutations: { retry: false, networkMode: "always" }, queries: { retry: false } });
		testState.refetchBuilderFee.mockImplementation(() =>
			queryClient.fetchQuery({
				queryKey: ["builder-fee-status"],
				queryFn: async () => requirements(true),
				networkMode: "online",
				staleTime: 0,
			}),
		);
		const hook = renderHook();

		let failure: unknown;
		await act(async () => {
			hook.approve().catch((error: unknown) => {
				failure = error;
			});
			onlineManager.setOnline(false);
			await vi.advanceTimersByTimeAsync(120_000);
		});
		expect(failure).toBeUndefined();

		await act(async () => {
			onlineManager.setOnline(true);
			await vi.advanceTimersByTimeAsync(0);
		});
		expect(failure).toBeInstanceOf(ExchangeActionDeadlineError);
		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
	});

	it("checks the deadline of the authorization that started it instead of starting its own", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
		testState.refetchBuilderFee.mockResolvedValue(requirements(true));
		const hook = renderHook();
		const deadline = startExchangeActionDeadline();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(16_000);
		});

		await act(async () => {
			await expect(hook.approve(deadline)).rejects.toBeInstanceOf(ExchangeActionDeadlineError);
		});
		expect(testState.approveBuilderFee).not.toHaveBeenCalled();
	});

	it("still approves a fee whose status arrives within the limit", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
		testState.refetchBuilderFee
			.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(requirements(true)), 14_000)))
			.mockResolvedValueOnce(requirements(false));
		const hook = renderHook();

		let done: Promise<void> | undefined;
		await act(async () => {
			done = hook.approve();
			await vi.advanceTimersByTimeAsync(14_000);
		});
		await act(async () => {
			await done;
		});
		expect(testState.approveBuilderFee).toHaveBeenCalledOnce();
	});
});

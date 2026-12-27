// @vitest-environment jsdom

import type { UserRoleResponse } from "@nktkas/hyperliquid";
import { onlineManager, QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "0x1111111111111111111111111111111111111111";
const AGENT = "0x2222222222222222222222222222222222222222";
const BUILDER = "0x3333333333333333333333333333333333333333";

const testState = vi.hoisted(() => ({
	userRole: vi.fn(),
	maxBuilderFee: vi.fn(),
	builderConfig: undefined as { b: `0x${string}`; f: number } | undefined,
	localAgent: {
		privateKey: `0x${"ab".repeat(32)}`,
		publicKey: "0x2222222222222222222222222222222222222222",
		source: "local-registration" as const,
	} as { privateKey: `0x${string}`; publicKey: `0x${string}`; source: "local-registration" } | null,
}));

const transport = vi.hoisted(() => ({
	env: "Mainnet" as const,
	isTestnet: false,
	info: {
		userRole: (...args: unknown[]) => testState.userRole(...args),
		maxBuilderFee: (...args: unknown[]) => testState.maxBuilderFee(...args),
	},
	subscription: {},
}));

vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		env: transport.env,
		builderConfig: testState.builderConfig,
		clientKey: OWNER,
		info: transport.info,
	}),
}));

vi.mock("@sairn/hl-react/transport-provider", () => ({
	useHyperliquidTransport: () => transport,
}));

vi.mock("@sairn/hl-react/signing/agent-storage", () => ({
	readAgentFromStorage: () => testState.localAgent,
	useAgentWalletStorage: () => testState.localAgent,
	useInvalidAgentStorageRecord: () => false,
}));

import { infoKey } from "@sairn/hl-react/query/info";
import { useAgentStatus } from "@sairn/hl-react/signing/use-agent-status";

const KEY = infoKey("userRole", { user: AGENT }, "Mainnet");

function agentRole(user: string): UserRoleResponse {
	return { role: "agent", data: { user: user as `0x${string}` } };
}

function deferred<T>() {
	let resolve = (_value: T) => {};
	let reject = (_error: unknown) => {};
	const promise = new Promise<T>((promiseResolve, promiseReject) => {
		resolve = promiseResolve;
		reject = promiseReject;
	});
	return { promise, resolve, reject };
}

let observedStatus: ReturnType<typeof useAgentStatus> | undefined;
let probeClient: QueryClient | undefined;
let probeFeeKey: QueryKey | undefined;

interface ProbeRender {
	agent?: string;
	fee?: string;
	status: ReturnType<typeof useAgentStatus>;
}

const renders: ProbeRender[] = [];

function describeQuery(key: QueryKey | undefined): string | undefined {
	const state = key ? probeClient?.getQueryState(key) : undefined;
	return state ? `${state.status}/${state.fetchStatus}` : undefined;
}

function Probe() {
	const status = useAgentStatus();
	observedStatus = status;
	renders.push({ agent: describeQuery(KEY), fee: describeQuery(probeFeeKey), status });
	return createElement("output", { "data-status": status.agentVerificationStatus });
}

describe("useAgentStatus with the real query cache", () => {
	let container: HTMLDivElement;
	let root: ReturnType<typeof createRoot>;
	let queryClient: QueryClient;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		testState.userRole.mockReset();
		testState.maxBuilderFee.mockReset();
		testState.builderConfig = undefined;
		testState.localAgent = {
			privateKey: `0x${"ab".repeat(32)}`,
			publicKey: AGENT,
			source: "local-registration",
		};
		observedStatus = undefined;
		probeClient = queryClient;
		probeFeeKey = undefined;
		renders.length = 0;
	});

	afterEach(() => {
		act(() => root.unmount());
		queryClient.clear();
		container.remove();
	});

	function renderProbe(client = queryClient) {
		act(() => root.render(createElement(QueryClientProvider, { client }, createElement(Probe))));
		return container.querySelector("output");
	}

	async function waitForStatus(status: string) {
		await vi.waitFor(() => expect(container.querySelector("output")?.getAttribute("data-status")).toBe(status));
	}

	async function waitForRender(from: number, match: (entry: ProbeRender) => boolean): Promise<ProbeRender> {
		let found: ProbeRender | undefined;
		await vi.waitFor(async () => {
			await act(async () => {
				await new Promise((resolve) => setTimeout(resolve, 0));
			});
			renderProbe();
			found = renders.slice(from).find(match);
			expect(found).toBeDefined();
		});
		if (!found) throw new Error("No matching render");
		return found;
	}

	it("keeps the builder fee loading only for its first check, through refreshes, failures and pauses", async () => {
		testState.builderConfig = { b: BUILDER, f: 10 };
		testState.userRole.mockResolvedValue(agentRole(OWNER));
		testState.maxBuilderFee.mockResolvedValue(0);
		probeFeeKey = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, "Mainnet");
		const feeKey = probeFeeKey;
		renderProbe();
		const first = await waitForRender(0, (entry) => entry.fee?.startsWith("pending/") === true);
		expect(first.status.isBuilderFeeLoading).toBe(true);
		const settled = await waitForRender(0, (entry) => entry.fee === "success/idle" && entry.agent === "success/idle");
		expect(settled.status).toMatchObject({ isBuilderFeeLoading: false, needsBuilderFee: true, isReady: false });

		const refresh = deferred<number>();
		testState.maxBuilderFee.mockReturnValueOnce(refresh.promise);
		let mark = renders.length;
		const refreshDone = queryClient.invalidateQueries({ queryKey: feeKey });
		const refreshing = await waitForRender(mark, (entry) => entry.fee === "success/fetching");
		expect(refreshing.status).toMatchObject({ isBuilderFeeLoading: false, isLoading: false, needsBuilderFee: true });

		mark = renders.length;
		await act(async () => {
			refresh.reject(new Error("Fee unavailable"));
			await refreshDone;
		});
		const failed = await waitForRender(mark, (entry) => entry.fee === "error/idle");
		expect(queryClient.getQueryData(feeKey)).toBe(0);
		expect(failed.status).toMatchObject({ isBuilderFeeLoading: false, isLoading: false, needsBuilderFee: true });

		try {
			onlineManager.setOnline(false);
			mark = renders.length;
			await queryClient.invalidateQueries();
			const paused = await waitForRender(
				mark,
				(entry) => entry.fee?.endsWith("/paused") === true && entry.agent?.endsWith("/paused") === true,
			);
			expect(paused.status).toMatchObject({
				isAgentLoading: false,
				isBuilderFeeLoading: false,
				isLoading: false,
				needsBuilderFee: true,
				isAgentReady: true,
			});
		} finally {
			onlineManager.setOnline(true);
		}
		mark = renders.length;
		const resumed = await waitForRender(
			mark,
			(entry) => entry.fee === "success/idle" && entry.agent === "success/idle",
		);
		expect(resumed.status).toMatchObject({ isBuilderFeeLoading: false, needsBuilderFee: true });
	});

	it("settles a failed first builder fee check without a cached answer instead of keeping it loading", async () => {
		testState.builderConfig = { b: BUILDER, f: 10 };
		testState.userRole.mockResolvedValue(agentRole(OWNER));
		testState.maxBuilderFee.mockRejectedValue(new Error("Fee unavailable"));
		probeFeeKey = infoKey("maxBuilderFee", { user: OWNER, builder: BUILDER }, "Mainnet");
		renderProbe();
		const failed = await waitForRender(0, (entry) => entry.fee === "error/idle" && entry.agent === "success/idle");
		expect(failed.status).toMatchObject({
			isBuilderFeeLoading: false,
			isLoading: false,
			needsBuilderFee: false,
			isBuilderFeeReady: false,
			isReady: false,
		});
	});

	it("settles a failed first Agent check instead of keeping it loading", async () => {
		testState.userRole.mockRejectedValue(new Error("Role unavailable"));
		renderProbe();
		const failed = await waitForRender(0, (entry) => entry.agent === "error/idle");
		expect(failed.status).toMatchObject({
			isAgentLoading: false,
			isLoading: false,
			isAgentReady: false,
			isReady: false,
		});
	});

	it("keeps a cached Agent miss settled while its refresh is paused", async () => {
		testState.userRole.mockResolvedValue({ role: "missing" });
		renderProbe();
		const first = await waitForRender(0, (entry) => entry.agent?.startsWith("pending/") === true);
		expect(first.status.isAgentLoading).toBe(true);
		const missing = await waitForRender(0, (entry) => entry.agent === "success/idle");
		expect(missing.status).toMatchObject({ isAgentLoading: false, needsAgent: true });

		try {
			onlineManager.setOnline(false);
			const mark = renders.length;
			await queryClient.invalidateQueries({ queryKey: KEY });
			const paused = await waitForRender(mark, (entry) => entry.agent === "success/paused");
			expect(paused.status).toMatchObject({ isAgentLoading: false, isLoading: false, needsAgent: true });
		} finally {
			onlineManager.setOnline(true);
		}
	});

	it("sends a new userRole request for the post-approval check even while the hook's miss is still fresh", async () => {
		testState.userRole.mockResolvedValueOnce({ role: "missing" });
		renderProbe();
		await waitForStatus("missing");
		expect(testState.userRole).toHaveBeenCalledTimes(1);

		testState.userRole.mockResolvedValue(agentRole(OWNER));
		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true, needsAgent: false });
		expect(testState.userRole).toHaveBeenCalledTimes(2);
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		await waitForStatus("ready");
	});

	it("does not reuse an answer that was already in flight when the approval completed", async () => {
		const stale = deferred<UserRoleResponse>();
		testState.userRole.mockReturnValueOnce(stale.promise).mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(1));
		setTimeout(() => stale.resolve({ role: "missing" }), 50);

		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true, needsAgent: false });
		expect(testState.userRole).toHaveBeenCalledTimes(2);
		await waitForStatus("ready");
		await new Promise((resolve) => setTimeout(resolve, 80));
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		expect(container.querySelector("output")?.getAttribute("data-status")).toBe("ready");
	});

	it("hands an overtaken check the newest answer and keeps that answer in the cache", async () => {
		const first = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce({ role: "missing" })
			.mockReturnValueOnce(first.promise)
			.mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await waitForStatus("missing");

		let firstSettled = false;
		const firstCheck = observedStatus?.refetchAgent(AGENT).finally(() => {
			firstSettled = true;
		});
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true, needsAgent: false });
		expect(testState.userRole).toHaveBeenCalledTimes(3);
		expect(firstSettled).toBe(false);
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		await waitForStatus("ready");

		first.resolve({ role: "missing" });
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: true, needsAgent: false });
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		expect(container.querySelector("output")?.getAttribute("data-status")).toBe("ready");
	});

	it("gives an overtaken check the later answer that found the key gone, not its own stale approval", async () => {
		const first = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce(agentRole(OWNER))
			.mockReturnValueOnce(first.promise)
			.mockResolvedValue({ role: "missing" });
		renderProbe();
		await waitForStatus("ready");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: false, needsAgent: true });
		await waitForStatus("missing");

		first.resolve(agentRole(OWNER));
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: false, needsAgent: true });
		expect(queryClient.getQueryData(KEY)).toEqual({ role: "missing" });
		expect(container.querySelector("output")?.getAttribute("data-status")).toBe("missing");
	});

	it("gives an overtaken check whose own request failed the newest answer", async () => {
		const first = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce({ role: "missing" })
			.mockReturnValueOnce(first.promise)
			.mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await waitForStatus("missing");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true });
		first.reject(Object.assign(new Error("Service unavailable"), { response: { status: 503 } }));
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: true, needsAgent: false });
		await waitForStatus("ready");
	});

	it("fails every waiting check when the newest check fails, and resets the cached approval", async () => {
		const cause = Object.assign(new Error("Service unavailable"), { response: { status: 503 } });
		const first = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce(agentRole(OWNER))
			.mockReturnValueOnce(first.promise)
			.mockRejectedValue(cause);
		renderProbe();
		await waitForStatus("ready");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		await expect(observedStatus?.refetchAgent(AGENT)).rejects.toMatchObject({ name: "AgentStatusError", cause });
		expect(queryClient.getQueryData(KEY)).toBeUndefined();
		await vi.waitFor(() => expect(container.querySelector("output")?.getAttribute("data-status")).not.toBe("ready"));
		first.resolve(agentRole(OWNER));
		await expect(firstCheck).rejects.toMatchObject({ name: "AgentStatusError", cause });
		await waitForStatus("error");
		expect(observedStatus?.isAgentReady).toBe(false);
	});

	it("returns the newest answer to a check that was overtaken while it cancelled the observer fetch", async () => {
		const own = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce(agentRole(OWNER))
			.mockReturnValueOnce(own.promise)
			.mockResolvedValue({ role: "missing" });
		renderProbe();
		await waitForStatus("ready");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		const originalCancel = queryClient.cancelQueries.bind(queryClient);
		let secondCheck: Promise<unknown> | undefined;
		const cancelSpy = vi.spyOn(queryClient, "cancelQueries").mockImplementation(async (...args) => {
			if (!secondCheck) secondCheck = observedStatus?.refetchAgent(AGENT);
			return originalCancel(...args);
		});
		own.resolve(agentRole(OWNER));
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: false, needsAgent: true });
		await expect(secondCheck).resolves.toMatchObject({ isAgentReady: false, needsAgent: true });
		expect(queryClient.getQueryData(KEY)).toEqual({ role: "missing" });
		await waitForStatus("missing");
		cancelSpy.mockRestore();
	});

	it("fails a check that was overtaken while cancelling when the newer check fails", async () => {
		const cause = Object.assign(new Error("Service unavailable"), { response: { status: 503 } });
		const own = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce(agentRole(OWNER))
			.mockReturnValueOnce(own.promise)
			.mockRejectedValue(cause);
		renderProbe();
		await waitForStatus("ready");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		const originalCancel = queryClient.cancelQueries.bind(queryClient);
		let secondCheck: Promise<unknown> | undefined;
		const cancelSpy = vi.spyOn(queryClient, "cancelQueries").mockImplementation(async (...args) => {
			if (!secondCheck) secondCheck = observedStatus?.refetchAgent(AGENT);
			return originalCancel(...args);
		});
		own.resolve(agentRole(OWNER));
		await expect(firstCheck).rejects.toMatchObject({ name: "AgentStatusError", cause });
		await expect(secondCheck).rejects.toMatchObject({ name: "AgentStatusError", cause });
		cancelSpy.mockRestore();
		await vi.waitFor(() => expect(observedStatus?.isAgentReady).toBe(false));
	});

	it("follows a chain of overtaking checks and ignores an intermediate failure", async () => {
		const first = deferred<UserRoleResponse>();
		const second = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce({ role: "missing" })
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise)
			.mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await waitForStatus("missing");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		const secondCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(3));
		first.resolve({ role: "missing" });
		await new Promise((resolve) => setTimeout(resolve, 10));
		const thirdCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(4));
		second.reject(Object.assign(new Error("Service unavailable"), { response: { status: 503 } }));

		await expect(thirdCheck).resolves.toMatchObject({ isAgentReady: true });
		await expect(secondCheck).resolves.toMatchObject({ isAgentReady: true });
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: true });
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		await waitForStatus("ready");
	});

	it("gives every waiter the newest check's failure when that one fails", async () => {
		const cause = Object.assign(new Error("Too many requests"), { response: { status: 429 } });
		const first = deferred<UserRoleResponse>();
		testState.userRole
			.mockResolvedValueOnce(agentRole(OWNER))
			.mockReturnValueOnce(first.promise)
			.mockRejectedValue(cause);
		renderProbe();
		await waitForStatus("ready");

		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(2));
		const secondCheck = observedStatus?.refetchAgent(AGENT);
		await expect(secondCheck).rejects.toMatchObject({ name: "AgentStatusError", reason: "rate_limited", cause });
		first.resolve(agentRole(OWNER));
		await expect(firstCheck).rejects.toMatchObject({ name: "AgentStatusError", reason: "rate_limited", cause });
		await waitForStatus("error");
	});

	it("keeps the definitive checks of separate QueryClients apart", async () => {
		const otherClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const otherContainer = document.createElement("div");
		document.body.appendChild(otherContainer);
		const otherRoot = createRoot(otherContainer);
		let otherStatus: ReturnType<typeof useAgentStatus> | undefined;
		function OtherProbe() {
			const status = useAgentStatus();
			otherStatus = status;
			return createElement("output", { "data-status": status.agentVerificationStatus });
		}
		testState.userRole.mockResolvedValue({ role: "missing" });
		renderProbe();
		act(() => otherRoot.render(createElement(QueryClientProvider, { client: otherClient }, createElement(OtherProbe))));
		await waitForStatus("missing");
		await vi.waitFor(() => expect(otherContainer.querySelector("output")?.getAttribute("data-status")).toBe("missing"));

		const first = deferred<UserRoleResponse>();
		testState.userRole.mockReturnValueOnce(first.promise).mockResolvedValue(agentRole(OWNER));
		const firstCheck = observedStatus?.refetchAgent(AGENT);
		await vi.waitFor(() => expect(testState.userRole).toHaveBeenCalledTimes(3));
		await expect(otherStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true });
		first.resolve(agentRole(OWNER));
		await expect(firstCheck).resolves.toMatchObject({ isAgentReady: true });
		expect(queryClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		expect(otherClient.getQueryData(KEY)).toEqual(agentRole(OWNER));
		await waitForStatus("ready");
		await vi.waitFor(() => expect(otherContainer.querySelector("output")?.getAttribute("data-status")).toBe("ready"));

		act(() => otherRoot.unmount());
		otherClient.clear();
		otherContainer.remove();
	});

	it("leaves no private check query behind in the cache", async () => {
		testState.userRole.mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await waitForStatus("ready");

		await observedStatus?.refetchAgent(AGENT);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(
			queryClient
				.getQueryCache()
				.findAll({ queryKey: KEY })
				.map((query) => query.queryKey),
		).toEqual([KEY]);
	});

	it("inherits the host QueryClient's retry policy for the post-approval check", async () => {
		const retryingClient = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
		testState.userRole
			.mockResolvedValueOnce({ role: "missing" })
			.mockRejectedValueOnce(Object.assign(new Error("Service unavailable"), { response: { status: 503 } }))
			.mockResolvedValue(agentRole(OWNER));
		renderProbe(retryingClient);
		await waitForStatus("missing");

		await expect(observedStatus?.refetchAgent(AGENT)).resolves.toMatchObject({ isAgentReady: true });
		expect(testState.userRole).toHaveBeenCalledTimes(3);
		retryingClient.clear();
	});

	it("wraps a failed post-approval check in an AgentStatusError that keeps the cause", async () => {
		const cause = Object.assign(new Error("Too many requests"), { response: { status: 429 } });
		testState.userRole.mockResolvedValueOnce({ role: "missing" }).mockRejectedValue(cause);
		renderProbe();
		await waitForStatus("missing");

		await expect(observedStatus?.refetchAgent(AGENT)).rejects.toMatchObject({
			name: "AgentStatusError",
			reason: "rate_limited",
			cause,
		});
	});

	it("asks again about a key that another tab's submitted approval had hidden", async () => {
		testState.userRole.mockResolvedValueOnce(agentRole(OWNER)).mockResolvedValueOnce({ role: "missing" });
		renderProbe();
		await waitForStatus("ready");
		const ownAgent = testState.localAgent;

		testState.localAgent = null;
		renderProbe();
		testState.localAgent = ownAgent;
		renders.length = 0;
		renderProbe();

		expect(renders.some((entry) => entry.status.isAgentReady)).toBe(false);
		await waitForStatus("missing");
		expect(testState.userRole).toHaveBeenCalledTimes(2);
	});

	it("keeps the cached answer while the key stays readable", async () => {
		testState.userRole.mockResolvedValue(agentRole(OWNER));
		renderProbe();
		await waitForStatus("ready");
		testState.localAgent = { ...testState.localAgent } as typeof testState.localAgent;
		renderProbe();
		act(() => root.unmount());
		root = createRoot(container);
		renderProbe();
		await waitForStatus("ready");
		expect(testState.userRole).toHaveBeenCalledOnce();
	});
});

// @vitest-environment jsdom

import { HttpRequestError } from "@nktkas/hyperliquid";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwapReconciliation } from "@/components/trade/twap-reconciliation";
import { STORAGE_KEYS } from "@/config/app";
import { TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS, type TwapStateLike } from "@/domain/trade/twap";
import { useTrackedTwapOrder } from "@/hooks/trade/use-tracked-twap-order";
import {
	clearOrderAssetReservations,
	getOrderAssetReservationState,
	reserveOrderAssets,
	runWithOrderAssetLocks,
} from "@/lib/trade/order-asset-lock";
import { getActiveTwapReservationId } from "@/lib/trade/twap-order-asset-reservation";
import { getOrderQueueItem } from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";
import { createPendingTwapStore, getPendingTwapActions, hasPendingTwapForAsset } from "@/stores/use-pending-twap-store";

const USER = "0x1111111111111111111111111111111111111111" as const;
const CROSS_PERP_RISK_CONTEXT = { marketKind: "perp", marginMode: "cross" } as const;
const ISOLATED_RISK_CONTEXT = { marketKind: "perp", marginMode: "isolated" } as const;
const mocks = vi.hoisted(() => ({
	mutateAsync: vi.fn(),
	reset: vi.fn(),
	activeStatus: "active",
	activeStates: [] as Array<[number, TwapStateLike & { timestamp: number }]>,
	activeStale: false,
	historyStatus: "active",
	historyStale: false,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useExchange: () => ({ mutateAsync: mocks.mutateAsync, isPending: false, error: null, reset: mocks.reset }),
	useHyperliquid: () => ({ clientKey: USER, env: "Mainnet" }),
	useSubscription: (method: string) => {
		if (method === "twapStates") {
			return {
				status: mocks.activeStatus,
				data: { dex: "", user: USER, states: mocks.activeStates },
				error: null,
				isStale: mocks.activeStale,
			};
		}
		return {
			status: mocks.historyStatus,
			data: { isSnapshot: true, user: USER, history: [] },
			error: null,
			isStale: mocks.historyStale,
		};
	},
}));

let hookValue: ReturnType<typeof useTrackedTwapOrder> | null = null;

function Probe() {
	hookValue = useTrackedTwapOrder();
	return null;
}

function createParams(assetId = 7, reduceOnly = false) {
	return {
		twap: {
			a: assetId,
			b: true,
			s: "1.25",
			r: reduceOnly,
			m: 30,
			t: true,
		},
	};
}

function installExclusiveLockManager(): void {
	const queues = new Map<string, Promise<void>>();
	const busyCounts = new Map<string, number>();
	const manager = {
		async request<T>(
			name: string,
			options: LockOptions,
			callback: (lock: Lock | null) => T | PromiseLike<T>,
		): Promise<T> {
			if (options.ifAvailable) {
				if ((busyCounts.get(name) ?? 0) > 0) return callback(null);
				busyCounts.set(name, 1);
				try {
					return await callback({ name, mode: "exclusive" } as Lock);
				} finally {
					busyCounts.delete(name);
				}
			}

			const previous = queues.get(name) ?? Promise.resolve();
			let release = () => {};
			const current = new Promise<void>((resolve) => {
				release = resolve;
			});
			busyCounts.set(name, (busyCounts.get(name) ?? 0) + 1);
			queues.set(
				name,
				previous.then(() => current),
			);
			await previous;
			try {
				return await callback({ name, mode: "exclusive" } as Lock);
			} finally {
				release();
				const remaining = (busyCounts.get(name) ?? 1) - 1;
				if (remaining === 0) busyCounts.delete(name);
				else busyCounts.set(name, remaining);
			}
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

function installDelayedAvailableLockManager(): { grant: () => void } {
	let grant = () => {};
	const granted = new Promise<void>((resolve) => {
		grant = resolve;
	});
	const manager = {
		async request<T>(name: string, _options: LockOptions, callback: (lock: Lock | null) => T | PromiseLike<T>) {
			await granted;
			return callback({ name, mode: "exclusive" } as Lock);
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
	return { grant };
}

describe("useTrackedTwapOrder", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.mutateAsync.mockReset();
		mocks.reset.mockReset();
		mocks.activeStatus = "active";
		mocks.activeStates = [];
		mocks.activeStale = false;
		mocks.historyStatus = "active";
		mocks.historyStale = false;
		getPendingTwapActions().prune(Number.MAX_SAFE_INTEGER);
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		window.localStorage.clear();
		installExclusiveLockManager();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() => root.render(createElement(Probe)));
	});

	it("blocks a TWAP when a persisted ordinary order already targets the asset", async () => {
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "other-tab-order",
			children: [{ assetId: 19, cloid: "0x00000000000000000000000000000019" }],
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(19), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result).toEqual({ state: "blocked", reason: "pending" });
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		hookValue = null;
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("leaves an ambiguous submission unconfirmed when only its successful retry appears", async () => {
		vi.useFakeTimers();
		const renderHost = () =>
			root.render(createElement(Fragment, null, createElement(Probe), createElement(TwapReconciliation)));
		act(renderHost);
		if (!hookValue) throw new Error("Expected tracked TWAP hook");
		const { submitTwap } = hookValue;
		const options = { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT };
		mocks.mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		await act(async () => {
			await expect(submitTwap(createParams(), { ...options, queueId: "first-twap" })).resolves.toMatchObject({
				state: "reconciling",
			});
		});
		await act(async () => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("first-twap")?.status).toBe("unconfirmed");

		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 92 } } } },
		});
		await act(async () => {
			await expect(submitTwap(createParams(), options)).resolves.toMatchObject({ state: "confirmed" });
		});
		mocks.activeStates = [
			[
				92,
				{ coin: "BTC", side: "B", sz: "1.25", minutes: 30, reduceOnly: false, randomize: true, timestamp: Date.now() },
			],
		];
		await act(async () => renderHost());

		expect(getOrderQueueItem("first-twap")?.status).toBe("unconfirmed");
		expect(createPendingTwapStore().getState().submissions).toMatchObject([{ queueId: "first-twap" }]);
		expect(mocks.mutateAsync).toHaveBeenCalledTimes(2);
	});

	it.each([true, false])(
		"leaves the original unconfirmed after a legacy tab completed a retry (timeout persisted: %s)",
		async (persistTimeout) => {
			vi.useFakeTimers();
			const options = { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT };
			await act(async () => {
				root.render(createElement(Fragment, null, createElement(Probe), createElement(TwapReconciliation)));
			});
			if (!hookValue) throw new Error("Expected tracked TWAP hook");
			mocks.mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
			const { submitTwap } = hookValue;
			const original = await act(() => submitTwap(createParams(), { ...options, queueId: "legacy-retry-A" }));
			if (original.state !== "reconciling") throw new Error("Expected the first TWAP to remain pending");
			await act(async () => root.render(null));
			await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));

			const legacy = await import("../../../tests/fixtures/twap-9a1b4e8e/use-tracked-twap-order");
			const { getPendingTwapActions: getLegacyActions } = await import(
				"../../../tests/fixtures/twap-9a1b4e8e/use-pending-twap-store"
			);
			const legacyActions = getLegacyActions();
			if (persistTimeout) legacyActions.markUnconfirmed(original.submissionId, Date.now());
			function LegacyProbe() {
				hookValue = legacy.useTrackedTwapOrder();
				return null;
			}
			await act(async () => root.render(createElement(LegacyProbe)));
			const retry = { status: "ok", response: { type: "twapOrder", data: { status: { running: { twapId: 73 } } } } };
			mocks.mutateAsync.mockResolvedValueOnce(retry);
			if (!hookValue) throw new Error("Expected legacy TWAP hook");
			const { submitTwap: submitLegacy } = hookValue;
			await act(async () => {
				await expect(submitLegacy(createParams(), { ...options, queueId: "legacy-retry-B" })).resolves.toEqual({
					state: "confirmed",
					result: retry,
				});
			});
			expect(mocks.mutateAsync).toHaveBeenCalledTimes(2);
			const key = Object.keys(localStorage).find((key) => key.startsWith("sairn-order-asset-reservations"));
			expect(key && JSON.parse(localStorage.getItem(key) ?? "null").reservations).toMatchObject([
				{ submissionId: getActiveTwapReservationId(73) },
			]);
			expect(
				createPendingTwapStore()
					.getState()
					.submissions.map((item) => item.id),
			).toEqual([original.submissionId]);
			await act(async () => root.render(null));

			vi.resetModules();
			const { TwapReconciliation: ReopenedHost } = await import("@/components/trade/twap-reconciliation");
			const { getOrderQueueItem: readReopenedQueue } = await import("@/stores/use-order-queue-store");
			const { getPendingTwapActions: readReopenedActions } = await import("@/stores/use-pending-twap-store");
			mocks.activeStates = [
				[
					73,
					{
						coin: "BTC",
						side: "B",
						sz: "1.25",
						minutes: 30,
						reduceOnly: false,
						randomize: true,
						timestamp: Date.now(),
					},
				],
			];
			await act(async () => root.render(createElement(ReopenedHost)));
			expect(readReopenedQueue("legacy-retry-A")?.status).toBe("unconfirmed");
			expect(readReopenedActions().readSubmission(original.submissionId)?.twapId).toBeUndefined();
			expect(readReopenedActions().readSubmission(original.submissionId)?.unconfirmedAt).toBe(Date.now());
		},
	);

	it("keeps an unbound request unknown when the host left during the original send", async () => {
		vi.useFakeTimers();
		const host = (observe: boolean) =>
			createElement(Fragment, null, createElement(Probe), observe && createElement(TwapReconciliation));
		await act(async () => root.render(host(true)));
		if (!hookValue) throw new Error("Expected tracked TWAP hook");
		const { submitTwap } = hookValue;
		let rejectRequest!: (error: Error) => void;
		mocks.mutateAsync.mockImplementationOnce(
			() =>
				new Promise<never>((_, reject) => {
					rejectRequest = reject;
				}),
		);
		let pending!: ReturnType<typeof submitTwap>;
		await act(async () => {
			pending = submitTwap(createParams(), {
				coin: "BTC",
				queueId: "interrupted-send",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();
		await act(async () => root.render(host(false)));
		mocks.activeStates = [
			[
				73,
				{ coin: "BTC", side: "B", sz: "1.25", minutes: 30, reduceOnly: false, randomize: true, timestamp: Date.now() },
			],
		];
		await act(async () => root.render(host(true)));
		const result = await act(async () => {
			rejectRequest(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
			return pending;
		});
		if (result.state !== "reconciling") throw new Error("Expected an ambiguous TWAP result");
		await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("interrupted-send")?.status).toBe("unconfirmed");
		expect(getPendingTwapActions().readSubmission(result.submissionId)?.twapId).toBeUndefined();
	});

	it("marks an HTTP timeout as reconciling and blocks another TWAP for the same asset", async () => {
		mocks.mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let firstResult: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			firstResult = await hookValue?.submitTwap(createParams(), {
				coin: "xyz:GOLD",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(firstResult?.state).toBe("reconciling");
		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.mutateAsync).toHaveBeenCalledWith(createParams());

		let secondResult: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			secondResult = await hookValue?.submitTwap(createParams(), {
				coin: "xyz:GOLD",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});
		expect(secondResult).toEqual({ state: "blocked", reason: "pending" });
		expect(mocks.mutateAsync).toHaveBeenCalledTimes(1);
	});

	it("does not submit until both reconciliation snapshots are fresh", async () => {
		mocks.historyStatus = "subscribing";
		act(() => root.render(createElement(Probe)));
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(12), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result).toEqual({ state: "blocked", reason: "stateUnavailable" });
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
		expect(hasPendingTwapForAsset("Mainnet", USER, 12)).toBe(false);
	});

	it("fails before the SDK call when pending TWAP persistence cannot be verified", async () => {
		const nativeSetItem = Storage.prototype.setItem;
		const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key.startsWith("hl-pending-twaps-v1:submission:")) return;
			return nativeSetItem.call(this, key, value);
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		try {
			await act(async () => {
				await expect(
					hookValue?.submitTwap(createParams(14), {
						coin: "BTC",
						riskContext: CROSS_PERP_RISK_CONTEXT,
					}),
				).rejects.toMatchObject({
					name: "OrderSubmissionFeedbackCause",
					feedback: { kind: "order-submission", code: "coordination-unavailable" },
				});
			});
		} finally {
			setItemSpy.mockRestore();
		}

		expect(mocks.mutateAsync).not.toHaveBeenCalled();
		expect(hasPendingTwapForAsset("Mainnet", USER, 14)).toBe(false);
	});

	it("removes reconciliation state after an explicit exchange success", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 42 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(8), {
				coin: "ETH",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("confirmed");
		expect(hasPendingTwapForAsset("Mainnet", USER, 8)).toBe(false);
	});

	it("persists the TWAP intent before awaiting the exchange response", async () => {
		let resolveRequest: ((value: unknown) => void) | undefined;
		const request = new Promise<unknown>((resolve) => {
			resolveRequest = resolve;
		});
		mocks.mutateAsync.mockReturnValueOnce(request);
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let submitPromise: ReturnType<typeof hookValue.submitTwap> | undefined;
		act(() => {
			submitPromise = hookValue?.submitTwap(createParams(9), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});
		expect(hasPendingTwapForAsset("Mainnet", USER, 9)).toBe(true);

		if (!resolveRequest) throw new Error("Expected pending exchange request");
		resolveRequest({ status: "ok", response: { type: "twapOrder", data: { status: { running: { twapId: 43 } } } } });
		await act(async () => {
			await submitPromise;
		});
		expect(hasPendingTwapForAsset("Mainnet", USER, 9)).toBe(false);
	});

	it("surfaces a definitive HTTP rejection without leaving the asset blocked", async () => {
		const error = new HttpRequestError({ response: new Response("bad request", { status: 400 }) });
		mocks.mutateAsync.mockRejectedValueOnce(error);
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		await act(async () => {
			await expect(
				hookValue?.submitTwap(createParams(10), { coin: "SOL", riskContext: CROSS_PERP_RISK_CONTEXT }),
			).rejects.toBe(error);
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 10)).toBe(false);
		expect(Object.keys(localStorage).filter((key) => key.includes(":evidence-v1:"))).toEqual([]);
	});

	it("treats HTTP 429 as a definitive rejection without leaving the asset blocked", async () => {
		const error = new HttpRequestError({ response: new Response("rate limited", { status: 429 }) });
		mocks.mutateAsync.mockRejectedValueOnce(error);
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		await act(async () => {
			await expect(
				hookValue?.submitTwap(createParams(11), { coin: "HYPE", riskContext: CROSS_PERP_RISK_CONTEXT }),
			).rejects.toBe(error);
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 11)).toBe(false);
	});

	it("submits a non-reduce-only TWAP for a forced-isolated HIP-3 market", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 44 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(120_031), {
				coin: "xyz:SMSN",
				riskContext: ISOLATED_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("confirmed");
		expect(mocks.mutateAsync).toHaveBeenCalledWith(createParams(120_031));
		expect(hasPendingTwapForAsset("Mainnet", USER, 120_031)).toBe(false);
	});

	it("preserves reduce-only isolated TWAP submissions", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 45 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(13, true), {
				coin: "BTC",
				riskContext: ISOLATED_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("confirmed");
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();
	});

	it("rejects a caller that labels a perp TWAP asset as spot", async () => {
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		await act(async () => {
			await expect(
				hookValue?.submitTwap(createParams(15), {
					coin: "BTC",
					riskContext: { marketKind: "spot" },
				}),
			).rejects.toMatchObject({
				name: "OrderSubmissionFeedbackCause",
				feedback: { kind: "order-submission", code: "market-context-mismatch" },
			});
		});

		expect(mocks.mutateAsync).not.toHaveBeenCalled();
		expect(hasPendingTwapForAsset("Mainnet", USER, 15)).toBe(false);
	});

	it("fails closed while another order owns the same asset lock", async () => {
		let releaseLock = () => {};
		const gate = new Promise<void>((resolve) => {
			releaseLock = resolve;
		});
		const holder = runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [16] }, async () => gate);
		await Promise.resolve();
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(16), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result).toEqual({ state: "blocked", reason: "pending" });
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
		releaseLock();
		await holder;
	});

	it("blocks a TWAP when another tab has an exclusive reservation for the asset", async () => {
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [17] }, async (lease) => {
			expect(
				reserveOrderAssets(lease, {
					submissionId: "exclusive-close",
					intentKey: "market-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
					createdAt: Date.now(),
				}),
			).toBe(true);
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(17), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result).toEqual({ state: "blocked", reason: "pending" });
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	it("names the running TWAP that blocks another TWAP and still sends a reduce-only one", async () => {
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [17] }, async (lease) => {
			expect(
				reserveOrderAssets(lease, {
					submissionId: getActiveTwapReservationId(9),
					intentKey: "running-twap",
					exclusiveAssetLock: false,
					isRiskReducing: false,
					createdAt: Date.now(),
				}),
			).toBe(true);
		});
		const options = { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT };
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 10 } } } },
		});

		await act(async () => {
			await expect(hookValue?.submitTwap(createParams(17), options)).rejects.toThrow(
				"A TWAP is active for one of these markets.",
			);
		});
		expect(mocks.mutateAsync).not.toHaveBeenCalled();

		await act(async () => {
			await expect(hookValue?.submitTwap(createParams(17, true), options)).resolves.toMatchObject({
				state: "confirmed",
			});
		});
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();

		await act(async () => {
			await expect(hookValue?.submitTwap(createParams(17, true), options)).rejects.toThrow(
				"A TWAP is active for one of these markets.",
			);
		});
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();
	});

	it("keeps a confirmed running TWAP reserved for an exclusive market close", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 77 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(18, true), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});
		expect(result?.state).toBe("confirmed");

		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [18] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "position-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
				}),
			).toBe("conflict");
			clearOrderAssetReservations(lease, getActiveTwapReservationId(77));
		});
	});

	it("keeps a direct acceptance reconciling until its main-record deletion succeeds", async () => {
		const remove = Storage.prototype.removeItem;
		vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key) {
			if (key.includes(":submission:")) throw new Error("storage deletion failed");
			return remove.call(this, key);
		});
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 77 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");
		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(18), { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT });
		});
		expect(result?.state).toBe("reconciling");
		expect(createPendingTwapStore().getState().submissions).toMatchObject([{ twapId: 77 }]);
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();
	});

	it("keeps an accepted response reconciling when no valid active TWAP ID can be reserved", async () => {
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: null } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(20), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("reconciling");
		expect(hasPendingTwapForAsset("Mainnet", USER, 20)).toBe(true);
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [20] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "position-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
				}),
			).toBe("conflict");
		});
	});

	it("persists the returned TWAP ID and keeps the pending reservation when promotion fails", async () => {
		const nativeSetItem = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key.startsWith("sairn-order-asset-reservations") && value.includes("active-twap:79")) {
				throw new Error("storage unavailable");
			}
			return nativeSetItem.call(this, key, value);
		});
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 79 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(21), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("reconciling");
		expect(hasPendingTwapForAsset("Mainnet", USER, 21)).toBe(true);
		const restored = createPendingTwapStore().getState().submissions;
		expect(restored).toMatchObject([{ twapId: 79 }]);
		expect(result).toEqual({ state: "reconciling", submissionId: restored[0]?.id });
	});

	it.each(["invalid JSON", "failed read", "unreadable baseline"])(
		"keeps a duplicate SDK receipt pending with %s",
		async (failure) => {
			const accepted = {
				status: "ok",
				response: { type: "twapOrder", data: { status: { running: { twapId: 73 } } } },
			};
			mocks.mutateAsync.mockResolvedValue(accepted);
			if (!hookValue) throw new Error("Expected tracked TWAP hook");
			const { submitTwap } = hookValue;
			const options = { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT };
			await act(async () => {
				await expect(submitTwap(createParams(20), options)).resolves.toMatchObject({ state: "confirmed" });
			});
			const invalid = `${STORAGE_KEYS.PENDING_TWAPS}:evidence-v1:Mainnet:${USER}:older:${Date.now()}`;
			const claimedKey = Object.keys(localStorage).find((key) => key.includes(":evidence-v1:"));
			if (!claimedKey) throw new Error("Expected the first SDK receipt");
			const claim = localStorage.getItem(claimedKey);
			if (!claim) throw new Error("Expected a persisted claim");
			localStorage.removeItem(claimedKey);
			localStorage.setItem(invalid, "{");
			localStorage.setItem(claimedKey, claim);
			let unreadableKey = failure === "failed read" ? invalid : undefined;
			if (failure === "unreadable baseline") {
				mocks.mutateAsync.mockImplementationOnce(async () => {
					unreadableKey = Object.keys(localStorage).find(
						(key) => key.includes(":evidence-v1:") && key !== invalid && key !== claimedKey,
					);
					return accepted;
				});
			}
			const getItem = Storage.prototype.getItem;
			const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
				if (key === unreadableKey) throw new Error("storage read unavailable");
				return getItem.call(this, key);
			});
			const result = await act(() => submitTwap(createParams(21), options));
			if (result.state !== "reconciling") throw new Error("Expected the duplicate receipt to remain pending");
			read.mockRestore();
			localStorage.removeItem(invalid);
			const actions = getPendingTwapActions();
			const pending = actions.readSubmission(result.submissionId);
			if (!pending) throw new Error("Expected the second submission to remain pending");
			expect(pending.twapId).toBeUndefined();
			mocks.activeStates = [
				[
					74,
					{
						coin: "BTC",
						side: "B",
						sz: "1.25",
						minutes: 30,
						reduceOnly: false,
						randomize: true,
						timestamp: Date.now(),
					},
				],
			];
			await act(async () => root.render(createElement(TwapReconciliation)));
			expect(actions.readSubmission(result.submissionId)?.id).toBe(result.submissionId);
			expect(actions.canUseTwapId(pending, 74)).toBe(false);
			expect(localStorage.getItem(claimedKey)).toBe(claim);
		},
	);

	it("retains the SDK receipt across reload while another TWAP evidence record is unreadable", async () => {
		const invalid = `${STORAGE_KEYS.PENDING_TWAPS}:evidence-v1:Mainnet:${USER}:older:${Date.now() - 60_000}`;
		localStorage.setItem(invalid, "{");
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 80 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");
		const { submitTwap } = hookValue;
		const result = await act(() => submitTwap(createParams(21), { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT }));
		if (result.state !== "reconciling") throw new Error("Expected a pending submission");
		const { submissionId } = result;
		const reopened = createPendingTwapStore().getState().actions;
		const pending = reopened.readSubmission(submissionId);
		expect(pending).toMatchObject({ id: submissionId, twapId: 80 });
		if (!pending) throw new Error("Expected a persisted SDK receipt");
		const evidenceKey = Object.keys(localStorage).find(
			(key) => key.includes(":evidence-v1:") && key.includes(submissionId),
		);
		if (!evidenceKey) throw new Error("Expected the original baseline evidence");
		expect(JSON.parse(localStorage.getItem(evidenceKey) ?? "null")).toEqual({ activeReady: true, historyReady: true });
		expect(reopened.canUseTwapId(pending, 80)).toBeNull();
		expect(reopened.resolve(submissionId)).toBeNull();
		expect(localStorage.getItem(invalid)).toBe("{");
		localStorage.setItem(invalid, JSON.stringify({ activeReady: true, historyReady: true, twapId: 80 }));
		expect(reopened.recordTwapId(submissionId, 80)).toBe(false);
		expect(reopened.resolve(submissionId)).toBeNull();
		localStorage.removeItem(invalid);
		expect(reopened.canUseTwapId(pending, 81)).toBe(false);
		expect(reopened.resolve(submissionId)).toBeNull();
		expect(reopened.recordTwapId(submissionId, 80)).toBe(true);
		expect(reopened.resolve(submissionId)).toMatchObject({ id: submissionId, twapId: 80 });
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();
	});

	it("keeps an accepted TWAP pending when its returned ID cannot be persisted", async () => {
		mocks.mutateAsync.mockImplementationOnce(async () => {
			const nativeSetItem = Storage.prototype.setItem;
			vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
				if (!key.startsWith("sairn-order-asset-reservations")) throw new Error("storage unavailable");
				return nativeSetItem.call(this, key, value);
			});
			return { status: "ok", response: { type: "twapOrder", data: { status: { running: { twapId: 80 } } } } };
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		await act(async () => {
			await expect(
				hookValue?.submitTwap(createParams(21), { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT }),
			).resolves.toMatchObject({ state: "reconciling" });
		});
		expect(hasPendingTwapForAsset("Mainnet", USER, 21)).toBe(true);
	});

	it("twap_reconciliation_requires_authoritative_order_identity: binds the receipt id before promotion can fail", async () => {
		const nativeSetItem = Storage.prototype.setItem;
		let boundBeforePromotion: boolean | undefined;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key.startsWith("sairn-order-asset-reservations") && value.includes("active-twap:99")) {
				boundBeforePromotion ??= Object.keys(window.localStorage).some(
					(storedKey) =>
						!storedKey.startsWith("sairn-order-asset-reservations") &&
						Boolean(window.localStorage.getItem(storedKey)?.includes('"twapId":99')),
				);
				throw new Error("storage unavailable");
			}
			return nativeSetItem.call(this, key, value);
		});
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 99 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let result: Awaited<ReturnType<typeof hookValue.submitTwap>> | undefined;
		await act(async () => {
			result = await hookValue?.submitTwap(createParams(22), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});

		expect(result?.state).toBe("reconciling");
		expect(boundBeforePromotion).toBe(true);
		const submissionId = result?.state === "reconciling" ? result.submissionId : "";
		const submission = getPendingTwapActions().resolve(submissionId);
		expect(submission?.twapId).toBe(99);
	});

	it("blocks synchronous reentry before a TWAP exchange request settles", async () => {
		let resolveRequest: ((value: unknown) => void) | undefined;
		mocks.mutateAsync.mockReturnValueOnce(
			new Promise((resolve) => {
				resolveRequest = resolve;
			}),
		);
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		let first: ReturnType<typeof hookValue.submitTwap> | undefined;
		let second: ReturnType<typeof hookValue.submitTwap> | undefined;
		act(() => {
			first = hookValue?.submitTwap(createParams(19), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
			second = hookValue?.submitTwap(createParams(19), {
				coin: "BTC",
				riskContext: CROSS_PERP_RISK_CONTEXT,
			});
		});
		expect(await second).toEqual({ state: "blocked", reason: "pending" });
		expect(mocks.mutateAsync).toHaveBeenCalledOnce();

		resolveRequest?.({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 78 } } } },
		});
		await act(async () => {
			await first;
		});
	});

	it("persists trigger and stop prices from the submitted details in the reconciliation intent", async () => {
		const addSpy = vi.spyOn(getPendingTwapActions(), "add");
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 90 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		const params = { ...createParams(22), details: { t: { p: "105.5", a: true }, s: "110" } };
		await act(async () => {
			await hookValue?.submitTwap(params, { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT });
		});

		expect(mocks.mutateAsync).toHaveBeenCalledWith(params);
		expect(addSpy).toHaveBeenCalledOnce();
		expect(addSpy.mock.calls[0]?.[0].intent).toMatchObject({
			assetId: 22,
			stopPx: "110",
			trigger: { px: "105.5", above: true },
		});
	});

	it("records a null stop and trigger when a TWAP is submitted without details", async () => {
		const addSpy = vi.spyOn(getPendingTwapActions(), "add");
		mocks.mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "twapOrder", data: { status: { running: { twapId: 91 } } } },
		});
		if (!hookValue) throw new Error("Expected tracked TWAP hook");

		await act(async () => {
			await hookValue?.submitTwap(createParams(23), { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT });
		});

		expect(mocks.mutateAsync).toHaveBeenCalledWith(createParams(23));
		expect(mocks.mutateAsync.mock.calls[0]?.[0]).not.toHaveProperty("details");
		expect(addSpy.mock.calls[0]?.[0].intent).toMatchObject({ assetId: 23, stopPx: null, trigger: null });
	});
	describe("click deadline inside the asset lock (ADR 0053)", () => {
		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			[16_000, 0],
			[14_000, 1],
		])("when the asset lock is granted %i ms after the call, queues the TWAP %i times", async (waitMs, calls) => {
			vi.useFakeTimers({ toFake: ["Date"] });
			const lock = installDelayedAvailableLockManager();
			mocks.mutateAsync.mockResolvedValue({
				status: "ok",
				response: { type: "twapOrder", data: { status: { running: { twapId: 9 } } } },
			});
			if (!hookValue) throw new Error("Expected tracked TWAP hook");

			const submission = hookValue.submitTwap(createParams(41), { coin: "BTC", riskContext: CROSS_PERP_RISK_CONTEXT });
			const settled = submission.then(
				(value) => ({ value }),
				(error: unknown) => ({ error }),
			);
			vi.setSystemTime(Date.now() + waitMs);
			lock.grant();
			let outcome: Awaited<typeof settled> | undefined;
			await act(async () => {
				outcome = await settled;
			});

			expect(mocks.mutateAsync).toHaveBeenCalledTimes(calls);
			if (calls === 0) {
				expect(outcome).toMatchObject({ error: { name: "ExchangeActionDeadlineError" } });
				expect(hasPendingTwapForAsset("Mainnet", USER, 41)).toBe(false);
			} else {
				expect(outcome).not.toHaveProperty("error");
			}
		});
	});
});

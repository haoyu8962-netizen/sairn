// @vitest-environment jsdom

import { ApiRequestError, HttpRequestError } from "@nktkas/hyperliquid";
import { startExchangeActionDeadline } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderReconciliation } from "@/components/trade/order-reconciliation";
import { getOrderExecutionSummary } from "@/domain/trade/order-execution-summary";
import { ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS, type TrackedOrderParams } from "@/domain/trade/order-tracking";
import { useOrderSubmit } from "@/hooks/trade/use-order-submit";
import { useTrackedOrder } from "@/hooks/trade/use-tracked-order";
import { reserveOrderAssets, runWithOrderAssetLocks } from "@/lib/trade/order-asset-lock";
import { getActiveTwapReservationId } from "@/lib/trade/twap-order-asset-reservation";
import {
	addOrderQueueItem,
	getOrderQueueItem,
	getOrderQueueItems,
	removeOrderQueueItem,
	updateOrderQueueItem,
} from "@/stores/use-order-queue-store";
import {
	createPendingOrderStore,
	getPendingOrderActions,
	hasPendingOrderForAssets,
} from "@/stores/use-pending-order-store";

const mutateAsync = vi.fn();
const reset = vi.fn();
const info = { orderStatus: vi.fn() };
const exchangeSession = {
	id: Symbol("order-submit-session"),
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet",
	sessionMode: "wallet",
	active: true,
} as const;
const CROSS_PERP_SUBMIT_OPTIONS = {
	riskContext: { marketKind: "perp", marginMode: "cross" },
} as const;
const ISOLATED_SUBMIT_OPTIONS = {
	riskContext: { marketKind: "perp", marginMode: "isolated" },
} as const;
const EXCLUSIVE_FILLED_SUBMIT_OPTIONS = {
	...ISOLATED_SUBMIT_OPTIONS,
	exclusiveAssetLock: true,
	confirmationMode: "filled",
} as const;

vi.mock("@/lib/hyperliquid", () => ({
	useExchange: () => ({ mutateAsync, isPending: false, error: null, reset }),
	useHyperliquid: () => ({ ...exchangeSession, exchangeSession, info }),
	useSubscription: () => ({ data: undefined }),
}));

let hookValue: ReturnType<typeof useTrackedOrder> | null = null;
let entryHookValue: ReturnType<typeof useOrderSubmit> | null = null;

function Probe() {
	hookValue = useTrackedOrder();
	return null;
}

function OrderEntryProbe() {
	entryHookValue = useOrderSubmit();
	return null;
}

function createParams(assetId = 0, count = 1, reduceOnly = false) {
	return {
		grouping: "na" as const,
		orders: Array.from({ length: count }, () => ({
			a: assetId,
			b: true,
			p: "10",
			r: reduceOnly,
			s: "1",
			t: { limit: { tif: "Gtc" as const } },
		})),
	};
}

function createForeignApiRequestError(response: unknown): Error & { response: unknown } {
	return Object.assign(new Error("Exchange rejected the request"), { name: "ApiRequestError", response });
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

describe("useTrackedOrder", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		for (const item of getOrderQueueItems()) removeOrderQueueItem(item.id);
		mutateAsync.mockReset();
		reset.mockReset();
		info.orderStatus.mockReset();
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		window.localStorage.clear();
		installExclusiveLockManager();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() => root.render(createElement(Probe)));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		hookValue = null;
		entryHookValue = null;
		vi.useRealTimers();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
	});

	async function submitContradictoryTpSlResponse(delivery: "returned" | "SDK error") {
		vi.useFakeTimers();
		const response = {
			status: "ok",
			response: {
				type: "order",
				data: { statuses: [{ error: "Entry rejected" }, "waitingForFill", "waitingForTrigger"] },
			},
		};
		if (delivery === "returned") mutateAsync.mockResolvedValueOnce(response);
		else mutateAsync.mockRejectedValueOnce(new ApiRequestError(response));
		act(() =>
			root.render(createElement(Fragment, null, createElement(OrderEntryProbe), createElement(OrderReconciliation))),
		);
		const entry = entryHookValue;
		const draftResetToken = entry?.captureDraftResetToken();
		if (!entry || !draftResetToken) throw new Error("Expected a current order-entry draft");
		await act(() =>
			entry.handleSubmit({
				draftResetToken,
				market: { assetId: 0, kind: "perp", name: "BTC", szDecimals: 5 },
				baseToken: "BTC",
				side: "buy",
				orderType: "limit",
				sizeValue: 1,
				price: 100,
				executionReferencePx: 100,
				markPx: 100,
				marginMode: "cross",
				slippageBps: 50,
				reduceOnly: false,
				tif: "Gtc",
				limitPriceInput: "100",
				triggerPriceInput: "",
				scaleStartPriceInput: "",
				scaleEndPriceInput: "",
				scaleLevelsNum: null,
				scaleSkewInput: "",
				twapMinutesNum: null,
				twapRandomize: false,
				twapAdvancedEnabled: false,
				twapTriggerPx: null,
				twapStopPx: null,
				tpSlEnabled: true,
				canUseTpSl: true,
				tpPriceNum: 120,
				slPriceNum: 80,
				twapOrder: false,
				scaleOrder: false,
				triggerOrder: false,
			}),
		);

		expect(mutateAsync).toHaveBeenCalledOnce();
		const sent: TrackedOrderParams = mutateAsync.mock.calls[0][0];
		expect(sent.grouping).toBe("normalTpsl");
		const cloids = sent.orders.map((order) => order.c);
		expect(cloids).toEqual(Array.from({ length: 3 }, () => expect.stringMatching(/^0x[\da-f]{32}$/)));

		const [notification] = getOrderQueueItems();
		expect(notification).toMatchObject({
			status: "confirming",
			owner: exchangeSession.clientKey,
			env: exchangeSession.env,
		});
		expect(notification.acceptedCount).toBeUndefined();
		expect(entry.isDraftResetTokenCurrent(draftResetToken)).toBe(false);
		expect(createPendingOrderStore(window.localStorage).getState().submissions).toMatchObject([
			{ queueId: notification.id, children: cloids.map((cloid) => ({ cloid })) },
		]);
		return { queueId: notification.id, cloids };
	}

	it.each(["returned", "SDK error"] as const)(
		"reconciles a contradictory TP/SL response delivered as %s",
		async (delivery) => {
			const { queueId, cloids } = await submitContradictoryTpSlResponse(delivery);
			info.orderStatus.mockResolvedValue({ status: "order", order: { status: "rejected", order: {} } });
			await act(() => vi.advanceTimersByTimeAsync(3_000));

			expect(info.orderStatus.mock.calls).toEqual(cloids.map((oid) => [{ user: exchangeSession.clientKey, oid }]));
			expect(getOrderQueueItems()).toHaveLength(1);
			expect(getOrderQueueItem(queueId)).toMatchObject({
				status: "failed",
				error: { code: "order-rejected" },
				children: cloids.map(() => ({ status: "rejected" })),
			});
			expect(getOrderQueueItem(queueId)?.acceptedCount).toBeUndefined();
			expect(createPendingOrderStore(window.localStorage).getState().submissions).toHaveLength(0);
		},
	);

	it("reports the attachments the cloid lookups find live after a contradictory TP/SL response", async () => {
		const { queueId, cloids } = await submitContradictoryTpSlResponse("SDK error");
		info.orderStatus.mockImplementation(async ({ oid }: { oid: string }) => ({
			status: "order",
			order: { status: oid === cloids[0] ? "rejected" : "open", order: { cloid: oid } },
		}));
		await act(() => vi.advanceTimersByTimeAsync(3_000));

		expect(getOrderQueueItem(queueId)).toMatchObject({
			status: "partial",
			acceptedCount: 2,
			totalCount: 3,
			error: { code: "batch-rejected" },
			children: [{ status: "rejected" }, { status: "accepted" }, { status: "accepted" }],
		});
		expect(createPendingOrderStore(window.localStorage).getState().submissions).toHaveLength(0);
	});

	it("keeps the contradictory TP/SL submission tracked as unconfirmed when cloid lookups stay unknown", async () => {
		const { queueId } = await submitContradictoryTpSlResponse("SDK error");
		info.orderStatus.mockResolvedValue({ status: "unknownOid" });
		await act(() => vi.advanceTimersByTimeAsync(ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS));

		expect(info.orderStatus).toHaveBeenCalled();
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", error: { code: "status-unconfirmed" } });
		expect(getOrderQueueItem(queueId)?.acceptedCount).toBeUndefined();
		expect(createPendingOrderStore(window.localStorage).getState().submissions).toMatchObject([
			{ queueId, unconfirmedAt: expect.any(Number) },
		]);
	});

	it("marks an HTTP timeout as reconciling and blocks a duplicate asset submission", async () => {
		mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		const params = createParams(7);
		let firstResult: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			firstResult = await hookValue?.submitOrder(params, CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(firstResult?.state).toBe("reconciling");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [7])).toBe(true);
		expect(mutateAsync).toHaveBeenCalledTimes(1);
		expect(mutateAsync.mock.calls[0]?.[0].orders[0].c).toMatch(/^0x[a-f0-9]{32}$/);

		let secondResult: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			secondResult = await hookValue?.submitOrder(params, CROSS_PERP_SUBMIT_OPTIONS);
		});
		expect(secondResult?.state).toBe("blocked");
		expect(mutateAsync).toHaveBeenCalledTimes(1);
	});

	it("blocks an exclusive same-asset reservation created by another tab", async () => {
		await runWithOrderAssetLocks(
			{
				env: "Mainnet",
				owner: "0x1111111111111111111111111111111111111111",
				assetIds: [22],
			},
			async (lease) =>
				reserveOrderAssets(lease, {
					submissionId: "other-tab-submission",
					intentKey: "other-tab-intent",
					exclusiveAssetLock: true,
					isRiskReducing: true,
					createdAt: Date.now(),
				}),
		);

		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(22), CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("blocked");
		expect(mutateAsync).not.toHaveBeenCalled();
	});

	describe("while a TWAP runs on the market", () => {
		beforeEach(async () => {
			await runWithOrderAssetLocks(
				{ env: "Mainnet", owner: exchangeSession.clientKey, assetIds: [22] },
				async (lease) =>
					reserveOrderAssets(lease, {
						submissionId: getActiveTwapReservationId(9),
						intentKey: "running-twap",
						exclusiveAssetLock: false,
						isRiskReducing: false,
						createdAt: Date.now(),
					}),
			);
		});

		it.each([
			["an entry order", createParams(22), CROSS_PERP_SUBMIT_OPTIONS],
			["an exclusive close", createParams(22, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS],
		] as const)("names the TWAP as the reason it refuses %s", async (_label, params, options) => {
			await act(async () => {
				await expect(hookValue?.submitOrder(params, options)).rejects.toThrow(
					"A TWAP is active for one of these markets.",
				);
			});

			expect(mutateAsync).not.toHaveBeenCalled();
		});

		it("still sends an ordinary reduce-only order", async () => {
			mutateAsync.mockResolvedValueOnce({
				status: "ok",
				response: { type: "order", data: { statuses: [{ resting: { oid: 3 } }] } },
			});

			await act(async () => {
				await expect(
					hookValue?.submitOrder(createParams(22, 1, true), CROSS_PERP_SUBMIT_OPTIONS),
				).resolves.toMatchObject({ state: "confirmed" });
			});

			expect(mutateAsync).toHaveBeenCalledOnce();
		});
	});

	it("does not blame a running TWAP for a reduce-only order that an exclusive close blocks", async () => {
		await runWithOrderAssetLocks(
			{ env: "Mainnet", owner: exchangeSession.clientKey, assetIds: [22] },
			async (lease) => {
				const reservation = { isRiskReducing: true, createdAt: Date.now() };
				reserveOrderAssets(lease, {
					...reservation,
					submissionId: getActiveTwapReservationId(9),
					intentKey: "running-twap",
					exclusiveAssetLock: false,
				});
				reserveOrderAssets(lease, {
					...reservation,
					submissionId: "other-tab-submission",
					intentKey: "other-tab-intent",
					exclusiveAssetLock: true,
				});
			},
		);

		await act(async () => {
			await expect(hookValue?.submitOrder(createParams(22, 1, true), CROSS_PERP_SUBMIT_OPTIONS)).resolves.toMatchObject(
				{ state: "blocked" },
			);
		});

		expect(mutateAsync).not.toHaveBeenCalled();
	});

	it("fails before the SDK call when pending submission persistence cannot be verified", async () => {
		const nativeSetItem = Storage.prototype.setItem;
		const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key.startsWith("hl-pending-orders-v1:submission:")) return;
			return nativeSetItem.call(this, key, value);
		});
		if (!hookValue) throw new Error("Expected tracked order hook");

		try {
			await act(async () => {
				await expect(hookValue?.submitOrder(createParams(25), CROSS_PERP_SUBMIT_OPTIONS)).rejects.toMatchObject({
					name: "OrderSubmissionFeedbackCause",
					feedback: { kind: "order-submission", code: "coordination-unavailable" },
				});
			});
		} finally {
			setItemSpy.mockRestore();
		}

		expect(mutateAsync).not.toHaveBeenCalled();
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [25])).toBe(false);
	});

	it("rejects immediately while another tab is submitting the same asset", async () => {
		let releaseOtherTab = () => {};
		let markOtherTabEntered = () => {};
		const otherTabGate = new Promise<void>((resolve) => {
			releaseOtherTab = resolve;
		});
		const otherTabEntered = new Promise<void>((resolve) => {
			markOtherTabEntered = resolve;
		});
		const otherTab = runWithOrderAssetLocks(
			{
				env: "Mainnet",
				owner: "0x1111111111111111111111111111111111111111",
				assetIds: [23],
			},
			async () => {
				markOtherTabEntered();
				await otherTabGate;
			},
		);
		await otherTabEntered;

		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(23), CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("blocked");
		expect(mutateAsync).not.toHaveBeenCalled();
		releaseOtherTab();
		await otherTab;
	});

	it("blocks a same-hook double submit and reports coordination as pending", async () => {
		let resolveRequest: ((value: unknown) => void) | undefined;
		const request = new Promise<unknown>((resolve) => {
			resolveRequest = resolve;
		});
		mutateAsync.mockReturnValueOnce(request);
		if (!hookValue) throw new Error("Expected tracked order hook");

		let firstPromise: ReturnType<typeof hookValue.submitOrder> | undefined;
		await act(async () => {
			firstPromise = hookValue?.submitOrder(createParams(24), CROSS_PERP_SUBMIT_OPTIONS);
			await Promise.resolve();
		});
		expect(hookValue?.isPending).toBe(true);

		const duplicate = await hookValue.submitOrder(createParams(24), CROSS_PERP_SUBMIT_OPTIONS);
		expect(duplicate).toEqual({ state: "blocked" });
		expect(mutateAsync).toHaveBeenCalledTimes(1);

		if (!resolveRequest || !firstPromise) throw new Error("Expected pending exchange request");
		resolveRequest({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 24 } }] } },
		});
		await act(async () => {
			await firstPromise;
		});
		expect(hookValue?.isPending).toBe(false);
	});

	it("accepts a complete exchange response without creating reconciliation state", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 1 } }] } },
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(8), CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("confirmed");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [8])).toBe(false);
	});

	it("keeps a confirmed exchange result when its presentation callback fails", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 1 } }] } },
		});
		const onResponse = vi.fn(() => {
			throw new Error("Presentation unavailable");
		});
		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(38), { ...CROSS_PERP_SUBMIT_OPTIONS, onResponse }),
			).resolves.toMatchObject({ state: "confirmed" });
		});
		expect(onResponse).toHaveBeenCalledOnce();
		expect(mutateAsync).toHaveBeenCalledOnce();
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [38])).toBe(false);
	});

	it("retains reconciliation and blocks resending when an API-response presentation callback fails", async () => {
		mutateAsync.mockRejectedValueOnce(
			createForeignApiRequestError({
				status: "ok",
				response: { type: "order", data: { statuses: [{ resting: { oid: 39 } }] } },
			}),
		);
		const onResponse = vi.fn(() => {
			throw new Error("Presentation unavailable");
		});
		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(39, 1, true), { ...EXCLUSIVE_FILLED_SUBMIT_OPTIONS, onResponse }),
			).resolves.toMatchObject({ state: "reconciling" });
		});
		expect(onResponse).toHaveBeenCalledOnce();
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [39])).toBe(true);
		await act(async () => {
			await expect(hookValue?.submitOrder(createParams(39, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS)).resolves.toEqual(
				{ state: "blocked" },
			);
		});
		expect(mutateAsync).toHaveBeenCalledOnce();
	});

	it("persists execution feedback from the response callback before reconciliation", async () => {
		const queueId = addOrderQueueItem({
			owner: "0x1111111111111111111111111111111111111111",
			env: "Mainnet",
			market: "HYPE",
			quoteToken: "USDC",
			status: "pending",
		});
		const execution = {
			evidence: "exchange-response",
			filledSize: "0.4",
			requestedSize: "2",
			averagePrice: "99",
			orderIds: [40],
			completeness: "partial",
		} as const;
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "0.4", avgPx: "99", oid: 40 } }, {}] } },
		});
		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(40, 2), {
					...CROSS_PERP_SUBMIT_OPTIONS,
					queueId,
					onResponse: (_response, orders) => {
						expect(orders).toBe(mutateAsync.mock.calls[0]?.[0].orders);
						expect(orders[0]?.c).toMatch(/^0x[a-f0-9]{32}$/);
						updateOrderQueueItem(queueId, { execution: { ...execution, orderIds: [40] } });
					},
				}),
			).resolves.toMatchObject({ state: "reconciling" });
		});
		expect(createPendingOrderStore(window.localStorage).getState().submissions[0].feedback).toMatchObject({
			market: "HYPE",
			quoteToken: "USDC",
			execution,
		});
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [40])).toBe(true);
	});

	describe.each(["accepted", "filled"] as const)("a reply naming client order IDs in %s mode", (confirmationMode) => {
		async function submitTwo(reply: (cloids: string[]) => (string | undefined)[], delivery: "returned" | "SDK error") {
			mutateAsync.mockImplementationOnce(async (params: TrackedOrderParams) => {
				const cloids = reply(params.orders.map((order) => String(order.c)));
				const statuses: unknown[] = cloids.map((cloid, index) => ({
					filled: { totalSz: "1", avgPx: "10", oid: index + 1, cloid },
				}));
				if (delivery === "SDK error") statuses[1] = { error: "Rejected" };
				const response = { status: "ok", response: { type: "order", data: { statuses } } };
				if (delivery === "SDK error") throw new ApiRequestError(response as never);
				return response;
			});
			const submission = hookValue?.submitOrder(createParams(42, 2), {
				...CROSS_PERP_SUBMIT_OPTIONS,
				confirmationMode,
			});
			let result: unknown;
			await act(async () => {
				result = await submission?.catch((error: unknown) => error);
			});
			return result;
		}

		it.each([
			["swapped between two orders", "returned", (cloids: string[]) => [cloids[1], cloids[0]]],
			["of another order in one position", "returned", (cloids: string[]) => [cloids[0], `0x${"ab".repeat(16)}`]],
			["of another order beside a rejection", "SDK error", () => [`0x${"ab".repeat(16)}`, undefined]],
		] as const)("keeps the batch in reconciliation for IDs %s", async (_label, delivery, reply) => {
			expect(await submitTwo(reply, delivery)).toMatchObject({ state: "reconciling" });
			expect(hasPendingOrderForAssets("Mainnet", exchangeSession.clientKey, [42])).toBe(true);
		});

		it.each([
			["matching", (cloids: string[]) => cloids],
			["omitted", () => [undefined, undefined]],
			["omitted in one position", (cloids: string[]) => [cloids[0], undefined]],
		])("confirms the batch for %s IDs", async (_label, reply) => {
			expect(await submitTwo(reply, "returned")).toMatchObject({ state: "confirmed" });
			expect(hasPendingOrderForAssets("Mainnet", exchangeSession.clientKey, [42])).toBe(false);
		});
	});

	it("persists that the old TP/SL was cancelled before a replacement whose reply is lost", async () => {
		const queueId = addOrderQueueItem({
			owner: "0x1111111111111111111111111111111111111111",
			env: "Mainnet",
			market: "HYPE",
			existingTpSlCancelled: true,
			status: "pending",
		});
		mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(41, 1, true), { ...CROSS_PERP_SUBMIT_OPTIONS, queueId }),
			).resolves.toMatchObject({ state: "reconciling" });
		});

		expect(createPendingOrderStore(window.localStorage).getState().submissions[0]).toMatchObject({
			queueId,
			feedback: { market: "HYPE", existingTpSlCancelled: true },
		});
	});

	it("resolves a valid partial IOC response immediately without leaving a later cancellation to reconcile", async () => {
		const queueId = addOrderQueueItem({
			owner: "0x1111111111111111111111111111111111111111",
			env: "Mainnet",
			market: "HYPE",
			status: "pending",
		});
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "0.4", avgPx: "99", oid: 41 } }] } },
		});
		const params = createParams(41);
		await act(async () => {
			await expect(
				hookValue?.submitOrder(
					{ ...params, orders: params.orders.map((order) => ({ ...order, t: { limit: { tif: "Ioc" } } })) },
					{
						...CROSS_PERP_SUBMIT_OPTIONS,
						queueId,
						onResponse: (response, orders) => {
							const execution = getOrderExecutionSummary(orders, response, 1);
							expect(execution).toMatchObject({
								filledSize: "0.4",
								completeness: "partial",
								partialIoc: { cloid: orders[0].c, orderId: 41 },
							});
							updateOrderQueueItem(queueId, { execution });
						},
					},
				),
			).resolves.toMatchObject({ state: "confirmed" });
		});
		expect(createPendingOrderStore(window.localStorage).getState().submissions).toHaveLength(0);
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [41])).toBe(false);
		expect(
			getPendingOrderActions().resolve(
				"Mainnet",
				"0x1111111111111111111111111111111111111111",
				mutateAsync.mock.calls[0][0].orders[0].c,
				"canceled",
			),
		).toBeNull();
	});

	it("reconciles a same-length response whose child status is malformed", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{}] } },
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(29), CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("reconciling");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [29])).toBe(true);
	});

	it("persists the cloid before awaiting the exchange response", async () => {
		let resolveRequest: ((value: unknown) => void) | undefined;
		const request = new Promise<unknown>((resolve) => {
			resolveRequest = resolve;
		});
		mutateAsync.mockReturnValueOnce(request);
		if (!hookValue) throw new Error("Expected tracked order hook");
		const trackedOrder = hookValue;

		let submitPromise!: ReturnType<typeof trackedOrder.submitOrder>;
		act(() => {
			submitPromise = trackedOrder.submitOrder(createParams(10), CROSS_PERP_SUBMIT_OPTIONS);
		});
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [10])).toBe(true);

		if (!resolveRequest) throw new Error("Expected pending exchange request");
		resolveRequest({
			status: "ok",
			response: { type: "order", data: { statuses: [{ resting: { oid: 1 } }] } },
		});
		let result: Awaited<typeof submitPromise> | undefined;
		await act(async () => {
			result = await submitPromise;
		});

		expect(result?.state).toBe("confirmed");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [10])).toBe(false);
	});

	it("keeps a complete resting response pending in filled confirmation mode", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ resting: { oid: 11 } }] } },
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(20, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("reconciling");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [20])).toBe(true);
	});

	it("confirms and releases a filled response in filled confirmation mode", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 12 } }] } },
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(21, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("confirmed");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [21])).toBe(false);
	});

	it("rejects an incomplete filled size without leaving the asset locked", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "0.4", avgPx: "10", oid: 13 } }] } },
		});
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(26, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS),
			).rejects.toMatchObject({
				name: "OrderBatchResolutionError",
				resolution: { status: "rejected", acceptedCount: 0, rejectedCount: 1, totalCount: 1 },
			});
		});

		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [26])).toBe(false);
	});

	it("keeps a mixed error and non-terminal child pending in filled confirmation mode", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: {
				type: "order",
				data: { statuses: [{ resting: { oid: 14 } }, { error: "Rejected" }] },
			},
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(27, 2, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("reconciling");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [27])).toBe(true);
	});

	it("retains a fully filled response when the caller cannot confirm final account state", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 15 } }] } },
		});
		const finalConfirmation = vi.fn().mockResolvedValue(false);
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(28, 1, true), {
				...EXCLUSIVE_FILLED_SUBMIT_OPTIONS,
				finalConfirmation,
			});
		});

		expect(finalConfirmation).toHaveBeenCalledOnce();
		expect(result?.state).toBe("reconciling");
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [28])).toBe(true);
	});

	it("reconciles a batch when the response omits any child status", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: ["waitingForFill"] } },
		});
		let result: Awaited<ReturnType<NonNullable<typeof hookValue>["submitOrder"]>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(9, 2), CROSS_PERP_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("reconciling");
		expect(mutateAsync.mock.calls[0]?.[0].orders).toHaveLength(2);
		expect(new Set(mutateAsync.mock.calls[0]?.[0].orders.map((order: { c: string }) => order.c)).size).toBe(2);
	});

	it("surfaces a definitive HTTP rejection without leaving the market blocked", async () => {
		const error = new HttpRequestError({ response: new Response("bad request", { status: 400 }) });
		mutateAsync.mockRejectedValueOnce(error);
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await expect(hookValue?.submitOrder(createParams(11), CROSS_PERP_SUBMIT_OPTIONS)).rejects.toBe(error);
		});

		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [11])).toBe(false);
	});

	it("treats HTTP 429 as a definitive rejection without leaving the market blocked", async () => {
		const error = new HttpRequestError({ response: new Response("rate limited", { status: 429 }) });
		mutateAsync.mockRejectedValueOnce(error);
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await expect(hookValue?.submitOrder(createParams(14), CROSS_PERP_SUBMIT_OPTIONS)).rejects.toBe(error);
		});

		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [14])).toBe(false);
	});

	it("allows a different reduce-only intent while an entry order for the asset is unresolved", async () => {
		mutateAsync
			.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }))
			.mockResolvedValueOnce({
				status: "ok",
				response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 2 } }] } },
			});
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await hookValue?.submitOrder(createParams(15), CROSS_PERP_SUBMIT_OPTIONS);
		});
		let closeResult: Awaited<ReturnType<typeof hookValue.submitOrder>> | undefined;
		await act(async () => {
			closeResult = await hookValue?.submitOrder(createParams(15, 1, true), ISOLATED_SUBMIT_OPTIONS);
		});

		expect(closeResult?.state).toBe("confirmed");
		expect(mutateAsync).toHaveBeenCalledTimes(2);
	});

	it("blocks an exclusive submission behind any ordinary pending order for the asset", async () => {
		mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await hookValue?.submitOrder(createParams(16), CROSS_PERP_SUBMIT_OPTIONS);
		});
		let exclusiveResult: Awaited<ReturnType<typeof hookValue.submitOrder>> | undefined;
		await act(async () => {
			exclusiveResult = await hookValue?.submitOrder(createParams(16, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS);
		});

		expect(exclusiveResult?.state).toBe("blocked");
		expect(mutateAsync).toHaveBeenCalledTimes(1);
	});

	it("blocks a later reduce-only submission behind an exclusive pending order for the asset", async () => {
		mutateAsync.mockRejectedValueOnce(new HttpRequestError({ detail: "Request timed out after 10000 ms" }));
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await hookValue?.submitOrder(createParams(17, 1, true), EXCLUSIVE_FILLED_SUBMIT_OPTIONS);
		});
		const differentReduceOnlyParams = createParams(17, 1, true);
		const differentReduceOnlyOrder = differentReduceOnlyParams.orders[0];
		if (!differentReduceOnlyOrder) throw new Error("Expected a reduce-only order");
		differentReduceOnlyOrder.p = "11";
		let reduceOnlyResult: Awaited<ReturnType<typeof hookValue.submitOrder>> | undefined;
		await act(async () => {
			reduceOnlyResult = await hookValue?.submitOrder(differentReduceOnlyParams, ISOLATED_SUBMIT_OPTIONS);
		});

		expect(reduceOnlyResult?.state).toBe("blocked");
		expect(mutateAsync).toHaveBeenCalledTimes(1);
	});

	it("reports mixed batch statuses as partial without leaving reconciliation state", async () => {
		const response = {
			status: "ok",
			response: {
				type: "order",
				data: { statuses: [{ resting: { oid: 1 } }, { error: "Order must have minimum value of $10." }] },
			},
		};
		mutateAsync.mockRejectedValueOnce(createForeignApiRequestError(response));
		if (!hookValue) throw new Error("Expected tracked order hook");

		let caught: unknown;
		await act(async () => {
			try {
				await hookValue?.submitOrder(createParams(12, 2), CROSS_PERP_SUBMIT_OPTIONS);
			} catch (error) {
				caught = error;
			}
		});

		expect(caught).toMatchObject({
			name: "OrderBatchResolutionError",
			resolution: { status: "partial", acceptedCount: 1, rejectedCount: 1, totalCount: 2 },
		});
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [12])).toBe(false);
	});

	it("reports a single batch prevalidation error as a definitive rejection", async () => {
		const response = {
			status: "ok",
			response: { type: "order", data: { statuses: [{ error: "Invalid order request" }] } },
		};
		mutateAsync.mockRejectedValueOnce(createForeignApiRequestError(response));
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await expect(hookValue?.submitOrder(createParams(13, 3), CROSS_PERP_SUBMIT_OPTIONS)).rejects.toMatchObject({
				resolution: { status: "rejected", acceptedCount: 0, rejectedCount: 3, totalCount: 3 },
			});
		});

		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [13])).toBe(false);
	});

	it("submits a non-reduce-only order for a forced-isolated HIP-3 market", async () => {
		mutateAsync.mockResolvedValueOnce({
			status: "ok",
			response: { type: "order", data: { statuses: [{ filled: { totalSz: "1", avgPx: "10", oid: 3 } }] } },
		});
		if (!hookValue) throw new Error("Expected tracked order hook");

		let result: Awaited<ReturnType<typeof hookValue.submitOrder>> | undefined;
		await act(async () => {
			result = await hookValue?.submitOrder(createParams(120_031), ISOLATED_SUBMIT_OPTIONS);
		});

		expect(result?.state).toBe("confirmed");
		expect(mutateAsync).toHaveBeenCalledOnce();
		expect(mutateAsync.mock.calls[0]?.[0].orders[0]).toMatchObject({ a: 120_031, r: false });
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [120_031])).toBe(false);
	});

	it("rejects a caller that labels a perp asset as spot", async () => {
		if (!hookValue) throw new Error("Expected tracked order hook");

		await act(async () => {
			await expect(
				hookValue?.submitOrder(createParams(18), { riskContext: { marketKind: "spot" } }),
			).rejects.toMatchObject({
				name: "OrderSubmissionFeedbackCause",
				feedback: { kind: "order-submission", code: "market-context-mismatch" },
			});
		});

		expect(mutateAsync).not.toHaveBeenCalled();
		expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [18])).toBe(false);
	});
	describe("click deadline inside the asset lock (ADR 0053)", () => {
		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			[16_000, 0],
			[14_000, 1],
		])("when the asset lock is granted %i ms after the call, queues the order %i times", async (waitMs, calls) => {
			vi.useFakeTimers({ toFake: ["Date"] });
			const lock = installDelayedAvailableLockManager();
			mutateAsync.mockResolvedValue({
				status: "ok",
				response: { type: "order", data: { statuses: [{ resting: { oid: 1 } }] } },
			});
			if (!hookValue) throw new Error("Expected tracked order hook");

			const submission = hookValue.submitOrder(createParams(31), CROSS_PERP_SUBMIT_OPTIONS);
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

			expect(mutateAsync).toHaveBeenCalledTimes(calls);
			if (calls === 0) {
				expect(outcome).toMatchObject({ error: { name: "ExchangeActionDeadlineError" } });
				expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [31])).toBe(false);
			} else {
				expect(outcome).toMatchObject({ value: { state: "confirmed" } });
			}
		});

		it("holds the order to the caller's deadline instead of starting a new one", async () => {
			mutateAsync.mockResolvedValue({
				status: "ok",
				response: { type: "order", data: { statuses: [{ resting: { oid: 1 } }] } },
			});
			if (!hookValue) throw new Error("Expected tracked order hook");
			const deadline = startExchangeActionDeadline();
			if (deadline.current) deadline.current.queuedAt -= 16_000;

			await act(async () => {
				await expect(
					hookValue?.submitOrder(createParams(32), { ...CROSS_PERP_SUBMIT_OPTIONS, deadline }),
				).rejects.toMatchObject({ name: "ExchangeActionDeadlineError" });
			});

			expect(mutateAsync).not.toHaveBeenCalled();
			expect(hasPendingOrderForAssets("Mainnet", "0x1111111111111111111111111111111111111111", [32])).toBe(false);
		});
	});
});

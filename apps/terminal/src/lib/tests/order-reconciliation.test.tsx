// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderReconciliation } from "@/components/trade/order-reconciliation";
import { STORAGE_KEYS } from "@/config/app";
import {
	ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	ORDER_RECONCILIATION_MAX_AGE_MS,
	type OrderProcessingStatus,
} from "@/domain/trade/order-tracking";
import { getNumberFormatters } from "@/lib/format";
import { settleModifyReceipt } from "@/lib/trade/modify-receipt";
import { getOrderNotificationCopy } from "@/lib/trade/order-notification-copy";
import { settlePartialOrderCancellation } from "@/lib/trade/pending-trading-action-feedback";
import {
	getPositionMarketCloseActions,
	getPositionMarketCloseModal,
	type PositionMarketCloseRef,
} from "@/stores/use-global-modal-store";
import {
	addOrderQueueItem,
	dismissOrderQueueItem,
	getOrderQueueItem,
	type OrderQueueItem,
	updateOrderQueueItem,
	useOrderQueue,
	useOrderQueueActions,
} from "@/stores/use-order-queue-store";
import {
	createPendingOrderStore,
	getPendingOrderActions,
	hasPendingOrderForAssets,
	type PendingOrderOrigin,
} from "@/stores/use-pending-order-store";
import {
	getPendingTradingActionActions,
	getPendingTradingActionSnapshot,
	modificationTargetsOid,
	TRADING_ACTION_CONFIRMATION_TIMEOUT_MS,
} from "@/stores/use-pending-trading-action-store";

let queueItems: OrderQueueItem[] = [];
let queueActions: ReturnType<typeof useOrderQueueActions> | null = null;

function OrderQueueProbe() {
	queueItems = useOrderQueue();
	queueActions = useOrderQueueActions();
	return null;
}

function createReconciliation() {
	return createElement(Fragment, null, createElement(OrderReconciliation), createElement(OrderQueueProbe));
}

function findQueueForAsset(assetId: number) {
	return queueItems.find((item) => item.children?.some((child) => child.assetId === assetId));
}

function expectActionFeedback(id: string, status: OrderQueueItem["status"], message: string) {
	const item = getOrderQueueItem(`pending-trading-action:${id}`);
	expect(item?.status).toBe(status);
	expect(item?.message ? i18n._(item.message) : null).toBe(message);
}

const USER = "0x1111111111111111111111111111111111111111" as const;
const POSITION: PositionMarketCloseRef = {
	coin: "BTC",
	dex: "",
	assetId: 0,
	szDecimals: 4,
	signedPositionSize: "1",
	markPx: "100000",
	marginMode: "cross",
};

function modifyResponse(statuses: unknown) {
	return { status: "ok", response: { type: "order", data: { statuses } } };
}

const mocks = vi.hoisted(() => ({
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	infoOrderStatus: vi.fn(),
	successToast: vi.fn(),
	warningToast: vi.fn(),
	infoToast: vi.fn(),
	errorToast: vi.fn(),
	dismissToast: vi.fn(),
	orderUpdatesData: undefined as
		| Array<{ order: { cloid?: `0x${string}` }; status: OrderProcessingStatus; statusTimestamp?: number }>
		| undefined,
	openOrdersData: undefined as
		| { orders: Array<{ oid: number; sz: string; triggerPx: string; limitPx?: string }> }
		| undefined,
	openOrdersLastMessageAt: undefined as number | undefined,
	openOrdersMonotonicLastMessageAt: undefined as number | undefined,
}));

vi.mock("sonner", () => ({
	toast: {
		success: mocks.successToast,
		warning: mocks.warningToast,
		info: mocks.infoToast,
		error: mocks.errorToast,
		dismiss: mocks.dismissToast,
	},
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: mocks.clientKey, env: mocks.env, info: { orderStatus: mocks.infoOrderStatus } }),
	useSubscription: (method: string) =>
		method === "openOrders"
			? {
					data: mocks.openOrdersData,
					status: "active",
					isStale: false,
					lastMessageAt: mocks.openOrdersLastMessageAt,
					monotonicLastMessageAt: mocks.openOrdersMonotonicLastMessageAt,
				}
			: { data: mocks.orderUpdatesData },
}));

describe("OrderReconciliation", () => {
	let container: HTMLDivElement;
	let root: Root;

	function clearMarketCloseSession() {
		const session = getPositionMarketCloseModal();
		if (!session) return;
		const actions = getPositionMarketCloseActions();
		actions.updatePhase(session.sessionId, "reconciling");
		actions.close(session.sessionId);
	}

	function openReconcilingMarketCloseSession(): string {
		const actions = getPositionMarketCloseActions();
		const sessionId = actions.open(POSITION, { owner: USER, env: "Mainnet" });
		if (!sessionId) throw new Error("Expected market close session");
		actions.updatePhase(sessionId, "reconciling");
		return sessionId;
	}

	beforeEach(() => {
		clearMarketCloseSession();
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-07-21T00:00:00Z"));
		mocks.infoOrderStatus.mockReset();
		mocks.successToast.mockReset();
		mocks.warningToast.mockReset();
		mocks.infoToast.mockReset();
		mocks.errorToast.mockReset();
		mocks.dismissToast.mockReset();
		mocks.clientKey = USER;
		mocks.env = "Mainnet";
		mocks.orderUpdatesData = undefined;
		mocks.openOrdersData = undefined;
		mocks.openOrdersLastMessageAt = undefined;
		mocks.openOrdersMonotonicLastMessageAt = undefined;
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		getPendingTradingActionActions().reset();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		clearMarketCloseSession();
		act(() => {
			for (const item of queueItems) queueActions?.removeOrder(item.id);
			root.unmount();
		});
		queueItems = [];
		queueActions = null;
		container.remove();
		vi.useRealTimers();
	});

	it("resolves a tracked cloid from the authenticated user's order updates", () => {
		const cloid = "0x00000000000000000000000000000001" as const;
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "market-order",
			children: [{ assetId: 7, cloid }],
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "open" }];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [7])).toBe(false);
		expect(findQueueForAsset(7)).toMatchObject({ owner: USER, env: "Mainnet", status: "success", outcome: "resting" });
		expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("retains a filled-confirmation lock until an open market close becomes filled", () => {
		const cloid = "0x00000000000000000000000000000041" as const;
		const sessionId = openReconcilingMarketCloseSession();
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "market-close",
			exclusiveAssetLock: true,
			confirmationMode: "filled",
			origin: { type: "positionMarketClose", sessionId },
			children: [{ assetId: 41, cloid }],
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "open" }];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [41])).toBe(true);
		expect(getPositionMarketCloseModal()?.phase).toBe("reconciling");
		expect(mocks.successToast).not.toHaveBeenCalled();

		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];
		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [41])).toBe(false);
		expect(findQueueForAsset(41)).toMatchObject({ status: "success", outcome: "filled" });
		expect(getPositionMarketCloseModal()).toBeNull();
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("releases a rejected reconciled market close session", () => {
		const cloid = "0x00000000000000000000000000000042" as const;
		const sessionId = openReconcilingMarketCloseSession();
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "market-close-rejected",
			exclusiveAssetLock: true,
			confirmationMode: "filled",
			origin: { type: "positionMarketClose", sessionId },
			children: [{ assetId: 42, cloid }],
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "rejected" }];

		act(() => root.render(createReconciliation()));

		expect(getPositionMarketCloseModal()).toBeNull();
		expect(mocks.errorToast).not.toHaveBeenCalled();
		expect(findQueueForAsset(42)?.status).toBe("failed");
	});

	it("warns when an accepted market close is later canceled instead of reporting a placement rejection", () => {
		const cloid = "0x00000000000000000000000000000043" as const;
		const sessionId = openReconcilingMarketCloseSession();
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "market-close-canceled",
			exclusiveAssetLock: true,
			confirmationMode: "filled",
			origin: { type: "positionMarketClose", sessionId },
			children: [{ assetId: 43, cloid }],
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "marginCanceled" }];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [43])).toBe(false);
		expect(mocks.warningToast).not.toHaveBeenCalled();
		expect(findQueueForAsset(43)).toMatchObject({ status: "canceled", error: { code: "accepted-orders-canceled" } });
		expect(getPositionMarketCloseModal()).toBeNull();
	});

	it("consumes a batch child update only once while other children remain pending", () => {
		const firstCloid = "0x00000000000000000000000000000011" as const;
		const secondCloid = "0x00000000000000000000000000000012" as const;
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "scale-order",
			children: [
				{ assetId: 9, cloid: firstCloid },
				{ assetId: 9, cloid: secondCloid },
			],
		});
		mocks.orderUpdatesData = [{ order: { cloid: firstCloid }, status: "open" }];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [9])).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("reports a reconciled batch as partial when only some children were accepted", () => {
		const firstCloid = "0x00000000000000000000000000000021" as const;
		const secondCloid = "0x00000000000000000000000000000022" as const;
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "scale-order",
			children: [
				{ assetId: 9, cloid: firstCloid },
				{ assetId: 9, cloid: secondCloid },
			],
		});
		mocks.orderUpdatesData = [
			{ order: { cloid: firstCloid }, status: "open" },
			{ order: { cloid: secondCloid }, status: "rejected" },
		];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [9])).toBe(false);
		expect(findQueueForAsset(9)).toMatchObject({ status: "partial", acceptedCount: 1, totalCount: 2 });
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(mocks.warningToast).not.toHaveBeenCalled();
	});

	it("queries order status with the authenticated user and resolves a filled order", async () => {
		const cloid = "0x00000000000000000000000000000002" as const;
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "limit-order",
			children: [{ assetId: 8, cloid }],
		});
		mocks.infoOrderStatus.mockResolvedValue({ status: "order", order: { status: "filled", order: {} } });

		act(() => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(3_000));

		expect(mocks.infoOrderStatus).toHaveBeenCalledWith({ user: USER, oid: cloid });
		expect(hasPendingOrderForAssets("Mainnet", USER, [8])).toBe(false);
		expect(findQueueForAsset(8)).toMatchObject({ status: "success", outcome: "filled" });
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("close-all-reconciliation-ignores-late-older-rest-state", async () => {
		const first = "0x00000000000000000000000000000071" as const;
		const second = "0x00000000000000000000000000000072" as const;
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "close-all",
			exclusiveAssetLock: true,
			confirmationMode: "filled",
			children: [
				{ assetId: 71, cloid: first },
				{ assetId: 72, cloid: second },
			],
		});
		let answerFirst: ((value: unknown) => void) | undefined;
		mocks.infoOrderStatus.mockImplementation(({ oid }: { oid: string }) =>
			oid === first
				? new Promise((resolve) => {
						answerFirst = resolve;
					})
				: Promise.resolve({ status: "order", order: { status: "open", statusTimestamp: 90, order: {} } }),
		);

		act(() => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(3_000));
		expect(answerFirst).toBeDefined();

		mocks.orderUpdatesData = [{ order: { cloid: first }, status: "filled", statusTimestamp: 200 }];
		act(() => root.render(createReconciliation()));
		mocks.orderUpdatesData = [];
		act(() => root.render(createReconciliation()));
		await act(async () => {
			answerFirst?.({ status: "order", order: { status: "open", statusTimestamp: 100, order: {} } });
		});

		mocks.orderUpdatesData = [{ order: { cloid: second }, status: "filled", statusTimestamp: 300 }];
		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [71, 72])).toBe(false);
		expect(findQueueForAsset(71)).toMatchObject({ status: "success", outcome: "filled" });
	});

	it("keeps unknown orders pending and limits each polling pass", async () => {
		const children = Array.from({ length: 5 }, (_, index) => ({
			assetId: 20 + index,
			cloid: `0x${String(index + 3).padStart(32, "0")}` as `0x${string}`,
		}));
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "scale-order",
			children,
		});
		mocks.infoOrderStatus.mockResolvedValue({ status: "unknownOid" });

		act(() => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(3_000));

		expect(mocks.infoOrderStatus).toHaveBeenCalledTimes(3);
		expect(
			hasPendingOrderForAssets(
				"Mainnet",
				USER,
				children.map((child) => child.assetId),
			),
		).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("stops polling, releases the asset lock, and warns when confirmation times out", () => {
		const sessionId = openReconcilingMarketCloseSession();
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "unknown-order",
			origin: { type: "positionMarketClose", sessionId },
			children: [{ assetId: 30, cloid: "0x00000000000000000000000000000030" }],
		});
		vi.setSystemTime(submission.createdAt + ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		act(() => root.render(createReconciliation()));

		expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
		expect(hasPendingOrderForAssets("Mainnet", USER, [30])).toBe(false);
		expect(findQueueForAsset(30)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			status: "unconfirmed",
			error: { code: "status-unconfirmed" },
		});
		expect(mocks.warningToast).not.toHaveBeenCalled();
		expect(getPositionMarketCloseModal()).toBeNull();
	});

	it("releases the local lock while the wallet is disconnected when there are no Web Locks", () => {
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "disconnected-order",
			children: [{ assetId: 32, cloid: "0x00000000000000000000000000000032" }],
		});
		mocks.clientKey = "disconnected";
		vi.setSystemTime(submission.createdAt + ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [32])).toBe(false);
		expect(findQueueForAsset(32)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			status: "unconfirmed",
			error: { code: "status-unconfirmed" },
		});
		expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
		expect(mocks.warningToast).not.toHaveBeenCalled();
	});

	it("accepts a late order update after the local hard lock has been released", () => {
		const cloid = "0x00000000000000000000000000000031" as const;
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "late-order",
			children: [{ assetId: 31, cloid }],
		});
		getPendingOrderActions().markUnconfirmed(submission.id, submission.createdAt + 1);
		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];

		act(() => root.render(createReconciliation()));

		expect(hasPendingOrderForAssets("Mainnet", USER, [31])).toBe(false);
		expect(findQueueForAsset(31)).toMatchObject({ status: "success", outcome: "filled" });
		expect(findQueueForAsset(31)?.error).toBeUndefined();
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("keeps a dismissed timeout hidden across unrelated pending changes until its late result arrives", () => {
		const cloid = "0x00000000000000000000000000000071" as const;
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "dismissed-timeout",
			children: [{ assetId: 71, cloid }],
		});
		getPendingOrderActions().markUnconfirmed(submission.id, submission.createdAt + 1);
		act(() => root.render(createReconciliation()));
		const queueId = `reconcile-${submission.id}`;
		expect(getOrderQueueItem(queueId)?.status).toBe("unconfirmed");
		act(() => dismissOrderQueueItem(queueId));
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: true });

		act(() => {
			getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "unrelated-order",
				children: [{ assetId: 72, cloid: "0x00000000000000000000000000000072" }],
			});
		});
		expect(findQueueForAsset(72)?.status).toBe("confirming");
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: true });
		expect(queueItems.filter((item) => !item.dismissed).map((item) => item.id)).not.toContain(queueId);

		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "success", outcome: "filled", dismissed: false });
		expect(queueItems.filter((item) => !item.dismissed).map((item) => item.id)).toContain(queueId);
		expect(getOrderQueueItem(queueId)?.error).toBeUndefined();
	});

	it("shows a confirming notification as unconfirmed once another tab marks the submission unconfirmed when there are no Web Locks", () => {
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "marked-elsewhere-without-locks",
			children: [{ assetId: 73, cloid: "0x00000000000000000000000000000073" }],
		});
		act(() => root.render(createReconciliation()));
		const queueId = `reconcile-${submission.id}`;
		expect(getOrderQueueItem(queueId)?.status).toBe("confirming");

		const otherTab = createPendingOrderStore(window.localStorage);
		expect(otherTab.getState().actions.markUnconfirmed(submission.id, Date.now())?.unconfirmedAt).toBe(Date.now());
		act(() => {
			window.dispatchEvent(
				new StorageEvent("storage", {
					key: `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${USER}:${submission.id}`,
				}),
			);
		});

		expect(getOrderQueueItem(queueId)).toMatchObject({
			status: "unconfirmed",
			error: { code: "status-unconfirmed" },
			children: [{ assetId: 73, status: "unknown" }],
		});
		expect(getOrderQueueItem(queueId)?.dismissed).toBeFalsy();
	});

	it("restores an old pending record without inventing market or size metadata", () => {
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "restored-order",
			children: [{ assetId: 61, cloid: "0x00000000000000000000000000000061" }],
		});

		act(() => root.render(createReconciliation()));

		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			operation: "order",
			status: "confirming",
			totalCount: 1,
			children: [{ assetId: 61, status: "pending" }],
		});
		expect(findQueueForAsset(61)?.market).toBeUndefined();
		expect(findQueueForAsset(61)?.size).toBeUndefined();
	});

	describe("a position TP/SL replacement whose placement reply was lost", () => {
		const cloid = "0x00000000000000000000000000000064" as const;
		const NOT_PLACED = "The existing TP/SL was cancelled, but the new TP/SL was not placed.";

		function reconcile(existingTpSlCancelled: boolean | undefined, status: OrderProcessingStatus, reloaded = false) {
			const feedback = { title: { id: "tpsl-title", message: "Position TP/SL" }, market: "BTC", existingTpSlCancelled };
			const queueId = reloaded
				? "tpsl-replacement"
				: addOrderQueueItem({ ...feedback, owner: USER, env: "Mainnet", status: "confirming" });
			getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "position-tpsl",
				queueId,
				exclusiveAssetLock: true,
				feedback,
				children: [{ assetId: 64, cloid }],
			});
			mocks.orderUpdatesData = [{ order: { cloid }, status }];
			act(() => root.render(createReconciliation()));
			const item = getOrderQueueItem(queueId);
			if (!item) throw new Error("Expected the TP/SL notification");
			expect(hasPendingOrderForAssets("Mainnet", USER, [64])).toBe(false);
			return { item, copy: getOrderNotificationCopy(item, (descriptor) => i18n._(descriptor), getNumberFormatters()) };
		}

		it.each([
			{ status: "reduceOnlyRejected", reloaded: false },
			{ status: "badTriggerPxRejected", reloaded: false },
			{ status: "reduceOnlyRejected", reloaded: true },
		] as const)("says the old TP/SL is gone when it is found $status (after a reload: $reloaded)", (found) => {
			const { item, copy } = reconcile(true, found.status, found.reloaded);

			expect(item.status).toBe("failed");
			expect(JSON.stringify(copy)).toContain(NOT_PLACED);
			expect(JSON.stringify(copy)).toContain("The exchange did not accept the order.");
		});

		it.each([undefined, false])("keeps the general text when no TP/SL was cancelled first (%s)", (cancelled) => {
			const { item, copy } = reconcile(cancelled, "reduceOnlyRejected");

			expect(item.status).toBe("failed");
			expect(JSON.stringify(copy)).not.toContain(NOT_PLACED);
			expect(JSON.stringify(copy)).toContain("The exchange did not accept the order.");
		});

		it("does not claim the new TP/SL is missing when it is found resting", () => {
			const { item, copy } = reconcile(true, "open");

			expect(item.status).toBe("success");
			expect(JSON.stringify(copy)).not.toContain(NOT_PLACED);
		});
	});

	it("restores close-all metadata and updates each child without claiming positions are flat", () => {
		const firstCloid = "0x00000000000000000000000000000062" as const;
		const secondCloid = "0x00000000000000000000000000000063" as const;
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "restored-close-all",
			queueId: "restored-close-all-queue",
			confirmationMode: "filled",
			feedback: {
				operation: "close-all",
				countMode: "filled",
				children: [
					{ assetId: 62, market: "BTC", size: "1", status: "pending" },
					{ assetId: 63, market: "ETH", size: "2", status: "pending" },
				],
			},
			children: [
				{ assetId: 62, cloid: firstCloid },
				{ assetId: 63, cloid: secondCloid },
			],
		});
		mocks.orderUpdatesData = [{ order: { cloid: firstCloid }, status: "filled" }];

		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(submission.queueId)).toMatchObject({
			operation: "close-all",
			status: "confirming",
			children: [
				{ assetId: 62, market: "BTC", size: "1", status: "filled-unverified" },
				{ assetId: 63, market: "ETH", size: "2", status: "pending" },
			],
		});

		mocks.orderUpdatesData = [{ order: { cloid: secondCloid }, status: "rejected" }];
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(submission.queueId)).toMatchObject({
			status: "partial",
			countMode: "filled",
			acceptedCount: undefined,
			totalCount: undefined,
			positionsClosed: false,
			children: [
				{ assetId: 62, market: "BTC", status: "filled-unverified" },
				{ assetId: 63, market: "ETH", status: "rejected" },
			],
		});
		expect(mocks.warningToast).not.toHaveBeenCalled();
	});

	it("keeps a late response scoped to the originating account after switching accounts when there are no Web Locks", async () => {
		let settle!: (result: { status: "order"; order: { status: "filled"; order: object } }) => void;
		mocks.infoOrderStatus.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					settle = resolve;
				}),
		);
		const cloid = "0x00000000000000000000000000000064" as const;
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "account-switch-order",
			confirmationMode: "filled",
			children: [{ assetId: 64, cloid }],
		});
		act(() => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(3_000));
		expect(mocks.infoOrderStatus).toHaveBeenCalledExactlyOnceWith({ user: USER, oid: cloid });

		mocks.clientKey = "0x2222222222222222222222222222222222222222";
		act(() => root.render(createReconciliation()));
		await act(async () => {
			settle({ status: "order", order: { status: "filled", order: {} } });
		});

		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			status: "success",
			outcome: "filled",
		});
		expect(hasPendingOrderForAssets("Mainnet", USER, [64])).toBe(false);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(mocks.warningToast).not.toHaveBeenCalled();
	});

	it("retains existing queue metadata when a late confirmation clears an earlier timeout", () => {
		const cloid = "0x00000000000000000000000000000065" as const;
		const queueId = addOrderQueueItem({
			owner: USER,
			env: "Mainnet",
			market: "BTC",
			side: "sell",
			size: "1",
			operation: "market-close",
			status: "unconfirmed",
			error: "Old timeout",
			acceptedCount: 0,
			totalCount: 1,
		});
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "late-queue-update",
			queueId,
			confirmationMode: "filled",
			children: [{ assetId: 65, cloid }],
		});
		getPendingOrderActions().markUnconfirmed(submission.id, submission.createdAt + 1);
		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];

		act(() => root.render(createReconciliation()));

		expect(getOrderQueueItem(queueId)).toMatchObject({
			market: "BTC",
			side: "sell",
			size: "1",
			operation: "market-close",
			status: "success",
			outcome: "filled",
		});
		expect(getOrderQueueItem(queueId)?.error).toBeUndefined();
		expect(getOrderQueueItem(queueId)?.acceptedCount).toBeUndefined();
	});

	it("preserves known partial fills through a later filled status without inventing full quantity", () => {
		const cloid = "0x00000000000000000000000000000066" as const;
		const queueId = addOrderQueueItem({
			owner: USER,
			env: "Mainnet",
			operation: "close-all",
			status: "confirming",
			children: [{ assetId: 66, market: "BTC", size: "1.25", filledSize: "0.25", status: "partial" }],
		});
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "partially-filled-close",
			queueId,
			confirmationMode: "filled",
			children: [{ assetId: 66, cloid }],
		});
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(queueId)?.children?.[0]).toMatchObject({ status: "partial", filledSize: "0.25" });

		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(queueId)).toMatchObject({
			status: "partial",
			countMode: "filled",
			acceptedCount: 0,
			totalCount: 1,
			positionsClosed: false,
			children: [{ assetId: 66, size: "1.25", filledSize: "0.25", status: "partial" }],
		});
		expect(getOrderQueueItem(queueId)?.error).toBeUndefined();
	});

	it("restores an entry execution and never upgrades a known partial from a later status-only fill", () => {
		const cloid = "0x00000000000000000000000000000067" as const;
		const execution = {
			evidence: "exchange-response",
			filledSize: "0.4",
			requestedSize: "1",
			averagePrice: "99",
			orderIds: [67],
			completeness: "partial",
		} as const;
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "entry-partial",
			queueId: "entry-partial-queue",
			feedback: { market: "HYPE", quoteToken: "USDC", execution: { ...execution, orderIds: [67] } },
			children: [{ assetId: 67, cloid }],
		});
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(submission.queueId)).toMatchObject({
			status: "confirming",
			execution,
			quoteToken: "USDC",
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "filled" }];
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(submission.queueId)).toMatchObject({
			status: "partial",
			execution,
			positionsClosed: false,
		});
	});

	it("preserves a verified IOC partial fill when its remainder and attached order are canceled", () => {
		const mainCloid = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
		const tpCloid = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
		const execution = {
			evidence: "exchange-response" as const,
			filledSize: "0.4",
			requestedSize: "1",
			averagePrice: "99",
			orderIds: [70],
			completeness: "partial" as const,
			partialIoc: { cloid: mainCloid, orderId: 70, attachedCloids: [tpCloid] },
		};
		const submission = getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "ioc-partial-with-tp",
			feedback: { market: "HYPE", orderType: "market", execution },
			children: [
				{ assetId: 70, cloid: mainCloid },
				{ assetId: 70, cloid: tpCloid },
			],
		});
		mocks.orderUpdatesData = [
			{ order: { cloid: mainCloid }, status: "canceled" },
			{ order: { cloid: tpCloid }, status: "canceled" },
		];
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
			status: "partial",
			execution,
			acceptedCount: 1,
			totalCount: 2,
			positionsClosed: false,
			children: [{ status: "partial", size: "1", filledSize: "0.4" }, { status: "canceled" }],
		});
		expect(getOrderQueueItem(`reconcile-${submission.id}`)?.error).toBeUndefined();
	});

	it.each([
		{ mainStatus: "canceled", attachedStatus: "canceled", code: "accepted-orders-canceled" },
		{ mainStatus: "canceled", attachedStatus: "rejected", code: "batch-rejected" },
		{ mainStatus: "marginCanceled", attachedStatus: "open", code: "accepted-orders-canceled" },
	] as const)("keeps abnormal IOC batch outcomes (%j)", ({ mainStatus, attachedStatus, code }) => {
		const mainCloid = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
		const tpCloid = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "ioc-partial-with-failed-tp",
			feedback: {
				market: "HYPE",
				execution: {
					evidence: "exchange-response",
					filledSize: "0.4",
					requestedSize: "1",
					averagePrice: "99",
					orderIds: [71],
					completeness: "partial",
					partialIoc: { cloid: mainCloid, orderId: 71 },
				},
			},
			children: [
				{ assetId: 71, cloid: mainCloid },
				{ assetId: 71, cloid: tpCloid },
			],
		});
		mocks.orderUpdatesData = [
			{ order: { cloid: mainCloid }, status: mainStatus },
			{ order: { cloid: tpCloid }, status: attachedStatus },
		];
		act(() => root.render(createReconciliation()));
		expect(findQueueForAsset(71)).toMatchObject({ status: "partial", error: { code } });
	});

	it.each([
		undefined,
		{ cloid: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", orderId: 72 },
		{ cloid: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", orderId: 73 },
	])("does not infer normal IOC cancellation from missing or mismatched evidence (%j)", (partialIoc) => {
		const cloid = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "unverified-ioc-remainder",
			feedback: {
				market: "HYPE",
				orderType: "market",
				execution: {
					evidence: "exchange-response",
					filledSize: "0.4",
					requestedSize: "1",
					averagePrice: "99",
					orderIds: [72],
					completeness: "partial",
					partialIoc,
				},
			},
			children: [{ assetId: 72, cloid }],
		});
		mocks.orderUpdatesData = [{ order: { cloid }, status: "canceled" }];
		act(() => root.render(createReconciliation()));
		expect(findQueueForAsset(72)).toMatchObject({ status: "partial", error: { code: "accepted-orders-canceled" } });
	});

	it.each([
		{ knownPartialChild: false, confirmationMode: "accepted", secondStatus: "open", expected: "success" },
		{ knownPartialChild: true, confirmationMode: "filled", secondStatus: "filled", expected: "partial" },
		{ knownPartialChild: false, confirmationMode: "accepted", secondStatus: "canceled", expected: "partial" },
		{ knownPartialChild: false, confirmationMode: "accepted", secondStatus: "rejected", expected: "partial" },
	] as const)("separates Scale acceptance from fill completeness (%j)", (scenario) => {
		const firstCloid = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
		const secondCloid = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
		getPendingOrderActions().add({
			env: "Mainnet",
			user: USER,
			intentKey: "scale-accepted-partial-execution",
			confirmationMode: scenario.confirmationMode,
			feedback: {
				market: "HYPE",
				orderType: "scale",
				execution: {
					evidence: "exchange-response",
					filledSize: "0.4",
					requestedSize: "1",
					averagePrice: "99",
					orderIds: [73],
					completeness: "partial",
				},
				children: scenario.knownPartialChild
					? [
							{ assetId: 73, size: "0.5", filledSize: "0.4", status: "partial" },
							{ assetId: 73, status: "pending" },
						]
					: undefined,
			},
			children: [
				{ assetId: 73, cloid: firstCloid },
				{ assetId: 73, cloid: secondCloid },
			],
		});
		mocks.orderUpdatesData = [
			{ order: { cloid: firstCloid }, status: "filled" },
			{ order: { cloid: secondCloid }, status: scenario.secondStatus },
		];
		act(() => root.render(createReconciliation()));
		expect(findQueueForAsset(73)).toMatchObject({
			status: scenario.expected,
			execution: { completeness: "partial", filledSize: "0.4", requestedSize: "1" },
			positionsClosed: false,
		});
		if (scenario.expected === "success") expect(findQueueForAsset(73)?.error).toBeUndefined();
	});

	it("uses a fresh open-orders snapshot to confirm an update that arrived before the HTTP response", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 42,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		mocks.openOrdersData = { orders: [{ oid: 42, sz: "1", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now - 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow - 1;
		getPendingTradingActionActions().markModificationAwaiting(action.id, now, monotonicNow);

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(action.id, "success", "Modified");
	});

	it.each([
		["the requested price", "101", "success", "Modified"],
		[
			"a price changed elsewhere",
			"99",
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		],
		["the original price", "100", null, null],
	] as const)("reconciles a limit price modification against %s", (_case, limitPx, status, message) => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 44,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedLimitPx: "101",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationAwaiting(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 44, sz: "2", triggerPx: "0", limitPx }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		if (status === null) {
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
			return;
		}
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(action.id, status, message);
	});

	function claimAwaitingModification(
		oid: number,
		expectation: { expectedSize?: string; expectedLimitPx?: string },
		latest: { sz: string; limitPx: string },
	) {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			...expectation,
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationAwaiting(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid, triggerPx: "0", ...latest }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
		return action;
	}

	describe("modify_timeout_does_not_treat_old_order_fill_as_success (A-06)", () => {
		function claimSizeReduction(oid: number) {
			const now = Date.now();
			const monotonicNow = performance.now();
			const action = getPendingTradingActionActions().claimModification({
				env: "Mainnet",
				owner: USER,
				oid,
				originalSize: "10",
				originalOrigSz: "10",
				originalTriggerPx: "0",
				originalLimitPx: "100",
				expectedSize: "6",
			});
			if (!action) throw new Error("Expected modification claim");
			getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 3, monotonicNow - 3);
			return { action, now, monotonicNow };
		}
		function publish(orders: object[], now: number, monotonicNow: number) {
			mocks.openOrdersData = { orders } as never;
			mocks.openOrdersLastMessageAt = now;
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
		}

		it("leaves a timed-out size reduction unconfirmed when the original order filled down to the requested size", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			getPendingTradingActionActions().markModificationUnconfirmed(action.id, now - 2, monotonicNow - 2);
			publish([{ oid: 41, sz: "6", origSz: "10", triggerPx: "0", limitPx: "100" }], now, monotonicNow);

			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(
				action.id,
				"unconfirmed",
				"The modification was not confirmed. Review the order before retrying.",
			);
		});

		it("confirms a timed-out size reduction when the open order's original size shows the replacement", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			getPendingTradingActionActions().markModificationUnconfirmed(action.id, now - 2, monotonicNow - 2);
			publish([{ oid: 41, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }], now, monotonicNow);

			act(() => root.render(createReconciliation()));

			expectActionFeedback(action.id, "success", "Modified");
		});

		it("follows the order id from a resting receipt instead of the original one", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");
			publish(
				[
					{ oid: 41, sz: "10", origSz: "10", triggerPx: "0", limitPx: "100" },
					{ oid: 99, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" },
				],
				now + 5_000,
				monotonicNow + 5_000,
			);

			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(action.id, "success", "Modified");
		});

		it("waits for a snapshot after the receipt before concluding the replacement is gone", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			publish([{ oid: 41, sz: "10", origSz: "10", triggerPx: "0", limitPx: "100" }], now, monotonicNow - 1);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");

			act(() => root.render(createReconciliation()));
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);

			publish([{ oid: 99, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }], now + 5_000, monotonicNow + 5_000);
			act(() => root.render(createReconciliation()));
			expectActionFeedback(action.id, "success", "Modified");
		});

		it("confirms a replacement that partly filled before the first snapshot", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");
			publish([{ oid: 99, sz: "5", origSz: "6", triggerPx: "0", limitPx: "100" }], now + 5_000, monotonicNow + 5_000);

			act(() => root.render(createReconciliation()));

			expectActionFeedback(action.id, "success", "Modified");
		});

		it("treats the receipt's order id as the modified order for locking and cancellation", () => {
			const { action } = claimSizeReduction(41);
			settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]));
			const current = getPendingTradingActionSnapshot().modifications[0];

			expect(current && modificationTargetsOid(current, 99)).toBe(true);
			expect(
				getPendingTradingActionActions().claimModification({
					env: "Mainnet",
					owner: USER,
					oid: 99,
					originalSize: "6",
					originalTriggerPx: "0",
					originalLimitPx: "100",
					expectedSize: "5",
				}),
			).toBeNull();
		});

		it("keeps waiting while a snapshot after the receipt still lacks the receipt's order", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");
			publish([{ oid: 41, sz: "10", origSz: "10", triggerPx: "0", limitPx: "100" }], now + 5_000, monotonicNow + 5_000);

			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		});

		it("lets a cancel of the receipt's order settle and remove the modification", () => {
			const { action } = claimSizeReduction(41);
			settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]));
			expect(
				getPendingTradingActionActions().claimOrderCancellation({ env: "Mainnet", owner: USER, oids: [99] }),
			).toBeNull();

			getPendingTradingActionActions().markModificationUnconfirmed(action.id);
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [99],
			});
			if (!cancellation) throw new Error("Expected a cancellation claim");
			getPendingTradingActionActions().confirmOrderCancellation(cancellation.id);

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		});

		it("does not report a fill larger than the requested size as filled", () => {
			const { action } = claimSizeReduction(41);

			expect(settleModifyReceipt(action, modifyResponse([{ filled: { oid: 99, totalSz: "600", avgPx: "100" } }]))).toBe(
				"unconfirmed",
			);
		});

		it("confirms a same-id resting receipt by the remaining size", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 41 } }]))).toBe("awaiting");
			publish([{ oid: 41, sz: "6", triggerPx: "0", limitPx: "100" }], now + 5_000, monotonicNow + 5_000);

			act(() => root.render(createReconciliation()));

			expectActionFeedback(action.id, "success", "Modified");
		});

		it("settles a filled receipt at once", () => {
			const { action } = claimSizeReduction(41);

			expect(settleModifyReceipt(action, modifyResponse([{ filled: { oid: 41, totalSz: "6", avgPx: "100" } }]))).toBe(
				"filled",
			);
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(action.id, "success", "Filled");
		});

		it.each([
			[[]],
			[undefined],
			[[{ unexpected: true }]],
			[["success"]],
			[[{ filled: { oid: 99 } }]],
			[[{ filled: { oid: 99, totalSz: "6e0", avgPx: "100" } }]],
			[[{ filled: { oid: 99, totalSz: "6", avgPx: "1e2" } }]],
			[[{ resting: { oid: 99 }, filled: { oid: 99, totalSz: "6", avgPx: "100" } }]],
		] as const)("keeps a receipt without a valid status (%j) unconfirmed", (statuses) => {
			const { action } = claimSizeReduction(41);

			expect(settleModifyReceipt(action, modifyResponse(statuses))).toBe("unconfirmed");
			expect(getPendingTradingActionSnapshot().modifications[0]?.phase).toBe("unconfirmed");
		});

		it("does not reuse a frame from before the timeout to conclude the receipt's order is gone (R3-M01)", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");
			publish([{ oid: 41, sz: "10", origSz: "10", triggerPx: "0", limitPx: "100" }], now + 100, monotonicNow + 100);
			act(() => root.render(createReconciliation()));

			act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));

			expect(getPendingTradingActionSnapshot().modifications[0]?.phase).toBe("unconfirmed");
			expectActionFeedback(
				action.id,
				"unconfirmed",
				"The order update was not confirmed by live data. Refresh before retrying; cancellation remains available.",
			);

			publish(
				[{ oid: 99, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }],
				now + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
				monotonicNow + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
			);
			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(action.id, "success", "Modified");
		});

		it("concludes the receipt's order is gone from a frame received after the timeout (R3-M01)", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]))).toBe("awaiting");
			publish([], now + 100, monotonicNow + 100);
			act(() => root.render(createReconciliation()));
			act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);

			publish(
				[],
				now + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
				monotonicNow + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
			);
			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(action.id, "unconfirmed", "The modified order is no longer open.");
		});

		it("keeps waiting inside the window when a late frame contradicts a same-id receipt (R3-M01)", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 41 } }]))).toBe("awaiting");
			publish([{ oid: 41, sz: "8", origSz: "10", triggerPx: "0", limitPx: "100" }], now + 100, monotonicNow + 100);

			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
			expect(getOrderQueueItem(`pending-trading-action:${action.id}`)?.status).toBe("confirming");

			publish([{ oid: 41, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }], now + 5_000, monotonicNow + 5_000);
			act(() => root.render(createReconciliation()));

			expectActionFeedback(action.id, "success", "Modified");
		});

		it("still reports a changed order once the window passed and a later frame contradicts the receipt (R3-M01)", () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			expect(settleModifyReceipt(action, modifyResponse([{ resting: { oid: 41 } }]))).toBe("awaiting");
			publish([{ oid: 41, sz: "8", origSz: "10", triggerPx: "0", limitPx: "100" }], now + 100, monotonicNow + 100);
			act(() => root.render(createReconciliation()));
			act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);

			publish(
				[{ oid: 41, sz: "8", origSz: "10", triggerPx: "0", limitPx: "100" }],
				now + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
				monotonicNow + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000,
			);
			act(() => root.render(createReconciliation()));

			expectActionFeedback(
				action.id,
				"failed",
				"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
			);
		});

		it("keeps the modification when a cancel of the original order id settles (R3-M02)", () => {
			const { action } = claimSizeReduction(41);
			settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]));
			getPendingTradingActionActions().markModificationUnconfirmed(action.id);
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [41],
			});
			if (!cancellation) throw new Error("Expected a cancellation claim");

			getPendingTradingActionActions().confirmOrderCancellation(cancellation.id);

			expect(getPendingTradingActionSnapshot().orderCancellations).toHaveLength(0);
			expect(getPendingTradingActionSnapshot().modifications.map((modification) => modification.id)).toEqual([
				action.id,
			]);
		});

		it("does not report the replacement canceled when the original order id's cancel is confirmed (R3-M02)", async () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]));
			getPendingTradingActionActions().markModificationUnconfirmed(action.id, now + 1, monotonicNow + 1);
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [41],
			});
			if (!cancellation) throw new Error("Expected a cancellation claim");
			getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now + 2, monotonicNow + 2);
			getPendingTradingActionActions().markOrderCancellationUnconfirmed(cancellation.id, now + 3, monotonicNow + 3);
			mocks.infoOrderStatus.mockResolvedValue({ status: "order", order: { status: "canceled", order: {} } });
			publish([{ oid: 99, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }], now + 10, monotonicNow + 10);

			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(mocks.infoOrderStatus).toHaveBeenCalledExactlyOnceWith({ user: USER, oid: 41 });
			expect(getPendingTradingActionSnapshot().orderCancellations).toHaveLength(0);
			expectActionFeedback(cancellation.id, "success", "Canceled");
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			expectActionFeedback(action.id, "success", "Modified");
		});

		it("leaves the modification and its notification alone while only the original order id's cancel settles (R3-M02)", async () => {
			const { action, now, monotonicNow } = claimSizeReduction(41);
			settleModifyReceipt(action, modifyResponse([{ resting: { oid: 99 } }]));
			getPendingTradingActionActions().markModificationUnconfirmed(action.id, now + 1, monotonicNow + 1);
			const actions = getPendingTradingActionActions();
			const replacementCancel = actions.claimOrderCancellation({ env: "Mainnet", owner: USER, oids: [99] });
			const originalCancel = actions.claimOrderCancellation({ env: "Mainnet", owner: USER, oids: [41] });
			if (!replacementCancel || !originalCancel) throw new Error("Expected cancellation claims");
			actions.markOrderCancellationRequestStarted(replacementCancel.id, now + 2, monotonicNow + 2);
			actions.markOrderCancellationAwaiting(replacementCancel.id, now + 3, monotonicNow + 3);
			actions.markOrderCancellationRequestStarted(originalCancel.id, now + 2, monotonicNow + 2);
			actions.markOrderCancellationUnconfirmed(originalCancel.id, now + 3, monotonicNow + 3);
			mocks.infoOrderStatus.mockResolvedValue({ status: "order", order: { status: "canceled", order: {} } });
			publish([{ oid: 99, sz: "6", origSz: "6", triggerPx: "0", limitPx: "100" }], now + 10, monotonicNow + 10);

			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expectActionFeedback(originalCancel.id, "success", "Canceled");
			expect(getPendingTradingActionSnapshot().orderCancellations.map((cancel) => cancel.id)).toEqual([
				replacementCancel.id,
			]);
			expect(getPendingTradingActionSnapshot().modifications.map((modification) => modification.id)).toEqual([
				action.id,
			]);
			expectActionFeedback(
				action.id,
				"unconfirmed",
				"The order update was not confirmed by live data. Refresh before retrying; cancellation remains available.",
			);
		});

		it("reports a receipt that filled less than the requested size as partially filled (R3-M03)", () => {
			const { action } = claimSizeReduction(41);

			expect(settleModifyReceipt(action, modifyResponse([{ filled: { oid: 99, totalSz: "2", avgPx: "100" } }]))).toBe(
				"partial",
			);

			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
			const item = getOrderQueueItem(`pending-trading-action:${action.id}`);
			expect(item).toMatchObject({
				status: "partial",
				totalCount: 1,
				execution: {
					evidence: "exchange-response",
					filledSize: "2",
					requestedSize: "6",
					averagePrice: "100",
					orderIds: [99],
					completeness: "partial",
				},
			});
			expect(item?.message).toBeUndefined();
			if (!item) throw new Error("Expected modify feedback");
			expect(getOrderNotificationCopy(item, (descriptor) => i18n._(descriptor), getNumberFormatters()).summary).toBe(
				"Modify order · Partially filled",
			);
		});
	});

	it("confirms a price modification after the replaced order partly filled", () => {
		const action = claimAwaitingModification(51, { expectedLimitPx: "101" }, { sz: "1.5", limitPx: "101" });

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(action.id, "success", "Modified");
	});

	it("leaves a size and price replacement that then partly filled unconfirmed instead of failed", () => {
		const action = claimAwaitingModification(
			52,
			{ expectedSize: "3", expectedLimitPx: "101" },
			{ sz: "2.5", limitPx: "101" },
		);

		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		expect(mocks.errorToast).not.toHaveBeenCalled();

		const now = Date.now();
		const monotonicNow = performance.now();
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now, monotonicNow);
		mocks.openOrdersData = { orders: [{ oid: 52, sz: "2.5", triggerPx: "0", limitPx: "101" }] };
		mocks.openOrdersLastMessageAt = now + 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow + 1;
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"unconfirmed",
			"The modification was not confirmed. Review the order before retrying.",
		);
	});

	it("fails a size and price modification when only the price took effect", () => {
		const action = claimAwaitingModification(
			53,
			{ expectedSize: "1.5", expectedLimitPx: "101" },
			{ sz: "2", limitPx: "101" },
		);

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		);
	});

	it.each([
		["the requested trigger", "112", "success", "Modified"],
		[
			"a trigger changed elsewhere",
			"105",
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		],
		["the original trigger", "110", null, null],
	] as const)("reconciles a trigger price modification against %s", (_case, triggerPx, status, message) => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 54,
			originalSize: "2",
			originalTriggerPx: "110",
			originalLimitPx: "121",
			expectedTriggerPx: "112",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationAwaiting(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 54, sz: "2", triggerPx, limitPx: "123.2" }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		if (status === null) {
			expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
			return;
		}
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(action.id, status, message);
	});

	it("does not treat a lower size as fills when the trigger it carries is not the requested one", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 55,
			originalSize: "2",
			originalTriggerPx: "110",
			originalLimitPx: "121",
			expectedSize: "3",
			expectedTriggerPx: "112",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationAwaiting(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 55, sz: "2.5", triggerPx: "105", limitPx: "115.5" }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		);
	});

	it("releases an unconfirmed modification after a fresh snapshot shows the original order", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 43,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 43, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"unconfirmed",
			"The modification was not confirmed. Review the order before retrying.",
		);
	});

	function claimUnconfirmedModification(oid: number) {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now - 1, monotonicNow - 1);
		return { action, id: `pending-trading-action:${action.id}`, monotonicNow };
	}

	it("keeps a hidden unconfirmed modification hidden when a fresh snapshot shows the original order", () => {
		const { action, id, monotonicNow } = claimUnconfirmedModification(48);
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(id)?.status).toBe("unconfirmed");
		act(() => dismissOrderQueueItem(id));

		mocks.openOrdersData = { orders: [{ oid: 48, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: true });
		expectActionFeedback(
			action.id,
			"unconfirmed",
			"The modification was not confirmed. Review the order before retrying.",
		);
	});

	it("shows a released modification as unconfirmed when its notification was not yet unconfirmed", () => {
		const { id, monotonicNow } = claimUnconfirmedModification(49);
		act(() => root.render(createReconciliation()));
		act(() => dismissOrderQueueItem(id));
		act(() => updateOrderQueueItem(id, { status: "confirming" }));

		mocks.openOrdersData = { orders: [{ oid: 49, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
		act(() => root.render(createReconciliation()));

		expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: false });
	});

	it("shows a hidden unconfirmed modification again once its order has left the open orders", () => {
		const { action, id, monotonicNow } = claimUnconfirmedModification(50);
		act(() => root.render(createReconciliation()));
		act(() => dismissOrderQueueItem(id));

		mocks.openOrdersData = { orders: [] };
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: false });
		expectActionFeedback(action.id, "unconfirmed", "The modified order is no longer open.");
	});

	it("does not use a pre-unconfirmed snapshot to release a modification", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 47,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now, monotonicNow);
		mocks.openOrdersData = { orders: [{ oid: 47, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now - 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow - 1;

		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		expect(mocks.infoToast).not.toHaveBeenCalled();

		mocks.openOrdersData = { orders: [{ oid: 47, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now + 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow + 1;
		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"unconfirmed",
			"The modification was not confirmed. Review the order before retrying.",
		);
	});

	it("does not use a pre-response snapshot to report an awaiting modification conflict", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 48,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationAwaiting(action.id, now, monotonicNow);
		mocks.openOrdersData = { orders: [{ oid: 48, sz: "1.5", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now - 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow - 1;

		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		expect(mocks.errorToast).not.toHaveBeenCalled();

		mocks.openOrdersData = { orders: [{ oid: 48, sz: "1.5", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now + 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow + 1;
		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		);
	});

	it("does not use a pre-unconfirmed snapshot to report a modification conflict", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 49,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now, monotonicNow);
		mocks.openOrdersData = { orders: [{ oid: 49, sz: "1.5", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now - 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow - 1;

		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		expect(mocks.errorToast).not.toHaveBeenCalled();

		mocks.openOrdersData = { orders: [{ oid: 49, sz: "1.5", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now + 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow + 1;
		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(0);
		expectActionFeedback(
			action.id,
			"failed",
			"The order changed before the requested modification was confirmed. Review the latest order before retrying.",
		);
	});

	it("does not resolve a pending action belonging to another owner", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: "0x2222222222222222222222222222222222222222",
			oid: 44,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(action.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markModificationUnconfirmed(action.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 44, sz: "1", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().modifications).toHaveLength(1);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("confirms a cancellation from a fresh missing-order snapshot and clears matching modify uncertainty", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const modification = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 45,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!modification) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(modification.id, now - 4, monotonicNow - 4);
		getPendingTradingActionActions().markModificationUnconfirmed(modification.id, now - 3, monotonicNow - 3);
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [45],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markOrderCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot()).toMatchObject({
			modifications: [],
			orderCancellations: [],
		});
		expectActionFeedback(cancellation.id, "success", "Canceled");
		expectActionFeedback(modification.id, "canceled", "The modified order was canceled.");
		act(() => root.render(createReconciliation()));
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("keeps a partly accepted cancel batch partial once live data confirms its canceled order", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [70, 71],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		settlePartialOrderCancellation(cancellation, [70, 71], {
			status: "partial",
			totalCount: 2,
			acceptedIndexes: [0],
			errors: [{ index: 1, text: "Order was never placed, already canceled, or filled." }],
		});
		mocks.openOrdersData = { orders: [{ oid: 71, sz: "1", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = Date.now() + 1;
		mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
		expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({
			status: "partial",
			acceptedCount: 1,
			totalCount: 2,
			countMode: "canceled",
		});
	});

	it("does not report a dismissed partial cancel batch as fully canceled once live data confirms it", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [72, 73],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		settlePartialOrderCancellation(cancellation, [72, 73], {
			status: "partial",
			totalCount: 2,
			acceptedIndexes: [0],
			errors: [{ index: 1, text: "Order was never placed, already canceled, or filled." }],
		});
		act(() => dismissOrderQueueItem(`pending-trading-action:${cancellation.id}`));
		mocks.openOrdersData = { orders: [{ oid: 73, sz: "1", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = Date.now() + 1;
		mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
		expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toBeUndefined();
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("turns a partial cancel batch unconfirmed on timeout with its counts and rejection, then restores it once confirmed", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const rejection = "Order was never placed, already canceled, or filled.";
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [74, 75],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 1, monotonicNow - 1);
		settlePartialOrderCancellation(cancellation, [74, 75], {
			status: "partial",
			totalCount: 2,
			acceptedIndexes: [0],
			errors: [{ index: 1, text: rejection }],
		});
		act(() => root.render(createReconciliation()));

		act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
		expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({
			status: "unconfirmed",
			acceptedCount: 1,
			totalCount: 2,
			countMode: "canceled",
			error: { kind: "exchange-error", entries: [{ index: 1, text: rejection }] },
		});
		expect(getPendingTradingActionSnapshot().orderCancellations[0]?.phase).toBe("unconfirmed");

		mocks.openOrdersData = { orders: [{ oid: 75, sz: "1", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = Date.now() + 1;
		mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({
			status: "partial",
			acceptedCount: 1,
			totalCount: 2,
		});
	});

	it("replaces a persistent cancellation timeout with one finite confirmed notification", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [60],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 1, monotonicNow - 1);
		getPendingTradingActionActions().markOrderCancellationAccepted(cancellation.id, now, monotonicNow);
		act(() => root.render(createReconciliation()));

		act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
		expectActionFeedback(
			cancellation.id,
			"unconfirmed",
			"The cancellation response could not be confirmed. Refresh open orders before retrying.",
		);

		mocks.openOrdersData = { orders: [] };
		mocks.openOrdersLastMessageAt = Date.now() + 1;
		mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;
		act(() => root.render(createReconciliation()));
		expectActionFeedback(cancellation.id, "success", "Canceled");
	});

	it("confirms a cancellation from a snapshot received after the system clock was set back", () => {
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [61],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markOrderCancellationAccepted(cancellation.id);
		act(() => root.render(createReconciliation()));

		vi.setSystemTime(Date.now() - 60 * 60_000);
		act(() => vi.advanceTimersByTime(1_000));
		mocks.openOrdersData = { orders: [] };
		mocks.openOrdersLastMessageAt = Date.now();
		mocks.openOrdersMonotonicLastMessageAt = performance.now();
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().orderCancellations).toHaveLength(0);
		expectActionFeedback(cancellation.id, "success", "Canceled");
	});

	it("times out an awaiting cancellation after the usual window when the system clock was set back", () => {
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [62],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markOrderCancellationAwaiting(cancellation.id);
		act(() => root.render(createReconciliation()));

		vi.setSystemTime(Date.now() - 60 * 60_000);
		act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS - 1));
		expect(getPendingTradingActionSnapshot().orderCancellations[0]?.phase).toBe("awaiting");

		act(() => vi.advanceTimersByTime(1));
		expect(getPendingTradingActionSnapshot().orderCancellations[0]?.phase).toBe("unconfirmed");
		expectActionFeedback(
			cancellation.id,
			"unconfirmed",
			"The cancellation response could not be confirmed. Refresh open orders before retrying.",
		);
	});

	it("re-arms the timeout when its timer fires just before the monotonic deadline", () => {
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [64],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markOrderCancellationAwaiting(cancellation.id);
		act(() => root.render(createReconciliation()));
		vi.setSystemTime(Date.now() - 60 * 60_000);
		const timerClockNow = performance.now.bind(performance);
		const lagging = vi.spyOn(performance, "now").mockImplementation(() => timerClockNow() - 0.25);

		act(() => vi.advanceTimersByTime(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
		expect(getPendingTradingActionSnapshot().orderCancellations[0]?.phase).toBe("awaiting");

		act(() => vi.advanceTimersByTime(1));
		expect(getPendingTradingActionSnapshot().orderCancellations[0]?.phase).toBe("unconfirmed");
		lagging.mockRestore();
	});

	it("does not treat a snapshot received before the request as newer after the system clock was set back", () => {
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [63],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		mocks.openOrdersData = { orders: [] };
		mocks.openOrdersLastMessageAt = Date.now();
		mocks.openOrdersMonotonicLastMessageAt = performance.now();

		vi.setSystemTime(Date.now() - 60 * 60_000);
		act(() => vi.advanceTimersByTime(1_000));
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markOrderCancellationAwaiting(cancellation.id);
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot().orderCancellations).toMatchObject([
			{ id: cancellation.id, phase: "awaiting" },
		]);
		expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).not.toBe("success");
	});

	it("uses one sufficiently fresh snapshot to release an unconfirmed cancellation and modification", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const modification = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 46,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!modification) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(modification.id, now - 4, monotonicNow - 4);
		getPendingTradingActionActions().markModificationUnconfirmed(modification.id, now - 3, monotonicNow - 3);
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [46],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markOrderCancellationUnconfirmed(cancellation.id, now, monotonicNow);
		mocks.openOrdersData = { orders: [{ oid: 46, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now - 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow - 1;

		act(() => root.render(createReconciliation()));
		expect(getPendingTradingActionSnapshot()).toMatchObject({
			modifications: [expect.objectContaining({ id: modification.id })],
			orderCancellations: [expect.objectContaining({ id: cancellation.id })],
		});

		mocks.openOrdersData = { orders: [{ oid: 46, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now + 1;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow + 1;
		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot()).toMatchObject({
			modifications: [],
			orderCancellations: [],
		});
	});

	it("keeps modify uncertainty while a matching cancellation still awaits confirmation", () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const modification = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 50,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!modification) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationRequestStarted(modification.id, now - 4, monotonicNow - 4);
		getPendingTradingActionActions().markModificationUnconfirmed(modification.id, now - 3, monotonicNow - 3);
		const cancellation = getPendingTradingActionActions().claimOrderCancellation({
			env: "Mainnet",
			owner: USER,
			oids: [50],
		});
		if (!cancellation) throw new Error("Expected cancellation claim");
		getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markOrderCancellationAwaiting(cancellation.id, now - 1, monotonicNow - 1);
		mocks.openOrdersData = { orders: [{ oid: 50, sz: "2", triggerPx: "0" }] };
		mocks.openOrdersLastMessageAt = now;
		mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

		act(() => root.render(createReconciliation()));

		expect(getPendingTradingActionSnapshot()).toMatchObject({
			modifications: [expect.objectContaining({ id: modification.id })],
			orderCancellations: [expect.objectContaining({ id: cancellation.id })],
		});
	});

	it("does not emit a captured timeout warning after the action was already resolved", () => {
		const now = Date.now();
		const timeoutSpy = vi.spyOn(window, "setTimeout");
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 51,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationAwaiting(action.id, now);
		act(() => root.render(createReconciliation()));
		const capturedTimer = timeoutSpy.mock.calls.find(
			([, delay]) => delay === TRADING_ACTION_CONFIRMATION_TIMEOUT_MS,
		)?.[0];
		expect(typeof capturedTimer).toBe("function");

		act(() => getPendingTradingActionActions().resolveModification(action.id));
		vi.setSystemTime(now + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS);
		act(() => {
			if (typeof capturedTimer === "function") capturedTimer();
		});

		expect(mocks.errorToast).not.toHaveBeenCalled();
		timeoutSpy.mockRestore();
	});

	it("transitions an old account timeout without showing its warning in the current account", () => {
		const now = Date.now();
		const timeoutSpy = vi.spyOn(window, "setTimeout");
		const action = getPendingTradingActionActions().claimModification({
			env: "Mainnet",
			owner: USER,
			oid: 52,
			originalSize: "2",
			originalTriggerPx: "0",
			originalLimitPx: "100",
			expectedSize: "1",
		});
		if (!action) throw new Error("Expected modification claim");
		getPendingTradingActionActions().markModificationAwaiting(action.id, now);
		act(() => root.render(createReconciliation()));
		const capturedTimer = timeoutSpy.mock.calls.find(
			([, delay]) => delay === TRADING_ACTION_CONFIRMATION_TIMEOUT_MS,
		)?.[0];
		expect(typeof capturedTimer).toBe("function");

		mocks.clientKey = "0x2222222222222222222222222222222222222222";
		act(() => root.render(createReconciliation()));
		vi.setSystemTime(now + TRADING_ACTION_CONFIRMATION_TIMEOUT_MS);
		act(() => {
			if (typeof capturedTimer === "function") capturedTimer();
		});

		expect(getPendingTradingActionSnapshot().modifications[0]).toMatchObject({
			id: action.id,
			phase: "unconfirmed",
		});
		expect(mocks.errorToast).not.toHaveBeenCalled();
		expect(getOrderQueueItem(`pending-trading-action:${action.id}`)?.owner).toBe(USER);
		timeoutSpy.mockRestore();
	});
	describe("a cancellation whose outcome the exchange did not confirm", () => {
		const FILLED_BEFORE_CANCEL = "Filled before it could be canceled. Check your positions.";
		const NO_LONGER_OPEN = "The order is no longer open. Check your fills before retrying.";
		const NOT_CONFIRMED_REVIEW_OPEN_ORDERS = "The cancellation was not confirmed. Review open orders before retrying.";

		function claimUnconfirmedCancellation(oids: number[], phase: "awaiting" | "unconfirmed") {
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids,
			});
			if (!cancellation) throw new Error("Expected cancellation claim");
			const actions = getPendingTradingActionActions();
			actions.markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			if (phase === "awaiting") actions.markOrderCancellationAwaiting(cancellation.id, now - 1, monotonicNow - 1);
			else actions.markOrderCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
			mocks.openOrdersData = { orders: [] };
			mocks.openOrdersLastMessageAt = now;
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
			return cancellation;
		}

		function orderStatus(status: OrderProcessingStatus) {
			return { status: "order", order: { status } };
		}

		async function renderAndSettle() {
			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});
		}

		it("reports an order that filled instead of being canceled as a failed cancellation", async () => {
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("filled"));
			const cancellation = claimUnconfirmedCancellation([80], "awaiting");

			await renderAndSettle();

			expect(mocks.infoOrderStatus).toHaveBeenCalledExactlyOnceWith({ user: USER, oid: 80 });
			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expectActionFeedback(cancellation.id, "failed", FILLED_BEFORE_CANCEL);
		});

		it("reports Canceled once the order status confirms a timed-out cancellation", async () => {
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("canceled"));
			const cancellation = claimUnconfirmedCancellation([81], "unconfirmed");

			await renderAndSettle();

			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expectActionFeedback(cancellation.id, "success", "Canceled");
		});

		it("counts the canceled orders of a batch in which another order filled", async () => {
			mocks.infoOrderStatus.mockImplementation(({ oid }: { oid: number }) =>
				Promise.resolve(orderStatus(oid === 82 ? "filled" : "reduceOnlyCanceled")),
			);
			const cancellation = claimUnconfirmedCancellation([82, 83], "unconfirmed");

			await renderAndSettle();

			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({
				status: "partial",
				acceptedCount: 1,
				totalCount: 2,
				countMode: "canceled",
			});
			expectActionFeedback(cancellation.id, "partial", FILLED_BEFORE_CANCEL);
		});

		it("stays neutral when the order status cannot be read, and asks only once", async () => {
			let fail!: (error: Error) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((_resolve, reject) => {
					fail = reject;
				}),
			);
			const cancellation = claimUnconfirmedCancellation([84], "unconfirmed");

			await renderAndSettle();
			mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;
			await renderAndSettle();
			await act(async () => {
				fail(new Error("network"));
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(mocks.infoOrderStatus).toHaveBeenCalledTimes(1);
			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expectActionFeedback(cancellation.id, "unconfirmed", NO_LONGER_OPEN);
		});

		it("does not call an order canceled when its status is unknown or still open", async () => {
			mocks.infoOrderStatus.mockResolvedValueOnce({ status: "unknownOid" }).mockResolvedValueOnce(orderStatus("open"));
			const unknown = claimUnconfirmedCancellation([85], "unconfirmed");
			const open = claimUnconfirmedCancellation([86], "unconfirmed");

			await renderAndSettle();

			expectActionFeedback(unknown.id, "unconfirmed", NO_LONGER_OPEN);
			expectActionFeedback(open.id, "unconfirmed", NOT_CONFIRMED_REVIEW_OPEN_ORDERS);
		});

		it("never calls a triggered order canceled or filled", async () => {
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("triggered"));
			const cancellation = claimUnconfirmedCancellation([89], "unconfirmed");

			await renderAndSettle();

			expectActionFeedback(cancellation.id, "unconfirmed", NOT_CONFIRMED_REVIEW_OPEN_ORDERS);
		});

		it.each([
			{ name: "a fill and a failed lookup", oids: [90, 91], statuses: ["filled", "error"] },
			{
				name: "a fill, a cancel and an unknown order",
				oids: [92, 93, 94],
				statuses: ["filled", "canceled", "unknownOid"],
			},
			{
				name: "a fill among ten looked-up orders and an eleventh never looked up",
				oids: Array.from({ length: 11 }, (_, index) => 120 + index),
				statuses: ["filled", ...Array<string>(10).fill("canceled")],
			},
		])("stays neutral for $name instead of reporting a failed batch", async ({ oids, statuses }) => {
			mocks.infoOrderStatus.mockImplementation(({ oid }: { oid: number }) => {
				const status = statuses[oids.indexOf(oid)];
				if (status === "error") return Promise.reject(new Error("network"));
				if (status === "unknownOid") return Promise.resolve({ status: "unknownOid" });
				return Promise.resolve(orderStatus(status as OrderProcessingStatus));
			});
			const cancellation = claimUnconfirmedCancellation(oids, "unconfirmed");

			await renderAndSettle();

			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({ status: "unconfirmed" });
			expectActionFeedback(cancellation.id, "unconfirmed", NO_LONGER_OPEN);
		});

		it("reports every order filled as a failed cancellation", async () => {
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("filled"));
			const cancellation = claimUnconfirmedCancellation([95, 96], "unconfirmed");

			await renderAndSettle();

			expectActionFeedback(cancellation.id, "failed", FILLED_BEFORE_CANCEL);
		});

		it("draws no conclusion when the order is back in the open orders by the time the lookup returns", async () => {
			let answer!: (value: unknown) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((resolve) => {
					answer = resolve;
				}),
			);
			const cancellation = claimUnconfirmedCancellation([97], "awaiting");
			await renderAndSettle();

			mocks.openOrdersData = { orders: [{ oid: 97, sz: "1", triggerPx: "0" }] };
			mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;
			await renderAndSettle();
			await act(async () => {
				answer(orderStatus("open"));
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(getPendingTradingActionSnapshot().orderCancellations).toMatchObject([{ id: cancellation.id }]);
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).toBe("confirming");
		});

		it("ignores open orders of another network when deciding whether the order came back", async () => {
			let answer!: (value: unknown) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((resolve) => {
					answer = resolve;
				}),
			);
			const cancellation = claimUnconfirmedCancellation([101], "unconfirmed");
			await renderAndSettle();

			mocks.env = "Testnet";
			mocks.openOrdersData = { orders: [{ oid: 101, sz: "1", triggerPx: "0" }] };
			mocks.openOrdersMonotonicLastMessageAt = performance.now() + 1;
			await renderAndSettle();
			await act(async () => {
				answer(orderStatus("canceled"));
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expectActionFeedback(cancellation.id, "success", "Canceled");
		});

		it("turns a confirming cancellation unconfirmed when the lookup brings no result", async () => {
			mocks.infoOrderStatus.mockRejectedValue(new Error("network"));
			const cancellation = claimUnconfirmedCancellation([103], "awaiting");

			await renderAndSettle();

			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toMatchObject({
				status: "unconfirmed",
				dismissed: false,
			});
			expectActionFeedback(cancellation.id, "unconfirmed", NO_LONGER_OPEN);
		});

		it("keeps a hidden unconfirmed cancellation hidden when the order is still open", async () => {
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [104],
			});
			if (!cancellation) throw new Error("Expected cancellation claim");
			getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			getPendingTradingActionActions().markOrderCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
			const id = `pending-trading-action:${cancellation.id}`;
			act(() => root.render(createReconciliation()));
			expect(getOrderQueueItem(id)?.status).toBe("unconfirmed");
			act(() => dismissOrderQueueItem(id));

			mocks.openOrdersData = { orders: [{ oid: 104, sz: "1", triggerPx: "0" }] };
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: true });
			expectActionFeedback(cancellation.id, "unconfirmed", NOT_CONFIRMED_REVIEW_OPEN_ORDERS);
		});

		it("shows a still-open cancellation as unconfirmed when its notification was not yet unconfirmed", async () => {
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [105],
			});
			if (!cancellation) throw new Error("Expected cancellation claim");
			getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			getPendingTradingActionActions().markOrderCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
			const id = `pending-trading-action:${cancellation.id}`;
			act(() => root.render(createReconciliation()));
			act(() => dismissOrderQueueItem(id));
			act(() => updateOrderQueueItem(id, { status: "confirming" }));

			mocks.openOrdersData = { orders: [{ oid: 105, sz: "1", triggerPx: "0" }] };
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
			act(() => root.render(createReconciliation()));

			expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: false });
		});

		it("keeps the counts and rejection of a partly accepted batch whose canceled order is still open", async () => {
			const now = Date.now();
			const monotonicNow = performance.now();
			const rejection = "Order was never placed, already canceled, or filled.";
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [106, 107],
			});
			if (!cancellation) throw new Error("Expected cancellation claim");
			getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 3, monotonicNow - 3);
			settlePartialOrderCancellation(cancellation, [106, 107], {
				status: "partial",
				totalCount: 2,
				acceptedIndexes: [0],
				errors: [{ index: 1, text: rejection }],
			});
			getPendingTradingActionActions().markOrderCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
			const id = `pending-trading-action:${cancellation.id}`;
			act(() => root.render(createReconciliation()));
			act(() => updateOrderQueueItem(id, { status: "confirming" }));

			mocks.openOrdersData = { orders: [{ oid: 106, sz: "1", triggerPx: "0" }] };
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;
			act(() => root.render(createReconciliation()));

			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expect(getOrderQueueItem(id)).toMatchObject({
				status: "unconfirmed",
				acceptedCount: 1,
				totalCount: 2,
				countMode: "canceled",
				error: { kind: "exchange-error", entries: [{ index: 1, text: rejection }] },
			});
		});

		it("keeps a hidden unconfirmed cancellation hidden when the lookup brings no result", async () => {
			let fail!: (error: Error) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((_resolve, reject) => {
					fail = reject;
				}),
			);
			const cancellation = claimUnconfirmedCancellation([102], "unconfirmed");
			const id = `pending-trading-action:${cancellation.id}`;
			await renderAndSettle();
			expect(getOrderQueueItem(id)?.status).toBe("unconfirmed");
			act(() => dismissOrderQueueItem(id));

			await act(async () => {
				fail(new Error("network"));
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(getPendingTradingActionSnapshot().orderCancellations).toEqual([]);
			expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: true });
			expectActionFeedback(cancellation.id, "unconfirmed", NO_LONGER_OPEN);
		});

		it("does not bring back the notification of a cancellation that ended while its lookup was running", async () => {
			let answer!: (value: unknown) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((resolve) => {
					answer = resolve;
				}),
			);
			const cancellation = claimUnconfirmedCancellation([98], "unconfirmed");
			await renderAndSettle();

			act(() => {
				getPendingTradingActionActions().reset();
				queueActions?.removeOrder(`pending-trading-action:${cancellation.id}`);
			});
			await act(async () => {
				answer(orderStatus("canceled"));
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toBeUndefined();
		});

		it("looks up at most ten orders of a large batch and does not conclude for the rest", async () => {
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("canceled"));
			const oids = Array.from({ length: 12 }, (_, index) => 100 + index);
			const cancellation = claimUnconfirmedCancellation(oids, "unconfirmed");

			await renderAndSettle();

			expect(mocks.infoOrderStatus).toHaveBeenCalledTimes(10);
			expectActionFeedback(cancellation.id, "unconfirmed", NO_LONGER_OPEN);
		});

		it("does not tell a pending modification that its filled order was canceled", async () => {
			const now = Date.now();
			const monotonicNow = performance.now();
			mocks.infoOrderStatus.mockResolvedValue(orderStatus("filled"));
			const modification = getPendingTradingActionActions().claimModification({
				env: "Mainnet",
				owner: USER,
				oid: 87,
				originalSize: "2",
				originalTriggerPx: "0",
				originalLimitPx: "100",
				expectedSize: "1",
			});
			if (!modification) throw new Error("Expected modification claim");
			getPendingTradingActionActions().markModificationRequestStarted(modification.id, now - 4, monotonicNow - 4);
			getPendingTradingActionActions().markModificationUnconfirmed(modification.id, now - 3, monotonicNow - 3);
			claimUnconfirmedCancellation([87], "unconfirmed");

			await renderAndSettle();

			expect(getPendingTradingActionSnapshot().modifications).toEqual([]);
			expectActionFeedback(modification.id, "unconfirmed", "The modified order is no longer open.");
		});

		it("keeps reporting an accepted cancellation as Canceled without a status lookup", () => {
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimOrderCancellation({
				env: "Mainnet",
				owner: USER,
				oids: [88],
			});
			if (!cancellation) throw new Error("Expected cancellation claim");
			getPendingTradingActionActions().markOrderCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			getPendingTradingActionActions().markOrderCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
			mocks.openOrdersData = { orders: [] };
			mocks.openOrdersLastMessageAt = now;
			mocks.openOrdersMonotonicLastMessageAt = monotonicNow;

			act(() => root.render(createReconciliation()));

			expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
			expectActionFeedback(cancellation.id, "success", "Canceled");
		});
	});
	describe("a submission recorded by another tab", () => {
		const OTHER_TAB_ID = "other-tab-submission";
		const OTHER_TAB_CLOID = "0x000000000000000000000000000000aa" as const;
		const STORAGE_KEY = `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${USER}:${OTHER_TAB_ID}`;
		const LOCK_NAME = `sairn-pending-order-owner-v1:${OTHER_TAB_ID}`;
		const otherTabLocks = new Map<string, Array<() => void>>();
		const otherTabs: Array<ReturnType<typeof createPendingOrderStore>> = [];

		function openOtherTab() {
			const otherTab = createPendingOrderStore(window.localStorage);
			otherTab.getState().actions.serve({ env: "Mainnet", user: USER });
			otherTabs.push(otherTab);
			return otherTab;
		}

		function installLockManager() {
			const manager = {
				request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
					return new Promise((resolve) => {
						const run = () => {
							otherTabLocks.set(name, []);
							Promise.resolve()
								.then(() => callback({ name, mode: "exclusive" } as Lock))
								.then(resolve)
								.finally(() => releaseLock(name));
						};
						const queue = otherTabLocks.get(name);
						if (queue) queue.push(run);
						else run();
					});
				},
			} as unknown as LockManager;
			Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
		}

		function releaseLock(name: string) {
			const queue = otherTabLocks.get(name);
			otherTabLocks.delete(name);
			queue?.shift()?.();
			if (queue?.length) otherTabLocks.set(name, queue);
		}

		function writeOtherTabSubmission(present: boolean, unconfirmedAt?: number, origin?: PendingOrderOrigin) {
			if (present) {
				window.localStorage.setItem(
					STORAGE_KEY,
					JSON.stringify({
						id: OTHER_TAB_ID,
						env: "Mainnet",
						user: USER,
						intentKey: "other-tab-order",
						origin,
						createdAt: Date.now(),
						unconfirmedAt,
						children: [{ assetId: 9, cloid: OTHER_TAB_CLOID, attempts: 0, nextCheckAt: Date.now() + 1_000 }],
					}),
				);
			} else {
				window.localStorage.removeItem(STORAGE_KEY);
			}
			window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
		}

		async function flush() {
			await act(async () => {
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});
		}

		beforeEach(() => {
			otherTabLocks.clear();
			installLockManager();
			otherTabLocks.set(LOCK_NAME, []);
		});

		afterEach(() => {
			act(() => {
				for (const otherTab of otherTabs.splice(0)) otherTab.getState().actions.serve(null);
			});
			window.localStorage.removeItem(STORAGE_KEY);
			Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
		});

		it("leaves no notification behind once the sending tab settles its submission", async () => {
			act(() => root.render(createReconciliation()));
			act(() => writeOtherTabSubmission(true));
			await flush();
			mocks.orderUpdatesData = [{ order: { cloid: OTHER_TAB_CLOID }, status: "open" }];
			act(() => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(3_000));

			expect(findQueueForAsset(9)).toBeUndefined();
			expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
			expect(hasPendingOrderForAssets("Mainnet", USER, [9])).toBe(true);

			window.localStorage.removeItem(STORAGE_KEY);
			releaseLock(LOCK_NAME);
			await flush();
			expect(findQueueForAsset(9)).toBeUndefined();
			act(() => writeOtherTabSubmission(false));
			await flush();
			expect(findQueueForAsset(9)).toBeUndefined();
		});

		it("takes over the submission of a tab that closed before settling it", async () => {
			act(() => root.render(createReconciliation()));
			act(() => writeOtherTabSubmission(true));
			await flush();
			expect(findQueueForAsset(9)).toBeUndefined();

			releaseLock(LOCK_NAME);
			await flush();

			expect(findQueueForAsset(9)).toMatchObject({ owner: USER, env: "Mainnet", status: "confirming" });
			expect(otherTabLocks.has(LOCK_NAME)).toBe(true);
		});

		it("does not settle a lookup that returns after this tab handed the submission to another tab", async () => {
			let answer!: (value: unknown) => void;
			mocks.infoOrderStatus.mockReturnValue(
				new Promise((resolve) => {
					answer = resolve;
				}),
			);
			const cloid = "0x000000000000000000000000000000bb" as const;
			act(() => root.render(createReconciliation()));
			const submission = getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "handed-over-order",
				children: [{ assetId: 11, cloid }],
			});
			const storageKey = `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${USER}:${submission.id}`;
			const otherTab = openOtherTab();
			await flush();
			await act(() => vi.advanceTimersByTimeAsync(3_000));
			expect(mocks.infoOrderStatus).toHaveBeenCalledWith({ user: USER, oid: cloid });
			expect(otherTab.getState().actions.owns(submission.id)).toBe(false);

			mocks.clientKey = "0x2222222222222222222222222222222222222222";
			act(() => root.render(createReconciliation()));
			await flush();
			expect(otherTab.getState().actions.owns(submission.id)).toBe(true);

			await act(async () => {
				answer({ status: "order", order: { status: "filled", order: {} } });
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});

			expect(window.localStorage.getItem(storageKey)).not.toBeNull();
			expect(findQueueForAsset(11)?.status).not.toBe("success");
			window.localStorage.removeItem(storageKey);
			act(() => getPendingOrderActions().remove(submission.id));
		});

		it("withdraws this tab's in-progress notification once the tab it handed over to settles the order", async () => {
			const cloid = "0x000000000000000000000000000000dd" as const;
			act(() => root.render(createReconciliation()));
			const submission = getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "settled-elsewhere-order",
				children: [{ assetId: 13, cloid }],
			});
			const storageKey = `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${USER}:${submission.id}`;
			act(() => root.render(createReconciliation()));
			expect(findQueueForAsset(13)?.status).toBe("confirming");
			const otherTab = openOtherTab();

			mocks.clientKey = "0x2222222222222222222222222222222222222222";
			act(() => root.render(createReconciliation()));
			await flush();
			expect(otherTab.getState().actions.owns(submission.id)).toBe(true);

			const settled = otherTab.getState().actions.resolve("Mainnet", USER, cloid, "filled");
			expect(settled?.children[0]?.status).toBe("filled");
			expect(window.localStorage.getItem(storageKey)).toBeNull();
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
			mocks.clientKey = USER;
			act(() => root.render(createReconciliation()));
			await flush();

			expect(findQueueForAsset(13)).toBeUndefined();
			expect(hasPendingOrderForAssets("Mainnet", USER, [13])).toBe(false);
		});

		it("keeps the notification of a submission this tab removes or settles itself", async () => {
			const cloid = "0x000000000000000000000000000000ee" as const;
			act(() => root.render(createReconciliation()));
			const removed = getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "removed-here-order",
				children: [{ assetId: 14, cloid: "0x000000000000000000000000000000ef" }],
			});
			act(() => root.render(createReconciliation()));
			expect(findQueueForAsset(14)?.status).toBe("confirming");
			act(() => getPendingOrderActions().remove(removed.id));
			await flush();
			expect(findQueueForAsset(14)?.status).toBe("confirming");

			getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: "settled-here-order",
				children: [{ assetId: 15, cloid }],
			});
			mocks.orderUpdatesData = [{ order: { cloid }, status: "open" }];
			act(() => root.render(createReconciliation()));
			await flush();
			expect(findQueueForAsset(15)).toMatchObject({ status: "success", outcome: "resting" });
		});

		function addMarketClose(assetId: number, cloid: `0x${string}`, sessionId: string) {
			return getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: `market-close-${assetId}`,
				exclusiveAssetLock: true,
				confirmationMode: "filled",
				origin: { type: "positionMarketClose", sessionId },
				children: [{ assetId, cloid }],
			});
		}

		function storageKeyOf(submission: { id: string }) {
			return `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${USER}:${submission.id}`;
		}

		it("releases the market close session once the wallet disconnects, without settling the order or timing it out", async () => {
			act(() => root.render(createReconciliation()));
			const sessionId = openReconcilingMarketCloseSession();
			const submission = addMarketClose(16, "0x000000000000000000000000000000f1", sessionId);
			act(() => root.render(createReconciliation()));
			await flush();
			expect(getPendingOrderActions().owns(submission.id)).toBe(true);
			expect(getPositionMarketCloseModal()?.sessionId).toBe(sessionId);
			expect(findQueueForAsset(16)?.status).toBe("confirming");

			mocks.clientKey = "disconnected";
			act(() => root.render(createReconciliation()));
			await flush();

			expect(getPendingOrderActions().owns(submission.id)).toBe(false);
			expect(getPositionMarketCloseModal()).toBeNull();
			expect(findQueueForAsset(16)?.status).toBe("confirming");
			expect(hasPendingOrderForAssets("Mainnet", USER, [16])).toBe(true);

			await act(() => vi.advanceTimersByTimeAsync(ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS));
			expect(findQueueForAsset(16)?.status).toBe("confirming");
			expect(window.localStorage.getItem(storageKeyOf(submission))).not.toBeNull();

			const laterSessionId = openReconcilingMarketCloseSession();
			mocks.clientKey = USER;
			act(() => root.render(createReconciliation()));
			await flush();

			expect(getPendingOrderActions().owns(submission.id)).toBe(true);
			expect(findQueueForAsset(16)).toMatchObject({ status: "unconfirmed", error: { code: "status-unconfirmed" } });
			expect(getPositionMarketCloseModal()).toMatchObject({ sessionId: laterSessionId, phase: "reconciling" });
			expect(mocks.infoOrderStatus).not.toHaveBeenCalled();
			window.localStorage.removeItem(storageKeyOf(submission));
			act(() => getPendingOrderActions().remove(submission.id));
		});

		it("releases the market close session when another tab takes the submission over and settles it", async () => {
			const cloid = "0x000000000000000000000000000000f2" as const;
			act(() => root.render(createReconciliation()));
			const sessionId = openReconcilingMarketCloseSession();
			const submission = addMarketClose(18, cloid, sessionId);
			act(() => root.render(createReconciliation()));
			await flush();
			const otherTab = openOtherTab();

			mocks.clientKey = "0x2222222222222222222222222222222222222222";
			act(() => root.render(createReconciliation()));
			await flush();
			expect(otherTab.getState().actions.owns(submission.id)).toBe(true);
			expect(getPositionMarketCloseModal()).toBeNull();
			expect(findQueueForAsset(18)?.status).toBe("confirming");

			expect(otherTab.getState().actions.resolve("Mainnet", USER, cloid, "filled")?.id).toBe(submission.id);
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));
			mocks.clientKey = USER;
			act(() => root.render(createReconciliation()));
			await flush();

			expect(findQueueForAsset(18)).toBeUndefined();
			expect(getPositionMarketCloseModal()).toBeNull();
			expect(getPositionMarketCloseActions().open(POSITION, { owner: USER, env: "Mainnet" })).not.toBeNull();
		});

		it("keeps the market close session of a submission this tab is still sending after the account switches", async () => {
			act(() => root.render(createReconciliation()));
			const sessionId = openReconcilingMarketCloseSession();
			getPositionMarketCloseActions().updatePhase(sessionId, "submitting");
			const submission = addMarketClose(21, "0x000000000000000000000000000000f3", sessionId);
			act(() => getPendingOrderActions().markActive(submission.id));
			await flush();

			mocks.clientKey = "0x2222222222222222222222222222222222222222";
			act(() => root.render(createReconciliation()));
			await flush();
			expect(getPendingOrderActions().owns(submission.id)).toBe(true);
			expect(getPositionMarketCloseModal()).toMatchObject({ sessionId, phase: "submitting" });

			act(() => getPendingOrderActions().clearActive(submission.id));
			await flush();
			expect(getPendingOrderActions().owns(submission.id)).toBe(false);
			expect(getPositionMarketCloseModal()).toBeNull();
			window.localStorage.removeItem(storageKeyOf(submission));
			act(() => getPendingOrderActions().remove(submission.id));
		});

		it("keeps this tab's market close session while another tab reconciles its own market close", async () => {
			act(() => root.render(createReconciliation()));
			const sessionId = openReconcilingMarketCloseSession();
			act(() =>
				writeOtherTabSubmission(true, undefined, { type: "positionMarketClose", sessionId: "other-tab-session" }),
			);
			await flush();

			expect(getPendingOrderActions().owns(OTHER_TAB_ID)).toBe(false);
			expect(getPositionMarketCloseModal()).toMatchObject({ sessionId, phase: "reconciling" });
		});

		async function handOverConfirmingOrder(assetId: number, cloid: `0x${string}`) {
			act(() => root.render(createReconciliation()));
			const submission = getPendingOrderActions().add({
				env: "Mainnet",
				user: USER,
				intentKey: `handed-over-${assetId}`,
				children: [{ assetId, cloid }],
			});
			act(() => root.render(createReconciliation()));
			const queueId = `reconcile-${submission.id}`;
			expect(getOrderQueueItem(queueId)?.status).toBe("confirming");
			const otherTab = openOtherTab();
			mocks.clientKey = "0x2222222222222222222222222222222222222222";
			act(() => root.render(createReconciliation()));
			await flush();
			expect(otherTab.getState().actions.owns(submission.id)).toBe(true);
			return { submission, queueId, otherTab };
		}

		it("shows this tab's confirming notification as unconfirmed once the tab that took the order over marks it unconfirmed", async () => {
			const { submission, queueId, otherTab } = await handOverConfirmingOrder(19, "0x000000000000000000000000000000f4");

			expect(otherTab.getState().actions.markUnconfirmed(submission.id, Date.now())?.id).toBe(submission.id);
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));

			expect(getPendingOrderActions().owns(submission.id)).toBe(false);
			expect(getOrderQueueItem(queueId)).toMatchObject({
				status: "unconfirmed",
				error: { code: "status-unconfirmed" },
				children: [{ assetId: 19, status: "unknown" }],
			});
			expect(getOrderQueueItem(queueId)?.dismissed).toBeFalsy();
			window.localStorage.removeItem(storageKeyOf(submission));
			act(() => getPendingOrderActions().remove(submission.id));
		});

		it("shows a hidden confirming notification again when the tab that took the order over marks it unconfirmed, and does not reopen it once it is closed", async () => {
			const cloid = "0x000000000000000000000000000000f5" as const;
			const { submission, queueId, otherTab } = await handOverConfirmingOrder(20, cloid);
			act(() => dismissOrderQueueItem(queueId));
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "confirming", dismissed: true });

			otherTab.getState().actions.markUnconfirmed(submission.id, Date.now());
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: false });
			act(() => dismissOrderQueueItem(queueId));

			mocks.clientKey = USER;
			act(() => root.render(createReconciliation()));
			await flush();
			otherTab.getState().actions.serve(null);
			await flush();
			await flush();
			expect(getPendingOrderActions().owns(submission.id)).toBe(true);
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: true });

			mocks.orderUpdatesData = [{ order: { cloid }, status: "open" }];
			act(() => root.render(createReconciliation()));
			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "success", outcome: "resting", dismissed: false });
		});

		it("withdraws this tab's unconfirmed notification once the tab that took the order over settles it", async () => {
			const cloid = "0x000000000000000000000000000000f6" as const;
			const { submission, queueId, otherTab } = await handOverConfirmingOrder(23, cloid);
			otherTab.getState().actions.markUnconfirmed(submission.id, Date.now());
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));
			expect(getOrderQueueItem(queueId)?.status).toBe("unconfirmed");

			expect(otherTab.getState().actions.resolve("Mainnet", USER, cloid, "filled")?.id).toBe(submission.id);
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));
			mocks.clientKey = USER;
			act(() => root.render(createReconciliation()));
			await flush();

			expect(getOrderQueueItem(queueId)).toBeUndefined();
		});

		it("leaves a notification that already shows a result alone when its record is marked unconfirmed elsewhere", async () => {
			const { submission, queueId, otherTab } = await handOverConfirmingOrder(24, "0x000000000000000000000000000000f7");
			act(() => {
				updateOrderQueueItem(queueId, { status: "success", outcome: "resting" });
			});

			otherTab.getState().actions.markUnconfirmed(submission.id, Date.now());
			act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKeyOf(submission) })));

			expect(getOrderQueueItem(queueId)).toMatchObject({ status: "success", outcome: "resting" });
			window.localStorage.removeItem(storageKeyOf(submission));
			act(() => getPendingOrderActions().remove(submission.id));
		});

		it("settles a timed-out submission from a fill it already received once the closed tab's lock is free", async () => {
			mocks.orderUpdatesData = [{ order: { cloid: OTHER_TAB_CLOID }, status: "filled" }];
			act(() => root.render(createReconciliation()));
			act(() => writeOtherTabSubmission(true, Date.now()));
			await flush();
			expect(findQueueForAsset(9)).toBeUndefined();
			expect(hasPendingOrderForAssets("Mainnet", USER, [9])).toBe(false);

			releaseLock(LOCK_NAME);
			await flush();

			expect(findQueueForAsset(9)).toMatchObject({ owner: USER, status: "success", outcome: "filled" });
			expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
		});
	});

	it("drops records older than 24 hours on startup, whichever account they belong to, and keeps newer ones", () => {
		const otherUser = "0x2222222222222222222222222222222222222222";
		function writeRecord(id: string, createdAt: number) {
			const key = `${STORAGE_KEYS.PENDING_ORDERS}:submission:Mainnet:${otherUser}:${id}`;
			window.localStorage.setItem(
				key,
				JSON.stringify({
					id,
					env: "Mainnet",
					user: otherUser,
					intentKey: id,
					createdAt,
					children: [{ assetId: 12, cloid: "0x000000000000000000000000000000cc", attempts: 0, nextCheckAt: createdAt }],
				}),
			);
			window.dispatchEvent(new StorageEvent("storage", { key }));
			return key;
		}
		const expired = writeRecord("expired-other-account", Date.now() - ORDER_RECONCILIATION_MAX_AGE_MS - 1);
		const recent = writeRecord("recent-other-account", Date.now() - ORDER_RECONCILIATION_MAX_AGE_MS + 60_000);

		act(() => root.render(createReconciliation()));

		expect(window.localStorage.getItem(expired)).toBeNull();
		expect(window.localStorage.getItem(recent)).not.toBeNull();
		window.localStorage.removeItem(recent);
		act(() => getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER));
	});
});

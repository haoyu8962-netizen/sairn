// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { act, createElement, Fragment } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderToast } from "@/components/trade/tradebox/order-toast";
import { TwapReconciliation } from "@/components/trade/twap-reconciliation";
import { selectTwapLifecycle, TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS, type TwapIntent } from "@/domain/trade/twap";
import {
	getOrderAssetLockName,
	getOrderAssetReservationState,
	reserveOrderAssets,
	runWithOrderAssetLocks,
} from "@/lib/trade/order-asset-lock";
import * as twapReservations from "@/lib/trade/twap-order-asset-reservation";
import { getActiveTwapReservationId } from "@/lib/trade/twap-order-asset-reservation";
import {
	dismissOrderQueueItem,
	getOrderQueueItem,
	type OrderQueueItem,
	updateOrderQueueItem,
	useOrderQueue,
	useOrderQueueActions,
} from "@/stores/use-order-queue-store";
import {
	getPendingTradingActionActions,
	getPendingTradingActionSnapshot,
	TRADING_ACTION_CONFIRMATION_TIMEOUT_MS,
} from "@/stores/use-pending-trading-action-store";
import {
	createPendingTwapStore,
	getBoundTwapId,
	getPendingTwapActions,
	hasPendingTwapForAsset,
} from "@/stores/use-pending-twap-store";
import { createI18nRoot } from "./harness/react";

function expectActionFeedback(id: string, status: OrderQueueItem["status"], message: string) {
	const item = getOrderQueueItem(`pending-trading-action:${id}`);
	expect(item?.status).toBe(status);
	expect(item?.message ? i18n._(item.message) : null).toBe(message);
}

const USER = "0x1111111111111111111111111111111111111111" as const;
const TWAP_UNCONFIRMED = "Review active TWAP orders before retrying";
const ARABIC_TWAP_UNCONFIRMED = "راجع أوامر TWAP النشطة قبل إعادة المحاولة";

function getMessageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

const arabicMessages: Messages = {
	[getMessageId(TWAP_UNCONFIRMED)]: ARABIC_TWAP_UNCONFIRMED,
};

let queueItems: OrderQueueItem[] = [];
let queueActions: ReturnType<typeof useOrderQueueActions> | null = null;

function OrderQueueProbe() {
	queueItems = useOrderQueue();
	queueActions = useOrderQueueActions();
	return null;
}
function createReconciliation() {
	return createElement(Fragment, null, createElement(TwapReconciliation), createElement(OrderQueueProbe));
}

function QueueFeedback() {
	const orders = useOrderQueue();
	const actions = useOrderQueueActions();
	return createElement(
		Fragment,
		null,
		...orders.map((order) =>
			createElement(OrderToast, {
				key: order.id,
				order,
				onDismiss: () => actions.removeOrder(order.id),
			}),
		),
	);
}

const mocks = vi.hoisted(() => ({
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	activeData: undefined as
		| { dex: string; user: `0x${string}`; states: Array<[number, ReturnType<typeof createTwapState>]> }
		| undefined,
	historyData: undefined as
		| {
				user: `0x${string}`;
				isSnapshot: true;
				history: Array<{
					twapId: number;
					time: number;
					state: ReturnType<typeof createTwapState>;
					status:
						| { status: "finished" | "activated" | "waitingForTrigger" | "terminated" | "stopped" }
						| { status: "error"; description: string };
				}>;
		  }
		| undefined,
	activeLastMessageAt: undefined as number | undefined,
	activeMonotonicLastMessageAt: undefined as number | undefined,
	activeStale: false,
	successToast: vi.fn(),
	errorToast: vi.fn(),
	warningToast: vi.fn(),
	infoToast: vi.fn(),
	dismissToast: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: {
		success: mocks.successToast,
		error: mocks.errorToast,
		warning: mocks.warningToast,
		info: mocks.infoToast,
		dismiss: mocks.dismissToast,
	},
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: mocks.clientKey, env: mocks.env }),
	useSubscription: (method: string) => ({
		data: method === "twapStates" ? mocks.activeData : mocks.historyData,
		status: "active",
		error: null,
		isStale: method === "twapStates" ? mocks.activeStale : false,
		lastMessageAt: method === "twapStates" ? mocks.activeLastMessageAt : undefined,
		monotonicLastMessageAt: method === "twapStates" ? mocks.activeMonotonicLastMessageAt : undefined,
	}),
}));

function createTwapState(overrides: Partial<Record<string, unknown>> = {}) {
	return {
		coin: "xyz:GOLD",
		executedNtl: "0",
		executedSz: "0",
		minutes: 30,
		randomize: true,
		reduceOnly: false,
		side: "B" as const,
		stopPx: null,
		sz: "1.25",
		timestamp: Date.now(),
		trigger: null,
		user: USER,
		...overrides,
	};
}

function addSubmission(
	options: {
		activeKnownIds?: number[];
		historyKnownIds?: number[];
		intent?: Partial<TwapIntent>;
		/** The TWAP id the exchange's receipt named, bound as the submission does when it gets one. */
		twapId?: number;
		queueId?: string;
	} = {},
) {
	const submission = getPendingTwapActions().add({
		env: "Mainnet",
		user: USER,
		queueId: options.queueId,
		intent: {
			assetId: 7,
			coin: "xyz:GOLD",
			side: "B",
			size: "1.2500",
			minutes: 30,
			reduceOnly: false,
			randomize: true,
			stopPx: null,
			trigger: null,
			...options.intent,
		},
		activeBaseline: { ready: true, knownIds: options.activeKnownIds ?? [] },
		historyBaseline: { ready: true, knownIds: options.historyKnownIds ?? [] },
	});
	if (options.twapId !== undefined) getPendingTwapActions().bindTwapId(submission.id, options.twapId);
	return submission;
}

function installExclusiveLockManager(): void {
	const manager = {
		request<T>(name: string, _options: LockOptions, callback: (lock: Lock | null) => T | PromiseLike<T>): Promise<T> {
			return Promise.resolve(callback({ name, mode: "exclusive" } as Lock));
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

function installQueuedLockManager(): void {
	const queues = new Map<string, Array<() => void>>();
	const manager = {
		request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
			return new Promise((resolve) => {
				const run = () => {
					queues.set(name, queues.get(name) ?? []);
					Promise.resolve()
						.then(() => callback({ name, mode: "exclusive" } as Lock))
						.then(resolve)
						.finally(() => {
							const next = queues.get(name)?.shift();
							if (next) next();
							else queues.delete(name);
						});
				};
				const queue = queues.get(name);
				if (queue) queue.push(run);
				else run();
			});
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

async function reservePendingSubmission(
	submission: ReturnType<typeof addSubmission>,
	expiresAt = submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
): Promise<void> {
	await runWithOrderAssetLocks(
		{ env: submission.env, owner: submission.user, assetIds: [submission.intent.assetId] },
		async (lease) => {
			expect(
				reserveOrderAssets(lease, {
					submissionId: submission.id,
					intentKey: `twap:${submission.intent.assetId}`,
					exclusiveAssetLock: false,
					isRiskReducing: submission.intent.reduceOnly,
					createdAt: submission.createdAt,
					expiresAt,
				}),
			).toBe(true);
		},
	);
}

async function reserveActiveTwap(twapId: number): Promise<void> {
	await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
		expect(
			reserveOrderAssets(lease, {
				submissionId: getActiveTwapReservationId(twapId),
				intentKey: `active-twap-${twapId}`,
				exclusiveAssetLock: false,
				isRiskReducing: false,
				createdAt: Date.now(),
				expiresAt: Date.now() + 60 * 60_000,
			}),
		).toBe(true);
	});
}

function hasActiveTwapReservation(twapId: number): boolean {
	const id = getActiveTwapReservationId(twapId);
	return Object.keys(window.localStorage).some((key) => window.localStorage.getItem(key)?.includes(id));
}

describe("TwapReconciliation", () => {
	let container: HTMLDivElement;
	let root: Root;
	const otherTabs: Array<ReturnType<typeof createPendingTwapStore>> = [];

	function openOtherTab() {
		const otherTab = createPendingTwapStore(window.localStorage);
		otherTab.getState().actions.serve({ env: "Mainnet", user: USER });
		otherTabs.push(otherTab);
		return otherTab;
	}

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-07-21T00:00:00Z"));
		i18n.loadAndActivate({ locale: "en", messages: {} });
		mocks.activeData = { dex: "", user: USER, states: [] };
		mocks.historyData = { user: USER, isSnapshot: true, history: [] };
		mocks.successToast.mockReset();
		mocks.errorToast.mockReset();
		mocks.warningToast.mockReset();
		mocks.infoToast.mockReset();
		mocks.dismissToast.mockReset();
		mocks.clientKey = USER;
		mocks.env = "Mainnet";
		mocks.activeLastMessageAt = undefined;
		mocks.activeMonotonicLastMessageAt = undefined;
		mocks.activeStale = false;
		getPendingTwapActions().prune(Number.MAX_SAFE_INTEGER);
		getPendingTradingActionActions().reset();
		window.localStorage.clear();
		installExclusiveLockManager();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => {
			for (const otherTab of otherTabs.splice(0)) otherTab.getState().actions.serve(null);
			for (const item of queueItems) queueActions?.removeOrder(item.id);
		});
		queueItems = [];
		queueActions = null;
		act(() => root.unmount());
		container.remove();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("waits for the in-flight request to settle, then accepts a new exact active TWAP ID", async () => {
		const submission = addSubmission({ activeKnownIds: [50], twapId: 51 });
		getPendingTwapActions().markActive(submission.id);
		mocks.activeData = { dex: "", user: USER, states: [[51, createTwapState()]] };

		act(() => root.render(createReconciliation()));
		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();

		await act(async () => {
			getPendingTwapActions().clearActive(submission.id);
			await Promise.resolve();
		});
		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(queueItems).toEqual([
			expect.objectContaining({ owner: USER, env: "Mainnet", status: "success", outcome: "twapStarted" }),
		]);
	});

	it("does not consume a TWAP ID that was already present in the pre-submit baseline", () => {
		addSubmission({ activeKnownIds: [52] });
		mocks.activeData = { dex: "", user: USER, states: [[52, createTwapState()]] };

		act(() => root.render(createReconciliation()));

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("prefers an exchange history error over an active snapshot for the same TWAP ID", async () => {
		addSubmission({ twapId: 53 });
		const state = createTwapState();
		mocks.activeData = { dex: "", user: USER, states: [[53, state]] };
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [
				{
					twapId: 53,
					time: Math.floor(Date.now() / 1000),
					state,
					status: { status: "error", description: "TWAP order rejected" },
				},
			],
		};

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(mocks.errorToast).not.toHaveBeenCalled();
		expect(queueItems).toEqual([
			expect.objectContaining({ owner: USER, env: "Mainnet", status: "failed", error: "TWAP order rejected" }),
		]);
	});

	it.each([
		["finished", "success", "TWAP finished"],
		["terminated", "canceled", "TWAP terminated"],
		["stopped", "canceled", "TWAP stopped"],
		["waitingForTrigger", "success", "TWAP waiting for trigger"],
	] as const)("reports late history %s instead of the older active snapshot", async (status, queueStatus, message) => {
		const submission = addSubmission({ twapId: 53 });
		getPendingTwapActions().markUnconfirmed(submission.id, submission.createdAt + 1);
		const state = createTwapState();
		mocks.activeData = { dex: "", user: USER, states: [[53, state]] };
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [{ twapId: 53, time: Math.floor(Date.now() / 1000), state, status: { status } }],
		};

		await act(async () => {
			root.render(createElement(Fragment, null, createReconciliation(), createElement(QueueFeedback)));
			await Promise.resolve();
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(queueItems).toHaveLength(1);
		const item = queueItems[0];
		expect(item).toMatchObject({ id: `reconcile-${submission.id}`, owner: USER, env: "Mainnet", status: queueStatus });
		expect(item?.outcome).toBeUndefined();
		expect(item?.error).toBeUndefined();
		expect(item?.message ? i18n._(item.message) : null).toBe(message);
		expect(container.textContent).toContain(message);
		expect(container.textContent).not.toContain("Running");
		expect(container.textContent).not.toContain("Filled");

		act(() => i18n.loadAndActivate({ locale: "ar", messages: { [getMessageId(message)]: "حالة طلب TWAP المؤكدة" } }));
		expect(container.textContent).toContain("حالة طلب TWAP المؤكدة");
		expect(queueItems[0]?.id).toBe(item?.id);
	});

	it("ignores a new TWAP whose exchange fields do not match the submitted intent", () => {
		addSubmission();
		mocks.activeData = {
			dex: "",
			user: USER,
			states: [[54, createTwapState({ minutes: 60 })]],
		};

		act(() => root.render(createReconciliation()));

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("releases the TWAP lock and warns when positive reconciliation times out", async () => {
		const submission = addSubmission();
		await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		act(() => root.render(createReconciliation()));
		await act(() => vi.runOnlyPendingTimersAsync());

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.warningToast).not.toHaveBeenCalled();
		expect(queueItems).toEqual([
			expect.objectContaining({
				owner: USER,
				env: "Mainnet",
				status: "unconfirmed",
				error: { code: "twap-status-unconfirmed", kind: "order-reconciliation" },
			}),
		]);
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "entry-after-timeout",
					exclusiveAssetLock: false,
					isRiskReducing: false,
				}),
			).toBe("clear");
		});
	});

	it("stores a locale-independent timeout error and retranslates the visible queue item", async () => {
		act(() => root.render(createElement(OrderQueueProbe)));
		if (!queueActions) throw new Error("Expected order queue actions");
		let queueId = "";
		act(() => {
			queueId =
				queueActions?.addOrder({
					owner: USER,
					env: "Mainnet",
					market: "GOLD",
					orderType: "twap",
					side: "buy",
					size: "1.25",
					status: "confirming",
				}) ?? "";
		});
		const submission = addSubmission({ queueId });
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		await act(async () => {
			root.render(
				createElement(
					Fragment,
					null,
					createReconciliation(),
					createElement(OrderQueueProbe),
					createElement(QueueFeedback),
				),
			);
			await Promise.resolve();
		});
		expect(queueItems).toEqual([
			expect.objectContaining({
				id: queueId,
				status: "unconfirmed",
				error: { kind: "order-reconciliation", code: "twap-status-unconfirmed" },
			}),
		]);
		expect(document.body.textContent).toContain(TWAP_UNCONFIRMED);

		act(() => i18n.loadAndActivate({ locale: "ar", messages: arabicMessages }));
		expect(document.body.textContent).toContain(ARABIC_TWAP_UNCONFIRMED);
	});

	it("releases the TWAP lock while the wallet is disconnected and reports it once the account returns", () => {
		const submission = addSubmission();
		mocks.clientKey = "disconnected";
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		act(() => root.render(createReconciliation()));
		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);

		mocks.clientKey = USER;
		act(() => root.render(createReconciliation()));

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.warningToast).not.toHaveBeenCalled();
		expect(queueItems).toEqual([
			expect.objectContaining({
				owner: USER,
				env: "Mainnet",
				status: "unconfirmed",
				error: { code: "twap-status-unconfirmed", kind: "order-reconciliation" },
			}),
		]);
	});

	it("accepts a late matching TWAP after the local hard lock has been released", async () => {
		const submission = addSubmission({ twapId: 55 });
		getPendingTwapActions().markUnconfirmed(submission.id, submission.createdAt + 1);
		mocks.activeData = { dex: "", user: USER, states: [[55, createTwapState()]] };

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(queueItems).toEqual([
			expect.objectContaining({ owner: USER, env: "Mainnet", status: "success", outcome: "twapStarted" }),
		]);
		expect(getOrderQueueItem(`reconcile-${submission.id}`)?.error).toBeUndefined();
	});

	it("restores an in-progress TWAP notification from the persisted intent", () => {
		const submission = addSubmission();

		act(() => root.render(createReconciliation()));

		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			market: "xyz:GOLD",
			side: "buy",
			size: "1.2500",
			orderType: "twap",
			status: "confirming",
		});
		expect(mocks.infoToast).not.toHaveBeenCalled();
	});

	it("keeps a late coordinated TWAP result scoped to its owner after switching accounts", async () => {
		let settle!: (coordinated: boolean) => void;
		vi.spyOn(twapReservations, "reconcileTwapOrderAssetReservation").mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					settle = resolve;
				}),
		);
		const submission = addSubmission({ twapId: 70 });
		mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState()]] };
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(`reconcile-${submission.id}`)?.status).toBe("confirming");

		mocks.clientKey = "0x2222222222222222222222222222222222222222";
		act(() => root.render(createReconciliation()));
		await act(async () => {
			settle(true);
		});

		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
			owner: USER,
			env: "Mainnet",
			status: "success",
			outcome: "twapStarted",
		});
		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("promotes a reconciled active TWAP beyond the short confirmation window", async () => {
		const submission = addSubmission({ twapId: 56 });
		await reservePendingSubmission(submission);
		mocks.activeData = { dex: "", user: USER, states: [[56, createTwapState()]] };

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS + 1);

		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "position-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
				}),
			).toBe("conflict");
		});
	});

	it("keeps a waiting-for-trigger TWAP reserved beyond the short confirmation window", async () => {
		const trigger = { px: "2500", above: true };
		const submission = addSubmission({ intent: { trigger }, twapId: 59 });
		await reservePendingSubmission(submission);
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [
				{
					twapId: 59,
					time: Math.floor(Date.now() / 1000),
					state: createTwapState({ trigger }),
					status: { status: "waitingForTrigger" },
				},
			],
		};

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS + 1);

		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "position-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
				}),
			).toBe("conflict");
		});
	});

	it("keeps the pending submission when active TWAP promotion storage fails", async () => {
		const submission = addSubmission({ twapId: 58 });
		await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
		const nativeSetItem = Storage.prototype.setItem;
		const storageSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key.startsWith("sairn-order-asset-reservations") && value.includes("active-twap:58")) {
				throw new Error("storage unavailable");
			}
			return nativeSetItem.call(this, key, value);
		});
		mocks.activeData = { dex: "", user: USER, states: [[58, createTwapState()]] };

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "position-close",
					exclusiveAssetLock: true,
					isRiskReducing: true,
				}),
			).toBe("conflict");
		});
		storageSpy.mockRestore();
	});

	describe("twap_reconciliation_keeps_latest_terminal_event (A-05)", () => {
		const seconds = Math.floor(new Date("2026-07-21T00:00:00Z").getTime() / 1000);
		function historyEvent(status: "activated" | "terminated" | "finished", time: number) {
			return { twapId: 42, time, state: createTwapState(), status: { status } };
		}
		async function reconcile(history: ReturnType<typeof historyEvent>[]) {
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };
			mocks.historyData = { user: USER, isSnapshot: true, history };
			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});
			return getOrderQueueItem(`reconcile-${submission.id}`);
		}

		it("reports a later termination over an earlier activation and a lagging active list", async () => {
			const item = await reconcile([historyEvent("terminated", seconds + 2), historyEvent("activated", seconds)]);

			expect(item).toMatchObject({ status: "canceled" });
			expect(item?.message ? i18n._(item.message) : null).toBe("TWAP terminated");
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
		});

		it.each([[["activated", "terminated"]], [["terminated", "activated"]]] as const)(
			"lets an ending win within the same second (%j)",
			async (statuses) => {
				const item = await reconcile(statuses.map((status) => historyEvent(status, seconds)));

				expect(item).toMatchObject({ status: "canceled" });
			},
		);

		it.each([[["waitingForTrigger", "activated"]], [["activated", "waitingForTrigger"]]] as const)(
			"prefers a running TWAP over waiting for trigger within the same second (%j)",
			(statuses) => {
				expect(selectTwapLifecycle(statuses.map((status) => ({ status, time: seconds })))?.status).toBe("activated");
			},
		);

		it("adopts an ending that arrives while the promotion waits for the asset lock (R3-T01)", async () => {
			const assetLock = getOrderAssetLockName({ env: "Mainnet", owner: USER }, 7);
			let heldElsewhere = true;
			const waiting: Array<() => void> = [];
			const manager = {
				request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
					const run = () => Promise.resolve(callback({ name, mode: "exclusive" } as Lock));
					if (name !== assetLock || !heldElsewhere) return run();
					return new Promise((resolve) => waiting.push(() => resolve(run())));
				},
			} as unknown as LockManager;
			Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
			async function settle() {
				await act(async () => {
					root.render(createReconciliation());
					for (let index = 0; index < 10; index += 1) await Promise.resolve();
				});
			}
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };
			await settle();
			expect(waiting).toHaveLength(1);
			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });

			mocks.historyData = { user: USER, isSnapshot: true, history: [historyEvent("terminated", seconds + 1)] };
			await settle();
			heldElsewhere = false;
			for (const resume of waiting.splice(0)) resume();
			await settle();

			const item = getOrderQueueItem(`reconcile-${submission.id}`);
			expect(item).toMatchObject({ status: "canceled" });
			expect(item?.message ? i18n._(item.message) : null).toBe("TWAP terminated");
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(false);
			expect(
				Object.keys(window.localStorage).some((key) => window.localStorage.getItem(key)?.includes("active-twap:42")),
			).toBe(false);
		});

		function holdAssetLock() {
			const assetLock = getOrderAssetLockName({ env: "Mainnet", owner: USER }, 7);
			let heldElsewhere = true;
			const waiting: Array<() => void> = [];
			const manager = {
				request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
					const run = () => Promise.resolve(callback({ name, mode: "exclusive" } as Lock));
					if (name !== assetLock || !heldElsewhere) return run();
					return new Promise((resolve) => waiting.push(() => resolve(run())));
				},
			} as unknown as LockManager;
			Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
			return {
				waiting,
				release() {
					heldElsewhere = false;
					for (const resume of waiting.splice(0)) resume();
				},
			};
		}
		async function renderAndFlush() {
			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 10; index += 1) await Promise.resolve();
			});
		}

		it("does not settle on an ending that a conflicting ending contradicts while it waits for the asset lock (R3-T01)", async () => {
			const lock = holdAssetLock();
			const submission = addSubmission({ twapId: 42 });
			mocks.historyData = { user: USER, isSnapshot: true, history: [historyEvent("finished", seconds)] };
			await renderAndFlush();
			expect(lock.waiting).toHaveLength(1);

			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [historyEvent("finished", seconds), historyEvent("terminated", seconds)],
			};
			await renderAndFlush();
			lock.release();
			await renderAndFlush();

			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		});

		it("keeps the active reservation when the ending it started from is contradicted while it waits for the asset lock (R3-T01-A)", async () => {
			await reserveActiveTwap(42);
			const lock = holdAssetLock();
			const submission = addSubmission({ twapId: 42 });
			mocks.historyData = { user: USER, isSnapshot: true, history: [historyEvent("finished", seconds)] };
			await renderAndFlush();
			expect(lock.waiting).toHaveLength(1);

			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [historyEvent("finished", seconds), historyEvent("terminated", seconds)],
			};
			await renderAndFlush();
			lock.release();
			await renderAndFlush();

			expect(lock.waiting).toHaveLength(0);
			expect(hasActiveTwapReservation(42)).toBe(true);
			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		});

		it("reads the evidence of the host mounted when the asset lock is acquired (R3-T01)", async () => {
			const lock = holdAssetLock();
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };
			await renderAndFlush();
			expect(lock.waiting).toHaveLength(1);

			act(() => root.unmount());
			root = createI18nRoot(container);
			mocks.historyData = { user: USER, isSnapshot: true, history: [historyEvent("terminated", seconds + 1)] };
			await renderAndFlush();
			lock.release();
			await renderAndFlush();

			const item = getOrderQueueItem(`reconcile-${submission.id}`);
			expect(item).toMatchObject({ status: "canceled" });
			expect(item?.message ? i18n._(item.message) : null).toBe("TWAP terminated");
			expect(
				Object.keys(window.localStorage).some((key) => window.localStorage.getItem(key)?.includes("active-twap:42")),
			).toBe(false);
		});

		it("promotes with the evidence read under the asset lock when the TWAP is still running (R3-T01)", async () => {
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };

			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 10; index += 1) await Promise.resolve();
			});

			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
				status: "success",
				outcome: "twapStarted",
			});
			expect(
				Object.keys(window.localStorage).some((key) => window.localStorage.getItem(key)?.includes("active-twap:42")),
			).toBe(true);
		});

		it("leaves the outcome unknown when two endings disagree within the same second", async () => {
			const item = await reconcile([historyEvent("finished", seconds), historyEvent("terminated", seconds)]);

			expect(item).toMatchObject({ status: "confirming" });
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		});

		it("ignores history and active lists of another account", async () => {
			const other = "0x2222222222222222222222222222222222222222" as const;
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: other, states: [[42, createTwapState({ user: other })]] };
			mocks.historyData = { user: other, isSnapshot: true, history: [historyEvent("finished", seconds)] };
			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});

			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });
		});
	});

	describe("twap_reconciliation_requires_authoritative_order_identity (A-07)", () => {
		it.each([
			["one new TWAP with the same fields", [[60, createTwapState()]]],
			[
				"several new TWAPs with the same fields",
				[
					[60, createTwapState()],
					[61, createTwapState()],
				],
			],
			["a TWAP started before the submission", [[42, createTwapState({ timestamp: Date.now() - 60_000 })]]],
		] as const)(
			"does not claim %s without a receipt id, and reports unconfirmed after the window",
			async (_label, states) => {
				const submission = addSubmission();
				mocks.activeData = { dex: "", user: USER, states: states as never };

				await act(async () => {
					root.render(createReconciliation());
					await Promise.resolve();
				});
				expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });
				expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);

				await act(async () => {
					vi.advanceTimersByTime(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS + 1);
					await Promise.resolve();
				});
				expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "unconfirmed" });
			},
		);

		it("follows the receipt id even when an earlier TWAP with the same fields is listed", async () => {
			const submission = addSubmission({ twapId: 99 });
			mocks.activeData = {
				dex: "",
				user: USER,
				states: [
					[99, createTwapState({ timestamp: Date.now() - 60_000 })],
					[42, createTwapState()],
				],
			};
			const reconcile = vi.spyOn(twapReservations, "reconcileTwapOrderAssetReservation");

			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});

			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({
				status: "success",
				outcome: "twapStarted",
			});
			expect(reconcile).toHaveBeenCalledWith(
				expect.objectContaining({ active: expect.objectContaining({ twapId: 99 }) }),
			);
		});

		it("ignores an active list that went stale after a disconnect", async () => {
			const submission = addSubmission({ twapId: 42 });
			mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };
			mocks.activeStale = true;

			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});

			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "confirming" });
			expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		});

		it("releases the active reservation of a bound TWAP that ended", async () => {
			const submission = addSubmission({ twapId: 42 });
			await reserveActiveTwap(42);
			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [
					{ twapId: 42, time: Math.floor(Date.now() / 1000), state: createTwapState(), status: { status: "stopped" } },
				],
			};

			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 10; index += 1) await Promise.resolve();
			});

			expect(hasActiveTwapReservation(42)).toBe(false);
			expect(getOrderQueueItem(`reconcile-${submission.id}`)).toMatchObject({ status: "canceled" });
		});

		it("does not claim a TWAP with the same fields that appears after an id-less submission timed out", async () => {
			const submission = addSubmission();
			getPendingTwapActions().markUnconfirmed(submission.id, submission.createdAt + 1);
			mocks.activeData = { dex: "", user: USER, states: [[77, createTwapState()]] };

			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});

			expect(getOrderQueueItem(`reconcile-${submission.id}`)?.status).not.toBe("success");
		});

		it("keeps the receipt id in this tab when writing it to storage fails", () => {
			const submission = addSubmission();
			const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("storage unavailable");
			});
			getPendingTwapActions().bindTwapId(submission.id, 99);
			setItem.mockRestore();

			expect(getBoundTwapId(submission)).toBe(99);
		});
	});

	it("releases a pending asset reservation when TWAP history reports stopped", async () => {
		const submission = addSubmission({ twapId: 57 });
		await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [
				{
					twapId: 57,
					time: Math.floor(Date.now() / 1000),
					state: createTwapState(),
					status: { status: "stopped" },
				},
			],
		};

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "entry-after-stop",
					exclusiveAssetLock: false,
					isRiskReducing: false,
				}),
			).toBe("clear");
		});
	});

	it("releases the active TWAP reservation before confirming a cancellation from a fresh snapshot", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const twapId = 60;
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				reserveOrderAssets(lease, {
					submissionId: getActiveTwapReservationId(twapId),
					intentKey: "active-twap-test",
					exclusiveAssetLock: false,
					isRiskReducing: false,
					createdAt: now,
					expiresAt: now + 60_000,
				}),
			).toBe(true);
		});
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expectActionFeedback(cancellation.id, "success", "Terminated");
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				getOrderAssetReservationState(lease, {
					intentKey: "entry-after-cancel",
					exclusiveAssetLock: false,
					isRiskReducing: false,
				}),
			).toBe("clear");
		});
	});

	it("confirms a TWAP cancellation from a snapshot received after the system clock was set back", async () => {
		const twapId = 65;
		await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
			expect(
				reserveOrderAssets(lease, {
					submissionId: getActiveTwapReservationId(twapId),
					intentKey: "active-twap-rollback-test",
					exclusiveAssetLock: false,
					isRiskReducing: false,
					createdAt: Date.now(),
					expiresAt: Date.now() + 60_000,
				}),
			).toBe(true);
		});
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id);

		vi.setSystemTime(Date.now() - 60 * 60_000);
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		mocks.activeLastMessageAt = Date.now();
		mocks.activeMonotonicLastMessageAt = performance.now();
		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expectActionFeedback(cancellation.id, "success", "Terminated");
	});

	it("times out an awaiting TWAP cancellation after the usual window when the system clock was set back", async () => {
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 66,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id);
		getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id);
		act(() => root.render(createReconciliation()));

		vi.setSystemTime(Date.now() - 60 * 60_000);
		await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS - 1));
		expect(getPendingTradingActionSnapshot().twapCancellations[0]?.phase).toBe("awaiting");

		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(getPendingTradingActionSnapshot().twapCancellations[0]?.phase).toBe("unconfirmed");
		expectActionFeedback(
			cancellation.id,
			"unconfirmed",
			"TWAP termination was submitted, but its status could not be confirmed. Check active TWAPs before retrying.",
		);
	});

	it("does not use a pre-unconfirmed active snapshot to release a TWAP cancellation", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const twapId = 64;
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationUnconfirmed(cancellation.id, now, monotonicNow);
		mocks.activeData = { dex: "", user: USER, states: [[twapId, createTwapState()]] };
		mocks.activeLastMessageAt = now - 1;
		mocks.activeMonotonicLastMessageAt = monotonicNow - 1;

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});
		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);
		expect(mocks.infoToast).not.toHaveBeenCalled();

		mocks.activeData = { dex: "", user: USER, states: [[twapId, createTwapState()]] };
		mocks.activeLastMessageAt = now + 1;
		mocks.activeMonotonicLastMessageAt = monotonicNow + 1;
		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});
		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expectActionFeedback(
			cancellation.id,
			"unconfirmed",
			"TWAP termination was not confirmed. Review active TWAPs before retrying.",
		);
	});

	it("retains a confirmed TWAP cancellation until reservation release can be retried", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 61,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);
		expect(mocks.successToast).not.toHaveBeenCalled();

		installExclusiveLockManager();
		await act(() => vi.advanceTimersByTimeAsync(1_000));

		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expectActionFeedback(cancellation.id, "success", "Terminated");
	});

	it("stops a scheduled reservation-release retry after the action is reset", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 62,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => getPendingTradingActionActions().reset());
		installExclusiveLockManager();
		await act(() => vi.advanceTimersByTimeAsync(1_000));

		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("bounds reservation-release retries while preserving the pending cancellation", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 63,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [{ twapId: 63, time: now, state: createTwapState(), status: { status: "terminated" } }],
		};
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });

		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
			await Promise.resolve();
		});
		await act(() => vi.advanceTimersByTimeAsync(3_000));

		expect(getPendingTradingActionSnapshot().twapCancellations).toEqual([
			expect.objectContaining({ id: cancellation.id, twapId: 63, assetId: 7 }),
		]);
		expect(mocks.successToast).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
	it("leaves another tab's in-flight TWAP to that tab and takes it over once that tab is gone", async () => {
		const otherTabId = "other-tab-twap";
		const lockName = `sairn-pending-twap-owner-v1:${otherTabId}`;
		let releaseOtherTab: (() => void) | undefined;
		const waiting: Array<() => void> = [];
		const manager = {
			request(name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) {
				const run = () => Promise.resolve(callback({ name, mode: "exclusive" } as Lock));
				if (name !== lockName || !releaseOtherTab) return run();
				return new Promise((resolve) => waiting.push(() => resolve(run())));
			},
		} as unknown as LockManager;
		releaseOtherTab = () => {
			releaseOtherTab = undefined;
			waiting.shift()?.();
		};
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
		const template = addSubmission();
		const templateKey = Object.keys(window.localStorage).find((key) => key.endsWith(template.id));
		if (!templateKey) throw new Error("Expected persisted TWAP submission");
		const otherTabKey = templateKey.replace(template.id, otherTabId);
		const otherTabRecord = JSON.stringify({ ...template, id: otherTabId, queueId: undefined });
		act(() => getPendingTwapActions().remove(template.id));
		act(() => root.render(createReconciliation()));

		act(() => {
			window.localStorage.setItem(otherTabKey, otherTabRecord);
			window.dispatchEvent(new StorageEvent("storage", { key: otherTabKey }));
		});
		await act(async () => {
			await Promise.resolve();
		});
		expect(getOrderQueueItem(`reconcile-${otherTabId}`)).toBeUndefined();

		await act(async () => {
			releaseOtherTab?.();
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});
		expect(getOrderQueueItem(`reconcile-${otherTabId}`)).toMatchObject({ owner: USER, status: "confirming" });
	});

	it("withdraws this tab's in-progress TWAP notification once the tab it handed over to settles it", async () => {
		installQueuedLockManager();
		act(() => root.render(createReconciliation()));
		const submission = addSubmission();
		act(() => root.render(createReconciliation()));
		expect(getOrderQueueItem(`reconcile-${submission.id}`)?.status).toBe("confirming");
		const storageKey = Object.keys(window.localStorage).find((key) => key.endsWith(submission.id));
		if (!storageKey) throw new Error("Expected persisted TWAP submission");
		const otherTab = openOtherTab();

		mocks.clientKey = "0x2222222222222222222222222222222222222222";
		await act(async () => {
			root.render(createReconciliation());
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});
		expect(otherTab.getState().actions.owns(submission.id)).toBe(true);

		expect(otherTab.getState().actions.resolve(submission.id)?.id).toBe(submission.id);
		expect(window.localStorage.getItem(storageKey)).toBeNull();
		act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
		mocks.clientKey = USER;
		await act(async () => {
			root.render(createReconciliation());
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});

		expect(getOrderQueueItem(`reconcile-${submission.id}`)).toBeUndefined();
	});

	async function handOverConfirmingTwap() {
		installQueuedLockManager();
		act(() => root.render(createReconciliation()));
		const submission = addSubmission();
		act(() => root.render(createReconciliation()));
		const queueId = `reconcile-${submission.id}`;
		expect(getOrderQueueItem(queueId)?.status).toBe("confirming");
		const storageKey = Object.keys(window.localStorage).find((key) => key.endsWith(submission.id));
		if (!storageKey) throw new Error("Expected persisted TWAP submission");
		const otherTab = openOtherTab();
		mocks.clientKey = "0x2222222222222222222222222222222222222222";
		await act(async () => {
			root.render(createReconciliation());
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});
		expect(otherTab.getState().actions.owns(submission.id)).toBe(true);
		return { submission, queueId, storageKey, otherTab };
	}

	it("shows this tab's confirming TWAP notification as unconfirmed once the tab that took it over marks it unconfirmed", async () => {
		const { submission, queueId, storageKey, otherTab } = await handOverConfirmingTwap();

		expect(otherTab.getState().actions.markUnconfirmed(submission.id, Date.now())?.id).toBe(submission.id);
		act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));

		expect(getPendingTwapActions().owns(submission.id)).toBe(false);
		expect(getOrderQueueItem(queueId)).toMatchObject({
			status: "unconfirmed",
			error: { code: "twap-status-unconfirmed", kind: "order-reconciliation" },
		});
		expect(getOrderQueueItem(queueId)?.dismissed).toBeFalsy();
	});

	it("shows a hidden confirming TWAP notification again when the tab that took it over marks it unconfirmed, and does not reopen it once it is closed", async () => {
		const { submission, queueId, storageKey, otherTab } = await handOverConfirmingTwap();
		act(() => dismissOrderQueueItem(queueId));
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "confirming", dismissed: true });

		otherTab.getState().actions.markUnconfirmed(submission.id, Date.now());
		act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: false });
		act(() => dismissOrderQueueItem(queueId));

		mocks.clientKey = USER;
		await act(async () => {
			root.render(createReconciliation());
			otherTab.getState().actions.serve(null);
			for (let index = 0; index < 10; index += 1) await Promise.resolve();
		});
		expect(getPendingTwapActions().owns(submission.id)).toBe(true);
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: true });

		getPendingTwapActions().bindTwapId(submission.id, 71);
		mocks.activeData = { dex: "", user: USER, states: [[71, createTwapState()]] };
		await act(async () => {
			root.render(createReconciliation());
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "success", outcome: "twapStarted", dismissed: false });
	});

	it("shows a confirming TWAP notification as unconfirmed once another tab marks the submission unconfirmed when there are no Web Locks", () => {
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
		const submission = addSubmission();
		act(() => root.render(createReconciliation()));
		const queueId = `reconcile-${submission.id}`;
		expect(getOrderQueueItem(queueId)?.status).toBe("confirming");
		const storageKey = Object.keys(window.localStorage).find((key) => key.endsWith(submission.id));
		if (!storageKey) throw new Error("Expected persisted TWAP submission");

		const otherTab = createPendingTwapStore(window.localStorage);
		expect(otherTab.getState().actions.markUnconfirmed(submission.id, Date.now())?.id).toBe(submission.id);
		act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));

		expect(getOrderQueueItem(queueId)).toMatchObject({
			status: "unconfirmed",
			error: { code: "twap-status-unconfirmed", kind: "order-reconciliation" },
		});
		expect(getOrderQueueItem(queueId)?.dismissed).toBeFalsy();
	});

	it("keeps a hidden unconfirmed TWAP termination hidden when the TWAP is still active", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 67,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
		const id = `pending-trading-action:${cancellation.id}`;
		act(() => root.render(createReconciliation()));
		act(() => dismissOrderQueueItem(id));

		mocks.activeData = { dex: "", user: USER, states: [[67, createTwapState()]] };
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;
		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
		expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: true });
		expectActionFeedback(
			cancellation.id,
			"unconfirmed",
			"TWAP termination was not confirmed. Review active TWAPs before retrying.",
		);
	});

	it("shows a still-active TWAP termination as unconfirmed when its notification was not yet unconfirmed", async () => {
		const now = Date.now();
		const monotonicNow = performance.now();
		const cancellation = getPendingTradingActionActions().claimTwapCancellation({
			env: "Mainnet",
			owner: USER,
			twapId: 68,
			assetId: 7,
		});
		if (!cancellation) throw new Error("Expected TWAP cancellation claim");
		getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
		getPendingTradingActionActions().markTwapCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
		const id = `pending-trading-action:${cancellation.id}`;
		act(() => root.render(createReconciliation()));
		act(() => dismissOrderQueueItem(id));
		act(() => updateOrderQueueItem(id, { status: "confirming" }));

		mocks.activeData = { dex: "", user: USER, states: [[68, createTwapState()]] };
		mocks.activeLastMessageAt = now;
		mocks.activeMonotonicLastMessageAt = monotonicNow;
		await act(async () => {
			root.render(createReconciliation());
			await Promise.resolve();
		});

		expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: false });
	});

	describe("a reservation release that returns after its host is gone", () => {
		async function startAcceptedTermination(twapId: number) {
			let settleRelease!: (released: boolean) => void;
			vi.spyOn(twapReservations, "releaseActiveTwapOrderAssetReservation").mockReturnValueOnce(
				new Promise((resolve) => {
					settleRelease = resolve;
				}),
			);
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimTwapCancellation({
				env: "Mainnet",
				owner: USER,
				twapId,
				assetId: 7,
			});
			if (!cancellation) throw new Error("Expected TWAP cancellation claim");
			getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			getPendingTradingActionActions().markTwapCancellationAccepted(cancellation.id, now - 1, monotonicNow - 1);
			mocks.activeLastMessageAt = now;
			mocks.activeMonotonicLastMessageAt = monotonicNow;
			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
			});
			expect(twapReservations.releaseActiveTwapOrderAssetReservation).toHaveBeenCalledOnce();
			return { cancellation, settleRelease };
		}

		async function returnRelease(settleRelease: (released: boolean) => void) {
			await act(async () => {
				settleRelease(true);
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});
		}

		it("settles nothing once the host unmounted", async () => {
			const { cancellation, settleRelease } = await startAcceptedTermination(101);
			act(() => root.render(createElement(Fragment)));
			await returnRelease(settleRelease);

			expect(getPendingTradingActionSnapshot().twapCancellations).toEqual([
				expect.objectContaining({ id: cancellation.id }),
			]);
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).not.toBe("success");
		});

		it("settles nothing once the host switched networks", async () => {
			const { cancellation, settleRelease } = await startAcceptedTermination(102);
			mocks.env = "Testnet";
			act(() => root.render(createReconciliation()));
			await returnRelease(settleRelease);

			expect(getPendingTradingActionSnapshot().twapCancellations).toEqual([
				expect.objectContaining({ id: cancellation.id }),
			]);
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).not.toBe("success");
		});

		it("leaves the result of a host that took over untouched when the old release returns", async () => {
			const { cancellation, settleRelease } = await startAcceptedTermination(103);
			act(() => root.render(createElement(Fragment)));
			await act(async () => {
				root.render(createReconciliation());
				for (let index = 0; index < 5; index += 1) await Promise.resolve();
			});
			expectActionFeedback(cancellation.id, "success", "Terminated");
			const settledItem = getOrderQueueItem(`pending-trading-action:${cancellation.id}`);
			await returnRelease(settleRelease);

			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)).toBe(settledItem);
		});
	});

	describe("a TWAP termination whose outcome the exchange did not confirm", () => {
		const NEUTRAL = "TWAP is no longer active. Check TWAP history before retrying.";
		type HistoryStatus = "terminated" | "finished" | "activated";

		function setHistory(entries: Array<{ twapId: number; status: HistoryStatus }>, user: `0x${string}` = USER) {
			mocks.historyData = {
				user,
				isSnapshot: true,
				history: entries.map(({ twapId, status }) => ({
					twapId,
					time: Date.now(),
					state: createTwapState(),
					status: { status },
				})),
			};
		}

		async function renderWithoutActiveTwap(twapId: number, env: "Mainnet" | "Testnet" = "Mainnet") {
			const now = Date.now();
			const monotonicNow = performance.now();
			const cancellation = getPendingTradingActionActions().claimTwapCancellation({
				env,
				owner: USER,
				twapId,
				assetId: 7,
			});
			if (!cancellation) throw new Error("Expected TWAP cancellation claim");
			getPendingTradingActionActions().markTwapCancellationRequestStarted(cancellation.id, now - 2, monotonicNow - 2);
			getPendingTradingActionActions().markTwapCancellationUnconfirmed(cancellation.id, now - 1, monotonicNow - 1);
			mocks.activeLastMessageAt = now;
			mocks.activeMonotonicLastMessageAt = monotonicNow;
			await act(async () => {
				root.render(createReconciliation());
				await Promise.resolve();
				await Promise.resolve();
			});
			return cancellation;
		}

		async function settleUnconfirmedTermination(twapId: number, status: HistoryStatus) {
			setHistory([{ twapId, status }]);
			const cancellation = await renderWithoutActiveTwap(twapId);
			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
			return cancellation;
		}

		it("reports Terminated when the TWAP history shows the termination", async () => {
			const cancellation = await settleUnconfirmedTermination(90, "terminated");
			expectActionFeedback(cancellation.id, "success", "Terminated");
		});

		it("reports a TWAP that finished instead of being terminated", async () => {
			const cancellation = await settleUnconfirmedTermination(91, "finished");
			expectActionFeedback(cancellation.id, "failed", "TWAP finished before it could be terminated.");
		});

		it("reads only the history entry of the terminated TWAP", async () => {
			setHistory([
				{ twapId: 99, status: "finished" },
				{ twapId: 94, status: "terminated" },
			]);
			const cancellation = await renderWithoutActiveTwap(94);
			expectActionFeedback(cancellation.id, "success", "Terminated");
		});

		it("waits for history that arrives after the active list, then reports how the TWAP ended", async () => {
			setHistory([{ twapId: 95, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(95);
			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).toBe("unconfirmed");
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.message).toBeDefined();

			setHistory([
				{ twapId: 95, status: "activated" },
				{ twapId: 95, status: "finished" },
			]);
			act(() => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(1_000));

			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
			expectActionFeedback(cancellation.id, "failed", "TWAP finished before it could be terminated.");
		});

		it("stays neutral once the confirmation window passes without a final history entry", async () => {
			setHistory([{ twapId: 93, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(93);
			await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS - 1_000));
			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);

			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
			expectActionFeedback(cancellation.id, "unconfirmed", NEUTRAL);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("does not read another network's history after the host switches networks while it waits", async () => {
			setHistory([{ twapId: 95, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(95);

			mocks.env = "Testnet";
			setHistory([{ twapId: 95, status: "terminated" }]);
			act(() => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS + 1_000));
			expect(getOrderQueueItem(`pending-trading-action:${cancellation.id}`)?.status).toBe("unconfirmed");
			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);

			mocks.env = "Mainnet";
			setHistory([{ twapId: 95, status: "finished" }]);
			await act(async () => {
				root.render(createReconciliation());
				await vi.advanceTimersByTimeAsync(1_000);
			});
			expectActionFeedback(cancellation.id, "failed", "TWAP finished before it could be terminated.");
		});

		it("does not read the history of another account", async () => {
			setHistory([{ twapId: 96, status: "terminated" }], "0x2222222222222222222222222222222222222222");
			const cancellation = await renderWithoutActiveTwap(96);
			await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));

			expectActionFeedback(cancellation.id, "unconfirmed", NEUTRAL);
		});

		it("lets a remounted host settle from the history it received", async () => {
			setHistory([{ twapId: 97, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(97);

			act(() => root.render(createElement(Fragment)));
			setHistory([{ twapId: 97, status: "finished" }]);
			await act(async () => {
				root.render(createReconciliation());
				await vi.advanceTimersByTimeAsync(1_000);
			});
			expectActionFeedback(cancellation.id, "failed", "TWAP finished before it could be terminated.");

			await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
			expectActionFeedback(cancellation.id, "failed", "TWAP finished before it could be terminated.");
		});

		it("does not settle a different action that reused the waiting action's ID", async () => {
			vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000098");
			setHistory([{ twapId: 98, status: "activated" }]);
			await renderWithoutActiveTwap(98);

			act(() => getPendingTradingActionActions().reset());
			const testnet = getPendingTradingActionActions().claimTwapCancellation({
				env: "Testnet",
				owner: USER,
				twapId: 98,
				assetId: 7,
			});
			if (!testnet) throw new Error("Expected Testnet TWAP cancellation claim");
			setHistory([{ twapId: 98, status: "terminated" }]);
			await act(() => vi.advanceTimersByTimeAsync(2_000));

			expect(getPendingTradingActionSnapshot().twapCancellations).toEqual([
				expect.objectContaining({ id: testnet.id, env: "Testnet" }),
			]);
		});

		it("keeps a hidden unconfirmed notification hidden when the wait ends without a result", async () => {
			setHistory([{ twapId: 99, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(99);
			const id = `pending-trading-action:${cancellation.id}`;
			expect(getOrderQueueItem(id)?.status).toBe("unconfirmed");
			act(() => dismissOrderQueueItem(id));

			await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));

			expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
			expect(getOrderQueueItem(id)).toMatchObject({ status: "unconfirmed", dismissed: true });
		});

		it.each([
			{ status: "finished" as const, feedback: "failed" as const },
			{ status: "terminated" as const, feedback: "success" as const },
		])("shows a hidden notification again once the history shows the TWAP $status", async ({ status, feedback }) => {
			setHistory([{ twapId: 100, status: "activated" }]);
			const cancellation = await renderWithoutActiveTwap(100);
			const id = `pending-trading-action:${cancellation.id}`;
			act(() => dismissOrderQueueItem(id));

			setHistory([{ twapId: 100, status }]);
			act(() => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(1_000));

			expect(getOrderQueueItem(id)).toMatchObject({ status: feedback, dismissed: false });
		});
	});
});

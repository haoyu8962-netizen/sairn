// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { RingBuffer } from "@sairn/hl-react/internal/circular-buffer/ring-buffer";
import { getAccumulateConfig } from "@sairn/hl-react/registries/subscription";
import { act, createContext, createElement, Fragment, StrictMode, useContext } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderToast } from "@/components/trade/tradebox/order-toast";
import { TwapReconciliation } from "@/components/trade/twap-reconciliation";
import {
	selectTwapLifecycle,
	TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	TWAP_RECONCILIATION_MAX_AGE_MS,
	type TwapIntent,
} from "@/domain/trade/twap";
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
import * as pendingTwaps from "@/stores/use-pending-twap-store";
import { createPendingTwapStore, getPendingTwapActions, hasPendingTwapForAsset } from "@/stores/use-pending-twap-store";
import { useConfirmedTwapFacts } from "@/stores/use-twap-facts-store";
import { createPendingTwapStore as createLegacyTwapStore } from "../../../tests/fixtures/twap-9a1b4e8e/use-pending-twap-store";
import { createI18nRoot } from "./harness/react";

function expectActionFeedback(id: string, status: OrderQueueItem["status"], message: string) {
	const item = getOrderQueueItem(`pending-trading-action:${id}`);
	expect(item?.status).toBe(status);
	expect(item?.message ? i18n._(item.message) : null).toBe(message);
}

const USER = "0x1111111111111111111111111111111111111111" as const;
const TabOwner = createContext<string | undefined>(undefined);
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
	historyStale: false,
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
	useHyperliquid: () => ({ clientKey: useContext(TabOwner) ?? mocks.clientKey, env: mocks.env }),
	useSubscription: (method: string) => ({
		data: method === "twapStates" ? mocks.activeData : mocks.historyData,
		status: "active",
		error: null,
		isStale: method === "twapStates" ? mocks.activeStale : mocks.historyStale,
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
	add = getPendingTwapActions().add,
) {
	const submission = add({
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
	if (options.twapId !== undefined)
		expect(getPendingTwapActions().recordTwapId(submission.id, options.twapId, "sdk")).toBe(true);
	return submission;
}

function readFromTwapTab(current: () => ReturnType<typeof createPendingTwapStore>) {
	vi.spyOn(pendingTwaps, "getPendingTwapActions").mockImplementation(() => current().getState().actions);
	vi.spyOn(pendingTwaps, "usePendingTwapSubmissions").mockImplementation(() => current()((state) => state.submissions));
	vi.spyOn(pendingTwaps, "usePendingTwapActiveSubmissionIds").mockImplementation(() =>
		current()((state) => state.activeSubmissionIds),
	);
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

function holdAssetLockRequests(available: "busy" | "hold-first" = "busy") {
	installQueuedLockManager();
	const queuedLocks = navigator.locks;
	const held: Array<{ signal?: AbortSignal; grant: () => Promise<void> }> = [];
	const assetLock = getOrderAssetLockName({ env: "Mainnet", owner: USER }, 7);
	const manager = {
		request(name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) {
			if (name !== assetLock) return queuedLocks.request(name, options, callback);
			if (options.ifAvailable && available === "busy") return Promise.resolve(callback(null));
			if (options.ifAvailable && available === "hold-first" && held.length > 0)
				return queuedLocks.request(name, options, callback);
			return new Promise((resolve, reject) => {
				options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
				held.push({
					signal: options.signal,
					grant: () =>
						Promise.resolve()
							.then(() => callback({ name, mode: "exclusive" } as Lock))
							.then(resolve, reject),
				});
			});
		},
	};
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
	return held;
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

async function reserveActiveTwap(twapId: number, env: "Mainnet" | "Testnet" = "Mainnet"): Promise<void> {
	await runWithOrderAssetLocks({ env, owner: USER, assetIds: [7] }, async (lease) => {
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
	return hasReservation(getActiveTwapReservationId(twapId));
}

function hasReservation(submissionId: string): boolean {
	return Object.keys(window.localStorage).some(
		(key) =>
			key.startsWith("sairn-order-asset-reservations") &&
			Boolean(window.localStorage.getItem(key)?.includes(`"${submissionId}"`)),
	);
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
		mocks.historyStale = false;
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

	it.each(["owner switch", "network switch", "unmount"])(
		"keeps an unbound request unknown after the initiating host resumes from %s",
		async (leave) => {
			await act(async () => root.render(createReconciliation()));
			const submission = await act(async () => addSubmission({ queueId: "interrupted-observation" }));
			if (leave === "owner switch") mocks.clientKey = "0x2222222222222222222222222222222222222222";
			if (leave === "network switch") mocks.env = "Testnet";
			await act(async () => root.render(leave === "unmount" ? null : createReconciliation()));
			mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState()]] };
			mocks.clientKey = USER;
			mocks.env = "Mainnet";
			await act(async () => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
			expect(getOrderQueueItem("interrupted-observation")?.status).toBe("unconfirmed");
			expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();

			await act(async () => expect(getPendingTwapActions().recordTwapId(submission.id, 70)).toBe(true));
			expect(getOrderQueueItem("interrupted-observation")).toMatchObject({ status: "success", outcome: "twapStarted" });
		},
	);

	it("confirms a submission made after the initiating host mounted in StrictMode by its exchange ID only", async () => {
		const host = () => createElement(StrictMode, null, createReconciliation());
		await act(async () => root.render(host()));
		const submission = await act(async () => addSubmission({ queueId: "strict-observation" }));
		mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState()]] };
		await act(async () => root.render(host()));
		expect(getOrderQueueItem("strict-observation")?.status).toBe("confirming");

		await act(async () => expect(getPendingTwapActions().recordTwapId(submission.id, 70, "sdk")).toBe(true));
		expect(getOrderQueueItem("strict-observation")).toMatchObject({ status: "success", outcome: "twapStarted" });
	});

	it("keeps the original unconfirmed when the same intent is retried and only the retry succeeds", async () => {
		const original = addSubmission({ queueId: "unknown-original" });
		await act(async () => root.render(createReconciliation()));
		await act(async () => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("unknown-original")?.status).toBe("unconfirmed");

		await act(async () => {
			const retry = addSubmission({ intent: { size: "1.25" } });
			getPendingTwapActions().remove(retry.id);
			mocks.activeData = { dex: "", user: USER, states: [[13, createTwapState()]] };
			root.render(createReconciliation());
		});
		expect(getOrderQueueItem("unknown-original")?.status).toBe("unconfirmed");
		expect(
			createPendingTwapStore()
				.getState()
				.submissions.map((entry) => entry.id),
		).toEqual([original.id]);
	});

	it.each(["primary", "all"] as const)(
		"leaves the legacy submission unresolved when two candidates shrink to one after failed %s writes and refresh",
		async (failed) => {
			const legacyActions = createLegacyTwapStore(window.localStorage).getState().actions;
			const submission = addSubmission({ queueId: "legacy-ambiguous" }, legacyActions.add);
			let tab = createPendingTwapStore(window.localStorage);
			readFromTwapTab(() => tab);
			const key = Object.keys(window.localStorage).find((name) => name.endsWith(submission.id));
			if (!key) throw new Error("Expected a legacy pending submission");
			const write = Storage.prototype.setItem;
			const quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
				if (failed === "all" || name === key) throw new DOMException("full", "QuotaExceededError");
				write.call(this, name, value);
			});
			const state = createTwapState();
			mocks.activeData = {
				dex: "",
				user: USER,
				states: [
					[73, state],
					[74, state],
				],
			};
			await act(async () => root.render(createReconciliation()));
			await act(async () => root.render(null));
			quota.mockRestore();

			tab = createPendingTwapStore(window.localStorage);
			mocks.activeData = { dex: "", user: USER, states: [[74, state]] };
			await act(async () => root.render(createReconciliation()));
			expect(tab.getState().submissions.map((entry) => entry.id)).toContain(submission.id);
			await act(async () => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
			expect(getOrderQueueItem("legacy-ambiguous")?.status).toBe("unconfirmed");
		},
	);

	it("settles only the returned ID after an older tab rewrites a partially persisted binding", async () => {
		const sender = createPendingTwapStore(window.localStorage).getState().actions;
		const submission = addSubmission({ queueId: "old-timeout-with-binding" }, sender.add);
		const mainKey = Object.keys(window.localStorage).find((name) => name.endsWith(submission.id));
		const write = Storage.prototype.setItem;
		const quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
			if (key !== mainKey) throw new DOMException("full", "QuotaExceededError");
			write.call(this, key, value);
		});
		expect(sender.recordTwapId(submission.id, 79)).toBe(false);
		quota.mockRestore();
		sender.serve(null);
		await act(async () => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		createLegacyTwapStore(window.localStorage).getState().actions.markUnconfirmed(submission.id, Date.now());
		const restored = createPendingTwapStore(window.localStorage);
		readFromTwapTab(() => restored);

		const state = createTwapState();
		mocks.activeData = { dex: "", user: USER, states: [[80, state]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("old-timeout-with-binding")?.status).toBe("unconfirmed");
		mocks.activeData = { dex: "", user: USER, states: [[79, state]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("old-timeout-with-binding")).toMatchObject({ status: "success", outcome: "twapStarted" });
	});

	it.each([0, TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS])(
		"persists observed ambiguity for a legacy reader when the newer host recovers the submission after %i ms",
		async (age) => {
			const older = createLegacyTwapStore(window.localStorage);
			const submission = addSubmission({ queueId: "legacy-readable-ambiguity" }, older.getState().actions.add);
			vi.setSystemTime(submission.createdAt + age);
			const resumed = createPendingTwapStore(window.localStorage);
			readFromTwapTab(() => resumed);
			const state = createTwapState();
			mocks.activeData = {
				dex: "",
				user: USER,
				states: [
					[73, state],
					[74, state],
				],
			};
			await act(async () => root.render(createReconciliation()));
			mocks.activeData = { dex: "", user: USER, states: [[74, state]] };
			await act(async () => root.render(createReconciliation()));
			await act(async () => root.render(null));

			expect(older.getState().submissions.find((entry) => entry.id === submission.id)).toMatchObject({
				id: submission.id,
				activeBaseline: { ready: false },
				historyBaseline: { ready: false },
			});
		},
	);

	it("keeps an ambiguous pair of new exchange IDs unconfirmed even after one leaves the snapshot", async () => {
		addSubmission({ queueId: "ambiguous-pair", activeKnownIds: [10] });
		const earlier = createTwapState();
		const later = createTwapState({ timestamp: earlier.timestamp + 1 });
		mocks.activeData = {
			dex: "",
			user: USER,
			states: [
				[11, earlier],
				[12, later],
			],
		};
		await act(async () => root.render(createReconciliation()));
		await act(async () => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("ambiguous-pair")?.status).toBe("unconfirmed");

		mocks.activeData = { dex: "", user: USER, states: [[11, earlier]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("ambiguous-pair")?.status).toBe("unconfirmed");
	});

	it("waits for the ID returned by the exchange and settles from its own history", async () => {
		const submission = addSubmission({ queueId: "known-exchange-id" });
		expect(getPendingTwapActions().recordTwapId(submission.id, 79)).toBe(true);
		mocks.activeData = { dex: "", user: USER, states: [[80, createTwapState()]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("known-exchange-id")?.status).toBe("confirming");

		mocks.historyData = {
			isSnapshot: true,
			user: USER,
			history: [{ twapId: 79, state: createTwapState(), time: Date.now(), status: { status: "finished" } }],
		};
		await act(async () => root.render(createReconciliation()));
		const completed = getOrderQueueItem("known-exchange-id");
		expect(completed?.status).toBe("success");
		expect(completed?.message && i18n._(completed.message)).toBe("TWAP finished");
	});

	function createHistoryBuffer() {
		const config = getAccumulateConfig("userTwapHistory");
		if (!config) throw new Error("Expected userTwapHistory accumulator");
		return new RingBuffer<NonNullable<typeof mocks.historyData>["history"][number]>(config.buffer);
	}

	it.each([
		["activated", "waitingForTrigger"],
		["waitingForTrigger", "activated"],
	] as const)("reports an already activated trigger TWAP for tied history ordered %s, %s", async (first, second) => {
		const trigger = { px: "20", above: true };
		const submission = addSubmission({ queueId: "trigger-lifecycle", intent: { trigger } });
		expect(getPendingTwapActions().recordTwapId(submission.id, 73)).toBe(true);
		const state = createTwapState({ trigger });
		const buffer = createHistoryBuffer();
		for (const status of [first, second]) buffer.add([{ twapId: 73, state, time: 200, status: { status } }]);
		const history = buffer.getItems();
		expect(history.map((entry) => entry.status.status)).toEqual([first, second]);
		mocks.historyData = { user: USER, isSnapshot: true, history };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("trigger-lifecycle")).toMatchObject({ status: "success", outcome: "twapStarted" });
	});

	it.each([
		{
			arrival: "distinct seconds",
			events: [
				["activated", 100],
				["terminated", 200],
			],
		},
		{
			arrival: "same second",
			events: [
				["terminated", 200],
				["activated", 200],
			],
		},
	] as const)(
		"settles from the latest lifecycle event in the accumulated TWAP history ($arrival) and releases the reservation",
		async ({ events }) => {
			const submission = addSubmission({ queueId: "history-lifecycle" });
			expect(getPendingTwapActions().recordTwapId(submission.id, 73)).toBe(true);
			await reservePendingSubmission(submission);
			const buffer = createHistoryBuffer();
			const state = createTwapState();
			for (const [status, time] of events) buffer.add([{ twapId: 73, state, time, status: { status } }]);
			const history = buffer.getItems();
			expect(history.map((entry) => entry.status.status)).toEqual(["terminated", "activated"]);
			mocks.historyData = { user: USER, isSnapshot: true, history };
			await act(async () => root.render(createReconciliation()));

			const item = getOrderQueueItem("history-lifecycle");
			expect.soft(item?.status).toBe("canceled");
			expect.soft(item?.message && i18n._(item.message)).toBe("TWAP terminated");
			await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) => {
				expect(
					getOrderAssetReservationState(lease, {
						intentKey: "position-close",
						exclusiveAssetLock: true,
						isRiskReducing: true,
					}),
				).toBe("clear");
			});
		},
	);

	it("keeps contradictory terminal events in the same second unconfirmed until newer history resolves them", async () => {
		const submission = addSubmission({ queueId: "conflicting-history" });
		const actions = getPendingTwapActions();
		expect(actions.recordTwapId(submission.id, 73)).toBe(true);
		const state = createTwapState();
		const buffer = createHistoryBuffer();
		for (const status of ["finished", "terminated"] as const) {
			buffer.add([{ twapId: 73, state, time: 200, status: { status } }]);
		}
		mocks.activeData = { dex: "", user: USER, states: [[73, state]] };
		mocks.historyData = { user: USER, isSnapshot: true, history: buffer.getItems() };
		await act(async () => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("conflicting-history")?.status).toBe("unconfirmed");
		expect(actions.readSubmission(submission.id)?.twapId).toBe(73);

		buffer.add([{ twapId: 73, state, time: 201, status: { status: "finished" } }]);
		mocks.historyData = { user: USER, isSnapshot: true, history: buffer.getItems() };
		await act(async () => root.render(createReconciliation()));
		const item = getOrderQueueItem("conflicting-history");
		expect(item?.status).toBe("success");
		expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
		expect(actions.readSubmission(submission.id)).toBeUndefined();
	});

	it("keeps a bound TWAP pending when contradictory same second endings follow a start with other fields", async () => {
		const submission = addSubmission({ queueId: "conflicting-history", twapId: 73 });
		const state = createTwapState();
		const buffer = createHistoryBuffer();
		buffer.add([{ twapId: 73, state: createTwapState({ sz: "2" }), time: 200, status: { status: "activated" } }]);
		for (const status of ["finished", "terminated"] as const) {
			buffer.add([{ twapId: 73, state, time: 200, status: { status } }]);
		}
		mocks.activeData = { dex: "", user: USER, states: [[73, state]] };
		mocks.historyData = { user: USER, isSnapshot: true, history: buffer.getItems() };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("conflicting-history")?.status).toBe("confirming");
		expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ twapId: 73 });
		expect(hasActiveTwapReservation(73)).toBe(false);
	});

	it("counts contradictory same second endings by an ending when the start of that ID has other fields", async () => {
		const submission = addSubmission({ queueId: "ambiguous-history-ids" });
		const state = createTwapState();
		const buffer = createHistoryBuffer();
		buffer.add([{ twapId: 73, state: createTwapState({ sz: "2" }), time: 200, status: { status: "activated" } }]);
		for (const status of ["finished", "terminated"] as const) {
			buffer.add([{ twapId: 73, state, time: 200, status: { status } }]);
		}
		mocks.activeData = { dex: "", user: USER, states: [[74, state]] };
		mocks.historyData = { user: USER, isSnapshot: true, history: buffer.getItems() };
		await act(async () => root.render(createReconciliation()));
		expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ activeBaseline: { ready: false } });
	});

	it("settles a TWAP whose exchange ID is 0 by that ID", async () => {
		const submission = addSubmission({ queueId: "zero-id", twapId: 0 });
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [{ twapId: 0, state: createTwapState(), time: 200, status: { status: "finished" } }],
		};
		await act(async () => root.render(createReconciliation()));
		const item = getOrderQueueItem("zero-id");
		expect(item?.status).toBe("success");
		expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
		expect(getPendingTwapActions().readSubmission(submission.id)).toBeUndefined();
	});

	it("counts an ID with contradictory same second terminal evidence when another ID matches the intent", async () => {
		const submission = addSubmission({ queueId: "ambiguous-history-ids" });
		const state = createTwapState();
		const buffer = createHistoryBuffer();
		for (const status of ["finished", "terminated"] as const) {
			buffer.add([{ twapId: 73, state, time: 200, status: { status } }]);
		}
		mocks.activeData = { dex: "", user: USER, states: [[74, state]] };
		mocks.historyData = { user: USER, isSnapshot: true, history: buffer.getItems() };
		await act(async () => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		expect(getOrderQueueItem("ambiguous-history-ids")?.status).toBe("unconfirmed");
		expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ activeBaseline: { ready: false } });
	});

	it("does not consume a TWAP ID that was already present in the pre-submit baseline", () => {
		addSubmission({ activeKnownIds: [52] });
		mocks.activeData = { dex: "", user: USER, states: [[52, createTwapState()]] };

		act(() => root.render(createReconciliation()));

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(mocks.successToast).not.toHaveBeenCalled();
	});

	it("does not count a TWAP ID from the pre-submit baseline towards ambiguity", async () => {
		const submission = addSubmission({ queueId: "baseline-known", activeKnownIds: [52] });
		const state = createTwapState();
		mocks.activeData = {
			dex: "",
			user: USER,
			states: [
				[52, state],
				[53, state],
			],
		};

		await act(async () => root.render(createReconciliation()));

		expect(createPendingTwapStore(window.localStorage).getState().actions.readSubmission(submission.id)).toMatchObject({
			activeBaseline: { ready: true },
			historyBaseline: { ready: true },
		});
		expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
		expect(getOrderQueueItem("baseline-known")?.status).toBe("confirming");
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
		const submission = addSubmission();
		expect(getPendingTwapActions().recordTwapId(submission.id, 53)).toBe(true);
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

	it("does not settle a bound TWAP from an active row whose fields do not match the order", async () => {
		const submission = addSubmission({ queueId: "mismatched-active", twapId: 54 });
		await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
		const held = holdAssetLockRequests();
		mocks.activeData = { dex: "", user: USER, states: [[54, createTwapState({ minutes: 60 })]] };

		await act(async () => root.render(createReconciliation()));

		expect(held).toHaveLength(0);
		expect(hasReservation(submission.id)).toBe(true);
		expect(hasActiveTwapReservation(54)).toBe(false);
		expect(getOrderQueueItem("mismatched-active")?.status).toBe("confirming");
		expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 54 });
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

	it("keeps an unbound TWAP on its initiating tab unconfirmed after a retry became possible", async () => {
		const submission = addSubmission();
		await act(async () => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		mocks.activeData = { dex: "", user: USER, states: [[55, createTwapState()]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem(`reconcile-${submission.id}`)?.status).toBe("unconfirmed");
		expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
	});

	it("accepts a late TWAP with its bound exchange ID after the local hard lock has been released", async () => {
		const submission = addSubmission();
		expect(getPendingTwapActions().recordTwapId(submission.id, 55)).toBe(true);
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);
		getPendingTwapActions().markUnconfirmed(submission.id, Date.now());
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

	describe("a creation waiting for the asset lock", () => {
		async function startWaiting(twapId = 70, bound = true) {
			const held = holdAssetLockRequests();
			await act(async () => root.render(createReconciliation()));
			const submission = await act(async () => addSubmission({ queueId: "waiting-twap" }));
			if (bound) await act(async () => expect(getPendingTwapActions().recordTwapId(submission.id, twapId)).toBe(true));
			mocks.activeData = { dex: "", user: USER, states: [[twapId, createTwapState()]] };
			await act(async () => root.render(createReconciliation()));
			expect(held).toHaveLength(bound ? 1 : 0);
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			return { held, submission, first: held[0] };
		}

		function expectNoActiveReservation() {
			const reservations = Object.keys(localStorage).filter((key) => key.startsWith("sairn-order-asset-reservations"));
			expect(reservations).toEqual([]);
		}

		it("expires at two minutes and ignores a grant delivered after abort", async () => {
			const { first, submission } = await startWaiting();
			await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS - 1));
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			await act(() => vi.advanceTimersByTimeAsync(1));
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("unconfirmed");
			expect(first.signal?.aborted).toBe(true);
			await act(() => first.grant());
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({
				unconfirmedAt: Date.now(),
				twapId: 70,
			});
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("unconfirmed");
			expectNoActiveReservation();
		});

		it("settles a grant that arrives one millisecond before the deadline", async () => {
			const { first, submission } = await startWaiting();
			vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS - 1);
			await act(() => first.grant());
			expect(getOrderQueueItem("waiting-twap")).toMatchObject({ status: "success", outcome: "twapStarted" });
			expect(hasActiveTwapReservation(70)).toBe(true);
			expect(getPendingTwapActions().readSubmission(submission.id)).toBeUndefined();
		});

		it.each([0, 1])("checks the deadline at grant when the expiry timer has not run yet (+%i ms)", async (offset) => {
			const { first, submission } = await startWaiting();
			vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS + offset);
			await act(() => first.grant());
			expect(getOrderQueueItem("waiting-twap")?.status).not.toBe("success");
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
			expect(getPendingTwapActions().readSubmission(submission.id)?.unconfirmedAt).toBeUndefined();
			expectNoActiveReservation();
		});

		it.each([
			{ leave: "owner switch", bound: true },
			{ leave: "owner switch", bound: false },
			{ leave: "unmount", bound: true },
			{ leave: "unmount", bound: false },
		])(
			"hands ownership to the second reconciliation host on $leave, waiting for the asset only with an exchange ID (bound: $bound)",
			async ({ leave, bound }) => {
				const { first, held, submission } = await startWaiting(70, bound);
				const storageKey = Object.keys(localStorage).find(
					(key) => key.includes(":submission:") && key.endsWith(submission.id),
				);
				if (!storageKey) throw new Error("Expected persisted TWAP submission");
				vi.resetModules();
				const { TwapReconciliation: SecondHost } = await import("@/components/trade/twap-reconciliation");
				const { getPendingTwapActions: otherActions } = await import("@/stores/use-pending-twap-store");
				const { getOrderQueueItem: otherQueue } = await import("@/stores/use-order-queue-store");
				const second = createI18nRoot(document.createElement("div"));
				try {
					await act(async () => second.render(createElement(TabOwner, { value: USER }, createElement(SecondHost))));
					expect(otherActions().owns(submission.id)).toBe(false);
					expect(otherQueue("waiting-twap")).toBeUndefined();
					if (leave === "owner switch") {
						mocks.clientKey = "0x2222222222222222222222222222222222222222";
						await act(async () => root.render(createReconciliation()));
					} else {
						await act(async () => root.render(createElement(OrderQueueProbe)));
					}
					expect(otherActions().owns(submission.id)).toBe(true);
					expect(getPendingTwapActions().owns(submission.id)).toBe(false);
					if (first) {
						expect(first.signal?.aborted).toBe(true);
						await act(() => first.grant());
					}
					expect(otherActions().readSubmission(submission.id)?.id).toBe(submission.id);
					expect(otherQueue("waiting-twap")?.status).toBe("confirming");
					expectNoActiveReservation();
					if (held[1]) await act(() => held[1].grant());
					if (bound) {
						expect(held).toHaveLength(2);
						expect(otherActions().readSubmission(submission.id)).toBeUndefined();
						expect(otherQueue("waiting-twap")).toMatchObject({ status: "success", outcome: "twapStarted" });
						expect(localStorage.getItem(storageKey)).toBeNull();
						if (leave === "owner switch") {
							expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
							await act(async () => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
							expect(getOrderQueueItem("waiting-twap")).toBeUndefined();
						}
					} else {
						await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
						expect(otherQueue("waiting-twap")?.status).toBe("unconfirmed");
						expect(otherActions().readSubmission(submission.id)).toMatchObject({
							id: submission.id,
							unconfirmedAt: Date.now(),
						});
						expect(otherActions().readSubmission(submission.id)?.twapId).toBeUndefined();
						expect(held).toHaveLength(0);
						expectNoActiveReservation();
					}
				} finally {
					await act(async () => second.unmount());
				}
			},
		);

		it("drops a vanished candidate at lock grant and settles from subsequent terminal evidence", async () => {
			const { first, held, submission } = await startWaiting();
			mocks.activeData = { dex: "", user: USER, states: [] };
			await act(async () => root.render(createReconciliation()));
			await act(() => first.grant());

			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
			expectNoActiveReservation();

			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [{ twapId: 70, state: createTwapState(), time: Date.now(), status: { status: "finished" } }],
			};
			await act(async () => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expect(held.length).toBeGreaterThan(1);
			await act(() => held[held.length - 1].grant());
			const item = getOrderQueueItem("waiting-twap");
			expect(item?.status).toBe("success");
			expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
			expectNoActiveReservation();
		});

		it("uses the terminal status received while waiting instead of promoting the former active candidate", async () => {
			const { first } = await startWaiting();
			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [{ twapId: 70, state: createTwapState(), time: Date.now(), status: { status: "finished" } }],
			};
			await act(async () => root.render(createReconciliation()));
			await act(() => first.grant());
			const item = getOrderQueueItem("waiting-twap");
			expect(item?.status).toBe("success");
			expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
			expectNoActiveReservation();
		});

		it("never waits without an exchange ID and remembers an ambiguous snapshot even when the first candidate becomes unique again", async () => {
			const { held, submission } = await startWaiting(11, false);
			const state = createTwapState();
			mocks.activeData = {
				dex: "",
				user: USER,
				states: [
					[11, state],
					[12, state],
				],
			};
			await act(async () => root.render(createReconciliation()));
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({
				activeBaseline: { ready: false },
				historyBaseline: { ready: false },
			});
			mocks.activeData = { dex: "", user: USER, states: [[11, state]] };
			await act(async () => root.render(createReconciliation()));
			await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("unconfirmed");
			expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
			expect(held).toHaveLength(0);
			expectNoActiveReservation();
		});

		it("does not let a lagging active row win over a newer history entry of the same ID that does not match the order", async () => {
			const trigger = { px: "2500", above: true };
			const held = holdAssetLockRequests();
			await act(async () => root.render(createReconciliation()));
			const submission = await act(async () =>
				addSubmission({ queueId: "waiting-twap", intent: { trigger }, twapId: 70 }),
			);
			mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState({ trigger })]] };
			await act(async () => root.render(createReconciliation()));
			expect(held).toHaveLength(1);

			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [
					{ twapId: 70, state: createTwapState({ trigger: null }), time: Date.now(), status: { status: "finished" } },
				],
			};
			await act(async () => root.render(createReconciliation()));
			await act(() => held[0].grant());

			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
			expectNoActiveReservation();
		});

		it.each(
			(["terminated", "finished", "stopped", "error"] as const).flatMap((ending) =>
				(["activated", "waitingForTrigger"] as const).map((running) => ({ ending, running })),
			),
		)(
			"does not promote a TWAP read as $ending before the asset lock that reads as $running under it until a later read agrees",
			async ({ ending, running }) => {
				const trigger = running === "waitingForTrigger" ? { px: "2500", above: true } : null;
				const submission = addSubmission({ queueId: "waiting-twap", intent: { trigger }, twapId: 70 });
				await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
				const held = holdAssetLockRequests();
				const state = createTwapState({ trigger });
				const status = ending === "error" ? { status: ending, description: "TWAP rejected" } : { status: ending };
				mocks.historyData = { user: USER, isSnapshot: true, history: [{ twapId: 70, state, time: 200, status }] };
				await act(async () => root.render(createReconciliation()));
				expect(held).toHaveLength(1);

				if (running === "activated") {
					mocks.historyData = { user: USER, isSnapshot: true, history: [] };
					mocks.activeData = { dex: "", user: USER, states: [[70, state]] };
				} else {
					mocks.historyData = {
						user: USER,
						isSnapshot: true,
						history: [{ twapId: 70, state, time: 100, status: { status: "waitingForTrigger" } }],
					};
				}
				await act(async () => root.render(createReconciliation()));
				await act(() => held[0].grant());
				expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
				expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
				expect(hasReservation(submission.id)).toBe(true);
				expect(hasActiveTwapReservation(70)).toBe(false);

				await act(() => vi.advanceTimersByTimeAsync(1_000));
				expect(held).toHaveLength(2);
				await act(() => held[1].grant());
				const item = getOrderQueueItem("waiting-twap");
				expect(item?.status).toBe("success");
				if (running === "activated") expect(item?.outcome).toBe("twapStarted");
				else expect(item?.message && i18n._(item.message)).toBe("TWAP waiting for trigger");
				expect(hasReservation(submission.id)).toBe(false);
				expect(hasActiveTwapReservation(70)).toBe(true);
			},
		);

		it.each([
			{ label: "terminated", endings: ["terminated"], settled: { status: "canceled", message: "TWAP terminated" } },
			{ label: "finished", endings: ["finished"], settled: { status: "success", message: "TWAP finished" } },
			{ label: "stopped", endings: ["stopped"], settled: { status: "canceled", message: "TWAP stopped" } },
			{ label: "error", endings: ["error"], settled: { status: "failed", message: undefined } },
			{ label: "two different endings in one second", endings: ["finished", "terminated"], settled: undefined },
		] as const)(
			"does not let a fresh active row settle a TWAP whose history is stale and already shows it $label",
			async ({ endings, settled }) => {
				const { first, held, submission } = await startWaiting();
				mocks.historyData = {
					user: USER,
					isSnapshot: true,
					history: endings.map((ending) => ({
						twapId: 70,
						state: createTwapState(),
						time: 200,
						status: ending === "error" ? { status: ending, description: "TWAP rejected" } : { status: ending },
					})),
				};
				mocks.historyStale = true;
				await act(async () => root.render(createReconciliation()));
				await act(() => first.grant());
				expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
				expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
				expectNoActiveReservation();

				mocks.historyStale = false;
				await act(async () => root.render(createReconciliation()));
				if (!settled) {
					expect(held).toHaveLength(1);
					expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
					expectNoActiveReservation();
					return;
				}
				expect(held.length).toBeGreaterThan(1);
				await act(() => held[held.length - 1].grant());
				const item = getOrderQueueItem("waiting-twap");
				expect(item?.status).toBe(settled.status);
				if (settled.message) expect(item?.message && i18n._(item.message)).toBe(settled.message);
				expectNoActiveReservation();
			},
		);

		it("keeps an ending seen while waiting when the history turns stale before the asset lock is granted", async () => {
			const { first, held, submission } = await startWaiting();
			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: [{ twapId: 70, state: createTwapState(), time: 200, status: { status: "finished" } }],
			};
			await act(async () => root.render(createReconciliation()));
			mocks.historyStale = true;
			await act(async () => root.render(createReconciliation()));
			await act(() => first.grant());
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
			expectNoActiveReservation();

			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expect(getOrderQueueItem("waiting-twap")?.status).toBe("confirming");
			mocks.historyStale = false;
			await act(async () => root.render(createReconciliation()));
			const last = held[held.length - 1];
			expect(held.length).toBeGreaterThan(1);
			await act(() => last.grant());
			const item = getOrderQueueItem("waiting-twap");
			expect(item?.status).toBe("success");
			expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
			expectNoActiveReservation();
		});

		it.each([
			{ twapId: 42, neighbour: 43 },
			{ twapId: 0, neighbour: 1 },
			{ twapId: 4_294_967_296, neighbour: 0 },
		])(
			"releases the pending and the exact active reservation of an ended TWAP in the one lease it settles in (ID $twapId)",
			async ({ twapId, neighbour }) => {
				const submission = addSubmission({ queueId: "same-lease", twapId });
				await reservePendingSubmission(submission, submission.createdAt + 60 * 60_000);
				await reserveActiveTwap(twapId);
				await reserveActiveTwap(neighbour);
				expect(hasReservation(submission.id)).toBe(true);
				expect(hasActiveTwapReservation(twapId)).toBe(true);
				const held = holdAssetLockRequests();
				mocks.historyData = {
					user: USER,
					isSnapshot: true,
					history: [{ twapId, state: createTwapState(), time: 200, status: { status: "terminated" } }],
				};
				await act(async () => root.render(createReconciliation()));
				expect(held).toHaveLength(1);

				await act(() => held[0].grant());
				expect(held).toHaveLength(1);
				expect(hasReservation(submission.id)).toBe(false);
				expect(hasActiveTwapReservation(twapId)).toBe(false);
				expect(hasActiveTwapReservation(neighbour)).toBe(true);
				const item = getOrderQueueItem("same-lease");
				expect(item?.status).toBe("canceled");
				expect(item?.message && i18n._(item.message)).toBe("TWAP terminated");
			},
		);
	});

	describe("resumes the same unconfirmed TWAP after storage is unreadable at lock grant", () => {
		type Fault = "pending record" | "claim recheck" | "evidence" | "evidence after a legacy write";

		async function failRead(fault: Fault, initial: "active" | "finished" = "finished", firstRead = false) {
			const held = firstRead ? undefined : holdAssetLockRequests("hold-first");
			const actions = getPendingTwapActions();
			const previous = addSubmission();
			expect(actions.recordTwapId(previous.id, 69)).toBe(true);
			actions.remove(previous.id);
			const submission = addSubmission({ queueId: "storage-recovery" });
			expect(actions.recordTwapId(submission.id, 70)).toBe(true);
			actions.markUnconfirmed(submission.id, Date.now());
			const mainKey = Object.keys(localStorage).find((name) => name.endsWith(submission.id));
			const evidenceId = fault === "evidence" ? previous.id : submission.id;
			const evidenceKey = Object.keys(localStorage).find((name) => name.includes(`:${evidenceId}:`));
			if (!mainKey || !evidenceKey) throw new Error("Expected a pending TWAP and its evidence");
			if (fault === "evidence after a legacy write") {
				const raw = JSON.parse(localStorage.getItem(mainKey) ?? "{}");
				delete raw.twapId;
				localStorage.setItem(mainKey, JSON.stringify(raw));
			}
			const finished = {
				user: USER,
				isSnapshot: true as const,
				history: [{ twapId: 70, state: createTwapState(), time: Date.now(), status: { status: "finished" as const } }],
			};
			if (initial === "finished") mocks.historyData = finished;
			else mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState()]] };
			if (held) {
				await act(async () => root.render(createReconciliation()));
				expect(held).toHaveLength(1);
			}

			let mainReads = 0;
			const getItem = Storage.prototype.getItem;
			const unreadable = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
				if (key === mainKey) {
					mainReads += 1;
					if (fault === "pending record" || (fault === "claim recheck" && mainReads % 2 === 0))
						throw new Error("pending record temporarily unreadable");
				}
				if (key === evidenceKey && fault.startsWith("evidence")) throw new Error("evidence temporarily unreadable");
				return getItem.call(this, key);
			});
			if (held) await act(() => held[0].grant());
			else await act(async () => root.render(createReconciliation()));
			expect(getOrderQueueItem("storage-recovery")?.status).toBe("unconfirmed");
			return { finished, mainKey, submission, restore: () => unreadable.mockRestore() };
		}

		function expectFinished(id: string) {
			const item = getOrderQueueItem("storage-recovery");
			expect(item?.status).toBe("success");
			expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
			expect(getPendingTwapActions().readSubmission(id)).toBeUndefined();
		}

		it("rechecks on a fresh history frame", async () => {
			const { finished, restore, submission } = await failRead("pending record", "active");
			restore();
			mocks.historyData = finished;
			await act(async () => root.render(createReconciliation()));
			expectFinished(submission.id);
		});

		it.each(["pending record", "claim recheck", "evidence", "evidence after a legacy write"] as const)(
			"retries the unchanged finished snapshot by clock alone when the %s is unavailable",
			async (fault) => {
				const { restore, submission } = await failRead(fault);
				await act(() => vi.advanceTimersByTimeAsync(1_000));
				expect(getOrderQueueItem("storage-recovery")?.status).toBe("unconfirmed");
				restore();
				await act(() => vi.advanceTimersByTimeAsync(1_000));
				expectFinished(submission.id);
			},
		);

		it("schedules the first strict recheck from an in-memory exact ID and finished snapshot", async () => {
			const { restore, submission } = await failRead("pending record", "finished", true);
			restore();
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expectFinished(submission.id);
		});

		it("stops retrying when the pending record is gone", async () => {
			const { mainKey, restore, submission } = await failRead("pending record");
			restore();
			localStorage.removeItem(mainKey);
			const read = vi.spyOn(getPendingTwapActions(), "readSubmission");
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expect(read).toHaveBeenCalledWith(submission.id);
			read.mockClear();
			await act(() => vi.advanceTimersByTimeAsync(3_000));
			expect(read).not.toHaveBeenCalled();
			expect(getOrderQueueItem("storage-recovery")?.status).toBe("unconfirmed");
		});
	});

	describe("recovers the first finished snapshot after a storage fault", () => {
		function publishFinished(ids: number[]) {
			mocks.historyData = {
				user: USER,
				isSnapshot: true,
				history: ids.map((twapId) => ({
					twapId,
					state: createTwapState(),
					time: Date.now(),
					status: { status: "finished" },
				})),
			};
		}

		function denyRead(key: string) {
			const getItem = Storage.prototype.getItem;
			return vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, name) {
				if (name === key) throw new Error("TWAP storage temporarily unreadable");
				return getItem.call(this, name);
			});
		}

		function storageKey(id: string, evidence: boolean) {
			const key = Object.keys(localStorage).find((name) => (evidence ? name.includes(`:${id}:`) : name.endsWith(id)));
			if (!key) throw new Error("Missing TWAP fixture key");
			return key;
		}

		function expectFinished() {
			const item = getOrderQueueItem("first-snapshot");
			expect(item?.status).toBe("success");
			expect(item?.message && i18n._(item.message)).toBe("TWAP finished");
		}

		it.each([
			{ fault: "main", bound: true },
			{ fault: "own evidence", bound: true },
			{ fault: "other evidence", bound: true },
			{ fault: "main", bound: false },
		])(
			"rechecks an initiating page after $fault recovers and settles only with an exchange ID (bound: $bound)",
			async ({ fault, bound }) => {
				const actions = getPendingTwapActions();
				const previous = addSubmission();
				expect(actions.recordTwapId(previous.id, 69)).toBe(true);
				actions.remove(previous.id);
				await act(async () => root.render(createReconciliation()));
				const submission = await act(async () =>
					addSubmission({ queueId: "first-snapshot", twapId: bound ? 70 : undefined }),
				);
				const key = storageKey(fault === "other evidence" ? previous.id : submission.id, fault !== "main");
				const denied = denyRead(key);
				const lockRequest = vi.spyOn(navigator.locks, "request");
				const assetLock = getOrderAssetLockName({ env: "Mainnet", owner: USER }, 7);
				publishFinished([70]);
				await act(async () => root.render(createReconciliation()));
				expect(lockRequest.mock.calls.some(([name]) => name === assetLock)).toBe(false);
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("confirming");
				denied.mockRestore();
				await act(() => vi.advanceTimersByTimeAsync(1_000));
				if (bound) {
					expectFinished();
					return;
				}
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("confirming");
				expect(lockRequest.mock.calls.some(([name]) => name === assetLock)).toBe(false);
				await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("unconfirmed");
				expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
			},
		);

		it.each([false, true])(
			"keeps an initiating request unknown when an unreadable snapshot with two candidates shrinks, disable read fault=%s",
			async (blockDisable) => {
				await act(async () => root.render(createReconciliation()));
				const submission = await act(async () => addSubmission({ queueId: "first-snapshot" }));
				const denied = denyRead(storageKey(submission.id, false));
				publishFinished([70, 71]);
				await act(async () => root.render(createReconciliation()));
				denied.mockRestore();
				let disableFault: { mockRestore: () => void } | undefined;
				if (blockDisable) {
					const actions = getPendingTwapActions();
					const disable = actions.disableIntentMatching;
					const main = storageKey(submission.id, false);
					disableFault = vi.spyOn(actions, "disableIntentMatching").mockImplementation((id) => {
						const fault = denyRead(main);
						try {
							disable(id);
						} finally {
							fault.mockRestore();
						}
					});
				}
				publishFinished([71]);
				await act(async () => root.render(createReconciliation()));
				publishFinished([71]);
				await act(async () => root.render(createReconciliation()));
				disableFault?.mockRestore();
				if (blockDisable) {
					const pending = getPendingTwapActions().readSubmission(submission.id);
					expect(pending && getPendingTwapActions().canUseTwapId(pending, 71)).toBe(false);
				} else {
					expect(
						createPendingTwapStore(window.localStorage).getState().actions.readSubmission(submission.id),
					).toMatchObject({ activeBaseline: { ready: false }, historyBaseline: { ready: false } });
				}
				await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("unconfirmed");
				expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
			},
		);

		it("uses an observation during the fault only while a fresh matching candidate is still present", async () => {
			await act(async () => root.render(createReconciliation()));
			const submission = await act(async () => addSubmission({ queueId: "first-snapshot", twapId: 70 }));
			const denied = denyRead(storageKey(submission.id, false));
			publishFinished([70]);
			await act(async () => root.render(createReconciliation()));
			publishFinished([]);
			await act(async () => root.render(createReconciliation()));
			denied.mockRestore();
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expect(getOrderQueueItem("first-snapshot")?.status).toBe("confirming");
			expect(getPendingTwapActions().readSubmission(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });

			publishFinished([70]);
			await act(async () => root.render(createReconciliation()));
			expectFinished();
		});

		it("preserves an SDK receipt through quota retries, timeout and a first read fault", async () => {
			const tab = createPendingTwapStore(localStorage);
			readFromTwapTab(() => tab);
			const actions = tab.getState().actions;
			const submission = addSubmission({ queueId: "first-snapshot" }, actions.add);
			const key = storageKey(submission.id, false);
			const quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new DOMException("full", "QuotaExceededError");
			});
			expect(actions.recordTwapId(submission.id, 70, "sdk")).toBe(false);
			const seen: Array<number | undefined> = [];
			const unsubscribe = tab.subscribe((state) => {
				const pending = state.submissions.find((entry) => entry.id === submission.id);
				if (pending) seen.push(pending.twapId);
			});
			actions.prune(Date.now());
			vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);
			actions.markUnconfirmed(submission.id, Date.now());
			const denied = denyRead(key);
			publishFinished([70]);
			await act(async () => root.render(createReconciliation()));
			expect(getOrderQueueItem("first-snapshot")?.status).toBe("unconfirmed");
			denied.mockRestore();
			await act(() => vi.advanceTimersByTimeAsync(2_000));
			unsubscribe();
			expect.soft(seen).not.toContain(undefined);
			expect.soft(tab.getState().submissions[0]?.twapId).toBe(70);
			expect(getOrderQueueItem("first-snapshot")?.status).toBe("unconfirmed");
			quota.mockRestore();
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			expectFinished();
		});

		it.each([true, false])("checks the recovered evidence on a cold tab, bound=%s", async (bound) => {
			const actions = getPendingTwapActions();
			const submission = addSubmission({ queueId: "first-snapshot" });
			if (bound) {
				expect(actions.recordTwapId(submission.id, 70)).toBe(true);
				vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);
				createLegacyTwapStore(localStorage).getState().actions.markUnconfirmed(submission.id, Date.now());
			}
			const denied = denyRead(storageKey(submission.id, true));
			const cold = createPendingTwapStore(localStorage);
			expect(cold.getState().submissions[0]?.twapId).toBeUndefined();
			readFromTwapTab(() => cold);
			publishFinished(bound ? [71, 70] : [70]);
			await act(async () => root.render(createReconciliation()));
			expect(getOrderQueueItem("first-snapshot")?.status).toBe(bound ? "unconfirmed" : "confirming");
			denied.mockRestore();
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			if (bound) {
				expectFinished();
				const evidence = JSON.parse(localStorage.getItem(storageKey(submission.id, true)) ?? "null");
				expect(evidence.twapId).toBe(70);
			} else {
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("confirming");
				await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS - 1_000));
				expect(getOrderQueueItem("first-snapshot")?.status).toBe("unconfirmed");
				expect(cold.getState().submissions[0]?.id).toBe(submission.id);
			}
		});
	});

	it("stops retrying a busy asset when the unconfirmed submission reaches its retention deadline", async () => {
		const submission = addSubmission();
		expect(getPendingTwapActions().recordTwapId(submission.id, 70)).toBe(true);
		getPendingTwapActions().markUnconfirmed(
			submission.id,
			submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
		);
		vi.setSystemTime(submission.createdAt + TWAP_RECONCILIATION_MAX_AGE_MS - 1);
		const held = holdAssetLockRequests();
		mocks.activeData = { dex: "", user: USER, states: [[70, createTwapState()]] };
		await act(async () => root.render(createReconciliation()));
		expect(getPendingTwapActions().readSubmission(submission.id)).toBeDefined();

		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(getPendingTwapActions().readSubmission(submission.id)).toBeUndefined();
		expect(held).toHaveLength(0);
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

		it.each(["activated", "waitingForTrigger", "finished", "terminated", "stopped", "error"] as const)(
			"does not claim a unique matching TWAP in history as %s without a receipt id",
			async (historyStatus) => {
				const trigger = { px: "2500", above: true };
				const held = holdAssetLockRequests();
				await act(async () => root.render(createReconciliation()));
				const submission = await act(async () => addSubmission({ queueId: "waiting-trigger", intent: { trigger } }));
				const status =
					historyStatus === "error"
						? { status: historyStatus, description: "TWAP rejected" }
						: { status: historyStatus };
				mocks.historyData = {
					user: USER,
					isSnapshot: true,
					history: [{ twapId: 80, state: createTwapState({ trigger }), time: 200, status }],
				};
				await act(async () => root.render(createReconciliation()));
				expect(held).toHaveLength(0);
				expect(getOrderQueueItem("waiting-trigger")?.status).toBe("confirming");
				expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();

				await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
				expect(getOrderQueueItem("waiting-trigger")?.status).toBe("unconfirmed");
				expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBeUndefined();
				expect(held).toHaveLength(0);
			},
		);

		it("follows the receipt id even when an earlier TWAP with the same fields is listed", async () => {
			const submission = addSubmission({ twapId: 99 });
			const earlier = createTwapState({ timestamp: Date.now() - 60_000 });
			mocks.activeData = {
				dex: "",
				user: USER,
				states: [
					[99, earlier],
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
				expect.anything(),
				expect.objectContaining({ twapId: 99, activeStartedAt: earlier.timestamp }),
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
			expect(getPendingTwapActions().recordTwapId(submission.id, 99, "sdk")).toBe(false);
			setItem.mockRestore();

			expect(getPendingTwapActions().readSubmission(submission.id)?.twapId).toBe(99);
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

		mocks.activeData = { dex: "", user: USER, states: [[71, createTwapState()]] };
		await act(async () => {
			root.render(createReconciliation());
			for (let index = 0; index < 5; index += 1) await Promise.resolve();
		});
		expect(getOrderQueueItem(queueId)).toMatchObject({ status: "unconfirmed", dismissed: true });
		await act(async () => {
			expect(getPendingTwapActions().recordTwapId(submission.id, 71)).toBe(true);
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

		it.each([
			["terminated", "finished"],
			["finished", "terminated"],
		] as const)(
			"stays neutral when the history lists %s and %s for the TWAP in the same second",
			async (first, second) => {
				setHistory([
					{ twapId: 96, status: first },
					{ twapId: 96, status: second },
				]);
				const cancellation = await renderWithoutActiveTwap(96);
				expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(1);

				await act(() => vi.advanceTimersByTimeAsync(TRADING_ACTION_CONFIRMATION_TIMEOUT_MS));
				expect(getPendingTradingActionSnapshot().twapCancellations).toHaveLength(0);
				expectActionFeedback(cancellation.id, "unconfirmed", NEUTRAL);
			},
		);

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
	it("clears the exact active reservation if the TWAP ends while settlement deletion is retried", async () => {
		const submission = addSubmission({ queueId: "pending-cleanup" });
		expect(getPendingTwapActions().recordTwapId(submission.id, 73)).toBe(true);
		const key = Object.keys(localStorage).find((key) => key.endsWith(submission.id));
		const remove = Storage.prototype.removeItem;
		const blocked = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, k) {
			if (k === key) throw new Error("storage deletion failed");
			return remove.call(this, k);
		});
		const state = createTwapState();
		mocks.activeData = { dex: "", user: USER, states: [[73, state]] };
		await act(async () => root.render(createReconciliation()));
		expect(getOrderQueueItem("pending-cleanup")?.status).toBe("confirming");
		const reservationKey = Object.keys(localStorage).find((k) => k.startsWith("sairn-order-asset-reservations"));
		if (!reservationKey) throw new Error("Expected the active reservation");
		expect(localStorage.getItem(reservationKey)).toContain("active-twap:73");
		blocked.mockRestore();

		mocks.activeData = { dex: "", user: USER, states: [] };
		mocks.historyData = {
			isSnapshot: true,
			user: USER,
			history: [{ twapId: 73, state, time: 200, status: { status: "terminated" } }],
		};
		await act(async () => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(getOrderQueueItem("pending-cleanup")?.status).toBe("canceled");
		expect(localStorage.getItem(reservationKey) ?? "").not.toContain("active-twap:73");
	});

	it("keeps the timeout visible and backs off failed unconfirmedAt writes across refreshes of the store", async () => {
		const submission = addSubmission({ queueId: "storage-quota-timeout" });
		const key = Object.keys(localStorage).find((key) => key.endsWith(submission.id));
		if (!key) throw new Error("Expected the pending TWAP main record");
		const write = Storage.prototype.setItem;
		let denied = true;
		let attempts = 0;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k, value) {
			if (k === key && JSON.parse(value).unconfirmedAt !== undefined) {
				attempts++;
				if (denied) throw new DOMException("Quota exceeded", "QuotaExceededError");
			}
			return write.call(this, k, value);
		});

		await act(async () => root.render(createReconciliation()));
		await act(() => vi.advanceTimersByTimeAsync(TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS));
		const expiredAt = Date.now();
		expect(getOrderQueueItem("storage-quota-timeout")?.status).toBe("unconfirmed");
		expect(getPendingTwapActions().readSubmission(submission.id)?.unconfirmedAt).toBe(expiredAt);
		expect(attempts).toBe(1);
		act(() => {
			dismissOrderQueueItem("storage-quota-timeout");
			window.dispatchEvent(new StorageEvent("storage", { key }));
			getPendingTwapActions().prune(Date.now());
		});
		await act(() => vi.advanceTimersByTimeAsync(999));
		expect(attempts).toBe(1);
		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(attempts).toBe(2);
		denied = false;
		await act(() => vi.advanceTimersByTimeAsync(1_999));
		expect(attempts).toBe(2);
		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(attempts).toBe(3);
		expect(JSON.parse(localStorage.getItem(key) ?? "{}").unconfirmedAt).toBe(expiredAt);
		expect(getOrderQueueItem("storage-quota-timeout")).toMatchObject({ status: "unconfirmed", dismissed: true });
	});

	describe("an active TWAP reservation whose TWAP ended somewhere else", () => {
		const OTHER_USER = "0x2222222222222222222222222222222222222222" as const;
		let reservedAt: number;

		async function receiveActiveTwaps(ageMs: number, twapIds: number[] = [], user: `0x${string}` = USER) {
			vi.setSystemTime(reservedAt + ageMs);
			mocks.activeLastMessageAt = Date.now();
			mocks.activeData = { dex: "", user, states: twapIds.map((twapId) => [twapId, createTwapState()]) };
			await act(async () => root.render(createReconciliation()));
		}

		beforeEach(() => {
			reservedAt = Date.now();
		});

		it("is released by a current snapshot two minutes later that does not list the TWAP", async () => {
			await reserveActiveTwap(42);

			await receiveActiveTwaps(119_000);
			expect(hasActiveTwapReservation(42)).toBe(true);

			await receiveActiveTwaps(121_000);
			expect(hasActiveTwapReservation(42)).toBe(false);
		});

		it("releases only the TWAP that is no longer listed", async () => {
			await reserveActiveTwap(42);
			await reserveActiveTwap(43);

			await receiveActiveTwaps(121_000, [43]);

			expect(hasActiveTwapReservation(42)).toBe(false);
			expect(hasActiveTwapReservation(43)).toBe(true);
		});

		it("is kept while the snapshot is stale", async () => {
			await reserveActiveTwap(42);
			mocks.activeStale = true;

			await receiveActiveTwaps(121_000);

			expect(hasActiveTwapReservation(42)).toBe(true);
		});

		it("is kept when the snapshot belongs to another account", async () => {
			await reserveActiveTwap(42);

			await receiveActiveTwaps(121_000, [], OTHER_USER);

			expect(hasActiveTwapReservation(42)).toBe(true);
		});

		it("is kept when it was made on another network", async () => {
			await reserveActiveTwap(42, "Testnet");

			await receiveActiveTwaps(121_000);

			expect(hasActiveTwapReservation(42)).toBe(true);
		});

		it("waits for the next snapshot without queueing a lock request while the market is busy", async () => {
			await reserveActiveTwap(42);
			const waiting = holdAssetLockRequests();

			await receiveActiveTwaps(121_000);
			await receiveActiveTwaps(126_000);
			expect(hasActiveTwapReservation(42)).toBe(true);
			expect(waiting).toHaveLength(0);

			installExclusiveLockManager();
			await receiveActiveTwaps(131_000);
			expect(hasActiveTwapReservation(42)).toBe(false);
		});
	});

	it("remembers the start of a listed TWAP for a list of running TWAPs that is opened later", async () => {
		let facts: ReturnType<typeof useConfirmedTwapFacts> | undefined;
		function LaterTab() {
			facts = useConfirmedTwapFacts({ user: USER, activeIds: [42], isActiveListCurrent: true, events: [] });
			return null;
		}
		const renderHost = (isTabOpen: boolean) =>
			createElement(Fragment, null, createReconciliation(), isTabOpen ? createElement(LaterTab) : null);
		mocks.activeData = { dex: "", user: USER, states: [[42, createTwapState()]] };
		mocks.historyData = {
			user: USER,
			isSnapshot: true,
			history: [{ twapId: 42, time: 1_000, state: createTwapState(), status: { status: "activated" } }],
		};
		await act(async () => root.render(renderHost(false)));
		mocks.historyData = { user: USER, isSnapshot: true, history: [] };
		await act(async () => root.render(renderHost(false)));

		await act(async () => root.render(renderHost(true)));

		expect(facts?.get(42)).toEqual({ activatedAt: 1_000_000, hasEnded: false });
	});

	describe("an active reservation the previous version wrote for a TWAP with a trigger", () => {
		const SEVEN_DAYS = 7 * 24 * 60 * 60_000;
		const MARGIN = TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
		const TRIGGER = "60000:below";
		let reservedAt: number;

		async function writeLegacy(trigger = TRIGGER, minutes = 5, env: "Mainnet" | "Testnet" = "Mainnet") {
			await runWithOrderAssetLocks({ env, owner: USER, assetIds: [7] }, async (lease) => {
				reserveOrderAssets(lease, {
					submissionId: getActiveTwapReservationId(42),
					intentKey: `twap:7:xyz:GOLD:B:1.25:${minutes}:increase:random:no-stop:${trigger}`,
					exclusiveAssetLock: false,
					isRiskReducing: false,
					createdAt: reservedAt,
					expiresAt: reservedAt + minutes * 60_000 + MARGIN,
				});
			});
		}

		async function receive(ageMs: number, twapIds: number[] = [42], user: `0x${string}` = USER, minutes = 5) {
			vi.setSystemTime(reservedAt + ageMs);
			mocks.activeLastMessageAt = Date.now();
			mocks.activeData = {
				dex: "",
				user,
				states: twapIds.map((id) => [id, createTwapState({ minutes, trigger: { px: "60000", above: false } })]),
			} as typeof mocks.activeData;
			await act(async () => root.render(createReconciliation()));
		}

		function readRecord(env = "mainnet") {
			const key = Object.keys(localStorage).find((entry) =>
				entry.startsWith(`sairn-order-asset-reservations-v1:${env}:`),
			);
			const record = key ? JSON.parse(localStorage.getItem(key) ?? "{}") : { reservations: [] };
			return record.reservations.find(
				(entry: { submissionId: string }) => entry.submissionId === getActiveTwapReservationId(42),
			);
		}

		async function readBuy() {
			const read = await runWithOrderAssetLocks({ env: "Mainnet", owner: USER, assetIds: [7] }, async (lease) =>
				getOrderAssetReservationState(lease, { intentKey: "buy", exclusiveAssetLock: false, isRiskReducing: false }),
			);
			return read.supported ? read.value : null;
		}

		beforeEach(() => {
			reservedAt = Date.now();
		});

		it("keeps blocking past its planned running time while the TWAP is listed, and no longer", async () => {
			await writeLegacy();
			await receive(6 * 60_000);
			await receive(7 * 60_000 + 1_000);
			expect(await readBuy()).toBe("conflict");

			await receive(8 * 60_000, []);
			expect(await readBuy()).toBe("clear");
		});

		it("is corrected once, from its own creation time, whatever number of snapshots follows", async () => {
			await writeLegacy();
			const write = vi.spyOn(Storage.prototype, "setItem");
			for (const minute of [1, 2, 3, 30]) await receive(minute * 60_000);

			expect(readRecord()).toMatchObject({ createdAt: reservedAt, expiresAt: reservedAt + SEVEN_DAYS + MARGIN });
			expect(write.mock.calls.filter(([key]) => String(key).startsWith("sairn-order-asset-reservations"))).toHaveLength(
				1,
			);
			write.mockRestore();

			await receive(SEVEN_DAYS + MARGIN + 1);
			expect(await readBuy()).toBe("clear");
		});

		it.each([10_077, 10_078, 10_079, 10_080])(
			"lasts the full window when the TWAP was planned for %i minutes",
			async (minutes) => {
				await writeLegacy(TRIGGER, minutes);
				await receive(60_000, [42], USER, minutes);
				expect(readRecord().expiresAt).toBe(reservedAt + SEVEN_DAYS + MARGIN);

				await receive(SEVEN_DAYS + MARGIN - 1, [42], USER, minutes);
				expect(await readBuy()).toBe("conflict");
				await receive(SEVEN_DAYS + MARGIN, [42], USER, minutes);
				expect(await readBuy()).toBe("clear");
			},
		);

		it.each([30_000, 59_999])(
			"keeps the same limit when it is corrected %i ms after the seventh day",
			async (delay) => {
				await writeLegacy(TRIGGER, 10_079);
				await receive(SEVEN_DAYS + delay, [42], USER, 10_079);
				expect(readRecord().expiresAt).toBe(reservedAt + SEVEN_DAYS + MARGIN);

				await receive(SEVEN_DAYS + MARGIN, [42], USER, 10_079);
				expect(await readBuy()).toBe("clear");
			},
		);

		it("is not rewritten by every snapshot while the clock is behind its creation", async () => {
			await writeLegacy();
			const write = vi.spyOn(Storage.prototype, "setItem");
			for (const second of [50, 40, 30]) await receive(-second * 1_000);
			expect(write.mock.calls.filter(([key]) => String(key).startsWith("sairn-order-asset-reservations"))).toEqual([]);
			write.mockRestore();
		});

		it("waits for the next snapshot while the asset lock is busy", async () => {
			await writeLegacy();
			const waiting = holdAssetLockRequests();
			await receive(60_000);
			expect(waiting).toHaveLength(0);
			expect(readRecord().expiresAt).toBe(reservedAt + 7 * 60_000);

			installExclusiveLockManager();
			await receive(2 * 60_000);
			expect(readRecord().expiresAt).toBe(reservedAt + SEVEN_DAYS + MARGIN);
		});

		it.each([
			["the TWAP has no trigger", () => writeLegacy("no-trigger"), () => receive(60_000)],
			[
				"the snapshot is stale",
				() => writeLegacy(),
				() => {
					mocks.activeStale = true;
					return receive(60_000);
				},
			],
			[
				"the snapshot belongs to another account",
				() => writeLegacy(),
				() => receive(60_000, [42], `0x${"2".repeat(40)}`),
			],
			["the snapshot lists another TWAP only", () => writeLegacy(), () => receive(60_000, [43])],
		])("is left alone when %s", async (_name, write, arrive) => {
			await write();
			await arrive();
			expect(readRecord().expiresAt).toBe(reservedAt + 7 * 60_000);
		});

		it("is left alone when it was made on another network", async () => {
			await writeLegacy(TRIGGER, 5, "Testnet");
			await receive(60_000);
			expect(readRecord("testnet").expiresAt).toBe(reservedAt + 7 * 60_000);
		});
	});
});

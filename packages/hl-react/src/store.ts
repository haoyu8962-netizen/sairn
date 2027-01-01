import type { ISubscription } from "@nktkas/hyperliquid";
import { createStore, type StoreApi } from "zustand/vanilla";
import { getNetworkState, subscribeNetworkStatus } from "./internal/websocket/network-status";
import {
	forgetParsedKey,
	getReconnectDelayMs,
	getStalenessThresholdForKey,
	getSubscriptionBaseKey,
	getSubscriptionMethodForKey,
	isUserStreamKey,
	WS_RELIABILITY_LIMITS,
} from "./internal/websocket/reliability";
import { createStalenessWatchdog, getReceiptAgeMs, type StalenessWatchdog } from "./internal/websocket/staleness";
import { getVisibilityState, subscribeVisibility } from "./internal/websocket/visibility";
import type { HyperliquidConfig, SubscribeFailureOptions, SubscriptionStatus, WebSocketStatus } from "./types";

/**
 * The shared socket as the monitor sees it: `reconnecting` from a disconnect it reported until the
 * socket opens again, `offline` while the browser reports no network. Presentation only: subscription
 * entries keep their own status and staleness, and no execution guard reads this.
 */
export type WsTransportStatus = "open" | "reconnecting" | "offline";

export type HyperliquidStoreState = {
	config: HyperliquidConfig;
	wsStatus: WebSocketStatus;
	wsError: unknown;
	transportStatus: WsTransportStatus;
	subscriptions: SubscriptionMap;
	setConfig: (config: HyperliquidConfig) => void;
	acquireSubscription: (
		key: string,
		subscribe: (failureOptions?: SubscribeFailureOptions) => Promise<ISubscription>,
		stalenessThresholdMs?: number | null,
		pauseWhenHidden?: boolean,
	) => void;
	releaseSubscription: (key: string) => void;
	setSubscriptionData: (key: string, data: unknown, receivedAt?: number, monotonicReceivedAt?: number) => void;
	setSubscriptionError: (key: string, error: unknown) => void;
};

export type HyperliquidStore = StoreApi<HyperliquidStoreState>;

type SubscriptionEntry = {
	status: SubscriptionStatus;
	data?: unknown;
	error?: unknown;
	isStale?: boolean;
	isFromPreviousConnection?: boolean;
	lastMessageAt?: number;
	monotonicLastMessageAt?: number;
};

type VisibilityBufferedValue = {
	data: unknown;
	receivedAt: number;
	monotonicReceivedAt: number;
};

export type SubscriptionRuntime = {
	refCount: number;
	subscription?: ISubscription;
	promise?: Promise<ISubscription | undefined>;
	abortPending?: () => void;
	reconnectTimer?: ReturnType<typeof setTimeout>;
	cooldownTimer?: ReturnType<typeof setTimeout>;
	reconnectAttempts: number;
	detachStaleness?: () => void;
	pauseWhenHidden?: boolean;
	stalenessThresholdMs?: number;
	recoverStale?: () => void;
	staleRecoveryPromise?: Promise<void>;
	lastMessageAt?: number;
	monotonicLastMessageAt?: number;
};

type SubscriptionMap = Record<string, SubscriptionEntry>;

type WsState = Pick<HyperliquidStoreState, "wsStatus" | "wsError">;

function deriveWsState(subscriptions: SubscriptionMap): WsState {
	const entries = Object.values(subscriptions);
	if (entries.length === 0) {
		return { wsStatus: "idle" as const, wsError: undefined };
	}
	if (entries.some((entry) => entry.status === "active")) {
		return { wsStatus: "open" as const, wsError: undefined };
	}
	if (entries.some((entry) => entry.status === "subscribing")) {
		return { wsStatus: "connecting" as const, wsError: undefined };
	}
	const errorEntry = entries.find((entry) => entry.status === "error");
	if (errorEntry) {
		return { wsStatus: "error" as const, wsError: errorEntry.error };
	}
	return { wsStatus: "idle" as const, wsError: undefined };
}

function setSubscriptionEntry(
	state: HyperliquidStoreState,
	key: string,
	entry: SubscriptionEntry,
): Pick<HyperliquidStoreState, "subscriptions" | "wsStatus" | "wsError"> {
	const nextSubscriptions: SubscriptionMap = { ...state.subscriptions, [key]: entry };
	return { subscriptions: nextSubscriptions, ...deriveWsState(nextSubscriptions) };
}

function clearReconnectTimer(runtime: SubscriptionRuntime): void {
	if (runtime.reconnectTimer) {
		clearTimeout(runtime.reconnectTimer);
		runtime.reconnectTimer = undefined;
	}
}

function clearCooldownTimer(runtime: SubscriptionRuntime): void {
	if (runtime.cooldownTimer) {
		clearTimeout(runtime.cooldownTimer);
		runtime.cooldownTimer = undefined;
	}
}

function shouldDiscardRetainedDataOnError(key: string): boolean {
	const method = getSubscriptionMethodForKey(key);
	return method === "l2" || method === "l2Book" || method === "bbo";
}

// `bbo` sends only on change and has no silence threshold, so a disconnect is the only point at
// which the store can tell that a retained best bid and offer may no longer be current.
const FRESH_SNAPSHOT_METHODS = new Set([
	"l2",
	"bbo",
	"activeAssetCtx",
	"activeSpotAssetCtx",
	"allMids",
	"allDexsClearinghouseState",
	"clearinghouseState",
	"fastAssetCtxs",
	"openOrders",
	"spotState",
	"twapStates",
	"userFills",
	"userFundings",
	"userHistoricalOrders",
	"webData3",
]);

function shouldAwaitFreshSnapshotAfterError(key: string): boolean {
	const method = getSubscriptionMethodForKey(key);
	return method !== undefined && FRESH_SNAPSHOT_METHODS.has(method);
}

// Event histories whose readers need to know that a retained one predates the present connection. They are
// not in `FRESH_SNAPSHOT_METHODS`: their events stay true, so a disconnect does not make them stale.
const CONNECTION_BOUND_HISTORY_METHODS = new Set(["userTwapHistory"]);

function isConnectionBoundHistory(key: string): boolean {
	const method = getSubscriptionMethodForKey(key);
	return method !== undefined && CONNECTION_BOUND_HISTORY_METHODS.has(method);
}

// Only the snapshot that opens a subscription replaces what was missed; an update that arrives first is merged
// into the retained events.
function isSnapshotFrame(data: unknown): boolean {
	return typeof data === "object" && data !== null && (data as { isSnapshot?: unknown }).isSnapshot === true;
}

// Streams whose every frame is the complete state, so a frame received for one key is the current
// value for any key of the same method and parameters.
const COMPLETE_STATE_METHODS = new Set([
	"activeAssetCtx",
	"activeAssetData",
	"activeSpotAssetCtx",
	"allDexsClearinghouseState",
	"allMids",
	"clearinghouseState",
	"openOrders",
	"spotState",
	"twapStates",
	"webData3",
]);

type ObservableSocket = {
	addEventListener: (type: "open", listener: () => void) => void;
	removeEventListener: (type: "open", listener: () => void) => void;
};

function getObservableSocket(transport: unknown): ObservableSocket | undefined {
	if (!transport || typeof transport !== "object") return undefined;
	const socket = (transport as { socket?: Partial<ObservableSocket> }).socket;
	if (!socket || typeof socket.addEventListener !== "function" || typeof socket.removeEventListener !== "function") {
		return undefined;
	}
	return socket as ObservableSocket;
}

function safelyTriggerReconnect(triggerReconnect: (() => void) | undefined): void {
	try {
		triggerReconnect?.();
	} catch {}
}

export type ChaosState = {
	messageFrozenUntil: number;
	reconnectDropCount: number;
};

export type WsRecoveryEvent = {
	timestamp: number;
	cause: "stream-stale" | "multiple-streams-stale" | "network-resume";
	action: "resubscribe" | "reconnect";
	streams: Array<{
		key: string;
		method: string | undefined;
		lastMessageAt: number | undefined;
		staleForMs: number | undefined;
		thresholdMs: number | undefined;
	}>;
	visibility: "visible" | "hidden";
	network: "online" | "offline";
};

export type StoreInternals = {
	subscriptionRuntime: Map<string, SubscriptionRuntime>;
	watchdog: StalenessWatchdog;
	visibilityBuffer: Map<string, VisibilityBufferedValue>;
	chaos: ChaosState;
	recoveryEvents: WsRecoveryEvent[];
};

const internalsByStore = new WeakMap<HyperliquidStore, StoreInternals>();

export function getStoreInternals(store: HyperliquidStore): StoreInternals {
	const internals = internalsByStore.get(store);
	if (!internals) {
		throw new Error("Store internals not found — store was not created by createHyperliquidStore");
	}
	return internals;
}

export function createHyperliquidStore(initialConfig: HyperliquidConfig): HyperliquidStore {
	const subscriptionRuntime = new Map<string, SubscriptionRuntime>();
	const overflowConsumers = new Map<string, number>();
	const watchdog: StalenessWatchdog = createStalenessWatchdog(WS_RELIABILITY_LIMITS.staleness.checkIntervalMs);
	const visibilityBuffer = new Map<string, VisibilityBufferedValue>();
	const chaos: ChaosState = { messageFrozenUntil: 0, reconnectDropCount: 0 };
	const recoveryEvents: WsRecoveryEvent[] = [];
	let singletonsAttached = false;
	let staleRecoveryEvaluationQueued = false;
	let detachVisibility: (() => void) | undefined;
	let detachNetwork: (() => void) | undefined;
	let detachDisconnect: (() => void) | undefined;
	let detachSocketOpen: (() => void) | undefined;
	let wasHidden = false;
	let wasOffline = false;
	let transportDisconnected = false;
	const MAX_RECOVERY_EVENTS = 64;

	function publishTransportStatus(store: StoreApi<HyperliquidStoreState>): void {
		let next: WsTransportStatus = "open";
		if (wasOffline) next = "offline";
		else if (transportDisconnected) next = "reconnecting";
		if (store.getState().transportStatus === next) return;
		store.setState({ transportStatus: next });
	}

	// A new key of a complete-state stream (a `refreshKey` change) shares the SDK's server subscription
	// with a sibling key that is still held, so the server sends it no new snapshot. The sibling's last
	// frame belongs to the same method and parameters, user included, and keeps its receipt times.
	function findRetainedSibling(subscriptions: SubscriptionMap, key: string): SubscriptionEntry | undefined {
		const method = getSubscriptionMethodForKey(key);
		if (method === undefined || !COMPLETE_STATE_METHODS.has(method)) return undefined;
		const baseKey = getSubscriptionBaseKey(key);
		if (baseKey === undefined) return undefined;
		for (const [otherKey, entry] of Object.entries(subscriptions)) {
			if (otherKey === key || getSubscriptionMethodForKey(otherKey) !== method) continue;
			if (entry.status !== "active" || entry.data === undefined) continue;
			if (entry.lastMessageAt === undefined || entry.monotonicLastMessageAt === undefined) continue;
			if (getSubscriptionBaseKey(otherKey) === baseKey) return entry;
		}
		return undefined;
	}

	function recordRecoveryEvent(
		cause: WsRecoveryEvent["cause"],
		action: WsRecoveryEvent["action"],
		keys: string[],
	): void {
		const timestamp = Date.now();
		recoveryEvents.push({
			timestamp,
			cause,
			action,
			streams: keys.map((key) => {
				const runtime = subscriptionRuntime.get(key);
				const lastMessageAt = runtime?.lastMessageAt;
				const monotonicLastMessageAt = runtime?.monotonicLastMessageAt;
				return {
					key,
					method: getSubscriptionMethodForKey(key),
					lastMessageAt,
					staleForMs:
						lastMessageAt === undefined || monotonicLastMessageAt === undefined
							? undefined
							: getReceiptAgeMs(lastMessageAt, monotonicLastMessageAt, timestamp),
					thresholdMs: runtime?.stalenessThresholdMs,
				};
			}),
			visibility: getVisibilityState(),
			network: getNetworkState(),
		});
		if (recoveryEvents.length > MAX_RECOVERY_EVENTS) {
			recoveryEvents.splice(0, recoveryEvents.length - MAX_RECOVERY_EVENTS);
		}
	}

	function scheduleStaleRecovery(store: StoreApi<HyperliquidStoreState>): void {
		if (staleRecoveryEvaluationQueued) return;
		staleRecoveryEvaluationQueued = true;
		queueMicrotask(() => {
			staleRecoveryEvaluationQueued = false;
			const state = store.getState();
			const staleKeys = [...subscriptionRuntime.entries()]
				.filter(([key, runtime]) => {
					const entry = state.subscriptions[key];
					return (
						runtime.refCount > 0 &&
						runtime.recoverStale !== undefined &&
						getSubscriptionMethodForKey(key) !== "l2" &&
						entry?.status !== "error" &&
						entry?.isStale === true &&
						watchdog.isStale(key)
					);
				})
				.map(([key]) => key);
			if (staleKeys.length === 0) return;

			if (staleKeys.length > 1) {
				recordRecoveryEvent("multiple-streams-stale", "reconnect", staleKeys);
				safelyTriggerReconnect(state.config.triggerReconnect);
				return;
			}

			const key = staleKeys[0];
			const runtime = key ? subscriptionRuntime.get(key) : undefined;
			if (!key || !runtime?.recoverStale) return;
			recordRecoveryEvent("stream-stale", "resubscribe", [key]);
			runtime.recoverStale();
		});
	}

	function recoverFreshSnapshots(store: StoreApi<HyperliquidStoreState>, keys: string[]): void {
		if (keys.length === 0) return;
		queueMicrotask(() => {
			const subscriptions = store.getState().subscriptions;
			for (const key of keys) {
				// `l2` sends only on change: its own wrapper asks for a heartbeat at once, and the answer
				// makes the retained book current again without a new subscription.
				if (getSubscriptionMethodForKey(key) === "l2") continue;
				const runtime = subscriptionRuntime.get(key);
				if (subscriptions[key]?.isStale !== true || !runtime?.recoverStale || runtime.refCount <= 0) continue;
				watchdog.arm(key);
				runtime.recoverStale();
			}
		});
	}

	// A subscription that failed while the page was hidden or offline waits out a backoff of up to
	// five seconds, or the thirty-second cooldown, before it tries again. Those waits protect the
	// server from a retry storm; they are not meant to keep a returning user looking at placeholders.
	// The failures counted so far say nothing about the connection the user came back to, so the
	// count starts over, as it does when a cooldown ends: a retry that fails here backs off from the
	// first delay instead of opening a new cooldown.
	function retryWaitingSubscriptions(): void {
		if (getNetworkState() === "offline") return;
		for (const runtime of [...subscriptionRuntime.values()]) {
			if (runtime.refCount <= 0 || (!runtime.reconnectTimer && !runtime.cooldownTimer)) continue;
			runtime.reconnectAttempts = 0;
			runtime.recoverStale?.();
		}
	}

	function shouldPauseKey(key: string): boolean {
		const runtime = subscriptionRuntime.get(key);
		if (runtime?.pauseWhenHidden !== undefined) return runtime.pauseWhenHidden;
		return !isUserStreamKey(key);
	}

	function commitBufferedValue(store: StoreApi<HyperliquidStoreState>, key: string, buffered: VisibilityBufferedValue) {
		const runtime = subscriptionRuntime.get(key);
		if (runtime) {
			runtime.lastMessageAt = buffered.receivedAt;
			runtime.monotonicLastMessageAt = buffered.monotonicReceivedAt;
		}
		const isStale =
			runtime?.stalenessThresholdMs !== undefined &&
			getReceiptAgeMs(buffered.receivedAt, buffered.monotonicReceivedAt) > runtime.stalenessThresholdMs;

		store.setState((state) => {
			const current = state.subscriptions[key];
			if (!current) return state;
			return setSubscriptionEntry(state, key, {
				...current,
				data: buffered.data,
				status: "active",
				error: undefined,
				isStale,
				isFromPreviousConnection: current.isFromPreviousConnection && !isSnapshotFrame(buffered.data),
				lastMessageAt: buffered.receivedAt,
				monotonicLastMessageAt: buffered.monotonicReceivedAt,
			});
		});
	}

	function flushVisibilityBuffer(store: StoreApi<HyperliquidStoreState>) {
		if (visibilityBuffer.size === 0) return;
		for (const [key, buffered] of visibilityBuffer) {
			commitBufferedValue(store, key, buffered);
		}
		visibilityBuffer.clear();
	}

	function markRetainedFreshSnapshotsStale(
		store: StoreApi<HyperliquidStoreState>,
		shouldMark: (key: string) => boolean = () => true,
	): string[] {
		const currentSubscriptions = store.getState().subscriptions;
		let nextSubscriptions = currentSubscriptions;
		const newlyStaleKeys: string[] = [];

		for (const [key, entry] of Object.entries(currentSubscriptions)) {
			if (!shouldAwaitFreshSnapshotAfterError(key) || !shouldMark(key)) continue;
			visibilityBuffer.delete(key);
			if (entry.data === undefined) continue;
			if (entry.isStale) continue;
			if (nextSubscriptions === currentSubscriptions) nextSubscriptions = { ...currentSubscriptions };
			nextSubscriptions[key] = { ...entry, isStale: true };
			newlyStaleKeys.push(key);
		}

		if (nextSubscriptions !== currentSubscriptions) {
			store.setState({ subscriptions: nextSubscriptions, ...deriveWsState(nextSubscriptions) });
		}

		return newlyStaleKeys;
	}

	function markConnectionLost(store: StoreApi<HyperliquidStoreState>): void {
		markRetainedFreshSnapshotsStale(store);
		const { subscriptions } = store.getState();
		const histories = Object.entries(subscriptions).filter(
			([key, entry]) => isConnectionBoundHistory(key) && !entry.isFromPreviousConnection,
		);
		if (histories.length === 0) return;
		const marked = histories.map(([key, entry]) => [key, { ...entry, isFromPreviousConnection: true }]);
		store.setState({ subscriptions: { ...subscriptions, ...Object.fromEntries(marked) } });
	}

	function attachSingletons(
		triggerReconnect: (() => void) | undefined,
		subscribeDisconnect: HyperliquidConfig["subscribeDisconnect"],
		wsTransport: HyperliquidConfig["wsTransport"],
		store: StoreApi<HyperliquidStoreState>,
	) {
		if (singletonsAttached) return;
		if (!triggerReconnect && !subscribeDisconnect) return;
		singletonsAttached = true;

		detachVisibility = subscribeVisibility((state) => {
			if (state === "hidden") {
				wasHidden = true;
			} else if (wasHidden) {
				wasHidden = false;
				const resumedAtMs = Date.now();
				const monotonicResumedAt = performance.now();
				const expiredSnapshotKeys = markRetainedFreshSnapshotsStale(store, (key) => {
					const runtime = subscriptionRuntime.get(key);
					return (
						runtime?.lastMessageAt !== undefined &&
						runtime.monotonicLastMessageAt !== undefined &&
						runtime.stalenessThresholdMs !== undefined &&
						getReceiptAgeMs(runtime.lastMessageAt, runtime.monotonicLastMessageAt, resumedAtMs, monotonicResumedAt) >=
							runtime.stalenessThresholdMs
					);
				});
				flushVisibilityBuffer(store);
				recoverFreshSnapshots(store, expiredSnapshotKeys);
				retryWaitingSubscriptions();
			}
		});

		detachNetwork = subscribeNetworkStatus((state) => {
			if (state === "offline") {
				wasOffline = true;
				markConnectionLost(store);
				publishTransportStatus(store);
			} else if (wasOffline) {
				wasOffline = false;
				publishTransportStatus(store);
				markConnectionLost(store);
				if (triggerReconnect) {
					recordRecoveryEvent("network-resume", "reconnect", []);
					safelyTriggerReconnect(triggerReconnect);
				}
				retryWaitingSubscriptions();
			}
		});
		// A store that attaches while the page is already hidden (a tab opened in the background) sees
		// no hidden event, and would otherwise never flush what it buffers until then.
		wasHidden = getVisibilityState() === "hidden";
		wasOffline = getNetworkState() === "offline";
		if (wasOffline) markConnectionLost(store);
		// The monitor reports a disconnect but not the recovery; the socket's own `open` event is that
		// signal. Without an observable socket the status never claims a reconnect it cannot see end.
		const socket = getObservableSocket(wsTransport);
		if (socket) {
			const handleOpen = () => {
				transportDisconnected = false;
				publishTransportStatus(store);
			};
			socket.addEventListener("open", handleOpen);
			detachSocketOpen = () => socket.removeEventListener("open", handleOpen);
		}
		detachDisconnect = subscribeDisconnect?.(() => {
			markConnectionLost(store);
			if (!socket) return;
			transportDisconnected = true;
			publishTransportStatus(store);
		});
		publishTransportStatus(store);
	}

	function detachSingletons() {
		if (!singletonsAttached) return;
		singletonsAttached = false;
		detachVisibility?.();
		detachVisibility = undefined;
		detachNetwork?.();
		detachNetwork = undefined;
		detachDisconnect?.();
		detachDisconnect = undefined;
		detachSocketOpen?.();
		detachSocketOpen = undefined;
		wasHidden = false;
		wasOffline = false;
		transportDisconnected = false;
		publishTransportStatus(store);
		visibilityBuffer.clear();
	}

	function setSubscriptionFailure(key: string, error: unknown) {
		const discardData = shouldDiscardRetainedDataOnError(key);
		const awaitFresh = shouldAwaitFreshSnapshotAfterError(key);
		if (discardData || awaitFresh) visibilityBuffer.delete(key);
		store.setState((state) => {
			const current = state.subscriptions[key];
			if (!current) return state;
			return setSubscriptionEntry(state, key, {
				...current,
				data: discardData ? undefined : current.data,
				status: "error",
				error,
				isStale: awaitFresh || current.isStale,
				isFromPreviousConnection: isConnectionBoundHistory(key) || current.isFromPreviousConnection,
			});
		});
	}

	const store = createStore<HyperliquidStoreState>((set, get) => ({
		config: initialConfig,
		wsStatus: "idle",
		wsError: undefined,
		transportStatus: "open",
		subscriptions: {},
		setConfig: (config) => set({ config }),
		acquireSubscription: (key, subscribe, stalenessThresholdMs?, pauseWhenHidden?) => {
			// `store` below is a deferred (TDZ-safe) reference: zustand calls
			// this factory synchronously but acquireSubscription only runs after
			// createStore returns, so `store` is already assigned by then.
			if (import.meta.env.DEV && pauseWhenHidden && !get().config.triggerReconnect) {
				console.warn(
					"[hl-react] acquireSubscription: pauseWhenHidden has no effect without config.triggerReconnect. " +
						"Visibility-buffered values will never be flushed because no reconnect can happen on resume.",
				);
			}
			attachSingletons(
				get().config.triggerReconnect,
				get().config.subscribeDisconnect,
				get().config.wsTransport,
				store,
			);

			let runtime = subscriptionRuntime.get(key);
			const isNewRuntime = runtime === undefined;
			if (!runtime) {
				if (subscriptionRuntime.size >= WS_RELIABILITY_LIMITS.subscriptions.maxTrackedKeys) {
					overflowConsumers.set(key, (overflowConsumers.get(key) ?? 0) + 1);
					set((state) => {
						const entry: SubscriptionEntry = {
							status: "error",
							error: new Error("Subscription limit reached"),
						};
						return setSubscriptionEntry(state, key, entry);
					});
					return;
				}
				// Consumers that were refused for this key while the tracked-key limit was reached are
				// still mounted; the new runtime serves them too, so they count from the start.
				runtime = { refCount: overflowConsumers.get(key) ?? 0, reconnectAttempts: 0, pauseWhenHidden };
				overflowConsumers.delete(key);
				subscriptionRuntime.set(key, runtime);

				const threshold = stalenessThresholdMs === undefined ? getStalenessThresholdForKey(key) : stalenessThresholdMs;
				if (threshold !== null) {
					runtime.stalenessThresholdMs = threshold;
					watchdog.register(key, threshold);
					runtime.detachStaleness = watchdog.subscribe(key, (stale) => {
						if (!stale) return;
						set((state) => {
							const current = state.subscriptions[key];
							if (!current || current.isStale) return state;
							return setSubscriptionEntry(state, key, { ...current, isStale: true });
						});
						// The raw l2 wrapper owns its first-snapshot deadline and its heartbeat on silence.
						// Replacing it through generic stale recovery would restart that
						// deadline forever on a silent reconnect and prevent fast fallback.
						if (getSubscriptionMethodForKey(key) !== "l2") scheduleStaleRecovery(store);
					});
				}
			} else if (pauseWhenHidden === false) {
				runtime.pauseWhenHidden = false;
				const buffered = visibilityBuffer.get(key);
				if (buffered) {
					visibilityBuffer.delete(key);
					commitBufferedValue(store, key, buffered);
				}
			}
			runtime.refCount += 1;
			clearReconnectTimer(runtime);
			clearCooldownTimer(runtime);

			set((state) => {
				const existing = state.subscriptions[key];
				if (existing && existing.status !== "error" && existing.status !== "idle") {
					return state;
				}

				const sibling = existing || !isNewRuntime ? undefined : findRetainedSibling(state.subscriptions, key);
				if (sibling?.lastMessageAt !== undefined && sibling.monotonicLastMessageAt !== undefined && runtime) {
					runtime.lastMessageAt = sibling.lastMessageAt;
					runtime.monotonicLastMessageAt = sibling.monotonicLastMessageAt;
					watchdog.arm(key, sibling.lastMessageAt, sibling.monotonicLastMessageAt);
					return setSubscriptionEntry(state, key, {
						status: "subscribing",
						data: sibling.data,
						isStale: sibling.isStale === true || watchdog.isStale(key),
						lastMessageAt: sibling.lastMessageAt,
						monotonicLastMessageAt: sibling.monotonicLastMessageAt,
					});
				}

				const entry: SubscriptionEntry = {
					status: "subscribing",
					...(existing?.isFromPreviousConnection && { isFromPreviousConnection: true }),
				};

				return setSubscriptionEntry(state, key, entry);
			});

			const scheduleReconnect = () => {
				const currentRuntime = subscriptionRuntime.get(key);
				if (
					!currentRuntime ||
					currentRuntime.refCount <= 0 ||
					currentRuntime.reconnectTimer ||
					currentRuntime.promise ||
					currentRuntime.subscription
				) {
					return;
				}

				currentRuntime.reconnectAttempts += 1;
				if (currentRuntime.reconnectAttempts > WS_RELIABILITY_LIMITS.reconnect.maxAttemptsBeforeCooldown) {
					if (currentRuntime.cooldownTimer) {
						return;
					}

					set((state) => {
						const current = state.subscriptions[key];
						if (!current) return state;
						const nextEntry: SubscriptionEntry = {
							...current,
							status: "error",
							error: new Error("Reconnect cooldown active"),
						};
						return setSubscriptionEntry(state, key, nextEntry);
					});

					currentRuntime.cooldownTimer = setTimeout(() => {
						const runtime = subscriptionRuntime.get(key);
						if (!runtime) return;
						runtime.cooldownTimer = undefined;
						runtime.reconnectAttempts = 0;
						if (runtime.refCount <= 0) return;

						set((state) => {
							const current = state.subscriptions[key];
							if (!current) return state;
							const nextEntry: SubscriptionEntry = {
								...current,
								status: "subscribing",
								error: undefined,
							};
							return setSubscriptionEntry(state, key, nextEntry);
						});

						startSubscription();
					}, WS_RELIABILITY_LIMITS.reconnect.cooldownMs);
					return;
				}

				const delay = getReconnectDelayMs(currentRuntime.reconnectAttempts);
				currentRuntime.reconnectTimer = setTimeout(() => {
					const runtime = subscriptionRuntime.get(key);
					if (!runtime) return;
					runtime.reconnectTimer = undefined;
					if (runtime.refCount <= 0) return;

					set((state) => {
						const current = state.subscriptions[key];
						if (!current) return state;
						const nextEntry: SubscriptionEntry = {
							...current,
							status: "subscribing",
							error: undefined,
						};
						return setSubscriptionEntry(state, key, nextEntry);
					});

					startSubscription();
				}, delay);
			};

			const startSubscription = () => {
				const runtime = subscriptionRuntime.get(key);
				if (
					!runtime ||
					runtime.refCount <= 0 ||
					runtime.promise ||
					runtime.subscription ||
					runtime.staleRecoveryPromise
				) {
					return;
				}
				const expectedRuntime = runtime;

				if (chaos.reconnectDropCount > 0) {
					chaos.reconnectDropCount--;
					setSubscriptionFailure(key, new Error("Chaos: reconnect dropped"));
					scheduleReconnect();
					return;
				}

				// The SDK invokes onError at most once, only after a confirmed subscription fails,
				// and removes the subscription itself — so no manual unsubscribe/detach here.
				let activeSubscription: ISubscription | undefined;
				const onSubscriptionError = (error: unknown) => {
					const runtime = subscriptionRuntime.get(key);
					if (runtime !== expectedRuntime || !activeSubscription || runtime.subscription !== activeSubscription) {
						return;
					}
					runtime.subscription = undefined;

					setSubscriptionFailure(key, error ?? new Error("Subscription failed"));

					scheduleReconnect();
				};

				// Only the incremental `l2` subscriber reads the signal; other methods spread these options
				// into the SDK's subscribe call, whose behavior must not change here.
				const pendingController = getSubscriptionMethodForKey(key) === "l2" ? new AbortController() : undefined;
				runtime.abortPending = pendingController ? () => pendingController.abort() : undefined;
				runtime.promise = subscribe({ onError: onSubscriptionError, signal: pendingController?.signal })
					.then((subscription) => {
						const runtime = subscriptionRuntime.get(key);
						if (runtime !== expectedRuntime) {
							void subscription.unsubscribe().catch(() => {});
							return subscription;
						}

						runtime.promise = undefined;
						runtime.abortPending = undefined;

						if (runtime.refCount <= 0) {
							void subscription.unsubscribe().catch(() => {});
							return subscription;
						}

						runtime.subscription = subscription;
						activeSubscription = subscription;
						runtime.reconnectAttempts = 0;
						const method = getSubscriptionMethodForKey(key);
						if (
							method === "l2" ||
							method === "l2Book" ||
							method === "fastAssetCtxs" ||
							method === "activeAssetCtx" ||
							method === "activeSpotAssetCtx"
						) {
							// A frame that arrived before the confirmation (the order book replay) keeps its own
							// receipt time; only a stream with no frame yet starts its first-frame deadline now.
							watchdog.arm(key, runtime.lastMessageAt, runtime.monotonicLastMessageAt);
						}

						set((state) => {
							const current = state.subscriptions[key];
							if (!current) return state;
							if (current.status === "active" && current.error === undefined) {
								return state;
							}
							const nextEntry: SubscriptionEntry = {
								...current,
								status: "active",
								error: undefined,
							};
							return setSubscriptionEntry(state, key, nextEntry);
						});

						return subscription;
					})
					.catch((error) => {
						const runtime = subscriptionRuntime.get(key);
						if (runtime !== expectedRuntime) {
							return undefined;
						}

						runtime.promise = undefined;
						runtime.abortPending = undefined;
						runtime.subscription = undefined;

						setSubscriptionFailure(key, error);

						scheduleReconnect();
						return undefined;
					});
			};

			const recoverStaleSubscription = () => {
				const runtime = subscriptionRuntime.get(key);
				if (!runtime || runtime.refCount <= 0 || runtime.promise || runtime.staleRecoveryPromise) return;

				clearReconnectTimer(runtime);
				clearCooldownTimer(runtime);
				const subscription = runtime.subscription;
				runtime.subscription = undefined;

				set((state) => {
					const current = state.subscriptions[key];
					if (!current) return state;
					return setSubscriptionEntry(state, key, {
						...current,
						status: "subscribing",
						error: undefined,
					});
				});

				const recoveryPromise = (subscription ? subscription.unsubscribe().catch(() => {}) : Promise.resolve()).then(
					() => {
						const current = subscriptionRuntime.get(key);
						if (!current || current !== runtime) return;
						current.staleRecoveryPromise = undefined;
						if (current.refCount <= 0) return;
						startSubscription();
					},
				);
				runtime.staleRecoveryPromise = recoveryPromise;
			};

			if (isNewRuntime) {
				runtime.recoverStale = recoverStaleSubscription;
			}

			startSubscription();
		},
		releaseSubscription: (key) => {
			const runtime = subscriptionRuntime.get(key);
			if (!runtime) {
				// The subscription-limit branch records an error entry without a runtime; drop it
				// with its last consumer so it cannot keep the connection state in `error`.
				const remaining = (overflowConsumers.get(key) ?? 1) - 1;
				if (remaining > 0) {
					overflowConsumers.set(key, remaining);
					return;
				}
				overflowConsumers.delete(key);
				set((state) => {
					if (!state.subscriptions[key]) return state;
					const nextSubscriptions: SubscriptionMap = { ...state.subscriptions };
					delete nextSubscriptions[key];
					return { subscriptions: nextSubscriptions, ...deriveWsState(nextSubscriptions) };
				});
				return;
			}

			runtime.refCount = Math.max(0, runtime.refCount - 1);
			if (runtime.refCount > 0) {
				return;
			}

			clearReconnectTimer(runtime);
			clearCooldownTimer(runtime);
			runtime.detachStaleness?.();
			watchdog.unregister(key);

			set((state) => {
				if (!state.subscriptions[key]) return state;
				const nextSubscriptions: SubscriptionMap = { ...state.subscriptions };
				delete nextSubscriptions[key];
				return { subscriptions: nextSubscriptions, ...deriveWsState(nextSubscriptions) };
			});

			visibilityBuffer.delete(key);
			subscriptionRuntime.delete(key);
			runtime.abortPending?.();
			runtime.abortPending = undefined;
			forgetParsedKey(key);
			if (subscriptionRuntime.size === 0) {
				detachSingletons();
			}

			const subscription = runtime.subscription;
			runtime.subscription = undefined;
			runtime.promise = undefined;

			const runUnsubscribe = async (subscription?: ISubscription) => {
				if (!subscription) return;
				await subscription.unsubscribe().catch(() => {});
			};

			if (subscription) {
				void runUnsubscribe(subscription);
			}
		},
		setSubscriptionData: (key, data, receivedAt = Date.now(), monotonicReceivedAt = performance.now()) => {
			if (chaos.messageFrozenUntil > receivedAt) return;
			const runtime = subscriptionRuntime.get(key);
			if (runtime) {
				runtime.lastMessageAt = receivedAt;
				runtime.monotonicLastMessageAt = monotonicReceivedAt;
			}
			watchdog.markFresh(key, receivedAt, monotonicReceivedAt);
			const isStale = watchdog.isStale(key);
			if (getVisibilityState() === "hidden" && shouldPauseKey(key)) {
				visibilityBuffer.set(key, { data, receivedAt, monotonicReceivedAt });
				return;
			}
			set((state) => {
				const current = state.subscriptions[key];
				if (!current) return state;
				if (
					current.status === "active" &&
					current.error === undefined &&
					current.isStale === isStale &&
					current.lastMessageAt === receivedAt &&
					current.monotonicLastMessageAt === monotonicReceivedAt &&
					Object.is(current.data, data)
				) {
					return state;
				}
				const nextEntry: SubscriptionEntry = {
					...current,
					data,
					status: "active",
					error: undefined,
					isStale,
					isFromPreviousConnection: current.isFromPreviousConnection && !isSnapshotFrame(data),
					lastMessageAt: receivedAt,
					monotonicLastMessageAt: monotonicReceivedAt,
				};
				return setSubscriptionEntry(state, key, nextEntry);
			});
		},
		setSubscriptionError: (key, error) => {
			setSubscriptionFailure(key, error);
		},
	}));

	const internals: StoreInternals = { subscriptionRuntime, watchdog, visibilityBuffer, chaos, recoveryEvents };
	internalsByStore.set(store, internals);

	return store;
}

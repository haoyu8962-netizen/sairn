import type { ISubscription, ISubscriptionTransport } from "@nktkas/hyperliquid";
import { MissingTransportError } from "../errors";
import { getNetworkState, subscribeNetworkStatus } from "../internal/websocket/network-status";
import { type ProbedWebSocket, probeLiveness } from "../internal/websocket/transport-monitor";
import { getVisibilityState, subscribeVisibility } from "../internal/websocket/visibility";
import { serializeKey, subscriptionKeys } from "../query/keys";
import {
	buildL2SubscriptionPayload,
	canUseL2Decompression,
	createL2BookProcessor,
	type L2BookSnapshot,
	L2BookStreamError,
	type L2SubscriptionParameters,
	type L2SubscriptionPayload,
} from "../subscriptions/l2";
import {
	acquireL2SubscriptionGate,
	resetL2SubscriptionGateAfterDisconnect,
} from "../subscriptions/l2-subscription-gate";
import { useConfig } from "../transport-provider";
import type { SubscribeFailureOptions, SubscriptionOptions, SubscriptionResult } from "../types";
import { useSub } from "./utils/useSub";

const L2_FIRST_SNAPSHOT_TIMEOUT_MS = 5_000;
// The exchange sends an `l2` frame only when the book changes, so silence alone does not say whether
// the book is quiet or the connection is dead. This much silence asks for a heartbeat; with the answer
// the last snapshot is current again well inside the three-second staleness threshold.
const L2_QUIET_PROBE_DELAY_MS = 1_500;
const L2_QUIET_PROBE_TIMEOUT_MS = L2_FIRST_SNAPSHOT_TIMEOUT_MS - L2_QUIET_PROBE_DELAY_MS;

export type L2BookSubscriptionOptions = Omit<SubscriptionOptions, "throttleMs">;

interface SubscribeL2BookParameters {
	transport: ISubscriptionTransport;
	payload: L2SubscriptionPayload;
	listener: (snapshot: L2BookSnapshot) => void;
	failureOptions: SubscribeFailureOptions | undefined;
	subscribeDisconnect: ((listener: () => void) => () => void) | undefined;
	triggerReconnect: (() => void) | undefined;
}

function getProbedSocket(transport: ISubscriptionTransport): ProbedWebSocket | undefined {
	const socket = (transport as { socket?: Partial<ProbedWebSocket> }).socket;
	return typeof socket?.send === "function" ? (socket as ProbedWebSocket) : undefined;
}

// The SDK queues a request made while the socket is down and sends it on open even if its subscriber has
// given up meanwhile. The exchange would then hold a grouping of this coin that nobody closes, whose
// frames cannot be told from those of the next one, so nothing is requested before the socket is open.
async function waitForConnection(transport: ISubscriptionTransport, signals: Array<AbortSignal | undefined>) {
	const connection = transport as { ready?: (signal: AbortSignal) => Promise<void> };
	if (typeof connection.ready !== "function") return;
	const waiting = new AbortController();
	const stop = () => waiting.abort();
	for (const signal of signals) signal?.addEventListener("abort", stop, { once: true });
	try {
		await connection.ready(waiting.signal);
	} finally {
		for (const signal of signals) signal?.removeEventListener("abort", stop);
	}
}

async function subscribeL2Book({
	transport,
	payload,
	listener,
	failureOptions,
	subscribeDisconnect,
	triggerReconnect,
}: SubscribeL2BookParameters): Promise<ISubscription> {
	if (payload.c.length === 0) throw new L2BookStreamError("invalid_frame");
	if (!canUseL2Decompression()) throw new L2BookStreamError("unsupported_decompression");

	const cancelled = failureOptions?.signal;
	if (cancelled?.aborted) throw new L2BookStreamError("subscribe_failed", { cause: cancelled.reason });
	const gate = await acquireL2SubscriptionGate(transport, payload);
	// The grouping gate can hold this attempt for up to five seconds; a consumer that left meanwhile
	// must not reach the transport.
	if (cancelled?.aborted) {
		await gate.release(() => Promise.resolve());
		throw new L2BookStreamError("subscribe_failed", { cause: cancelled.reason });
	}
	const confirmationController = new AbortController();
	let rawSubscription: ISubscription | undefined;
	let detachDisconnect: (() => void) | undefined;
	let detachPageStatus: (() => void) | undefined;
	let snapshotTimeout: ReturnType<typeof setTimeout> | undefined;
	let stopQuietCheck: (() => void) | undefined;
	let lastSnapshot: L2BookSnapshot | undefined;
	let fatalError: L2BookStreamError | undefined;
	let awaitingConfirmation = true;
	let disposed = false;
	let withheld: Promise<void> | undefined;

	const clearDeadlines = () => {
		clearTimeout(snapshotTimeout);
		snapshotTimeout = undefined;
		stopQuietCheck?.();
		stopQuietCheck = undefined;
	};
	const detachDisconnectListener = () => {
		detachDisconnect?.();
		detachDisconnect = undefined;
	};
	const detachPageStatusListeners = () => {
		detachPageStatus?.();
		detachPageStatus = undefined;
	};

	const closeRawSubscription = (): Promise<void> => {
		if (disposed) return Promise.resolve();
		disposed = true;
		clearDeadlines();
		detachPageStatusListeners();
		processor.dispose();
		const raw = rawSubscription;
		rawSubscription = undefined;
		const closePromise = gate.release(
			() =>
				raw?.unsubscribe().catch((error: unknown) => {
					// The exchange no longer holds the subscription, which is the state the gate waits for.
					if (!(error instanceof Error && error.message.startsWith("Already unsubscribed"))) throw error;
				}) ?? Promise.resolve(),
		);
		void closePromise.then(detachDisconnectListener, () => {
			try {
				triggerReconnect?.();
			} catch {}
			// A failed unsubscribe leaves the per-coin gate poisoned until the
			// transport actually disconnects. Keep this listener alive so that
			// reconnect can clear the gate without permitting cross-talk early.
			if (!subscribeDisconnect) detachDisconnectListener();
		});
		return closePromise;
	};

	const reportFatalError = (error: L2BookStreamError) => {
		if (disposed || fatalError) return;
		fatalError = error;
		processor.dispose();
		clearDeadlines();
		if (!rawSubscription) {
			if (awaitingConfirmation) confirmationController.abort(error);
			return;
		}
		void closeRawSubscription();
		failureOptions?.onError?.(error);
	};

	const processor = createL2BookProcessor({
		coin: payload.c,
		onSnapshot: (snapshot) => {
			lastSnapshot = snapshot;
			if (!awaitingConfirmation) armQuietCheck();
			if (!withheld) listener(snapshot);
		},
		onFatalError: reportFatalError,
	});
	const armSnapshotTimeout = () => {
		clearDeadlines();
		if (getNetworkState() === "offline") return;
		snapshotTimeout = setTimeout(() => {
			if (getNetworkState() === "offline") {
				clearDeadlines();
				return;
			}
			const error = new L2BookStreamError("snapshot_timeout");
			if (awaitingConfirmation) {
				reportFatalError(error);
				confirmationController.abort(error);
				return;
			}
			reportFatalError(error);
		}, L2_FIRST_SNAPSHOT_TIMEOUT_MS);
	};
	const isPageActive = () => getVisibilityState() === "visible" && getNetworkState() === "online";
	// An answer proves that every earlier frame of this connection has arrived. Once those are decoded and
	// none of them changed the book, the last snapshot is delivered again with the time of the answer.
	const confirmQuietBook = (snapshot: L2BookSnapshot) => {
		clearDeadlines();
		const socket = getProbedSocket(transport);
		const settle = (alive: boolean, silent: boolean) => {
			stopQuietCheck = undefined;
			if (!alive) {
				// A connection that delivered nothing at all is dead for every stream on it, not only for this
				// one, so it is replaced; the snapshot after the reconnect has the usual deadline.
				if (silent && triggerReconnect) {
					armSnapshotTimeout();
					triggerReconnect();
				} else reportFatalError(new L2BookStreamError("snapshot_timeout"));
				return;
			}
			armSnapshotTimeout();
			// Whatever ends the quiet check meanwhile (hidden, offline, a disconnect, a newer heartbeat) also
			// voids this answer: it must not make a book current that has been marked stale since.
			let current = true;
			stopQuietCheck = () => {
				current = false;
			};
			void processor.whenIdle().then(() => {
				if (!current || lastSnapshot !== snapshot) return;
				armQuietCheck();
				listener(snapshot);
			});
		};
		if (socket) {
			stopQuietCheck = probeLiveness(socket, L2_QUIET_PROBE_TIMEOUT_MS, settle);
			return;
		}
		const timer = setTimeout(settle, L2_QUIET_PROBE_TIMEOUT_MS, false, false);
		stopQuietCheck = () => clearTimeout(timer);
	};
	const armQuietCheck = () => {
		clearDeadlines();
		const snapshot = lastSnapshot;
		if (!snapshot || !isPageActive()) return;
		const timer = setTimeout(confirmQuietBook, L2_QUIET_PROBE_DELAY_MS, snapshot);
		stopQuietCheck = () => clearTimeout(timer);
	};
	const detachNetworkStatus = subscribeNetworkStatus((state) => {
		if (disposed) return;
		if (state === "offline") {
			clearDeadlines();
			// The store has just marked the book stale. Changes that arrived earlier and are still being
			// decoded keep it complete, but must not make it current again.
			const pending = processor.whenIdle();
			withheld = pending;
			void pending.then(() => {
				if (withheld === pending) withheld = undefined;
			});
			return;
		}
		armSnapshotTimeout();
	});
	const detachVisibility = subscribeVisibility((state) => {
		if (disposed || awaitingConfirmation || !lastSnapshot) return;
		if (state === "hidden") clearDeadlines();
		else if (isPageActive()) confirmQuietBook(lastSnapshot);
	});
	detachPageStatus = () => {
		detachNetworkStatus();
		detachVisibility();
	};

	const handleDisconnect = () => {
		processor.reset();
		withheld = undefined;
		lastSnapshot = undefined;
		clearDeadlines();
		resetL2SubscriptionGateAfterDisconnect(transport, payload.c);
		if (disposed) {
			detachDisconnectListener();
			return;
		}
		armSnapshotTimeout();
	};
	armSnapshotTimeout();

	try {
		// A failed handshake does not restart the deadline, so a socket that never opens still ends in the fallback.
		await waitForConnection(transport, [confirmationController.signal, cancelled]);
		detachDisconnect = subscribeDisconnect?.(handleDisconnect);
		rawSubscription = await transport.subscribe(
			payload.type,
			payload,
			(event: CustomEvent<unknown>) => processor.handle(event.detail),
			{
				signal: confirmationController.signal,
				onError: (error) => {
					const subscriptionError =
						error instanceof L2BookStreamError ? error : new L2BookStreamError("subscribe_failed", { cause: error });
					processor.dispose();
					clearDeadlines();
					disposed = true;
					detachPageStatusListeners();
					detachDisconnect?.();
					detachDisconnect = undefined;
					void gate.release(() => Promise.resolve());
					failureOptions?.onError?.(subscriptionError);
				},
			},
		);
		awaitingConfirmation = false;
	} catch (error) {
		processor.dispose();
		clearDeadlines();
		disposed = true;
		detachDisconnectListener();
		detachPageStatusListeners();
		await gate.release(() => Promise.resolve());
		if (confirmationController.signal.aborted && confirmationController.signal.reason instanceof L2BookStreamError) {
			throw confirmationController.signal.reason;
		}
		if (error instanceof L2BookStreamError) throw error;
		throw new L2BookStreamError("subscribe_failed", { cause: error });
	}

	if (fatalError) {
		const error = fatalError;
		await closeRawSubscription().catch(() => {});
		throw error;
	}

	if (lastSnapshot) armQuietCheck();

	return { unsubscribe: closeRawSubscription };
}

export function useL2BookSubscription(
	params: L2SubscriptionParameters,
	options: L2BookSubscriptionOptions = {},
): SubscriptionResult<L2BookSnapshot> {
	const { wsTransport, subscribeDisconnect, triggerReconnect } = useConfig();
	const payload: L2SubscriptionPayload =
		params.coin.length === 0 ? { type: "l2", c: "" } : buildL2SubscriptionPayload(params);
	const { refreshKey, ...subscriptionOptions } = options;
	const baseKey = subscriptionKeys.method(payload.type, payload);
	const key =
		refreshKey == null ? serializeKey(baseKey) : serializeKey([...baseKey, { refreshKey }] as readonly unknown[]);

	return useSub(
		key,
		(listener, failureOptions) => {
			if (!wsTransport || typeof wsTransport.subscribe !== "function") {
				return Promise.reject(new MissingTransportError("Subscription transport is not configured"));
			}
			return subscribeL2Book({
				transport: wsTransport,
				payload,
				listener,
				failureOptions,
				subscribeDisconnect,
				triggerReconnect,
			});
		},
		subscriptionOptions,
	);
}

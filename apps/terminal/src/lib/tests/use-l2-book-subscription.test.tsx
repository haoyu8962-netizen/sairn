// @vitest-environment jsdom

import { type ISubscription, type ISubscriptionTransport, WebSocketTransport } from "@nktkas/hyperliquid";
import { type L2BookDelta, type L2BookSnapshot, L2BookStreamError } from "@sairn/hl-react";
import { useL2BookSubscription } from "@sairn/hl-react/hooks/useL2BookSubscription";
import { HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore, type HyperliquidStore } from "@sairn/hl-react/store";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acquireL2SubscriptionGate } from "../../../../../packages/hl-react/src/subscriptions/l2-subscription-gate";

interface TransportCall {
	payload: unknown;
	listener: (event: CustomEvent<unknown>) => void;
	unsubscribe: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function createSnapshot(coin: string, time: number): { s: L2BookSnapshot } {
	return {
		s: {
			coin,
			time,
			levels: [
				Array.from({ length: 6 }, (_, index) => ({ px: String(100 - index), sz: "1", n: 1 })),
				Array.from({ length: 6 }, (_, index) => ({ px: String(101 + index), sz: "2", n: 1 })),
			],
		},
	};
}

function createTransport(unsubscribeFactory: () => Promise<void> = async () => {}): {
	transport: ISubscriptionTransport;
	calls: TransportCall[];
} {
	const calls: TransportCall[] = [];
	const transport: ISubscriptionTransport = {
		subscribe: vi.fn(async (_channel, payload, listener) => {
			const unsubscribe = vi.fn(unsubscribeFactory);
			calls.push({ payload, listener: listener as (event: CustomEvent<unknown>) => void, unsubscribe });
			return { unsubscribe };
		}),
	};
	return { transport, calls };
}

class HeartbeatSocket extends EventTarget {
	readonly pings: number[] = [];
	answers = true;

	send(data: string) {
		if (data !== '{"method":"ping"}') return;
		this.pings.push(Date.now());
		if (this.answers) setTimeout(() => this.receive('{"channel":"pong"}'), 100);
	}

	receive(data: string) {
		this.dispatchEvent(new MessageEvent("message", { data }));
	}
}

class SlowSocket extends EventTarget {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSING = 2;
	static readonly CLOSED = 3;
	static instances: SlowSocket[] = [];

	readyState = SlowSocket.CONNECTING;
	binaryType = "blob";
	readonly subscribed: unknown[] = [];

	constructor(readonly url: string) {
		super();
		SlowSocket.instances.push(this);
	}

	send(data: string) {
		const frame = JSON.parse(data) as { method: string; subscription?: unknown };
		if (frame.method === "subscribe") this.subscribed.push(frame.subscription);
	}

	open() {
		this.readyState = SlowSocket.OPEN;
		this.dispatchEvent(new Event("open"));
	}

	close() {
		this.readyState = SlowSocket.CLOSED;
		this.dispatchEvent(new Event("close"));
	}
}

function setOnline(online: boolean) {
	Object.defineProperty(navigator, "onLine", { value: online, configurable: true });
	window.dispatchEvent(new Event(online ? "online" : "offline"));
}

function setHidden(hidden: boolean) {
	Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
	document.dispatchEvent(new Event("visibilitychange"));
}

describe("useL2BookSubscription", () => {
	let container: HTMLDivElement;
	let root: Root;
	let store: HyperliquidStore;

	beforeEach(() => {
		vi.useFakeTimers();
		container = document.createElement("div");
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.useRealTimers();
	});

	function Wrapper({ children }: { children: ReactNode }) {
		return createElement(HyperliquidStoreContext.Provider, { value: store }, children);
	}

	it("sends the abbreviated payload and publishes snapshots without a throttle delay", async () => {
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		let captured: L2BookSnapshot | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa: 2 }).data;
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls[0]?.payload).toEqual({ type: "l2", c: "BTC", s: 5, m: 2 });
		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 1) })));
		expect(captured?.time).toBe(1);
	});

	it("fails closed after five seconds without a first snapshot", async () => {
		const order: string[] = [];
		const { transport, calls } = createTransport(async () => {
			order.push("unsubscribe");
		});
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		let status = "idle";
		let error: unknown;

		function Consumer() {
			const result = useL2BookSubscription({ coin: "ETH" });
			status = result.status;
			error = result.error;
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		await act(() => vi.advanceTimersByTimeAsync(5_000));

		expect(calls[0]?.unsubscribe).toHaveBeenCalledOnce();
		expect(order).toEqual(["unsubscribe"]);
		expect(status).toBe("error");
		expect(error).toBeInstanceOf(L2BookStreamError);
		expect((error as L2BookStreamError).code).toBe("snapshot_timeout");
	});

	it("includes transport confirmation in the five-second first-snapshot deadline", async () => {
		let confirmationSignal: AbortSignal | undefined;
		const transport: ISubscriptionTransport = {
			subscribe: vi.fn((_channel, _payload, _listener, options) => {
				confirmationSignal = options?.signal;
				return new Promise<ISubscription>((_resolve, reject) => {
					options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
				});
			}),
		};
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "ETH" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(4_999));
		expect(captured?.status).toBe("subscribing");
		expect(confirmationSignal?.aborted).toBe(false);

		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(confirmationSignal?.aborted).toBe(true);
		expect(captured?.status).toBe("error");
		expect(captured?.error).toMatchObject({ code: "snapshot_timeout" });
	});

	it("aborts a pending confirmation when an early frame is malformed", async () => {
		let confirmationSignal: AbortSignal | undefined;
		const transport: ISubscriptionTransport = {
			subscribe: vi.fn((_channel, _payload, listener, options) => {
				confirmationSignal = options?.signal;
				listener(new CustomEvent("l2", { detail: { s: { coin: "BTC", levels: "invalid", time: 1 } } }));
				return new Promise<ISubscription>((_resolve, reject) => {
					if (options?.signal?.aborted) {
						reject(options.signal.reason);
						return;
					}
					options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
				});
			}),
		};
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(confirmationSignal?.aborted).toBe(true);
		expect(captured?.status).toBe("error");
		expect(captured?.error).toMatchObject({ code: "invalid_frame" });
	});

	it("waits for the previous grouping to unsubscribe before subscribing the next one", async () => {
		let resolveFirstUnsubscribe: (() => void) | undefined;
		let unsubscribeCount = 0;
		const { transport, calls } = createTransport(() => {
			unsubscribeCount += 1;
			if (unsubscribeCount > 1) return Promise.resolve();
			return new Promise<void>((resolve) => {
				resolveFirstUnsubscribe = resolve;
			});
		});
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });

		function Consumer({ mantissa }: { mantissa: 1 | 2 }) {
			useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 1 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 2 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(1);
		resolveFirstUnsubscribe?.();
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(2);
		expect(calls[1]?.payload).toEqual({ type: "l2", c: "BTC", s: 5, m: 2 });
	});

	it("does not reach the transport when the last consumer leaves while the grouping gate holds it", async () => {
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		const blocker = await acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5, m: 2 });

		function Consumer({ enabled }: { enabled: boolean }) {
			useL2BookSubscription({ coin: "BTC" }, { enabled });
			return null;
		}

		act(() => root.render(createElement(Wrapper, null, createElement(Consumer, { enabled: true }))));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(createElement(Wrapper, null, createElement(Consumer, { enabled: false }))));
		await act(async () => {
			await blocker.release(async () => {});
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(0);
		const next = await acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5, m: 2 });
		await next.release(async () => {});
	});

	it("keeps a gated shared subscription while another consumer still wants it", async () => {
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		const blocker = await acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5, m: 2 });

		function Consumer({ enabled }: { enabled: boolean }) {
			useL2BookSubscription({ coin: "BTC" }, { enabled });
			return null;
		}

		act(() =>
			root.render(
				createElement(
					Wrapper,
					null,
					createElement(Consumer, { enabled: true }),
					createElement(Consumer, { enabled: true }),
				),
			),
		);
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() =>
			root.render(
				createElement(
					Wrapper,
					null,
					createElement(Consumer, { enabled: false }),
					createElement(Consumer, { enabled: true }),
				),
			),
		);
		await act(async () => {
			await blocker.release(async () => {});
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(1);
		expect(calls[0]?.payload).toEqual({ type: "l2", c: "BTC" });
	});

	it("skips a superseded grouping while the previous unsubscribe is pending", async () => {
		let resolveFirstUnsubscribe: (() => void) | undefined;
		let unsubscribeCount = 0;
		const { transport, calls } = createTransport(() => {
			unsubscribeCount += 1;
			if (unsubscribeCount > 1) return Promise.resolve();
			return new Promise<void>((resolve) => {
				resolveFirstUnsubscribe = resolve;
			});
		});
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });

		function Consumer({ mantissa }: { mantissa: 1 | 2 | 5 }) {
			useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 1 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 2 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 5 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(1);
		resolveFirstUnsubscribe?.();
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(2);
		expect(calls[1]?.payload).toEqual({ type: "l2", c: "BTC", s: 5, m: 5 });
	});

	it("keeps a failed-unsubscribe gate closed until transport disconnect", async () => {
		const disconnectListeners = new Set<() => void>();
		const triggerReconnect = vi.fn();
		let unsubscribeCount = 0;
		const { transport, calls } = createTransport(() => {
			unsubscribeCount += 1;
			return unsubscribeCount === 1 ? Promise.reject(new Error("close failed")) : Promise.resolve();
		});
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			triggerReconnect,
			subscribeDisconnect: (listener) => {
				disconnectListeners.add(listener);
				return () => disconnectListeners.delete(listener);
			},
		});

		function Consumer({ mantissa }: { mantissa: 1 | 2 }) {
			useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 1 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 2 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(1);
		expect(triggerReconnect).toHaveBeenCalledOnce();
		act(() => {
			for (const listener of disconnectListeners) listener();
		});
		await act(() => vi.advanceTimersByTimeAsync(600));

		expect(calls).toHaveLength(2);
		expect(calls[1]?.payload).toEqual({ type: "l2", c: "BTC", s: 5, m: 2 });
	});

	it("moves on to the next grouping when the exchange no longer held the previous one", async () => {
		const triggerReconnect = vi.fn();
		const { transport, calls } = createTransport(() =>
			Promise.reject(new Error('Already unsubscribed: {"type":"l2","c":"BTC","s":5,"m":null}')),
		);
		store = createHyperliquidStore({ wsTransport: transport, ssr: false, triggerReconnect });

		function Consumer({ nSigFigs }: { nSigFigs: 4 | 5 }) {
			useL2BookSubscription({ coin: "BTC", nSigFigs });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer, { nSigFigs: 5 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { nSigFigs: 4 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls.map((call) => call.payload)).toEqual([
			{ type: "l2", c: "BTC", s: 5 },
			{ type: "l2", c: "BTC", s: 4 },
		]);
		expect(triggerReconnect).not.toHaveBeenCalled();
	});

	it("releases a hanging-unsubscribe gate after transport disconnect", async () => {
		const disconnectListeners = new Set<() => void>();
		const { transport, calls } = createTransport(() => new Promise<void>(() => {}));
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			subscribeDisconnect: (listener) => {
				disconnectListeners.add(listener);
				return () => disconnectListeners.delete(listener);
			},
		});

		function Consumer({ mantissa }: { mantissa: 1 | 2 }) {
			useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 1 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => root.render(<Wrapper>{createElement(Consumer, { mantissa: 2 })}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		expect(calls).toHaveLength(1);

		act(() => {
			for (const listener of disconnectListeners) listener();
		});
		await act(() => vi.advanceTimersByTimeAsync(0));

		expect(calls).toHaveLength(2);
		expect(calls[1]?.payload).toEqual({ type: "l2", c: "BTC", s: 5, m: 2 });
	});

	it("marks the old snapshot stale on disconnect and accepts only the reconnect snapshot", async () => {
		const disconnectListeners = new Set<() => void>();
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			subscribeDisconnect: (listener) => {
				disconnectListeners.add(listener);
				return () => disconnectListeners.delete(listener);
			},
		});
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 1) })));
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: false, status: "active" });

		act(() => {
			for (const listener of disconnectListeners) listener();
		});
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: true, status: "active" });

		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 10) })));
		expect(captured).toMatchObject({ data: { time: 10 }, isStale: false, status: "active" });
	});

	it("fails closed when reconnect does not deliver a fresh snapshot within five seconds", async () => {
		const disconnectListeners = new Set<() => void>();
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			subscribeDisconnect: (listener) => {
				disconnectListeners.add(listener);
				return () => disconnectListeners.delete(listener);
			},
		});
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 1) })));
		act(() => {
			for (const listener of disconnectListeners) listener();
		});
		await act(() => vi.advanceTimersByTimeAsync(4_999));
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: true, status: "active" });

		await act(() => vi.advanceTimersByTimeAsync(1));
		expect(calls[0]?.unsubscribe).toHaveBeenCalledOnce();
		expect(captured?.data).toBeUndefined();
		expect(captured?.status).toBe("error");
		expect(captured?.error).toMatchObject({ code: "snapshot_timeout" });
	});

	it("does not latch fallback while the browser is explicitly offline", async () => {
		const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
		const disconnectListeners = new Set<() => void>();
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			subscribeDisconnect: (listener) => {
				disconnectListeners.add(listener);
				return () => disconnectListeners.delete(listener);
			},
		});
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 1) })));
		onlineSpy.mockReturnValue(false);
		act(() => {
			window.dispatchEvent(new Event("offline"));
			for (const listener of disconnectListeners) listener();
		});
		await act(() => vi.advanceTimersByTimeAsync(10_000));

		expect(calls[0]?.unsubscribe).not.toHaveBeenCalled();
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: true, status: "active" });

		onlineSpy.mockReturnValue(true);
		act(() => {
			window.dispatchEvent(new Event("online"));
		});
		await act(() => vi.advanceTimersByTimeAsync(4_999));
		expect(calls[0]?.unsubscribe).not.toHaveBeenCalled();
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: true, status: "active" });

		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 10) })));
		expect(captured).toMatchObject({ data: { time: 10 }, isStale: false, status: "active" });
	});

	it("unsubscribes and clears retained data after a fatal protocol frame", async () => {
		const { transport, calls } = createTransport();
		store = createHyperliquidStore({ wsTransport: transport, ssr: false });
		let captured: ReturnType<typeof useL2BookSubscription> | undefined;

		function Consumer() {
			captured = useL2BookSubscription({ coin: "BTC" });
			return null;
		}

		act(() => root.render(<Wrapper>{createElement(Consumer)}</Wrapper>));
		await act(() => vi.advanceTimersByTimeAsync(0));
		act(() => calls[0]?.listener(new CustomEvent("l2", { detail: createSnapshot("BTC", 1) })));
		expect(captured?.data?.time).toBe(1);

		act(() =>
			calls[0]?.listener(
				new CustomEvent("l2", {
					detail: { s: { coin: "BTC", levels: "invalid", time: 2 } },
				}),
			),
		);

		expect(calls[0]?.unsubscribe).toHaveBeenCalledOnce();
		expect(captured?.data).toBeUndefined();
		expect(captured?.status).toBe("error");
		expect(captured?.error).toMatchObject({ code: "invalid_frame" });
	});
});

describe("quiet incremental book", () => {
	let root: Root;
	let store: HyperliquidStore;
	let socket: HeartbeatSocket;
	let calls: TransportCall[];
	let captured: ReturnType<typeof useL2BookSubscription>;
	let deliveredTimes: Array<number | undefined>;
	const triggerReconnect = vi.fn();

	function Consumer() {
		captured = useL2BookSubscription({ coin: "BTC" });
		return null;
	}

	const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
	const receive = (detail: unknown) => calls[0]?.listener(new CustomEvent("l2", { detail }));

	beforeEach(async () => {
		vi.useFakeTimers();
		setHidden(false);
		triggerReconnect.mockClear();
		socket = new HeartbeatSocket();
		const created = createTransport();
		calls = created.calls;
		store = createHyperliquidStore({
			wsTransport: Object.assign(created.transport, { socket }),
			ssr: false,
			triggerReconnect,
			subscribeDisconnect: () => () => {},
		});
		root = createRoot(document.createElement("div"));
		act(() =>
			root.render(
				<HyperliquidStoreContext.Provider value={store}>
					<Consumer />
				</HyperliquidStoreContext.Provider>,
			),
		);
		await advance(0);
		deliveredTimes = [];
		store.subscribe((state) => {
			const entry = Object.values(state.subscriptions)[0];
			deliveredTimes.push((entry?.data as L2BookSnapshot | undefined)?.time);
		});
		act(() => receive(createSnapshot("BTC", 1)));
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.unstubAllGlobals();
		setHidden(false);
		vi.useRealTimers();
	});

	it("keeps an unchanged book current for as long as the connection answers a heartbeat", async () => {
		const book = captured.data;
		for (let second = 0; second < 30; second += 1) {
			await advance(1_000);
			expect(captured).toMatchObject({ isStale: false, status: "active" });
			expect(Date.now() - (captured.lastMessageAt ?? 0)).toBeLessThan(3_000);
		}
		expect(captured.data).toBe(book);
		expect(calls).toHaveLength(1);
		expect(socket.pings.length).toBeGreaterThan(10);
	});

	it("fails the feed after five silent seconds when only other frames arrive", async () => {
		socket.answers = false;
		await advance(4_999);
		socket.receive(JSON.stringify({ channel: "bbo", data: { coin: "BTC" } }));
		expect(captured).toMatchObject({ data: { time: 1 }, status: "active" });

		await advance(1);
		expect(captured).toMatchObject({ data: undefined, status: "error", error: { code: "snapshot_timeout" } });
		expect(calls[0]?.unsubscribe).toHaveBeenCalledOnce();
		expect(triggerReconnect).not.toHaveBeenCalled();
	});

	it("asks for a new connection when nothing arrives at all, and fails only without a new snapshot", async () => {
		socket.answers = false;
		await advance(5_000);
		expect(triggerReconnect).toHaveBeenCalledOnce();
		expect(captured).toMatchObject({ isStale: true, status: "active" });

		await advance(4_999);
		expect(captured.status).toBe("active");
		await advance(1);
		expect(captured).toMatchObject({ data: undefined, status: "error", error: { code: "snapshot_timeout" } });
		expect(triggerReconnect).toHaveBeenCalledOnce();
	});

	it("sends no heartbeat while the book keeps changing", async () => {
		for (let time = 2; time < 22; time += 1) {
			await advance(500);
			await act(async () => receive({ u: { c: "BTC", t: time, l: [[], []], r: [[], []] } }));
		}
		expect(captured.data?.time).toBe(21);
		expect(socket.pings).toHaveLength(0);
	});

	it("does not deliver the old book again when a change arrived before the answer", async () => {
		socket.answers = false;
		await advance(1_500);
		expect(socket.pings).toHaveLength(1);
		deliveredTimes.length = 0;
		await act(async () => {
			receive({ u: { c: "BTC", t: 2, l: [[], []], r: [[], []] } });
			socket.receive('{"channel":"pong"}');
		});
		expect(deliveredTimes).toEqual([2]);
	});

	it("fails when a change that arrived before the answer never finishes decoding", async () => {
		vi.stubGlobal(
			"Blob",
			class {
				stream = () => ({ pipeThrough: () => new ReadableStream() });
			},
		);
		await advance(1_500);
		receive({ c: "H4sI" });
		await advance(100);
		expect(captured.status).toBe("active");
		await advance(5_000);
		expect(captured).toMatchObject({ data: undefined, status: "error", error: { code: "snapshot_timeout" } });
	});

	it.each([
		["shorter", 3_500],
		["longer", 60_000],
	])(
		"rests while the page is hidden and asks at once on return, %s than a staleness check",
		async (_case, hiddenMs) => {
			await advance(1_100);
			act(() => setHidden(true));
			await advance(hiddenMs);
			expect(socket.pings).toHaveLength(0);
			expect(captured).toMatchObject({ data: { time: 1 }, isStale: hiddenMs > 5_000, status: "active" });

			act(() => setHidden(false));
			expect(socket.pings).toHaveLength(1);
			// Older than the staleness limit, the book is not shown until the answer arrives.
			expect(captured.isStale).toBe(true);
			await advance(100);
			expect(captured).toMatchObject({ data: { time: 1 }, isStale: false, status: "active" });
			expect(calls).toHaveLength(1);
		},
	);
});

describe("an answer that waits for an earlier change to be decoded", () => {
	let root: Root;
	let socket: HeartbeatSocket;
	let captured: ReturnType<typeof useL2BookSubscription>;
	let finishDecoding: () => void;
	let receive: (detail: unknown) => void;
	let arrived: L2BookDelta;
	const triggerReconnect = vi.fn();
	const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

	function Consumer() {
		captured = useL2BookSubscription({ coin: "BTC" });
		return null;
	}

	beforeEach(async () => {
		vi.useFakeTimers();
		triggerReconnect.mockClear();
		arrived = { c: "BTC", t: 1, l: [[], []], r: [[], []] };
		vi.stubGlobal(
			"Blob",
			class {
				stream = () => ({
					pipeThrough: () =>
						new ReadableStream<Uint8Array>({
							start(controller) {
								finishDecoding = () => {
									controller.enqueue(new TextEncoder().encode(JSON.stringify(arrived)));
									controller.close();
								};
							},
						}),
				});
			},
		);
		socket = new HeartbeatSocket();
		socket.answers = false;
		const { transport, calls } = createTransport();
		const store = createHyperliquidStore({
			wsTransport: Object.assign(transport, { socket }),
			ssr: false,
			triggerReconnect,
			subscribeDisconnect: () => () => {},
		});
		root = createRoot(document.createElement("div"));
		act(() =>
			root.render(
				<HyperliquidStoreContext.Provider value={store}>
					<Consumer />
				</HyperliquidStoreContext.Provider>,
			),
		);
		await advance(0);
		receive = (detail) => calls[0]?.listener(new CustomEvent("l2", { detail }));
		act(() => receive(createSnapshot("BTC", 1)));
		await advance(1_500);
		receive({ c: "H4sI" });
		await advance(0);
		act(() => socket.receive('{"channel":"pong"}'));
	});

	afterEach(() => {
		act(() => root.unmount());
		setHidden(false);
		setOnline(true);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("makes the book current once the change is decoded", async () => {
		const receivedAt = captured.lastMessageAt ?? 0;
		finishDecoding();
		await advance(0);
		expect(captured.isStale).toBe(false);
		expect(captured.lastMessageAt).toBeGreaterThan(receivedAt);
	});

	it("does not bring the book back after the browser went offline", async () => {
		act(() => setOnline(false));
		expect(captured.isStale).toBe(true);
		finishDecoding();
		await advance(0);
		expect(captured.isStale).toBe(true);
	});

	it("does not bring the book back when the change itself was still being decoded", async () => {
		arrived = { ...arrived, t: 2 };
		act(() => setOnline(false));
		finishDecoding();
		await advance(0);
		expect(captured).toMatchObject({ data: { time: 1 }, isStale: true });

		await act(async () => receive({ u: { ...arrived, t: 3 } }));
		expect(captured).toMatchObject({ data: { time: 3 }, isStale: false });
	});

	it("does not replace the heartbeat that a return to the page has sent since", async () => {
		act(() => setHidden(true));
		act(() => setHidden(false));
		expect(socket.pings).toHaveLength(2);
		finishDecoding();
		await advance(3_500);
		expect(socket.pings).toHaveLength(2);
		expect(triggerReconnect).toHaveBeenCalledOnce();
	});
});

describe("a slow connection", () => {
	let root: Root;
	let store: HyperliquidStore;
	let transport: WebSocketTransport;
	let captured: ReturnType<typeof useL2BookSubscription>;
	const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

	function Consumer({ mantissa }: { mantissa: 2 | 5 }) {
		captured = useL2BookSubscription({ coin: "BTC", nSigFigs: 5, mantissa });
		return null;
	}

	const show = (mantissa: 2 | 5 | undefined) =>
		act(() =>
			root.render(
				<HyperliquidStoreContext.Provider value={store}>
					{mantissa === undefined ? null : <Consumer mantissa={mantissa} />}
				</HyperliquidStoreContext.Provider>,
			),
		);

	beforeEach(async () => {
		vi.useFakeTimers();
		SlowSocket.instances = [];
		vi.stubGlobal("WebSocket", SlowSocket);
		transport = new WebSocketTransport({
			isTestnet: true,
			reconnect: { maxRetries: Number.POSITIVE_INFINITY, connectionTimeout: 30_000, reconnectionDelay: 100 },
		});
		store = createHyperliquidStore({
			wsTransport: transport,
			ssr: false,
			subscribeDisconnect: (listener) => {
				transport.socket.addEventListener("close", listener);
				return () => transport.socket.removeEventListener("close", listener);
			},
		});
		root = createRoot(document.createElement("div"));
		show(2);
		await advance(0);
	});

	afterEach(() => {
		act(() => root.unmount());
		transport.close();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("asks only for the grouping still shown when the socket opens after the deadline", async () => {
		await advance(5_000);
		expect(captured).toMatchObject({ status: "error", error: { code: "snapshot_timeout" } });
		show(5);
		await advance(1_000);
		SlowSocket.instances[0]?.open();
		await advance(0);
		expect(SlowSocket.instances[0]?.subscribed).toEqual([{ type: "l2", c: "BTC", s: 5, m: 5 }]);
	});

	it("asks for nothing when the book was closed before the socket opened", async () => {
		await advance(1_000);
		show(undefined);
		SlowSocket.instances[0]?.open();
		await advance(0);
		expect(SlowSocket.instances[0]?.subscribed).toEqual([]);
	});

	it("uses a retry that opens within the deadline, which a failed handshake does not extend", async () => {
		await advance(3_000);
		SlowSocket.instances[0]?.close();
		await advance(500);
		expect(SlowSocket.instances).toHaveLength(2);
		expect(captured.status).toBe("subscribing");
		SlowSocket.instances[1]?.open();
		await advance(0);
		expect(SlowSocket.instances[1]?.subscribed).toEqual([{ type: "l2", c: "BTC", s: 5, m: 2 }]);
		await advance(1_499);
		expect(captured.status).toBe("subscribing");
		await advance(1);
		expect(captured).toMatchObject({ status: "error", error: { code: "snapshot_timeout" } });
	});
});

describe("acquireL2SubscriptionGate", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date("2026-09-28T00:00:00Z") });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	async function waitBehindAReoccupiedGate(clockChangeMs: number): Promise<() => unknown> {
		const transport = { subscribe: vi.fn() } as unknown as ISubscriptionTransport;
		const first = await acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5 });
		let outcome: unknown = "pending";
		void acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5, m: 2 }).then(
			() => {
				outcome = "acquired";
			},
			(error: unknown) => {
				outcome = error;
			},
		);
		await vi.advanceTimersByTimeAsync(1_000);
		vi.setSystemTime(Date.now() + clockChangeMs);

		// The released gate frees one microtask before the waiter resumes, so a third grouping takes it
		// first and the waiter has to wait again within its original five-second budget.
		void first.release(() => Promise.resolve());
		await Promise.resolve();
		void acquireL2SubscriptionGate(transport, { type: "l2", c: "BTC", s: 5, m: 5 });
		await vi.advanceTimersByTimeAsync(0);
		return () => outcome;
	}

	it("keeps the five-second wait budget when the system clock is set back during the wait", async () => {
		const outcome = await waitBehindAReoccupiedGate(-60 * 60_000);
		expect(outcome()).toBe("pending");

		await vi.advanceTimersByTimeAsync(3_999);
		expect(outcome()).toBe("pending");

		await vi.advanceTimersByTimeAsync(1);
		expect(outcome()).toBeInstanceOf(L2BookStreamError);
		expect((outcome() as L2BookStreamError).code).toBe("subscription_conflict");
	});

	it("still spends the wait budget at once when the system clock jumps forward", async () => {
		const outcome = await waitBehindAReoccupiedGate(60 * 60_000);

		expect(outcome()).toBeInstanceOf(L2BookStreamError);
		expect((outcome() as L2BookStreamError).code).toBe("subscription_conflict");
	});
});

import { type ISubscription, WebSocketTransport } from "@nktkas/hyperliquid";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	CONNECTION_OPEN_LIMIT,
	CONNECTION_OPEN_WINDOW_MS,
	createBudgetedWsUrl,
	createConnectionOpenBudget,
} from "../../../../../packages/hl-react/src/internal/websocket/connection-open-budget";
import { createL2BookTransportPool } from "../../../../../packages/hl-react/src/subscriptions/l2-book-transport-pool";

const URL = "wss://api.hyperliquid-testnet.xyz/ws";

class FakeSocket extends EventTarget {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSING = 2;
	static readonly CLOSED = 3;
	static instances: FakeSocket[] = [];

	readyState = FakeSocket.CONNECTING;
	binaryType = "blob";
	bufferedAmount = 0;
	readonly close = vi.fn(() => {
		this.readyState = FakeSocket.CLOSING;
	});

	constructor(readonly url: string) {
		super();
		FakeSocket.instances.push(this);
	}

	send() {}

	open() {
		this.readyState = FakeSocket.OPEN;
		this.dispatchEvent(new Event("open"));
	}

	finishClosing() {
		this.readyState = FakeSocket.CLOSED;
		this.dispatchEvent(new Event("close"));
	}
}

function createPoolTransport() {
	return {
		close: vi.fn(),
		subscribe: vi.fn(
			async (): Promise<ISubscription> => ({
				unsubscribe: async () => {},
			}),
		),
	};
}

async function settled<T>(promise: Promise<T>): Promise<"pending" | "resolved"> {
	let state: "pending" | "resolved" = "pending";
	void promise.then(() => {
		state = "resolved";
	});
	await vi.advanceTimersByTimeAsync(0);
	return state;
}

describe("pool-and-shared-reconnect-share-rolling-open-budget", () => {
	const transports: WebSocketTransport[] = [];

	beforeEach(() => {
		vi.useFakeTimers();
		FakeSocket.instances = [];
		vi.stubGlobal("WebSocket", FakeSocket);
	});

	afterEach(() => {
		for (const transport of transports.splice(0)) transport.close();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	function createSharedTransport(budget: ReturnType<typeof createConnectionOpenBudget>) {
		const transport = new WebSocketTransport({
			isTestnet: true,
			url: createBudgetedWsUrl(budget, URL) as unknown as string,
			reconnect: { maxRetries: Number.POSITIVE_INFINITY, connectionTimeout: 10_000, reconnectionDelay: 0 },
		});
		transports.push(transport);
		return transport;
	}

	it("makes the 25th open within the window wait for the budget", async () => {
		const budget = createConnectionOpenBudget();
		const url = createBudgetedWsUrl(budget, URL);
		for (let index = 0; index < CONNECTION_OPEN_LIMIT; index += 1) {
			expect(await settled(url())).toBe("resolved");
		}

		const late = url();
		expect(await settled(late)).toBe("pending");
		await vi.advanceTimersByTimeAsync(CONNECTION_OPEN_WINDOW_MS - 1);
		expect(await settled(late)).toBe("pending");
		await vi.advanceTimersByTimeAsync(1);
		expect(await settled(late)).toBe("resolved");
	});

	it("counts order book connections and shared socket opens against one budget", async () => {
		const budget = createConnectionOpenBudget();
		const pool = createL2BookTransportPool(() => createPoolTransport() as never, budget);
		await pool.subscribe(true, { coin: "BTC" }, vi.fn());
		const url = createBudgetedWsUrl(budget, URL);
		for (let index = 1; index < CONNECTION_OPEN_LIMIT; index += 1) await url();

		expect(await settled(url())).toBe("pending");
		await expect(pool.subscribe(true, { coin: "ETH", nSigFigs: 5 }, vi.fn())).rejects.toThrow("rate limited");
	});

	it("counts the shared socket's first open, automatic retries and explicit reconnects", async () => {
		const budget = createConnectionOpenBudget();
		const transport = createSharedTransport(budget);
		await vi.advanceTimersByTimeAsync(0);
		expect(FakeSocket.instances).toHaveLength(1);
		FakeSocket.instances[0]?.open();

		transport.socket.reconnect();
		await vi.advanceTimersByTimeAsync(0);
		expect(FakeSocket.instances).toHaveLength(2);
		FakeSocket.instances[1]?.finishClosing();
		await vi.advanceTimersByTimeAsync(0);
		expect(FakeSocket.instances).toHaveLength(3);

		expect(budget.used()).toBe(3);

		const pool = createL2BookTransportPool(() => createPoolTransport() as never, budget);
		await pool.subscribe(true, { coin: "BTC" }, vi.fn());
		expect(budget.used()).toBe(4);
	});

	it("opens a recovery at once while the budget has room, without waiting for the old socket's close", async () => {
		const budget = createConnectionOpenBudget();
		const transport = createSharedTransport(budget);
		await vi.advanceTimersByTimeAsync(0);
		const first = FakeSocket.instances[0];
		first?.open();

		transport.socket.reconnect();
		await vi.advanceTimersByTimeAsync(0);

		expect(FakeSocket.instances).toHaveLength(2);
		FakeSocket.instances[1]?.open();
		first?.finishClosing();
		await vi.advanceTimersByTimeAsync(0);
		expect(transport.socket.readyState).toBe(FakeSocket.OPEN);
		expect(FakeSocket.instances).toHaveLength(2);
	});

	it("holds a shared reconnect until the window frees a slot, and merges repeated requests meanwhile", async () => {
		const budget = createConnectionOpenBudget();
		const url = createBudgetedWsUrl(budget, URL);
		const transport = createSharedTransport(budget);
		await vi.advanceTimersByTimeAsync(0);
		FakeSocket.instances[0]?.open();
		for (let index = 1; index < CONNECTION_OPEN_LIMIT; index += 1) await url();

		transport.socket.reconnect();
		transport.socket.reconnect();
		transport.socket.reconnect();
		await vi.advanceTimersByTimeAsync(CONNECTION_OPEN_WINDOW_MS - 1);
		expect(FakeSocket.instances).toHaveLength(1);

		await vi.advanceTimersByTimeAsync(1);
		expect(FakeSocket.instances).toHaveLength(2);
	});

	it("gives a waiting shared socket the next free slot before a new order book connection", () => {
		let time = 0;
		const budget = createConnectionOpenBudget({ now: () => time });
		for (let index = 0; index < CONNECTION_OPEN_LIMIT; index += 1) budget.take();
		void budget.waitToOpen();

		time = CONNECTION_OPEN_WINDOW_MS;

		expect(budget.canOpen()).toBe(false);
	});

	it("opens nothing once the shared transport is closed while it waits", async () => {
		const budget = createConnectionOpenBudget();
		const url = createBudgetedWsUrl(budget, URL);
		for (let index = 0; index < CONNECTION_OPEN_LIMIT; index += 1) await url();
		const transport = createSharedTransport(budget);
		await vi.advanceTimersByTimeAsync(0);

		transport.close();
		await vi.advanceTimersByTimeAsync(CONNECTION_OPEN_WINDOW_MS);

		expect(FakeSocket.instances).toHaveLength(0);
	});
});

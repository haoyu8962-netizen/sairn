/** @vitest-environment jsdom */

import type { CompactSubscriptionClient, HyperliquidContextValue } from "@sairn/hl-react";
import { HyperliquidContext, HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore, type HyperliquidStore } from "@sairn/hl-react/store";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

// The real lists of running TWAPs on the real subscription store: only the socket, wallet and navigation are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const NOW = Date.UTC(2027, 0, 1, 12, 0, 0);
const MINUTE = 60_000;
const COUNTDOWN = /\d{2}:\d{2}:\d{2}/;
const WAITING = "Activates when mark ≤ $60,000";

vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock("@/lib/hyperliquid", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid")>()),
	useMarkets: () => ({ getMarket: () => ({ kind: "perp", pairName: "BTC-USDC", shortName: "BTC", szDecimals: 5 }) }),
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));

vi.mock("@/hooks/trade/use-twap-cancel", () => ({
	useTwapCancel: () => ({ cancelTwap: vi.fn(), cancellingTwapId: null, feedback: null }),
}));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ setActiveTab: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => "en-US",
}));

import { MobileTwapTab } from "@/components/trade/mobile/mobile-twap-tab";
import { TwapHistoryTable } from "@/components/trade/positions/twap-history-table";
import { TwapTab } from "@/components/trade/positions/twap-tab";
import { useTwapHistory } from "@/hooks/trade/use-twap-history";

const state = {
	coin: "BTC",
	executedNtl: "0.0",
	executedSz: "0.0",
	minutes: 30,
	randomize: false,
	reduceOnly: false,
	side: "B",
	stopPx: null,
	sz: "1",
	timestamp: NOW - 45 * MINUTE,
	trigger: { px: "60000", above: false },
	user: OWNER,
};

function event(status: string, minutesAgo: number, twapId = 42) {
	return { status: { status }, state, time: (NOW - minutesAgo * MINUTE) / 1000, twapId };
}

type Listener = (event: unknown) => void;

function readDesktopRemainingTime(container: HTMLElement) {
	const column = [...container.querySelectorAll("th")].findIndex((cell) => cell.textContent === "Remaining Time");
	return container.querySelectorAll("tbody td")[column]?.textContent ?? "";
}

function readText(container: HTMLElement) {
	return container.textContent ?? "";
}

describe.each([
	["desktop", TwapTab, readDesktopRemainingTime, "—"],
	["phone", MobileTwapTab, readText, "Remaining -"],
] as [string, ComponentType, (container: HTMLElement) => string, string][])(
	"trigger TWAP in the %s list across a reconnect",
	(_surface, Tab, readRemainingTime, unknownTime) => {
		let container: HTMLDivElement;
		let root: Root;
		let store: HyperliquidStore;
		let disconnect: () => void;
		let fail: Map<string, (error: unknown) => void>;
		let listeners: Map<string, Listener>;

		beforeEach(() => {
			vi.useFakeTimers({ now: NOW });
			const disconnectListeners = new Set<() => void>();
			disconnect = () =>
				act(() => {
					for (const listener of [...disconnectListeners]) listener();
				});
			fail = new Map();
			listeners = new Map();
			store = createHyperliquidStore({
				ssr: false,
				triggerReconnect: vi.fn(),
				subscribeDisconnect: (listener) => {
					disconnectListeners.add(listener);
					return () => disconnectListeners.delete(listener);
				},
			});
			container = document.body.appendChild(document.createElement("div"));
			root = createI18nRoot(container);
		});

		afterEach(() => {
			act(() => root.unmount());
			container.remove();
			vi.useRealTimers();
		});

		function subscribe(method: string) {
			return async (_params: unknown, listener: Listener, options?: { onError?: (error: unknown) => void }) => {
				listeners.set(method, listener);
				if (options?.onError) fail.set(method, options.onError);
				return { unsubscribe: async () => {} };
			};
		}

		async function mount(extra?: React.ReactNode) {
			const context = {
				info: { twapHistory: async () => [] },
				subscription: {
					twapStates: subscribe("twapStates"),
					userTwapHistory: subscribe("userTwapHistory"),
				} as unknown as CompactSubscriptionClient,
				env: "Mainnet",
				isTestnet: false,
				clientKey: OWNER,
				sessionMode: "wallet",
			} as unknown as HyperliquidContextValue;
			await act(async () =>
				root.render(
					<HyperliquidStoreContext.Provider value={store}>
						<HyperliquidContext.Provider value={context}>
							<Tab />
							{extra}
						</HyperliquidContext.Provider>
					</HyperliquidStoreContext.Provider>,
				),
			);
		}

		function receive(method: string, frame: Record<string, unknown>) {
			act(() => listeners.get(method)?.({ user: OWNER, ...frame }));
			return container.textContent ?? "";
		}

		const receiveStates = () => receive("twapStates", { dex: "ALL_DEXS", states: [[42, state]] });
		const receiveHistory = (...history: unknown[]) => receive("userTwapHistory", { isSnapshot: true, history });

		const terminateButton = () => container.querySelector('button[aria-label="Terminate TWAP order"]');

		function expectUnknown(text: string) {
			expect(text).not.toContain("Activates when");
			expect(text).not.toMatch(COUNTDOWN);
			expect(readRemainingTime(container)).toContain(unknownTime);
		}

		it("does not take an event that arrives before the first full history as proof that it still waits", async () => {
			await mount();
			receiveStates();

			expectUnknown(receive("userTwapHistory", { history: [event("waitingForTrigger", 45)] }));
			expect(terminateButton()).not.toBeNull();

			expect(receiveHistory(event("activated", 10), event("waitingForTrigger", 45))).toContain("00:20:00");
		});

		it("keeps an ending the history gave before the first active list", async () => {
			await mount();
			receiveHistory(event("terminated", 10), event("activated", 10));
			disconnect();
			receiveHistory(event("activated", 10));

			expectUnknown(receiveStates());
			expect(terminateButton()).toBeNull();
		});

		it.each([
			["an empty", []],
			["another", [[7, state]]],
		])("keeps what the history gave while %s list from before the disconnect is still shown", async (_list, states) => {
			await mount();
			receive("twapStates", { dex: "ALL_DEXS", states });
			disconnect();
			receiveHistory(event("terminated", 10), event("activated", 10));
			disconnect();
			receiveHistory(event("activated", 10));

			expectUnknown(receiveStates());
			expect(terminateButton()).toBeNull();
		});

		it("keeps an activation the history gave before the first active list", async () => {
			await mount();
			receiveHistory(event("activated", 10));
			disconnect();
			receiveHistory(event("finished", 1, 7));

			expect(receiveStates()).toContain("00:20:00");
		});

		it("does not take the history from before the disconnect as proof that it still waits", async () => {
			await mount();
			receiveHistory(event("waitingForTrigger", 45));
			expect(receiveStates()).toContain(WAITING);

			disconnect();
			expectUnknown(receiveStates());
			expectUnknown(receive("userTwapHistory", { history: [event("activated", 1, 7)] }));

			expect(receiveHistory(event("activated", 10), event("waitingForTrigger", 45))).toContain("00:20:00");
		});

		it("waits again once the history of the new connection says so", async () => {
			await mount();
			receiveHistory(event("waitingForTrigger", 45));
			receiveStates();
			disconnect();
			receiveStates();

			expect(receiveHistory(event("waitingForTrigger", 45))).toContain(WAITING);
		});

		it("does not take it from before the browser lost its network", async () => {
			await mount();
			receiveHistory(event("waitingForTrigger", 45));
			receiveStates();
			try {
				for (const online of [false, true]) {
					Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
					act(() => void window.dispatchEvent(new Event(online ? "online" : "offline")));
				}
				expectUnknown(receiveStates());
			} finally {
				Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
			}
		});

		it("does not take it from before its own subscription failed", async () => {
			await mount();
			receiveHistory(event("waitingForTrigger", 45));
			receiveStates();
			act(() => fail.get("userTwapHistory")?.(new Error("closed")));
			await act(async () => vi.advanceTimersByTimeAsync(10_000));
			const entry = Object.entries(store.getState().subscriptions).find(([key]) =>
				key.includes("userTwapHistory"),
			)?.[1];
			expect(entry?.status).toBe("active");

			expectUnknown(receiveStates());
		});

		it("does not let a second reader clear that before a full history arrives", async () => {
			let canConfirmEmpty: boolean | undefined;
			function HistoryReader() {
				canConfirmEmpty = useTwapHistory().canConfirmEmpty;
				return null;
			}
			await mount();
			receiveHistory(event("waitingForTrigger", 45));
			receiveStates();
			act(() => fail.get("userTwapHistory")?.(new Error("closed")));

			await mount(
				<QueryClientProvider client={new QueryClient()}>
					<HistoryReader />
				</QueryClientProvider>,
			);
			await act(async () => vi.advanceTimersByTimeAsync(0));
			const entry = () =>
				Object.entries(store.getState().subscriptions).find(([key]) => key.includes("userTwapHistory"))?.[1];
			expect(entry()?.status).toBe("active");
			expect(canConfirmEmpty).toBe(false);
			expectUnknown(receiveStates());
			expectUnknown(receive("userTwapHistory", { history: [event("waitingForTrigger", 45)] }));
			expect(terminateButton()).not.toBeNull();

			expect(receiveHistory(event("activated", 10), event("waitingForTrigger", 45))).toContain("00:20:00");
		});

		it("keeps an ending when only the activation of the same second is still in the history", async () => {
			await mount();
			receiveStates();
			receiveHistory(event("activated", 10));
			receive("userTwapHistory", { history: [event("terminated", 10)] });
			expect(terminateButton()).toBeNull();

			expectUnknown(
				receive("userTwapHistory", {
					history: Array.from({ length: 1_999 }, (_, index) => event("finished", 1, 100 + index)),
				}),
			);
			expect(terminateButton()).toBeNull();
		});

		it("keeps an ending that the history of a new connection leaves out", async () => {
			await mount();
			receiveStates();
			receiveHistory(event("terminated", 5), event("activated", 10));
			disconnect();
			receiveStates();

			expectUnknown(receiveHistory(event("activated", 10)));
			expect(terminateButton()).toBeNull();
		});

		it("keeps the countdown from an activation it already knew", async () => {
			await mount();
			receiveHistory(event("activated", 10), event("waitingForTrigger", 45));
			expect(receiveStates()).toContain("00:20:00");

			disconnect();
			expect(receiveStates()).toContain("00:20:00");
			expect(receiveHistory(event("activated", 1, 7))).toContain("00:20:00");
		});
	},
);

describe("TWAP history table without a full history", () => {
	const EMPTY = "No TWAP history found.";
	let container: HTMLDivElement;
	let root: Root;
	let receive: (frame: Record<string, unknown>) => void;
	let fail: (error: unknown) => void;
	let subscribeCount: number;

	beforeEach(async () => {
		vi.useFakeTimers({ now: NOW });
		subscribeCount = 0;
		container = document.body.appendChild(document.createElement("div"));
		root = createI18nRoot(container);
		const context = {
			info: { twapHistory: async () => [] },
			subscription: {
				userTwapHistory: async (
					_params: unknown,
					listener: Listener,
					options?: { onError?: (error: unknown) => void },
				) => {
					subscribeCount += 1;
					receive = (frame) => act(() => listener({ user: OWNER, ...frame }));
					fail = (error) => act(() => options?.onError?.(error));
					return { unsubscribe: async () => {} };
				},
			} as unknown as CompactSubscriptionClient,
			env: "Mainnet",
			isTestnet: false,
			clientKey: OWNER,
			sessionMode: "wallet",
		} as unknown as HyperliquidContextValue;
		await act(async () =>
			root.render(
				<QueryClientProvider client={new QueryClient()}>
					<HyperliquidStoreContext.Provider value={createHyperliquidStore({ ssr: false })}>
						<HyperliquidContext.Provider value={context}>
							<TwapHistoryTable />
						</HyperliquidContext.Provider>
					</HyperliquidStoreContext.Provider>
				</QueryClientProvider>,
			),
		);
		await act(async () => vi.advanceTimersByTimeAsync(0));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
	});

	it("says there is none only after the first full history", () => {
		expect(subscribeCount).toBe(1);
		expect(container.textContent).not.toContain(EMPTY);

		receive({ isSnapshot: true, history: [] });
		expect(container.textContent).toContain(EMPTY);
	});

	it("waits for a new full history after Retry", async () => {
		receive({ isSnapshot: true, history: [] });
		fail(new Error("closed"));
		const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry");
		expect(retry).toBeDefined();

		await act(async () => retry?.click());
		await act(async () => vi.advanceTimersByTimeAsync(0));
		expect(subscribeCount).toBe(2);
		expect(container.textContent).not.toContain("Retry");
		expect(container.textContent).not.toContain(EMPTY);

		receive({ isSnapshot: true, history: [] });
		expect(container.textContent).toContain(EMPTY);
	});
});

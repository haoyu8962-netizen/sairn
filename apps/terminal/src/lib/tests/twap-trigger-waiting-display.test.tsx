/** @vitest-environment jsdom */

import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TWAP_HISTORY_ROWS } from "@/config/trade";
import { createI18nRoot } from "./harness/react";

// The real desktop and phone lists of running TWAPs; only the transport, wallet and navigation hooks are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const NOW = Date.UTC(2027, 0, 1, 12, 0, 0);
const MINUTE = 60_000;

const mocks = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111",
	cancelTwap: vi.fn(),
	history: [] as unknown,
	historyStale: false,
	historyStatus: "active",
	isStatesStale: false,
	network: "mainnet",
	states: [] as unknown[],
}));

vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: mocks.address, isConnected: true }),
}));

vi.mock("@/lib/network", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/network")>()),
	getNetwork: () => mocks.network,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({ getMarket: () => ({ kind: "perp", pairName: "BTC-USDC", shortName: "BTC", szDecimals: 5 }) }),
	useSubscription: (method: string) =>
		method === "twapStates"
			? {
					data: { dex: "ALL_DEXS", user: OWNER, states: mocks.states },
					error: null,
					isStale: mocks.isStatesStale,
					status: "active",
				}
			: {
					data: mocks.history === undefined ? undefined : { user: OWNER, history: mocks.history },
					error: null,
					isStale: mocks.historyStale,
					status: mocks.historyStatus,
				},
}));

vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));

vi.mock("@/hooks/trade/use-twap-cancel", () => ({
	useTwapCancel: () => ({ cancelTwap: mocks.cancelTwap, cancellingTwapId: null, feedback: null }),
}));

vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ setActiveTab: vi.fn() }),
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => "en-US",
}));

import { MobileTwapTab } from "@/components/trade/mobile/mobile-twap-tab";
import { TwapTab } from "@/components/trade/positions/twap-tab";

const COUNTDOWN = /\d{2}:\d{2}:\d{2}/;

function state(overrides: Record<string, unknown> = {}) {
	return {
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
		...overrides,
	};
}

/** Newer events of other TWAPs that fill the history, so an older event of this one is no longer in it. */
function otherEvents(minutesAgo: number) {
	return Array.from({ length: MAX_TWAP_HISTORY_ROWS }, (_, index) => event("finished", minutesAgo, 1_000 + index));
}

function event(status: string, minutesAgo: number, twapId = 42) {
	return { status: { status }, state: state(), time: (NOW - minutesAgo * MINUTE) / 1000, twapId };
}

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
	"trigger TWAP in the %s list of running TWAPs",
	(_surface, Tab, readRemainingTime, unknownTime) => {
		let container: HTMLDivElement;
		let root: Root;

		beforeEach(() => {
			vi.useFakeTimers({ now: NOW });
			mocks.address = OWNER;
			mocks.network = "mainnet";
			mocks.isStatesStale = false;
			mocks.cancelTwap.mockReset();
			mocks.history = [];
			mocks.historyStale = false;
			mocks.historyStatus = "active";
			mocks.states = [[42, state()]];
			container = document.body.appendChild(document.createElement("div"));
			root = createI18nRoot(container);
		});

		afterEach(() => {
			act(() => root.unmount());
			container.remove();
			vi.useRealTimers();
		});

		function render() {
			act(() => root.render(<Tab />));
			return container.textContent ?? "";
		}

		it.each([
			["the history says it waits", () => [event("waitingForTrigger", 45)]],
			["the history has nothing about it", () => [event("activated", 45, 7)]],
			["the history is empty", () => []],
		])("shows the trigger condition instead of a countdown when %s", (_name, history) => {
			mocks.history = history();
			const text = render();

			expect(text).toContain("Activates when mark ≤ $60,000");
			expect(text).not.toMatch(COUNTDOWN);
			expect(text).not.toMatch(/Every \d+ seconds/);
			act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Terminate TWAP order"]')?.click());
			expect(mocks.cancelTwap).toHaveBeenCalledWith("BTC", 42);
		});

		it.each([
			["has not arrived", undefined, "subscribing", false],
			["failed before it arrived", undefined, "error", false],
			["failed after it said the TWAP waits", [event("waitingForTrigger", 45)], "error", false],
			["failed after it arrived without the TWAP", [], "error", false],
			["is stale and said the TWAP waits", [event("waitingForTrigger", 45)], "active", true],
		])("says neither that it waits nor how long it runs while the history %s", (_name, history, status, isStale) => {
			mocks.history = history;
			mocks.historyStatus = status;
			mocks.historyStale = isStale;
			const text = render();

			expect(text).not.toContain("Activates when");
			expect(text).not.toMatch(COUNTDOWN);
			expect(readRemainingTime(container)).toContain(unknownTime);
			act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Terminate TWAP order"]')?.click());
			expect(mocks.cancelTwap).toHaveBeenCalledWith("BTC", 42);
		});

		it("keeps the countdown from a known activation after the history failed", () => {
			mocks.history = [event("activated", 10), event("waitingForTrigger", 45)];
			mocks.historyStatus = "error";
			expect(render()).toContain("00:20:00");
		});

		it("names a trigger above the mark", () => {
			mocks.states = [[42, state({ trigger: { px: "70000", above: true } })]];
			expect(render()).toContain("Activates when mark ≥ $70,000");
		});

		it("counts down from the activation, not from the creation", () => {
			mocks.history = [event("activated", 10), event("waitingForTrigger", 45)];
			const text = render();

			expect(text).toContain("00:20:00");
			expect(text).not.toContain("Activates when");
		});

		it("shows no remaining time once it runs while its activation time is unknown", () => {
			mocks.history = [event("waitingForTrigger", 45)];
			mocks.states = [[42, state({ executedSz: "0.25", executedNtl: "15000" })]];
			const text = render();

			expect(text).not.toMatch(COUNTDOWN);
			expect(text).not.toContain("Activates when");
			expect(readRemainingTime(container)).toContain(unknownTime);
		});

		it("keeps the countdown of a TWAP without a trigger on its creation time", () => {
			mocks.history = [event("activated", 10)];
			mocks.states = [[42, state({ timestamp: NOW - 12 * MINUTE, trigger: null })]];
			const text = render();

			expect(text).toContain("00:18:00");
			expect(text).not.toContain("Activates when");
		});

		it("keeps counting down after newer events pushed the activation out of the history", () => {
			mocks.history = [event("activated", 10), event("waitingForTrigger", 45)];
			expect(render()).toContain("00:20:00");

			mocks.history = otherEvents(1);
			expect(render()).toContain("00:20:00");

			mocks.isStatesStale = true;
			render();
			mocks.isStatesStale = false;
			const text = render();
			expect(text).toContain("00:20:00");
			expect(text).not.toContain("Activates when");
		});

		it.each([
			["account", () => Object.assign(mocks, { address: `0x${"2".repeat(40)}` })],
			["network", () => Object.assign(mocks, { network: "testnet" })],
		])("does not carry a known activation to another %s", (_name, change) => {
			mocks.history = [event("activated", 10)];
			expect(render()).toContain("00:20:00");

			change();
			mocks.history = [];
			expect(render()).toContain("Activates when");

			mocks.address = OWNER;
			mocks.network = "mainnet";
			mocks.history = otherEvents(1);
			expect(render()).toContain("00:20:00");
		});

		it("forgets a known activation once the active list no longer names its TWAP", () => {
			mocks.history = [event("activated", 10)];
			expect(render()).toContain("00:20:00");
			mocks.states = [];
			mocks.history = otherEvents(1);
			render();

			mocks.states = [[42, state()]];
			const text = render();
			expect(text).not.toMatch(COUNTDOWN);
			expect(readRemainingTime(container)).toContain(unknownTime);
		});

		it.each([
			["full and begins after the TWAP was created", () => otherEvents(1)],
			["short and begins after the TWAP was created", () => [event("finished", 1, 7)]],
			[
				"full and begins in the second it said the TWAP waits",
				() => [...otherEvents(1).slice(1), event("waitingForTrigger", 45)],
			],
		])("claims neither when the history is %s", (_name, history) => {
			mocks.history = history();
			const text = render();

			expect(text).not.toContain("Activates when");
			expect(text).not.toMatch(COUNTDOWN);
			expect(readRemainingTime(container)).toContain(unknownTime);
		});

		it("still waits while a full history reaches back past the waiting event", () => {
			mocks.history = [...otherEvents(1).slice(2), event("waitingForTrigger", 45), event("finished", 46, 7)];
			expect(render()).toContain("Activates when mark ≤ $60,000");
		});

		describe.each(["terminated", "stopped", "error", "finished"])("after the history said %s", (ending) => {
			function expectEnded(text: string) {
				expect(text).not.toMatch(COUNTDOWN);
				expect(text).not.toContain("Activates when");
				expect(readRemainingTime(container)).toContain(unknownTime);
				expect(text).not.toContain("Terminate");
				expect(container.querySelector('button[aria-label="Terminate TWAP order"]')).toBeNull();
			}

			it.each([
				["later than its activation", () => [event(ending, 1), event("activated", 10)]],
				["in the second of its activation", () => [event(ending, 10), event("activated", 10)]],
				["in the second of its activation, listed after it", () => [event("activated", 10), event(ending, 10)]],
				["without an activation", () => [event(ending, 1), event("waitingForTrigger", 45)]],
			])("neither counts down nor offers Terminate: %s", (_name, history) => {
				mocks.history = history();
				expectEnded(render());

				mocks.historyStatus = "error";
				expectEnded(render());
			});

			it("stays ended after newer events pushed its ending out of the history", () => {
				mocks.history = [event(ending, 1), event("activated", 10)];
				render();
				mocks.history = otherEvents(0);
				expectEnded(render());
			});

			it("keeps Terminate for the other TWAPs", () => {
				mocks.states = [
					[42, state()],
					[43, state()],
				];
				mocks.history = [event(ending, 1), event("activated", 10), event("activated", 10, 43)];
				expect(render()).toContain("00:20:00");
				const buttons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Terminate TWAP order"]');
				expect(buttons).toHaveLength(1);
				act(() => buttons[0]?.click());
				expect(mocks.cancelTwap).toHaveBeenCalledExactlyOnceWith("BTC", 43);
			});

			it("applies to a TWAP without a trigger", () => {
				mocks.states = [[42, state({ timestamp: NOW - 12 * MINUTE, trigger: null })]];
				mocks.history = [event(ending, 1), event("activated", 12)];
				expectEnded(render());
			});
		});

		it("does not show an ending of two kinds in one second as running", () => {
			mocks.history = [event("terminated", 1), event("finished", 1), event("activated", 10)];
			const text = render();
			expect(text).not.toMatch(COUNTDOWN);
			expect(text).not.toContain("Terminate");
		});
	},
);

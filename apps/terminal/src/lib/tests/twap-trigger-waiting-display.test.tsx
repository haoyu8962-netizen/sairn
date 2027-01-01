/** @vitest-environment jsdom */

import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18nRoot } from "./harness/react";

// The real desktop and phone lists of running TWAPs; only the transport, wallet and navigation hooks are replaced.

const OWNER = "0x1111111111111111111111111111111111111111";
const NOW = Date.UTC(2027, 0, 1, 12, 0, 0);
const MINUTE = 60_000;

const mocks = vi.hoisted(() => ({
	cancelTwap: vi.fn(),
	history: [] as unknown,
	historyStale: false,
	historyStatus: "active",
	states: [] as unknown[],
}));

vi.mock("@/components/ui/scroll-area", () => ({
	ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({ getMarket: () => ({ kind: "perp", pairName: "BTC-USDC", shortName: "BTC", szDecimals: 5 }) }),
	useSubscription: (method: string) =>
		method === "twapStates"
			? { data: { dex: "ALL_DEXS", user: OWNER, states: mocks.states }, error: null, isStale: false, status: "active" }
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

function event(status: string, minutesAgo: number, twapId = 42) {
	return { status: { status }, state: state(), time: (NOW - minutesAgo * MINUTE) / 1000, twapId };
}

describe.each([
	["desktop", TwapTab, "Every 30 seconds—"],
	["phone", MobileTwapTab, "Remaining -"],
] as [string, ComponentType, string][])(
	"trigger TWAP in the %s list of running TWAPs",
	(_surface, Tab, unknownTime) => {
		let container: HTMLDivElement;
		let root: Root;

		beforeEach(() => {
			vi.useFakeTimers({ now: NOW });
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
			expect(text).toContain(unknownTime);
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
			expect(text).toContain(unknownTime);
		});

		it("keeps the countdown of a TWAP without a trigger on its creation time", () => {
			mocks.history = [event("activated", 10)];
			mocks.states = [[42, state({ timestamp: NOW - 12 * MINUTE, trigger: null })]];
			const text = render();

			expect(text).toContain("00:18:00");
			expect(text).not.toContain("Activates when");
		});
	},
);

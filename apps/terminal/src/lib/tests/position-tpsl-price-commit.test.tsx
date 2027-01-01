// @vitest-environment jsdom

// Renders the position TP/SL dialog with its real section, inputs and submit path, and compares the price its fields
// show with the trigger the exchange receives (docs/order-entry-surface-parity.md).

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PositionTpSlModal } from "@/components/trade/positions/position-tpsl-modal";
import { createFakeLockManager, installFakeLockManager } from "./harness/fake-lock-manager";
import { clearFeedback } from "./harness/order-feedback";
import { createI18nRoot } from "./harness/react";

interface SentOrders {
	orders: Array<{ p: string; t: { trigger: { triggerPx: string; tpsl: "tp" | "sl" } } }>;
}

const { OWNER, state, mocks } = vi.hoisted(() => ({
	OWNER: "0x1111111111111111111111111111111111111111",
	state: { isMobile: false, isLong: true, entryPx: "90000", markPx: "90000" },
	mocks: { placeOrder: vi.fn() },
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: OWNER, isConnected: true, isResolving: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.isMobile }));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, tradeRestricted: false }),
}));
vi.mock("@/components/trade/components/asset-display", () => ({ AssetDisplay: () => null }));
vi.mock("@/lib/hyperliquid", () => {
	function position() {
		return {
			coin: "BTC",
			dex: "",
			szi: state.isLong ? "1" : "-1",
			entryPx: state.entryPx,
			positionValue: state.markPx,
			unrealizedPnl: "0",
			returnOnEquity: "0",
			liquidationPx: null,
			marginUsed: "9000",
			maxLeverage: 40,
			leverage: { type: "cross", value: 10 },
			cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
		};
	}
	const info = {
		clearinghouseState: async () => ({ assetPositions: [{ type: "oneWay", position: position() }] }),
		frontendOpenOrders: async () => [],
	};
	const market = { kind: "perp", name: "BTC", assetId: 0, szDecimals: 5 };
	return {
		useHyperliquid: () => ({ clientKey: OWNER, env: "Mainnet", info }),
		useExchange: (method: string, options?: { executionGuard?: (params: unknown) => void }) => ({
			error: null,
			isPending: false,
			reset: () => {},
			mutateAsync: async (params: unknown) => {
				options?.executionGuard?.(params);
				if (method !== "order") throw new Error(`Unexpected ${method}`);
				return mocks.placeOrder(params);
			},
		}),
		useInfo: () => ({ data: undefined, isSuccess: false, status: "pending" }),
		useMarkets: () => ({ error: null, isLoading: false, getMarket: () => market }),
		useMarketsInfo: () => ({ getMarketInfo: () => ({ markPx: state.markPx }) }),
		useSubscription: (method: string) => ({
			data: method === "activeAssetCtx" ? { coin: "BTC", ctx: { markPx: state.markPx } } : { orders: [] },
			status: "active",
			isStale: false,
			lastMessageAt: Date.now(),
		}),
		useTradingGuard: () => ({
			isReady: true,
			isEnabling: false,
			needsTrading: false,
			needsOwnerApproval: false,
			enableTrading: () => {},
			guardAction: (action: () => void) => action(),
			error: null,
			clearError: () => {},
		}),
		useUserPositions: () => ({ getPosition: position, isLoading: false, hasError: false, isStale: false }),
	};
});

function field(label: string): HTMLInputElement {
	const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
	if (!input) throw new Error(`${label} not found`);
	return input;
}

function button(label: string): HTMLButtonElement {
	const found = [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
	if (!found) throw new Error(`${label} button not found`);
	return found;
}

function type(label: string, value: string) {
	const input = field(label);
	act(() => input.focus());
	act(() => {
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

/** A mouse press moves focus to the button before the click arrives, as in a browser. */
async function press(target: HTMLButtonElement) {
	act(() => {
		target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
		target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
		target.focus();
	});
	expect(target.disabled).toBe(false);
	await act(async () => {
		target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
		target.click();
	});
}

const LEGS = {
	tp: { price: "Take Profit", returnField: "Take profit return" },
	sl: { price: "Stop Loss", returnField: "Stop loss return" },
} as const;

describe("position TP/SL trigger price", () => {
	let container: HTMLDivElement;
	let root: Root;
	let restoreLocks: () => void;

	beforeEach(() => {
		localStorage.clear();
		clearFeedback();
		restoreLocks = installFakeLockManager(createFakeLockManager());
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: false,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		Object.assign(state, { isMobile: false, isLong: true, entryPx: "90000", markPx: "90000" });
		mocks.placeOrder.mockReset().mockImplementation(async (params: SentOrders) => ({
			status: "ok",
			response: {
				type: "order",
				data: { statuses: params.orders.map((_, index) => ({ resting: { oid: index + 1 } })) },
			},
		}));
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		restoreLocks();
		vi.unstubAllGlobals();
		clearFeedback();
	});

	function open() {
		const position = {
			owner: OWNER,
			env: "Mainnet" as const,
			coin: "BTC",
			dex: "",
			assetId: 0,
			isLong: state.isLong,
			szDecimals: 5,
			marginMode: "cross" as const,
		};
		act(() =>
			root.render(createElement(PositionTpSlModal, { session: { sessionId: "1", position }, onSessionEnd: () => {} })),
		);
	}

	function sentTriggers() {
		expect(mocks.placeOrder).toHaveBeenCalledOnce();
		const [params] = mocks.placeOrder.mock.calls[0] as [SentOrders];
		return params.orders.map((order) => order.t.trigger);
	}

	it.each([
		{ isMobile: false, isLong: true, leg: "sl", typed: "88000.5", shown: "88001" },
		{ isMobile: false, isLong: true, leg: "tp", typed: "95000.4", shown: "95000" },
		{ isMobile: false, isLong: false, leg: "sl", typed: "92000.5", shown: "92001" },
		{ isMobile: false, isLong: false, leg: "tp", typed: "85000.4", shown: "85000" },
		{ isMobile: true, isLong: true, leg: "sl", typed: "88000.5", shown: "88001" },
		{ isMobile: true, isLong: false, leg: "tp", typed: "9999.96", shown: "10000" },
	] as const)("shows the $leg trigger it sends after $typed (phone: $isMobile, long: $isLong)", async (sample) => {
		Object.assign(state, { isMobile: sample.isMobile, isLong: sample.isLong });
		open();
		const { price } = LEGS[sample.leg];

		type(price, sample.typed);
		expect(field(price).value).toBe(sample.typed);
		act(() => field(price).blur());
		const shown = field(price).value;
		expect(shown).toBe(sample.shown);

		await press(button("Confirm"));
		expect(sentTriggers()).toEqual([expect.objectContaining({ tpsl: sample.leg, triggerPx: shown })]);
	});

	it.each(["tp", "sl"] as const)(
		"rewrites the %s price when Confirm is pressed straight from the field",
		async (leg) => {
			open();
			const { price } = LEGS[leg];
			type(price, leg === "tp" ? "95000.5" : "88000.5");
			const confirm = button("Confirm");
			expect(confirm.disabled).toBe(false);

			act(() => confirm.focus());
			expect(field(price).value).toBe(leg === "tp" ? "95001" : "88001");
			await press(confirm);
			expect(sentTriggers()).toEqual([
				expect.objectContaining({ tpsl: leg, triggerPx: leg === "tp" ? "95001" : "88001" }),
			]);
		},
	);

	it("keeps the linked return on the rewritten price as focus moves between the two fields", async () => {
		state.entryPx = "88002";
		open();
		type("Stop Loss", "88000.5");
		act(() => button("%").click());
		expect(button("USDC")).toBeDefined();
		type("Stop Loss", "88000.5");

		act(() => field("Stop loss return").focus());
		expect(field("Stop Loss").value).toBe("88001");
		expect(field("Stop loss return").value).toBe("1");
		act(() => field("Stop Loss").focus());
		act(() => field("Stop Loss").blur());
		expect(field("Stop Loss").value).toBe("88001");
		expect(field("Stop loss return").value).toBe("1");
	});

	it("leaves an untouched or valid price, and a price typed through its return, as they are", async () => {
		open();
		type("Stop Loss", "88000.0");
		act(() => field("Stop Loss").blur());
		expect(field("Stop Loss").value).toBe("88000.0");

		type("Take profit return", "33.333");
		act(() => field("Take Profit").focus());
		const shown = field("Take Profit").value;
		act(() => field("Take Profit").blur());
		expect(field("Take Profit").value).toBe(shown);

		await press(button("Confirm"));
		expect(sentTriggers()).toEqual([
			expect.objectContaining({ tpsl: "tp", triggerPx: shown }),
			expect.objectContaining({ tpsl: "sl", triggerPx: "88000" }),
		]);
	});

	it.each(["", "0", "0.00001", "."])("keeps %j as typed and sends nothing", (typed) => {
		open();
		type("Stop Loss", typed);
		const before = document.body.textContent;
		act(() => field("Stop Loss").blur());
		expect(field("Stop Loss").value).toBe(typed);
		expect(document.body.textContent).toBe(before);
		expect(button("Confirm").disabled).toBe(true);
	});

	it("fills an execution limit from the rewritten trigger", () => {
		open();
		type("Stop Loss", "88000.5");
		const limitExecution = [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')].at(-1);
		if (!limitExecution) throw new Error("Limit execution not found");
		act(() => limitExecution.focus());
		act(() => limitExecution.click());
		expect(field("Stop loss limit price").value).toBe("88001");
		expect(button("Confirm").disabled).toBe(false);
	});
});

// @vitest-environment jsdom

import { ApiRequestError } from "@nktkas/hyperliquid";
import { act, useMemo } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderReconciliation } from "@/components/trade/order-reconciliation";
import { ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS } from "@/domain/trade/order-tracking";
import { usePositionLimitCloseSubmit } from "@/hooks/trade/use-position-limit-close-submit";
import { getNumberFormatters } from "@/lib/format";
import { getOrderNotificationCopy } from "@/lib/trade/order-notification-copy";
import { getOrderNotificationGlyph } from "@/lib/trade/order-notification-glyph";
import { getOrderQueueItems, removeOrderQueueItem } from "@/stores/use-order-queue-store";
import {
	createPendingOrderStore,
	getPendingOrderActions,
	hasPendingOrderForAssets,
} from "@/stores/use-pending-order-store";
import { createFakeLockManager } from "./harness/fake-lock-manager";
import { createI18nRoot } from "./harness/react";

const { USER, mocks } = vi.hoisted(() => {
	const USER = "0x1111111111111111111111111111111111111111";
	const position = { coin: "ETH", szi: "2.5", leverage: { type: "cross", value: 10 } };
	return {
		USER,
		mocks: {
			mutateAsync: vi.fn(),
			position,
			session: { id: Symbol("session"), clientKey: USER, env: "Mainnet", sessionMode: "wallet", active: true },
			info: {
				orderStatus: vi.fn(),
				clearinghouseState: async () => ({ assetPositions: [{ position }] }),
				metaAndAssetCtxs: async () => [
					{
						universe: [
							{ name: "BTC", szDecimals: 5 },
							{ name: "ETH", szDecimals: 3 },
						],
					},
					[{ markPx: "50000" }, { markPx: "100" }],
				],
			},
		},
	};
});

vi.mock("@/lib/hyperliquid", () => ({
	useExchange: () => ({ mutateAsync: mocks.mutateAsync, isPending: false, error: null, reset: vi.fn() }),
	useHyperliquid: () => ({ ...mocks.session, exchangeSession: mocks.session, info: mocks.info }),
	useSubscription: () => ({ data: undefined }),
	useMarkets: () => ({
		isLoading: false,
		error: null,
		getMarket: () => ({ kind: "perp", name: "ETH", assetId: 1, szDecimals: 3, ctxIndex: 1 }),
	}),
	useUserPositions: () => ({
		isLoading: false,
		hasError: false,
		isStale: false,
		getPosition: () => mocks.position,
	}),
}));

const VALID_FILL = { totalSz: "0.4", avgPx: "100", oid: 7 };
const OTHER_CLOID = `0x${"ab".repeat(16)}`;

describe("a limit close reply read by the real order tracking", () => {
	let container: HTMLDivElement;
	let root: Root;
	let submit: ReturnType<typeof usePositionLimitCloseSubmit>["submit"];

	function Probe() {
		const target = useMemo(
			() => ({
				owner: USER,
				env: "Mainnet" as const,
				coin: "ETH",
				dex: "",
				assetId: 1,
				szDecimals: 3,
				signedPositionSize: "2.5",
				marginMode: "cross" as const,
			}),
			[],
		);
		submit = usePositionLimitCloseSubmit(target).submit;
		return null;
	}

	beforeEach(() => {
		for (const item of getOrderQueueItems()) removeOrderQueueItem(item.id);
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		window.localStorage.clear();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: createFakeLockManager() });
		mocks.mutateAsync.mockReset();
		mocks.info.orderStatus.mockReset();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		act(() => root.render(<Probe />));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
	});

	function notification() {
		const item = getOrderQueueItems()[0];
		if (!item) throw new Error("Expected the limit close notification");
		const copy = getOrderNotificationCopy(item, (descriptor) => descriptor.message ?? "", getNumberFormatters());
		return { item, summary: copy.summary, glyph: getOrderNotificationGlyph(item).id };
	}

	type Delivery = "returned" | "SDK error";

	async function replyWith(build: (cloid: string) => unknown, delivery: Delivery = "returned") {
		mocks.mutateAsync.mockImplementationOnce(async (params: { orders: { c: string }[] }) => {
			const response = build(params.orders[0].c);
			if (delivery === "SDK error") throw new ApiRequestError(response as never);
			return response;
		});
		await act(async () => {
			await submit({ price: "100", size: "1" });
		});
	}

	function orderResponse(status: unknown) {
		return { status: "ok", response: { type: "order", data: { statuses: [status] } } };
	}

	function reply(status: unknown, delivery: Delivery = "returned") {
		return replyWith(() => orderResponse(status), delivery);
	}

	function expectNothingProven() {
		const { item, summary, glyph } = notification();
		expect(item.status).toBe("confirming");
		expect(item.children).toEqual([{ assetId: 1, market: "ETH", size: "1", status: "unknown" }]);
		expect(summary).not.toContain("filled");
		expect(glyph).toBe("pending");
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(true);
		const [stored] = createPendingOrderStore(window.localStorage).getState().submissions;
		expect(stored?.feedback?.children).toEqual([{ assetId: 1, market: "ETH", size: "1", status: "unknown" }]);
	}

	function answerOrderStatus(status: string, buildCloid?: (cloid: string) => unknown) {
		mocks.info.orderStatus.mockImplementation(async ({ oid }: { oid: string }) => ({
			status: "order",
			order: { status, order: { oid: 7, ...(buildCloid ? { cloid: buildCloid(oid) } : {}) } },
		}));
	}

	async function reconcileAs(status: string, buildCloid?: (cloid: string) => unknown) {
		vi.useFakeTimers();
		answerOrderStatus(status, buildCloid);
		act(() =>
			root.render(
				<>
					<Probe />
					<OrderReconciliation />
				</>,
			),
		);
		await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
		expect(mocks.info.orderStatus).toHaveBeenCalled();
		return notification().item.children?.[0];
	}

	it.each([
		["resting and a fill of zero", { resting: { oid: 7 }, filled: { ...VALID_FILL, totalSz: "0" } }, "returned"],
		["resting and a fill at price zero", { resting: { oid: 7 }, filled: { ...VALID_FILL, avgPx: "0" } }, "returned"],
		["resting and a valid partial fill", { resting: { oid: 7 }, filled: VALID_FILL }, "returned"],
		["a rejection and a valid partial fill", { error: "No liquidity", filled: VALID_FILL }, "SDK error"],
		["a fill of zero", { filled: { ...VALID_FILL, totalSz: "0" } }, "returned"],
		["a fill at price zero", { filled: { ...VALID_FILL, avgPx: "0" } }, "returned"],
		["a fill without a price", { filled: { totalSz: "0.4", oid: 7 } }, "returned"],
		["a fill without an order ID", { filled: { totalSz: "0.4", avgPx: "100" } }, "returned"],
	] as const)("keeps confirming and shows no fill for %s", async (_label, status, delivery) => {
		await reply(status, delivery);
		expectNothingProven();
	});

	it.each([
		["a partial fill", { filled: { ...VALID_FILL, cloid: OTHER_CLOID } }],
		["a full fill", { filled: { ...VALID_FILL, totalSz: "1", cloid: OTHER_CLOID } }],
		["a resting order", { resting: { oid: 7, cloid: OTHER_CLOID } }],
	])("keeps confirming when %s names another client order ID", async (_label, status) => {
		await reply(status);
		expectNothingProven();
	});

	it.each([
		["a cancel response", { type: "cancel" }, "ok"],
		["a response without a type", {}, "ok"],
		["a response whose status is not ok", { type: "order" }, "err"],
	])("keeps confirming when the fill sits in %s", async (_label, fields, status) => {
		await replyWith(() => ({ status, response: { ...fields, data: { statuses: [{ filled: VALID_FILL }] } } }));
		expectNothingProven();
	});

	it("keeps confirming on the bare success of a cancel reply", async () => {
		await reply("success");
		expectNothingProven();
	});

	it.each([
		["a numeric size", { ...VALID_FILL, totalSz: 0.4 }],
		["a numeric price", { ...VALID_FILL, avgPx: 100 }],
		["an exponent size", { ...VALID_FILL, totalSz: "4e-1" }],
		["an exponent price", { ...VALID_FILL, avgPx: "1e2" }],
		["a signed size", { ...VALID_FILL, totalSz: "+0.4" }],
		["a size without an integer part", { ...VALID_FILL, totalSz: ".4" }],
		["a number that lost its last digits", JSON.parse('{"totalSz":0.99999999999999999,"avgPx":"100","oid":7}')],
	])("keeps confirming when the fill has %s", async (_label, filled) => {
		await reply({ filled });
		expectNothingProven();
	});

	it.each([
		["another order's fill", orderResponse({ filled: { ...VALID_FILL, cloid: OTHER_CLOID } })],
		["a cancel response", { status: "ok", response: { type: "cancel", data: { statuses: [{ filled: VALID_FILL }] } } }],
	])("states no amount when the order status later says filled after %s", async (_label, response) => {
		await replyWith(() => response);
		const child = await reconcileAs("filled");
		expect(child?.status).toBe("filled-unverified");
		expect(child?.filledSize).toBeUndefined();
	});

	it("takes the outcome of an unreadable reply from the order status, without a filled size", async () => {
		await reply({ filled: { ...VALID_FILL, totalSz: "0" } });
		const child = await reconcileAs("open");
		expect(child?.status).toBe("accepted");
		expect(child?.filledSize).toBeUndefined();
	});

	it.each([
		["another order's fill", "filled", () => OTHER_CLOID],
		["another order resting", "open", () => OTHER_CLOID],
		["another order's rejection", "rejected", () => OTHER_CLOID],
		["a malformed client order ID", "filled", () => "0x12"],
		["a numeric client order ID", "filled", () => 7],
	] as const)("keeps asking when the order status names %s", async (_label, status, buildCloid) => {
		await reply({ filled: { ...VALID_FILL, cloid: OTHER_CLOID } });
		await reconcileAs(status, buildCloid);
		expect(notification()).toMatchObject({ item: { status: "confirming" }, glyph: "pending" });
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(true);
		expect(createPendingOrderStore(window.localStorage).getState().submissions).toHaveLength(1);

		answerOrderStatus("filled", (cloid) => cloid);
		await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
		expect(notification().item.children?.[0]?.status).toBe("filled-unverified");
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(false);
	});

	it("ends unconfirmed when the order status only ever names another order", async () => {
		await reply({ filled: { ...VALID_FILL, totalSz: "0" } });
		await reconcileAs("filled", () => OTHER_CLOID);
		await act(async () => void (await vi.advanceTimersByTimeAsync(ORDER_RECONCILIATION_CONFIRMATION_WINDOW_MS)));
		expect(notification().item).toMatchObject({ status: "unconfirmed", children: [{ status: "unknown" }] });
	});

	it.each([
		["the submitted client order ID", (cloid: string) => cloid],
		["it in capitals", (cloid: string) => `0x${cloid.slice(2).toUpperCase()}`],
		["no client order ID", () => null],
	])("settles on an order status that names %s", async (_label, buildCloid) => {
		await reply({ filled: { ...VALID_FILL, totalSz: "0" } });
		expect((await reconcileAs("open", buildCloid))?.status).toBe("accepted");
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(false);
	});

	it.each([
		["a partial fill", { filled: VALID_FILL }, "partial", "partial", "Partially filled", "partial"],
		["a full fill", { filled: { ...VALID_FILL, totalSz: "1.0" } }, "success", "filled", "Filled", "success"],
		["a resting order", { resting: { oid: 7 } }, "success", "accepted", "Order submitted", "success"],
	])("settles on a valid reply: %s", async (_label, status, itemStatus, childStatus, heading, glyphId) => {
		await reply(status);
		const { item, summary, glyph } = notification();
		expect(item).toMatchObject({ status: itemStatus, children: [{ status: childStatus }] });
		expect(summary).toContain(heading);
		expect(glyph).toBe(glyphId);
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(false);
	});

	it.each([
		["as submitted", (cloid: string) => cloid],
		["in capitals", (cloid: string) => `0x${cloid.slice(2).toUpperCase()}`],
	])("settles on a fill that names this order's client order ID %s", async (_label, format) => {
		await replyWith((cloid) => orderResponse({ filled: { ...VALID_FILL, cloid: format(cloid) } }));
		expect(notification().item).toMatchObject({
			status: "partial",
			children: [{ status: "partial", filledSize: "0.4" }],
		});
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(false);
	});
});

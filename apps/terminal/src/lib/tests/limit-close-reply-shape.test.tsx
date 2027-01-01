// @vitest-environment jsdom

import { ApiRequestError } from "@nktkas/hyperliquid";
import { act, useMemo } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderReconciliation } from "@/components/trade/order-reconciliation";
import { usePositionLimitCloseSubmit } from "@/hooks/trade/use-position-limit-close-submit";
import { getNumberFormatters } from "@/lib/format";
import { getOrderNotificationCopy } from "@/lib/trade/order-notification-copy";
import { getOrderNotificationGlyph } from "@/lib/trade/order-notification-glyph";
import { getOrderQueueItems, removeOrderQueueItem } from "@/stores/use-order-queue-store";
import { getPendingOrderActions, hasPendingOrderForAssets } from "@/stores/use-pending-order-store";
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

	async function reply(status: unknown, delivery: "returned" | "SDK error" = "returned") {
		const response = { status: "ok", response: { type: "order", data: { statuses: [status] } } };
		if (delivery === "returned") mocks.mutateAsync.mockResolvedValueOnce(response);
		else mocks.mutateAsync.mockRejectedValueOnce(new ApiRequestError(response as never));
		await act(async () => {
			await submit({ price: "100", size: "1" });
		});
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
		const { item, summary, glyph } = notification();
		expect(item.status).toBe("confirming");
		expect(item.children).toEqual([{ assetId: 1, market: "ETH", size: "1", status: "unknown" }]);
		expect(summary).not.toContain("filled");
		expect(glyph).toBe("pending");
		expect(hasPendingOrderForAssets("Mainnet", USER, [1])).toBe(true);
	});

	it("takes the outcome of an unreadable reply from the order status, without a filled size", async () => {
		await reply({ filled: { ...VALID_FILL, totalSz: "0" } });
		vi.useFakeTimers();
		mocks.info.orderStatus.mockResolvedValue({ status: "order", order: { status: "open", order: { oid: 7 } } });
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
		const child = notification().item.children?.[0];
		expect(child?.status).toBe("accepted");
		expect(child?.filledSize).toBeUndefined();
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
});

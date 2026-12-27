// @vitest-environment jsdom

import { infoKey } from "@sairn/hl-react/hooks/useInfo";
import { defaultScheduler, notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSwapOrderbookFresh } from "@/domain/trade/spot-swap-execution-guard";
import { useMarketSlippageEstimate } from "@/hooks/trade/use-market-slippage-estimate";
import { type SwapOrderbook, useSwapOrderbook } from "@/hooks/trade/use-swap-orderbook";

const transport = vi.hoisted(() => ({ l2Book: vi.fn() }));

vi.mock("@/lib/hyperliquid", async () => import("@sairn/hl-react/hooks/useInfo"));
vi.mock("../../../../../packages/hl-react/src/transport-provider", () => ({
	useHyperliquidTransport: () => ({ env: "Mainnet", info: transport }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function book(coin: string, bid: string) {
	return { coin, time: 1, levels: [[{ px: bid, sz: "1", n: 1 }], [{ px: "26", sz: "1", n: 1 }]] };
}

describe("useSwapOrderbook", () => {
	let container: HTMLDivElement;
	let root: Root;
	let client: QueryClient;
	let latest: SwapOrderbook;

	function Probe({ coin }: { coin: string | undefined }) {
		latest = useSwapOrderbook(coin);
		return null;
	}

	const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
	const receiptAge = () => Date.now() - (latest.receivedAt ?? 0);

	async function render(coin: string | undefined) {
		act(() =>
			root.render(
				<QueryClientProvider client={client}>
					<Probe coin={coin} />
				</QueryClientProvider>,
			),
		);
		await advance(5);
	}

	beforeEach(() => {
		vi.useFakeTimers();
		transport.l2Book.mockReset();
		client = new QueryClient();
		container = document.createElement("div");
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		client.clear();
		notifyManager.setScheduler(defaultScheduler);
		vi.useRealTimers();
	});

	it("asks for nothing without a market", async () => {
		await render(undefined);
		await advance(10_000);
		expect(transport.l2Book).not.toHaveBeenCalled();
		expect(latest).toEqual({
			book: undefined,
			status: "idle",
			isStale: false,
			receivedAt: undefined,
			monotonicReceivedAt: undefined,
		});
	});

	it("refreshes the full-precision book every three seconds and stamps each answer", async () => {
		transport.l2Book.mockResolvedValueOnce(book("@107", "24")).mockResolvedValueOnce(book("@107", "25"));
		await render("@107");
		expect(transport.l2Book.mock.calls[0]?.[0]).toEqual({ coin: "@107" });
		expect(latest.status).toBe("active");
		expect(receiptAge()).toBeLessThan(10);

		await advance(3_000);
		expect(latest.book?.levels[0][0]?.px).toBe("25");
		expect(receiptAge()).toBeLessThan(10);
	});

	it("keeps the last book with its own receipt time when a refresh fails, and never lends it to another market", async () => {
		transport.l2Book.mockResolvedValueOnce(book("@107", "24")).mockRejectedValue(new Error("offline"));
		await render("@107");
		const receivedAt = latest.receivedAt;
		await advance(6_000);
		expect(transport.l2Book.mock.calls.length).toBeGreaterThan(1);
		expect(latest).toMatchObject({ status: "active", receivedAt });

		await render("@108");
		expect(latest).toMatchObject({ book: undefined, status: "error", receivedAt: undefined });
	});

	it("still expires a book that is not refreshed when the system clock is set back", async () => {
		transport.l2Book.mockResolvedValueOnce(book("@107", "24")).mockRejectedValue(new Error("offline"));
		await render("@107");
		const isFresh = () => isSwapOrderbookFresh(latest.receivedAt, latest.monotonicReceivedAt);
		await advance(10_000);
		vi.setSystemTime(Date.now() - 8_000);
		await advance(4_000);
		expect(isFresh()).toBe(true);
		await advance(1_100);
		expect(receiptAge()).toBeLessThan(8_000);
		expect(isFresh()).toBe(false);
	});

	it("counts the age from the answer, not from a later render that first reads it", async () => {
		transport.l2Book.mockResolvedValueOnce(book("@107", "24")).mockRejectedValue(new Error("offline"));
		notifyManager.setScheduler((callback) => setTimeout(callback, 2_000));
		await render("@107");
		expect(latest.book).toBeUndefined();
		await advance(2_000);
		expect(latest.book).toBeDefined();
		const isFresh = () => isSwapOrderbookFresh(latest.receivedAt, latest.monotonicReceivedAt);
		await advance(8_000);
		vi.setSystemTime(Date.now() - 5_000);
		await advance(4_900);
		expect(isFresh()).toBe(true);
		await advance(200);
		expect(receiptAge()).toBeLessThan(11_000);
		expect(isFresh()).toBe(false);
	});

	it("quotes nothing from a book it did not see arrive, whatever the system clock says about its age", async () => {
		transport.l2Book.mockResolvedValueOnce(book("@107", "24")).mockRejectedValue(new Error("offline"));
		await render("@107");
		expect(latest.book).toBeDefined();
		await render(undefined);
		await advance(16_000);
		vi.setSystemTime(Date.now() - 14_000);

		await render("@107");
		expect(client.getQueryData(infoKey("l2Book", { coin: "@107" }, "Mainnet"))).toBeDefined();
		expect(latest).toMatchObject({ book: undefined, receivedAt: undefined, monotonicReceivedAt: undefined });

		transport.l2Book.mockResolvedValue(book("@107", "25"));
		await advance(3_000);
		expect(latest).toMatchObject({ status: "active", book: { levels: [[{ px: "25" }], [{ px: "26" }]] } });
		expect(isSwapOrderbookFresh(latest.receivedAt, latest.monotonicReceivedAt)).toBe(true);
	});

	it("does not wait longer for a request that the slippage estimate of the same market started", async () => {
		transport.l2Book.mockImplementation(
			(_params: unknown, signal: AbortSignal) =>
				new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
		);
		function Estimate() {
			useMarketSlippageEstimate("@107", "buy", "1", true);
			return null;
		}
		act(() =>
			root.render(
				<QueryClientProvider client={client}>
					<Estimate />
					<Probe coin="@107" />
				</QueryClientProvider>,
			),
		);
		await advance(3_990);
		expect(latest.status).toBe("subscribing");
		await advance(20);
		expect(latest.status).toBe("error");
		expect(transport.l2Book).toHaveBeenCalledOnce();
	});

	it("gives up on an unanswered request after four seconds and asks again", async () => {
		transport.l2Book.mockImplementation(
			(_params: unknown, signal: AbortSignal) =>
				new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
		);
		await render("@107");
		await advance(3_990);
		expect(latest.status).toBe("subscribing");
		await advance(10);
		expect(latest.status).toBe("error");
		await advance(3_000);
		expect(transport.l2Book).toHaveBeenCalledTimes(2);
	});
});

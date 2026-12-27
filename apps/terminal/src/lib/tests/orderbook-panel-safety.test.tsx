// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderbookPanel } from "@/components/trade/orderbook/orderbook-panel";
import { ORDERBOOK_PANEL_CLASS, ORDERBOOK_TAB_CONTENT_CLASS } from "@/components/trade/orderbook/orderbook-panel-view";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { getOrderbookActionsStore } from "@/stores/use-orderbook-actions-store";
import { linguiMessageId, readPoEntries } from "./harness/po-catalog";

const mocks = vi.hoisted(() => ({
	formatLocale: "en-US",
	book: undefined as
		| {
				coin: string;
				levels: [Array<{ n: number; px: string; sz: string }>, Array<{ n: number; px: string; sz: string }>];
				spread?: string;
				time: number;
		  }
		| undefined,
	error: undefined as Error | undefined,
	isStale: false,
	measured: true,
	lastL2Subscription: undefined as { enabled: boolean; params: Record<string, unknown> } | undefined,
	lastPublicSubscription: undefined as { enabled: boolean; params: Record<string, unknown> } | undefined,
	publicBook: undefined as { coin: string; fast?: true; levels: unknown; time: number } | undefined,
	publicStatus: "subscribing" as "active" | "error" | "subscribing",
	market: { kind: "perp", markPx: "100", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 },
	midPx: "100.5" as string | undefined,
	sizeMode: "base" as "base" | "quote",
	status: "subscribing" as "active" | "error" | "idle" | "subscribing",
	trades: undefined as
		| Array<{
				coin: string;
				hash: string;
				px: string;
				side: "A" | "B";
				sz: string;
				tid: number;
				time: number;
				users: [string, string];
		  }>
		| undefined,
}));

vi.mock("@/lib/hyperliquid", () => ({
	canUseL2Decompression: () => true,
	getExplorerTxUrl: (hash: string) => `https://example.test/tx/${hash}`,
	L2BookStreamError: class L2BookStreamError extends Error {},
	useHyperliquid: () => ({ env: "Mainnet" }),
	useSelectedMarketInfo: () => ({ data: mocks.market }),
	useSubscription: (method: string, params: Record<string, unknown>, options?: { enabled?: boolean }) => {
		if (method === "l2Book") {
			mocks.lastPublicSubscription = { enabled: options?.enabled === true, params };
			return {
				data: mocks.publicBook,
				error: undefined,
				isStale: false,
				status: mocks.publicStatus,
			};
		}
		return { data: mocks.trades, error: undefined, isStale: false, status: "active" };
	},
	useL2BookSubscription: (params: Record<string, unknown>, options?: { enabled?: boolean }) => {
		mocks.lastL2Subscription = { enabled: options?.enabled === true, params };
		if (!options?.enabled) return { data: undefined, error: undefined, isStale: false, status: "idle" };
		return { data: mocks.book, error: mocks.error, isStale: mocks.isStale, status: mocks.status };
	},
}));

vi.mock("@/lib/error-reporting/client", () => ({ reportClientError: () => {} }));

vi.mock("@/hooks/trade/use-orderbook-mid-price", () => ({
	useOrderbookMidPrice: () => ({
		bestAsk: undefined,
		bestBid: undefined,
		isStale: false,
		midPx: mocks.midPx,
		status: "active",
	}),
}));

vi.mock("@/lib/performance/render-profile", () => ({
	useRenderCommitTrack: () => {},
}));

vi.mock("@/components/trade/orderbook/use-orderbook-rows", () => ({
	useOrderbookRows: () => [{ rowCount: 4, fullRowCount: mocks.measured ? 4 : 0, rowHeightPx: 24.5 }, { current: null }],
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useAnimateOrderbook: () => true,
	getResolvedFormatLocale: () => mocks.formatLocale,
	useIsTestnet: () => false,
}));

vi.mock("@/stores/use-order-entry-store", () => ({
	useOrderType: () => "limit",
	useSizeMode: () => mocks.sizeMode,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function snapshot(
	coin: string,
	bids: Array<{ n: number; px: string; sz: string }>,
	asks: Array<{ n: number; px: string; sz: string }>,
	spread?: string,
) {
	return { coin, levels: [bids, asks] as [typeof bids, typeof asks], spread, time: Date.now() };
}

describe("OrderbookPanel safety", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.formatLocale = "en-US";
		mocks.book = undefined;
		mocks.error = undefined;
		mocks.isStale = false;
		mocks.measured = true;
		mocks.lastL2Subscription = undefined;
		mocks.lastPublicSubscription = undefined;
		mocks.publicBook = undefined;
		mocks.publicStatus = "subscribing";
		mocks.market = { kind: "perp", markPx: "100", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		mocks.midPx = "100.5";
		mocks.sizeMode = "base";
		mocks.status = "subscribing";
		mocks.trades = undefined;
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it.each([
		{ label: "errored", status: "error" as const, isStale: false },
		{ label: "stale", status: "active" as const, isStale: true },
	])("does not expose $label snapshot prices as order actions", ({ status, isStale }) => {
		mocks.book = snapshot("HYPE", [{ n: 1, px: "99.95", sz: "1" }], [{ n: 1, px: "100.05", sz: "1" }]);
		mocks.status = status;
		mocks.isStale = isStale;
		mocks.publicStatus = "error";

		renderPanel();

		expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();
		expect(container.textContent).not.toContain("Failed to load order book.");
		expect(container.textContent).not.toContain("No orders");
		expect(container.querySelectorAll('[data-slot="orderbook-placeholder-row"]')).toHaveLength(8);
		expect(container.querySelector("[aria-busy]")?.getAttribute("aria-busy")).toBe("false");

		mocks.status = "active";
		mocks.isStale = false;
		mocks.publicStatus = "active";
		mocks.publicBook = { ...mocks.book, fast: true };
		renderPanel();

		expect(container.querySelectorAll('button[aria-label*="limit price"]')).toHaveLength(2);
		expect(container.querySelector('[data-slot="orderbook-asks"]')?.textContent).toContain("100.05");
	});

	it.each(["idle", "subscribing", "active"] as const)(
		"keeps %s without a first snapshot quiet until current prices arrive",
		(status) => {
			mocks.status = status;
			renderPanel();

			expect(container.querySelector("[aria-busy]")?.getAttribute("aria-busy")).toBe("true");
			expect(container.querySelector(".orderbook-panel-container")?.className).toBe(ORDERBOOK_PANEL_CLASS);
			const bookContent = container.querySelector("[aria-busy]");
			for (const token of ORDERBOOK_TAB_CONTENT_CLASS.split(" "))
				expect(bookContent?.classList.contains(token)).toBe(true);
			for (const row of container.querySelectorAll('[data-slot="orderbook-placeholder-row"]'))
				expect(row.querySelector("button, [tabindex]")).toBeNull();
			const visibleContent = bookContent?.cloneNode(true) as HTMLElement;
			visibleContent.querySelector("output.sr-only")?.remove();
			expect(visibleContent.textContent).not.toContain("Waiting for order book...");

			expect(container.querySelector("output.sr-only")?.textContent).toContain("Waiting for order book...");
			expect(container.textContent).not.toContain("No orders");
			expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();
			for (const side of ["asks", "bids"]) {
				const ladder = container.querySelector(`[data-slot="orderbook-${side}"]`);
				expect(ladder?.textContent).toBe("");
				expect(ladder?.querySelectorAll('[data-slot="orderbook-placeholder-row"]')).toHaveLength(4);
			}

			mocks.status = "active";
			mocks.book = snapshot("HYPE", [{ n: 1, px: "99.95", sz: "1" }], [{ n: 1, px: "100.05", sz: "1" }]);
			renderPanel();

			expect(container.querySelector("[aria-busy]")?.getAttribute("aria-busy")).toBe("false");
			expect(container.querySelector("output")).toBeNull();
			expect(container.querySelectorAll('button[aria-label*="limit price"]')).toHaveLength(2);
		},
	);

	it("writes the price-grouping trigger and options with the number-format separators", async () => {
		mocks.market = { kind: "perp", markPx: "123456", name: "BTC", pairName: "BTC-USDC", szDecimals: 0 };
		renderPanel();
		const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Price grouping"]');
		expect(trigger()?.textContent).toBe("1");

		mocks.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		await act(async () => trigger()?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
		const options = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
		expect(options).toEqual(expect.arrayContaining(["1.000", "10.000"]));

		mocks.market = { kind: "perp", markPx: "100", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		renderPanel();
		expect(trigger()?.textContent).toBe("0,01");
	});

	it("reads the incremental feed and shows the public five levels only while that feed fails", () => {
		mocks.status = "active";
		mocks.book = snapshot("HYPE", [{ n: 1, px: "99.95", sz: "1" }], [{ n: 1, px: "100.05", sz: "1" }]);
		renderPanel();

		expect(mocks.lastL2Subscription).toEqual({ enabled: true, params: { coin: "HYPE" } });
		expect(mocks.lastPublicSubscription?.enabled).toBe(false);
		expect(container.querySelector('[data-slot="orderbook-asks"]')?.textContent).toContain("100.05");

		mocks.status = "error";
		mocks.error = new Error("snapshot_timeout");
		renderPanel();

		expect(mocks.lastPublicSubscription).toEqual({ enabled: true, params: { coin: "HYPE", fast: true } });
		expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();

		mocks.publicStatus = "active";
		mocks.publicBook = snapshot("HYPE", [{ n: 1, px: "99.90", sz: "1" }], [{ n: 1, px: "100.10", sz: "1" }]);
		renderPanel();
		expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();

		mocks.publicBook = { ...mocks.publicBook, fast: true };
		renderPanel();
		expect(container.querySelectorAll('button[aria-label*="limit price"]')).toHaveLength(2);
		expect(container.querySelector('[data-slot="orderbook-asks"]')?.textContent).toContain("100.10");
	});

	it("does not render a snapshot from a different market", () => {
		mocks.book = snapshot("ETH", [{ n: 1, px: "1920.5", sz: "1" }], [{ n: 1, px: "1921.0", sz: "1" }]);
		mocks.status = "active";

		renderPanel();

		expect(container.textContent).not.toContain("1,920.5");
		expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();
		expect(container.querySelector("output.sr-only")?.textContent).toContain("Waiting for order book...");
		expect(container.querySelector('[data-slot="orderbook-asks"]')?.textContent).toBe("");
	});

	it("distinguishes an active empty side and normalizes depth independently", () => {
		mocks.book = snapshot(
			"HYPE",
			[
				{ n: 1, px: "100.00", sz: "10" },
				{ n: 1, px: "99.95", sz: "90" },
			],
			[],
		);
		mocks.status = "active";

		renderPanel();

		expect(container.textContent).toContain("No orders");
		expect(container.textContent).not.toContain("Waiting for order book...");
		const bidDepth = container.querySelectorAll<HTMLElement>(".depth-bar-bid");
		expect(bidDepth[bidDepth.length - 1]?.style.width).toBe("100%");
	});

	it.each(["bids", "asks"] as const)("does not call the %s empty when parsing skips an invalid level", (side) => {
		const badLevel = { n: 1, px: "invalid", sz: "1" };
		mocks.book = snapshot("HYPE", side === "bids" ? [badLevel] : [], side === "asks" ? [badLevel] : []);
		mocks.status = "active";
		renderPanel();

		const ladder = container.querySelector(`[data-slot="orderbook-${side}"]`);
		expect(ladder?.textContent).toBe("");
		expect(ladder?.querySelectorAll('[data-slot="orderbook-placeholder-row"]')).toHaveLength(4);
	});

	it("hides unmeasured prices and enables every complete row after measurement", () => {
		getOrderbookActionsStore().actions.clearSelectedPrice();
		mocks.status = "active";
		mocks.book = snapshot(
			"HYPE",
			Array.from({ length: 4 }, (_, rank) => ({ n: 1, px: String(99 - rank), sz: "1" })),
			Array.from({ length: 4 }, (_, rank) => ({ n: 1, px: String(101 + rank), sz: "1" })),
		);
		mocks.measured = false;
		renderPanel();
		expect(container.querySelector<HTMLElement>('[data-slot="orderbook-asks"]')?.style.visibility).toBe("hidden");
		const asks = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="orderbook-asks"] button')];
		const bids = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="orderbook-bids"] button')];
		expect(asks.map((row) => row.disabled)).toEqual([true, true, true, true]);
		expect(bids.map((row) => row.disabled)).toEqual([true, true, true, true]);
		act(() => {
			asks[0]?.click();
			bids[3]?.click();
		});
		expect(getOrderbookActionsStore().selectedPrice).toBeNull();
		mocks.measured = true;
		renderPanel();
		expect(container.querySelector<HTMLElement>('[data-slot="orderbook-asks"]')?.style.visibility).toBe("");
		expect([...asks, ...bids].every((row) => !row.disabled)).toBe(true);
		act(() => asks[0]?.click());
		expect(getOrderbookActionsStore().selectedPrice).toEqual({ marketName: "HYPE", price: "104" });
		act(() => asks[3]?.click());
		expect(getOrderbookActionsStore().selectedPrice).toEqual({ marketName: "HYPE", price: "101" });
	});

	it("uses the unaggregated event spread with the BBO midpoint", () => {
		mocks.book = snapshot("HYPE", [{ n: 1, px: "98.0", sz: "1" }], [{ n: 1, px: "103.0", sz: "1" }], "1.0");
		mocks.status = "active";

		renderPanel();

		expect(container.querySelector('[data-slot="orderbook-spread"]')?.textContent).toContain("1.00 (0.995%)");
	});

	it("derives book headings, cumulative totals and depth from the shared order size mode, and keeps trades in base", () => {
		mocks.book = snapshot(
			"HYPE",
			[
				{ n: 1, px: "100", sz: "1" },
				{ n: 1, px: "50", sz: "1" },
			],
			[{ n: 1, px: "101", sz: "1" }],
		);
		mocks.status = "active";
		mocks.trades = [
			{
				coin: "HYPE",
				hash: "0xtrade",
				px: "100",
				side: "B",
				sz: "1.5",
				tid: 1,
				time: Date.UTC(2026, 6, 22, 12, 0, 0),
				users: ["0xbuyer", "0xseller"],
			},
		];

		renderPanel();

		const baseHeadings = container.querySelectorAll(".orderbook-asset-heading");
		expect(Array.from(baseHeadings, (heading) => heading.textContent)).toEqual(["(HYPE)", "(HYPE)"]);
		expect(Array.from(baseHeadings, (heading) => heading.closest("button"))).toEqual([null, null]);
		expect(container.querySelector(".trades-asset-heading")?.textContent).toBe("(HYPE)");
		expect(
			container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xtrade"]')?.children[1]?.textContent,
		).toBe("1.50");
		const baseBidDepth = container.querySelectorAll<HTMLElement>(".depth-bar-bid");
		expect(baseBidDepth[0]?.style.width).toBe("50%");
		expect(baseBidDepth[1]?.style.width).toBe("100%");

		mocks.sizeMode = "quote";
		renderPanel();

		const quoteHeadings = container.querySelectorAll(".orderbook-asset-heading");
		expect(Array.from(quoteHeadings, (heading) => heading.textContent)).toEqual(["(USDC)", "(USDC)"]);
		expect(container.querySelector(".trades-asset-heading")?.textContent).toBe("(HYPE)");
		expect(
			container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xtrade"]')?.children[1]?.textContent,
		).toBe("1.50");
		const quoteBidDepth = container.querySelectorAll<HTMLElement>(".depth-bar-bid");
		expect(Number.parseFloat(quoteBidDepth[0]?.style.width ?? "0")).toBeCloseTo(66.67, 2);
		expect(quoteBidDepth[1]?.style.width).toBe("100%");
		expect(container.querySelector('button[aria-label*="Total 150"]')).not.toBeNull();
		expect(mocks.lastL2Subscription).toEqual({ enabled: true, params: { coin: "HYPE" } });
	});

	it("puts price grouping and the size unit in a control row above text-only column headings, as the official book does", () => {
		renderPanel();

		const controls = container.querySelector('[data-slot="orderbook-controls"]');
		expect(controls?.querySelector('button[aria-label="Price grouping"]')).not.toBeNull();
		expect(controls?.querySelector('button[aria-label="Size unit"]')?.textContent).toBe("HYPE");
		const headingRow = controls?.nextElementSibling;
		expect(headingRow?.firstElementChild?.textContent).toBe("Price");
		expect(headingRow?.querySelector("button")).toBeNull();
	});

	it.each([
		{ locale: "vi", column: "Lượng", shared: "Số lượng" },
		{ locale: "pt", column: "Tam.", shared: "Tamanho" },
	])("labels the size column with the order book's own message in $locale", ({ locale, column, shared }) => {
		const entries = readPoEntries(locale).filter((entry) => entry.message === "Size");
		expect(entries.map((entry) => entry.translation)).toEqual([shared, column]);
		i18n.loadAndActivate({
			locale,
			messages: Object.fromEntries(
				entries.map((entry) => [linguiMessageId(entry.message, entry.context), entry.translation]),
			),
		});

		renderPanel();

		const headingRow = container.querySelector('[data-slot="orderbook-controls"]')?.nextElementSibling;
		expect(headingRow?.children[1]?.textContent).toBe(`${column}(HYPE)`);
	});

	it("asks the order form to switch the size unit when a unit is picked in the book", async () => {
		renderPanel();
		const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Size unit"]');

		await act(async () => trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
		const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
		expect(items.map((item) => item.textContent)).toEqual(["USDC", "HYPE"]);

		try {
			await act(async () => items[0]?.click());
			expect(getOrderbookActionsStore().sizeModeRequest).toEqual({ marketName: "HYPE", mode: "quote" });
		} finally {
			act(() => getOrderbookActionsStore().actions.clearSizeModeRequest());
		}
	});

	it("shows full sizes and totals without abbreviating or truncating them", () => {
		mocks.market = { kind: "perp", markPx: "0.0048", name: "kPEPE", pairName: "kPEPE-USDC", szDecimals: 0 };
		mocks.book = snapshot(
			"kPEPE",
			[{ n: 3, px: "0.004812", sz: "11780616" }],
			[{ n: 2, px: "0.004813", sz: "205000" }],
		);
		mocks.status = "active";
		renderPanel();

		const bidRow = container.querySelector<HTMLButtonElement>('button[data-orderbook-side="bid"]');
		const values = [...(bidRow?.querySelectorAll(".orderbook-value-text") ?? [])];
		expect(values.map((value) => value.textContent)).toEqual(["11,780,616", "11,780,616"]);
		expect(values.every((value) => !value.className.includes("truncate"))).toBe(true);
		expect(bidRow?.querySelector('[data-slot="orderbook-price-text"]')?.className).not.toContain("truncate");

		mocks.sizeMode = "quote";
		renderPanel();

		const quoteValues = [
			...(container.querySelector('button[data-orderbook-side="bid"]')?.querySelectorAll(".orderbook-value-text") ??
				[]),
		];
		expect(quoteValues.map((value) => value.textContent)).toEqual(["56,688", "56,688"]);
	});

	it("keeps the desktop subscription active across tabs and fails closed while the market identity changes", () => {
		mocks.book = snapshot("HYPE", [{ n: 1, px: "99.95", sz: "1" }], [{ n: 1, px: "100.05", sz: "1" }]);
		mocks.status = "active";
		renderPanel();

		expect(mocks.lastL2Subscription).toEqual({ enabled: true, params: { coin: "HYPE" } });
		const tradesTab = container.querySelector<HTMLButtonElement>('button[aria-label="Recent Trades"]');
		if (!tradesTab) throw new Error("Missing recent trades tab");
		const bookTab = container.querySelector<HTMLButtonElement>('button[aria-label="Order Book"]');
		if (!bookTab) throw new Error("Missing order book tab");
		act(() => tradesTab.click());
		expect(mocks.lastL2Subscription).toEqual({ enabled: true, params: { coin: "HYPE" } });

		mocks.market = { kind: "perp", markPx: "64000", name: "BTC", pairName: "BTC-USDC", szDecimals: 5 };
		act(() => {
			root.render(
				<I18nProvider i18n={i18n}>
					<OrderbookPanel />
				</I18nProvider>,
			);
		});
		expect(mocks.lastL2Subscription).toEqual({ enabled: true, params: { coin: "BTC" } });

		act(() => bookTab.click());
		expect(container.textContent).not.toContain("99.95");
		expect(container.querySelector('button[aria-label*="limit price"]')).toBeNull();
	});

	function renderPanel() {
		act(() => {
			root.render(
				<I18nProvider i18n={i18n}>
					<OrderbookPanel />
				</I18nProvider>,
			);
		});
	}
});

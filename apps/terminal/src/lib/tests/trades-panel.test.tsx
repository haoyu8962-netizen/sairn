// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderbookPanel } from "@/components/trade/orderbook/orderbook-panel";
import { TradesPanel } from "@/components/trade/orderbook/trades-panel";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { linguiMessageId } from "./harness/po-catalog";

type TestMarket = { kind: string; markPx: string; name: string; pairName: string; szDecimals: number };

const mocks = vi.hoisted(() => ({
	market: { kind: "perp", markPx: "64.5", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 } as TestMarket,
	subscriptionMethods: [] as string[],
	result: {
		data: undefined as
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
		error: null as Error | null,
		isStale: false,
		status: "subscribing" as "active" | "error" | "idle" | "subscribing",
	},
}));

function recordSubscription(method: string, enabled: boolean) {
	useEffect(() => {
		if (enabled) mocks.subscriptionMethods.push(method);
	}, [enabled, method]);
	return mocks.result;
}

vi.mock("@/lib/hyperliquid", () => ({
	canUseL2Decompression: () => true,
	getExplorerTxUrl: (hash: string) => `https://example.test/tx/${hash}`,
	useHyperliquid: () => ({ env: "Mainnet" }),
	useSelectedMarketInfo: () => ({ data: mocks.market }),
	useL2BookSubscription: (_params: unknown, options: { enabled?: boolean }) =>
		recordSubscription("l2", options.enabled !== false),
	useSubscription: (method: string, _params: unknown, options?: { enabled?: boolean }) =>
		recordSubscription(method, options?.enabled !== false),
}));

vi.mock("@/lib/performance/render-profile", () => ({
	useRenderCommitTrack: () => {},
}));

vi.mock("@/components/trade/orderbook/use-orderbook-rows", () => ({
	useOrderbookRows: () => [{ rowCount: 4, fullRowCount: 4, rowHeightPx: 23 }, { current: null }],
}));

vi.mock(import("../../stores/use-global-settings-store"), async (importOriginal) => ({
	...(await importOriginal()),
	getResolvedFormatLocale: () => "en-US",
	useIsTestnet: () => false,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("TradesPanel", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.subscriptionMethods.length = 0;
		mocks.market = { kind: "perp", markPx: "64.5", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		mocks.result.data = undefined;
		mocks.result.error = null;
		mocks.result.isStale = false;
		mocks.result.status = "subscribing";
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("keeps a quiet stable panel while the initial snapshot is pending", () => {
		renderPanel();

		expect(container.textContent).toContain("Price");
		expect(container.textContent).not.toContain("Waiting for trades");
		expect(container.querySelector('[data-slot="trades-pending"]')).not.toBeNull();
	});

	it("labels the size column with the order book column message, not the shared Size", () => {
		i18n.loadAndActivate({
			locale: "en",
			messages: {
				[linguiMessageId("Size", "Order book column")]: "Column size",
				[linguiMessageId("Size")]: "Shared size",
			},
		});

		renderPanel();

		expect(container.querySelector(".trades-asset-heading")?.parentElement?.textContent).toBe("Column size(HYPE)");
	});

	it("waits for the initial snapshot after the subscription becomes active", () => {
		mocks.result.status = "active";

		renderPanel();

		expect(container.textContent).not.toContain("No recent trades.");
		expect(container.querySelector('[data-slot="trades-pending"]')).not.toBeNull();
	});

	it("prewarms one trades subscription while the order book tab is active", () => {
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<OrderbookPanel />
				</I18nProvider>,
			),
		);

		expect(mocks.subscriptionMethods.filter((method) => method.startsWith("l2"))).toEqual(["l2"]);
		expect(mocks.subscriptionMethods.filter((method) => method === "trades")).toHaveLength(1);
		expect(
			container.querySelector('[data-slot="trades-pending"]')?.closest('[role="tabpanel"]')?.hasAttribute("hidden"),
		).toBe(true);
	});

	it("distinguishes an active empty snapshot from a pending subscription", () => {
		mocks.result.data = [];
		mocks.result.status = "active";

		renderPanel();

		expect(container.textContent).toContain("No recent trades.");
		expect(container.querySelector('[data-slot="trades-pending"]')).toBeNull();
	});

	it("renders the first snapshot without an intermediate loading message", () => {
		mocks.result.data = [
			{
				coin: "HYPE",
				hash: "0xabc",
				px: "64.50",
				side: "B",
				sz: "1.25",
				tid: 42,
				time: Date.UTC(2026, 6, 22, 12, 0, 0),
				users: ["0xbuyer", "0xseller"],
			},
		];
		mocks.result.status = "active";

		renderPanel();

		expect(container.textContent).toContain("64.50");
		expect(container.textContent).toContain("1.25");
		expect(container.querySelector('a[href="https://example.test/tx/0xabc"]')).not.toBeNull();
		expect(container.textContent).not.toContain("Waiting for trades");
	});

	it("keeps all 100 recent trades as links under one subscription", () => {
		mocks.result.data = Array.from({ length: 100 }, (_, index) => ({
			coin: "HYPE",
			hash: `0x${index}`,
			px: "64.50",
			side: index % 2 === 0 ? ("B" as const) : ("A" as const),
			sz: "1.25",
			tid: index,
			time: Date.UTC(2026, 6, 22, 12, 0, index),
			users: ["0xbuyer", "0xseller"],
		}));
		mocks.result.status = "active";

		renderPanel();

		expect(container.querySelectorAll("a.recent-trade-row")).toHaveLength(100);
		expect(mocks.subscriptionMethods.filter((method) => method === "trades")).toHaveLength(1);
	});

	it("shows trade sizes in the base asset whatever unit the order size uses", () => {
		mocks.result.data = [
			{
				coin: "HYPE",
				hash: "0xabc",
				px: "64.50",
				side: "B",
				sz: "1.25",
				tid: 42,
				time: Date.UTC(2026, 6, 22, 12, 0, 0),
				users: ["0xbuyer", "0xseller"],
			},
		];
		mocks.result.status = "active";
		let actions: ReturnType<typeof useOrderEntryActions> | null = null;
		function SizeModeProbe() {
			actions = useOrderEntryActions();
			return null;
		}

		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<SizeModeProbe />
					<OrderbookPanel />
				</I18nProvider>,
			),
		);
		act(() => actions?.setSizeMode("quote"));

		try {
			const heading = container.querySelector(".trades-asset-heading");
			const trade = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xabc"]');
			expect(heading?.textContent).toBe("(HYPE)");
			expect(heading?.closest("button")).toBeNull();
			expect(trade?.children[1]?.textContent).toBe("1.25");
		} finally {
			act(() => actions?.setSizeMode("base"));
		}
	});

	it("keeps desktop subscription errors quiet without exposing transport details", () => {
		mocks.result.error = new Error("Subscription unavailable");
		mocks.result.status = "error";

		renderPanel();

		expect(container.textContent).not.toContain("Subscription unavailable");
		expect(container.textContent).not.toContain("Failed to load trades.");
		expect(container.querySelector('[data-slot="trades-pending"]')).not.toBeNull();
	});

	it("keeps mobile errors quiet until a fresh snapshot recovers", () => {
		mocks.result.error = new Error("Subscription unavailable");
		mocks.result.status = "error";
		renderPanel(true);
		expect(container.textContent).not.toContain("Subscription unavailable");
		expect(container.textContent).not.toContain("Failed to load trades.");
		expect(container.querySelector('[data-slot="trades-pending"]')).not.toBeNull();
		mocks.result.status = "active";
		mocks.result.data = [];
		renderPanel(true);
		expect(container.textContent).toContain("No recent trades.");
	});

	it.each([
		{ status: "subscribing" as const, isStale: false, coin: "HYPE" },
		{ status: "active" as const, isStale: true, coin: "HYPE" },
		{ status: "active" as const, isStale: false, coin: "ETH" },
	])("keeps invalid live snapshots quiet and recovers: %o", ({ status, isStale, coin }) => {
		mocks.result.status = status;
		mocks.result.isStale = isStale;
		mocks.result.data = [
			{
				coin,
				hash: "0xabc",
				px: "64.50",
				side: "B",
				sz: "1.25",
				tid: 42,
				time: Date.now(),
				users: ["0xbuyer", "0xseller"],
			},
		];
		renderPanel();
		expect(container.querySelector("a.recent-trade-row")).toBeNull();
		expect(container.textContent).not.toContain("No recent trades.");
		expect(container.querySelector('[data-slot="trades-pending"]')).not.toBeNull();
		mocks.result.status = "active";
		mocks.result.isStale = false;
		mocks.result.data = [{ ...mocks.result.data[0], coin: "HYPE" }];
		renderPanel();
		expect(container.querySelector("a.recent-trade-row")).not.toBeNull();
	});

	it("treats the first snapshot of every market as history, so a market switch does not flash its rows", () => {
		const trade = (coin: string, tid: number) => ({
			coin,
			hash: `0x${tid}`,
			px: "64.5",
			side: "B" as const,
			sz: "1",
			tid,
			time: 1_700_000_000_000 + tid,
			users: ["0x1", "0x2"] as [string, string],
		});
		const flagged = () =>
			Array.from(container.querySelectorAll<HTMLElement>("[data-initial]"), (row) => row.dataset.initial ?? "");
		mocks.result.status = "active";
		mocks.result.data = [trade("HYPE", 1), trade("HYPE", 2)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(2);

		mocks.market = { kind: "perp", markPx: "60000", name: "BTC", pairName: "BTC-USDC", szDecimals: 5 };
		mocks.result.data = [trade("BTC", 3), trade("BTC", 4), trade("BTC", 5)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(3);

		mocks.result.data = [trade("BTC", 6), trade("BTC", 3), trade("BTC", 4), trade("BTC", 5)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(3);
		expect(container.querySelectorAll(".recent-trade-row")).toHaveLength(4);
		expect(container.querySelector('.recent-trade-row[href$="/0x6"]')?.hasAttribute("data-initial")).toBe(false);

		mocks.market = { kind: "perp", markPx: "64.5", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		mocks.result.data = [trade("HYPE", 1), trade("HYPE", 2)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(2);
		mocks.result.data = [trade("HYPE", 7), trade("HYPE", 1), trade("HYPE", 2)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(2);
		expect(container.querySelector('.recent-trade-row[href$="/0x7"]')?.hasAttribute("data-initial")).toBe(false);
		mocks.market = { kind: "perp", markPx: "60000", name: "BTC", pairName: "BTC-USDC", szDecimals: 5 };
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(container.querySelectorAll(".recent-trade-row")).toHaveLength(0);
		mocks.market = { kind: "perp", markPx: "64.5", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(3);
		mocks.result.data = [trade("HYPE", 8), trade("HYPE", 7), trade("HYPE", 1), trade("HYPE", 2)];
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel />
				</I18nProvider>,
			),
		);
		expect(flagged()).toHaveLength(3);
		expect(container.querySelector('.recent-trade-row[href$="/0x8"]')?.hasAttribute("data-initial")).toBe(false);
	});

	it("keeps exact historical trade prices when markPx crosses a power of ten", () => {
		mocks.market = { kind: "perp", markPx: "101", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		mocks.result.status = "active";
		mocks.result.data = [
			{
				coin: "HYPE",
				hash: "0xold",
				px: "99.999",
				side: "B",
				sz: "1.25",
				tid: 99,
				time: Date.UTC(2026, 6, 22, 12, 0, 0),
				users: ["0xbuyer", "0xseller"],
			},
			{
				coin: "HYPE",
				hash: "0xnew",
				px: "101",
				side: "A",
				sz: "2.50",
				tid: 100,
				time: Date.UTC(2026, 6, 22, 12, 0, 1),
				users: ["0xbuyer", "0xseller"],
			},
		];

		renderPanel();

		const oldRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xold"]');
		const newRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xnew"]');
		expect(oldRow?.children[0]?.textContent).toBe("99.999");
		expect(oldRow?.children[0]?.getAttribute("title")).toBe("99.999");
		expect(newRow?.children[0]?.textContent).toBe("101.00");

		mocks.market = { kind: "perp", markPx: "99.5", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		renderPanel();
		expect(
			container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xold"]')?.children[0]?.textContent,
		).toBe("99.999");
	});

	it("caps per-trade price precision at Hyperliquid market limits and preserves large integers", () => {
		mocks.market = { kind: "perp", markPx: "101", name: "HYPE", pairName: "HYPE-USDC", szDecimals: 2 };
		mocks.result.status = "active";
		mocks.result.data = [
			{
				coin: "HYPE",
				hash: "0xvalid",
				px: "99.999",
				side: "B",
				sz: "1.25",
				tid: 1,
				time: Date.UTC(2026, 6, 22, 12, 0, 0),
				users: ["0xbuyer", "0xseller"],
			},
			{
				coin: "HYPE",
				hash: "0xsigfig",
				px: "99.9995",
				side: "A",
				sz: "1.25",
				tid: 2,
				time: Date.UTC(2026, 6, 22, 12, 0, 1),
				users: ["0xbuyer", "0xseller"],
			},
			{
				coin: "HYPE",
				hash: "0xcap",
				px: "0.12345",
				side: "B",
				sz: "1.25",
				tid: 3,
				time: Date.UTC(2026, 6, 22, 12, 0, 2),
				users: ["0xbuyer", "0xseller"],
			},
			{
				coin: "HYPE",
				hash: "0xint",
				px: "9007199254740993",
				side: "A",
				sz: "1.25",
				tid: 4,
				time: Date.UTC(2026, 6, 22, 12, 0, 3),
				users: ["0xbuyer", "0xseller"],
			},
		];

		for (const compact of [false, true]) {
			renderPanel(compact);

			const validRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xvalid"]');
			const sigFigRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xsigfig"]');
			const capRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xcap"]');
			const intRow = container.querySelector<HTMLAnchorElement>('a[href="https://example.test/tx/0xint"]');

			expect(validRow?.children[0]?.textContent).toBe("99.999");
			expect(validRow?.children[0]?.getAttribute("title")).toBe("99.999");
			expect(validRow?.getAttribute("aria-label")).toContain("99.999");

			expect(sigFigRow?.children[0]?.textContent).toBe("100.00");
			expect(sigFigRow?.children[0]?.getAttribute("title")).toBe("100.00");
			expect(sigFigRow?.getAttribute("aria-label")).toContain("100.00");

			expect(capRow?.children[0]?.textContent).toBe("0.1235");
			expect(capRow?.children[0]?.getAttribute("title")).toBe("0.1235");
			expect(capRow?.getAttribute("aria-label")).toContain("0.1235");

			expect(intRow?.children[0]?.textContent).toBe("9,007,199,254,740,993");
			expect(intRow?.children[0]?.getAttribute("title")).toBe("9,007,199,254,740,993");
			expect(intRow?.getAttribute("aria-label")).toContain("9,007,199,254,740,993");
		}
	});

	it("does not call a stale empty snapshot an empty market", () => {
		mocks.result.status = "active";
		mocks.result.isStale = true;
		mocks.result.data = [];
		renderPanel();
		expect(container.textContent).not.toContain("No recent trades.");
	});

	function renderPanel(compact = false) {
		act(() =>
			root.render(
				<I18nProvider i18n={i18n}>
					<TradesPanel compact={compact} />
				</I18nProvider>,
			),
		);
	}
});

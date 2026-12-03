// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { act, type ComponentProps } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePositionActions } from "@/components/trade/mobile/mobile-position-actions";
import { MobilePositionCard } from "@/components/trade/mobile/mobile-position-card";
import type { Position } from "@/lib/hyperliquid";
import type { Markets } from "@/lib/hyperliquid/markets";
import { createI18nRoot } from "./harness/react";

type CardProps = ComponentProps<typeof MobilePositionCard>;

const btcMarket = {
	kind: "perp",
	name: "BTC",
	shortName: "BTC",
	pairName: "BTC-USDC",
	assetId: 0,
	szDecimals: 4,
};

function marketsWith(market: object | undefined): Markets {
	return { getMarket: () => market } as unknown as Markets;
}

const btcPosition: Position = {
	dex: "",
	coin: "BTC",
	szi: "0.5",
	entryPx: "60000",
	positionValue: "31000",
	unrealizedPnl: "1000",
	returnOnEquity: "0.1",
	liquidationPx: "50000",
	marginUsed: "3000",
	maxLeverage: 20,
	leverage: { type: "isolated", value: 10, rawUsd: "-27000" },
	cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "-12.5" },
};

function getMessageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

function activateZh(translations: Record<string, string>) {
	const messages: Messages = Object.fromEntries(
		Object.entries(translations).map(([message, translation]) => [getMessageId(message), translation]),
	);
	act(() => i18n.loadAndActivate({ locale: "zh", messages }));
}

describe("MobilePositionCard presentation", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		vi.clearAllMocks();
	});

	function renderCard(overrides: Partial<CardProps> = {}) {
		const props: CardProps = {
			position: btcPosition,
			env: "Mainnet",
			isDataStale: false,
			markets: marketsWith(btcMarket),
			markPx: "62000",
			markPriceStatus: "success",
			tpSlInfo: { tpPrice: "70000", slPrice: "55000" },
			isRowClosing: false,
			expanded: true,
			onMarketClose: vi.fn(),
			onShare: vi.fn(),
			onReverse: vi.fn(),
			reverseBlocked: false,
			onLimitClose: vi.fn(),
			onOpenTpSl: vi.fn(),
			onAdjustMargin: vi.fn(),
			onSelectMarket: vi.fn(),
			...overrides,
		};
		act(() => root.render(<MobilePositionCard {...props} />));
	}

	function buttonByText(text: string): HTMLButtonElement {
		const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
			(candidate) => candidate.textContent?.trim() === text,
		);
		if (!button) throw new Error(`Expected a ${text} button`);
		return button;
	}

	function description(element: Element | null | undefined): string | null {
		const ids = element?.getAttribute("aria-describedby");
		if (!ids) return null;
		return ids
			.split(/\s+/)
			.map((id) => document.getElementById(id)?.textContent ?? "")
			.join(" ");
	}

	function metricValue(label: string): HTMLElement {
		const labelElement = [...container.querySelectorAll<HTMLElement>("div")].find(
			(element) => element.children.length === 0 && element.textContent === label,
		);
		const value = labelElement?.nextElementSibling;
		if (!(value instanceof HTMLElement)) throw new Error(`Expected a value for ${label}`);
		return value;
	}

	function tpSlButton(): HTMLButtonElement {
		const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find((candidate) =>
			candidate.textContent?.startsWith("TP/SL"),
		);
		if (!button) throw new Error("Expected the TP/SL button");
		return button;
	}

	it("translates the whole PNL (ROE %) heading through the catalog", () => {
		activateZh({ PNL: "盈亏", "PNL (ROE %)": "盈亏（ROE %）" });
		renderCard({ expanded: false });

		const heading = [...container.querySelectorAll<HTMLElement>("div")].find(
			(element) => element.children.length === 0 && element.textContent?.startsWith("盈亏"),
		);
		expect(heading?.textContent).toBe("盈亏（ROE %）");
	});

	it("gives every card and toolbar control press feedback", () => {
		act(() =>
			root.render(
				<>
					<MobilePositionCard
						position={btcPosition}
						env="Mainnet"
						isDataStale={false}
						markets={marketsWith(btcMarket)}
						markPx="62000"
						markPriceStatus="success"
						tpSlInfo={{ tpPrice: "70000", slPrice: "55000" }}
						isRowClosing={false}
						expanded
						onMarketClose={vi.fn()}
						onShare={vi.fn()}
						onReverse={vi.fn()}
						reverseBlocked={false}
						onLimitClose={vi.fn()}
						onOpenTpSl={vi.fn()}
						onAdjustMargin={vi.fn()}
						onSelectMarket={vi.fn()}
					/>
					<MobilePositionActions
						positionKeys={["one"]}
						disclosure={{
							expandedKeys: new Set(),
							setExpanded: vi.fn(),
							expandAll: vi.fn(),
							collapseAll: vi.fn(),
						}}
						canCloseAll
						onCloseAll={vi.fn()}
						unavailableReason={null}
					/>
				</>,
			),
		);

		const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
		expect(buttons.length).toBeGreaterThanOrEqual(10);
		for (const button of buttons) {
			const name = button.getAttribute("aria-label") ?? button.textContent ?? "";
			expect(
				button.className.includes("active:opacity-60") || button.className.includes("active:bg-fill-weak"),
				name,
			).toBe(true);
		}
	});

	it("keeps the Market Close press fade off while its close is running", () => {
		renderCard({ isRowClosing: true });
		const marketClose = buttonByText("Market Close");
		expect(marketClose.getAttribute("aria-disabled")).toBe("true");
		expect(marketClose.className).toContain("aria-disabled:active:opacity-100");
		expect(marketClose.className.indexOf("aria-disabled:active:opacity-100")).toBeGreaterThan(
			marketClose.className.indexOf("active:opacity-60"),
		);
	});

	it("explains a disabled Share to assistive technology only", () => {
		renderCard({ markPriceStatus: "loading" });
		const share = container.querySelector<HTMLButtonElement>("button[data-position-pnl-share]");
		expect(share?.disabled).toBe(true);
		expect(description(share)).toBe("Share PNL is unavailable until the live mark price arrives.");

		renderCard({ markets: marketsWith(undefined) });
		const unloadedShare = container.querySelector<HTMLButtonElement>("button[data-position-pnl-share]");
		expect(unloadedShare?.disabled).toBe(true);
		expect(description(unloadedShare)).toBe("Share PNL is unavailable until this market has loaded.");

		renderCard();
		const liveShare = container.querySelector<HTMLButtonElement>("button[data-position-pnl-share]");
		expect(liveShare?.disabled).toBe(false);
		expect(liveShare?.getAttribute("aria-describedby")).toBeNull();
	});

	it("describes a Reverse blocked by a confirmed regional restriction only", () => {
		renderCard({ reverseBlocked: true, reverseBlockedReason: "Trading is not available in your region" });
		const reverse = buttonByText("Reverse");
		expect(reverse.disabled).toBe(true);
		expect(description(reverse)).toBe("Trading is not available in your region");

		renderCard({ reverseBlocked: true, reverseBlockedReason: null });
		expect(buttonByText("Reverse").disabled).toBe(true);
		expect(buttonByText("Reverse").getAttribute("aria-describedby")).toBeNull();

		renderCard();
		expect(buttonByText("Reverse").disabled).toBe(false);
		expect(buttonByText("Reverse").getAttribute("aria-describedby")).toBeNull();
	});

	it("names the TP/SL entry by what it does and describes only real prices", () => {
		renderCard();
		expect(tpSlButton().getAttribute("aria-label")).toBe("Edit TP/SL for BTC");
		expect(description(tpSlButton())).toBe("Take profit 70,000, stop loss 55,000");

		renderCard({ tpSlInfo: { slPrice: "55000" } });
		expect(tpSlButton().getAttribute("aria-label")).toBe("Edit TP/SL for BTC");
		expect(description(tpSlButton())).toBe("Stop loss 55,000");

		renderCard({ tpSlInfo: { tpPrice: "70000" } });
		expect(description(tpSlButton())).toBe("Take profit 70,000");

		renderCard({ tpSlInfo: undefined });
		expect(tpSlButton().getAttribute("aria-label")).toBe("Add TP/SL for BTC");
		expect(tpSlButton().getAttribute("aria-describedby")).toBeNull();
		expect(tpSlButton().textContent).toContain("--/--");

		renderCard({ isTpSlReady: false });
		expect(tpSlButton().getAttribute("aria-label")).toBe("TP/SL for BTC");
		expect(tpSlButton().getAttribute("aria-describedby")).toBeNull();
		expect(tpSlButton().textContent).toBe("TP/SL--");
		expect(tpSlButton().textContent).not.toContain("70,000");
		expect(tpSlButton().querySelector("svg")?.getAttribute("class")).toContain("text-fg-disabled");
		expect(tpSlButton().disabled).toBe(false);
	});

	it("shows exact protocol values for a position whose market is not loaded", () => {
		renderCard({
			markets: marketsWith(undefined),
			position: {
				...btcPosition,
				coin: "NEWCOIN",
				szi: "0.00012",
				entryPx: "0.012345",
				liquidationPx: "0.009876",
			},
			markPx: "0.0125",
			tpSlInfo: { tpPrice: "0.02345", slPrice: "0.0105" },
		});

		expect(metricValue("Entry Price").textContent).toBe("0.012345");
		expect(metricValue("Liquidation Price").textContent).toBe("0.009876");
		expect(metricValue("Mark Price").textContent).toBe("0.0125");
		expect(metricValue("Size").textContent).toBe("0.00012 NEWCOIN");
		expect(tpSlButton().textContent).toContain("0.02345");
		expect(tpSlButton().textContent).toContain("0.0105");
		expect(container.querySelector<HTMLButtonElement>("button[data-position-pnl-share]")?.disabled).toBe(true);

		renderCard({
			markets: marketsWith(undefined),
			position: { ...btcPosition, coin: "NEWCOIN", entryPx: "3866.12345678", liquidationPx: "2866.26936529" },
			markPx: "3866.1234567",
			tpSlInfo: { tpPrice: "3000.00000001", slPrice: "2500.5" },
		});

		expect(metricValue("Entry Price").textContent).toBe("3,866.12345678");
		expect(metricValue("Liquidation Price").textContent).toBe("2,866.26936529");
		expect(metricValue("Mark Price").textContent).toBe("3,866.1234567");
		expect(tpSlButton().textContent).toContain("3,000.00000001");
		expect(tpSlButton().textContent).toContain("2,500.5");
	});

	it("keeps every unsigned card number in its own left-to-right run", () => {
		renderCard({ markPx: "52000" });

		for (const label of ["Size", "Entry Price", "Mark Price", "Liquidation Price", "Position Value", "Funding"]) {
			const isolated = metricValue(label).querySelector('bdi[dir="ltr"]');
			expect(isolated?.textContent, label).toMatch(/\d/);
		}
		const liquidation = metricValue("Liquidation Price");
		expect(liquidation.textContent).toContain("Near liquidation");
		expect(liquidation.querySelector('bdi[dir="ltr"]')?.textContent).not.toContain("Near liquidation");

		const margin = metricValue("Margin");
		const marginNumber = margin.querySelector('bdi[dir="ltr"]');
		expect(marginNumber?.textContent).toMatch(/\d/);
		expect(marginNumber?.textContent).not.toContain("Isolated");
		expect(margin.textContent).toContain("Isolated");

		const tpSlValues = [...tpSlButton().querySelectorAll('bdi[dir="ltr"]')].map((element) => element.textContent);
		expect(tpSlValues).toEqual(["70,000", "55,000"]);
	});

	it("gives the footer actions a 44px hit area whatever the label width", () => {
		renderCard();
		for (const label of ["Limit Close", "Market Close", "Reverse"]) {
			const className = buttonByText(label).className.split(/\s+/);
			expect(className, label).toContain("relative");
			expect(className, label).toContain("after:min-w-11");
			expect(className, label).toContain("after:h-11");
		}
	});
});

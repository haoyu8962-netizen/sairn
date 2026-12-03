// @vitest-environment jsdom

import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PositionCloseDialogShell } from "@/components/trade/positions/position-close-dialog-shell";
import { PositionRow } from "@/components/trade/positions/position-row";
import type { Position } from "@/lib/hyperliquid";
import type { Markets } from "@/lib/hyperliquid/markets";
import { stubReducedMotion } from "./harness/media-query";
import { createI18nRoot } from "./harness/react";

vi.mock("@/components/trade/components/asset-badge", () => ({
	AssetBadge: ({ coin }: { coin: string }) => <span data-coin={coin} />,
}));

const position: Position = {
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
	leverage: { type: "cross", value: 10 },
	cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "-12.5" },
};

const markets = {
	getMarket: () => ({ kind: "perp", name: "BTC", shortName: "BTC", pairName: "BTC-USDC", assetId: 0, szDecimals: 5 }),
} as unknown as Markets;

const MARKET_CLOSE = "Market Close BTC-USDC";

interface HarnessProps {
	isMobile: boolean;
	onMarketClose: () => void;
}

function Harness({ isMobile, onMarketClose }: HarnessProps) {
	const [open, setOpen] = useState(false);
	const [closing, setClosing] = useState(false);
	return (
		<>
			<table>
				<tbody>
					<PositionRow
						position={position}
						env="Mainnet"
						isDataStale={false}
						markets={markets}
						markPx="62000"
						markPriceStatus="success"
						tpSlInfo={undefined}
						isRowClosing={closing}
						isEven={false}
						pnlMode="roe"
						onMarketClose={() => {
							onMarketClose();
							setOpen(true);
						}}
						onShare={vi.fn()}
						onLimitClose={vi.fn()}
						onReverse={vi.fn()}
						reverseBlocked={false}
						onOpenTpSl={vi.fn()}
						onAdjustMargin={vi.fn()}
						onSelectMarket={vi.fn()}
					/>
				</tbody>
			</table>
			<PositionCloseDialogShell
				open={open}
				onOpenChange={(next) => {
					if (!next) setOpen(false);
				}}
				isMobile={isMobile}
				dismissible
				closeLabel="Close"
			>
				<button
					type="button"
					data-testid="confirm"
					onClick={() => {
						setOpen(false);
						setClosing(true);
					}}
				>
					Confirm
				</button>
			</PositionCloseDialogShell>
		</>
	);
}

async function settle(ms: number) {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, ms));
	});
}

describe("desktop position row focus during a market close", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		stubReducedMotion();
		if (typeof Element.prototype.getAnimations !== "function") {
			Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] });
		}
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.unstubAllGlobals();
	});

	function marketButton(): HTMLButtonElement {
		const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${MARKET_CLOSE}"]`);
		if (!button) throw new Error("Missing Market Close button");
		return button;
	}

	it.each([
		["modal", false],
		["drawer", true],
	])("returns focus to the row's Market button after the %s confirms", async (_presentation, isMobile) => {
		const onMarketClose = vi.fn();
		await act(async () => root.render(<Harness isMobile={isMobile} onMarketClose={onMarketClose} />));
		const market = marketButton();
		market.focus();
		await act(async () => market.click());
		await settle(300);
		const confirm = document.querySelector<HTMLButtonElement>('[data-testid="confirm"]');
		if (!confirm) throw new Error("The close dialog did not open");
		confirm.focus();
		await act(async () => confirm.click());
		await settle(600);

		expect(document.querySelector('[data-testid="confirm"]')).toBeNull();
		expect(document.activeElement).toBe(market);
		expect(market.getAttribute("aria-disabled")).toBe("true");
		expect(market.getAttribute("aria-busy")).toBe("true");
		expect(onMarketClose).toHaveBeenCalledTimes(1);
	});

	it("keeps every inline action focusable but inert while the row is closing", async () => {
		const onMarketClose = vi.fn();
		const onLimitClose = vi.fn();
		const onReverse = vi.fn();
		await act(async () =>
			root.render(
				<table>
					<tbody>
						<PositionRow
							position={position}
							env="Mainnet"
							isDataStale={false}
							markets={markets}
							markPx="62000"
							markPriceStatus="success"
							tpSlInfo={undefined}
							isRowClosing
							isEven={false}
							pnlMode="roe"
							onMarketClose={onMarketClose}
							onShare={vi.fn()}
							onLimitClose={onLimitClose}
							onReverse={onReverse}
							reverseBlocked={false}
							onOpenTpSl={vi.fn()}
							onAdjustMargin={vi.fn()}
							onSelectMarket={vi.fn()}
						/>
					</tbody>
				</table>,
			),
		);

		for (const label of ["Limit Close BTC-USDC", MARKET_CLOSE, "Reverse BTC-USDC position"]) {
			const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
			if (!button) throw new Error(`Missing ${label}`);
			expect(button.disabled, label).toBe(false);
			expect(button.getAttribute("aria-disabled"), label).toBe("true");
			button.focus();
			expect(document.activeElement, label).toBe(button);
			await act(async () => button.click());
		}
		expect(marketButton().getAttribute("aria-busy")).toBe("true");
		expect(onMarketClose).not.toHaveBeenCalled();
		expect(onLimitClose).not.toHaveBeenCalled();
		expect(onReverse).not.toHaveBeenCalled();
	});
});

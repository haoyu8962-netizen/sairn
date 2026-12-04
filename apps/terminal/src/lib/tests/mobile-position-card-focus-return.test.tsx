// @vitest-environment jsdom

import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePositionCard } from "@/components/trade/mobile/mobile-position-card";
import { PositionCloseDialogShell } from "@/components/trade/positions/position-close-dialog-shell";
import type { Position } from "@/lib/hyperliquid";
import type { Markets } from "@/lib/hyperliquid/markets";
import { createI18nRoot } from "./harness/react";

// Input path: script-dispatched focus() and click() in jsdom. It shows where Base UI sends focus when
// the dialog closes; it does not stand in for a physical keyboard or a screen reader.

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
	cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
};

const markets = {
	getMarket: () => ({ kind: "perp", name: "BTC", shortName: "BTC", pairName: "BTC-USDC", assetId: 0, szDecimals: 4 }),
} as unknown as Markets;

function Harness({ isMobile, onMarketClose }: { isMobile: boolean; onMarketClose: () => void }) {
	const [open, setOpen] = useState(false);
	const [closing, setClosing] = useState(false);
	return (
		<div>
			<MobilePositionCard
				position={position}
				env="Mainnet"
				isDataStale={false}
				markets={markets}
				markPx="62000"
				markPriceStatus="success"
				tpSlInfo={undefined}
				isRowClosing={closing}
				expanded
				onMarketClose={() => {
					onMarketClose();
					setOpen(true);
				}}
				onShare={vi.fn()}
				onReverse={vi.fn()}
				reverseBlocked={false}
				onLimitClose={vi.fn()}
				onOpenTpSl={vi.fn()}
				onAdjustMargin={vi.fn()}
				onSelectMarket={vi.fn()}
			/>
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
		</div>
	);
}

async function flush() {
	for (let index = 0; index < 20; index += 1) {
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
	}
}

describe("MobilePositionCard Market Close focus return", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeAll(() => {
		if (!window.matchMedia) {
			window.matchMedia = ((query: string) => ({
				matches: false,
				media: query,
				onchange: null,
				addEventListener() {},
				removeEventListener() {},
				addListener() {},
				removeListener() {},
				dispatchEvent: () => false,
			})) as unknown as typeof window.matchMedia;
		}
	});

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it.each([
		["centred modal", false],
		["phone sheet", true],
	])("returns focus to Market Close after confirming in the %s", async (_name, isMobile) => {
		const onMarketClose = vi.fn();
		act(() => root.render(<Harness isMobile={isMobile} onMarketClose={onMarketClose} />));
		const marketClose = container.querySelector<HTMLButtonElement>('button[aria-label="Market Close BTC"]');
		if (!marketClose) throw new Error("Expected the Market Close button");

		marketClose.focus();
		act(() => marketClose.click());
		await flush();
		const confirm = document.querySelector<HTMLButtonElement>('[data-testid="confirm"]');
		if (!confirm) throw new Error("Expected the dialog to open");
		confirm.focus();
		act(() => confirm.click());
		await flush();

		expect(document.querySelector('[data-testid="confirm"]')).toBeNull();
		expect(document.activeElement).toBe(marketClose);
		expect(marketClose.getAttribute("aria-disabled")).toBe("true");
		act(() => marketClose.click());
		expect(onMarketClose).toHaveBeenCalledOnce();
	});
});

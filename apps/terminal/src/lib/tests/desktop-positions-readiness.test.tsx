// @vitest-environment jsdom

import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PositionPnlMode } from "@/components/trade/positions/position-row";
import { PositionsTab } from "@/components/trade/positions/positions-tab";
import { createI18nRoot } from "./harness/react";

const state = vi.hoisted(() => ({
	connected: true,
	status: "active",
	isStale: false,
	data: undefined as { user: string; clearinghouseStates: unknown[] } | undefined,
	address: "0x1111111111111111111111111111111111111111",
	isResolving: false,
	rowProps: null as Record<string, unknown> | null,
	sharedPosition: "unset" as unknown,
}));

vi.mock("../../../../../packages/hl-react/src/provider", () => ({
	useHyperliquid: () => ({
		clientKey: state.connected ? "0x1111111111111111111111111111111111111111" : "disconnected",
	}),
}));
vi.mock("../../../../../packages/hl-react/src/hooks/useSubscription", () => ({
	useSubscription: (method: string) => (method === "allDexsClearinghouseState" ? { ...state } : { data: undefined }),
}));
vi.mock("@/lib/hyperliquid", async () => {
	const { useUserPositions } = await import("../../../../../packages/hl-react/src/account/use-user-positions");
	return {
		useHyperliquid: () => ({ clientKey: "0x1111111111111111111111111111111111111111", env: "Mainnet" }),
		useMarkets: () => ({ getMarket: () => undefined, getAssetId: () => undefined, isLoading: false, error: null }),
		useMarketsInfo: () => ({ getMarketInfo: () => undefined }),
		useUserPositions,
		useSubscription: () => ({ data: undefined }),
	};
});
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isConnected: state.connected, address: state.address, isResolving: state.isResolving }),
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/hooks/use-geo-restriction", () => ({ useGeoRestriction: () => ({ actionsBlocked: false }) }));
vi.mock("@/hooks/trade/use-position-market-close-action", () => ({
	usePositionMarketCloseAction: () => ({ open: vi.fn() }),
}));
vi.mock("@/stores/use-order-entry-store", () => ({ useOrderEntryActions: () => ({ setSide: vi.fn() }) }));
vi.mock("@/components/trade/positions/position-row", () => ({
	PositionRow: (props: Record<string, unknown>) => {
		state.rowProps = props;
		return null;
	},
}));
vi.mock("@/components/trade/positions/position-pnl-share-modal", () => ({
	PositionPnlShareModal: ({ position }: { position: unknown }) => {
		state.sharedPosition = position;
		return null;
	},
}));

const PNL_DEFINITION = "Unrealized PnL is estimated using the mark price. Click to switch the percentage display.";

function ControlledPositionsTab() {
	const [pnlMode, setPnlMode] = useState<PositionPnlMode>("roe");
	return (
		<PositionsTab
			directionFilter="all"
			marketFilter={{ type: "all" }}
			currentMarket={null}
			pnlMode={pnlMode}
			onPnlModeChange={setPnlMode}
		/>
	);
}

describe("desktop positions snapshot presentation", () => {
	let container: HTMLDivElement;
	let root: Root;
	beforeEach(() => {
		Object.assign(state, {
			connected: true,
			status: "active",
			isStale: false,
			data: undefined,
			address: "0x1111111111111111111111111111111111111111",
			isResolving: false,
			rowProps: null,
			sharedPosition: "unset",
		});
		vi.stubGlobal(
			"matchMedia",
			vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
		);
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});
	function render() {
		act(() =>
			root.render(
				<PositionsTab
					directionFilter="all"
					marketFilter={{ type: "all" }}
					currentMarket={null}
					pnlMode="roe"
					onPnlModeChange={vi.fn()}
				/>,
			),
		);
	}
	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});
	it("keeps a subscription failure quiet and recovers through loading to a confirmed empty snapshot", () => {
		render();
		expect(container.querySelector('[data-slot="passive-data-placeholder"][aria-busy="true"]')).not.toBeNull();
		expect(container.textContent).not.toContain("No active positions.");
		state.status = "error";
		render();
		expect(container.textContent).not.toContain("Failed to load positions.");
		expect(container.querySelector('[data-slot="passive-data-placeholder"][aria-busy="false"]')).not.toBeNull();
		expect(container.textContent).not.toContain("Loading positions...");
		expect(container.textContent).not.toContain("No active positions.");
		state.status = "active";
		render();
		expect(container.querySelector('[data-slot="passive-data-placeholder"][aria-busy="true"]')).not.toBeNull();
		state.data = { user: "0x1111111111111111111111111111111111111111", clearinghouseStates: [] };
		render();
		expect(container.textContent).toContain("No active positions.");
		expect(container.textContent).not.toContain("Loading positions...");
	});
	it("does not show a previous subscription error after disconnecting", () => {
		state.status = "error";
		state.connected = false;
		render();
		expect(container.textContent).toContain("Connect your wallet to view positions.");
		expect(container.textContent).not.toContain("Failed to load positions.");
	});
	it("does not turn a stale empty snapshot into a confirmed empty account", () => {
		state.data = { user: "0x1111111111111111111111111111111111111111", clearinghouseStates: [] };
		state.isStale = true;
		render();
		expect(container.querySelector('[data-slot="passive-data-placeholder"]')).not.toBeNull();
		expect(container.textContent).not.toContain("No active positions.");
		state.isStale = false;
		render();
		expect(container.textContent).toContain("No active positions.");
	});

	it("names the PNL column toggle by its visible heading and describes the switch", () => {
		state.data = {
			user: "0x1111111111111111111111111111111111111111",
			clearinghouseStates: [
				[
					"",
					{
						assetPositions: [
							{
								type: "oneWay",
								position: {
									coin: "BTC",
									szi: "1",
									entryPx: "100",
									positionValue: "100",
									unrealizedPnl: "0",
									returnOnEquity: "0",
									liquidationPx: "50",
									marginUsed: "10",
									maxLeverage: 10,
									leverage: { type: "cross", value: 10 },
									cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
								},
							},
						],
					},
				],
			],
		};
		act(() => root.render(<ControlledPositionsTab />));
		const toggle = [...container.querySelectorAll<HTMLButtonElement>("thead th button")].find((button) =>
			button.textContent?.startsWith("PNL"),
		);
		if (!toggle) throw new Error("Expected the PNL column toggle");
		const description = () =>
			(toggle.getAttribute("aria-describedby") ?? "")
				.split(/\s+/)
				.map((id) => document.getElementById(id)?.textContent ?? "")
				.join(" ");
		expect(toggle.getAttribute("aria-label")).toBeNull();
		expect(toggle.textContent).toContain("PNL (ROE %)");
		expect(description()).toBe(`${PNL_DEFINITION} Show price change percentage`);
		expect(toggle.closest("th")?.querySelector("[hidden]")?.textContent).toBe("Show price change percentage");

		act(() => toggle.click());
		expect(toggle.getAttribute("aria-label")).toBeNull();
		expect(toggle.textContent).toContain("PNL (Price Change %)");
		expect(description()).toBe(`${PNL_DEFINITION} Show ROE percentage`);
	});

	it("does not reopen a PnL share card after switching to another account and back", async () => {
		state.data = {
			user: "0x1111111111111111111111111111111111111111",
			clearinghouseStates: [
				[
					"",
					{
						assetPositions: [
							{
								type: "oneWay",
								position: {
									coin: "BTC",
									szi: "1",
									entryPx: "100",
									positionValue: "100",
									unrealizedPnl: "0",
									returnOnEquity: "0",
									liquidationPx: "50",
									marginUsed: "10",
									maxLeverage: 10,
									leverage: { type: "cross", value: 10 },
									cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
								},
							},
						],
					},
				],
			],
		};
		render();
		const share = { coin: "BTC" };
		act(() => (state.rowProps?.onShare as (data: unknown) => void)(share));
		await vi.waitFor(async () => {
			await act(async () => {});
			expect(state.sharedPosition).toBe(share);
		});

		state.isResolving = true;
		render();
		expect(state.sharedPosition).toBe(share);

		state.isResolving = false;
		state.address = "0x2222222222222222222222222222222222222222";
		render();
		expect(state.sharedPosition).toBeNull();

		state.address = "0x1111111111111111111111111111111111111111";
		render();
		expect(state.sharedPosition).toBeNull();
	});
});

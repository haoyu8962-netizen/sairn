/** @vitest-environment jsdom */

import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePositionsTab } from "@/components/trade/mobile/mobile-positions-tab";
import { useMobilePositionsDisclosureStates } from "@/components/trade/mobile/use-mobile-disclosure-set";
import { useMobilePositionFilterState } from "@/components/trade/mobile/use-mobile-position-filters";
import { TOUCH_PRESS_FADE_CLASS } from "@/components/ui/touch-press";
import type { PositionSort } from "@/domain/trade/position-toolbar";
import type { Position } from "@/lib/hyperliquid";
import { createI18nRoot } from "./harness/react";

const mocks = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111",
	isConnected: true,
	positions: [] as Position[],
	positionsLoading: false,
	positionsError: false,
	positionsStale: false,
	closeAll: { canOpen: true, open: vi.fn(), unavailableReason: null as string | null },
	closeAllHookArgs: [] as unknown[][],
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: mocks.isConnected ? mocks.address : null,
		isConnected: mocks.isConnected,
		hasWalletAccess: true,
		sessionMode: "wallet",
	}),
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/components/trade/mobile/use-mobile-terminal-tab", () => ({
	useMobileTerminalTab: () => ({ activeTab: "account", setActiveTab: vi.fn() }),
}));
vi.mock("@/stores/use-order-entry-store", () => ({ useOrderEntryActions: () => ({ setSide: vi.fn() }) }));
vi.mock("@/stores/use-position-dialog-store", () => ({
	usePositionDialogActions: () => ({
		openIsolatedMargin: vi.fn(),
		openLimitClose: vi.fn(),
		openReverse: vi.fn(),
		openTpSl: vi.fn(),
	}),
}));
vi.mock("@/hooks/trade/use-position-close-all-action", () => ({
	usePositionCloseAllAction: (...args: unknown[]) => {
		mocks.closeAllHookArgs.push(args);
		return mocks.closeAll;
	},
}));
vi.mock("@/hooks/trade/use-position-market-close-action", () => ({
	usePositionMarketCloseAction: () => ({ open: vi.fn(), pendingAssetId: null }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ actionsBlocked: false, tradeRestricted: false, isError: false }),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: mocks.address, env: "Mainnet" as const }),
	useMarkets: () => ({
		getAssetId: () => 0,
		getMarket: (coin: string) => ({
			kind: "perp" as const,
			name: coin,
			shortName: coin,
			pairName: `${coin}-USDC`,
			assetId: 0,
			szDecimals: 4,
		}),
	}),
	useMarketsInfo: () => ({ getMarketInfo: () => ({ markPx: "100", markPriceStatus: "success" as const }) }),
	useSubscription: () => ({ data: { orders: [] }, status: "active", isStale: false }),
	useUserPositions: () => ({
		positions: mocks.positions,
		isLoading: mocks.positionsLoading,
		hasError: mocks.positionsError,
		isStale: mocks.positionsStale,
	}),
}));
vi.mock("@/components/trade/positions/position-pnl-share-modal", () => ({ PositionPnlShareModal: () => null }));

function position(coin: string, values: Partial<Position>): Position {
	return {
		dex: "",
		coin,
		szi: "1",
		entryPx: "100",
		positionValue: "100",
		unrealizedPnl: "0",
		returnOnEquity: "0",
		liquidationPx: "50",
		marginUsed: "10",
		maxLeverage: 20,
		leverage: { type: "cross", value: 10 },
		cumFunding: { allTime: "0", sinceChange: "0", sinceOpen: "0" },
		...values,
	};
}

const POSITIONS = [
	position("eth", { unrealizedPnl: "-5", returnOnEquity: "0.4", positionValue: "900" }),
	position("BTC", { unrealizedPnl: "120.5", returnOnEquity: "-0.1", positionValue: "300", szi: "-1" }),
	position("SOL", { unrealizedPnl: "7", returnOnEquity: "1.5", positionValue: "50" }),
];

const IDENTITY = "Mainnet:0x1111111111111111111111111111111111111111";

let setSort: ((sort: PositionSort) => void) | null = null;
let setDirection: ((direction: "all" | "long" | "short") => void) | null = null;
let setMargin: ((margin: "all" | "cross" | "isolated") => void) | null = null;

function Harness({ identity = IDENTITY }: { identity?: string }) {
	const states = useMobilePositionsDisclosureStates(identity);
	setSort = states.positionFilters.setSort;
	setDirection = states.positionFilters.setDirection;
	setMargin = states.positionFilters.setMargin;
	return <MobilePositionsTab disclosureState={states.positions} filterState={states.positionFilters} />;
}

function FilterStateHarness({
	identity,
	onRender,
}: {
	identity: string | null;
	onRender: (sort: PositionSort) => void;
}) {
	const state = useMobilePositionFilterState(identity);
	onRender(state.sort);
	setSort = state.setSort;
	return null;
}

describe("phone positions sort", () => {
	let container: HTMLDivElement;
	let root: Root;

	function cardOrder() {
		return [...container.querySelectorAll<HTMLButtonElement>("[data-account-card] button[aria-expanded]")].map(
			(button) => button.getAttribute("aria-label")?.replace(/^(Expand|Collapse) | position details$/g, ""),
		);
	}

	function sortTrigger() {
		return container.querySelector<HTMLButtonElement>('button[aria-label^="Sort positions:"]');
	}

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		mocks.isConnected = true;
		mocks.positions = POSITIONS;
		mocks.positionsLoading = false;
		mocks.positionsError = false;
		mocks.positionsStale = false;
		mocks.closeAll = { canOpen: true, open: vi.fn(), unavailableReason: null };
		mocks.closeAllHookArgs = [];
		setSort = null;
		setDirection = null;
		setMargin = null;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("puts an icon-only sort entry first in the filter strip, named after the current order", () => {
		act(() => root.render(<Harness />));
		const scroll = container.querySelector('[data-testid="mobile-position-filters-scroll"]');
		const controls = [...(scroll?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
		expect(controls[0]).toBe(sortTrigger());
		expect(controls[1]?.getAttribute("aria-label")).toMatch(/^Filter positions by direction:/);
		const trigger = sortTrigger();
		expect(trigger?.getAttribute("aria-label")).toBe("Sort positions: Default");
		expect(trigger?.textContent).toBe("");
		expect(trigger?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
		expect(trigger?.disabled).toBe(false);
		for (const marker of ["!h-[27px]", "after:h-11", "after:w-11", "after:left-1/2", "after:-translate-x-1/2"]) {
			expect(trigger?.className).toContain(marker);
		}
		expect(trigger?.className.split(" ")).not.toContain("after:w-full");
		const tokens = trigger?.className.split(" ") ?? [];
		expect(tokens).not.toContain("bg-fill-press");
		expect(tokens).not.toContain("text-market-close-fg");
		expect(tokens).toEqual(expect.arrayContaining(["border-transparent", "bg-fill-weak"]));
		expect(trigger?.className).toContain(TOUCH_PRESS_FADE_CLASS);
		expect(scroll?.className.split(" ")).toEqual(expect.arrayContaining(["-ms-2", "ps-2"]));
	});

	it("names each order in full, marks a non-default order visibly and keeps the source order for Default", () => {
		act(() => root.render(<Harness />));
		expect(cardOrder()).toEqual(["eth", "BTC", "SOL"]);
		const cases: [PositionSort, string, string[]][] = [
			[{ key: "pnl", direction: "desc" }, "Sort positions: PNL, high to low", ["BTC", "SOL", "eth"]],
			[{ key: "pnl", direction: "asc" }, "Sort positions: PNL, low to high", ["eth", "SOL", "BTC"]],
			[{ key: "roe", direction: "desc" }, "Sort positions: ROE, high to low", ["SOL", "eth", "BTC"]],
			[{ key: "roe", direction: "asc" }, "Sort positions: ROE, low to high", ["BTC", "eth", "SOL"]],
			[
				{ key: "positionValue", direction: "desc" },
				"Sort positions: Position value, high to low",
				["eth", "BTC", "SOL"],
			],
			[
				{ key: "positionValue", direction: "asc" },
				"Sort positions: Position value, low to high",
				["SOL", "BTC", "eth"],
			],
			[{ key: "market", direction: "asc" }, "Sort positions: Market, A to Z", ["BTC", "eth", "SOL"]],
			[{ key: "market", direction: "desc" }, "Sort positions: Market, Z to A", ["SOL", "eth", "BTC"]],
		];
		for (const [sort, name, order] of cases) {
			act(() => setSort?.(sort));
			expect(sortTrigger()?.getAttribute("aria-label")).toBe(name);
			expect(sortTrigger()?.className.split(" ")).toContain("bg-fill-press");
			expect(sortTrigger()?.className.split(" ")).not.toContain("bg-fill-weak");
			expect(sortTrigger()?.className.split(" ")).toContain("text-market-close-fg");
			expect(cardOrder(), name).toEqual(order);
		}
		act(() => setSort?.({ key: "default", direction: "desc" }));
		expect(sortTrigger()?.getAttribute("aria-label")).toBe("Sort positions: Default");
		expect(cardOrder()).toEqual(["eth", "BTC", "SOL"]);
	});

	it("offers the sort items and the order items from the menu, disabling the order for Default", async () => {
		act(() => root.render(<Harness />));
		function openMenu() {
			const trigger = sortTrigger();
			act(() => {
				trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
				trigger?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
				trigger?.click();
			});
		}
		function items() {
			return [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].map((item) => ({
				label: item.textContent?.trim(),
				checked: item.getAttribute("aria-checked"),
				disabled: item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true",
			}));
		}
		openMenu();
		await act(async () => {});
		expect(items()).toEqual([
			{ label: "Default", checked: "true", disabled: false },
			{ label: "PNL", checked: "false", disabled: false },
			{ label: "ROE", checked: "false", disabled: false },
			{ label: "Position value", checked: "false", disabled: false },
			{ label: "Market", checked: "false", disabled: false },
			{ label: "High to low", checked: "false", disabled: true },
			{ label: "Low to high", checked: "false", disabled: true },
		]);
		const market = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
			(item) => item.textContent?.trim() === "Market",
		);
		act(() => market?.click());
		await act(async () => {});
		expect(sortTrigger()?.getAttribute("aria-label")).toBe("Sort positions: Market, A to Z");
		expect(cardOrder()).toEqual(["BTC", "eth", "SOL"]);
		openMenu();
		await act(async () => {});
		expect(items().slice(5)).toEqual([
			{ label: "A to Z", checked: "true", disabled: false },
			{ label: "Z to A", checked: "false", disabled: false },
		]);
		const zToA = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
			(item) => item.textContent?.trim() === "Z to A",
		);
		act(() => zToA?.click());
		await act(async () => {});
		expect(sortTrigger()?.getAttribute("aria-label")).toBe("Sort positions: Market, Z to A");
		expect(cardOrder()).toEqual(["SOL", "eth", "BTC"]);
		openMenu();
		await act(async () => {});
		const pnl = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
			(item) => item.textContent?.trim() === "PNL",
		);
		act(() => pnl?.click());
		await act(async () => {});
		expect(sortTrigger()?.getAttribute("aria-label")).toBe("Sort positions: PNL, high to low");
	});

	it("keeps expansion with the position and the filter result when the order changes", () => {
		act(() => root.render(<Harness />));
		act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Expand BTC position details"]')?.click());
		act(() => setSort?.({ key: "pnl", direction: "asc" }));
		expect(cardOrder()).toEqual(["eth", "SOL", "BTC"]);
		expect(
			container.querySelector('button[aria-label="Collapse BTC position details"]')?.getAttribute("aria-expanded"),
		).toBe("true");
		expect(container.querySelectorAll('[data-account-card] button[aria-expanded="true"]')).toHaveLength(1);

		act(() => setDirection?.("long"));
		expect(cardOrder()).toEqual(["eth", "SOL"]);
		act(() => setDirection?.("all"));
		expect(cardOrder()).toEqual(["eth", "SOL", "BTC"]);
		expect(container.querySelector('button[aria-label="Collapse BTC position details"]')).not.toBeNull();
	});

	it("opens Close all with the same arguments and availability whatever the order or filter", () => {
		act(() => root.render(<Harness />));
		act(() => setSort?.({ key: "market", direction: "desc" }));
		act(() => setMargin?.("isolated"));
		const closeAll = container.querySelector<HTMLButtonElement>('[data-testid="mobile-close-all-positions"]');
		expect(cardOrder()).toEqual([]);
		expect(container.textContent).toContain("No positions match the selected filters.");
		expect(closeAll?.disabled).toBe(false);
		act(() => closeAll?.click());
		expect(mocks.closeAll.open).toHaveBeenCalledTimes(1);
		expect(mocks.closeAll.open.mock.calls[0].some((arg: unknown) => Array.isArray(arg))).toBe(false);
		expect(mocks.closeAllHookArgs.length).toBeGreaterThan(0);
		expect(mocks.closeAllHookArgs.every((args) => args.length === 0)).toBe(true);
		act(() => setMargin?.("all"));

		mocks.closeAll = { canOpen: false, open: vi.fn(), unavailableReason: "No positions to close." };
		act(() => setSort?.({ key: "pnl", direction: "desc" }));
		const disabled = container.querySelector<HTMLButtonElement>('[data-testid="mobile-close-all-positions"]');
		expect(disabled?.disabled).toBe(true);
		const describedBy = disabled?.getAttribute("aria-describedby");
		expect(describedBy ? document.getElementById(describedBy)?.textContent : null).toBe("No positions to close.");
	});

	it("disables the sort entry with the other filters while disconnected, pending, failed or stale", () => {
		const states: [string, Partial<typeof mocks>][] = [
			["disconnected", { isConnected: false }],
			["loading", { positionsLoading: true }],
			["error", { positionsError: true }],
			["stale", { positionsStale: true }],
		];
		for (const [label, state] of states) {
			Object.assign(
				mocks,
				{ isConnected: true, positionsLoading: false, positionsError: false, positionsStale: false },
				state,
			);
			act(() => root.render(<Harness key={label} />));
			expect(sortTrigger()?.disabled, label).toBe(true);
			expect(
				container.querySelector<HTMLButtonElement>('[data-testid="toggle-position-details"]')?.disabled,
				label,
			).toBe(true);
		}
	});

	it("turns the expand toggle into an icon button with a static accessible name", () => {
		act(() => root.render(<Harness />));
		const toggle = () => container.querySelector<HTMLButtonElement>('[data-testid="toggle-position-details"]');
		expect(toggle()?.getAttribute("aria-label")).toBe("Expand all");
		expect(toggle()?.textContent).toBe("");
		expect(toggle()?.hasAttribute("aria-pressed")).toBe(false);
		expect(toggle()?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
		for (const marker of ["after:size-11", "active:opacity-60", "cursor-pointer"])
			expect(toggle()?.className).toContain(marker);
		act(() => toggle()?.click());
		expect(toggle()?.getAttribute("aria-label")).toBe("Collapse all");
		expect(container.querySelectorAll('[data-account-card] button[aria-expanded="true"]')).toHaveLength(3);

		const actions = container.querySelector<HTMLElement>('[data-testid="mobile-position-actions"]');
		expect(actions?.className).toContain("gap-3");
		const closeAll = container.querySelector<HTMLButtonElement>('[data-testid="mobile-close-all-positions"]');
		expect(closeAll?.textContent).toBe("Close all");
		for (const marker of [
			"h-[27px]",
			"font-semibold",
			"text-market-close-danger",
			"after:h-11",
			"after:w-full",
			"active:opacity-60",
		]) {
			expect(closeAll?.className).toContain(marker);
		}
		expect(closeAll?.className).not.toMatch(/(?:^|\s|:)border(?:-|\s|$)/);
		expect([...(actions?.children ?? [])].at(-1)).toBe(closeAll);
	});

	it("resets the order to Default before children render when the identity changes", () => {
		const seen: string[] = [];
		const record = (sort: PositionSort) => seen.push(`${sort.key}:${sort.direction}`);
		act(() => root.render(<FilterStateHarness identity="Mainnet:0xaaa" onRender={record} />));
		act(() => setSort?.({ key: "roe", direction: "asc" }));
		expect(seen.at(-1)).toBe("roe:asc");
		seen.length = 0;
		act(() => root.render(<FilterStateHarness identity="Testnet:0xaaa" onRender={record} />));
		expect(seen[0]).toBe("default:desc");
		expect(seen.every((entry) => entry === "default:desc")).toBe(true);
		act(() => setSort?.({ key: "market", direction: "asc" }));
		seen.length = 0;
		act(() => root.render(<FilterStateHarness identity={null} onRender={record} />));
		expect(seen[0]).toBe("default:desc");
	});
});

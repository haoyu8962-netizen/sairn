// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketRow, MarketScope } from "@/components/trade/chart/token-selector-categories";
import { useTokenSelector } from "@/components/trade/chart/use-token-selector";

/**
 * A-R15 (2026-12-07 audit): the market selector's subcategory row was reported to appear late and push
 * the column header down. Whether the row is shown is decided by the scope alone; the catalog that
 * arrives later only fills in its chips. This pins that for every scope, from an empty loading catalog
 * to a loaded one.
 */

const testState = vi.hoisted(() => ({
	markets: [] as MarketRow[],
	loading: true,
}));

vi.mock("@sairn/hl-react", () => ({
	useInfo: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({ all: testState.markets }),
	useMarketsInfo: () => {
		const builderMarkets = testState.markets.filter((market) => market.kind === "builderPerp");
		return {
			markets: testState.markets,
			perpMarkets: testState.markets.filter((market) => market.kind === "perp"),
			spotMarkets: testState.markets.filter((market) => market.kind === "spot"),
			builderPerpMarkets: testState.loading ? {} : { all: builderMarkets, xyz: builderMarkets, flx: builderMarkets },
			isLoading: testState.loading,
			error: null,
			catalogState: undefined,
			retryMarketCatalog: vi.fn(),
			getMarketInfo: vi.fn(),
		};
	},
}));

vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({ scope: "all", dex: undefined }),
}));

vi.mock("@/stores/use-market-store", () => ({
	useFavoriteMarkets: () => [],
	useMarketActions: () => ({ toggleFavoriteMarket: vi.fn() }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SCOPES: MarketScope[] = [
	"favorites",
	"all",
	"perp",
	"spot",
	"crypto",
	"traditional",
	"hip3",
	"popular",
	"prelaunch",
];
const SCOPES_WITH_SUBCATEGORIES = new Set<MarketScope>(["spot", "crypto", "traditional", "hip3"]);

function loadedMarkets(): MarketRow[] {
	const spot = (name: string, quote: string) =>
		({
			name,
			kind: "spot",
			shortName: name,
			pairName: `${name}/${quote}`,
			tokensInfo: [
				{ name, displayName: name, szDecimals: 2 },
				{ name: quote, displayName: quote, szDecimals: 6 },
			],
		}) as unknown as MarketRow;
	return [
		{ name: "BTC", kind: "perp", shortName: "BTC", pairName: "BTC-USDC", szDecimals: 5 } as unknown as MarketRow,
		spot("@1", "USDC"),
		spot("@2", "USDH"),
		{
			name: "xyz:TSLA",
			kind: "builderPerp",
			dex: "xyz",
			shortName: "TSLA",
			pairName: "TSLA-USDC",
		} as unknown as MarketRow,
	];
}

let latest: ReturnType<typeof useTokenSelector> | null = null;

function Harness() {
	latest = useTokenSelector({ value: "", onValueChange: vi.fn(), open: true, onOpenChange: vi.fn() });
	return null;
}

describe("market selector subcategory row", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		latest = null;
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function render() {
		act(() => {
			root.render(
				<I18nProvider i18n={i18n}>
					<Harness />
				</I18nProvider>,
			);
		});
	}

	for (const scope of SCOPES) {
		it(`decides whether ${scope} shows the row before the catalog arrives, and keeps that decision after`, () => {
			testState.markets = [];
			testState.loading = true;
			render();
			act(() => latest?.handleScopeSelect(scope));
			expect(latest?.scope).toBe(scope);
			const whileLoading = latest?.subcategories.length ?? -1;

			testState.markets = loadedMarkets();
			testState.loading = false;
			render();
			const loaded = latest?.subcategories.length ?? -1;

			expect(whileLoading > 0).toBe(SCOPES_WITH_SUBCATEGORIES.has(scope));
			expect(loaded > 0).toBe(SCOPES_WITH_SUBCATEGORIES.has(scope));
		});
	}

	it("only adds chips to a row that is already shown when spot quotes and builder dexes arrive", () => {
		testState.markets = [];
		testState.loading = true;
		render();
		act(() => latest?.handleScopeSelect("spot"));
		expect(latest?.subcategories.map(({ value }) => value)).toEqual(["all"]);
		act(() => latest?.handleScopeSelect("hip3"));
		expect(latest?.subcategories.map(({ value }) => value)).toEqual(["all"]);

		testState.markets = loadedMarkets();
		testState.loading = false;
		render();
		expect(latest?.subcategories.map(({ value }) => value)).toEqual(["all", "xyz", "flx"]);
		act(() => latest?.handleScopeSelect("spot"));
		expect(latest?.subcategories.map(({ value }) => value)).toEqual(["all", "USDC", "USDH"]);
	});
});

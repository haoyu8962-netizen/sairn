// @vitest-environment jsdom

import type { ISubscription } from "@nktkas/hyperliquid";
import type { CompactSubscriptionClient } from "@sairn/hl-react";
import { HyperliquidContext, type HyperliquidContextValue, HyperliquidStoreContext } from "@sairn/hl-react/provider";
import { createHyperliquidStore } from "@sairn/hl-react/store";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	HeadContent,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEO_DEFAULTS } from "@/config/seo";
import { TabTitleSync } from "@/hooks/use-document-title";

const state = vi.hoisted(() => ({
	market: undefined as { coin: string; kind: "perp" | "spot"; pairName: string; szDecimals: number } | undefined,
}));

vi.mock("@/lib/hyperliquid", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/hyperliquid")>()),
	getMarketApiCoin: (market: typeof state.market) => (market?.kind === "perp" ? market.coin : ""),
	getSpotMarketApiCoin: (market: typeof state.market) => (market?.kind === "spot" ? market.coin : ""),
	useSelectedMarketInfo: () => ({ data: state.market }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HYPE = { coin: "HYPE", kind: "perp", pairName: "HYPE-USDC", szDecimals: 2 } as const;
const BTC = { coin: "BTC", kind: "perp", pairName: "BTC-USDC", szDecimals: 5 } as const;
const HYPE_SPOT = { coin: "@107", kind: "spot", pairName: "HYPE/USDC", szDecimals: 2 } as const;
const STALE_AFTER_MS = 600_000;

describe("market document title freshness", () => {
	let root: Root;
	let renderTitle: () => Promise<void>;
	let withHyperliquid: (children: ReactNode) => ReactNode;
	const listeners = new Map<string, (event: unknown) => void>();

	beforeEach(() => {
		vi.useFakeTimers({ now: 1_000_000 });
		setHidden(false);
		listeners.clear();
		state.market = HYPE;
		document.title = SEO_DEFAULTS.defaultTitle;
		root = createRoot(document.createElement("div"));
		const store = createHyperliquidStore({ ssr: false, triggerReconnect: vi.fn() });
		const subscribe = async (
			{ coin }: { coin: string },
			listener: (event: unknown) => void,
		): Promise<ISubscription> => {
			listeners.set(coin, listener);
			return { unsubscribe: async () => {} } as ISubscription;
		};
		const context = {
			info: {},
			subscription: {
				activeAssetCtx: subscribe,
				activeSpotAssetCtx: subscribe,
			} as unknown as CompactSubscriptionClient,
			env: "Mainnet",
			isTestnet: false,
			builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
			clientKey: "disconnected",
			sessionMode: "wallet",
			exchangeLifecycle: { id: Symbol("t"), active: true },
			exchangeSession: {
				id: Symbol("s"),
				env: "Mainnet",
				clientKey: "disconnected",
				sessionMode: "wallet",
				active: true,
			},
			enforceLegalActions: false,
		} as unknown as HyperliquidContextValue;
		withHyperliquid = (children) => (
			<HyperliquidStoreContext.Provider value={store}>
				<HyperliquidContext.Provider value={{ ...context }}>{children}</HyperliquidContext.Provider>
			</HyperliquidStoreContext.Provider>
		);
		renderTitle = () =>
			act(async () => {
				root.render(withHyperliquid(<TabTitleSync />));
				await vi.advanceTimersByTimeAsync(0);
			});
	});

	afterEach(() => {
		act(() => root.unmount());
		setHidden(false);
		document.title = "";
		vi.useRealTimers();
	});

	function setHidden(hidden: boolean) {
		Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
		document.dispatchEvent(new Event("visibilitychange"));
	}

	async function receive(coin: string, markPx: string) {
		await act(async () => {
			listeners.get(coin)?.({ coin, ctx: { markPx, midPx: markPx } });
			await vi.advanceTimersByTimeAsync(1_000);
		});
	}

	async function wait(ms: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(ms);
		});
	}

	it.each([HYPE, HYPE_SPOT])(
		"drops the price once the $kind stream is stale and shows it again on the next frame",
		async (market) => {
			state.market = market;
			await renderTitle();
			await receive(market.coin, "61.12");
			expect(document.title).toBe("61.120 HYPE/USDC · Sairn");

			await wait(STALE_AFTER_MS);
			expect(document.title).toBe("HYPE/USDC · Sairn");

			await receive(market.coin, "70");
			expect(document.title).toBe("70.000 HYPE/USDC · Sairn");
		},
	);

	it("keeps the price while the stream is within its staleness limit", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		await wait(4_000);
		expect(document.title).toBe("61.120 HYPE/USDC · Sairn");
	});

	it.each([HYPE, HYPE_SPOT])(
		"shows no price while the page is offline, also when a buffered $kind frame arrives",
		async (market) => {
			state.market = market;
			await renderTitle();
			await receive(market.coin, "61.12");
			async function setOnline(online: boolean) {
				Object.defineProperty(navigator, "onLine", { value: online, configurable: true });
				await act(async () => {
					window.dispatchEvent(new Event(online ? "online" : "offline"));
					await vi.advanceTimersByTimeAsync(0);
				});
			}
			try {
				await setOnline(false);
				expect(document.title).toBe("HYPE/USDC · Sairn");
				await receive(market.coin, "61.12");
				await receive(market.coin, "62");
				expect(document.title).toBe("HYPE/USDC · Sairn");
			} finally {
				await setOnline(true);
			}
			await receive(market.coin, "63");
			expect(document.title).toBe("63.000 HYPE/USDC · Sairn");
		},
	);

	it("follows prices in a hidden tab and drops the last one when they stop", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		await act(async () => setHidden(true));
		await receive("HYPE", "61.12");
		await receive("HYPE", "62.5");
		expect(document.title).toBe("62.500 HYPE/USDC · Sairn");
		await wait(STALE_AFTER_MS);
		expect(document.title).toBe("HYPE/USDC · Sairn");
	});

	it("does not keep the previous market's price when the new market's stream never delivers", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		state.market = BTC;
		await renderTitle();
		expect(document.title).toBe("BTC/USDC · Sairn");
		await wait(STALE_AFTER_MS);
		expect(document.title).toBe("BTC/USDC · Sairn");
	});

	it("restores the default title when the selected market is no longer known", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		state.market = undefined;
		await renderTitle();
		expect(document.title).toBe(SEO_DEFAULTS.defaultTitle);
	});

	it("leaves a title another route has set alone when the price goes stale", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		document.title = "Terms of Service | Sairn";
		await wait(STALE_AFTER_MS);
		expect(document.title).toBe("Terms of Service | Sairn");
	});

	it.each([HYPE, HYPE_SPOT])("names a known $kind market before its first frame arrives", async (market) => {
		state.market = market;
		await renderTitle();
		expect(document.title).toBe("HYPE/USDC · Sairn");
		await receive(market.coin, "61.12");
		expect(document.title).toBe("61.120 HYPE/USDC · Sairn");
		act(() => root.render(null));
		expect(document.title).toBe(SEO_DEFAULTS.defaultTitle);
	});

	it.each(["before the first frame", "after a live price", "after the price went stale"])(
		"never writes over a title another route set %s",
		async (moment) => {
			await renderTitle();
			if (moment !== "before the first frame") await receive("HYPE", "60001");
			document.title = "Terms of Service | Sairn";
			if (moment === "after the price went stale") await wait(STALE_AFTER_MS);
			await receive("HYPE", "60002");
			expect(document.title).toBe("Terms of Service | Sairn");
			act(() => root.render(null));
			expect(document.title).toBe("Terms of Service | Sairn");
		},
	);

	it("shares the title with the router when the user leaves the trade page and comes back", async () => {
		const rootRoute = createRootRoute({
			component: () => (
				<>
					<HeadContent />
					<Outlet />
				</>
			),
		});
		const page = (path: string, title: string, component: () => ReactNode) =>
			createRoute({ getParentRoute: () => rootRoute, path, head: () => ({ meta: [{ title }] }), component });
		const router = createRouter({
			routeTree: rootRoute.addChildren([
				page("/trade", SEO_DEFAULTS.defaultTitle, () => <TabTitleSync />),
				page("/terms", "Terms of Service | Sairn", () => null),
			]),
			history: createMemoryHistory({ initialEntries: ["/terms"] }),
		});
		const go = (to: string) =>
			act(async () => {
				void router.navigate({ to });
				await vi.advanceTimersByTimeAsync(100);
			});
		document.title = "";
		await act(async () => {
			await router.load();
			root.render(withHyperliquid(<RouterProvider router={router as never} />));
			await vi.advanceTimersByTimeAsync(100);
		});
		expect(document.title).toBe("Terms of Service | Sairn");

		for (const price of ["61.12", "62.12"]) {
			await go("/trade");
			expect(document.title).toMatch(/HYPE\/USDC · Sairn$/);
			await receive("HYPE", price);
			expect(document.title).toBe(`${price}0 HYPE/USDC · Sairn`);
			await go("/terms");
			expect(document.title).toBe("Terms of Service | Sairn");
		}
	});

	it("names the market again once the trade page's own title is back", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		document.title = "Terms of Service | Sairn";
		await receive("HYPE", "62");
		document.title = SEO_DEFAULTS.defaultTitle;
		await receive("HYPE", "63");
		expect(document.title).toBe("63.000 HYPE/USDC · Sairn");
	});

	it("gives its own price-free title back on unmount", async () => {
		await renderTitle();
		await receive("HYPE", "61.12");
		await wait(STALE_AFTER_MS);
		act(() => root.render(null));
		expect(document.title).toBe(SEO_DEFAULTS.defaultTitle);
	});
});

/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { act, type ReactNode, useEffect, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOBILE_NAV_ITEMS } from "@/config/nav";
import type { MarketCatalogState } from "@/lib/hyperliquid/markets/market-catalog-state";
import {
	useOrderEntryActions,
	useOrderSize,
	useTpSlReturnDraft,
	useTpSlReturnUnit,
} from "@/stores/use-order-entry-store";
import { createI18nRoot } from "./harness/react";

interface TestToken {
	displayName: string;
	tokenId: string;
}

interface TestMarket {
	name: string;
	pairName: string;
	kind: "perp" | "spot";
	routeName?: string;
	tokensInfo?: TestToken[];
}

const testState = vi.hoisted(() => ({
	catalogState: undefined as MarketCatalogState | undefined,
	footerMounts: 0,
	footerUnmounts: 0,
	agentDraftHostMounts: 0,
	agentDraftHostUnmounts: 0,
	isMobile: false,
	realMediaQuery: false,
	realWorkspace: false,
	mobileTab: "trade",
	isTestnet: false,
	markets: [] as TestMarket[],
	navigate: vi.fn(async (_options?: unknown) => undefined),
	pathname: "/trade/BTC",
	retry: vi.fn(async () => undefined),
	routeMarketName: "BTC" as string | undefined,
	routeScope: "all" as "all" | "perp" | "spot" | "builders-perp",
	selectedMarket: undefined as TestMarket | undefined,
	selectedMarketInfoReads: 0,
	setScope: vi.fn(),
	setSelectedMarket: vi.fn(),
	tabTitleRenders: 0,
	tokens: [] as TestToken[],
	topNavMounts: 0,
	topNavUnmounts: 0,
	userMenuMounts: 0,
	userMenuUnmounts: 0,
}));

const BTC_MARKET: TestMarket = { name: "BTC", pairName: "BTC-USDC", kind: "perp" };
const CXMT_MARKET: TestMarket = { name: "xyz:CXMT", pairName: "CXMT-USDC", kind: "perp" };
const USDC_TOKEN: TestToken = { displayName: "USDC", tokenId: "0x6d1e7cde53ba9467b783cb7c530ce054" };
const HYPE_TOKEN: TestToken = { displayName: "HYPE", tokenId: "0x0d01dc56dcaaca66ad901c959b4011ec" };
const HYPE_SPOT_MARKET: TestMarket = {
	name: "@107",
	pairName: "HYPE/USDC",
	routeName: "HYPE/USDC",
	kind: "spot",
	tokensInfo: [HYPE_TOKEN, USDC_TOKEN],
};
let draftActions: ReturnType<typeof useOrderEntryActions>;

vi.mock("@tanstack/react-router", () => ({
	useLocation: () => ({ pathname: testState.pathname, state: { displayedContent: testState.mobileTab } }),
	Link: ({ children, to, ...props }: { children: ReactNode; to: string; search?: unknown }) => {
		const { search: _search, ...attributes } = props;
		return (
			<a href={to} {...attributes}>
				{children}
			</a>
		);
	},
	useNavigate: () => testState.navigate,
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ env: "Mainnet" }),
	useMarketsInfo: () => ({
		getMarketByName: (name: string) => testState.markets.find((market) => market.name === name),
		getMarketInfo: (name: string) =>
			testState.markets.find((market) => market.name === name || market.pairName === name),
		markets: testState.markets,
		catalogState: testState.catalogState,
		retryMarketCatalog: testState.retry,
	}),
	useMarkets: () => ({ tokens: testState.tokens }),
	useSelectedMarketInfo: () => {
		testState.selectedMarketInfoReads += 1;
		return { data: testState.selectedMarket };
	},
}));

vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: testState.routeMarketName,
		routeScope: testState.routeScope,
		setScope: testState.setScope,
	}),
}));

vi.mock("@/hooks/use-mobile", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-mobile")>();
	return {
		...actual,
		// biome-ignore lint/correctness/useHookAtTopLevel: realMediaQuery is set before each render and never changes within a test
		useIsMobile: () => (testState.realMediaQuery ? actual.useIsMobile() : testState.isMobile),
	};
});

vi.mock("@/hooks/use-document-title", () => ({
	TabTitleSync: () => {
		testState.tabTitleRenders += 1;
		return <div data-testid="tab-title-sync" />;
	},
}));

vi.mock("@/components/trade/account-activity-feed-owner", () => ({
	AccountActivityFeedOwner: () => <div data-testid="account-activity-feed-owner" />,
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useIsTestnet: () => testState.isTestnet,
	useMarketOrderSlippagePercent: () => 2.5,
	usePositionsActiveTab: () => "positions",
	getResolvedFormatLocale: () => "en-US",
}));

vi.mock("@/stores/use-market-store", () => ({
	useSelectedMarket: () => testState.selectedMarket?.name ?? "BTC",
	useMarketActions: () => ({ setSelectedMarket: testState.setSelectedMarket }),
}));

vi.mock("@/lib/hyperliquid/market-scope", () => ({
	getExchangeDexForMarket: (market: TestMarket) => (market.name.split(":")[1] ? market.name.split(":")[0] : undefined),
	getExchangeScopeForMarket: (market: TestMarket) =>
		market.kind === "spot" ? "spot" : market.name.includes(":") ? "builders-perp" : "perp",
}));

vi.mock("@/lib/lazy", () => ({
	preloadLazyComponents: async () => undefined,
	createLazyComponent: (_loader: unknown, exportName: string) => {
		if (exportName === "FooterBar") {
			return function FooterProbe({ mode = "default" }: { mode?: string }) {
				useEffect(() => {
					testState.footerMounts += 1;
					return () => {
						testState.footerUnmounts += 1;
					};
				}, []);
				return <footer data-mode={mode} data-testid="footer-bar" />;
			};
		}

		return function LazyProbe() {
			return <div data-testid={exportName} />;
		};
	},
}));

vi.mock("@/components/pages/not-found-page", () => ({
	NotFoundPage: () => <main data-testid="not-found" />,
}));

vi.mock("@/components/trade/header/top-nav", () => {
	function UserMenuProbe() {
		const [walletModalOpen, setWalletModalOpen] = useState(false);

		useEffect(() => {
			testState.userMenuMounts += 1;
			return () => {
				testState.userMenuUnmounts += 1;
			};
		}, []);

		return (
			<div data-testid="user-menu">
				<button type="button" onClick={() => setWalletModalOpen(true)}>
					Connect Wallet
				</button>
				{walletModalOpen ? <div data-testid="wallet-modal">Wallet</div> : null}
			</div>
		);
	}

	return {
		TopNav: ({ mode = "default" }: { mode?: string }) => {
			useEffect(() => {
				testState.topNavMounts += 1;
				return () => {
					testState.topNavUnmounts += 1;
				};
			}, []);

			return (
				<header data-mode={mode} data-testid="top-nav">
					<UserMenuProbe />
				</header>
			);
		},
	};
});

vi.mock("@/components/trade/layout/main-workspace", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/components/trade/layout/main-workspace")>();
	return {
		...actual,
		MainWorkspace: (props: { orderEntryDraftReady?: boolean }) => {
			draftActions = useOrderEntryActions();
			const size = useOrderSize();
			if (!testState.realWorkspace) return <main data-testid="main-workspace" data-size={size} />;
			return (
				<div data-testid="main-workspace" data-size={size}>
					<actual.MainWorkspace {...props} />
				</div>
			);
		},
	};
});

vi.mock("react-grid-layout", () => ({
	Responsive: ({ children }: { children: ReactNode }) => <div data-testid="workspace-grid">{children}</div>,
	useContainerWidth: () => ({ width: 1440, containerRef: { current: null }, mounted: true }),
}));
vi.mock("@/components/trade/layout/use-desktop-grid-layout", () => ({
	useDesktopGridLayout: () => ({ gridProps: {}, accountContentRef: { current: null } }),
}));
vi.mock("@/hooks/trade/use-market-navigation", () => ({ useMarketNavigation: () => vi.fn() }));
vi.mock("@/components/trade/header/favorites-strip", () => ({ useFavoritesStripProps: () => ({}) }));
vi.mock("@/components/trade/header/favorites-strip-view", () => ({ FavoritesStripView: () => null }));
vi.mock("@/components/trade/chart/token-selector", () => ({ TokenSelector: () => null }));
vi.mock("@/components/trade/components/market-asset-info", () => ({ MarketAssetInfo: () => null }));
vi.mock("@/components/trade/components/spot-market-social-links", () => ({ SpotMarketSocialLinks: () => null }));
vi.mock("@/components/trade/market-overview", () => ({ MarketOverview: () => null }));

vi.mock("@/components/trade/geo/geo-restriction-banner", () => ({
	GeoRestrictionBanner: () => <aside data-testid="geo-restriction-banner" />,
}));

vi.mock("@/components/trade/testnet-banner", () => ({
	TestnetBanner: () => <aside data-testid="testnet-banner" />,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({ useWalletSession: () => ({ isConnected: false }) }));
vi.mock("@/hooks/trade/use-trade-home-path", () => ({ useTradeHomePath: () => "/trade/BTC" }));
vi.mock("@/components/trade/header/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/trade/header/language-switcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/components/trade/header/user-menu", () => ({ UserMenu: () => null }));
vi.mock("@/components/agents/order-draft/agent-draft-host-mount", async () => {
	const { useEffect } = await import("react");
	return {
		AgentDraftHostMount: () => {
			useEffect(() => {
				testState.agentDraftHostMounts += 1;
				return () => {
					testState.agentDraftHostUnmounts += 1;
				};
			}, []);
			return <span data-testid="agent-draft-host-mount" />;
		},
	};
});
vi.mock("@/components/trade/mobile/mobile-nav-drawer", () => ({ MobileNavDrawer: () => null }));
vi.mock("@/components/trade/mobile/mobile-market-bar-provider", () => ({
	MobileMarketBarProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/trade/mobile/mobile-trade-layout", () => ({
	MobileTradeLayout: () => <section data-testid="mobile-content" />,
}));
vi.mock("@/components/trade/mobile/mobile-account-view", () => ({
	MobileAccountView: () => <section data-testid="mobile-account" />,
}));
vi.mock("@/components/trade/mobile/offline-banner", () => ({ OfflineBanner: () => null }));

import { TradeTerminalPage } from "@/components/trade/trade-terminal-page";

function catalogState(overrides: Partial<MarketCatalogState> = {}): MarketCatalogState {
	return {
		status: "ready",
		canResolveNotFound: false,
		isRefreshing: false,
		isRestoring: false,
		isPaused: false,
		isStale: false,
		error: null,
		...overrides,
	} as MarketCatalogState;
}

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("trade terminal page boot", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		testState.catalogState = catalogState({ status: "loading" });
		testState.footerMounts = 0;
		testState.footerUnmounts = 0;
		testState.agentDraftHostMounts = 0;
		testState.agentDraftHostUnmounts = 0;
		testState.isMobile = false;
		testState.mobileTab = "trade";
		testState.isTestnet = false;
		testState.markets = [];
		testState.navigate.mockClear();
		testState.pathname = "/trade/BTC";
		testState.retry.mockClear();
		testState.routeMarketName = "BTC";
		testState.routeScope = "all";
		testState.selectedMarket = BTC_MARKET;
		testState.selectedMarketInfoReads = 0;
		testState.setScope.mockClear();
		testState.setSelectedMarket.mockClear();
		testState.tabTitleRenders = 0;
		testState.tokens = [];
		testState.topNavMounts = 0;
		testState.topNavUnmounts = 0;
		testState.userMenuMounts = 0;
		testState.userMenuUnmounts = 0;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function renderPage() {
		act(() => root.render(<TradeTerminalPage />));
		const visible = container.cloneNode(true) as HTMLElement;
		for (const output of visible.querySelectorAll(".sr-only")) output.remove();
		expect(visible.textContent).not.toContain("Loading");
	}

	function expectNoReadyOnlyRuntime() {
		expect(container.querySelector('[data-testid="main-workspace"]')).toBeNull();
		expect(container.querySelector('[data-testid="tab-title-sync"]')).toBeNull();
		expect(container.querySelector('[data-testid="GlobalModals"]')).toBeNull();
		expect(testState.selectedMarketInfoReads).toBe(0);
		expect(testState.setScope).not.toHaveBeenCalled();
		expect(testState.setSelectedMarket).not.toHaveBeenCalled();
	}

	function expectDesktopLoadingSurface() {
		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="top-nav"]')?.getAttribute("data-mode")).toBe("market-loading");
		expect(container.querySelector('[data-testid="footer-bar"]')?.getAttribute("data-mode")).toBe("market-loading");
		expect(container.querySelector('main[aria-busy="true"]')?.getAttribute("aria-busy")).toBe("true");
		const workspace = container.querySelector('main[aria-busy="true"]');
		expect(workspace?.children).toHaveLength(1);
		expect(workspace?.firstElementChild?.tagName).toBe("OUTPUT");
		expect(workspace?.firstElementChild?.className).toBe("sr-only");
		expectNoReadyOnlyRuntime();
	}

	it("keeps the same desktop surface while loading and canonical redirecting, and still runs the redirect effect", () => {
		testState.pathname = "/trade/SOL";
		testState.routeMarketName = "SOL";
		renderPage();

		expectDesktopLoadingSurface();
		const surface = container.querySelector('[data-testid="desktop-terminal-surface"]');
		const topNav = container.querySelector('[data-testid="top-nav"]');
		const footer = container.querySelector('[data-testid="footer-bar"]');
		expect(testState.navigate).not.toHaveBeenCalled();

		testState.pathname = "/trade/btc";
		testState.routeMarketName = "btc";
		testState.markets = [BTC_MARKET];
		renderPage();

		expectDesktopLoadingSurface();
		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).toBe(surface);
		expect(container.querySelector('[data-testid="top-nav"]')).toBe(topNav);
		expect(container.querySelector('[data-testid="footer-bar"]')).toBe(footer);
		expect(testState.navigate).toHaveBeenCalledTimes(1);
		const options = testState.navigate.mock.calls[0]?.[0] as {
			to: string;
			search: (previous: Record<string, unknown>) => Record<string, unknown>;
			replace: boolean;
			resetScroll: boolean;
		};
		expect(options).toMatchObject({ to: "/trade/BTC", replace: true, resetScroll: false });
		expect(options.search({ retained: true })).toEqual({ retained: true, scope: "all" });
	});

	it("resets a draft on route-driven market changes without replacing the workspace", () => {
		testState.catalogState = catalogState();
		testState.markets = [BTC_MARKET, CXMT_MARKET];
		renderPage();
		const workspace = container.querySelector('[data-testid="main-workspace"]');
		act(() => draftActions.setSize("2"));
		expect(workspace?.getAttribute("data-size")).toBe("2");
		testState.routeMarketName = CXMT_MARKET.name;
		testState.pathname = "/trade/xyz:CXMT";
		testState.selectedMarket = CXMT_MARKET;
		renderPage();
		expect(container.querySelector('[data-testid="main-workspace"]')).toBe(workspace);
		expect(workspace?.getAttribute("data-size")).toBe("");
	});

	it("keeps one AI draft host mounted while the real media query swaps the desktop and phone trees", () => {
		const originalMatchMedia = window.matchMedia;
		const listeners = new Set<() => void>();
		let phone = false;
		window.matchMedia = ((query: string) => ({
			matches: query.includes("max-width") ? phone : false,
			media: query,
			onchange: null,
			addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
			removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
			addListener: () => {},
			removeListener: () => {},
			dispatchEvent: () => false,
		})) as unknown as typeof window.matchMedia;
		try {
			testState.realMediaQuery = true;
			testState.catalogState = catalogState();
			testState.markets = [BTC_MARKET];
			renderPage();
			for (const next of [true, false, true, false]) {
				phone = next;
				act(() => {
					for (const listener of [...listeners]) listener();
				});
				expect(container.querySelector('[data-testid="mobile-content"]') !== null).toBe(next);
				expect(container.querySelectorAll('[data-testid="agent-draft-host-mount"]')).toHaveLength(1);
			}
			expect(testState.agentDraftHostMounts).toBe(1);
			expect(testState.agentDraftHostUnmounts).toBe(0);
		} finally {
			window.matchMedia = originalMatchMedia;
			testState.realMediaQuery = false;
		}
	});

	it("does not subscribe or synchronize a default BTC while xyz:CXMT is unresolved", () => {
		testState.pathname = "/trade/xyz%3ACXMT";
		testState.routeMarketName = "xyz:CXMT";
		testState.markets = [BTC_MARKET];
		testState.selectedMarket = BTC_MARKET;
		renderPage();

		expectDesktopLoadingSurface();

		testState.catalogState = catalogState();
		testState.markets = [BTC_MARKET, CXMT_MARKET];
		testState.selectedMarket = CXMT_MARKET;
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(container.querySelector('main[aria-busy="true"]')).toBeNull();
		expect(testState.selectedMarketInfoReads).toBe(1);
		expect(testState.setScope).toHaveBeenCalledOnce();
		expect(testState.setScope).toHaveBeenCalledWith("all", "xyz", "xyz:CXMT");
		expect(testState.setSelectedMarket).toHaveBeenNthCalledWith(1, "builders-perp", "xyz:CXMT");
		expect(testState.setSelectedMarket).toHaveBeenNthCalledWith(2, "all", "xyz:CXMT");
	});

	it("preserves TopNav, Footer, UserMenu, and open wallet state when loading becomes ready", () => {
		renderPage();

		const surface = container.querySelector('[data-testid="desktop-terminal-surface"]');
		const topNav = container.querySelector('[data-testid="top-nav"]');
		const footer = container.querySelector('[data-testid="footer-bar"]');
		const userMenu = container.querySelector('[data-testid="user-menu"]');
		expect(testState.topNavMounts).toBe(1);
		expect(testState.footerMounts).toBe(1);
		expect(testState.userMenuMounts).toBe(1);

		act(() => {
			container.querySelector<HTMLButtonElement>('[data-testid="user-menu"] button')?.click();
		});
		expect(container.querySelector('[data-testid="wallet-modal"]')).not.toBeNull();

		testState.catalogState = catalogState();
		testState.markets = [BTC_MARKET];
		renderPage();

		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).toBe(surface);
		expect(container.querySelector('[data-testid="top-nav"]')).toBe(topNav);
		expect(container.querySelector('[data-testid="footer-bar"]')).toBe(footer);
		expect(container.querySelector('[data-testid="user-menu"]')).toBe(userMenu);
		expect(container.querySelector('[data-testid="wallet-modal"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="top-nav"]')?.getAttribute("data-mode")).toBe("default");
		expect(container.querySelector('[data-testid="footer-bar"]')?.getAttribute("data-mode")).toBe("default");
		expect(testState.topNavMounts).toBe(1);
		expect(testState.topNavUnmounts).toBe(0);
		expect(testState.footerMounts).toBe(1);
		expect(testState.footerUnmounts).toBe(0);
		expect(testState.userMenuMounts).toBe(1);
		expect(testState.userMenuUnmounts).toBe(0);
		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="tab-title-sync"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="GlobalModals"]')).not.toBeNull();
	});

	it("accepts a unique pair-name lookup as ready", () => {
		testState.pathname = "/trade/BTC-USDC";
		testState.routeMarketName = "BTC-USDC";
		testState.markets = [BTC_MARKET];
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="top-nav"]')?.getAttribute("data-mode")).toBe("default");
		expect(testState.setScope).toHaveBeenCalledWith("all", undefined, "BTC");
		expect(testState.setSelectedMarket).toHaveBeenNthCalledWith(1, "perp", "BTC");
		expect(testState.navigate).not.toHaveBeenCalled();
	});

	it("treats the bare trade route as ready without synchronizing a missing route market", () => {
		testState.pathname = "/trade";
		testState.routeMarketName = undefined;
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(container.querySelector('main[aria-busy="true"]')).toBeNull();
		expect(testState.selectedMarketInfoReads).toBe(1);
		expect(testState.setScope).not.toHaveBeenCalled();
		expect(testState.setSelectedMarket).not.toHaveBeenCalled();
	});

	it("retains mobile chrome around an empty busy workspace until the market is ready", () => {
		testState.isMobile = true;
		renderPage();

		expect(container.querySelector('main[aria-busy="true"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).toBeNull();
		expect(container.querySelector('[data-testid="mobile-content"]')).toBeNull();
		expectNoReadyOnlyRuntime();
		const header = container.querySelector("header");
		const nav = container.querySelector("nav");
		expect(header).not.toBeNull();
		expect(nav).not.toBeNull();
		expect(container.querySelector('main[aria-busy="true"]')?.innerHTML).toBe(
			'<output class="sr-only">Loading Sairn...</output>',
		);

		testState.catalogState = catalogState();
		testState.markets = [BTC_MARKET];
		renderPage();

		expect(container.querySelector('main[aria-busy="true"]')).toBeNull();
		expect(container.querySelector('[data-testid="mobile-content"]')).not.toBeNull();
		expect(container.querySelector("header")).toBe(header);
		expect(container.querySelector("nav")).toBe(nav);
		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).toBeNull();
		expect(container.querySelector('[data-testid="tab-title-sync"]')).not.toBeNull();
		expect(container.querySelector('[data-testid="GlobalModals"]')).not.toBeNull();
	});

	it("uses the combined testnet header offset on the stable desktop surface", () => {
		testState.isTestnet = true;
		renderPage();

		const surface = container.querySelector<HTMLElement>('[data-testid="desktop-terminal-surface"]');
		expect(surface?.className).toContain("pt-[5.5rem]");
		expect(surface?.className).toContain("testnet-bg");
		expect(container.querySelector('[data-testid="testnet-banner"]')).not.toBeNull();
		expectDesktopLoadingSurface();
	});

	it("shows a fail-visible paused state and does not retry while offline", () => {
		testState.catalogState = catalogState({ status: "paused", isPaused: true, isStale: true });
		renderPage();

		expect(container.querySelector('[data-testid="terminal-boot-error"]')).not.toBeNull();
		const retryButton = container.querySelector<HTMLButtonElement>("button");
		expect(retryButton?.disabled).toBe(true);
		act(() => retryButton?.click());
		expect(testState.retry).not.toHaveBeenCalled();
		expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).toBeNull();
	});

	it("offers exactly one explicit retry after a terminal catalog error", () => {
		testState.catalogState = catalogState({ status: "error", error: new Error("failed"), isStale: true });
		renderPage();

		const retryButton = container.querySelector<HTMLButtonElement>("button");
		expect(retryButton?.disabled).toBe(false);
		act(() => retryButton?.click());
		expect(testState.retry).toHaveBeenCalledTimes(1);
	});

	function lastNavigation() {
		return testState.navigate.mock.calls.at(-1)?.[0] as
			| {
					to: string;
					search: (previous: Record<string, unknown>) => Record<string, unknown>;
					replace: boolean;
					resetScroll: boolean;
			  }
			| undefined;
	}

	it("keeps the not-found page when the default market itself cannot be resolved", () => {
		testState.catalogState = catalogState({ canResolveNotFound: true });
		renderPage();

		expect(container.querySelector('[data-testid="not-found"]')).not.toBeNull();
		expect(testState.navigate).not.toHaveBeenCalled();
	});

	it("replaces an unresolvable address with the default market once the catalog is authoritative", () => {
		testState.pathname = "/trade/FOO/USDC";
		testState.routeMarketName = "FOO/USDC";
		testState.routeScope = "spot";
		testState.markets = [BTC_MARKET, HYPE_SPOT_MARKET];
		testState.tokens = [HYPE_TOKEN, USDC_TOKEN];
		renderPage();

		expectDesktopLoadingSurface();
		expect(testState.navigate).not.toHaveBeenCalled();

		testState.catalogState = catalogState({ canResolveNotFound: true });
		renderPage();

		expect(container.querySelector('[data-testid="not-found"]')).toBeNull();
		expectDesktopLoadingSurface();
		expect(lastNavigation()).toMatchObject({ to: "/trade/BTC", replace: true, resetScroll: false });
		expect(lastNavigation()?.search({ retained: true })).toEqual({ retained: true, scope: undefined });
	});

	it("replaces a malformed trade path with the default market without waiting for the catalog", () => {
		testState.pathname = "/trade/@107/USDC";
		testState.routeMarketName = undefined;
		renderPage();

		expect(container.querySelector('[data-testid="not-found"]')).toBeNull();
		expectDesktopLoadingSurface();
		expect(lastNavigation()).toMatchObject({ to: "/trade/BTC", replace: true });
	});

	it("shows an @index address and replaces it with the pair's display path", () => {
		testState.catalogState = catalogState();
		testState.pathname = "/trade/@107";
		testState.routeMarketName = "@107";
		testState.routeScope = "spot";
		testState.markets = [BTC_MARKET, HYPE_SPOT_MARKET];
		testState.selectedMarket = HYPE_SPOT_MARKET;
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(testState.navigate).toHaveBeenCalledOnce();
		expect(lastNavigation()).toMatchObject({ to: "/trade/HYPE/USDC", replace: true, resetScroll: false });
	});

	it("leaves a pair already on its display path in place", () => {
		testState.catalogState = catalogState();
		testState.pathname = "/trade/HYPE/USDC";
		testState.routeMarketName = "HYPE/USDC";
		testState.routeScope = "spot";
		testState.markets = [BTC_MARKET, HYPE_SPOT_MARKET];
		testState.selectedMarket = HYPE_SPOT_MARKET;
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(testState.navigate).not.toHaveBeenCalled();
	});

	it.each([
		["/trade/0x0d01dc56dcaaca66ad901c959b4011ec", "0x0d01dc56dcaaca66ad901c959b4011ec"],
		[
			"/trade/0x0d01dc56dcaaca66ad901c959b4011ec/0x6d1e7cde53ba9467b783cb7c530ce054",
			"0x0d01dc56dcaaca66ad901c959b4011ec/0x6d1e7cde53ba9467b783cb7c530ce054",
		],
	])("opens the token-ID address %s on its display path", (pathname, routeMarketName) => {
		testState.catalogState = catalogState({ canResolveNotFound: true });
		testState.pathname = pathname;
		testState.routeMarketName = routeMarketName;
		testState.routeScope = "spot";
		testState.markets = [BTC_MARKET, HYPE_SPOT_MARKET];
		testState.tokens = [HYPE_TOKEN, USDC_TOKEN];
		renderPage();

		expect(container.querySelector('[data-testid="not-found"]')).toBeNull();
		expectDesktopLoadingSurface();
		expect(testState.navigate).toHaveBeenCalledOnce();
		expect(lastNavigation()).toMatchObject({ to: "/trade/HYPE/USDC", replace: true });
	});

	it.each([
		["refresh", catalogState({ status: "loading", isRefreshing: true })],
		[
			"background error",
			catalogState({ status: "error", error: new Error("background refresh failed"), isStale: true }),
		],
	])("keeps an already resolved terminal ready during %s", (_label, state) => {
		testState.catalogState = state;
		testState.markets = [BTC_MARKET];
		renderPage();

		expect(container.querySelector('[data-testid="main-workspace"]')).not.toBeNull();
		expect(container.querySelector('main[aria-busy="true"]')).toBeNull();
		expect(container.querySelector('[data-testid="top-nav"]')?.getAttribute("data-mode")).toBe("default");
	});
	it("renders Chinese mobile navigation on its first loading frame and keeps it through readiness", () => {
		testState.isMobile = true;
		i18n.loadAndActivate({
			locale: "zh",
			messages: Object.fromEntries(
				MOBILE_NAV_ITEMS.map((item, index) => [item.label.id, ["市场", "交易", "账户"][index]]),
			),
		});
		renderPage();
		const nav = container.querySelector("nav");
		expect(nav?.textContent).toContain("交易");
		expect(nav?.textContent).not.toMatch(/Markets|Trade|Account/);
		testState.markets = [BTC_MARKET];
		testState.catalogState = catalogState();
		renderPage();
		expect(container.querySelector("nav")).toBe(nav);
		expect(nav?.textContent).not.toMatch(/Markets|Trade|Account/);
	});
	it.each(["markets", "trade", "account"])("preserves the stored %s mobile tab through readiness", (tab) => {
		testState.isMobile = true;
		testState.mobileTab = tab;
		renderPage();
		const active = container.querySelector('nav [aria-current="page"]');
		expect(active?.textContent?.toLowerCase()).toBe(tab);
		testState.markets = [BTC_MARKET];
		testState.catalogState = catalogState();
		renderPage();
		expect(container.querySelector('nav [aria-current="page"]')).toBe(active);
	});

	describe("TP/SL return drafts belong to one mount of the trading page", () => {
		type Slots = { tpUnit: unknown; slUnit: unknown; tpDraft: unknown; slDraft: unknown };
		let probe: Slots = { tpUnit: null, slUnit: null, tpDraft: null, slDraft: null };
		let probeContainer: HTMLDivElement;
		let probeRoot: Root;
		const EMPTY: Slots = { tpUnit: null, slUnit: null, tpDraft: null, slDraft: null };
		const SEEDED: Slots = {
			tpUnit: { contextKey: "BTC|USDC", unit: "collateral" },
			slUnit: { contextKey: "BTC|USDC", unit: "collateral" },
			tpDraft: { contextKey: "BTC|buy|USDC", value: "100.0", intermediateErrorRevealed: false },
			slDraft: { contextKey: "BTC|buy|USDC", value: "0.", intermediateErrorRevealed: true },
		};

		function Probe() {
			probe = {
				tpUnit: useTpSlReturnUnit("tp"),
				slUnit: useTpSlReturnUnit("sl"),
				tpDraft: useTpSlReturnDraft("tp"),
				slDraft: useTpSlReturnDraft("sl"),
			};
			return null;
		}

		function seedDrafts() {
			act(() => {
				draftActions.claimTpSlReturnContext("BTC|USDC");
				draftActions.setTpSlReturnUnit("tp", { contextKey: "BTC|USDC", unit: "collateral" });
				draftActions.setTpSlReturnUnit("sl", { contextKey: "BTC|USDC", unit: "collateral" });
				draftActions.setTpSlReturnDraft("tp", {
					contextKey: "BTC|buy|USDC",
					value: "100.0",
					intermediateErrorRevealed: false,
				});
				draftActions.setTpSlReturnDraft("sl", {
					contextKey: "BTC|buy|USDC",
					value: "0.",
					intermediateErrorRevealed: true,
				});
			});
			expect(probe, "all four slots seeded with values a recomputation cannot produce").toEqual(SEEDED);
		}

		beforeEach(() => {
			probeContainer = document.createElement("div");
			probeRoot = createI18nRoot(probeContainer);
			act(() => probeRoot.render(<Probe />));
			testState.catalogState = catalogState();
			testState.markets = [BTC_MARKET];
			testState.realWorkspace = true;
		});

		afterEach(() => {
			act(() => probeRoot.unmount());
			testState.realMediaQuery = false;
			testState.realWorkspace = false;
		});

		function realWorkspace() {
			return container.querySelector("[data-main-workspace]");
		}

		it("keeps all four when the real media query swaps the desktop and phone trees", () => {
			const originalMatchMedia = window.matchMedia;
			const listeners = new Set<() => void>();
			let phone = false;
			window.matchMedia = ((query: string) => ({
				matches: query.includes("max-width") ? phone : false,
				media: query,
				onchange: null,
				addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
				removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			})) as unknown as typeof window.matchMedia;
			function crossBreakpoint(next: boolean) {
				phone = next;
				act(() => {
					for (const listener of [...listeners]) listener();
				});
			}
			try {
				testState.realMediaQuery = true;
				renderPage();
				const desktop = container.querySelector('[data-testid="desktop-terminal-surface"]');
				expect(desktop).not.toBeNull();
				expect(listeners.size).toBeGreaterThan(0);
				const workspace = realWorkspace();
				expect(workspace, "the real MainWorkspace is mounted, with its own effects").not.toBeNull();
				seedDrafts();
				crossBreakpoint(true);
				expect(desktop?.isConnected, "the desktop tree is detached").toBe(false);
				expect(workspace?.isConnected, "the real MainWorkspace unmounted").toBe(false);
				expect(container.querySelector('[data-testid="mobile-content"]'), "the phone tree is mounted").not.toBeNull();
				expect(probe, "the phone tree sees the drafts").toEqual(SEEDED);
				crossBreakpoint(false);
				expect(container.querySelector('[data-testid="mobile-content"]')).toBeNull();
				expect(container.querySelector('[data-testid="desktop-terminal-surface"]')).not.toBeNull();
				expect(realWorkspace(), "the real MainWorkspace mounted again").not.toBeNull();
				expect(probe, "the desktop tree sees the drafts again").toEqual(SEEDED);
			} finally {
				window.matchMedia = originalMatchMedia;
			}
		});

		it("keeps all four when the same market leaves and regains readiness without unmounting the page", () => {
			renderPage();
			const surface = container.querySelector('[data-testid="desktop-terminal-surface"]');
			const workspace = realWorkspace();
			expect(workspace, "the real MainWorkspace is mounted, with its own effects").not.toBeNull();
			seedDrafts();
			testState.catalogState = catalogState({ status: "loading" });
			testState.markets = [];
			renderPage();
			expect(
				container.querySelector('[data-testid="main-workspace"]'),
				"the workspace left the ready branch",
			).toBeNull();
			expect(workspace?.isConnected, "the real MainWorkspace unmounted").toBe(false);
			expect(container.querySelector('[data-testid="desktop-terminal-surface"]'), "the page stayed mounted").toBe(
				surface,
			);
			testState.catalogState = catalogState();
			testState.markets = [BTC_MARKET];
			renderPage();
			expect(realWorkspace(), "the real MainWorkspace mounted again").not.toBeNull();
			expect(probe, "a deliberate deviation from the baseline (docs/order-entry-surface-parity.md)").toEqual(SEEDED);
		});

		it("drops all four on a route-driven market change, and a return starts from the defaults", () => {
			testState.markets = [BTC_MARKET, CXMT_MARKET];
			renderPage();
			expect(realWorkspace(), "the real MainWorkspace is mounted, with its own effects").not.toBeNull();
			seedDrafts();
			testState.routeMarketName = CXMT_MARKET.name;
			testState.pathname = "/trade/xyz:CXMT";
			renderPage();
			expect(probe, "the route alone moved to the new market (selection still BTC): all four are cleared").toEqual(
				EMPTY,
			);
			testState.selectedMarket = CXMT_MARKET;
			renderPage();
			expect(probe, "the selection caught up with the route: still cleared").toEqual(EMPTY);
			seedDrafts();
			testState.routeMarketName = BTC_MARKET.name;
			testState.pathname = "/trade/BTC";
			renderPage();
			expect(probe, "the route alone moved back to BTC (selection still the new market): all four are cleared").toEqual(
				EMPTY,
			);
			testState.selectedMarket = BTC_MARKET;
			renderPage();
			act(() => draftActions.claimTpSlReturnContext("BTC|USDC"));
			expect(probe, "back on the first market, a form claiming its context finds defaults, not the old drafts").toEqual(
				EMPTY,
			);
		});

		it("returns to the first market with defaults after a round trip with no edit on the way", () => {
			testState.markets = [BTC_MARKET, CXMT_MARKET];
			renderPage();
			expect(realWorkspace(), "the real MainWorkspace is mounted, with its own effects").not.toBeNull();
			seedDrafts();
			testState.routeMarketName = CXMT_MARKET.name;
			testState.pathname = "/trade/xyz:CXMT";
			renderPage();
			expect(probe, "the route alone moved to the new market: all four are cleared").toEqual(EMPTY);
			testState.selectedMarket = CXMT_MARKET;
			renderPage();
			expect(probe, "the selection caught up with the route: still cleared").toEqual(EMPTY);
			testState.routeMarketName = BTC_MARKET.name;
			testState.pathname = "/trade/BTC";
			renderPage();
			expect(probe, "nothing was edited on the way: the route alone moving back to BTC finds defaults").toEqual(EMPTY);
			testState.selectedMarket = BTC_MARKET;
			renderPage();
			act(() => draftActions.claimTpSlReturnContext("BTC|USDC"));
			expect(probe, "the selection caught up and a form claimed the context: still the defaults").toEqual(EMPTY);
		});

		it("drops all four when the page unmounts and comes back on the same market", () => {
			renderPage();
			seedDrafts();
			act(() => root.render(<div />));
			act(() => root.render(<TradeTerminalPage />));
			expect(probe).toEqual(EMPTY);
		});

		it("drops all four when the catalog error branch replaces the page content", () => {
			renderPage();
			seedDrafts();
			testState.catalogState = catalogState({ status: "error", error: new Error("failed"), isStale: true });
			testState.markets = [];
			renderPage();
			expect(container.querySelector('[data-testid="terminal-boot-error"]')).not.toBeNull();
			testState.catalogState = catalogState();
			testState.markets = [BTC_MARKET];
			renderPage();
			expect(probe).toEqual(EMPTY);
		});
	});
});

// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { computeOrderLinkChecksum, encodeOrderFragment, type OrderDraft } from "@sairn/hl-core/order-link";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsOrderView } from "@/components/agents/agents-order-view";
import { getPublicOrigin } from "@/config/public-origins";
import {
	getAutoOpenWatch,
	readStoredOrderDraft,
	resetOrderDraftSessionForTests,
	storeOpenedOrderLink,
} from "@/lib/agents/order-draft-session";
import { switchToOrderLinkNetwork } from "@/lib/agents/order-link-network";
import { catalogPerpMeta } from "./harness/agent-draft-catalog";
import { createI18nRoot } from "./harness/react";

const NOW = 1_800_000_000_000;
const DRAFT_ID = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";

const env = vi.hoisted(() => ({
	navigate: vi.fn(),
	setNetwork: vi.fn(),
	retry: vi.fn(),
	refetchPerps: vi.fn(),
	refetchSpot: vi.fn(),
	catalogStatus: "ready" as string,
	perpMetas: undefined as unknown,
	catalogState: {} as Record<string, unknown>,
	catalogVersion: 0,
	catalogListeners: new Set<() => void>(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	useNavigate: () => env.navigate,
	Link: ({ children, to, ...props }: { children?: React.ReactNode; to: string }) => (
		<a href={to} {...props}>
			{children}
		</a>
	),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useMarketsInfo: () => ({
		getMarketByName: (name: string) => {
			const universe = (env.perpMetas as Array<{ universe?: Array<{ name: string }> }> | undefined)?.[0]?.universe;
			const assetId = Array.isArray(universe) ? universe.findIndex((asset) => asset.name === name) : -1;
			return assetId >= 0 ? { assetId, name, kind: "perp" } : undefined;
		},
	}),
}));
vi.mock("@/lib/hyperliquid/markets", async () => {
	const { useSyncExternalStore } = await import("react");
	const { AUTHORITATIVE_CATALOG_STATE, catalogSpotMeta } = await import("./harness/agent-draft-catalog");
	function subscribe(listener: () => void) {
		env.catalogListeners.add(listener);
		return () => env.catalogListeners.delete(listener);
	}
	return {
		useMarkets: () => {
			useSyncExternalStore(subscribe, () => env.catalogVersion);
			return {
				catalogState: {
					...AUTHORITATIVE_CATALOG_STATE,
					...(env.perpMetas === undefined || env.catalogStatus !== "ready"
						? { status: env.perpMetas === undefined ? "loading" : env.catalogStatus, canResolveNotFound: false }
						: null),
					...(env.catalogStatus === "ready" ? null : { status: env.catalogStatus }),
					...env.catalogState,
				},
				retryMarketCatalog: env.retry,
				catalogQueries: {
					allPerpMetas: { data: env.perpMetas, refetch: env.refetchPerps },
					spotMeta: {
						data: catalogSpotMeta([{ name: "USDC", index: 0, szDecimals: 8 }]),
						refetch: env.refetchSpot,
					},
				},
			};
		},
	};
});

function updateCatalog(patch: { catalogStatus?: string; perpMetas?: unknown; catalogState?: Record<string, unknown> }) {
	act(() => {
		Object.assign(env, patch);
		env.catalogVersion += 1;
		for (const listener of env.catalogListeners) listener();
	});
}
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	useGlobalSettingsActions: () => ({ setNetwork: env.setNetwork }),
}));

function draft(patch: Partial<OrderDraft> = {}): OrderDraft {
	return {
		network: "mainnet",
		market: "perp:BTC",
		assetId: 0,
		side: "buy",
		type: "market",
		reduceOnly: false,
		size: "0.01",
		expiresAt: Math.floor(NOW / 1000) + 300,
		id: DRAFT_ID,
		...patch,
	};
}

function signed(entries: Array<[string, string]>): string {
	const parameters = new Map(entries);
	parameters.set("c", computeOrderLinkChecksum(parameters));
	return [...parameters].map(([name, value]) => `${name}=${value}`).join("&");
}

function baseEntries(): Array<[string, string]> {
	return [
		["v", "1"],
		["net", "mainnet"],
		["act", "order"],
		["mkt", "perp:BTC"],
		["a", "0"],
		["side", "buy"],
		["type", "market"],
		["sz", "0.01"],
		["exp", String(Math.floor(NOW / 1000) + 300)],
		["id", DRAFT_ID],
	];
}

describe("order link page", () => {
	let root: Root;
	let container: HTMLDivElement;

	function render(network: "mainnet" | "testnet" = "mainnet") {
		act(() => root.render(<AgentsOrderView network={network} />));
	}

	function text(): string {
		return container.textContent ?? "";
	}

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.spyOn(Date, "now").mockReturnValue(NOW);
		sessionStorage.clear();
		resetOrderDraftSessionForTests();
		env.navigate.mockReset();
		env.setNetwork.mockReset();
		env.catalogStatus = "ready";
		env.catalogState = {};
		env.perpMetas = [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])];
		container = document.createElement("div");
		document.body.append(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.restoreAllMocks();
	});

	it("accepts a valid link and opens the market's trade page", () => {
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		expect(env.navigate).toHaveBeenCalledTimes(1);
		expect(env.navigate.mock.calls[0][0]).toMatchObject({ replace: true });
		expect(readStoredOrderDraft()).toMatchObject({ acceptedAt: NOW, expiresAt: (Math.floor(NOW / 1000) + 300) * 1000 });
		expect(readStoredOrderDraft()?.autoOpenBlocked).toBeUndefined();
	});

	it("judges the link's lifetime when it was opened, however long the page waits before accepting it", () => {
		env.perpMetas = undefined;
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		vi.spyOn(Date, "now").mockReturnValue(NOW + 340_000);
		act(() => root.unmount());
		root = createI18nRoot(container);
		render();
		updateCatalog({
			perpMetas: [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])],
		});
		expect(text()).not.toMatch(/expired/);
		expect(env.navigate).toHaveBeenCalledTimes(1);
		expect(readStoredOrderDraft()).toMatchObject({ openedAt: NOW, acceptedAt: NOW + 340_000 });
	});

	it("says the draft expired, not that storage failed, when the market list arrives twelve hours after the opening", () => {
		env.perpMetas = undefined;
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		vi.spyOn(Date, "now").mockReturnValue(NOW + 12 * 60 * 60 * 1000 + 1);
		updateCatalog({
			perpMetas: [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])],
		});
		expect(text()).toMatch(/expired/);
		expect(text()).not.toContain("didn't let");
		expect(env.navigate).not.toHaveBeenCalled();
	});

	it("rules out the automatic review for good when the page is hidden while it opens the link", () => {
		env.perpMetas = undefined;
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
		expect(readStoredOrderDraft()?.autoOpenBlocked).toBe(true);
	});

	const cases: Array<[string, () => string, RegExp]> = [
		["no link", () => "", /no order to show/],
		["a damaged link", () => "v=1&net=mainnet&c=0000", /incomplete/],
		["a checksum mismatch", () => `${encodeOrderFragment(draft())}0`, /incomplete/],
		["an unsupported version", () => signed([["v", "2"], ...baseEntries().slice(1)]), /different version/],
		["an invalid value", () => signed(baseEntries().filter(([name]) => name !== "side")), /value .* can't use/],
		["an expired link", () => encodeOrderFragment(draft({ expiresAt: Math.floor(NOW / 1000) - 120 })), /expired/],
		["a link from the future", () => encodeOrderFragment(draft({ expiresAt: Math.floor(NOW / 1000) + 3600 })), /clock/],
		["an unsupported market", () => encodeOrderFragment(draft({ market: "perp:ETH", assetId: 1 })), /don't support/],
	];

	for (const [name, fragment, message] of cases) {
		it(`explains ${name} without showing the link and forgets it`, () => {
			const value = fragment();
			if (value) storeOpenedOrderLink(value, NOW);
			render();
			expect(text()).toMatch(message);
			expect(text()).toContain("Go to trading");
			const link = container.querySelector('a[href="/"]');
			expect(link?.textContent).toBe("Go to trading");
			expect(link?.getAttribute("type")).toBeNull();
			if (value) expect(text()).not.toContain(value.slice(0, 12));
			expect(env.navigate).not.toHaveBeenCalled();
			expect(readStoredOrderDraft()).toBeNull();
		});
	}

	it("stops watching for the automatic review once the link turns out unusable", () => {
		storeOpenedOrderLink("v=1&garbage", NOW);
		expect(getAutoOpenWatch()).not.toBeNull();
		render();
		expect(text()).toMatch(/incomplete/);
		expect(getAutoOpenWatch()).toBeNull();
	});

	it("stops watching for the automatic review when the user stays on this network", () => {
		storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet" })), NOW);
		render("mainnet");
		expect(getAutoOpenWatch()).not.toBeNull();
		const stay = [...container.querySelectorAll("a")].find((node) => node.textContent === "Stay on Mainnet");
		expect(stay?.getAttribute("href")).toBe("/");
		expect(stay?.getAttribute("type")).toBeNull();
		act(() => stay?.click());
		expect(readStoredOrderDraft()).toBeNull();
		expect(getAutoOpenWatch()).toBeNull();
	});

	describe("a second link opened in the same tab", () => {
		function openSecond(fragment: string) {
			act(() => {
				storeOpenedOrderLink(fragment, NOW);
			});
		}

		it("replaces an error page and opens the new link", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft({ expiresAt: Math.floor(NOW / 1000) - 120 })), NOW);
			render();
			expect(text()).toMatch(/expired/);
			openSecond(encodeOrderFragment(draft()));
			expect(text()).not.toMatch(/expired/);
			expect(env.navigate).toHaveBeenCalledTimes(1);
			expect(readStoredOrderDraft()?.acceptedAt).toBe(NOW);
		});

		it("replaces a page still waiting for the market list without reporting a storage problem", () => {
			env.perpMetas = undefined;
			storeOpenedOrderLink(encodeOrderFragment(draft({ size: "0.02" })), NOW);
			render();
			expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
			openSecond(encodeOrderFragment(draft()));
			updateCatalog({
				perpMetas: [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])],
			});
			expect(text()).not.toContain("didn't let");
			expect(env.navigate).toHaveBeenCalledTimes(1);
			expect(readStoredOrderDraft()?.acceptedAt).toBe(NOW);
		});

		it("replaces the network choice with the new link", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet" })), NOW);
			render("mainnet");
			expect(text()).toContain("This order is for Testnet.");
			openSecond(encodeOrderFragment(draft()));
			expect(text()).not.toContain("This order is for Testnet.");
			expect(text()).not.toContain("didn't let");
			expect(env.navigate).toHaveBeenCalledTimes(1);
		});

		it("does not report a storage problem when an earlier page's action finds the new link stored", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet" })), NOW);
			render("mainnet");
			const button = [...container.querySelectorAll("button")].find((node) => node.textContent === "Switch to Testnet");
			act(() => {
				// The old button is clicked before React commits the replacement link.
				storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet", size: "0.03" })), NOW);
				button?.click();
			});
			expect(text()).not.toContain("didn't let");
			expect(env.setNetwork).not.toHaveBeenCalled();
		});
	});

	it("shows both networks and switches only on request", () => {
		storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet" })), NOW);
		render("mainnet");
		expect(text()).toContain("This order is for Testnet. You're on Mainnet.");
		expect(env.navigate).not.toHaveBeenCalled();
		expect(readStoredOrderDraft()).not.toBeNull();
		const button = [...container.querySelectorAll("button")].find((node) => node.textContent === "Switch to Testnet");
		act(() => button?.click());
		expect(env.setNetwork).toHaveBeenCalledWith("testnet");
		expect(readStoredOrderDraft()?.autoOpenBlocked).toBe(true);
	});

	describe("when this browser does not let the page keep the link", () => {
		const STORAGE_MESSAGE = "didn't let";

		function refuseWrites() {
			return vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("quota");
			});
		}

		it("says so instead of opening an earlier link", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft({ size: "0.02" })), NOW);
			refuseWrites();
			expect(storeOpenedOrderLink(encodeOrderFragment(draft()), NOW)).toBe(false);
			render();
			expect(text()).toContain(STORAGE_MESSAGE);
			expect(text()).toContain("and open the link again.");
			expect(env.navigate).not.toHaveBeenCalled();
		});

		it("stays on this page when the acceptance cannot be stored", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
			refuseWrites();
			render();
			expect(env.navigate).not.toHaveBeenCalled();
			expect(text()).toContain(STORAGE_MESSAGE);
		});

		it("does not switch networks when the manual-review ruling cannot be stored", () => {
			storeOpenedOrderLink(encodeOrderFragment(draft({ network: "testnet" })), NOW);
			render("mainnet");
			refuseWrites();
			const button = [...container.querySelectorAll("button")].find((node) => node.textContent === "Switch to Testnet");
			act(() => button?.click());
			expect(env.setNetwork).not.toHaveBeenCalled();
			expect(text()).toContain(STORAGE_MESSAGE);
		});
	});

	it("waits for the market list and offers Retry when it fails", () => {
		env.perpMetas = undefined;
		env.catalogStatus = "loading";
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
		updateCatalog({ catalogStatus: "error" });
		expect(text()).toContain("Couldn't load the market list");
		expect(readStoredOrderDraft()).not.toBeNull();
	});

	describe("a market list restored from an earlier visit", () => {
		const NEW_MARKET = encodeOrderFragment(draft({ market: "perp:NEWCOIN", assetId: 1 }));
		const OLD_LIST = [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])];
		const NEW_LIST = [
			catalogPerpMeta([
				{ name: "BTC", szDecimals: 5, maxLeverage: 40 },
				{ name: "NEWCOIN", szDecimals: 2, maxLeverage: 10 },
			]),
		];

		it("waits for the refresh instead of calling a newly listed market unsupported, then opens it", () => {
			env.perpMetas = OLD_LIST;
			env.catalogState = { canResolveNotFound: false, isStale: true, isRefreshing: true };
			storeOpenedOrderLink(NEW_MARKET, NOW);
			render();
			expect(text()).not.toContain("don't support");
			expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
			expect(readStoredOrderDraft()).not.toBeNull();
			updateCatalog({ perpMetas: NEW_LIST, catalogState: {} });
			expect(text()).not.toContain("didn't let");
			expect(env.navigate).toHaveBeenCalledTimes(1);
			expect(readStoredOrderDraft()?.acceptedAt).toBe(NOW);
		});

		it("offers Retry when the old list could not be refreshed, and keeps the link", () => {
			env.perpMetas = OLD_LIST;
			env.catalogState = { canResolveNotFound: false, isStale: true, error: new Error("offline") };
			storeOpenedOrderLink(NEW_MARKET, NOW);
			render();
			expect(text()).toContain("Couldn't load the market list");
			expect(text()).not.toContain("don't support");
			expect(readStoredOrderDraft()).not.toBeNull();
		});

		it("says the market is unsupported once the list is current", () => {
			env.perpMetas = OLD_LIST;
			storeOpenedOrderLink(NEW_MARKET, NOW);
			render();
			expect(text()).toContain("don't support");
			expect(readStoredOrderDraft()).toBeNull();
		});
	});

	it("offers Retry instead of calling a market unsupported when the list garbles its delisted flag", () => {
		for (const isDelisted of ["false", 0, {}]) {
			env.perpMetas = [
				catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40, isDelisted: isDelisted as never }]),
			];
			act(() => {
				storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
			});
			render();
			expect(text()).toContain("Retry");
			expect(text()).not.toContain("don't support");
			expect(env.navigate).not.toHaveBeenCalled();
			expect(readStoredOrderDraft()).not.toBeNull();
			env.refetchPerps.mockClear();
			env.refetchSpot.mockClear();
			act(() =>
				Array.from(document.querySelectorAll("button"))
					.find((b) => b.textContent === "Retry")
					?.click(),
			);
			expect(env.refetchPerps).toHaveBeenCalledTimes(1);
			expect(env.refetchSpot).toHaveBeenCalledTimes(1);
		}
		env.perpMetas = [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40, isDelisted: true }])];
		act(() => {
			storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		});
		render();
		expect(text()).toContain("don't support");
	});

	it("treats a malformed market list as unavailable instead of failing to render", () => {
		env.perpMetas = [{ collateralToken: 0 }];
		env.catalogState = { status: "error", canResolveNotFound: false, error: new Error("invalid") };
		storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		render();
		expect(text()).toContain("Couldn't load the market list");
		expect(text()).toContain("Retry");
		expect(env.navigate).not.toHaveBeenCalled();
		expect(readStoredOrderDraft()).not.toBeNull();
	});
});

describe("switching to the network an order link names", () => {
	it("opens the link again on the other public origin for manual review, without keeping this tab's copy", () => {
		storeOpenedOrderLink("v=1", NOW);
		const instance = readStoredOrderDraft()?.instance as string;
		const navigate = vi.fn();
		const setNetwork = vi.fn();
		switchToOrderLinkNetwork(
			"testnet",
			instance,
			"v=1",
			setNetwork,
			new URL(getPublicOrigin("mainnet")).hostname,
			navigate,
		);
		expect(setNetwork).not.toHaveBeenCalled();
		expect(navigate).toHaveBeenCalledWith(`${getPublicOrigin("testnet")}/agents/order?review=manual#v=1`);
		expect(readStoredOrderDraft()).toBeNull();
	});

	it("changes the network setting on any other host", () => {
		const setNetwork = vi.fn();
		switchToOrderLinkNetwork("testnet", "0123456789abcdef0123456789abcdef", "v=1", setNetwork, "localhost", vi.fn());
		expect(setNetwork).toHaveBeenCalledWith("testnet");
	});
});

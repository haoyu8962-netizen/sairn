// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { encodeOrderFragment, type OrderDraft } from "@sairn/hl-core/order-link";
import { IDBFactory } from "fake-indexeddb";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendAgentDraftCommand } from "@/components/agents/order-draft/agent-draft-commands";
import { AgentDraftHint } from "@/components/agents/order-draft/agent-draft-hint";
import { AgentDraftHost } from "@/components/agents/order-draft/agent-draft-host";
import { AgentDraftSurface } from "@/components/agents/order-draft/agent-draft-surface";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { prepareAgentDraftSubmit } from "@/lib/agents/agent-draft-submit";
import {
	type AgentDraftAutoOpenInput,
	getAgentDraftBridge,
	prepareAgentDraftOrder,
} from "@/lib/agents/order-draft-bridge";
import { watchOrderFormForAutoOpen } from "@/lib/agents/order-draft-form-watch";
import {
	isAutoOpenBlocked,
	readStoredOrderDraft,
	removeStoredOrderDraft,
	resetOrderDraftSessionForTests,
	storeOpenedOrderLink,
	updateStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import {
	type AgentDraftContext,
	getAgentDraft,
	getReplacedAgentDraft,
	setAgentDraft,
} from "@/stores/use-agent-draft-store";
import {
	getOrderEntryDraftResetToken,
	getOrderEntryFormSnapshot,
	getOrderFormAgentSource,
	getOrderFormGeneration,
	hasUserOrderInput,
	subscribeOrderEntryForm,
	useOrderEntryActions,
} from "@/stores/use-order-entry-store";
import { catalogPerpMeta } from "./harness/agent-draft-catalog";
import { installFakeLockManager } from "./harness/fake-lock-manager";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER_OWNER = "0x2222222222222222222222222222222222222222";
const DRAFT_ID = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";
const NOW = 1_800_000_000_000;

const env = vi.hoisted(() => ({
	owner: null as string | null,
	testnet: false,
	isResolving: false,
	routeMarketName: "BTC" as string | null,
	catalogReady: true,
	catalogState: {} as Record<string, unknown>,
	perpMetas: undefined as unknown,
	selectedMarket: null as Record<string, unknown> | null,
	orderStatus: {} as Record<string, unknown>,
	legal: { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } } as {
		data?: { acceptedTerms: boolean; userAllowed: boolean; canPerformActions: boolean };
		isError?: boolean;
	},
	geo: { isResolved: true, tradeRestricted: false, actionsBlocked: false },
	toastInfo: vi.fn(),
	navigate: vi.fn(),
	infoCalls: [] as Array<{ params: unknown; enabled: boolean }>,
}));

vi.mock("sonner", async (importOriginal) => {
	const actual = await importOriginal<typeof import("sonner")>();
	return { ...actual, toast: Object.assign(vi.fn(), actual.toast, { info: env.toastInfo }) };
});
vi.mock("@sairn/hl-react", () => ({
	useInfo: (_method: string, params: unknown, options: { enabled: boolean }) => {
		env.infoCalls.push({ params, enabled: options.enabled });
		return env.orderStatus;
	},
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({
		clientKey: env.owner ?? "disconnected",
		sessionMode: env.owner ? "wallet" : "disconnected",
	}),
	useLegalStatus: () => env.legal,
	useMarketsInfo: () => ({
		getMarketByName: (name: string) => (name === "BTC" ? { assetId: 0, name: "BTC" } : undefined),
		getMarketInfo: () => undefined,
	}),
	useSelectedMarketInfo: () => ({ data: env.selectedMarket }),
}));
vi.mock("@/lib/hyperliquid/markets", async () => {
	const { AUTHORITATIVE_CATALOG_STATE, catalogPerpMeta, catalogSpotMeta } = await import(
		"./harness/agent-draft-catalog"
	);
	return {
		useMarkets: () => ({
			catalogState: env.catalogReady
				? { ...AUTHORITATIVE_CATALOG_STATE, ...env.catalogState }
				: { ...AUTHORITATIVE_CATALOG_STATE, status: "loading", canResolveNotFound: false },
			catalogQueries: {
				allPerpMetas: {
					data: env.catalogReady
						? (env.perpMetas ?? [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40 }])])
						: undefined,
				},
				spotMeta: { data: catalogSpotMeta([{ name: "USDC", index: 0, szDecimals: 8 }]) },
			},
		}),
	};
});
vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: env.routeMarketName,
		marketName: env.routeMarketName,
		scope: "perp",
		setScope: vi.fn(),
	}),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	useNavigate: () => env.navigate,
	useLocation: () => ({ pathname: `/trade/${env.routeMarketName}` }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	useIsTestnet: () => env.testnet,
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isResolving: env.isResolving }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => env.geo,
}));

function liveBtc(markPx = "100000", midPx = "100000") {
	return {
		assetId: 0,
		name: "BTC",
		kind: "perp",
		markPx,
		midPx,
		markPriceStatus: "success",
		markPriceReceivedAt: NOW,
		midPriceReceivedAt: NOW,
	};
}

function draft(patch: Partial<OrderDraft> = {}): OrderDraft {
	return {
		network: "mainnet",
		market: "perp:BTC",
		assetId: 0,
		side: "buy",
		type: "limit",
		tif: "Gtc",
		reduceOnly: false,
		size: "0.01",
		limitPrice: "99000",
		takeProfit: "110000",
		stopLoss: "95000",
		expiresAt: Math.floor(NOW / 1000) + 300,
		id: DRAFT_ID,
		...patch,
	};
}

function acceptLink(linkDraft: OrderDraft = draft(), options: { autoOpenBlocked?: boolean } = {}): string {
	let instance = "";
	act(() => {
		storeOpenedOrderLink(encodeOrderFragment(linkDraft), NOW, options);
		instance = readStoredOrderDraft()?.instance as string;
		updateStoredOrderDraft(instance, { acceptedAt: NOW, expiresAt: linkDraft.expiresAt * 1000 });
	});
	return instance;
}

function answered(data: unknown, patch: Record<string, unknown> = {}) {
	return {
		data,
		isSuccess: true,
		isError: false,
		fetchStatus: "idle",
		dataUpdatedAt: NOW + 1,
		errorUpdatedAt: 0,
		refetch: vi.fn(),
		...patch,
	};
}

const UNUSED = { status: "unknownOid" };
const PENDING_QUERY = {
	data: undefined,
	isSuccess: false,
	isError: false,
	fetchStatus: "fetching",
	dataUpdatedAt: 0,
	errorUpdatedAt: 0,
	refetch: vi.fn(),
};

let actions: ReturnType<typeof useOrderEntryActions>;
let navigateToMarket: ReturnType<typeof useMarketNavigation>;

function Probe({ ready = true }: { ready?: boolean }) {
	actions = useOrderEntryActions();
	navigateToMarket = useMarketNavigation();
	useEffect(() => watchOrderFormForAutoOpen(), []);
	return (
		<>
			<AgentDraftHost orderEntryDraftReady={ready} />
			<AgentDraftHint variant="desktop" />
		</>
	);
}

describe("AI draft on the trade page", () => {
	let root: Root;
	let container: HTMLDivElement;
	let restoreLocks: () => void;

	function render() {
		act(() => root.render(<Probe />));
	}

	function hintText(): string {
		return document.querySelector('[data-slot="agent-draft-hint"]')?.textContent ?? "";
	}

	function pressHint(name: string) {
		const button = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="agent-draft-hint"] button')].find(
			(candidate) => candidate.textContent === name,
		);
		if (!button) throw new Error(`Missing ${name}`);
		act(() => button.click());
	}

	function setVisibility(state: "visible" | "hidden") {
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
	}

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.spyOn(Date, "now").mockReturnValue(NOW);
		restoreLocks = installFakeLockManager();
		sessionStorage.clear();
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		resetOrderDraftSessionForTests();
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
		env.owner = OWNER;
		env.testnet = false;
		env.isResolving = false;
		env.routeMarketName = "BTC";
		env.catalogReady = true;
		env.catalogState = {};
		env.perpMetas = undefined;
		env.selectedMarket = liveBtc();
		env.orderStatus = answered(UNUSED);
		env.legal = { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } };
		env.geo = { isResolved: true, tradeRestricted: false, actionsBlocked: false };
		env.toastInfo.mockReset();
		env.navigate.mockReset();
		env.infoCalls = [];
		setAgentDraft(null);
		container = document.createElement("div");
		document.body.append(container);
		root = createI18nRoot(container);
		act(() => root.render(<Probe ready={false} />));
		act(() => {
			actions.resetFormForMarket("perp:BTC");
			actions.resetForm();
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		restoreLocks();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("fills side, type, size, limit price, time in force and TP/SL, never leverage or margin", () => {
		acceptLink();
		render();
		expect(getOrderEntryFormSnapshot()).toMatchObject({
			side: "buy",
			orderType: "limit",
			sizeMode: "base",
			size: "0.01",
			limitPrice: "99000",
			tif: "Gtc",
			reduceOnly: false,
			tpSlEnabled: true,
			tpPrice: "110000",
			slPrice: "95000",
		});
		expect(getAgentDraft()).toMatchObject({ id: DRAFT_ID, phase: "filled", idStatus: "unused", account: OWNER });
		expect(hintText()).toContain("AI draft");
		expect(env.infoCalls.at(-1)).toEqual({ params: { user: OWNER, oid: DRAFT_ID }, enabled: true });
	});

	it("fills a notional draft in the quote unit", () => {
		acceptLink(draft({ size: undefined, notional: "250", type: "market", limitPrice: undefined, tif: undefined }));
		render();
		expect(getOrderEntryFormSnapshot()).toMatchObject({ orderType: "market", sizeMode: "quote", size: "250" });
	});

	it("waits for the order entry draft and the market before doing anything", () => {
		acceptLink();
		act(() => root.render(<Probe ready={false} />));
		expect(getAgentDraft()).toBeNull();
		env.selectedMarket = null;
		render();
		expect(getAgentDraft()).toBeNull();
		env.selectedMarket = liveBtc();
		render();
		expect(getAgentDraft()?.phase).toBe("filled");
	});

	describe("the market list behind the draft check", () => {
		const DELISTED_BTC = [catalogPerpMeta([{ name: "BTC", szDecimals: 5, maxLeverage: 40, isDelisted: true }])];

		it("waits instead of calling the market unsupported while the list is not current, then fills", () => {
			acceptLink();
			env.perpMetas = DELISTED_BTC;
			env.catalogState = { canResolveNotFound: false, isStale: true, isRefreshing: true };
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).not.toBeNull();
			expect(env.toastInfo).not.toHaveBeenCalled();
			env.perpMetas = undefined;
			env.catalogState = {};
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
		});

		it("calls the market unsupported once the list is current", () => {
			acceptLink();
			env.perpMetas = DELISTED_BTC;
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).toBeNull();
			expect(env.toastInfo).toHaveBeenCalledWith(expect.stringContaining("don't support"), expect.anything());
		});

		it("waits on a malformed list without failing", () => {
			acceptLink();
			env.perpMetas = [{ collateralToken: 0 }];
			env.catalogState = { status: "error", canResolveNotFound: false, error: new Error("invalid") };
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).not.toBeNull();
		});
	});

	it("waits for live prices instead of filling against a stale reference", () => {
		acceptLink();
		env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: NOW - 60_000, midPriceReceivedAt: NOW - 60_000 };
		render();
		expect(getAgentDraft()).toBeNull();
		expect(readStoredOrderDraft()).not.toBeNull();
		env.selectedMarket = liveBtc();
		render();
		expect(getAgentDraft()?.phase).toBe("filled");
	});

	it("refuses a limit price too far from the market and says by how much", () => {
		acceptLink(draft({ side: "sell", limitPrice: "50000", takeProfit: undefined, stopLoss: undefined }));
		render();
		expect(getAgentDraft()).toBeNull();
		expect(readStoredOrderDraft()).toBeNull();
		expect(getOrderEntryFormSnapshot().size).toBe("");
		expect(env.toastInfo.mock.calls[0][0]).toMatch(/This price is .*% from the market price/);
	});

	describe("the link in session storage", () => {
		it("is removed as soon as the form is filled, so a reload holds neither the form nor the draft", () => {
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(readStoredOrderDraft()).toBeNull();
			act(() => root.unmount());
			act(() => setAgentDraft(null));
			act(() => actions.resetFormForMarket("perp:ETH"));
			act(() => actions.resetFormForMarket("perp:BTC"));
			root = createI18nRoot(container);
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("is kept while the page waits for sign-in, and fills after it", () => {
			env.owner = null;
			env.isResolving = true;
			acceptLink();
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).not.toBeNull();
			env.isResolving = false;
			env.owner = OWNER;
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(readStoredOrderDraft()).toBeNull();
		});

		it("fills a link that was valid when opened, whenever the confirmation page accepted it", () => {
			const later = NOW + 340_000;
			vi.spyOn(Date, "now").mockReturnValue(later);
			const linkDraft = draft();
			act(() => {
				storeOpenedOrderLink(encodeOrderFragment(linkDraft), NOW);
				const instance = readStoredOrderDraft()?.instance as string;
				updateStoredOrderDraft(instance, { acceptedAt: later, expiresAt: linkDraft.expiresAt * 1000 });
			});
			env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: later, midPriceReceivedAt: later };
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
		});

		const earlyReaders: Array<[string, (instance: string) => void]> = [
			["the review-ruling check", (instance) => isAutoOpenBlocked(instance)],
			[
				"the form watch",
				() => {
					const stop = watchOrderFormForAutoOpen();
					act(() => actions.setSize("2"));
					stop();
				},
			],
		];
		for (const [name, read] of earlyReaders) {
			it(`still says why it was dropped past its retention when ${name} read it before the host`, () => {
				const linkDraft = draft();
				act(() => root.unmount());
				const instance = acceptLink(linkDraft);
				vi.mocked(Date.now).mockReturnValue(linkDraft.expiresAt * 1000 + 12 * 60 * 60 * 1000 + 1);
				read(instance);
				expect(readStoredOrderDraft()).not.toBeNull();
				root = createI18nRoot(container);
				render();
				expect(readStoredOrderDraft()).toBeNull();
				expect(getAgentDraft()).toBeNull();
				expect(env.toastInfo.mock.calls.map((call) => call[0])).toEqual([
					expect.stringContaining("more than 12 hours past its expiry"),
				]);
			});
		}

		it("is dropped twelve hours after the draft's expiry even while it was never filled", () => {
			const linkDraft = draft();
			acceptLink(linkDraft, {});
			env.selectedMarket = null;
			render();
			expect(readStoredOrderDraft()).not.toBeNull();
			vi.mocked(Date.now).mockReturnValue(linkDraft.expiresAt * 1000 + 12 * 60 * 60 * 1000 + 1);
			render();
			expect(readStoredOrderDraft()).toBeNull();
			expect(getAgentDraft()).toBeNull();
			expect(env.toastInfo.mock.calls.at(-1)?.[0]).toContain("more than 12 hours past its expiry");
		});

		it("keeps a filled draft until it can no longer be claimed, then says so and sends nothing", () => {
			const linkDraft = draft();
			acceptLink(linkDraft);
			render();
			const identity = () => ({ network: "Mainnet", accountAddress: OWNER }) as const;
			vi.mocked(Date.now).mockReturnValue(linkDraft.expiresAt * 1000 + 12 * 60 * 60 * 1000);
			expect(prepareAgentDraftSubmit(identity)).toMatchObject({ clientOrderId: DRAFT_ID });
			vi.mocked(Date.now).mockReturnValue(linkDraft.expiresAt * 1000 + 12 * 60 * 60 * 1000 + 1);
			env.toastInfo.mockReset();
			act(() => {
				expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
			});
			expect(env.toastInfo.mock.calls[0][0]).toContain("more than 12 hours past its expiry");
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "ended", endReason: "expired" });
			expect(hintText()).toContain("more than 12 hours past its expiry");
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
		});

		it("never fills an unaccepted record", () => {
			act(() => {
				storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
			});
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).toBeNull();
		});
	});

	describe("the price reminder ten minutes after the draft was written", () => {
		afterEach(() => {
			vi.useRealTimers();
		});

		function advance(minutes: number) {
			vi.mocked(Date.now).mockReturnValue(NOW + minutes * 60_000);
			act(() => {
				vi.advanceTimersByTime(30_000);
			});
		}

		it("adds it to an offered draft that waits for Fill in or Ignore, with the same buttons", () => {
			vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
			act(() => actions.setSize("3"));
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("offered");
			advance(4);
			expect(hintText()).toBe("Received an AI draftFill inIgnore");
			advance(7);
			expect(hintText()).toBe("Received an AI draft from 12 min ago. Check the prices.Fill inIgnore");
			expect(getOrderEntryFormSnapshot().size).toBe("3");
			const later = NOW + 7 * 60_000;
			env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: later, midPriceReceivedAt: later };
			pressHint("Fill in");
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(hintText()).toBe("AI draft from 12 min ago. Check the prices.Clear");
		});

		it("adds it to a filled draft", () => {
			vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
			acceptLink();
			render();
			expect(hintText()).toBe("AI draftClear");
			advance(4);
			expect(hintText()).toBe("AI draftClear");
			advance(7);
			expect(hintText()).toBe("AI draft from 12 min ago. Check the prices.Clear");
		});
	});

	describe("what counts as the user's input", () => {
		it("does not overwrite what the user typed and offers Fill in and Ignore", () => {
			act(() => actions.setSize("3"));
			acceptLink();
			render();
			expect(getOrderEntryFormSnapshot().size).toBe("3");
			expect(getAgentDraft()?.phase).toBe("offered");
			expect(hintText()).toContain("Received an AI draft");
			pressHint("Fill in");
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(readStoredOrderDraft()).toBeNull();
		});

		const laterEdits: Array<[string, () => void]> = [
			["size", () => actions.setSize("0.07")],
			["side", () => actions.setSide("sell")],
			["order type", () => actions.setOrderType("market")],
			["size unit", () => actions.setSizeMode("quote")],
		];
		for (const [name, edit] of laterEdits) {
			it(`withdraws a Fill in that waited for prices when the user then changed the ${name}`, () => {
				act(() => actions.setSize("0.05"));
				acceptLink();
				render();
				expect(getAgentDraft()?.phase).toBe("offered");
				env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: NOW - 60_000, midPriceReceivedAt: NOW - 60_000 };
				pressHint("Fill in");
				render();
				expect(getAgentDraft()?.fillRequested).toBe(true);
				act(edit);
				const edited = getOrderEntryFormSnapshot();
				env.selectedMarket = liveBtc();
				render();
				expect(getOrderEntryFormSnapshot()).toEqual(edited);
				expect(getAgentDraft()).toMatchObject({ phase: "offered", fillRequested: false });
				expect(hintText()).toContain("Fill in");
				pressHint("Fill in");
				render();
				expect(getAgentDraft()?.phase).toBe("filled");
				expect(getOrderEntryFormSnapshot().size).toBe("0.01");
			});
		}

		it("drops the offer and keeps the user's input when Ignore is pressed", () => {
			act(() => actions.setSize("3"));
			acceptLink();
			render();
			pressHint("Ignore");
			expect(getOrderEntryFormSnapshot().size).toBe("3");
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).toBeNull();
		});

		const edits: Array<[string, () => void]> = [
			["TWAP duration", () => actions.setTwapMinutes(90)],
			["scale levels", () => actions.setScaleLevels(7)],
			["scale skew", () => actions.setScaleSkew("2")],
			["time in force", () => actions.setTif("Ioc")],
			["TWAP randomize", () => actions.setTwapRandomize(false)],
			["TWAP advanced settings", () => actions.setTwapAdvancedEnabled(true)],
		];
		for (const [name, edit] of edits) {
			it(`treats a changed ${name} as input the draft must not overwrite`, () => {
				act(edit);
				expect(hasUserOrderInput()).toBe(true);
				acceptLink();
				render();
				expect(getAgentDraft()?.phase).toBe("offered");
			});
		}

		it("does not count the prefilled mid price or the remembered side, type and size unit", () => {
			act(() => {
				actions.setSide("sell");
				actions.setOrderType("limit");
				actions.setSizeMode("quote");
				actions.setLimitPriceFromPrefill("perp:BTC", "100000");
			});
			expect(hasUserOrderInput()).toBe(false);
			act(() => actions.setLimitPrice("100001"));
			expect(hasUserOrderInput()).toBe(true);
		});
	});

	it("does not fill a draft written for another account and names it shortened", () => {
		acceptLink(draft({ account: OTHER_OWNER }));
		render();
		expect(getOrderEntryFormSnapshot().size).toBe("");
		expect(getAgentDraft()?.phase).toBe("account-mismatch");
		expect(hintText()).toContain("0x2222…2222");
		expect(hintText()).not.toContain(OTHER_OWNER);
	});

	describe("a draft for another account once the user signs out", () => {
		const THIRD_OWNER = "0x3333333333333333333333333333333333333333";

		function signedOut() {
			env.owner = null;
			env.isResolving = false;
			render();
		}

		function expectWaiting() {
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(readStoredOrderDraft()).not.toBeNull();
			expect(hintText()).toContain("0x1111…1111");
		}

		function mismatchThenSignOut() {
			env.owner = OTHER_OWNER;
			acceptLink(draft({ account: OWNER }));
			render();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			signedOut();
		}

		it("keeps waiting for the named account instead of filling while signed out", () => {
			mismatchThenSignOut();
			expectWaiting();
			expect(hintText()).toContain("Connect that account");
			expect(hintText()).not.toContain("signed in as");
		});

		it("still waits after a reload or a sign-in redirect", () => {
			mismatchThenSignOut();
			act(() => root.unmount());
			resetOrderDraftSessionForTests();
			act(() => setAgentDraft(null));
			root = createI18nRoot(container);
			render();
			expectWaiting();
		});

		it("fills once the named account signs in", () => {
			mismatchThenSignOut();
			env.owner = OWNER;
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
		});

		it("names the account again when a third account signs in", () => {
			mismatchThenSignOut();
			env.owner = THIRD_OWNER;
			render();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(hintText()).toContain("0x3333…3333");
		});

		it("still fills while signed out when no other account was ever seen", () => {
			env.owner = null;
			acceptLink(draft({ account: OWNER }));
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
		});
	});

	describe("the draft ID check", () => {
		it("waits while the exchange is asked whether the ID was used, and ends the draft when it was", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			expect(getAgentDraft()).toBeNull();
			env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "filled" } });
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).toBeNull();
			expect(env.toastInfo.mock.calls[0][0]).toContain("already submitted");
		});

		const unreadableAnswers: Array<[string, unknown]> = [
			["without its order", { status: "order" }],
			["with an empty order", { status: "order", order: {} }],
			["as an array", []],
			["without the order's status", { status: "order", order: { order: { cloid: DRAFT_ID } } }],
			["with a status that is not text", { status: "order", order: { order: { cloid: DRAFT_ID }, status: 5 } }],
			["with an empty status", { status: "order", order: { order: { cloid: DRAFT_ID }, status: "" } }],
			["without the order itself", { status: "order", order: { status: "filled" } }],
			[
				"about another order",
				{ status: "order", order: { order: { cloid: `0x${"f".repeat(32)}` }, status: "filled" } },
			],
			["as null", null],
		];
		for (const [name, unreadable] of unreadableAnswers) {
			it(`keeps the draft for a retry when the first check answers ${name}`, () => {
				env.orderStatus = answered(unreadable);
				acceptLink();
				expect(() => render()).not.toThrow();
				expect(getAgentDraft()?.phase).toBe("check-failed");
				expect(getOrderEntryFormSnapshot().size).toBe("");
				pressHint("Retry");
				expect((env.orderStatus.refetch as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
				env.orderStatus = answered(UNUSED, { dataUpdatedAt: NOW + 2 });
				render();
				expect(getAgentDraft()?.phase).toBe("filled");
			});

			it(`keeps a filled draft's form when a later check answers ${name}`, () => {
				acceptLink();
				render();
				env.orderStatus = answered(unreadable, { dataUpdatedAt: NOW + 2 });
				expect(() => render()).not.toThrow();
				expect(getAgentDraft()).toMatchObject({ phase: "filled", idStatus: "failed" });
				expect(getOrderEntryFormSnapshot().size).toBe("0.01");
				expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
			});
		}

		it("names a known order status and falls back to plain words for one it does not know", () => {
			env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "canceled" } });
			acceptLink();
			render();
			expect(env.toastInfo.mock.calls[0][0]).toBe(
				"This AI draft was already submitted (Canceled). Check your orders first.",
			);
			env.toastInfo.mockReset();
			env.orderStatus = answered({
				status: "order",
				order: { order: { cloid: DRAFT_ID }, status: "someStatusFromTheFuture" },
			});
			acceptLink();
			expect(() => render()).not.toThrow();
			expect(getAgentDraft()).toBeNull();
			const notice = String(env.toastInfo.mock.calls[0][0]);
			expect(notice).toBe("This AI draft was already submitted. Check your orders first.");
		});

		it("treats a failed check as unknown, not unused, and retries on request", () => {
			env.orderStatus = { ...PENDING_QUERY, fetchStatus: "idle", isError: true, errorUpdatedAt: NOW + 1 };
			acceptLink();
			render();
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(getAgentDraft()?.phase).toBe("check-failed");
			pressHint("Retry");
			expect((env.orderStatus.refetch as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
		});

		it("does not reuse an earlier unused answer once a refresh failed or while it runs", () => {
			env.orderStatus = answered(UNUSED, { isSuccess: false, isError: true, errorUpdatedAt: NOW + 2 });
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("check-failed");
			env.orderStatus = answered(UNUSED, { fetchStatus: "fetching" });
			render();
			expect(getAgentDraft()?.phase).toBe("check-failed");
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("does not count an answer fetched before this check started", () => {
			env.orderStatus = answered(UNUSED, { dataUpdatedAt: NOW - 1 });
			acceptLink();
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("blocks the filled draft's review when a refresh starts or fails after the fill", () => {
			acceptLink();
			render();
			expect(getAgentDraft()?.idStatus).toBe("unused");
			env.orderStatus = answered(UNUSED, { fetchStatus: "fetching" });
			render();
			expect(getAgentDraft()?.idStatus).toBe("checking");
			env.orderStatus = answered(UNUSED, { isSuccess: false, isError: true, errorUpdatedAt: NOW + 2 });
			render();
			expect(getAgentDraft()?.idStatus).toBe("failed");
			expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
		});

		it("ends the draft when this browser already claimed or submitted its ID", () => {
			for (const state of ["submitted", "pending"]) {
				sessionStorage.clear();
				localStorage.setItem(
					"agents-draft-claims-v1",
					JSON.stringify({ [`${OWNER}:${DRAFT_ID}`]: { token: "t", state, expiresAt: NOW + 300_000 } }),
				);
				acceptLink();
				render();
				expect(getAgentDraft()).toBeNull();
				expect(readStoredOrderDraft()).toBeNull();
			}
		});
	});

	describe("ending the draft", () => {
		it("fills while signed out and ends the draft when the user signs in to another account", () => {
			env.owner = null;
			acceptLink(draft({ account: OWNER }));
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			env.owner = OTHER_OWNER;
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("ends the draft on an account switch", () => {
			acceptLink();
			render();
			env.owner = OTHER_OWNER;
			render();
			expect(getAgentDraft()).toBeNull();
			expect(env.toastInfo).toHaveBeenCalledWith(
				"The account changed, so the AI draft was cleared.",
				expect.anything(),
			);
		});

		it("ends the draft on a network switch", () => {
			acceptLink();
			render();
			env.testnet = true;
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("ends the draft through the bridge when the form is reset", () => {
			acceptLink();
			render();
			expect(getAgentDraftBridge()).not.toBeNull();
			act(() => actions.resetForm());
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("ends the draft when the market changes and never fills it into the new market", () => {
			acceptLink();
			render();
			act(() => actions.resetFormForMarket("perp:ETH"));
			env.routeMarketName = "ETH";
			env.selectedMarket = { ...liveBtc(), assetId: 1, name: "ETH" };
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("says why when a market change ends a filled draft, but not when the user resets the form", () => {
			acceptLink();
			render();
			env.toastInfo.mockReset();
			act(() => actions.resetForm());
			render();
			expect(getAgentDraft()).toBeNull();
			expect(env.toastInfo).not.toHaveBeenCalled();
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			act(() => actions.resetFormForMarket("perp:ETH"));
			expect(getAgentDraft()).toBeNull();
			expect(env.toastInfo.mock.calls.at(-1)?.[0]).toBe("The market changed, so the AI draft was cleared.");
		});

		it("says why when the page moved to another market before the draft was filled", () => {
			acceptLink();
			env.routeMarketName = "ETH";
			env.selectedMarket = { ...liveBtc(), assetId: 1, name: "ETH" };
			render();
			expect(readStoredOrderDraft()).toBeNull();
			expect(env.toastInfo.mock.calls.at(-1)?.[0]).toBe("The market changed, so the AI draft was cleared.");
		});

		it("clears the form it filled with Clear", () => {
			acceptLink();
			render();
			pressHint("Clear");
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("replaces a filled draft with a newer opening and clears what the old one filled", () => {
			const first = acceptLink();
			render();
			expect(getAgentDraft()?.instance).toBe(first);
			const second = acceptLink(draft({ size: "0.02" }));
			render();
			expect(getAgentDraft()).toMatchObject({ instance: second, phase: "filled" });
			expect(getOrderEntryFormSnapshot().size).toBe("0.02");
		});
	});

	describe("a market change through the trade page's market navigation", () => {
		const MARKET_CHANGED = "The market changed, so the AI draft was cleared.";

		function onEth() {
			env.routeMarketName = "ETH";
			env.selectedMarket = { ...liveBtc(), assetId: 1, name: "ETH" };
		}

		const phases: Array<[string, string, () => void]> = [
			[
				"offered",
				"offered",
				() => {
					act(() => actions.setSize("3"));
					acceptLink();
					render();
				},
			],
			[
				"waiting after Fill in",
				"offered",
				() => {
					act(() => actions.setSize("0.05"));
					acceptLink();
					render();
					env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: NOW - 60_000, midPriceReceivedAt: NOW - 60_000 };
					pressHint("Fill in");
					render();
					expect(getAgentDraft()?.fillRequested).toBe(true);
				},
			],
			[
				"waiting for the named account",
				"account-mismatch",
				() => {
					acceptLink(draft({ account: OTHER_OWNER }));
					render();
				},
			],
			[
				"waiting after a failed ID check",
				"check-failed",
				() => {
					env.orderStatus = { ...PENDING_QUERY, fetchStatus: "idle", isError: true, errorUpdatedAt: NOW + 1 };
					acceptLink();
					render();
				},
			],
			[
				"filled",
				"filled",
				() => {
					acceptLink();
					render();
				},
			],
			[
				"filled and edited",
				"filled",
				() => {
					acceptLink();
					render();
					act(() => actions.setSize("0.02"));
					render();
				},
			],
		];

		for (const [name, phase, reach] of phases) {
			it(`says why it ends a draft ${name}, reset first and moved second as the selector does`, () => {
				reach();
				expect(getAgentDraft()?.phase).toBe(phase);
				env.toastInfo.mockReset();
				act(() => navigateToMarket("ETH"));
				expect(env.navigate).toHaveBeenCalledTimes(1);
				act(() => actions.resetFormForMarket("perp:ETH"));
				onEth();
				render();
				expect(getAgentDraft()).toBeNull();
				expect(readStoredOrderDraft()).toBeNull();
				expect(getOrderEntryFormSnapshot().size).toBe("");
				expect(env.toastInfo.mock.calls.map((call) => call[0])).toEqual([MARKET_CHANGED]);
				act(() => actions.resetFormForMarket("perp:BTC"));
				env.routeMarketName = "BTC";
				env.selectedMarket = liveBtc();
				render();
				expect(getAgentDraft()).toBeNull();
				expect(getOrderEntryFormSnapshot().size).toBe("");
			});

			it(`says why it ends a draft ${name} when the market changed while the trade page was away`, () => {
				reach();
				expect(getAgentDraft()?.phase).toBe(phase);
				env.toastInfo.mockReset();
				act(() => root.unmount());
				expect(getAgentDraftBridge()).toBeNull();
				act(() => navigateToMarket("ETH"));
				act(() => actions.resetFormForMarket("perp:ETH"));
				onEth();
				root = createI18nRoot(container);
				render();
				expect(getAgentDraft()).toBeNull();
				expect(readStoredOrderDraft()).toBeNull();
				expect(env.toastInfo.mock.calls.map((call) => call[0])).toEqual([MARKET_CHANGED]);
			});
		}

		it("stays quiet when the user moves to the market the page is already on", () => {
			acceptLink();
			render();
			act(() => navigateToMarket("BTC", undefined, { displayedContent: "trade" }));
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			expect(env.toastInfo).not.toHaveBeenCalled();
		});
	});

	describe("settling a submission of one opening", () => {
		function filledContext(instance: string): AgentDraftContext {
			return {
				id: DRAFT_ID,
				instance,
				draftedAt: NOW,
				expiresAt: NOW + 300_000,
				network: "mainnet",
				account: OWNER,
				draftAccount: null,
				marketIdentity: "perp:BTC",
				assetId: 0,
				phase: "filled",
				idStatus: "unused",
				autoOpen: "done",
				autoOpenGate: "never",
				fill: {
					side: "buy",
					orderType: "market",
					sizeMode: "base",
					size: "0.01",
					limitPrice: "",
					tif: "Gtc",
					reduceOnly: false,
					tpSlEnabled: false,
					tpPrice: "",
					slPrice: "",
				},
				fillSignature: null,
				formGeneration: getOrderFormGeneration(),
			};
		}

		const duringCheck: Array<[string, () => void]> = [
			["the form is cleared", () => actions.resetForm()],
			["the market changes", () => actions.resetFormForMarket("perp:ETH")],
			["a newer link replaces the draft", () => setAgentDraft(filledContext("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"))],
			["the draft ends", () => setAgentDraft({ ...filledContext("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), phase: "ended" })],
		];
		for (const [name, change] of duringCheck) {
			it(`claims nothing when ${name} while the exchange is asked about the draft ID`, async () => {
				act(() => root.render(null));
				const context = filledContext("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
				act(() => actions.fillOrderForm(context.fill, context.instance));
				setAgentDraft(context);
				const forced = prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }));
				if (!forced || forced === "blocked") throw new Error("expected a forced review");
				const info = {
					orderStatus: vi.fn(async () => {
						act(change);
						return { status: "unknownOid" };
					}),
				};
				expect(await forced.claimClientOrderId?.({ network: "Mainnet", info })).toBeNull();
				expect(info.orderStatus).toHaveBeenCalledTimes(1);
				expect(localStorage.getItem("agents-draft-claims-v1")).toBeNull();
			});
		}

		it("asks nothing and claims nothing for a review on another network", async () => {
			act(() => root.render(null));
			const context = filledContext("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
			act(() => actions.fillOrderForm(context.fill, context.instance));
			setAgentDraft(context);
			const forced = prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }));
			if (!forced || forced === "blocked") throw new Error("expected a forced review");
			const info = { orderStatus: vi.fn(async () => ({ status: "unknownOid" })) };
			expect(await forced.claimClientOrderId?.({ network: "Testnet", info })).toBeNull();
			expect(info.orderStatus).not.toHaveBeenCalled();
		});

		for (const handedOff of [true, false]) {
			it(`leaves a newer opening alone when the earlier one settles with handedOff ${handedOff}`, async () => {
				act(() => root.render(null));
				const earlier = filledContext("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
				act(() => actions.fillOrderForm(earlier.fill, earlier.instance));
				setAgentDraft(earlier);
				const forced = prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }));
				if (!forced || forced === "blocked") throw new Error("expected a forced review");
				storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
				const newer = readStoredOrderDraft()?.instance as string;
				setAgentDraft(filledContext(newer));
				const info = { orderStatus: vi.fn(async () => ({ status: "unknownOid" })) };
				expect(await forced.claimClientOrderId?.({ network: "Mainnet", info })).toBeNull();
				expect(info.orderStatus).not.toHaveBeenCalled();
				forced.onSettled?.({ handedOff });
				expect(getAgentDraft()).toMatchObject({ instance: newer, phase: "filled" });
				expect(readStoredOrderDraft()?.instance).toBe(newer);
				removeStoredOrderDraft(newer);
			});
		}
	});

	describe("automatic review gate", () => {
		it("becomes ready only once the account, terms, region and ID check allow it", () => {
			env.legal = {};
			acceptLink();
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("wait");
			env.legal = { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } };
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("ready");
		});

		it("never opens by itself when terms are not accepted", () => {
			env.legal = { data: { acceptedTerms: false, userAllowed: true, canPerformActions: false } };
			acceptLink();
			render();
			expect(getAgentDraft()).toMatchObject({ autoOpenGate: "never", autoOpen: "done" });
		});

		it("never opens by itself in a restricted region", () => {
			env.geo = { isResolved: true, tradeRestricted: true, actionsBlocked: true };
			acceptLink();
			render();
			expect(getAgentDraft()).toMatchObject({ autoOpenGate: "never", autoOpen: "done" });
		});

		it("never opens by itself once the user edits the filled form", () => {
			env.legal = {};
			acceptLink();
			render();
			act(() => actions.setSize("0.02"));
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
			act(() => actions.setSize("0.01"));
			env.legal = { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } };
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
		});

		it("never opens by itself after the user switched to the draft's account", () => {
			env.owner = OTHER_OWNER;
			acceptLink(draft({ account: OWNER }));
			render();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			env.owner = OWNER;
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never", autoOpen: "done" });
		});

		it("never opens by itself when the page was hidden while the draft waited for its checks", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			setVisibility("hidden");
			setVisibility("visible");
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});

		it("never opens by itself after a sign-in", () => {
			env.owner = null;
			acceptLink();
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
			env.owner = OWNER;
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
		});

		it("never opens by itself after Fill in, a network switch or another dialog", () => {
			act(() => actions.setSize("3"));
			acceptLink();
			render();
			pressHint("Fill in");
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
			act(() => setAgentDraft(null));
			act(() => actions.resetForm());
			acceptLink(draft(), { autoOpenBlocked: true });
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
			act(() => setAgentDraft(null));
			act(() => actions.resetForm());
			const dialog = document.createElement("div");
			dialog.setAttribute("role", "dialog");
			document.body.append(dialog);
			acceptLink();
			render();
			dialog.remove();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
		});
	});
	it("says why when a link the confirmation page had not accepted yet is dropped", () => {
		act(() => {
			storeOpenedOrderLink(encodeOrderFragment(draft()), NOW);
		});
		render();
		expect(readStoredOrderDraft()).toBeNull();
		expect(getAgentDraft()).toBeNull();
		expect(env.toastInfo.mock.calls.map(([message]) => message)).toEqual([
			"The order link hadn't finished opening, so nothing was filled in. Open the link again.",
		]);
	});

	describe("a prefilled price left behind by another market", () => {
		it("counts the user's price as input after a market change even when it equals the old prefill", () => {
			act(() => {
				actions.resetFormForMarket("perp:ETH");
				actions.setOrderType("limit");
				actions.setLimitPriceFromPrefill("perp:ETH", "3000");
			});
			expect(hasUserOrderInput()).toBe(false);
			act(() => actions.resetFormForMarket("perp:BTC"));
			act(() => actions.setLimitPrice("3000"));
			expect(hasUserOrderInput()).toBe(true);
		});

		it("counts a typed price equal to the prefill as input, and forgets the prefill on every reset", () => {
			act(() => {
				actions.setOrderType("limit");
				actions.setLimitPriceFromPrefill("perp:BTC", "100000");
			});
			act(() => actions.setLimitPriceFromUser("perp:BTC", "100000"));
			expect(hasUserOrderInput()).toBe(true);
			const resets = [
				() => actions.resetForm(),
				() => actions.resetPrices(),
				() => actions.resetFormForMarket("perp:ETH"),
				() => actions.resetFormIfCurrent(getOrderEntryDraftResetToken()),
			];
			for (const [index, reset] of resets.entries()) {
				act(() => {
					actions.resetFormForMarket("perp:BTC");
					actions.resetForm();
					actions.setLimitPriceFromPrefill(`perp:BTC:${index}`, "100000");
				});
				expect(getOrderEntryFormSnapshot().limitPricePrefillValue).toBe("100000");
				act(reset);
				expect(getOrderEntryFormSnapshot().limitPricePrefillValue).toBeNull();
				act(() => actions.setLimitPrice("100000"));
				expect(hasUserOrderInput()).toBe(true);
			}
		});
	});

	describe("ruling out the automatic review for good", () => {
		it("remembers an edit made while the draft ID was checked, even when the user changed it back", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			act(() => actions.setSize("0.5"));
			act(() => actions.setSize(""));
			expect(hasUserOrderInput()).toBe(false);
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});

		it("remembers a changed side, order type or size unit before the fill", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			act(() => actions.setSide("sell"));
			act(() => actions.setSide("buy"));
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});

		it("remembers an edit after the fill that was changed back", () => {
			env.legal = {};
			acceptLink();
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("wait");
			act(() => actions.setSize("0.02"));
			act(() => actions.setSize("0.01"));
			env.legal = { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } };
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("never");
		});

		it("does not count the fill itself, a prefill or the market reset before it", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			act(() => actions.setLimitPriceFromPrefill("perp:BTC", "100000"));
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "ready" });
		});

		it("remembers a dialog that opened and closed while the draft waited", async () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			const dialog = document.createElement("div");
			dialog.setAttribute("role", "dialog");
			await act(async () => {
				document.body.append(dialog);
				await Promise.resolve();
			});
			dialog.remove();
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});

		it("remembers the page being hidden before the draft code loaded", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			act(() => root.render(null));
			setVisibility("hidden");
			setVisibility("visible");
			render();
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});

		it("keeps the ruling in memory when session storage refuses the write", () => {
			env.orderStatus = PENDING_QUERY;
			acceptLink();
			render();
			const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("quota");
			});
			setVisibility("hidden");
			setVisibility("visible");
			setItem.mockRestore();
			env.orderStatus = answered(UNUSED);
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "filled", autoOpenGate: "never" });
		});
	});

	describe("a filled draft after the form moved to another market", () => {
		it("does not follow the form to another market while the trade page was away", () => {
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			act(() => root.render(null));
			expect(getAgentDraftBridge()).toBeNull();
			act(() => actions.resetFormForMarket("perp:ETH"));
			env.routeMarketName = "ETH";
			env.selectedMarket = { ...liveBtc(), assetId: 1, name: "ETH" };
			expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBeUndefined();
		});

		it("ends when the page comes back to the same market after visiting another", () => {
			acceptLink();
			render();
			act(() => root.render(null));
			act(() => actions.resetFormForMarket("perp:ETH"));
			act(() => actions.resetFormForMarket("perp:BTC"));
			act(() => actions.setSize("0.01"));
			render();
			expect(getAgentDraft()).toBeNull();
			expect(env.toastInfo.mock.calls.at(-1)?.[0]).toBe("The market changed, so the AI draft was cleared.");
		});

		it("is cleared by the host when it mounts again on the other market", () => {
			acceptLink();
			render();
			act(() => root.render(null));
			act(() => actions.resetFormForMarket("perp:ETH"));
			env.routeMarketName = "ETH";
			env.selectedMarket = { ...liveBtc(), assetId: 1, name: "ETH" };
			render();
			expect(getAgentDraft()).toBeNull();
		});
	});

	describe("a filled draft the user edited, once it can no longer be sent", () => {
		const endings: Array<[string, () => void, string]> = [
			[
				"the exchange says its ID was used",
				() => {
					env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "filled" } });
				},
				"already submitted",
			],
			[
				"the account changes",
				() => {
					env.owner = OTHER_OWNER;
				},
				"The account changed",
			],
			[
				"the network changes",
				() => {
					env.testnet = true;
				},
				"The network changed",
			],
		];

		for (const [name, change, reason] of endings) {
			it(`keeps the edits and blocks every order from the form when ${name}`, () => {
				acceptLink();
				render();
				act(() => actions.setSize("0.05"));
				change();
				render();
				expect(getOrderEntryFormSnapshot().size).toBe("0.05");
				expect(getAgentDraft()?.phase).toBe("ended");
				expect(hintText()).toContain(reason);
				expect(hintText()).toContain("Clear the form before you place an order.");
				env.toastInfo.mockReset();
				const identity = { network: env.testnet ? "Testnet" : "Mainnet", accountAddress: env.owner ?? OWNER } as const;
				expect(prepareAgentDraftSubmit(() => identity)).toBe("blocked");
				expect(env.toastInfo.mock.calls[0][0]).toContain("Clear the form before you place an order.");
				pressHint("Clear");
				expect(getAgentDraft()).toBeNull();
				expect(getOrderEntryFormSnapshot().size).toBe("");
				expect(prepareAgentDraftSubmit(() => identity)).toBeUndefined();
			});
		}

		it("keeps blocking when another tab claimed the ID", () => {
			acceptLink();
			render();
			act(() => actions.setSize("0.05"));
			const newValue = JSON.stringify({
				[`${OWNER}:${DRAFT_ID}`]: { token: "t", state: "submitted", expiresAt: NOW + 300_000 },
			});
			act(() => {
				window.dispatchEvent(new StorageEvent("storage", { key: "agents-draft-claims-v1", newValue }));
			});
			render();
			expect(getAgentDraft()?.phase).toBe("ended");
			expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
		});

		it("still resets the form it filled when nothing was edited", () => {
			acceptLink();
			render();
			env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "filled" } });
			render();
			expect(getAgentDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("lets the user trade again after a market change or a new link", () => {
			acceptLink();
			render();
			act(() => actions.setSize("0.05"));
			env.owner = OTHER_OWNER;
			render();
			expect(getAgentDraft()?.phase).toBe("ended");
			act(() => actions.resetFormForMarket("perp:ETH"));
			expect(getAgentDraft()).toBeNull();
		});

		it("does not touch a draft already handed to the exchange", () => {
			acceptLink();
			render();
			const forced = prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }));
			if (!forced || forced === "blocked") throw new Error("expected a forced review");
			act(() => forced.onSettled?.({ handedOff: true }));
			env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "filled" } });
			render();
			expect(getAgentDraft()?.phase).toBe("submitted");
		});
	});

	describe("another tab's claim on the draft ID", () => {
		const CLAIMED_ELSEWHERE = "being submitted or was already submitted from another tab";

		function writeClaim(state: "pending" | "submitted" | null) {
			const newValue =
				state === null
					? null
					: JSON.stringify({ [`${OWNER}:${DRAFT_ID}`]: { token: "other-tab", state, expiresAt: NOW + 300_000 } });
			if (newValue === null) localStorage.removeItem("agents-draft-claims-v1");
			else localStorage.setItem("agents-draft-claims-v1", newValue);
			act(() => {
				window.dispatchEvent(new StorageEvent("storage", { key: "agents-draft-claims-v1", newValue }));
			});
			render();
		}

		for (const state of ["pending", "submitted"] as const) {
			it(`ends an edited filled draft when another tab's claim is ${state}, without saying it was sent`, () => {
				acceptLink();
				render();
				act(() => actions.setSize("0.05"));
				writeClaim(state);
				expect(getAgentDraft()).toMatchObject({ phase: "ended", endReason: "claimed" });
				expect(getOrderEntryFormSnapshot().size).toBe("0.05");
				expect(hintText()).toContain(CLAIMED_ELSEWHERE);
				expect(hintText()).toContain("Check your orders");
				expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
			});

			it(`resets an unedited filled draft when another tab's claim is ${state}`, () => {
				acceptLink();
				render();
				writeClaim(state);
				expect(getAgentDraft()).toBeNull();
				expect(getOrderEntryFormSnapshot().size).toBe("");
				expect(env.toastInfo.mock.calls.at(-1)?.[0]).toContain(CLAIMED_ELSEWHERE);
				expect(env.toastInfo.mock.calls.at(-1)?.[0]).not.toContain("This AI draft was already submitted");
			});
		}

		it("does not come back when the other tab releases its claim", () => {
			acceptLink();
			render();
			act(() => actions.setSize("0.05"));
			writeClaim("pending");
			writeClaim(null);
			expect(getAgentDraft()?.phase).toBe("ended");
			expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
		});

		it("ends a draft filled while signed out once the sign-in finds a claim a closed tab left pending", () => {
			env.owner = null;
			acceptLink();
			render();
			expect(getAgentDraft()?.phase).toBe("filled");
			localStorage.setItem(
				"agents-draft-claims-v1",
				JSON.stringify({ [`${OWNER}:${DRAFT_ID}`]: { token: "crashed", state: "pending", expiresAt: NOW + 300_000 } }),
			);
			act(() => actions.setSize("0.05"));
			env.owner = OWNER;
			render();
			render();
			expect(getAgentDraft()).toMatchObject({ phase: "ended", endReason: "claimed" });
			expect(prepareAgentDraftSubmit(() => ({ network: "Mainnet", accountAddress: OWNER }))).toBe("blocked");
		});

		it("fills the same link opened again after the other tab released its claim", () => {
			acceptLink();
			render();
			writeClaim("pending");
			expect(getAgentDraft()).toBeNull();
			writeClaim(null);
			const instance = acceptLink();
			render();
			render();
			expect(getAgentDraft()).toMatchObject({ instance, phase: "filled" });
			expect(getOrderFormAgentSource()).toBe(instance);
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
			render();
			expect(getAgentDraft()).toMatchObject({ instance, phase: "filled" });
			expect(getOrderFormAgentSource()).toBe(instance);
		});

		it("fills once the catalog arrives after another tab claimed and released the ID meanwhile", () => {
			env.catalogReady = false;
			const instance = acceptLink();
			render();
			expect(getAgentDraft()).toBeNull();
			writeClaim("pending");
			writeClaim(null);
			env.catalogReady = true;
			render();
			render();
			expect(getAgentDraft()).toMatchObject({ instance, phase: "filled" });
			render();
			expect(getAgentDraft()).toMatchObject({ instance, phase: "filled" });
			expect(getOrderEntryFormSnapshot().size).toBe("0.01");
		});

		it("still refuses the draft once the catalog arrives while the other tab's claim stands", () => {
			env.catalogReady = false;
			acceptLink();
			render();
			writeClaim("pending");
			env.catalogReady = true;
			render();
			expect(getAgentDraft()).toBeNull();
			expect(readStoredOrderDraft()).toBeNull();
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(env.toastInfo.mock.calls.at(-1)?.[0]).toContain(CLAIMED_ELSEWHERE);
		});

		it("names a pending claim as possibly in progress and only a submitted one as sent, before the fill", () => {
			const sizes: string[] = [];
			const unsubscribe = subscribeOrderEntryForm(() => sizes.push(getOrderEntryFormSnapshot().size));
			for (const [state, text] of [
				["pending", CLAIMED_ELSEWHERE],
				["submitted", "already submitted from this browser"],
			] as const) {
				env.toastInfo.mockReset();
				localStorage.setItem(
					"agents-draft-claims-v1",
					JSON.stringify({ [`${OWNER}:${DRAFT_ID}`]: { token: "t", state, expiresAt: NOW + 300_000 } }),
				);
				acceptLink();
				render();
				expect(getAgentDraft()).toBeNull();
				expect(env.toastInfo.mock.calls).toHaveLength(1);
				expect(env.toastInfo.mock.calls[0][0]).toContain(text);
			}
			unsubscribe();
			expect(sizes.filter((size) => size !== "")).toEqual([]);
		});
	});

	describe("the automatic review on the order-entry surface", () => {
		it("opens exactly once when the checks finish while the surface does not re-render", () => {
			env.legal = {};
			const openReview = vi.fn();
			const input: AgentDraftAutoOpenInput = {
				active: true,
				surfaceDialogOpen: false,
				stage: "submit",
				isMarkReady: true,
				canSubmit: true,
			};
			const readAutoOpenInput = () => input;
			const surfaceContainer = document.createElement("div");
			document.body.append(surfaceContainer);
			const surfaceRoot = createI18nRoot(surfaceContainer);
			act(() =>
				surfaceRoot.render(
					<AgentDraftSurface variant="desktop" readAutoOpenInput={readAutoOpenInput} openReview={openReview} />,
				),
			);
			acceptLink();
			render();
			expect(getAgentDraft()?.autoOpenGate).toBe("wait");
			expect(openReview).not.toHaveBeenCalled();
			env.legal = { data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } };
			render();
			render();
			expect(openReview).toHaveBeenCalledTimes(1);
			expect(getAgentDraft()?.autoOpen).toBe("done");
			act(() => surfaceRoot.unmount());
			surfaceContainer.remove();
		});
	});

	describe("the form an AI draft filled, after a newer link", () => {
		const NEWER_ID = "0x53410100bbbbbbbbbbbbbbbbbbbbbbbb";
		const identity = () => ({ network: "Mainnet", accountAddress: env.owner ?? OWNER }) as const;
		const REPLACED = "A newer order link was opened";
		const SENT_ON_FORM = "This form holds an AI draft that was already sent. Clear the form to place your own order.";

		function hintButtons(): string[] {
			return [...document.querySelectorAll<HTMLButtonElement>('[data-slot="agent-draft-hint"] button')].map(
				(button) => button.textContent ?? "",
			);
		}

		function editedThenNewer(newer: OrderDraft) {
			const first = acceptLink();
			render();
			act(() => actions.setSize("0.02"));
			const second = acceptLink(newer);
			render();
			return { first, second };
		}

		function expectOldFormBlocked() {
			expect(getOrderEntryFormSnapshot()).toMatchObject({ size: "0.02", limitPrice: "99000" });
			env.toastInfo.mockReset();
			expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
			expect(env.toastInfo.mock.calls[0][0]).toContain("Clear the form before you place an order.");
		}

		function expectClearRestoresOrdinaryOrders() {
			expect(hintText()).toContain(REPLACED);
			pressHint("Clear");
			render();
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(getOrderFormAgentSource()).toBeNull();
			expect(getReplacedAgentDraft()).toBeNull();
			expect(prepareAgentDraftSubmit(identity)).toBeUndefined();
		}

		it("blocks the edited form while the newer draft offers Fill in and Ignore, and after Ignore", () => {
			editedThenNewer(draft({ id: NEWER_ID, size: "0.03" }));
			expect(getAgentDraft()?.phase).toBe("offered");
			expect(hintText()).toContain("Received an AI draft");
			expectOldFormBlocked();
			pressHint("Ignore");
			render();
			expect(getAgentDraft()).toBeNull();
			expectOldFormBlocked();
			expectClearRestoresOrdinaryOrders();
		});

		it("blocks the edited form when the newer draft is refused", () => {
			editedThenNewer(
				draft({ id: NEWER_ID, side: "sell", limitPrice: "50000", takeProfit: undefined, stopLoss: undefined }),
			);
			expect(getAgentDraft()).toBeNull();
			expectOldFormBlocked();
			expectClearRestoresOrdinaryOrders();
		});

		it("blocks the edited form while the newer draft's ID check failed, and keeps the newer draft after Clear", () => {
			acceptLink();
			render();
			act(() => actions.setSize("0.02"));
			env.orderStatus = { ...PENDING_QUERY, fetchStatus: "idle", isError: true, errorUpdatedAt: NOW + 1 };
			acceptLink(draft({ id: NEWER_ID, size: "0.03" }));
			render();
			expect(getAgentDraft()?.phase).toBe("check-failed");
			expectOldFormBlocked();
			expectClearRestoresOrdinaryOrders();
			expect(getAgentDraft()?.phase).toBe("check-failed");
			expect(hintText()).toContain("Retry");
		});

		it("blocks the edited form while the newer draft waits for another account", () => {
			editedThenNewer(draft({ id: NEWER_ID, size: "0.03", account: OTHER_OWNER }));
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			expectOldFormBlocked();
			expectClearRestoresOrdinaryOrders();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
		});

		it("lets the newer draft take over once it is filled in", () => {
			editedThenNewer(draft({ id: NEWER_ID, size: "0.03" }));
			pressHint("Fill in");
			render();
			expect(getOrderEntryFormSnapshot().size).toBe("0.03");
			expect(getReplacedAgentDraft()).toBeNull();
			expect(prepareAgentDraftSubmit(identity)).toMatchObject({ clientOrderId: NEWER_ID });
		});

		it("keeps an ended draft's form blocked under a newer link", () => {
			acceptLink();
			render();
			act(() => actions.setSize("0.02"));
			env.orderStatus = answered({ status: "order", order: { order: { cloid: DRAFT_ID }, status: "filled" } });
			render();
			expect(getAgentDraft()?.phase).toBe("ended");
			env.orderStatus = answered(UNUSED);
			acceptLink(draft({ id: NEWER_ID }));
			render();
			pressHint("Ignore");
			render();
			expectOldFormBlocked();
			expectClearRestoresOrdinaryOrders();
		});

		it("still resets a form the earlier draft filled when nobody changed it", () => {
			acceptLink();
			render();
			acceptLink(draft({ id: NEWER_ID, size: "0.03" }));
			render();
			expect(getReplacedAgentDraft()).toBeNull();
			expect(getAgentDraft()).toMatchObject({ id: NEWER_ID, phase: "filled" });
		});

		it("sends a submitted draft's form, when it was not cleared, only through the forced review without its ID", () => {
			acceptLink();
			render();
			const forced = prepareAgentDraftSubmit(identity);
			if (!forced || forced === "blocked") throw new Error("expected a forced review");
			act(() => forced.onSettled?.({ handedOff: true }));
			render();
			expect(getAgentDraft()?.phase).toBe("submitted");
			const again = prepareAgentDraftSubmit(identity);
			expect(again).toEqual({ review: { network: "Mainnet", accountAddress: OWNER, source: "ai-draft" } });
			pressHint("Dismiss");
			render();
			expect(hintText()).toContain(SENT_ON_FORM);
			expect(hintButtons()).toEqual(["Clear"]);
			expect(prepareAgentDraftSubmit(identity)).toEqual(again);
		});

		for (const orderType of ["twap", "scale"] as const) {
			for (const dismissed of [false, true]) {
				it(`offers Clear for a submitted draft's uncleared form switched to ${orderType} (receipt dismissed ${dismissed})`, () => {
					acceptLink();
					render();
					const forced = prepareAgentDraftSubmit(identity);
					if (!forced || forced === "blocked") throw new Error("expected a forced review");
					act(() => forced.onSettled?.({ handedOff: true }));
					render();
					expect(hintButtons()).toEqual(["Copy", "Clear", "Dismiss"]);
					act(() => actions.setOrderType(orderType));
					env.toastInfo.mockReset();
					expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
					expect(env.toastInfo.mock.calls[0]?.[0]).toContain("can't be sent as a TWAP or Scale order");
					if (dismissed) {
						pressHint("Dismiss");
						render();
						expect(hintText()).toContain(SENT_ON_FORM);
						expect(hintButtons()).toEqual(["Clear"]);
					}
					act(() => actions.setSize("1"));
					expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
					pressHint("Clear");
					render();
					expect(getOrderFormAgentSource()).toBeNull();
					expect(getAgentDraft()).toBeNull();
					expect(hintText()).toBe("");
					expect(prepareAgentDraftSubmit(identity)).toBeUndefined();
				});
			}
		}

		for (const dismissed of [false, true]) {
			it(`blocks a submitted draft's uncleared form under another account and offers Clear (receipt dismissed ${dismissed}, model P1)`, () => {
				acceptLink();
				render();
				const forced = prepareAgentDraftSubmit(identity);
				if (!forced || forced === "blocked") throw new Error("expected a forced review");
				act(() => forced.onSettled?.({ handedOff: true }));
				render();
				if (dismissed) {
					pressHint("Dismiss");
					render();
				}
				env.owner = OTHER_OWNER;
				render();
				env.toastInfo.mockReset();
				expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
				expect(env.toastInfo.mock.calls[0]?.[0]).toContain("Clear the form before you place an order.");
				expect(hintText()).toContain("Clear the form before you place an order.");
				pressHint("Clear");
				render();
				expect(getOrderEntryFormSnapshot().size).toBe("");
				expect(prepareAgentDraftSubmit(identity)).toBeUndefined();
			});
		}

		it("blocks a form whose draft is gone and offers Clear", () => {
			acceptLink();
			render();
			act(() => setAgentDraft(null));
			render();
			env.toastInfo.mockReset();
			expect(prepareAgentDraftSubmit(identity)).toBe("blocked");
			expect(env.toastInfo.mock.calls[0][0]).toContain("Clear the form before you place an order.");
			expect(hintText()).toContain("Clear the form before you place an order.");
			pressHint("Clear");
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(prepareAgentDraftSubmit(identity)).toBeUndefined();
		});

		it("sends nothing from a form an AI draft filled while no draft code answers for it", () => {
			acceptLink();
			render();
			act(() => root.render(null));
			expect(getAgentDraftBridge()).toBeNull();
			expect(prepareAgentDraftOrder(getOrderFormAgentSource(), identity)).toBe("unloaded");
			act(() => actions.resetForm());
			expect(prepareAgentDraftOrder(getOrderFormAgentSource(), identity)).toBeUndefined();
		});
	});

	describe("an account mismatch seen before the market is ready", () => {
		function mismatchBeforeReady(delay: () => void, ready: () => void) {
			env.owner = OTHER_OWNER;
			delay();
			acceptLink(draft({ account: OWNER }));
			render();
			env.owner = null;
			render();
			ready();
			render();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			expect(getOrderEntryFormSnapshot().size).toBe("");
			expect(readStoredOrderDraft()?.awaitingAccount).toBe(true);
		}

		const delays: Array<[string, () => void, () => void]> = [
			[
				"the market",
				() => {
					env.selectedMarket = null;
				},
				() => {
					env.selectedMarket = liveBtc();
				},
			],
			[
				"the market directory",
				() => {
					env.catalogReady = false;
				},
				() => {
					env.catalogReady = true;
				},
			],
			[
				"live prices",
				() => {
					env.selectedMarket = { ...liveBtc(), markPriceReceivedAt: NOW - 60_000, midPriceReceivedAt: NOW - 60_000 };
				},
				() => {
					env.selectedMarket = liveBtc();
				},
			],
		];

		for (const [name, delay, ready] of delays) {
			it(`keeps waiting for the named account when ${name} arrives after the sign-out`, () => {
				mismatchBeforeReady(delay, ready);
			});
		}

		it("keeps waiting when the session resolves in between", () => {
			mismatchBeforeReady(
				() => {
					env.selectedMarket = null;
				},
				() => {
					env.isResolving = true;
					render();
					env.isResolving = false;
					env.selectedMarket = liveBtc();
				},
			);
		});

		it("keeps waiting after a sign-in redirect that reloads the page", () => {
			env.owner = OTHER_OWNER;
			env.selectedMarket = null;
			acceptLink(draft({ account: OWNER }));
			render();
			act(() => root.unmount());
			resetOrderDraftSessionForTests();
			act(() => setAgentDraft(null));
			env.owner = null;
			env.selectedMarket = liveBtc();
			root = createI18nRoot(container);
			render();
			expect(getAgentDraft()?.phase).toBe("account-mismatch");
			expect(getOrderEntryFormSnapshot().size).toBe("");
		});

		it("does not count an account seen while the session was still resolving", () => {
			env.owner = OTHER_OWNER;
			env.isResolving = true;
			env.selectedMarket = null;
			acceptLink(draft({ account: OWNER }));
			render();
			expect(readStoredOrderDraft()?.awaitingAccount).toBeUndefined();
		});
	});

	describe("Retry after the user signs out", () => {
		function filledThenCheckFailed() {
			acceptLink();
			render();
			env.orderStatus = answered(UNUSED, { isSuccess: false, isError: true, errorUpdatedAt: NOW + 2 });
			render();
			expect(getAgentDraft()?.idStatus).toBe("failed");
			expect(hintText()).toContain("Retry");
		}

		it("drops the failed check and its Retry once signed out, and checks again for the account that signs in", () => {
			filledThenCheckFailed();
			const failedQuery = env.orderStatus;
			env.owner = null;
			render();
			expect(getAgentDraft()?.idStatus).toBe("unchecked");
			expect(hintText()).not.toContain("Retry");
			act(() => sendAgentDraftCommand("retry", getAgentDraft()?.instance as string));
			expect((failedQuery.refetch as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
			env.infoCalls = [];
			env.owner = OWNER;
			env.orderStatus = answered(UNUSED, { dataUpdatedAt: NOW + 3 });
			render();
			expect(env.infoCalls.at(-1)).toEqual({ params: { user: OWNER, oid: DRAFT_ID }, enabled: true });
			expect(getAgentDraft()?.idStatus).toBe("unused");
		});

		it("ignores a command from the row of an earlier opening", () => {
			const first = acceptLink();
			render();
			const refetch = vi.fn();
			env.orderStatus = { ...PENDING_QUERY, fetchStatus: "idle", isError: true, errorUpdatedAt: NOW + 1, refetch };
			acceptLink(draft({ id: "0x53410100cccccccccccccccccccccccc" }));
			render();
			expect(getAgentDraft()?.phase).toBe("check-failed");
			act(() => sendAgentDraftCommand("retry", first));
			act(() => sendAgentDraftCommand("ignore", first));
			expect(refetch).not.toHaveBeenCalled();
			expect(getAgentDraft()?.phase).toBe("check-failed");
		});
	});
});

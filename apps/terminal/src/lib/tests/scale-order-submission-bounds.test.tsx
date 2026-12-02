// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	assertEntryOrderExecutionAllowed,
	assertEntryTwapExecutionAllowed,
	type EntryOrderExecutionState,
} from "@/domain/trade/order/entry-execution-guard";
import { type OrderSubmitInput, useOrderSubmit } from "@/hooks/trade/use-order-submit";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import { useOrderQueue } from "@/stores/use-order-queue-store";
import { getPendingOrderActions } from "@/stores/use-pending-order-store";
import { createI18nRoot } from "./harness/react";

const mocks = vi.hoisted(() => ({
	owner: "0x1111111111111111111111111111111111111111",
	order: vi.fn(),
	twapOrder: vi.fn(),
	session: { id: Symbol("scale-bounds"), active: true },
}));
vi.mock("@sairn/hl-react/hooks/useClients", () => ({
	useHyperliquidClients: () => ({
		trading: { order: mocks.order, twapOrder: mocks.twapOrder },
		user: {},
		info: {},
		subscription: {},
		userWalletMismatch: false,
	}),
}));
vi.mock("../../../../../packages/hl-react/src/signing/owner-signer-provider", () => ({
	useHyperliquidOwnerSigner: () => ({ assertCurrent: () => {} }),
}));
vi.mock("@sairn/hl-react/provider", () => ({
	useHyperliquid: () => ({
		clientKey: mocks.owner,
		env: "Mainnet",
		sessionMode: "wallet",
		exchangeSession: mocks.session,
		exchangeLifecycle: mocks.session,
		enforceLegalActions: false,
		builderConfig: { b: "0x0000000000000000000000000000000000000000", f: 0 },
		info: {},
	}),
}));
vi.mock("@/lib/hyperliquid", async () => ({
	useExchange: (await import("@sairn/hl-react/hooks/useExchange")).useExchange,
	useHyperliquid: (await import("@sairn/hl-react/provider")).useHyperliquid,
	useSubscription: () => ({ status: "active", isStale: false, data: { history: [] } }),
}));

let queue: ReturnType<typeof useOrderQueue>;
let state: EntryOrderExecutionState;
let hookValue: ReturnType<typeof useOrderSubmit>;
let actions: ReturnType<typeof useOrderEntryActions>;
function Probe() {
	queue = useOrderQueue();
	actions = useOrderEntryActions();
	hookValue = useOrderSubmit({
		executionGuard: (params) => assertEntryOrderExecutionAllowed(params, state),
		twapExecutionGuard: (params) => assertEntryTwapExecutionAllowed(params, state),
	});
	return null;
}

function scaleInput(overrides: Partial<OrderSubmitInput> = {}): OrderSubmitInput {
	const draftResetToken = hookValue.captureDraftResetToken();
	if (!draftResetToken) throw new Error("Expected a current draft reset token");
	return {
		draftResetToken,
		market: { assetId: 10_001, kind: "spot", name: "@1", szDecimals: 0 },
		baseToken: "TEST",
		quoteToken: "USDC",
		side: "buy",
		orderType: "scale",
		sizeValue: 3,
		sizeForOrder: "3",
		price: 80,
		executionReferencePx: 90,
		markPx: 90,
		marginMode: "cross",
		slippageBps: 0,
		reduceOnly: false,
		tif: "Gtc",
		limitPriceInput: "",
		triggerPriceInput: "",
		scaleStartPriceInput: "100",
		scaleEndPriceInput: "75",
		scaleLevelsNum: 2,
		scaleSkewInput: "4",
		twapMinutesNum: null,
		twapRandomize: false,
		twapAdvancedEnabled: false,
		twapTriggerPx: null,
		twapStopPx: null,
		tpSlEnabled: false,
		canUseTpSl: false,
		tpPriceNum: null,
		slPriceNum: null,
		twapOrder: false,
		scaleOrder: true,
		triggerOrder: false,
		...overrides,
	};
}

describe("scale order commitments at the submit boundary (A-01, A-02)", () => {
	let root: Root;
	let container: HTMLDivElement;
	let query: QueryClient;
	beforeEach(() => {
		localStorage.clear();
		sessionStorage.clear();
		localStorage.setItem(
			`hyperliquid_agent_registration_session_Mainnet_${mocks.owner}`,
			JSON.stringify({ version: 1, epoch: "scale-bounds-test", state: "active" }),
		);
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: async (name: string, _options: LockOptions, callback: (lock: Lock) => unknown) =>
					callback({ name, mode: "exclusive" }),
			},
		});
		getPendingOrderActions().prune(Number.MAX_SAFE_INTEGER);
		mocks.order.mockReset().mockImplementation(async (params) => ({
			status: "ok",
			response: { type: "order", data: { statuses: params.orders.map(() => ({ resting: { oid: 123 } })) } },
		}));
		vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
		state = {
			active: true,
			assetId: 10_001,
			szDecimals: 0,
			availabilityStatus: "success",
			availabilityReceivedAt: Date.now(),
			availabilityMaxAgeMs: 20000,
			availability: { kind: "spot", baseAvailable: "0", quoteAvailable: "100000" },
			positionStateReady: true,
			positionReceivedAt: Date.now(),
			positionSignedSize: "0",
			markPriceStatus: "success",
			markPx: "90",
			markPriceReceivedAt: Date.now(),
			executionReferencePx: "90",
			executionPriceReceivedAt: Date.now(),
			slippageBps: 0,
			openInterestCapped: false,
		};
		container = document.createElement("div");
		document.body.append(container);
		root = createI18nRoot(container);
		query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		act(() =>
			root.render(
				<QueryClientProvider client={query}>
					<Probe />
				</QueryClientProvider>,
			),
		);
		act(() => {
			actions.resetFormForMarket("synthetic:@1");
			actions.resetForm();
		});
	});
	afterEach(() => {
		act(() => root.unmount());
		query.clear();
		container.remove();
		vi.unstubAllGlobals();
	});

	it("scale_quote_budget_rejects_when_no_valid_plan_fits: signs nothing when the levels cost more than the amount typed", async () => {
		await act(async () => hookValue.handleSubmit(scaleInput({ quoteAmountLimit: "240" })));

		expect(mocks.order).not.toHaveBeenCalled();
		expect(queue.at(-1)?.status).toBe("failed");
	});

	it("checks the amount by order type, not by the scale flag of the draft", async () => {
		await act(async () => hookValue.handleSubmit(scaleInput({ quoteAmountLimit: "240", scaleOrder: false })));

		expect(mocks.order).not.toHaveBeenCalled();
	});

	it("sends the levels when they cost exactly the amount typed", async () => {
		await act(async () => hookValue.handleSubmit(scaleInput({ quoteAmountLimit: "250" })));

		expect(mocks.order).toHaveBeenCalledTimes(1);
		expect(mocks.order.mock.calls[0][0].orders.map((order: { p: string; s: string }) => [order.p, order.s])).toEqual([
			["100", "1"],
			["75", "2"],
		]);
	});

	it("scale_bounds_match_confirmed_and_signed_prices: signs nothing for an off-tick scale bound", async () => {
		state = {
			...state,
			assetId: 0,
			szDecimals: 2,
			availability: { kind: "perp", maxBaseBySide: { buy: "1000", sell: "1000" } },
			markPx: "100",
			executionReferencePx: "100",
		};
		await act(async () =>
			hookValue.handleSubmit(
				scaleInput({
					market: { assetId: 0, kind: "perp", name: "TEST", szDecimals: 2 },
					sizeValue: 2,
					sizeForOrder: "2",
					scaleStartPriceInput: "99",
					scaleEndPriceInput: "100.006",
					scaleSkewInput: "1",
				}),
			),
		);

		expect(mocks.order).not.toHaveBeenCalled();
		expect(queue.at(-1)?.status).toBe("failed");

		await act(async () =>
			hookValue.handleSubmit(
				scaleInput({
					market: { assetId: 0, kind: "perp", name: "TEST", szDecimals: 2 },
					sizeValue: 2,
					sizeForOrder: "2",
					scaleStartPriceInput: "99",
					scaleEndPriceInput: "100.01",
					scaleSkewInput: "1",
				}),
			),
		);
		expect(mocks.order).toHaveBeenCalledTimes(1);
		expect(mocks.order.mock.calls[0][0].orders.map((order: { p: string }) => order.p)).toEqual(["99", "100.01"]);
	});
});

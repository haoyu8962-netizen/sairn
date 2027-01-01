// @vitest-environment jsdom
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryPositionSnapshot } from "@/domain/trade/order/reduce-only";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid/hooks/useMarketsInfo";
import type { SizeMode } from "@/lib/trade/types";
import { createI18nRoot } from "./harness/react";

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x00000000000000000000000000000000000000aa", isConnected: true }),
}));

vi.mock("@/hooks/trade/use-account-balances", () => ({
	isSupportedAccountAbstraction: () => true,
	useDefaultDexBalances: () => ({
		accountAbstraction: "unifiedAccount",
		isLoading: false,
		spotBalances: [],
		spotStateStatus: "success",
		spotStateReceivedAt: 1,
		perpsAtOpenInterestCap: [],
	}),
}));

vi.mock("@/hooks/trade/use-asset-leverage", () => ({
	useAssetLeverage: () => ({
		transactionIdentity: "Mainnet:0",
		displayLeverage: 10,
		maxTradeSzs: [100, 100],
		maxTradeSzsRaw: ["100", "100"],
		availableToTrade: [1_000_000, 1_000_000],
		subscriptionStatus: "success",
		subscriptionReceivedAt: 1,
	}),
}));

import { useBookSizeModeRequest } from "@/hooks/trade/use-book-size-mode-request";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { useOrderEntryActions, useOrderSize, useSizeMode } from "@/stores/use-order-entry-store";
import { getOrderbookActionsStore } from "@/stores/use-orderbook-actions-store";

const MARKET = {
	kind: "perp",
	name: "BTC",
	pairName: "BTC-USDC",
	assetId: 0,
	szDecimals: 3,
} as UnifiedMarketInfo;

const SHORT_POSITION: EntryPositionSnapshot = { ready: true, receivedAt: Date.now(), signedSize: "-2" };

interface Props {
	markPx: number;
	limitPx?: number;
	reduceOnly: boolean;
}

describe("switching the size unit of an entered size", () => {
	let root: Root;
	let container: HTMLDivElement;
	let form: { size: string; sizeMode: SizeMode; order: ReturnType<typeof useOrderEntryData> };
	let actions: ReturnType<typeof useOrderEntryActions>;

	function Form({ markPx, limitPx, reduceOnly }: Props) {
		actions = useOrderEntryActions();
		const size = useOrderSize();
		const sizeMode = useSizeMode();
		const order = useOrderEntryData({
			market: MARKET,
			side: "buy",
			markPx,
			limitPx,
			sizeMode,
			sizeInput: size,
			marketOrderSizing: null,
			reduceOnly,
			positionSnapshot: SHORT_POSITION,
		});
		useBookSizeModeRequest(MARKET.name, sizeMode, order.toggleSizeDenomination);
		form = { size, sizeMode, order };
		return null;
	}

	function enter(
		size: string,
		sizeMode: SizeMode,
		{ markPx = 100_000, limitPx, reduceOnly = false }: Partial<Props> = {},
	) {
		act(() => root.render(createElement(Form, { markPx, limitPx, reduceOnly })));
		act(() => {
			actions.setSizeMode(sizeMode);
			actions.setSize(size);
		});
	}

	const switches = [
		["the form's unit button", (_mode: SizeMode) => form.order.toggleSizeDenomination()],
		["the order book's unit menu", (mode: SizeMode) => getOrderbookActionsStore().actions.requestSizeMode("BTC", mode)],
	] as const;

	beforeEach(() => {
		container = document.createElement("div");
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => actions.resetForm());
		act(() => actions.setSizeMode("base"));
		act(() => root.unmount());
	});

	describe.each(switches)("through %s", (_entry, switchUnit) => {
		it.each([false, true])(
			"clears an amount too small for one lot instead of renaming it (reduce only: %s)",
			(reduceOnly) => {
				enter("0.5", "quote", { reduceOnly });
				act(() => switchUnit("base"));
				expect(form.sizeMode).toBe("base");
				expect(form.size).toBe("");
				expect(form.order.sizeValue).toBe(0);
			},
		);

		it.each([
			["quote", "base", false],
			["base", "quote", false],
			["quote", "base", true],
			["base", "quote", true],
		] as const)(
			"keeps %s and its amount while no price can convert it to %s (reduce only: %s)",
			(from, to, reduceOnly) => {
				enter("500", from, { markPx: 0, reduceOnly });
				act(() => switchUnit(to));
				expect(form.sizeMode).toBe(from);
				expect(form.size).toBe("500");
			},
		);

		it.each([false, true])("converts an amount of at least one lot both ways (reduce only: %s)", (reduceOnly) => {
			enter("100", "quote", { reduceOnly });
			act(() => switchUnit("base"));
			expect(form).toMatchObject({ sizeMode: "base", size: "0.001" });
			act(() => switchUnit("quote"));
			expect(form).toMatchObject({ sizeMode: "quote", size: "100.00" });
		});

		it("switches an empty or zero field without a price", () => {
			enter("", "quote", { markPx: 0 });
			act(() => switchUnit("base"));
			expect(form).toMatchObject({ sizeMode: "base", size: "" });
			enter("0", "base", { markPx: 0 });
			act(() => switchUnit("quote"));
			expect(form).toMatchObject({ sizeMode: "quote", size: "0" });
		});
	});

	describe.each(switches)("through %s while the browser refuses to store the unit", (_entry, switchUnit) => {
		beforeEach(() => {
			vi.spyOn(console, "warn").mockImplementation(() => {});
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		function refuseWrites() {
			return vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new DOMException("Storage full", "QuotaExceededError");
			});
		}

		it.each([
			["0.5", "quote", "base", "", false],
			["0.5", "quote", "base", "", true],
			["150", "quote", "base", "0.001", false],
			["150", "quote", "base", "0.001", true],
			["0.001", "base", "quote", "100.00", false],
			["0.001", "base", "quote", "100.00", true],
		] as const)(
			"changes %s %s to %s together with its amount (%s, reduce only: %s)",
			(size, from, to, expected, reduceOnly) => {
				enter(size, from, { reduceOnly });
				const write = refuseWrites();
				act(() => switchUnit(to));
				expect(write).toHaveBeenCalled();
				expect(form).toMatchObject({ sizeMode: to, size: expected });
			},
		);

		it("keeps the exact base quantity of a reduce-only selection", () => {
			enter("", "quote", { reduceOnly: true });
			act(() => form.order.applySizePercent(50));
			refuseWrites();
			act(() => switchUnit("base"));
			expect(form).toMatchObject({ sizeMode: "base", size: "1.000" });
			act(() => root.render(createElement(Form, { markPx: 123.456, reduceOnly: true })));
			act(() => switchUnit("quote"));
			act(() => switchUnit("base"));
			expect(form).toMatchObject({ sizeMode: "base", size: "1.000" });
		});
	});

	it("converts with the limit price when the mark price is missing", () => {
		enter("500", "quote", { markPx: 0, limitPx: 50_000 });
		act(() => form.order.toggleSizeDenomination());
		expect(form).toMatchObject({ sizeMode: "base", size: "0.010" });
	});

	it("keeps the exact base quantity of a reduce-only selection when the price disappears", () => {
		enter("", "quote", { reduceOnly: true });
		act(() => form.order.applySizePercent(50));
		expect(form.size).toBe("100000.00");
		act(() => root.render(createElement(Form, { markPx: 0, reduceOnly: true })));
		act(() => form.order.toggleSizeDenomination());
		expect(form).toMatchObject({ sizeMode: "base", size: "1.000" });
	});
});

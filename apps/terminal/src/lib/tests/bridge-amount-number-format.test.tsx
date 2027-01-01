// @vitest-environment jsdom

import Big from "big.js";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetSelectionScreen } from "@/components/trade/tradebox/bridge/asset-selection-screen";
import { ConfirmationScreen } from "@/components/trade/tradebox/bridge/confirmation-screen";
import { SuccessScreen } from "@/components/trade/tradebox/bridge/success-screen";
import { type NumberFormatLocale, numberSeparatorsByFormatLocale } from "@/config/i18n";
import { formatSendAmount, formatTokenBalance } from "@/lib/bridge/format";
import { getNumberFormatters } from "@/lib/format";
import type { BridgeToken } from "@/lib/lifi/use-balances";
import type { BridgeQuote } from "@/lib/lifi/use-quote";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	formatLocale: "en-US",
	query: {} as Record<string, unknown>,
	balances: [] as unknown[],
}));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => testState.formatLocale,
}));

vi.mock("@/lib/lifi/use-balances", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/lifi/use-balances")>()),
	useBridgeBalances: () => ({
		data: testState.balances,
		isLoading: false,
		isError: false,
		isSnapshotCurrent: true,
		passiveState: "ready",
		refetch: vi.fn(),
	}),
}));

vi.mock("@/lib/lifi/use-quote", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/lifi/use-quote")>()),
	useBridgeQuote: () => testState.query,
}));

const ADDRESS = "0x1111111111111111111111111111111111111111";

const TOKEN: BridgeToken = {
	chainId: 42161,
	address: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
	symbol: "USDC",
	name: "USD Coin",
	decimals: 6,
	logoURI: undefined,
	priceUSD: "1",
	amount: "10000000",
	amountUSD: 10,
	chainName: "Arbitrum",
	chainLogoURI: undefined,
	isDust: false,
};

const QUOTE: BridgeQuote = {
	step: {} as BridgeQuote["step"],
	fromAmount: "1235000000",
	fromAmountUSD: "1235",
	toAmount: "1234567890",
	toAmountMin: "1230000000",
	toAmountUSD: "1234.56",
	executionDuration: 30,
	gasCosts: [],
	feeCosts: [],
	totalFeesUSD: "0.01",
};

describe("bridge send amount", () => {
	it.each([
		["1", "1.0000"],
		["1234.5678", "1,234.6"],
		["9.99996", "10.000"],
		["99.9996", "100.00"],
		["999.996", "1,000.0"],
		["9999.96", "10,000"],
		["99999.99", "100,000"],
		["123456.789", "123,457"],
		["-1234.5678", "-1,234.6"],
		["0.000123456789", "0.00012345"],
	])("keeps %s to five significant digits as %s", (amount, expected) => {
		expect(formatSendAmount(amount, getNumberFormatters())).toBe(expected);
	});
});

describe("bridge wallet balance", () => {
	it.each([
		["999999", "0.9999"],
		["999999999", "999.999"],
		["1234999999", "1,234.99"],
		["1500000", "1.500"],
		["999", "<0.001"],
	])("never shows %s micro-USDC as more than it is", (amount, expected) => {
		expect(formatTokenBalance(amount, 6, getNumberFormatters())).toBe(expected);
	});

	it.each([
		["9".repeat(24), 24, "0.9999"],
		[`999${"9".repeat(24)}`, 24, "999.999"],
		[`999${"9".repeat(30)}`, 30, "999.999"],
		[`1${"0".repeat(24)}`, 24, "1.000"],
		["5", 0, "5.000"],
	])("never rounds %s atomic units of a %s-decimal token up", (amount, decimals, expected) => {
		expect(formatTokenBalance(amount, decimals, getNumberFormatters())).toBe(expected);
	});
});

describe("bridge amounts", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		testState.formatLocale = "en-US";
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function rowValue(labelText: string): string | null | undefined {
		const label = [...container.querySelectorAll("span, dt, div")].find(
			(element) => element.children.length === 0 && element.textContent === labelText,
		);
		return label?.parentElement?.lastElementChild?.textContent;
	}

	function receivedValue(): string | null | undefined {
		return rowValue("You receive");
	}

	it("writes the received amount on the success screen with the number-format separators", () => {
		act(() =>
			root.render(
				<SuccessScreen
					address={ADDRESS}
					receivedAmount="1234567890"
					txHash={null}
					startTime={null}
					endTime={null}
					processDetails={[]}
					onDone={vi.fn()}
					onNewDeposit={vi.fn()}
				/>,
			),
		);
		expect(receivedValue()).toBe("1,234.57 USDC");

		testState.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(receivedValue()).toBe("1.234,57 USDC");

		testState.formatLocale = "fr-FR";
		act(() => notifyNumberFormatChange());
		expect(receivedValue()).toBe("1\u00a0234,57 USDC");
	});

	it("writes the quoted receive amount with the number-format separators", () => {
		testState.query = {
			data: QUOTE,
			isLoading: false,
			isError: false,
			error: null,
			dataUpdatedAt: Date.now(),
			refetch: vi.fn(),
		};
		act(() =>
			root.render(
				<ConfirmationScreen token={TOKEN} tokenAmount="1235" address={ADDRESS} onBack={vi.fn()} onConfirm={vi.fn()} />,
			),
		);
		expect(receivedValue()).toBe("1,234.57 USDC$1,234.56");

		testState.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(receivedValue()).toBe("1.234,57 USDC$1.234,56");
	});

	it("writes the sent amount in plain notation with the number-format separators", () => {
		testState.query = {
			data: QUOTE,
			isLoading: false,
			isError: false,
			error: null,
			dataUpdatedAt: Date.now(),
			refetch: vi.fn(),
		};
		function renderSend(tokenAmount: string) {
			root.render(
				<ConfirmationScreen
					token={TOKEN}
					tokenAmount={tokenAmount}
					address={ADDRESS}
					onBack={vi.fn()}
					onConfirm={vi.fn()}
				/>,
			);
		}
		function stripTrailingDecimalZeros(amount: string): string {
			return amount.replace(/(\.\d*?[1-9])0+$/u, "$1").replace(/\.0*$/u, "");
		}

		function parseDisplayedSendAmount(displayed: string | null | undefined, locale: NumberFormatLocale): Big {
			const suffix = ` ${TOKEN.symbol}`;
			expect(displayed?.endsWith(suffix)).toBe(true);
			const numericText = (displayed ?? "").slice(0, -suffix.length);
			const { group, decimal } = numberSeparatorsByFormatLocale[locale];
			const withoutGroup = group ? numericText.replaceAll(group, "") : numericText;
			const normalized = decimal === "." ? withoutGroup : withoutGroup.replaceAll(decimal, ".");
			return Big(normalized);
		}

		const displayedCases: Array<{
			tokenAmount: string;
			locale: NumberFormatLocale;
			displayed: string | null | undefined;
		}> = [];

		act(() => renderSend("1234.5678"));
		const firstDisplay = rowValue("You send");
		expect(firstDisplay).toBe("1,234.5678 USDC");
		displayedCases.push({ tokenAmount: "1234.5678", locale: "en-US", displayed: firstDisplay });

		act(() => renderSend("123456.789"));
		const secondDisplay = rowValue("You send");
		expect(secondDisplay).toBe("123,456.789 USDC");
		displayedCases.push({ tokenAmount: "123456.789", locale: "en-US", displayed: secondDisplay });

		testState.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		const thirdDisplay = rowValue("You send");
		expect(thirdDisplay).toBe("123.456,789 USDC");
		displayedCases.push({ tokenAmount: "123456.789", locale: "de-DE", displayed: thirdDisplay });

		act(() => renderSend("0.000123456789"));
		const fourthDisplay = rowValue("You send");
		expect(fourthDisplay).toBe("0,000123456789 USDC");
		displayedCases.push({ tokenAmount: "0.000123456789", locale: "de-DE", displayed: fourthDisplay });

		for (const { tokenAmount, locale, displayed } of displayedCases) {
			const expectedNumeric = Big(stripTrailingDecimalZeros(tokenAmount));
			expect(parseDisplayedSendAmount(displayed, locale).eq(expectedNumeric)).toBe(true);
		}
	});

	it("writes wallet balances, the dust threshold and the total time with the number-format separators", () => {
		testState.balances = [
			{ ...TOKEN, address: "0x01", amount: "1234567890", amountUSD: 1234.57 },
			{ ...TOKEN, address: "0x02", symbol: "DAI", decimals: 18, amount: "500000000000000", amountUSD: 0.0005 },
		];
		act(() => root.render(<AssetSelectionScreen address={ADDRESS} onSelect={vi.fn()} />));
		const balances = () =>
			[...container.querySelectorAll("button div.text-right > div:first-child")].map((node) => node.textContent);
		expect(balances()).toEqual(["1,234.56", "<0.001"]);

		testState.formatLocale = "de-DE";
		act(() => notifyNumberFormatChange());
		expect(balances()).toEqual(["1.234,56", "<0,001"]);

		act(() =>
			root.render(
				<SuccessScreen
					address={ADDRESS}
					receivedAmount="50"
					txHash={null}
					startTime={1_000}
					endTime={1_235_000}
					processDetails={[]}
					onDone={vi.fn()}
					onNewDeposit={vi.fn()}
				/>,
			),
		);
		expect(receivedValue()).toBe("<0,0001 USDC");
		expect(rowValue("Total time")).toBe("1.234 seconds");
	});
});

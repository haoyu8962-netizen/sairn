// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { toast } from "sonner";
import { getAddress } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import { SendModal } from "@/components/trade/positions/send-modal";
import { TransferModal } from "@/components/trade/positions/transfer-modal";
import { STORAGE_KEYS } from "@/config/app";
import { resetSendDraft } from "@/stores/use-send-draft-store";
import { stubReducedMotion } from "./harness/media-query";
import { createI18nRoot } from "./harness/react";
import { installScheduledExchange } from "./harness/scheduled-exchange";

const owner = "0x1111111111111111111111111111111111111111";
const recipient = getAddress("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");
const tokens = [
	{ name: "USDC", displayName: "USDC", tokenId: "0x00000000000000000000000000000001", transferDecimals: 2 },
	{ name: "UBTC", displayName: "BTC", tokenId: "0x00000000000000000000000000000002", transferDecimals: 8 },
];
const activeDestination = { fee: "0", isSanctioned: false, userExists: true, userHasSentTx: true };
const preTransferCheck = vi.fn(async (_params: { user: string; source: string }) => activeDestination);

function initialBalances() {
	return {
		accountAbstraction: "disabled" as "disabled" | "unifiedAccount" | "portfolioMargin",
		withdrawable: "2345.679",
		spotBalances: [
			{ coin: "USDC", token: 0, hold: "1", total: "68.899" },
			{ coin: "UBTC", token: 1, hold: "0.1", total: "2.223456789" },
		],
		spotStateStatus: "success",
		perpStateStatus: "success",
		spotStateReceivedAt: Date.now(),
		perpStateReceivedAt: Date.now(),
		isDataStale: false,
		hasError: false,
	};
}

const useBalances = create(initialBalances);

vi.mock("@/hooks/trade/use-account-balances", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/trade/use-account-balances")>()),
	useDefaultDexBalances: () => useBalances(),
}));
vi.mock("@/lib/hyperliquid/markets/use-markets", () => ({
	useMarkets: () => ({ tokens }),
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: owner,
		walletAddress: owner,
		sessionMode: "wallet",
		hasWalletAccess: true,
		isResolving: false,
		walletIntent: "embedded",
	}),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({
		isResolved: true,
		proxy: false,
		tradeRestricted: false,
		retry: async () => ({ data: { country: "JP", proxy: false, tradeRestricted: false }, isError: false }),
	}),
}));

function element<T extends HTMLElement>(selector: string): T {
	const match = document.querySelector<T>(selector);
	if (!match) throw new Error(`Missing control: ${selector}`);
	return match;
}

function button(name: string | RegExp) {
	const match = Array.from(document.querySelectorAll("button")).find((candidate) => {
		const text = (candidate.textContent ?? "").trim();
		return typeof name === "string" ? text === name : name.test(text);
	});
	if (!match) throw new Error(`Missing button: ${name}`);
	return match;
}

async function click(control: HTMLElement) {
	expect(control.matches(":disabled, [aria-disabled=true]")).toBe(false);
	await act(async () => control.click());
}

function inputValue(input: HTMLInputElement, value: string) {
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	if (!setter) throw new Error("Native input setter unavailable");
	act(() => {
		setter.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
	return input.value;
}

function amountInput() {
	return element<HTMLInputElement>('input[inputmode="decimal"]');
}

function enterRecipient() {
	const address = inputValue(element<HTMLInputElement>('input[aria-label="Destination address"]'), recipient);
	expect(address).toBe(recipient);
	return address;
}

function available() {
	const control = button(/^Available:/);
	const match = /^Available:\s*([\d.,]+) (\S+)$/.exec((control.textContent ?? "").trim());
	if (!match) throw new Error(`Unexpected available balance: ${control.textContent}`);
	return { control, amount: match[1], asset: match[2] };
}

// All cases use the German number format and English labels. Editable inputs keep protocol decimals.
function protocolAmount(display: string) {
	return display.replaceAll(".", "").replace(",", ".");
}

async function clickDisplayedMax() {
	const { control, amount, asset } = available();
	await click(control);
	expect(amountInput().value).toBe(protocolAmount(amount));
	return { amount: amountInput().value, asset };
}

function reviewedField(label: string) {
	const field = Array.from(document.querySelectorAll("span")).find((span) => span.textContent === label);
	const value = field?.nextElementSibling?.textContent;
	if (!value) throw new Error(`Missing value on Send review: ${label}`);
	return value;
}

function displayedDirection() {
	const flip = element('button[aria-label="Flip transfer direction"]');
	return [flip.previousElementSibling?.textContent, flip.nextElementSibling?.textContent];
}

function displayedTokenId(label: string | null) {
	const metadata = tokens.find((token) => token.displayName === label);
	if (!metadata) throw new Error(`No protocol token for displayed asset: ${label}`);
	return `${metadata.name}:${metadata.tokenId}`;
}

let exchange: Awaited<ReturnType<typeof installScheduledExchange>>;
let root: Root;
let container: HTMLElement;
let client: QueryClient;
const close = vi.fn();

function render(modal: ReactNode) {
	act(() => root.render(<QueryClientProvider client={client}>{modal}</QueryClientProvider>));
}

beforeEach(async () => {
	vi.useFakeTimers();
	stubReducedMotion();
	client = new QueryClient();
	container = document.body.appendChild(document.createElement("div"));
	root = createI18nRoot(container);
	localStorage.setItem(
		STORAGE_KEYS.GLOBAL_SETTINGS,
		JSON.stringify({ state: { numberFormatLocale: "de-DE" }, version: 4 }),
	);
	window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEYS.GLOBAL_SETTINGS }));
	useBalances.setState(initialBalances());
	resetSendDraft();
	close.mockClear();
	preTransferCheck.mockReset().mockResolvedValue(activeDestination);
	exchange = await installScheduledExchange({
		preTransferCheck,
		userAbstraction: async () => useBalances.getState().accountAbstraction,
	});
	exchange.request.mockResolvedValue({ status: "ok", response: { type: "default" } });
});

afterEach(() => {
	act(() => root.unmount());
	client.clear();
	container.remove();
	resetSendDraft();
	localStorage.removeItem(STORAGE_KEYS.GLOBAL_SETTINGS);
	window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEYS.GLOBAL_SETTINGS }));
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function capturedAction() {
	expect(exchange.request).toHaveBeenCalledTimes(1);
	expect(close).toHaveBeenCalledExactlyOnceWith(false);
	return exchange.getAction();
}

describe("Send display to SDK request", () => {
	it("sends the spot Max to the checksummed recipient and for the asset shown on fee review", async () => {
		preTransferCheck.mockResolvedValue({ ...activeDestination, fee: "1", userHasSentTx: false });
		render(<SendModal open onOpenChange={close} initialAsset="UBTC" />);
		const address = enterRecipient();
		expect(element('[aria-label="Account"]').textContent).toBe("Spot Account");
		const selectedAsset = element('[aria-label="Asset"]').textContent;
		const max = await clickDisplayedMax();
		expect(max).toEqual({ amount: "2.12345678", asset: selectedAsset });
		await click(button("Send"));
		expect(exchange.request).not.toHaveBeenCalled();
		const reviewedAddress = reviewedField("Destination address");
		const [amount, asset] = reviewedField("Amount").split(" ");
		expect(reviewedAddress).toBe(address);
		expect(amount).toBe("2,12345678");
		expect(protocolAmount(amount)).toBe(max.amount);
		expect(asset).toBe(max.asset);
		await click(element('[role="checkbox"]'));
		await click(button("Send with Fee"));
		expect(preTransferCheck.mock.calls.map(([params]) => params)).toEqual([
			{ user: address, source: owner },
			{ user: reviewedAddress, source: owner },
		]);
		const action = capturedAction();
		expect(getAddress(String(action.destination))).toBe(getAddress(reviewedAddress));
		expect(action).toMatchObject({
			type: "spotSend",
			token: displayedTokenId(asset),
			amount: protocolAmount(amount),
		});
	});

	it.each([
		{ mode: "disabled", asset: "USDC", account: "Perps Account", input: "1,5", expected: "1.5" },
		{ mode: "unifiedAccount", asset: "UBTC", account: "Trading Account", input: "0,000000019", expected: "0.00000001" },
		{
			mode: "portfolioMargin",
			asset: "UBTC",
			account: "Trading Account",
			input: "0,123456789",
			expected: "0.12345678",
		},
	] as const)(
		"sends the displayed account, asset and accepted decimal input in $mode",
		async ({ mode, asset, account, input, expected }) => {
			useBalances.setState({ accountAbstraction: mode });
			render(<SendModal open onOpenChange={close} initialAccountType="perp" initialAsset={asset} />);
			const address = enterRecipient();
			const source = element('[aria-label="Account"]').textContent;
			const token = displayedTokenId(element('[aria-label="Asset"]').textContent);
			expect(source).toBe(account);
			const dex = source === "Trading Account" ? "spot" : "";
			const amount = inputValue(amountInput(), input);
			expect(amount).toBe(expected);
			await click(button("Send"));
			const action = capturedAction();
			expect(getAddress(String(action.destination))).toBe(getAddress(address));
			expect(action).toMatchObject({
				type: "sendAsset",
				amount,
				token,
				sourceDex: dex,
				destinationDex: dex,
			});
		},
	);
});

describe("Transfer display to SDK request", () => {
	it.each([false, true])("transfers the displayed USDC Max in the selected direction (flipped: %s)", async (flip) => {
		render(<TransferModal open onOpenChange={close} />);
		if (flip) await click(element('button[aria-label="Flip transfer direction"]'));
		const direction = displayedDirection();
		expect(direction).toEqual(flip ? ["Spot", "Perp"] : ["Perp", "Spot"]);
		const max = await clickDisplayedMax();
		expect(max.asset).toBe("USDC");
		expect(max.amount).toBe(flip ? "67.89" : "2345.67");
		await click(button("Transfer"));
		const action = capturedAction();
		expect(action).toMatchObject({ type: "usdClassTransfer", amount: max.amount, toPerp: direction[1] === "Perp" });
	});

	it("transfers exactly the tiny amount accepted from a comma decimal input", async () => {
		render(<TransferModal open onOpenChange={close} initialDirection="toPerp" />);
		const amount = inputValue(amountInput(), "0,01999999");
		expect(amount).toBe("0.01");
		const direction = displayedDirection();
		await click(button("Transfer"));
		expect(capturedAction()).toMatchObject({ type: "usdClassTransfer", amount, toPerp: direction[1] === "Perp" });
	});
});

it.each(["Send", "Transfer"] as const)(
	"%s rejects the clicked Max if its source balance falls before the SDK call",
	async (action) => {
		const error = vi.spyOn(toast, "error");
		const release = exchange.delayLegalCheck();
		if (action === "Send") {
			render(<SendModal open onOpenChange={close} />);
			enterRecipient();
		} else {
			render(<TransferModal open onOpenChange={close} />);
		}
		const max = await clickDisplayedMax();
		try {
			await click(button(action));
			expect(exchange.legalCheck).toHaveBeenCalledOnce();
			act(() => {
				if (action === "Transfer") useBalances.setState({ withdrawable: "0.01" });
				else useBalances.setState({ spotBalances: [{ coin: "USDC", token: 0, total: "0.01", hold: "0" }] });
			});
			expect(available().amount).toBe("0,01");
			expect(amountInput().value).toBe(max.amount);
		} finally {
			await act(async () => release());
		}
		expect(exchange.signTypedData).not.toHaveBeenCalled();
		expect(exchange.request).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledWith("Balance changed before submission. Review the updated balance and try again.");
		expect(close).toHaveBeenCalledExactlyOnceWith(false);
	},
);

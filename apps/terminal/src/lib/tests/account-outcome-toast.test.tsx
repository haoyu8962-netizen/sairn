// @vitest-environment jsdom

import { act, createContext, useContext } from "react";
import type { Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountOutcomeHost, accountOutcomeToast } from "@/components/funds-action/account-outcome-toast";
import { Toaster } from "@/components/ui/sonner";
import { createI18nRoot } from "./harness/react";

const initial: { env: string; clientKey: string; held: boolean; connected?: string } = {
	env: "Mainnet",
	clientKey: "0xabc",
	held: false,
};
const Identity = createContext(initial);
vi.mock("@sairn/hl-react/provider", () => ({ useHyperliquid: () => useContext(Identity) }));
vi.mock("@/hooks/trade/use-funds-session-hold", () => ({ useFundsSessionHold: () => useContext(Identity).held }));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => {
		const { connected } = useContext(Identity);
		return { walletConnected: connected !== undefined, connectedWalletAddress: connected };
	},
}));

describe("account-scoped funds receipts", () => {
	let container: HTMLDivElement;
	let root: Root;

	function setIdentity(value: typeof initial) {
		act(() =>
			root.render(
				<Identity.Provider value={value}>
					<Toaster />
					<AccountOutcomeHost />
				</Identity.Provider>,
			),
		);
	}
	async function flush(milliseconds = 0) {
		await act(() => vi.advanceTimersByTimeAsync(milliseconds));
	}

	beforeEach(() => {
		vi.useFakeTimers();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		setIdentity(initial);
	});
	afterEach(() => {
		act(() => {
			toast.dismiss();
			vi.runAllTimers();
			root.unmount();
		});
		container.remove();
		vi.useRealTimers();
	});

	it.each([
		{ ...initial, clientKey: "0xdef" },
		{ ...initial, env: "Testnet" },
		{ ...initial, clientKey: "disconnected" },
	])("withdraws the amount and explorer link before a covered receipt can reappear under %j", async (next) => {
		const notices = accountOutcomeToast({ env: initial.env, owner: initial.clientKey.toUpperCase() });
		const id = notices.success("Sent 123.45 USDC", { description: <a href="#receipt">Transaction hash</a> });
		await flush();
		expect(container.textContent).toContain("Sent 123.45 USDC");
		expect(container.querySelector('a[href="#receipt"]')).not.toBeNull();
		const other = toast.info("Other notification", { duration: Infinity });
		await flush(30_000);
		expect(container.querySelector('[data-front="false"]')?.textContent).toContain("Sent 123.45 USDC");

		setIdentity(next);
		expect(container.textContent).not.toContain("123.45");
		expect(container.querySelector('a[href="#receipt"]')).toBeNull();
		expect(container.textContent).toContain("Other notification");
		setIdentity(initial);
		expect(container.textContent).not.toContain("123.45");
		expect(container.querySelector('a[href="#receipt"]')).toBeNull();
		toast.dismiss(other);
		// Sonner schedules the remove flag across two animation frames, then waits for the exit animation.
		await flush(50);
		await flush(500);
		expect(container.querySelectorAll("[data-sonner-toast]")).toHaveLength(0);
		expect(toast.getToasts().some((entry) => entry.id === id)).toBe(false);
	});

	it("keeps an unknown outcome through a reconnect of the same wallet", async () => {
		const notices = accountOutcomeToast({ env: initial.env, owner: initial.clientKey });
		const id = notices.warning("Send status unknown", {
			duration: Infinity,
			description: <a href="#receipt">Transaction hash</a>,
		});
		await flush();
		setIdentity({ ...initial, clientKey: "disconnected", held: true });
		await flush(1000);
		expect(container.textContent).toContain("Send status unknown");
		expect(container.querySelector('a[href="#receipt"]')).not.toBeNull();
		setIdentity(initial);
		await flush(1000);
		expect(container.textContent).toContain("Send status unknown");
		expect(container.querySelector('a[href="#receipt"]')).not.toBeNull();
		expect(toast.getToasts().some((entry) => entry.id === id)).toBe(true);
	});

	it.each([
		{ ...initial, clientKey: "0xdef" },
		{ ...initial, clientKey: "disconnected" },
	])("withdraws a receipt held through a reconnect that settles on %j", async (settled) => {
		const notices = accountOutcomeToast({ env: initial.env, owner: initial.clientKey });
		notices.success("Sent 123.45 USDC", { description: <a href="#receipt">Transaction hash</a> });
		await flush();
		setIdentity({ ...initial, clientKey: "disconnected", held: true });
		expect(container.textContent).toContain("123.45");
		setIdentity(settled);
		expect(container.textContent).not.toContain("123.45");
		expect(container.querySelector('a[href="#receipt"]')).toBeNull();
		setIdentity(initial);
		expect(container.textContent).not.toContain("123.45");
	});

	it.each([
		["another wallet", "0xdef", false],
		["the same wallet", "0xABC", true],
		["no wallet yet", undefined, true],
	])("first shows a receipt during a switch only while the wallet reports %s", async (_, connected, shown) => {
		setIdentity({ ...initial, clientKey: "disconnected", held: true, connected });
		const notices = accountOutcomeToast({ env: initial.env, owner: initial.clientKey });
		notices.warning("Send status unknown", {
			duration: Infinity,
			description: <a href="#receipt">Transaction hash</a>,
		});
		await flush(1000);
		expect(container.textContent?.includes("Send status unknown")).toBe(shown);
		expect(container.querySelector('a[href="#receipt"]') !== null).toBe(shown);
	});

	it("withdraws a receipt when the network changes during a reconnect", async () => {
		const notices = accountOutcomeToast({ env: initial.env, owner: initial.clientKey });
		notices.success("Sent 123.45 USDC");
		await flush();
		setIdentity({ env: "Testnet", clientKey: "disconnected", held: true });
		expect(container.textContent).not.toContain("123.45");
	});

	it.each([
		{ ...initial, clientKey: "disconnected" },
		{ ...initial, clientKey: "0xdef" },
		{ ...initial, env: "Testnet" },
	])("shows a sent request's outcome that arrived under %j once its account is back", async (away) => {
		const notices = accountOutcomeToast({ env: initial.env, owner: "0xABC" }, { waitsForAccount: true });
		setIdentity(away);
		notices.warning("Send status unknown", { duration: Infinity, description: "Check your balances" });
		await flush(1000);
		expect(container.querySelectorAll("[data-sonner-toast]")).toHaveLength(0);

		setIdentity({ ...initial, clientKey: "0xdef" });
		setIdentity({ ...initial, clientKey: "disconnected", held: true });
		await flush(1000);
		expect(container.querySelectorAll("[data-sonner-toast]")).toHaveLength(0);

		setIdentity(initial);
		await flush(1000);
		expect(container.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);
		expect(container.textContent).toContain("Send status unknown");
		expect(container.textContent).toContain("Check your balances");

		act(() => void toast.dismiss());
		await flush(1000);
		setIdentity(away);
		setIdentity(initial);
		await flush(1000);
		expect(container.querySelectorAll("[data-sonner-toast]")).toHaveLength(0);
	});

	it("shows a sent request's outcome at once during a reconnect of its account", async () => {
		setIdentity({ ...initial, clientKey: "disconnected", held: true });
		accountOutcomeToast({ env: initial.env, owner: initial.clientKey }, { waitsForAccount: true }).success(
			"Sent 1 USDC",
		);
		await flush(1000);
		expect(container.textContent).toContain("Sent 1 USDC");
	});

	it.each([
		[
			"a checksummed session",
			"0xabcdef0000000000000000000000000000000001",
			"0xAbCdEf0000000000000000000000000000000001",
		],
		[
			"a checksummed receipt",
			"0xAbCdEf0000000000000000000000000000000001",
			"0xabcdef0000000000000000000000000000000001",
		],
	])("matches the initiating account case-insensitively for %s", async (_, owner, clientKey) => {
		setIdentity({ ...initial, clientKey });
		const notices = accountOutcomeToast({ env: initial.env, owner });
		notices.success("Sent 123.45 USDC", { description: <a href="#receipt">Transaction hash</a> });
		await flush(1000);
		expect(container.textContent).toContain("123.45");
		expect(container.querySelector('a[href="#receipt"]')).not.toBeNull();
	});
});

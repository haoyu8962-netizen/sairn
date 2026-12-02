// @vitest-environment jsdom

import { act, createContext, useContext } from "react";
import type { Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountOutcomeToast } from "@/components/funds-action/account-outcome-toast";
import { Toaster } from "@/components/ui/sonner";
import { createI18nRoot } from "./harness/react";

const initial = { env: "Mainnet", clientKey: "0xabc" };
const Identity = createContext(initial);
vi.mock("@sairn/hl-react/provider", () => ({ useHyperliquid: () => useContext(Identity) }));

describe("account-scoped funds receipts", () => {
	let container: HTMLDivElement;
	let root: Root;

	function setIdentity(value: typeof initial) {
		act(() =>
			root.render(
				<Identity.Provider value={value}>
					<Toaster />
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
});

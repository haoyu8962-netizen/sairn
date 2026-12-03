/** @vitest-environment jsdom */

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111" as string | undefined,
	isResolving: false,
	walletAddress: "0x1111111111111111111111111111111111111111" as string | undefined,
	walletConnected: true,
	connectedWalletAddress: "0x1111111111111111111111111111111111111111" as string | undefined,
	env: "Mainnet" as "Mainnet" | "Testnet",
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: session.address,
		isResolving: session.isResolving,
		walletAddress: session.walletAddress,
		walletConnected: session.walletConnected,
		connectedWalletAddress: session.connectedWalletAddress,
	}),
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ env: session.env }),
}));

import { useOwnerScopedSelection } from "@/hooks/trade/use-owner-scoped-selection";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";

let selection: ReturnType<typeof useOwnerScopedSelection<string>>;

function Probe() {
	selection = useOwnerScopedSelection<string>();
	return null;
}

describe("useOwnerScopedSelection", () => {
	let container: HTMLDivElement;
	let root: Root;

	function rerender(next: Partial<typeof session>) {
		Object.assign(session, next);
		act(() => root.render(createElement(Probe)));
	}

	beforeEach(() => {
		Object.assign(session, {
			address: A,
			isResolving: false,
			walletAddress: A,
			walletConnected: true,
			connectedWalletAddress: A,
			env: "Mainnet",
		});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		act(() => root.render(createElement(Probe)));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("drops the selection after a resolved switch to another account, so switching back does not reopen it", () => {
		act(() => selection.select("card"));
		expect(selection.value).toBe("card");

		rerender({ address: B });
		expect(selection.value).toBeNull();

		rerender({ address: A });
		expect(selection.value).toBeNull();
	});

	it("drops the selection after a network switch", () => {
		act(() => selection.select("card"));
		rerender({ env: "Testnet" });
		rerender({ env: "Mainnet" });
		expect(selection.value).toBeNull();
	});

	it("keeps the selection while the wallet session resolves", () => {
		act(() => selection.select("card"));
		rerender({ address: undefined, isResolving: true });
		expect(selection.value).toBe("card");

		rerender({ address: A, isResolving: false });
		expect(selection.value).toBe("card");
	});

	it("keeps the selection while the same wallet reconnects", () => {
		act(() => selection.select("card"));
		rerender({ address: undefined, isResolving: true, walletAddress: undefined, connectedWalletAddress: A });
		expect(selection.value).toBe("card");

		rerender({ address: A, isResolving: false, walletAddress: A });
		expect(selection.value).toBe("card");
	});

	it("drops the selection once another wallet account is observed while the session resolves", () => {
		act(() => selection.select("card"));
		rerender({ address: undefined, isResolving: true, walletAddress: undefined, connectedWalletAddress: B });
		expect(selection.value).toBeNull();

		rerender({ address: A, isResolving: false, walletAddress: A, connectedWalletAddress: A });
		expect(selection.value).toBeNull();
	});

	it("selects nothing without an account and clears on request", () => {
		rerender({ address: undefined });
		act(() => selection.select("card"));
		expect(selection.value).toBeNull();

		rerender({ address: A });
		act(() => selection.select("card"));
		act(() => selection.clear());
		expect(selection.value).toBeNull();
	});
});

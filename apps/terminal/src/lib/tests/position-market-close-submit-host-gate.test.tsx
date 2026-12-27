// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PositionMarketCloseSubmitHostGate } from "@/components/trade/components/position-market-close-submit-host-gate";
import { warmPositionMarketCloseSubmitHost } from "@/components/trade/components/position-market-close-submit-host-loader";
import {
	getPositionMarketCloseActions,
	getPositionMarketCloseModal,
	type PositionMarketCloseRef,
} from "@/stores/use-global-modal-store";

const mocks = vi.hoisted(() => ({
	hostImports: 0,
	hostImportFails: false,
	abandon: vi.fn(),
	identity: { resolved: true, owner: "0x1111111111111111111111111111111111111111", env: "Mainnet" } as
		| { resolved: false }
		| { resolved: true; owner: string | null; env: "Mainnet" | "Testnet" },
}));

vi.mock("@/hooks/trade/use-position-session-identity", () => ({
	usePositionSessionIdentity: () => mocks.identity,
}));

vi.mock("@/components/trade/positions/position-market-close-modal", () => {
	mocks.hostImports += 1;
	if (mocks.hostImportFails) throw new Error("Failed to fetch dynamically imported module");
	return {
		PositionMarketCloseSubmitHost: () => createElement("div", { "data-testid": "PositionMarketCloseSubmitHost" }),
	};
});

vi.mock("@/lib/trade/position-market-close-submitter", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/trade/position-market-close-submitter")>();
	return { ...actual, abandonWaitingPositionMarketCloseAttempts: mocks.abandon };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const USER = "0x1111111111111111111111111111111111111111" as const;
const positionRef: PositionMarketCloseRef = {
	coin: "xyz:CXMT",
	dex: "xyz",
	assetId: 120_031,
	szDecimals: 3,
	signedPositionSize: "2.500",
	markPx: "90",
	marginMode: "isolated",
};

async function flush() {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
}

describe("PositionMarketCloseSubmitHostGate", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.abandon.mockReset();
		mocks.identity = { resolved: true, owner: USER, env: "Mainnet" };
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		const session = getPositionMarketCloseModal();
		if (session) {
			getPositionMarketCloseActions().updatePhase(session.sessionId, "idle");
			getPositionMarketCloseActions().close(session.sessionId);
		}
	});

	it("does not load the host at mount and abandons waiting attempts only when it unmounts", async () => {
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
		await flush();

		expect(mocks.hostImports).toBe(0);
		expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).toBeNull();
		expect(mocks.abandon).not.toHaveBeenCalled();

		act(() => root.unmount());
		expect(mocks.abandon).toHaveBeenCalledOnce();
		root = createRoot(container);
	});

	it("asks again on every later intent after failed downloads, then mounts the host", async () => {
		mocks.hostImportFails = true;
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			act(() => warmPositionMarketCloseSubmitHost());
			await vi.waitFor(() => expect(mocks.hostImports).toBe(attempt));
			await flush();
		}
		expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).toBeNull();

		mocks.hostImportFails = false;
		act(() => {
			getPositionMarketCloseActions().open(positionRef, { owner: USER, env: "Mainnet" });
		});
		await act(async () => {
			await vi.waitFor(() =>
				expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).not.toBeNull(),
			);
		});
		expect(mocks.hostImports).toBe(5);
	});

	it("does not download the host again once it is loaded", async () => {
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
		expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).not.toBeNull();
		act(() => warmPositionMarketCloseSubmitHost());
		await flush();
		expect(mocks.hostImports).toBe(5);
	});

	function render() {
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
	}

	it.each(["confirmation", "direct"] as const)(
		"discards an idle %s session once the resolved account or network changes",
		(presentation) => {
			render();
			act(() => {
				getPositionMarketCloseActions().open(positionRef, { owner: USER, env: "Mainnet" }, presentation);
			});

			mocks.identity = { resolved: false };
			render();
			expect(getPositionMarketCloseModal()).not.toBeNull();

			mocks.identity = { resolved: true, owner: "0x2222222222222222222222222222222222222222", env: "Mainnet" };
			render();
			expect(getPositionMarketCloseModal()).toBeNull();
		},
	);

	it("discards an idle session on another network and keeps one for the same identity", () => {
		render();
		act(() => {
			getPositionMarketCloseActions().open(positionRef, { owner: USER, env: "Mainnet" });
		});
		render();
		expect(getPositionMarketCloseModal()).not.toBeNull();

		mocks.identity = { resolved: true, owner: USER, env: "Testnet" };
		render();
		expect(getPositionMarketCloseModal()).toBeNull();
	});

	it.each(["validating", "submitting", "reconciling"] as const)(
		"leaves a %s session with its attempt when the account changes",
		(phase) => {
			render();
			act(() => {
				const sessionId = getPositionMarketCloseActions().open(positionRef, { owner: USER, env: "Mainnet" }) ?? "";
				getPositionMarketCloseActions().dismiss(sessionId);
				getPositionMarketCloseActions().updatePhase(sessionId, phase);
			});

			mocks.identity = { resolved: true, owner: null, env: "Mainnet" };
			render();
			expect(getPositionMarketCloseModal()?.phase).toBe(phase);
		},
	);
});

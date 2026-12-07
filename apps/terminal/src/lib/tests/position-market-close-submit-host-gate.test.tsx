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
	abandon: vi.fn(),
	identity: { resolved: true, owner: "0x1111111111111111111111111111111111111111", env: "Mainnet" } as
		| { resolved: false }
		| { resolved: true; owner: string | null; env: "Mainnet" | "Testnet" },
}));

vi.mock("@/hooks/trade/use-position-session-identity", () => ({
	usePositionSessionIdentity: () => mocks.identity,
}));

vi.mock("@/components/trade/components/position-market-close-submit-host", () => {
	mocks.hostImports += 1;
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
		await Promise.resolve();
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

	it("loads and mounts the host once a market close session opens", async () => {
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
		act(() => {
			getPositionMarketCloseActions().open(positionRef, { owner: USER, env: "Mainnet" });
		});
		await act(async () => {
			await vi.waitFor(() =>
				expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).not.toBeNull(),
			);
		});
		expect(mocks.hostImports).toBe(1);
	});

	it("loads the host on intent from a positions surface without a session", async () => {
		act(() => root.render(createElement(PositionMarketCloseSubmitHostGate)));
		act(() => warmPositionMarketCloseSubmitHost());
		await act(async () => {
			await vi.waitFor(() =>
				expect(container.querySelector('[data-testid="PositionMarketCloseSubmitHost"]')).not.toBeNull(),
			);
		});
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

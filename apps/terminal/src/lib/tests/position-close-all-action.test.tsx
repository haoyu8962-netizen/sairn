/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111",
	clientKey: "0x1111111111111111111111111111111111111111",
	isConnected: true,
	isStale: false,
	missingMarket: false,
	marketsLoading: false,
	marketsError: false,
	positionsLoading: false,
	noPositions: false,
	size: "1.25",
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({ useWalletSession: () => data }));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({ clientKey: data.clientKey, env: "Mainnet" }),
	useMarkets: () => ({
		isLoading: data.marketsLoading,
		error: data.marketsError ? new Error("catalog unavailable") : null,
		getMarket: (coin: string) =>
			data.missingMarket
				? undefined
				: {
						assetId: coin === "HYPE" ? 0 : 100000,
						szDecimals: 2,
						kind: coin === "HYPE" ? "perp" : "builderPerp",
						quoteToken: { name: "USDE" },
					},
	}),
	useUserPositions: () => ({
		isLoading: data.positionsLoading,
		hasError: false,
		isStale: data.isStale,
		positions: data.noPositions
			? []
			: [
					{
						coin: "HYPE",
						dex: "",
						szi: data.size,
						positionValue: "125",
						unrealizedPnl: "5",
						leverage: { type: "cross" },
					},
					{
						coin: "xyz:TEST",
						dex: "xyz",
						szi: "-2.5",
						positionValue: "250",
						unrealizedPnl: "-1",
						leverage: { type: "isolated" },
					},
				],
	}),
}));

import {
	usePositionCloseAllAction,
	usePositionCloseAllSnapshotResolver,
} from "@/hooks/trade/use-position-close-all-action";
import {
	type PositionCloseAllSession,
	resetPositionDialogSessions,
	usePositionCloseAllSession,
	usePositionDialogActions,
} from "@/stores/use-position-dialog-store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("shared close-all entry", () => {
	let container: HTMLDivElement;
	let root: Root;
	let action: ReturnType<typeof usePositionCloseAllAction>;
	let resolver: ReturnType<typeof usePositionCloseAllSnapshotResolver>;
	let session: PositionCloseAllSession | null;
	let actions: ReturnType<typeof usePositionDialogActions>;

	function Probe() {
		action = usePositionCloseAllAction();
		resolver = usePositionCloseAllSnapshotResolver();
		session = usePositionCloseAllSession();
		actions = usePositionDialogActions();
		return null;
	}

	function render() {
		act(() => root.render(createElement(I18nProvider, { i18n }, createElement(Probe))));
	}

	beforeEach(() => {
		Object.assign(data, {
			isConnected: true,
			isStale: false,
			missingMarket: false,
			marketsLoading: false,
			marketsError: false,
			positionsLoading: false,
			noPositions: false,
			size: "1.25",
			clientKey: data.address,
		});
		resetPositionDialogSessions();
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		root = createRoot(container);
		render();
	});

	afterEach(() => {
		act(() => root.unmount());
		resetPositionDialogSessions();
		vi.restoreAllMocks();
	});

	it("captures the whole account at click time instead of aging from the first render", () => {
		vi.spyOn(Date, "now").mockReturnValue(1000);
		render();
		vi.spyOn(Date, "now").mockReturnValue(61000);
		act(() => action.open());
		expect(session?.snapshot.capturedAtMs).toBe(61000);
		expect(session?.snapshot.targets.map(({ coin, signedPositionSize }) => [coin, signedPositionSize])).toEqual([
			["HYPE", "1.25"],
			["xyz:TEST", "-2.5"],
		]);
		expect(session?.snapshot.summaryTotals.map(({ quoteSymbol }) => quoteSymbol)).toEqual(["USDC", "USDE"]);
	});

	it("keeps the first session for duplicate opens and rejects late cleanup after reopening", () => {
		const open = action.open;
		act(() => {
			open();
			open();
		});
		const first = session;
		expect(first).not.toBeNull();
		expect(action.canOpen).toBe(false);
		act(() => action.open());
		expect(session).toBe(first);
		if (!first) throw new Error("Missing session");
		act(() => actions.endCloseAll(first.sessionId));
		data.size = "3";
		render();
		act(() => action.open());
		const second = session;
		expect(second?.sessionId).not.toBe(first.sessionId);
		expect(second?.snapshot.targets[0].signedPositionSize).toBe("3");
		act(() => actions.endCloseAll(first.sessionId));
		expect(session).toBe(second);
	});

	it("refreshes only the current session's snapshot, and only for the same owner and network", () => {
		vi.spyOn(Date, "now").mockReturnValue(1000);
		act(() => action.open());
		const opened = session;
		if (!opened) throw new Error("Missing session");

		vi.spyOn(Date, "now").mockReturnValue(45000);
		data.size = "2";
		render();
		const refreshed = resolver.resolveSnapshot().snapshot;
		if (!refreshed) throw new Error("Missing refreshed snapshot");

		act(() => actions.refreshCloseAll("close-all:stale", refreshed));
		expect(session).toBe(opened);
		act(() =>
			actions.refreshCloseAll(opened.sessionId, { ...refreshed, owner: "0x2222222222222222222222222222222222222222" }),
		);
		expect(session).toBe(opened);
		act(() => actions.refreshCloseAll(opened.sessionId, { ...refreshed, env: "Testnet" }));
		expect(session).toBe(opened);

		act(() => actions.refreshCloseAll(opened.sessionId, refreshed));
		expect(session?.sessionId).toBe(opened.sessionId);
		expect(session?.snapshot.capturedAtMs).toBe(45000);
		expect(session?.snapshot.targets[0].signedPositionSize).toBe("2");
	});

	it.each([
		["another account", { owner: "0x2222222222222222222222222222222222222222", env: "Mainnet" }],
		["another network", { owner: "0x1111111111111111111111111111111111111111", env: "Testnet" }],
	] as const)(
		"disables the entry without a reason while a submitted session of %s holds the slot",
		(_label, foreign) => {
			act(() => actions.openCloseAll({ ...foreign, capturedAtMs: 1, targets: [], summaryTotals: [] }));
			const foreignId = session?.sessionId ?? "";
			expect(action.canOpen).toBe(true);
			expect(action.unavailableReason).toBeNull();

			act(() => actions.markSubmitted("closeAll", foreignId));
			expect(action.canOpen).toBe(false);
			expect(action.unavailableReason).toBeNull();
			act(() => action.open());
			expect(session?.sessionId).toBe(foreignId);

			act(() => actions.endCloseAll(foreignId));
			expect(action.canOpen).toBe(true);
			act(() => action.open());
			expect(session?.sessionId).not.toBe(foreignId);
			expect(session?.snapshot.owner).toBe(data.address);
		},
	);

	it("lets the current account replace an unsubmitted session of another account", () => {
		act(() =>
			actions.openCloseAll({
				owner: "0x2222222222222222222222222222222222222222",
				env: "Mainnet",
				capturedAtMs: 1,
				targets: [],
				summaryTotals: [],
			}),
		);
		const foreignId = session?.sessionId;
		expect(action.canOpen).toBe(true);
		expect(action.unavailableReason).toBeNull();
		act(() => action.open());
		expect(session?.sessionId).not.toBe(foreignId);
		expect(session?.snapshot.owner).toBe(data.address);
	});

	it.each(["marketsLoading", "marketsError"] as const)(
		"does not tell a confirmed empty account that Close all waits for markets (%s)",
		(key) => {
			data.noPositions = true;
			data[key] = true;
			render();
			expect(action.canOpen).toBe(false);
			expect(action.unavailableReason).toBe("Close all is currently unavailable.");

			data.noPositions = false;
			render();
			expect(action.unavailableReason).toBe("Close all is unavailable until every position market has loaded.");
		},
	);

	it("keeps the waiting reason while the positions snapshot has not arrived", () => {
		data.noPositions = true;
		data.positionsLoading = true;
		data.marketsLoading = true;
		render();
		expect(action.unavailableReason).toBe("Close all is unavailable until every position market has loaded.");
	});

	it.each(["isStale", "missingMarket"] as const)("does not create a partial snapshot when %s is true", (key) => {
		data[key] = true;
		render();
		expect(action.canOpen).toBe(false);
		act(() => action.open());
		expect(session).toBeNull();
		data[key] = false;
		render();
		expect(action.canOpen).toBe(true);
	});
});

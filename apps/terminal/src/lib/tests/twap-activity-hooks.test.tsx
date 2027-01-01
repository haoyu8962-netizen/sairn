// @vitest-environment jsdom

import type {
	TwapHistoryResponse,
	UserFillsResponse,
	UserTwapHistoryWsEvent,
	UserTwapSliceFillsResponse,
	UserTwapSliceFillsWsEvent,
} from "@nktkas/hyperliquid";
import { getAccumulateConfig } from "@sairn/hl-react/registries/subscription";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TWAP_HISTORY_ROWS } from "@/config/trade";
import { useTwapHistory } from "@/hooks/trade/use-twap-history";
import { useTwapSliceFills } from "@/hooks/trade/use-twap-slice-fills";

const ADDRESS_A = "0x1111111111111111111111111111111111111111" as const;
const ADDRESS_B = "0x2222222222222222222222222222222222222222" as const;

const mocks = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111" as `0x${string}` | undefined,
	isConnected: true,
	historyQuery: {
		data: [] as TwapHistoryResponse | undefined,
		error: null as unknown,
		fetchStatus: "idle" as "fetching" | "idle" | "paused",
		isError: false,
		refetch: vi.fn(),
	},
	fillsQuery: {
		data: [] as UserTwapSliceFillsResponse | undefined,
		error: null as unknown,
		fetchStatus: "idle" as "fetching" | "idle" | "paused",
		isError: false,
		refetch: vi.fn(),
	},
	historySubscription: {
		data: undefined as UserTwapHistoryWsEvent | undefined,
		error: undefined as unknown,
		isFromPreviousConnection: false,
		isStale: false,
		status: "active" as "idle" | "subscribing" | "active" | "error",
	},
	fillsSubscription: {
		data: undefined as UserTwapSliceFillsWsEvent | undefined,
		error: undefined as unknown,
		isStale: false,
		status: "active" as "idle" | "subscribing" | "active" | "error",
	},
	useInfo: vi.fn(),
	useSubscription: vi.fn(),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: mocks.address, isConnected: mocks.isConnected }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useInfo: (method: string, ...args: unknown[]) => {
		mocks.useInfo(method, ...args);
		return method === "twapHistory" ? mocks.historyQuery : mocks.fillsQuery;
	},
	useSubscription: (method: string, ...args: unknown[]) => {
		mocks.useSubscription(method, ...args);
		return method === "userTwapHistory" ? mocks.historySubscription : mocks.fillsSubscription;
	},
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let historyResult: ReturnType<typeof useTwapHistory> | null = null;
let fillsResult: ReturnType<typeof useTwapSliceFills> | null = null;

function createTwapHistory(index: number): TwapHistoryResponse[number] {
	return {
		state: {
			coin: "BTC",
			executedNtl: "0",
			executedSz: "0",
			minutes: 10,
			randomize: false,
			reduceOnly: false,
			side: "B",
			stopPx: null,
			sz: "0.01",
			timestamp: 1_000_000 + index,
			trigger: null,
			user: ADDRESS_A,
		},
		status: { status: "finished" },
		time: 2_000_000 + index,
		twapId: index,
	};
}

function createTwapFill(index: number): UserTwapSliceFillsResponse[number] {
	const fill: UserFillsResponse[number] = {
		closedPnl: "0",
		coin: "BTC",
		crossed: true,
		dir: "Open Long",
		fee: "0.01",
		feeToken: "USDC",
		hash: `0x${"0".repeat(64)}`,
		oid: index,
		px: "60000",
		side: "B",
		startPosition: "0",
		sz: "0.01",
		tid: index,
		time: 2_000_000 + index,
		twapId: index,
	};
	return { fill, twapId: index };
}

function Probe() {
	historyResult = useTwapHistory();
	fillsResult = useTwapSliceFills();
	return null;
}

describe("TWAP activity hooks", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		historyResult = null;
		fillsResult = null;
		mocks.address = ADDRESS_A;
		mocks.isConnected = true;
		mocks.historyQuery.data = [];
		mocks.historyQuery.error = null;
		mocks.historyQuery.fetchStatus = "idle";
		mocks.historyQuery.isError = false;
		mocks.historyQuery.refetch.mockReset();
		mocks.fillsQuery.data = [];
		mocks.fillsQuery.error = null;
		mocks.fillsQuery.fetchStatus = "idle";
		mocks.fillsQuery.isError = false;
		mocks.fillsQuery.refetch.mockReset();
		mocks.historySubscription.data = undefined;
		mocks.historySubscription.error = undefined;
		mocks.historySubscription.isStale = false;
		mocks.historySubscription.status = "active";
		mocks.fillsSubscription.data = undefined;
		mocks.fillsSubscription.error = undefined;
		mocks.fillsSubscription.isStale = false;
		mocks.fillsSubscription.status = "active";
		mocks.useInfo.mockReset();
		mocks.useSubscription.mockReset();
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function renderHooks() {
		act(() => root.render(<Probe />));
		if (!historyResult || !fillsResult) throw new Error("Missing TWAP hook results");
		return { history: historyResult, fills: fillsResult };
	}

	it("keeps valid REST data visible and exposes realtime subscription failures", () => {
		const historyError = new Error("TWAP history WebSocket unavailable");
		const fillsError = new Error("TWAP fills WebSocket unavailable");
		mocks.historySubscription.status = "error";
		mocks.historySubscription.error = historyError;
		mocks.fillsSubscription.status = "error";
		mocks.fillsSubscription.error = fillsError;

		const result = renderHooks();

		expect(result.history.status).toBe("ready");
		expect(result.history.isRealtimeDegraded).toBe(true);
		expect(result.history.realtimeError).toBe(historyError);
		expect(result.fills.status).toBe("ready");
		expect(result.fills.isRealtimeDegraded).toBe(true);
		expect(result.fills.realtimeError).toBe(fillsError);
	});

	it("confirms an empty list only for a current REST answer on a live stream", () => {
		const current = renderHooks();
		expect(current.history.canConfirmEmpty).toBe(true);
		expect(current.fills.canConfirmEmpty).toBe(true);

		const notCurrent: Array<() => void> = [
			() => {
				mocks.historyQuery.isError = true;
				mocks.fillsQuery.isError = true;
			},
			() => {
				mocks.historyQuery.fetchStatus = "fetching";
				mocks.fillsQuery.fetchStatus = "fetching";
			},
			() => {
				mocks.historyQuery.fetchStatus = "paused";
				mocks.fillsQuery.fetchStatus = "paused";
			},
			() => {
				mocks.historySubscription.status = "subscribing";
				mocks.fillsSubscription.status = "subscribing";
			},
			() => {
				mocks.historySubscription.isStale = true;
				mocks.fillsSubscription.isStale = true;
			},
			() => {
				mocks.historySubscription.status = "error";
				mocks.fillsSubscription.status = "error";
			},
			() => {
				mocks.historyQuery.data = undefined;
				mocks.fillsQuery.data = undefined;
			},
		];
		for (const apply of notCurrent) {
			mocks.historyQuery.data = [];
			mocks.historyQuery.fetchStatus = "idle";
			mocks.historyQuery.isError = false;
			mocks.fillsQuery.data = [];
			mocks.fillsQuery.fetchStatus = "idle";
			mocks.fillsQuery.isError = false;
			mocks.historySubscription.isStale = false;
			mocks.historySubscription.status = "active";
			mocks.fillsSubscription.isStale = false;
			mocks.fillsSubscription.status = "active";
			apply();
			act(() => root.render(null));
			const result = renderHooks();
			expect(result.history.canConfirmEmpty).toBe(false);
			expect(result.fills.canConfirmEmpty).toBe(false);
		}
	});

	it("does not confirm an empty list while the device is offline, although the request is settled and the stream active", () => {
		const setOnline = (online: boolean) => {
			Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
			window.dispatchEvent(new Event(online ? "online" : "offline"));
		};
		try {
			expect(renderHooks().history.canConfirmEmpty).toBe(true);

			act(() => setOnline(false));

			expect(mocks.historyQuery.fetchStatus).toBe("idle");
			expect(mocks.historySubscription).toMatchObject({ isStale: false, status: "active" });
			expect(historyResult?.canConfirmEmpty).toBe(false);
			expect(fillsResult?.canConfirmEmpty).toBe(false);
			expect(historyResult?.status).toBe("ready");

			act(() => setOnline(true));

			expect(historyResult?.canConfirmEmpty).toBe(true);
			expect(fillsResult?.canConfirmEmpty).toBe(true);
		} finally {
			setOnline(true);
		}
	});

	it("refreshes the REST snapshot and creates fresh subscription identities on retry", () => {
		mocks.historySubscription.status = "error";
		mocks.fillsSubscription.status = "error";
		const result = renderHooks();

		act(() => {
			result.history.retryRealtime();
			result.fills.retryRealtime();
		});

		expect(mocks.historyQuery.refetch).toHaveBeenCalledTimes(1);
		expect(mocks.fillsQuery.refetch).toHaveBeenCalledTimes(1);
		expect(mocks.useSubscription).toHaveBeenCalledWith(
			"userTwapHistory",
			{ user: ADDRESS_A },
			{ enabled: true, refreshKey: 1 },
		);
		expect(mocks.useSubscription).toHaveBeenCalledWith(
			"userTwapSliceFills",
			{ user: ADDRESS_A },
			{ enabled: true, refreshKey: 1 },
		);
	});

	it("loads the documented 2000-row TWAP result incrementally", () => {
		mocks.historyQuery.data = Array.from({ length: 250 }, (_, index) => createTwapHistory(index));
		mocks.fillsQuery.data = Array.from({ length: 250 }, (_, index) => createTwapFill(index));
		const initial = renderHooks();

		expect(initial.history.history).toHaveLength(200);
		expect(initial.history.hasMore).toBe(true);
		expect(initial.fills.fills).toHaveLength(200);
		expect(initial.fills.hasMore).toBe(true);

		act(() => {
			initial.history.loadMore();
			initial.fills.loadMore();
		});

		expect(historyResult?.history).toHaveLength(250);
		expect(historyResult?.hasMore).toBe(false);
		expect(fillsResult?.fills).toHaveLength(250);
		expect(fillsResult?.hasMore).toBe(false);
	});

	it("knows when a TWAP was activated although that event is below the visible rows", () => {
		mocks.historyQuery.data = Array.from({ length: 250 }, (_, index) => createTwapHistory(index)).map((entry, index) =>
			index === 0 ? { ...entry, status: { status: "activated" }, twapId: 9_000 } : entry,
		);
		const { history } = renderHooks();

		expect(history.history.some((entry) => entry.twapId === 9_000)).toBe(false);
		expect(history.activationTimes.get(9_000)).toBe((mocks.historyQuery.data[0]?.time ?? 0) * 1000);
	});

	it("knows when a TWAP was activated although newer events fill the whole displayed history", () => {
		const activated = { ...createTwapHistory(0), status: { status: "activated" as const }, twapId: 9_000 };
		mocks.historyQuery.data = [
			activated,
			...Array.from({ length: MAX_TWAP_HISTORY_ROWS }, (_, index) => createTwapHistory(index + 1)),
		];
		const { history } = renderHooks();

		expect(history.activationTimes.get(9_000)).toBe(activated.time * 1000);
	});

	it("uses the history limit the subscription keeps, which decides whether an event may have been pushed out", () => {
		expect(getAccumulateConfig("userTwapHistory")?.buffer.maxSize).toBe(MAX_TWAP_HISTORY_ROWS);
	});

	it("does not confirm an empty list from a stream history kept from before a disconnect", () => {
		expect(renderHooks().history.canConfirmEmpty).toBe(true);
		mocks.historySubscription.isFromPreviousConnection = true;
		try {
			act(() => root.render(null));
			expect(renderHooks().history.canConfirmEmpty).toBe(false);
		} finally {
			mocks.historySubscription.isFromPreviousConnection = false;
		}
	});

	it("resets the visible window when the connected user changes", () => {
		mocks.historyQuery.data = Array.from({ length: 250 }, (_, index) => createTwapHistory(index));
		mocks.fillsQuery.data = Array.from({ length: 250 }, (_, index) => createTwapFill(index));
		const initial = renderHooks();
		act(() => {
			initial.history.loadMore();
			initial.fills.loadMore();
		});

		mocks.address = ADDRESS_B;
		renderHooks();

		expect(historyResult?.history).toHaveLength(200);
		expect(fillsResult?.fills).toHaveLength(200);
	});
});

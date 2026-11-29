// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import type {
	HistoricalOrdersResponse,
	UserFillsResponse,
	UserFundingResponse,
	UserTwapSliceFillsResponse,
} from "@nktkas/hyperliquid";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFundingHistory } from "@/hooks/trade/use-funding-history";
import {
	useFundingHistoryCsvExport,
	useHistoricalOrdersCsvExport,
	useUserFillsCsvExport,
} from "@/hooks/trade/use-history-csv-export";
import { useTwapFillHistoryCsv } from "@/hooks/trade/use-twap-fill-history-csv";
import { formatDateTime } from "@/lib/format";
import { clearHistoryWalkPacersForTests } from "@/lib/trade/history-walk-pacer";
import { createI18nRoot } from "./harness/react";

const mocks = vi.hoisted(() => ({
	address: "0x1111111111111111111111111111111111111111" as `0x${string}`,
	downloadCsv: vi.fn(),
	historicalOrders: vi.fn(),
	userFunding: vi.fn(),
	userFillsByTime: vi.fn(),
	userTwapSliceFillsByTime: vi.fn(),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: mocks.address,
		isConnected: true,
	}),
}));

vi.mock("@/lib/csv", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/csv")>()),
	downloadCsv: mocks.downloadCsv,
}));

vi.mock("@/lib/hyperliquid", () => ({
	getInfoClient: () => ({
		historicalOrders: mocks.historicalOrders,
		userFunding: mocks.userFunding,
		userFillsByTime: mocks.userFillsByTime,
		userTwapSliceFillsByTime: mocks.userTwapSliceFillsByTime,
	}),
	useHyperliquid: () => ({ env: "Mainnet", info: { userFunding: mocks.userFunding } }),
	useMarkets: () => ({
		getSzDecimals: (coin: string) => (coin === "BTC" ? 5 : 2),
	}),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => "en-US",
	useIsTestnet: () => false,
}));

vi.mock("sonner", () => ({
	toast: {
		dismiss: vi.fn(),
		error: vi.fn(),
		loading: vi.fn(() => "toast-id"),
		success: vi.fn(),
		warning: vi.fn(),
	},
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function createFill(overrides: Partial<UserFillsResponse[number]> = {}): UserFillsResponse[number] {
	return {
		closedPnl: "0",
		coin: "BTC",
		crossed: true,
		dir: "Open Long",
		fee: "0.01",
		feeToken: "USDC",
		hash: `0x${"1".repeat(64)}`,
		oid: 42,
		px: "63000",
		side: "B",
		startPosition: "0",
		sz: "0.01",
		tid: 100,
		time: 1000,
		twapId: null,
		...overrides,
	};
}

function createOrder(): HistoricalOrdersResponse[number] {
	return {
		order: {
			children: [],
			cloid: null,
			coin: "BTC",
			isPositionTpsl: false,
			isTrigger: false,
			limitPx: "63000",
			oid: 42,
			orderType: "Limit",
			origSz: "0.01",
			reduceOnly: false,
			side: "B",
			sz: "0",
			tif: "Gtc",
			timestamp: 1000,
			triggerCondition: "N/A",
			triggerPx: "0",
		},
		status: "filled",
		statusTimestamp: 2000,
	};
}

function createRestFunding(time: number): UserFundingResponse[number] {
	return {
		delta: { coin: "BTC", fundingRate: "0.0001", nSamples: null, szi: "1", type: "funding", usdc: "0.1" },
		hash: `0x${time.toString(16).padStart(64, "0")}`,
		time,
	};
}

function serveFundingPages(count: number) {
	const entries = Array.from({ length: count }, (_, index) => createRestFunding(index + 1));
	mocks.userFunding.mockImplementation(async ({ endTime, startTime }: { endTime: number; startTime: number }) =>
		entries.filter((entry) => entry.time >= startTime && entry.time <= endTime).slice(0, 500),
	);
}

describe("account history CSV exports", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.address = "0x1111111111111111111111111111111111111111";
		mocks.historicalOrders.mockReset();
		mocks.userFunding.mockReset();
		mocks.userFillsByTime.mockReset();
		mocks.userTwapSliceFillsByTime.mockReset();
		clearHistoryWalkPacersForTests();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	function startExport(hook: { exportCsv: () => Promise<void> }) {
		let pendingExport: Promise<void> | undefined;
		act(() => {
			pendingExport = hook.exportCsv();
		});
		return pendingExport;
	}

	async function advancePacedExport(delayMs: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(delayMs);
		});
	}

	it("exports only non-TWAP fills from the general fills endpoint", async () => {
		const ordinaryFill = createFill();
		const zeroIdTwapFill = createFill({ oid: 43, tid: 101, time: 2000, twapId: 0 });
		const twapFill = createFill({ oid: 44, tid: 102, time: 3000, twapId: 7 });
		mocks.userFillsByTime.mockResolvedValueOnce([ordinaryFill, zeroIdTwapFill, twapFill]);
		let hookValue: ReturnType<typeof useUserFillsCsvExport> | null = null;
		function Probe() {
			hookValue = useUserFillsCsvExport({
				filename: "fills.csv",
				buildRows: (fills) => fills.map((fill) => [fill.coin, String(fill.twapId)]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing fills export hook");

		await act(async () => hookValue?.exportCsv());

		expect(mocks.userFillsByTime).toHaveBeenCalled();
		expect(mocks.userTwapSliceFillsByTime).not.toHaveBeenCalled();
		expect(mocks.downloadCsv).toHaveBeenCalledWith("fills.csv", [["BTC", "null"]]);
	});

	it("P2-9 never downloads or reports success when a funding page contains malformed decimals", async () => {
		mocks.userFunding.mockResolvedValue([
			{ time: 1, delta: { coin: "BTC", fundingRate: "-0.0001", szi: "-1.2300", usdc: "-0.0100" } },
			{ time: 2, delta: { coin: "BTC", fundingRate: "?", szi: "?", usdc: "not-a-number" } },
		]);
		let hookValue: ReturnType<typeof useFundingHistoryCsvExport> | null = null;
		function Probe() {
			hookValue = useFundingHistoryCsvExport({
				filename: "funding.csv",
				buildRows: (items) => items.map((funding) => [funding.usdc]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		await act(async () => hookValue?.exportCsv());
		expect(mocks.downloadCsv).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledWith("Failed to export funding payments.", expect.anything());
	});

	it("P3-1 describes the order API boundary without claiming older orders were dropped", async () => {
		const order = createOrder();
		mocks.historicalOrders.mockResolvedValue(
			Array.from({ length: 2_000 }, (_, index) => ({
				...order,
				order: { ...order.order, oid: index + 1 },
			})),
		);
		let hookValue: ReturnType<typeof useHistoricalOrdersCsvExport> | null = null;
		function Probe() {
			hookValue = useHistoricalOrdersCsvExport({
				filename: "orders.csv",
				buildRows: (entries) => entries.map((entry) => [entry.coin]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		await act(async () => hookValue?.exportCsv());
		expect(mocks.downloadCsv.mock.calls[0]?.[1]).toHaveLength(2_000);
		expect(toast.warning).toHaveBeenCalledWith("Up to 2000 most recent ordinary orders", expect.anything());
	});

	it("walks the full fills range within the shared history budget and exports the latest 10000 records", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		const fills = Array.from({ length: 12_001 }, (_, index) =>
			createFill({ oid: index + 1, tid: index + 1, time: index + 1 }),
		);
		mocks.userFillsByTime.mockImplementation(async ({ endTime, startTime }: { endTime: number; startTime: number }) =>
			fills.filter((fill) => fill.time >= startTime && fill.time <= endTime).slice(0, 2_000),
		);
		let hookValue: ReturnType<typeof useUserFillsCsvExport> | null = null;
		function Probe() {
			hookValue = useUserFillsCsvExport({
				filename: "fills.csv",
				buildRows: (items) => items.map((fill) => [String(fill.tid)]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing fills export hook");

		const pendingExport = startExport(hookValue);
		await advancePacedExport(59_000);

		expect(mocks.userFillsByTime).toHaveBeenCalledTimes(6);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		const rows = mocks.downloadCsv.mock.calls[0]?.[1] as string[][];
		expect(mocks.userFillsByTime).toHaveBeenCalledTimes(7);
		expect(rows).toHaveLength(10_000);
		expect(rows.at(0)).toEqual(["2002"]);
		expect(rows.at(-1)).toEqual(["12001"]);
	});

	it("does not count TWAP fills against the latest 10000 ordinary fills", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		const fills = Array.from({ length: 15_000 }, (_, index) => {
			const id = index + 1;
			return createFill({ oid: id, tid: id, time: id, twapId: id % 5 === 0 ? 7 : null });
		});
		mocks.userFillsByTime.mockImplementation(async ({ endTime, startTime }: { endTime: number; startTime: number }) =>
			fills.filter((fill) => fill.time >= startTime && fill.time <= endTime).slice(0, 2_000),
		);
		let hookValue: ReturnType<typeof useUserFillsCsvExport> | null = null;
		function Probe() {
			hookValue = useUserFillsCsvExport({
				filename: "fills.csv",
				buildRows: (items) => items.map((fill) => [String(fill.tid)]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing fills export hook");

		const pendingExport = startExport(hookValue);
		await advancePacedExport(60_000);
		await act(async () => pendingExport);

		const rows = mocks.downloadCsv.mock.calls[0]?.[1] as string[][];
		expect(mocks.userFillsByTime).toHaveBeenCalledTimes(8);
		expect(rows).toHaveLength(10_000);
		expect(rows.at(0)).toEqual(["2501"]);
		expect(rows.at(-1)).toEqual(["14999"]);
		expect(rows.every(([tid]) => Number(tid) % 5 !== 0)).toBe(true);
	});

	it("waits a full minute before retrying a rate-limited fills page that carries no Retry-After", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			mocks.userFillsByTime
				.mockRejectedValueOnce(
					Object.assign(new Error("rate limited"), { response: { headers: { get: () => null }, status: 429 } }),
				)
				.mockResolvedValue([createFill()]);
			let hookValue: ReturnType<typeof useUserFillsCsvExport> | null = null;
			function Probe() {
				hookValue = useUserFillsCsvExport({
					filename: "fills.csv",
					buildRows: (items) => items.map((fill) => [String(fill.tid)]),
				});
				return null;
			}
			act(() => root.render(<Probe />));
			if (!hookValue) throw new Error("Missing fills export hook");

			let pendingExport: Promise<void> | undefined;
			act(() => {
				pendingExport = hookValue?.exportCsv();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(59_000);
			});
			expect(mocks.userFillsByTime).toHaveBeenCalledTimes(1);
			expect(toast.error).not.toHaveBeenCalled();

			await act(async () => {
				await vi.advanceTimersByTimeAsync(1_000);
			});
			await act(async () => pendingExport);
			expect(mocks.userFillsByTime).toHaveBeenCalledTimes(2);
			expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it("paces funding export pages within the shared history budget", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		serveFundingPages(20_000);
		let hookValue: ReturnType<typeof useFundingHistoryCsvExport> | null = null;
		function Probe() {
			hookValue = useFundingHistoryCsvExport({
				filename: "funding.csv",
				buildRows: (items) => items.map((funding) => [String(funding.time)]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing funding export hook");

		const pendingExport = startExport(hookValue);
		await advancePacedExport(59_000);

		expect(mocks.userFunding).toHaveBeenCalledTimes(16);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1_000);

		expect(mocks.userFunding).toHaveBeenCalledTimes(32);

		await advancePacedExport(60_000);
		await act(async () => pendingExport);

		expect(mocks.userFunding).toHaveBeenCalledTimes(41);
		expect(mocks.downloadCsv.mock.calls[0]?.[1]).toHaveLength(20_000);
		expect(toast.success).toHaveBeenCalledWith("CSV exported.", { id: "toast-id" });
	});

	it("waits a full minute before retrying a rate-limited funding page that carries no Retry-After", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		mocks.userFunding
			.mockRejectedValueOnce(
				Object.assign(new Error("rate limited"), { response: { headers: { get: () => null }, status: 429 } }),
			)
			.mockResolvedValue([createRestFunding(1_000)]);
		let hookValue: ReturnType<typeof useFundingHistoryCsvExport> | null = null;
		function Probe() {
			hookValue = useFundingHistoryCsvExport({
				filename: "funding.csv",
				buildRows: (items) => items.map((funding) => [String(funding.time)]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing funding export hook");

		const pendingExport = startExport(hookValue);
		await advancePacedExport(59_000);

		expect(mocks.userFunding).toHaveBeenCalledTimes(1);
		expect(toast.error).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userFunding).toHaveBeenCalledTimes(2);
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
	});

	it("makes the funding history page wait for the weight a TWAP export already spent in the tab", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		mocks.userTwapSliceFillsByTime.mockImplementation(
			async ({ endTime, startTime }: { endTime: number; startTime: number }) =>
				Array.from({ length: 12_001 }, (_, index) => ({
					fill: createFill({ oid: index + 1, tid: index + 1, time: index + 1 }),
					twapId: 7,
				}))
					.filter((entry) => entry.fill.time >= startTime && entry.fill.time <= endTime)
					.slice(0, 2_000),
		);
		mocks.userFunding.mockResolvedValue([createRestFunding(Date.now() - 1_000)]);
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		let twapHook: ReturnType<typeof useTwapFillHistoryCsv> | null = null;
		let fundingStatus: string | null = null;
		function TwapProbe() {
			twapHook = useTwapFillHistoryCsv();
			return null;
		}
		function FundingProbe() {
			fundingStatus = useFundingHistory(mocks.address).status;
			return null;
		}
		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<TwapProbe />
				</QueryClientProvider>,
			),
		);
		if (!twapHook) throw new Error("Missing TWAP fill export hook");

		const pendingExport = startExport(twapHook);
		await advancePacedExport(1_000);
		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(6);

		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<TwapProbe />
					<FundingProbe />
				</QueryClientProvider>,
			),
		);
		await advancePacedExport(57_000);

		expect(mocks.userFunding).not.toHaveBeenCalled();
		expect(fundingStatus).toBe("loading");

		await advancePacedExport(2_000);
		await act(async () => pendingExport);
		await advancePacedExport(1);

		expect(mocks.userFunding).toHaveBeenCalledTimes(1);
		expect(fundingStatus).toBe("ready");
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
		queryClient.clear();
	});

	it("keeps ordinary order export separate from TWAP lifecycle history", async () => {
		mocks.historicalOrders.mockResolvedValue([createOrder()]);
		let hookValue: ReturnType<typeof useHistoricalOrdersCsvExport> | null = null;
		function Probe() {
			hookValue = useHistoricalOrdersCsvExport({
				filename: "orders.csv",
				buildRows: (entries) => entries.map((entry) => [entry.kind, entry.coin]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing orders export hook");

		await act(async () => hookValue?.exportCsv());

		expect(mocks.historicalOrders).toHaveBeenCalled();
		expect(mocks.downloadCsv).toHaveBeenCalledWith("orders.csv", [["order", "BTC"]]);
	});

	it("fails closed when a fills export page exceeds the 2000-item API boundary", async () => {
		mocks.userFillsByTime.mockResolvedValueOnce(
			Array.from({ length: 2_001 }, (_, index) => createFill({ oid: index + 1, tid: index + 1, time: index + 1 })),
		);
		let hookValue: ReturnType<typeof useUserFillsCsvExport> | null = null;
		function Probe() {
			hookValue = useUserFillsCsvExport({
				filename: "fills.csv",
				buildRows: (fills) => fills.map((fill) => [fill.coin]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing fills export hook");

		await act(async () => hookValue?.exportCsv());

		expect(mocks.downloadCsv).not.toHaveBeenCalled();
	});

	it("fails closed when the order export response exceeds the 2000-item API boundary", async () => {
		mocks.historicalOrders.mockResolvedValueOnce(Array.from({ length: 2_001 }, () => createOrder()));
		let hookValue: ReturnType<typeof useHistoricalOrdersCsvExport> | null = null;
		function Probe() {
			hookValue = useHistoricalOrdersCsvExport({
				filename: "orders.csv",
				buildRows: (entries) => entries.map((entry) => [entry.kind]),
			});
			return null;
		}
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing order export hook");

		await act(async () => hookValue?.exportCsv());

		expect(mocks.downloadCsv).not.toHaveBeenCalled();
	});
});

function createSliceFill(fill: Partial<UserFillsResponse[number]>, twapId = 7): UserTwapSliceFillsResponse[number] {
	return { fill: createFill({ twapId: null, ...fill }), twapId };
}

function serveTwapPages(entries: readonly UserTwapSliceFillsResponse[number][], pageSize = 2_000) {
	mocks.userTwapSliceFillsByTime.mockImplementation(
		async ({ endTime, startTime }: { endTime: number; startTime: number }) =>
			entries.filter((entry) => entry.fill.time >= startTime && entry.fill.time <= endTime).slice(0, pageSize),
	);
}

const ZH_CSV_LABELS: Record<string, string> = {
	Asset: "资产",
	"Close Long": "平多",
	Direction: "方向",
	"Open Long": "开多",
	Time: "时间",
	Trade: "交易",
	Type: "类型",
};
const zhCsvMessages: Messages = Object.fromEntries(
	Object.entries(ZH_CSV_LABELS).map(([english, chinese]) => [
		createHash("sha256").update(`${english}\x1f`).digest("base64").slice(0, 6),
		chinese,
	]),
);

describe("TWAP fill history CSV export", () => {
	let container: HTMLDivElement;
	let root: Root;
	let hookValue: ReturnType<typeof useTwapFillHistoryCsv> | null;

	function Probe() {
		hookValue = useTwapFillHistoryCsv();
		return null;
	}

	function renderProbe() {
		act(() => root.render(<Probe />));
		if (!hookValue) throw new Error("Missing TWAP fill export hook");
		return hookValue;
	}

	beforeEach(() => {
		mocks.address = "0x1111111111111111111111111111111111111111";
		mocks.downloadCsv.mockReset();
		mocks.userFillsByTime.mockReset();
		mocks.userTwapSliceFillsByTime.mockReset();
		clearHistoryWalkPacersForTests();
		hookValue = null;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	function startExport(hook: ReturnType<typeof useTwapFillHistoryCsv>) {
		let pendingExport: Promise<void> | undefined;
		act(() => {
			pendingExport = hook.exportCsv();
		});
		return pendingExport;
	}

	async function advancePacedExport(delayMs: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(delayMs);
		});
	}

	it("requests the slice fill endpoint from the epoch without aggregation and never the general fills endpoint", async () => {
		serveTwapPages([createSliceFill({ time: 1_000 })]);
		const hook = renderProbe();

		await act(async () => hook.exportCsv());

		expect(mocks.userFillsByTime).not.toHaveBeenCalled();
		const [params, signal] = mocks.userTwapSliceFillsByTime.mock.calls[0] ?? [];
		expect(Object.keys(params).sort()).toEqual(["endTime", "startTime", "user"]);
		expect(params).toEqual({
			endTime: expect.any(Number),
			startTime: 0,
			user: "0x1111111111111111111111111111111111111111",
		});
		expect(signal).toBeInstanceOf(AbortSignal);
	});

	it("writes headers, labels and dates in the language active when the rows are built, after a switch during the export", async () => {
		const fill = createSliceFill({ time: 1_000 });
		let releasePages: () => void = () => {};
		const pagesReleased = new Promise<void>((resolve) => {
			releasePages = resolve;
		});
		mocks.userTwapSliceFillsByTime.mockImplementation(
			async ({ endTime, startTime }: { endTime: number; startTime: number }) => {
				await pagesReleased;
				return [fill].filter((entry) => entry.fill.time >= startTime && entry.fill.time <= endTime);
			},
		);
		const hook = renderProbe();

		const pendingExport = startExport(hook);
		act(() => i18n.loadAndActivate({ locale: "zh", messages: zhCsvMessages }));
		releasePages();
		await act(async () => pendingExport);

		const [, rows] = mocks.downloadCsv.mock.calls[0] as [string, string[][]];
		expect(rows[0]?.slice(0, 4)).toEqual(["时间", "资产", "方向", "类型"]);
		expect(rows[1]?.[0]).toBe(formatDateTime(1_000, { locale: "zh", dateStyle: "short", timeStyle: "short" }));
		expect(rows[1]?.slice(1, 4)).toEqual(["BTC", "开多", "TWAP"]);
		expect(formatDateTime(1_000, { locale: "zh", dateStyle: "short", timeStyle: "short" })).not.toBe(
			formatDateTime(1_000, { locale: "en", dateStyle: "short", timeStyle: "short" }),
		);
	});

	it("downloads every slice fill in ascending order with the trade history columns", async () => {
		const zeroHashFill = createSliceFill({ closedPnl: "0", hash: `0x${"0".repeat(64)}`, time: 1_000 });
		const closingFill = createSliceFill(
			{
				closedPnl: "-1.5",
				coin: "ETH",
				dir: "Close Long",
				fee: "0.25",
				hash: `0x${"a".repeat(64)}`,
				oid: 50,
				px: "2500.5",
				side: "A",
				sz: "1.5",
				tid: 101,
				time: 2_000,
			},
			8,
		);
		const liquidatedFill = createSliceFill({
			liquidation: { markPx: "62000", method: "market" },
			oid: 51,
			tid: 102,
			time: 3_000,
		});
		serveTwapPages([zeroHashFill, closingFill, liquidatedFill]);
		const hook = renderProbe();

		await act(async () => hook.exportCsv());

		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
		const [filename, rows] = mocks.downloadCsv.mock.calls[0] as [string, string[][]];
		expect(filename).toBe("twap_fill_history.csv");
		expect(rows).toEqual([
			["Time", "Asset", "Direction", "Type", "Price", "Size", "Fee", "Fee Token", "PNL", "Transaction"],
			[
				formatDateTime(1_000, { dateStyle: "short", timeStyle: "short" }),
				"BTC",
				"Open Long",
				"TWAP",
				"63000",
				"0.01",
				"0.01",
				"USDC",
				"0",
				"-",
			],
			[
				formatDateTime(2_000, { dateStyle: "short", timeStyle: "short" }),
				"ETH",
				"Close Long",
				"TWAP",
				"2500.5",
				"1.5",
				"0.25",
				"USDC",
				"-1.5",
				`0x${"a".repeat(64)}`,
			],
			[
				formatDateTime(3_000, { dateStyle: "short", timeStyle: "short" }),
				"BTC",
				"Market Order Liquidation: Open Long",
				"TWAP",
				"63000",
				"0.01",
				"0.01",
				"USDC",
				"0",
				`0x${"1".repeat(64)}`,
			],
		]);
		expect(toast.loading).toHaveBeenCalledWith("Exporting TWAP fill history...");
		expect(toast.success).toHaveBeenCalledWith("CSV exported.", { id: "toast-id" });
		expect(toast.warning).not.toHaveBeenCalled();
	});

	it("paces pages past the export's weight share and warns when it keeps only the latest 10000 slice fills", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		serveTwapPages(
			Array.from({ length: 12_001 }, (_, index) =>
				createSliceFill({ oid: index + 1, tid: index + 1, time: index + 1 }),
			),
		);
		const hook = renderProbe();

		const pendingExport = startExport(hook);
		await advancePacedExport(59_000);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(6);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();
		expect(hookValue?.isExporting).toBe(true);

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(8);
		const rows = mocks.downloadCsv.mock.calls[0]?.[1] as string[][];
		expect(rows).toHaveLength(10_001);
		expect(rows[1]?.[0]).toBe(formatDateTime(2_002, { dateStyle: "short", timeStyle: "short" }));
		expect(rows.at(-1)?.[0]).toBe(formatDateTime(12_001, { dateStyle: "short", timeStyle: "short" }));
		expect(toast.warning).toHaveBeenCalledWith(
			"CSV export reached the history limit. Some records were not included.",
			{
				id: "toast-id",
			},
		);
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("keeps the weight an aborted export spent, so an export started right after it still waits", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		serveTwapPages(
			Array.from({ length: 12_001 }, (_, index) =>
				createSliceFill({ oid: index + 1, tid: index + 1, time: index + 1 }),
			),
		);

		const firstExport = startExport(renderProbe());
		await advancePacedExport(1_000);
		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(6);

		act(() => root.unmount());
		await act(async () => firstExport);
		root = createI18nRoot(container);
		expect(toast.dismiss).toHaveBeenCalledWith("toast-id");

		const secondExport = startExport(renderProbe());
		await advancePacedExport(58_999);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(6);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(12);

		await advancePacedExport(60_000);
		await act(async () => secondExport);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(14);
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
	});

	it("counts every retried attempt against the export's weight share", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		serveTwapPages(
			Array.from({ length: 12_001 }, (_, index) =>
				createSliceFill({ oid: index + 1, tid: index + 1, time: index + 1 }),
			),
		);
		const rateLimited = Object.assign(new Error("rate limited"), {
			response: { headers: { get: () => "0" }, status: 429 },
		});
		mocks.userTwapSliceFillsByTime.mockRejectedValueOnce(rateLimited).mockRejectedValueOnce(rateLimited);

		const pendingExport = startExport(renderProbe());
		await advancePacedExport(59_999);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(6);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(10);
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
	});

	it("waits a full minute before retrying a rate-limited page that carries no Retry-After", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		mocks.userTwapSliceFillsByTime
			.mockRejectedValueOnce(
				Object.assign(new Error("rate limited"), { response: { headers: { get: () => null }, status: 429 } }),
			)
			.mockResolvedValueOnce([createSliceFill({ time: 1_000 })])
			.mockResolvedValue([]);
		const hook = renderProbe();

		const pendingExport = startExport(hook);
		await advancePacedExport(59_000);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(1);
		expect(toast.error).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(3);
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
		expect(toast.success).toHaveBeenCalledWith("CSV exported.", { id: "toast-id" });
	});

	it.each([
		["a malformed page", () => mocks.userTwapSliceFillsByTime.mockResolvedValue([{ fill: createFill(), twapId: -1 }])],
		[
			"a rejected request",
			() => mocks.userTwapSliceFillsByTime.mockRejectedValue(new Error("upstream detail 0xdeadbeef")),
		],
	])("reports %s without raw error text or a download", async (_label, arrange) => {
		arrange();
		const hook = renderProbe();

		await act(async () => hook.exportCsv());

		expect(mocks.downloadCsv).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledExactlyOnceWith("Failed to export TWAP fill history.", { id: "toast-id" });
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("runs a single export at a time", async () => {
		let resolvePage: ((page: UserTwapSliceFillsResponse) => void) | undefined;
		mocks.userTwapSliceFillsByTime.mockImplementationOnce(
			() =>
				new Promise<UserTwapSliceFillsResponse>((resolve) => {
					resolvePage = resolve;
				}),
		);
		mocks.userTwapSliceFillsByTime.mockResolvedValue([]);
		const hook = renderProbe();

		let firstExport: Promise<void> | undefined;
		act(() => {
			firstExport = hook.exportCsv();
		});
		expect(hookValue?.isExporting).toBe(true);
		await act(async () => hookValue?.exportCsv());
		expect(mocks.userTwapSliceFillsByTime).toHaveBeenCalledTimes(1);

		await act(async () => {
			resolvePage?.([createSliceFill({ time: 1_000 })]);
			await firstExport;
		});

		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
		expect(hookValue?.isExporting).toBe(false);
	});

	it.each([
		[
			"the owner changes",
			() => {
				mocks.address = "0x2222222222222222222222222222222222222222";
				act(() => root.render(<Probe />));
			},
		],
		[
			"the surface unmounts",
			() => {
				act(() => root.unmount());
				root = createI18nRoot(container);
			},
		],
	])("discards the export silently when %s", async (_label, interrupt) => {
		let requestSignal: AbortSignal | undefined;
		mocks.userTwapSliceFillsByTime.mockImplementation(
			(_params: unknown, signal: AbortSignal) =>
				new Promise((_resolve, reject) => {
					requestSignal = signal;
					signal.addEventListener("abort", () => reject(signal.reason), { once: true });
				}),
		);
		const hook = renderProbe();

		const pendingExport = startExport(hook);
		await act(async () => {});
		expect(requestSignal?.aborted).toBe(false);
		interrupt();
		await act(async () => pendingExport);

		expect(requestSignal?.aborted).toBe(true);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();
		expect(toast.dismiss).toHaveBeenCalledWith("toast-id");
		expect(toast.error).not.toHaveBeenCalled();
	});
});

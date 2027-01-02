// @vitest-environment jsdom

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountLedgerCsv } from "@/hooks/trade/use-account-ledger-csv";
import { clearHistoryWalkPacersForTests } from "@/lib/trade/history-walk-pacer";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const SUB_ACCOUNT = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";

const mocks = vi.hoisted(() => ({
	downloadCsv: vi.fn(),
	subAccounts: vi.fn(),
	userNonFundingLedgerUpdates: vi.fn(),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ address: "0x1111111111111111111111111111111111111111", isConnected: true }),
}));

vi.mock("@/lib/csv", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/csv")>()),
	downloadCsv: mocks.downloadCsv,
}));

vi.mock("@/lib/hyperliquid", () => ({
	getInfoClient: () => ({
		subAccounts: mocks.subAccounts,
		userNonFundingLedgerUpdates: mocks.userNonFundingLedgerUpdates,
	}),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	getResolvedFormatLocale: () => "en-US",
	useIsTestnet: () => false,
}));

vi.mock("sonner", () => ({
	toast: { dismiss: vi.fn(), error: vi.fn(), loading: vi.fn(() => "toast-id"), success: vi.fn(), warning: vi.fn() },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let exportCsv: (() => Promise<void>) | undefined;

function Probe() {
	exportCsv = useAccountLedgerCsv().exportCsv;
	return null;
}

function exportedActions(): string[] {
	const rows = mocks.downloadCsv.mock.calls.at(-1)?.[1] as string[][] | undefined;
	return (rows ?? []).slice(1).map((row) => row[1] ?? "");
}

describe("account ledger CSV export", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		clearHistoryWalkPacersForTests();
		mocks.downloadCsv.mockReset();
		mocks.subAccounts.mockReset();
		mocks.userNonFundingLedgerUpdates.mockReset().mockResolvedValue([
			{
				delta: { type: "internalTransfer", usdc: "2", user: OWNER, destination: SUB_ACCOUNT, fee: "0" },
				hash: `0x${"c".repeat(64)}`,
				time: 1_000,
			},
		]);
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		act(() => root.render(createElement(Probe)));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
	});

	function startExport() {
		let pendingExport: Promise<void> | undefined;
		act(() => {
			pendingExport = exportCsv?.();
		});
		return pendingExport;
	}

	async function advancePacedExport(delayMs: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(delayMs);
		});
	}

	it("labels transfers with the owner's sub-accounts from the sub-account list", async () => {
		mocks.subAccounts.mockResolvedValue([{ name: "alpha", subAccountUser: SUB_ACCOUNT, master: OWNER }]);

		await act(async () => {
			await exportCsv?.();
		});

		expect(mocks.subAccounts).toHaveBeenCalledWith({ user: OWNER }, expect.any(AbortSignal));
		expect(exportedActions()).toEqual(["Sub-account Transfer"]);
	});

	it("still exports with ordinary labels when the sub-account list cannot be read", async () => {
		mocks.subAccounts.mockRejectedValue(new Error("Sub-accounts unavailable"));

		await act(async () => {
			await exportCsv?.();
		});

		expect(exportedActions()).toEqual(["Send"]);
	});

	it("exports every liquidation without an amount, whatever the account value was", async () => {
		mocks.subAccounts.mockResolvedValue([]);
		const liquidations = ["12", "0", "-1"].map((accountValue, index) => ({
			delta: {
				type: "liquidation",
				accountValue,
				leverageType: "Cross",
				liquidatedNtlPos: "10",
				liquidatedPositions: [{ coin: "BTC", szi: "0.0001" }],
			},
			hash: `0x${String(index + 1).repeat(64)}`,
			time: 1_000 + index,
		}));
		mocks.userNonFundingLedgerUpdates.mockImplementation(async ({ startTime }: { startTime: number }) =>
			liquidations.filter((update) => update.time >= startTime),
		);

		await act(async () => {
			await exportCsv?.();
		});

		const [headers, ...rows] = mocks.downloadCsv.mock.calls.at(-1)?.[1] as string[][];
		const change = headers?.indexOf("Account Value Change") ?? -1;
		expect(change).toBeGreaterThan(-1);
		expect(rows.map((row) => [row[1], row[change]])).toEqual(Array.from({ length: 3 }, () => ["Liquidated", "--"]));
	});

	it("exports reserved request weight as a cost paid from the perps balance", async () => {
		mocks.subAccounts.mockResolvedValue([]);
		mocks.userNonFundingLedgerUpdates.mockResolvedValue([
			{
				delta: { type: "reserveRequestWeight", weight: 1000, usdc: "0.5" },
				hash: `0x${"d".repeat(64)}`,
				time: 1_000,
			},
			{
				delta: { type: "reserveRequestWeight", weight: 2000, usdc: "-1" },
				hash: `0x${"e".repeat(64)}`,
				time: 1_000,
			},
			{
				delta: { type: "reserveRequestWeight", weight: 3000, usdc: "0" },
				hash: `0x${"f".repeat(64)}`,
				time: 1_000,
			},
		]);

		await act(async () => {
			await exportCsv?.();
		});

		const [headers, ...rows] = mocks.downloadCsv.mock.calls.at(-1)?.[1] as string[][];
		expect(headers?.slice(1)).toEqual(["Action", "Source", "Destination", "Account Value Change", "Fee"]);
		expect(rows.map((row) => row.slice(1))).toEqual([
			["Other Ledger Update (reserveRequestWeight)", "Perps", "Perps", "-0.5 USDC", "--"],
			["Other Ledger Update (reserveRequestWeight)", "Perps", "Perps", "-1 USDC", "--"],
			["Other Ledger Update (reserveRequestWeight)", "Perps", "Perps", "0 USDC", "--"],
		]);
	});

	it("paces ledger pages at the documented base weight within the shared history budget", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		mocks.subAccounts.mockResolvedValue([]);
		const updates = Array.from({ length: 40 }, (_, index) => ({
			delta: { type: "internalTransfer", usdc: "2", user: OWNER, destination: SUB_ACCOUNT, fee: "0" },
			hash: `0x${(index + 1).toString(16).padStart(64, "0")}`,
			time: index + 1,
		}));
		mocks.userNonFundingLedgerUpdates.mockImplementation(async ({ startTime }: { startTime: number }) =>
			updates.filter((update) => update.time >= startTime).slice(0, 2),
		);

		const pendingExport = startExport();
		await advancePacedExport(59_000);

		expect(mocks.userNonFundingLedgerUpdates).toHaveBeenCalledTimes(36);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userNonFundingLedgerUpdates).toHaveBeenCalledTimes(40);
		expect(mocks.downloadCsv.mock.calls[0]?.[1]).toHaveLength(41);
	});

	it("waits a full minute before retrying a rate-limited ledger page that carries no Retry-After", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
		mocks.subAccounts.mockResolvedValue([]);
		mocks.userNonFundingLedgerUpdates.mockRejectedValueOnce(
			Object.assign(new Error("rate limited"), { response: { headers: { get: () => null }, status: 429 } }),
		);

		const pendingExport = startExport();
		await advancePacedExport(59_000);

		expect(mocks.userNonFundingLedgerUpdates).toHaveBeenCalledTimes(1);
		expect(mocks.downloadCsv).not.toHaveBeenCalled();

		await advancePacedExport(1_000);
		await act(async () => pendingExport);

		expect(mocks.userNonFundingLedgerUpdates).toHaveBeenCalledTimes(3);
		expect(mocks.downloadCsv).toHaveBeenCalledTimes(1);
	});
});

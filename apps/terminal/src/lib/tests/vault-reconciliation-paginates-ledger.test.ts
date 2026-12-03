import { describe, expect, it, vi } from "vitest";
import { fetchFundsActionLedger } from "@/components/funds-action/funds-action-ledger";
import { createFundsActionReference } from "@/components/funds-action/funds-action-marker";
import {
	createFundsActionHistoryBaseline,
	getFundsActionHistoryStartTime,
	reconcileVaultFundsAction,
} from "@/components/funds-action/funds-action-reconciliation";
import { IncompleteHistorySnapshotError } from "@/lib/trade/history-pagination";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const VAULT = "0x2222222222222222222222222222222222222222";
const EXCHANGE_NOW = 1_800_000_000_000;
const FIRST_ENTRY_TIME = EXCHANGE_NOW - 1_000_000;
/** Hyperliquid documents 500 entries per time-range page. */
const DOCUMENTED_PAGE = 500;
/** One `userNonFundingLedgerUpdates` page on Mainnet held 2,000 entries (2026-12-03). */
const MAINNET_PAGE = 2_000;

interface LedgerEntry {
	time: number;
	hash: string;
	delta: Record<string, unknown>;
}

interface LedgerParams {
	user: string;
	startTime: number;
	endTime?: number;
}

function hash(index: number): string {
	return `0x${index.toString(16).padStart(64, "0")}`;
}

function deposit(index: number, time: number, usdc = "12.5"): LedgerEntry {
	return { time, hash: hash(index), delta: { type: "vaultDeposit", vault: VAULT, usdc } };
}

function olderEntries(count: number): LedgerEntry[] {
	return Array.from({ length: count }, (_, index) => deposit(index + 1, FIRST_ENTRY_TIME + index, "1"));
}

/** An exchange that answers the inclusive `startTime` cursor in time order, `pageSize` entries at most. */
function serveLedger(entries: () => LedgerEntry[], pageSize: number) {
	return vi.fn(async ({ startTime, endTime }: LedgerParams, _signal?: AbortSignal) =>
		entries()
			.filter((entry) => entry.time >= startTime && (endTime === undefined || entry.time <= endTime))
			.slice(0, pageSize),
	);
}

function openPacer() {
	return { acquire: vi.fn(async (_signal: AbortSignal, _reserve?: number) => {}), record: vi.fn() };
}

function read(
	userNonFundingLedgerUpdates: (params: LedgerParams, signal?: AbortSignal) => Promise<unknown>,
	startedAt: number,
	pacer = openPacer(),
	signal = new AbortController().signal,
) {
	return fetchFundsActionLedger({
		info: { userNonFundingLedgerUpdates },
		pacer,
		signal,
		startTime: getFundsActionHistoryStartTime(startedAt),
		user: OWNER,
	});
}

function marker(startedAt: number, baseline: unknown) {
	const historyBaseline = createFundsActionHistoryBaseline(baseline, Date.now(), { paginated: true });
	if (!historyBaseline) throw new Error("Expected a baseline");
	return createFundsActionReference({
		env: "Mainnet",
		owner: OWNER,
		method: "vaultTransfer",
		target: VAULT,
		direction: "deposit",
		displayAmount: "12.5",
		atomicAmount: "12500000",
		atomicDecimals: 6,
		asset: "USDC",
		startedAt,
		identityEpoch: "epoch",
		historyBaseline,
		stateBaseline: { kind: "vault", vaultEquity: "10", withdrawable: "100" },
	});
}

describe("vault-reconciliation-paginates-ledger", () => {
	it.each([601, MAINNET_PAGE])(
		"builds the baseline and finds the transfer when the first page holds %i entries",
		async (count) => {
			const entries = olderEntries(count);
			const ledger = serveLedger(() => entries, MAINNET_PAGE);
			const reference = marker(EXCHANGE_NOW, await read(ledger, EXCHANGE_NOW));
			expect(reference.historyBaseline?.hashes).toHaveLength(count);
			entries.push(deposit(9_999, EXCHANGE_NOW + 5));

			const snapshot = await read(ledger, EXCHANGE_NOW);

			expect(snapshot).toHaveLength(count + 1);
			expect(reconcileVaultFundsAction(reference, snapshot)).toMatchObject({ hash: hash(9_999) });
		},
	);

	it("hands every page request the read's abort signal", async () => {
		const controller = new AbortController();
		const ledger = serveLedger(() => [...olderEntries(DOCUMENTED_PAGE), deposit(9_999, EXCHANGE_NOW)], DOCUMENTED_PAGE);

		await read(ledger, EXCHANGE_NOW, openPacer(), controller.signal);

		expect(ledger.mock.calls.length).toBeGreaterThan(1);
		for (const [, signal] of ledger.mock.calls) expect(signal).toBe(controller.signal);
	});

	it("aborts the page request in flight when the read is aborted", async () => {
		const reason = new DOMException("Vault dialog closed", "AbortError");
		const controller = new AbortController();
		let requestSignal: AbortSignal | undefined;
		const ledger = vi.fn(
			(_params: LedgerParams, signal?: AbortSignal) =>
				new Promise<unknown>((_resolve, reject) => {
					requestSignal = signal;
					signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
				}),
		);

		const reading = read(ledger, EXCHANGE_NOW, openPacer(), controller.signal);
		await vi.waitFor(() => expect(ledger).toHaveBeenCalledOnce());
		controller.abort(reason);

		await expect(reading).rejects.toBe(reason);
		expect(requestSignal?.aborted).toBe(true);
		expect(requestSignal?.reason).toBe(reason);
	});

	it("matches a transfer that the exchange dated before a client clock that runs ahead", async () => {
		const clientStartedAt = EXCHANGE_NOW + 60 * 60 * 1_000;
		const entries: LedgerEntry[] = [];
		const ledger = serveLedger(() => entries, MAINNET_PAGE);
		const reference = marker(clientStartedAt, await read(ledger, clientStartedAt));
		entries.push(deposit(7, EXCHANGE_NOW));

		expect(reconcileVaultFundsAction(reference, await read(ledger, clientStartedAt))).toMatchObject({
			hash: hash(7),
		});
	});

	describe.each([DOCUMENTED_PAGE, MAINNET_PAGE])("when the exchange pages %i entries", (pageSize) => {
		const fullFirstPage = olderEntries(pageSize);

		it("continues past a full first page and finds the new transfer on the next one", async () => {
			const entries = [...fullFirstPage];
			const ledger = serveLedger(() => entries, pageSize);
			const reference = marker(EXCHANGE_NOW, await read(ledger, EXCHANGE_NOW));
			entries.push(deposit(9_999, EXCHANGE_NOW + 5));
			ledger.mockClear();

			const snapshot = await read(ledger, EXCHANGE_NOW);

			expect(snapshot).toHaveLength(pageSize + 1);
			expect(reconcileVaultFundsAction(reference, snapshot)).toMatchObject({ hash: hash(9_999) });
			expect(ledger.mock.calls.map(([params]) => params)).toEqual([
				{ user: OWNER, startTime: getFundsActionHistoryStartTime(EXCHANGE_NOW) },
				{ user: OWNER, startTime: FIRST_ENTRY_TIME + pageSize - 1 },
				{ user: OWNER, startTime: EXCHANGE_NOW + 5 },
			]);
		});

		it("keeps every entry of a millisecond that a full page splits, once each", async () => {
			const splitTime = FIRST_ENTRY_TIME + pageSize;
			const sameMillisecond = Array.from({ length: 5 }, (_, index) => deposit(50_000 + index, splitTime, "2"));
			const entries = [...olderEntries(pageSize - 2), ...sameMillisecond, deposit(9_999, EXCHANGE_NOW + 5)];
			const ledger = serveLedger(() => entries, pageSize);

			const snapshot = await read(ledger, EXCHANGE_NOW);

			expect(await ledger.mock.results[0].value).toEqual(entries.slice(0, pageSize));
			expect(snapshot).toHaveLength(pageSize + 4);
			for (const entry of sameMillisecond) {
				expect(snapshot.filter((item) => item.hash === entry.hash)).toEqual([entry]);
			}
		});

		it("does not take the entry after the first page of the baseline, with the same amount, for this transfer", async () => {
			const entries = [...fullFirstPage, deposit(pageSize + 1, EXCHANGE_NOW - 10)];
			const ledger = serveLedger(() => entries, pageSize);
			const reference = marker(EXCHANGE_NOW, await read(ledger, EXCHANGE_NOW));

			expect(reference.historyBaseline?.hashes).toContain(hash(pageSize + 1));
			expect(reconcileVaultFundsAction(reference, await read(ledger, EXCHANGE_NOW))).toBeNull();
		});

		it("fails instead of returning a partial ledger when a full page cannot advance its cursor", async () => {
			const sameMillisecond = Array.from({ length: pageSize + 1 }, (_, index) => deposit(index + 1, EXCHANGE_NOW, "1"));
			const ledger = serveLedger(() => sameMillisecond, pageSize);

			await expect(read(ledger, EXCHANGE_NOW)).rejects.toBeInstanceOf(IncompleteHistorySnapshotError);
		});

		it("fails after exactly twenty pages when the walk needs more", async () => {
			const ledger = vi.fn(async ({ startTime }: LedgerParams) =>
				Array.from({ length: pageSize }, (_, index) => deposit(startTime + index, startTime + index)),
			);

			await expect(read(ledger, EXCHANGE_NOW)).rejects.toBeInstanceOf(IncompleteHistorySnapshotError);
			expect(ledger).toHaveBeenCalledTimes(20);
		});

		it("never matches a marker whose baseline was saved from a single page before this change", async () => {
			const entries = [...fullFirstPage, deposit(pageSize + 1, EXCHANGE_NOW - 10)];
			const ledger = serveLedger(() => entries, pageSize);
			const legacy = {
				...marker(EXCHANGE_NOW, []),
				historyBaseline: {
					version: 1 as const,
					observedAt: EXCHANGE_NOW,
					hashes: fullFirstPage.map((entry) => entry.hash),
				},
			};

			expect(reconcileVaultFundsAction(legacy, await read(ledger, EXCHANGE_NOW))).toBeNull();
		});

		it("deduplicates an overlapping entry whose delta fields arrive in another order", async () => {
			const overlap = deposit(77_777, FIRST_ENTRY_TIME + pageSize - 1);
			const pages = [
				[...fullFirstPage.slice(0, pageSize - 1), overlap],
				[{ ...overlap, delta: { usdc: "12.5", vault: VAULT, type: "vaultDeposit" } }, deposit(9_999, EXCHANGE_NOW + 5)],
			];
			const ledger = vi.fn(async () => pages.shift() ?? []);
			const reference = marker(EXCHANGE_NOW, []);

			const snapshot = await read(ledger, EXCHANGE_NOW);

			expect(snapshot).toHaveLength(pageSize + 1);
			expect(reconcileVaultFundsAction(reference, snapshot)).toBeNull();
		});

		it("reserves the base Info weight from the history pacer for every page", async () => {
			const entries = [...fullFirstPage, deposit(9_999, EXCHANGE_NOW + 5)];
			const pacer = openPacer();
			const ledger = serveLedger(() => entries, pageSize);

			await read(ledger, EXCHANGE_NOW, pacer);

			expect(ledger).toHaveBeenCalledTimes(3);
			expect(pacer.acquire.mock.calls.map((call) => call[1])).toEqual([20, 20, 20]);
			expect(pacer.record.mock.calls).toEqual([[20], [20], [20]]);
		});
	});
});

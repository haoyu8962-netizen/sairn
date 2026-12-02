import { describe, expect, it, vi } from "vitest";
import { FUNDS_ACTION_LEDGER_PAGE_LIMIT, fetchFundsActionLedger } from "@/components/funds-action/funds-action-ledger";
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

interface LedgerEntry {
	time: number;
	hash: string;
	delta: Record<string, unknown>;
}

function hash(index: number): string {
	return `0x${index.toString(16).padStart(64, "0")}`;
}

function deposit(index: number, time: number, usdc = "12.5"): LedgerEntry {
	return { time, hash: hash(index), delta: { type: "vaultDeposit", vault: VAULT, usdc } };
}

function serveLedger(entries: () => LedgerEntry[]) {
	return vi.fn(async ({ startTime, endTime }: { user: string; startTime: number; endTime?: number }) =>
		entries()
			.filter((entry) => entry.time >= startTime && (endTime === undefined || entry.time <= endTime))
			.slice(0, FUNDS_ACTION_LEDGER_PAGE_LIMIT),
	);
}

function openPacer() {
	return { acquire: vi.fn(async (_signal: AbortSignal, _reserve?: number) => {}), record: vi.fn() };
}

function read(userNonFundingLedgerUpdates: ReturnType<typeof serveLedger>, startedAt: number, pacer = openPacer()) {
	return fetchFundsActionLedger({
		info: { userNonFundingLedgerUpdates },
		pacer,
		signal: new AbortController().signal,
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

const fullFirstPage = Array.from({ length: FUNDS_ACTION_LEDGER_PAGE_LIMIT }, (_, index) =>
	deposit(index + 1, EXCHANGE_NOW - 1_000_000 + index, "1"),
);

describe("vault-reconciliation-paginates-ledger", () => {
	it("continues past a full first page and finds the new transfer on the next one", async () => {
		const entries = [...fullFirstPage];
		const ledger = serveLedger(() => entries);
		const startedAt = EXCHANGE_NOW;
		const reference = marker(startedAt, await read(ledger, startedAt));
		entries.push(deposit(9_999, EXCHANGE_NOW + 5));

		const snapshot = await read(ledger, startedAt);

		expect(snapshot).toHaveLength(FUNDS_ACTION_LEDGER_PAGE_LIMIT + 1);
		expect(reconcileVaultFundsAction(reference, snapshot)).toMatchObject({ hash: hash(9_999) });
		expect(ledger.mock.calls.at(-1)?.[0]).toEqual({ user: OWNER, startTime: EXCHANGE_NOW - 1_000_000 + 499 });
	});

	it("does not take the 501st entry of the baseline, with the same amount, for this transfer", async () => {
		const entries = [...fullFirstPage, deposit(501, EXCHANGE_NOW - 10)];
		const ledger = serveLedger(() => entries);
		const reference = marker(EXCHANGE_NOW, await read(ledger, EXCHANGE_NOW));

		expect(reference.historyBaseline?.hashes).toContain(hash(501));
		expect(reconcileVaultFundsAction(reference, await read(ledger, EXCHANGE_NOW))).toBeNull();
	});

	it("matches a transfer that the exchange dated before a client clock that runs ahead", async () => {
		const clientStartedAt = EXCHANGE_NOW + 60 * 60 * 1_000;
		const entries: LedgerEntry[] = [];
		const ledger = serveLedger(() => entries);
		const reference = marker(clientStartedAt, await read(ledger, clientStartedAt));
		entries.push(deposit(7, EXCHANGE_NOW));

		expect(reconcileVaultFundsAction(reference, await read(ledger, clientStartedAt))).toMatchObject({
			hash: hash(7),
		});
	});

	it("fails instead of returning a partial ledger when a full page cannot advance its cursor", async () => {
		const sameMillisecond = Array.from({ length: FUNDS_ACTION_LEDGER_PAGE_LIMIT + 1 }, (_, index) =>
			deposit(index + 1, EXCHANGE_NOW, "1"),
		);
		const ledger = serveLedger(() => sameMillisecond);

		await expect(read(ledger, EXCHANGE_NOW)).rejects.toBeInstanceOf(IncompleteHistorySnapshotError);
	});

	it("fails when the walk needs more pages than its limit", async () => {
		const ledger = vi.fn(async ({ startTime }: { user: string; startTime: number }) =>
			Array.from({ length: FUNDS_ACTION_LEDGER_PAGE_LIMIT }, (_, index) =>
				deposit(startTime + index, startTime + index),
			),
		);

		await expect(read(ledger, EXCHANGE_NOW)).rejects.toBeInstanceOf(IncompleteHistorySnapshotError);
	});

	it("never matches a marker whose baseline was saved from a single page before this change", async () => {
		const entries = [...fullFirstPage, deposit(501, EXCHANGE_NOW - 10)];
		const ledger = serveLedger(() => entries);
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
		const overlap = deposit(77, EXCHANGE_NOW - 1_000_000 + 499);
		const pages = [
			[...fullFirstPage.slice(0, 499), overlap],
			[{ ...overlap, delta: { usdc: "12.5", vault: VAULT, type: "vaultDeposit" } }, deposit(9_999, EXCHANGE_NOW + 5)],
		];
		const ledger = vi.fn(async () => pages.shift() ?? []);
		const reference = marker(EXCHANGE_NOW, []);

		const snapshot = await read(ledger, EXCHANGE_NOW);

		expect(snapshot).toHaveLength(FUNDS_ACTION_LEDGER_PAGE_LIMIT + 1);
		expect(reconcileVaultFundsAction(reference, snapshot)).toBeNull();
	});

	it("reserves the base Info weight from the history pacer for every page", async () => {
		const entries = [...fullFirstPage, deposit(9_999, EXCHANGE_NOW + 5)];
		const pacer = openPacer();

		await read(
			serveLedger(() => entries),
			EXCHANGE_NOW,
			pacer,
		);

		expect(pacer.acquire.mock.calls.map((call) => call[1])).toEqual([20, 20]);
		expect(pacer.record.mock.calls).toEqual([[20], [20]]);
	});
});

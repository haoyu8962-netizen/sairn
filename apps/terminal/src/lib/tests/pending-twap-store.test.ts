// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "@/config/app";
import { TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS, TWAP_RECONCILIATION_MAX_AGE_MS } from "@/domain/trade/twap";
import {
	createPendingTwapStore,
	getPendingTwapActions,
	getPersistedPendingTwapAssetState,
	hasPendingTwapForAsset,
	PendingTwapPersistenceError,
} from "@/stores/use-pending-twap-store";
import { createPendingTwapStore as createLegacyTwapStore } from "../../../tests/fixtures/twap-9a1b4e8e/use-pending-twap-store";

const USER = "0x1111111111111111111111111111111111111111" as const;
const SUBMISSION_STORAGE_PREFIX = `${STORAGE_KEYS.PENDING_TWAPS}:submission:`;

class MemoryStorage implements Storage {
	private readonly items = new Map<string, string>();

	get length(): number {
		return this.items.size;
	}

	clear(): void {
		this.items.clear();
	}

	getItem(key: string): string | null {
		return this.items.get(key) ?? null;
	}

	key(index: number): string | null {
		return Array.from(this.items.keys())[index] ?? null;
	}

	removeItem(key: string): void {
		this.items.delete(key);
	}

	setItem(key: string, value: string): void {
		this.items.set(key, value);
	}
}

function createInput(assetId = 7) {
	return {
		env: "Mainnet" as const,
		user: USER,
		intent: {
			assetId,
			coin: "xyz:GOLD",
			side: "B" as const,
			size: "1",
			minutes: 30,
			reduceOnly: false,
			randomize: true,
		},
		activeBaseline: { ready: true, knownIds: [10] },
		historyBaseline: { ready: true, knownIds: [9, 10] },
	};
}

function addSubmission(assetId = 7) {
	return getPendingTwapActions().add(createInput(assetId));
}

describe("pending TWAP store", () => {
	beforeEach(() => {
		getPendingTwapActions().prune(Number.MAX_SAFE_INTEGER);
		window.localStorage.removeItem(STORAGE_KEYS.PENDING_TWAPS);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("blocks duplicate TWAP submissions only for the same network, user, and asset", () => {
		addSubmission();

		expect(hasPendingTwapForAsset("Mainnet", USER, 7)).toBe(true);
		expect(hasPendingTwapForAsset("Testnet", USER, 7)).toBe(false);
		expect(hasPendingTwapForAsset("Mainnet", "0x2222222222222222222222222222222222222222", 7)).toBe(false);
		expect(hasPendingTwapForAsset("Mainnet", USER, 8)).toBe(false);
	});

	it("returns the persisted submission exactly once when reconciliation resolves it", () => {
		const submission = addSubmission(8);

		expect(getPendingTwapActions().resolve(submission.id)).toBeNull();
		expect(getPendingTwapActions().recordTwapId(submission.id, 70)).toBe(true);
		expect(getPendingTwapActions().resolve(submission.id)).toEqual({ ...submission, twapId: 70 });
		expect(getPendingTwapActions().resolve(submission.id)).toBeNull();
		expect(hasPendingTwapForAsset("Mainnet", USER, 8)).toBe(false);
	});

	it("rolls back unbound evidence when add cannot write the pending key", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const write = storage.setItem.bind(storage);
		const set = vi.spyOn(storage, "setItem").mockImplementation((key, value) => {
			if (key.startsWith(SUBMISSION_STORAGE_PREFIX)) throw new DOMException("full", "QuotaExceededError");
			write(key, value);
		});
		expect(() => actions.add(createInput())).toThrow(PendingTwapPersistenceError);
		expect(set.mock.calls.some(([key]) => key.includes(":evidence-v1:"))).toBe(true);
		expect(storage.length).toBe(0);
	});

	it.each([true, false])("discards orphan evidence on removal with baseline ready=%s", (ready) => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const input = createInput();
		const submission = actions.add({
			...input,
			activeBaseline: { ...input.activeBaseline, ready },
			historyBaseline: { ...input.historyBaseline, ready },
		});
		actions.remove(submission.id);
		expect(storage.length).toBe(0);
	});

	it("retains the disabled evidence while removal of the pending key is denied", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		actions.disableIntentMatching(submission.id);
		const remove = storage.removeItem.bind(storage);
		vi.spyOn(storage, "removeItem").mockImplementation((key) => {
			if (key.startsWith(SUBMISSION_STORAGE_PREFIX)) throw new Error("cannot remove pending");
			remove(key);
		});
		actions.remove(submission.id);
		expect(storage.length).toBe(2);
		expect(createPendingTwapStore(storage).getState().actions.readSubmission(submission.id)).toMatchObject({
			activeBaseline: { ready: false },
			historyBaseline: { ready: false },
		});
	});

	it("keeps the pending fact readable by older tabs without letting them guess a returned ID", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		const key = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
		const raw = JSON.parse(storage.getItem(key) ?? "null");
		expect(raw).toMatchObject({
			id: submission.id,
			activeBaseline: { ready: false },
			historyBaseline: { ready: false },
		});
		expect(actions.recordTwapId(submission.id, 73)).toBe(true);

		// A pre-upgrade tab strips unknown fields and writes its own unconfirmed time.
		const { id, env, user, intent, activeBaseline, historyBaseline, createdAt } = JSON.parse(
			storage.getItem(key) ?? "null",
		);
		storage.setItem(
			key,
			JSON.stringify({
				id,
				env,
				user,
				intent,
				activeBaseline,
				historyBaseline,
				createdAt,
				unconfirmedAt: createdAt + 120_000,
			}),
		);
		expect(createPendingTwapStore(storage).getState().submissions).toMatchObject([
			{ id: submission.id, twapId: 73, unconfirmedAt: submission.createdAt + 120_000 },
		]);
	});

	it("writes the ambiguity evidence even when a legacy submission key cannot be updated", () => {
		const storage = new MemoryStorage();
		const submission = createLegacyTwapStore(storage).getState().actions.add(createInput());
		const key = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
		const write = storage.setItem.bind(storage);
		vi.spyOn(storage, "setItem").mockImplementation((name, value) => {
			if (name === key) throw new DOMException("full", "QuotaExceededError");
			write(name, value);
		});
		createPendingTwapStore(storage).getState().actions.disableIntentMatching(submission.id);

		expect(JSON.parse(storage.getItem(key) ?? "null").activeBaseline.ready).toBe(true);
		const snapshot = createPendingTwapStore(storage).getState().submissions;
		expect(snapshot).toMatchObject([
			{ id: submission.id, activeBaseline: { ready: false }, historyBaseline: { ready: false } },
		]);
	});

	it("does not recreate a pending record removed by another tab during an ambiguity write", () => {
		vi.useFakeTimers();
		try {
			const storage = new MemoryStorage();
			const actions = createPendingTwapStore(storage).getState().actions;
			const submission = createLegacyTwapStore(storage).getState().actions.add(createInput());
			const otherTab = createPendingTwapStore(storage).getState().actions;
			const key = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
			const expiry = submission.createdAt + TWAP_RECONCILIATION_MAX_AGE_MS;
			vi.setSystemTime(expiry - 1);
			const write = storage.setItem.bind(storage);
			let absentBeforeMainUpdate = false;
			vi.spyOn(storage, "setItem").mockImplementation((name, value) => {
				write(name, value);
				if (name.startsWith(SUBMISSION_STORAGE_PREFIX)) return;
				vi.setSystemTime(expiry);
				otherTab.prune(expiry);
				absentBeforeMainUpdate = storage.getItem(key) === null;
			});
			actions.disableIntentMatching(submission.id);
			expect(absentBeforeMainUpdate).toBe(true);
			expect(storage.getItem(key)).toBeNull();
			expect(createPendingTwapStore(storage).getState().submissions).toHaveLength(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("recovers the exact ID after a failed evidence write and a legacy tab rewrites the timeout", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		const key = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
		const write = storage.setItem.bind(storage);
		const quota = vi.spyOn(storage, "setItem").mockImplementation((name, value) => {
			if (name !== key) throw new DOMException("full", "QuotaExceededError");
			write(name, value);
		});
		expect(actions.recordTwapId(submission.id, 79)).toBe(false);
		quota.mockRestore();
		expect(createPendingTwapStore(storage).getState().actions.readSubmission(submission.id)?.twapId).toBe(79);

		const timeout = submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS;
		createLegacyTwapStore(storage).getState().actions.markUnconfirmed(submission.id, timeout);
		expect(JSON.parse(storage.getItem(key) ?? "null")).not.toHaveProperty("twapId");
		const restored = createPendingTwapStore(storage).getState().actions;
		expect(restored.readSubmission(submission.id)).toMatchObject({
			id: submission.id,
			twapId: 79,
			unconfirmedAt: timeout,
		});
		expect(restored.recordTwapId(submission.id, 79)).toBe(true);
		expect(restored.canUseTwapId(restored.add(createInput()), 79)).toBe(false);
	});

	it.each(["read error", "invalid JSON", "missing key"])(
		"requires readable own evidence to settle after a legacy write, %s",
		(fault) => {
			const storage = new MemoryStorage();
			const actions = createPendingTwapStore(storage).getState().actions;
			const submission = actions.add(createInput());
			expect(actions.recordTwapId(submission.id, 70)).toBe(true);
			createLegacyTwapStore(storage)
				.getState()
				.actions.markUnconfirmed(submission.id, submission.createdAt + 120_000);
			const main = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
			const previous = storage.getItem(main);
			expect(JSON.parse(previous ?? "null")).not.toHaveProperty("twapId");
			const evidence = Array.from({ length: storage.length }, (_, index) => storage.key(index)).find((key) =>
				key?.includes(":evidence-v1:"),
			);
			if (!evidence) throw new Error("Expected independent TWAP evidence");
			const saved = storage.getItem(evidence);
			if (!saved) throw new Error("Expected bound TWAP evidence");
			const reopened = createPendingTwapStore(storage).getState().actions;
			const get = storage.getItem.bind(storage);
			const denied = vi.spyOn(storage, "getItem").mockImplementation((name) => {
				if (fault === "read error" && name === evidence) throw new Error("temporarily unreadable");
				return get(name);
			});
			if (fault === "invalid JSON") storage.setItem(evidence, "{");
			if (fault === "missing key") storage.removeItem(evidence);
			expect(reopened.resolve(submission.id)).toBeNull();
			expect(storage.getItem(main)).toBe(previous);
			denied.mockRestore();
			storage.setItem(evidence, saved);
			expect(reopened.resolve(submission.id)).toMatchObject({ id: submission.id, twapId: 70 });
			expect(storage.getItem(main)).toBeNull();
		},
	);

	it("never treats a repeated ordinary baseline ID as an exchange binding", () => {
		const storage = new MemoryStorage();
		const input = {
			...createInput(),
			activeBaseline: { ready: false, knownIds: [79, 79] },
			historyBaseline: { ready: false, knownIds: [] },
		};
		const older = createLegacyTwapStore(storage).getState().actions.add(input);
		const current = createPendingTwapStore(storage)
			.getState()
			.actions.add({ ...input, env: "Testnet" });
		const restored = createPendingTwapStore(storage).getState().actions;
		expect(restored.readSubmission(older.id)?.twapId).toBeUndefined();
		expect(restored.readSubmission(current.id)?.twapId).toBeUndefined();
	});

	it.each(["primary", "evidence"])(
		"retains the pending fact when %s conflicts with the compatibility binding",
		(conflict) => {
			const storage = new MemoryStorage();
			const actions = createPendingTwapStore(storage).getState().actions;
			const submission = actions.add(createInput());
			const primary = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:${submission.id}`;
			const evidence = Array.from({ length: storage.length }, (_, index) => storage.key(index)).find(
				(key) => key && key !== primary,
			);
			if (!evidence) throw new Error("Expected a separate TWAP evidence key");
			const write = storage.setItem.bind(storage);
			const quota = vi.spyOn(storage, "setItem").mockImplementation((name, value) => {
				if (name === evidence) throw new DOMException("full", "QuotaExceededError");
				write(name, value);
			});
			expect(actions.recordTwapId(submission.id, 79)).toBe(false);
			quota.mockRestore();
			if (conflict === "primary") {
				storage.setItem(primary, JSON.stringify({ ...JSON.parse(storage.getItem(primary) ?? "null"), twapId: 80 }));
			} else {
				storage.setItem(evidence, JSON.stringify({ activeReady: true, historyReady: true, twapId: 80 }));
			}
			const pending = createPendingTwapStore(storage).getState().actions.readSubmission(submission.id);
			expect(pending).toMatchObject({
				id: submission.id,
				activeBaseline: { ready: false },
				historyBaseline: { ready: false },
			});
			expect(pending?.twapId).toBeUndefined();
			const primaryBefore = storage.getItem(primary);
			const evidenceBefore = storage.getItem(evidence);
			const local = actions.readSubmission(submission.id);
			if (!local) throw new Error("Expected the original tab to retain its pending fact");
			expect([
				local.twapId,
				actions.canUseTwapId(local, 79),
				actions.recordTwapId(local.id, 79),
				actions.recordTwapId(local.id, 80),
			]).toEqual([undefined, false, false, false]);
			expect(actions.resolve(submission.id)).toBeNull();
			expect(storage.getItem(primary)).toBe(primaryBefore);
			expect(storage.getItem(evidence)).toBe(evidenceBefore);
			const otherTab = createPendingTwapStore(storage).getState().actions;
			const retry = otherTab.add(createInput());
			expect(otherTab.recordTwapId(retry.id, 79)).toBe(false);
			expect(otherTab.recordTwapId(retry.id, 80)).toBe(false);
			expect(otherTab.recordTwapId(retry.id, 81)).toBe(true);
		},
	);

	it("rejects a settled ID without changing the next submission or preventing its actual ID", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const first = actions.add(createInput());
		expect(actions.recordTwapId(first.id, 73)).toBe(true);
		expect(actions.resolve(first.id)?.id).toBe(first.id);
		const second = actions.add(createInput());
		const evidenceKey = Array.from({ length: storage.length }, (_, index) => storage.key(index)).find(
			(key) => key?.includes(":evidence-v1:") && key.includes(second.id),
		);
		if (!evidenceKey) throw new Error("Expected baseline evidence");
		const baseline = storage.getItem(evidenceKey);
		expect(actions.recordTwapId(second.id, 73)).toBe(false);
		expect([actions.readSubmission(second.id), storage.getItem(evidenceKey)]).toEqual([second, baseline]);
		expect(actions.canUseTwapId(second, 74)).toBe(true);
		expect(actions.recordTwapId(second.id, 74)).toBe(true);
	});

	it("keeps the exchange ID attributed after its submission leaves the pending set", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const first = actions.add(createInput());
		expect(actions.recordTwapId(first.id, 73)).toBe(true);
		expect(actions.recordTwapId(first.id, 74)).toBe(false);
		actions.remove(first.id);
		const nextTab = createPendingTwapStore(storage).getState().actions;
		const second = nextTab.add(createInput());
		expect(nextTab.canUseTwapId(second, 73)).toBe(false);
		expect(nextTab.recordTwapId(second.id, 73)).toBe(false);
		const testnet = nextTab.add({ ...createInput(), env: "Testnet" });
		expect(nextTab.recordTwapId(testnet.id, 73)).toBe(true);
		nextTab.prune(Date.now() + TWAP_RECONCILIATION_MAX_AGE_MS);
		expect(storage.length).toBe(0);
	});

	it("does not turn an unverifiable snapshot candidate into a receipt", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		const unreadable = `${STORAGE_KEYS.PENDING_TWAPS}:evidence-v1:Mainnet:${USER}:older:${Date.now()}`;
		storage.setItem(unreadable, "{");
		expect(actions.recordTwapId(submission.id, 73)).toBe(false);
		storage.removeItem(unreadable);
		expect(actions.readSubmission(submission.id)).toEqual(submission);
		expect(actions.recordTwapId(submission.id, 74)).toBe(true);
	});

	it("persists ambiguity for both submissions when an unknown legacy intent is retried", () => {
		const storage = new MemoryStorage();
		const key = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:legacy`;
		storage.setItem(key, JSON.stringify({ ...createInput(), id: "legacy", createdAt: Date.now() - 120_000 }));
		const actions = createPendingTwapStore(storage).getState().actions;
		const input = createInput();
		const retry = actions.add({ ...input, intent: { ...input.intent, size: "1.00" } });
		const next = createPendingTwapStore(storage);
		expect(next.getState().submissions).toEqual([
			expect.objectContaining({ id: "legacy", activeBaseline: { ...input.activeBaseline, ready: false } }),
			expect.objectContaining({ id: retry.id, historyBaseline: { ...input.historyBaseline, ready: false } }),
		]);
		expect(JSON.parse(storage.getItem(key) ?? "null").historyBaseline.ready).toBe(false);
		next.getState().actions.remove(retry.id);
		expect(createPendingTwapStore(storage).getState().submissions[0]?.activeBaseline.ready).toBe(false);
	});

	it("retains pending execution facts when reconciliation evidence is unreadable", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		const evidenceKey = Array.from({ length: storage.length }, (_, index) => storage.key(index)).find(
			(key) => key && !key.startsWith(SUBMISSION_STORAGE_PREFIX),
		);
		expect(evidenceKey).toBeTruthy();
		if (!evidenceKey) throw new Error("Expected a separate TWAP evidence key");
		storage.setItem(evidenceKey, "{");
		expect(createPendingTwapStore(storage).getState().submissions).toMatchObject([
			{ id: submission.id, activeBaseline: { ready: false }, historyBaseline: { ready: false } },
		]);
		expect(actions.recordTwapId(submission.id, 73)).toBe(false);
		expect(storage.getItem(evidenceKey)).toBe("{");
	});

	it("remembers an exact ID through a failed evidence write and fails closed after refresh", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		const blocked = vi.spyOn(storage, "setItem").mockImplementation(() => {
			throw new Error("quota");
		});
		expect(actions.recordTwapId(submission.id, 73)).toBe(false);
		blocked.mockRestore();
		expect(actions.readSubmission(submission.id)?.twapId).toBe(73);
		expect(actions.recordTwapId(submission.id, 74)).toBe(false);
		expect(createPendingTwapStore(storage).getState().submissions).toMatchObject([
			{ id: submission.id, activeBaseline: { ready: false }, historyBaseline: { ready: false } },
		]);
		expect(actions.recordTwapId(submission.id, 73)).toBe(true);
		expect(createPendingTwapStore(storage).getState().submissions[0]?.twapId).toBe(73);
	});

	it("respects an exact ID in another pending record after only its evidence write failed", () => {
		const storage = new MemoryStorage();
		const sender = createPendingTwapStore(storage).getState().actions;
		const first = sender.add(createInput());
		const write = storage.setItem.bind(storage);
		const quota = vi.spyOn(storage, "setItem").mockImplementation((key, value) => {
			if (!key.startsWith(SUBMISSION_STORAGE_PREFIX)) throw new Error("quota");
			write(key, value);
		});
		expect(sender.recordTwapId(first.id, 73)).toBe(false);
		quota.mockRestore();

		const otherTab = createPendingTwapStore(storage).getState().actions;
		expect(otherTab.readSubmission(first.id)?.twapId).toBe(73);
		const second = otherTab.add(createInput());
		expect([otherTab.canUseTwapId(second, 73), otherTab.recordTwapId(second.id, 73)]).toEqual([false, false]);
		expect(otherTab.recordTwapId(first.id, 73)).toBe(true);
	});

	it("releases duplicate protection after the confirmation window", () => {
		const submission = addSubmission(9);
		vi.spyOn(Date, "now").mockReturnValue(submission.createdAt + TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS);

		expect(hasPendingTwapForAsset("Mainnet", USER, 9)).toBe(false);
		expect(getPendingTwapActions().markUnconfirmed(submission.id, Date.now())).toMatchObject({
			id: submission.id,
			unconfirmedAt: Date.now(),
		});
	});

	it("preserves unrelated assets across add, remove, resolve, mark, and reload from stale tab snapshots", () => {
		const storage = new MemoryStorage();
		const tabA = createPendingTwapStore(storage);
		const tabB = createPendingTwapStore(storage);
		const first = tabA.getState().actions.add(createInput(21));
		const second = tabB.getState().actions.add(createInput(22));

		expect(tabA.getState().submissions.map((submission) => submission.id)).toEqual([first.id]);
		expect(
			tabB
				.getState()
				.submissions.map((submission) => submission.id)
				.sort(),
		).toEqual([first.id, second.id].sort());

		tabA.getState().actions.remove(first.id);
		expect(
			createPendingTwapStore(storage)
				.getState()
				.submissions.map((submission) => submission.id),
		).toEqual([second.id]);

		expect(tabB.getState().actions.recordTwapId(second.id, 72)).toBe(true);
		const third = tabA.getState().actions.add(createInput(23));
		expect(tabB.getState().actions.resolve(second.id)?.id).toBe(second.id);
		tabB.getState().actions.markUnconfirmed(third.id, 12_000);

		expect(createPendingTwapStore(storage).getState().submissions).toEqual([
			expect.objectContaining({ id: third.id, unconfirmedAt: 12_000 }),
		]);
	});

	it("prunes only expired submissions from shared storage", () => {
		const storage = new MemoryStorage();
		const tabA = createPendingTwapStore(storage);
		const tabB = createPendingTwapStore(storage);
		const start = 1_000_000;
		vi.spyOn(Date, "now").mockReturnValue(start);
		const expired = tabA.getState().actions.add(createInput(31));
		vi.mocked(Date.now).mockReturnValue(start + TWAP_RECONCILIATION_MAX_AGE_MS - 1);
		const retained = tabB.getState().actions.add(createInput(32));

		tabA.getState().actions.prune(start + TWAP_RECONCILIATION_MAX_AGE_MS);

		expect(
			createPendingTwapStore(storage)
				.getState()
				.submissions.map((submission) => submission.id),
		).toEqual([retained.id]);
		expect(
			createPendingTwapStore(storage)
				.getState()
				.submissions.some((submission) => submission.id === expired.id),
		).toBe(false);
	});

	it("migrates the legacy whole-store snapshot into an independent submission record", () => {
		const storage = new MemoryStorage();
		storage.setItem(
			STORAGE_KEYS.PENDING_TWAPS,
			JSON.stringify({
				state: {
					submissions: [
						{
							id: "legacy-twap",
							env: "Mainnet",
							user: "0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
							createdAt: 5_000,
							intent: createInput(41).intent,
							activeBaseline: { ready: true, knownIds: [1] },
							historyBaseline: { ready: true, knownIds: [1, 2] },
						},
					],
				},
				version: 1,
			}),
		);

		const migrated = createPendingTwapStore(storage);

		expect(storage.getItem(STORAGE_KEYS.PENDING_TWAPS)).toBeNull();
		expect(migrated.getState().submissions).toEqual([
			expect.objectContaining({
				id: "legacy-twap",
				user: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
			}),
		]);
		expect(Array.from({ length: storage.length }, (_, index) => storage.key(index))).toEqual([
			expect.stringContaining(SUBMISSION_STORAGE_PREFIX),
		]);
	});

	it("clears malformed legacy and per-submission records without hydrating partial state", () => {
		const storage = new MemoryStorage();
		storage.setItem(STORAGE_KEYS.PENDING_TWAPS, "{");
		storage.setItem(`${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:invalid`, JSON.stringify({ id: "invalid" }));

		const store = createPendingTwapStore(storage);

		expect(store.getState().submissions).toEqual([]);
		expect(storage.length).toBe(0);
	});

	it("rejects add before tracking when persistence cannot be read back", () => {
		const storage = new MemoryStorage();
		vi.spyOn(storage, "setItem").mockImplementation(() => undefined);
		const store = createPendingTwapStore(storage);

		expect(() => store.getState().actions.add(createInput(50))).toThrow(PendingTwapPersistenceError);
		expect(store.getState().submissions).toEqual([]);
	});

	it("reads the current persisted asset state instead of a stale singleton snapshot", () => {
		const externalTab = createPendingTwapStore(window.localStorage);
		const submission = externalTab.getState().actions.add(createInput(61));

		expect(getPersistedPendingTwapAssetState("Mainnet", USER, 61)).toBe("pending");
		expect(hasPendingTwapForAsset("Mainnet", USER, 61)).toBe(true);

		externalTab.getState().actions.remove(submission.id);
		expect(getPersistedPendingTwapAssetState("Mainnet", USER, 61)).toBe("clear");
	});

	it("fails closed when the persisted asset state cannot be read", () => {
		vi.stubGlobal("window", {
			get localStorage() {
				throw new Error("storage disabled");
			},
		});

		expect(getPersistedPendingTwapAssetState("Mainnet", USER, 70)).toBe("unavailable");
		expect(hasPendingTwapForAsset("Mainnet", USER, 70)).toBe(true);
	});

	it("fails closed when any shared pending-TWAP record is malformed", () => {
		const storageKey = `${SUBMISSION_STORAGE_PREFIX}Mainnet:${USER}:corrupt`;
		window.localStorage.setItem(storageKey, "{not-json");

		try {
			expect(getPersistedPendingTwapAssetState("Mainnet", USER, 70)).toBe("unavailable");
			expect(hasPendingTwapForAsset("Mainnet", USER, 70)).toBe(true);
			expect(window.localStorage.getItem(storageKey)).toBe("{not-json");
		} finally {
			window.localStorage.removeItem(storageKey);
		}
	});

	it("refreshes an existing tab snapshot on storage events", () => {
		const storage = new MemoryStorage();
		const eventTarget = new EventTarget();
		vi.stubGlobal("window", {
			localStorage: storage,
			addEventListener: eventTarget.addEventListener.bind(eventTarget),
		});
		const observer = createPendingTwapStore(storage);
		const writer = createPendingTwapStore(storage);
		const submission = writer.getState().actions.add(createInput(71));
		expect(observer.getState().submissions).toEqual([]);

		const additionEvent = new Event("storage");
		Object.defineProperty(additionEvent, "key", { value: `${SUBMISSION_STORAGE_PREFIX}external` });
		eventTarget.dispatchEvent(additionEvent);
		expect(observer.getState().submissions.map((entry) => entry.id)).toEqual([submission.id]);

		writer.getState().actions.remove(submission.id);
		const removalEvent = new Event("storage");
		Object.defineProperty(removalEvent, "key", { value: `${SUBMISSION_STORAGE_PREFIX}external` });
		eventTarget.dispatchEvent(removalEvent);
		expect(observer.getState().submissions).toEqual([]);
	});
	it("publishes a settlement only once across a failed main-record deletion and reload", () => {
		const storage = new MemoryStorage();
		const actions = createPendingTwapStore(storage).getState().actions;
		const submission = actions.add(createInput());
		expect(actions.recordTwapId(submission.id, 73)).toBe(true);
		const remove = vi.spyOn(storage, "removeItem").mockImplementation(() => {
			throw new Error("storage deletion failed");
		});
		const first = actions.resolve(submission.id);
		remove.mockRestore();

		const reopened = createPendingTwapStore(storage).getState().actions;
		const second = reopened.resolve(submission.id);
		expect([first, second].map((entry) => entry?.id ?? null)).toEqual([null, submission.id]);
		expect(createPendingTwapStore(storage).getState().submissions).toHaveLength(0);
	});
});

// @vitest-environment jsdom

import { IDBFactory, IDBObjectStore, IDBOpenDBRequest } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type DraftIdQueryState,
	deriveDraftIdStatus,
	getDraftAgeMinutes,
	getDraftCheckVerdict,
	getDraftedAt,
	getDraftReceiptLine,
	getDraftReferencePrices,
	getOrderLinkProblem,
	readDraftIdAnswer,
	shortenAccount,
	toAgentDraftFormFill,
} from "@/domain/agents/order-draft";
import { decideAgentDraftAutoOpen } from "@/lib/agents/agent-draft-submit";
import { updateClaimJournal } from "@/lib/agents/draft-claim-journal";
import {
	CLAIM_RETENTION_MS,
	CLAIM_WINDOW_MS,
	canClaimDraftIds,
	claimDraftId,
	type DraftClaimEnvironment,
	readDraftClaimState,
	subscribeDraftClaims,
} from "@/lib/agents/draft-claims";
import {
	blockStoredAutoOpen,
	didOrderLinkOpenFail,
	getAutoOpenWatch,
	getStoredOrderDraftRaw,
	hasStoredOrderDraft,
	isAutoOpenBlocked,
	isStoredOrderDraftPastRetention,
	parseStoredOrderDraft,
	readStoredOrderDraft,
	removeStoredOrderDraft,
	resetOrderDraftSessionForTests,
	STORED_DRAFT_RETENTION_MS,
	type StoredOrderDraft,
	storeOpenedOrderLink,
	subscribeStoredOrderDraft,
	updateStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { createFakeLockManager } from "./harness/fake-lock-manager";

const ACCOUNT = "0x1111111111111111111111111111111111111111";
const ID = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";
const NOW = 1_800_000_000_000;
const EXPIRES_AT = NOW + 5 * 60_000;
const INSTANCE = "0123456789abcdef0123456789abcdef";
const CLAIMS_KEY = "agents-draft-claims-v1";

describe("order link session record", () => {
	beforeEach(() => {
		sessionStorage.clear();
		resetOrderDraftSessionForTests();
	});
	afterEach(() => vi.restoreAllMocks());

	describe("storing a newly opened link", () => {
		function storeEarlier(): string {
			expect(storeOpenedOrderLink("v=1&earlier", NOW)).toBe(true);
			return readStoredOrderDraft()?.instance as string;
		}

		function expectNoLink() {
			expect(didOrderLinkOpenFail()).toBe(true);
			expect(readStoredOrderDraft()).toBeNull();
			expect(hasStoredOrderDraft()).toBe(false);
			expect(getStoredOrderDraftRaw()).toBeNull();
		}

		it("never reads the earlier link when the new one cannot be written", () => {
			storeEarlier();
			vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("quota");
			});
			expect(storeOpenedOrderLink("v=1&newer", NOW)).toBe(false);
			expectNoLink();
		});

		it("never reads the earlier link when it cannot be removed", () => {
			const earlier = storeEarlier();
			vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
				throw new Error("denied");
			});
			expect(storeOpenedOrderLink("v=1&newer", NOW)).toBe(false);
			expect(sessionStorage.getItem("agents-order-draft-v1")).toContain(earlier);
			expectNoLink();
		});

		it("fails when the write does not read back", () => {
			storeEarlier();
			vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
			expect(storeOpenedOrderLink("v=1&newer", NOW)).toBe(false);
			expectNoLink();
		});

		it("fails without session storage", () => {
			vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
				throw new Error("blocked");
			});
			expect(storeOpenedOrderLink("v=1&newer", NOW)).toBe(false);
			expect(didOrderLinkOpenFail()).toBe(true);
		});

		it("reads links again once a later one is stored", () => {
			vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
				throw new Error("quota");
			});
			expect(storeOpenedOrderLink("v=1&first", NOW)).toBe(false);
			expect(storeOpenedOrderLink("v=1&second", NOW)).toBe(true);
			expect(didOrderLinkOpenFail()).toBe(false);
			expect(readStoredOrderDraft()?.fragment).toBe("v=1&second");
		});

		it("stops the earlier opening's watch whether the new one is stored, refused or opened for manual review", () => {
			const outcomes: Array<[string, () => boolean]> = [
				[
					"refused",
					() => {
						const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
							throw new Error("quota");
						});
						const stored = storeOpenedOrderLink("v=1&newer", NOW);
						setItem.mockRestore();
						return stored;
					},
				],
				["manual review", () => storeOpenedOrderLink("v=1&newer", NOW, { autoOpenBlocked: true })],
			];
			for (const [name, open] of outcomes) {
				resetOrderDraftSessionForTests();
				const earlier = storeEarlier();
				expect(getAutoOpenWatch()?.instance, name).toBe(earlier);
				open();
				expect(getAutoOpenWatch(), name).toBeNull();
			}
			resetOrderDraftSessionForTests();
			const earlier = storeEarlier();
			storeOpenedOrderLink("v=1&newer", NOW);
			expect(getAutoOpenWatch()?.instance).not.toBe(earlier);
			expect(getAutoOpenWatch()?.instance).toBe(readStoredOrderDraft()?.instance);
		});

		it("reports an acceptance or a review ruling that could not be stored, and keeps the ruling in memory", () => {
			const instance = storeEarlier();
			vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("quota");
			});
			expect(updateStoredOrderDraft(instance, { acceptedAt: NOW })).toBe(false);
			expect(blockStoredAutoOpen(instance)).toBe(false);
			expect(isAutoOpenBlocked(instance)).toBe(true);
			vi.restoreAllMocks();
			expect(updateStoredOrderDraft(instance, { acceptedAt: NOW })).toBe(true);
			expect(blockStoredAutoOpen(instance)).toBe(true);
		});
	});

	it("keeps only a well-formed record and removes anything else", () => {
		expect(
			parseStoredOrderDraft(JSON.stringify({ version: 1, fragment: "v=1", instance: INSTANCE, openedAt: NOW })),
		).toMatchObject({ fragment: "v=1", instance: INSTANCE });
		for (const raw of [
			"{",
			"null",
			JSON.stringify({ version: 2, fragment: "v=1", instance: INSTANCE, openedAt: NOW }),
			JSON.stringify({ version: 1, fragment: "v=1", openedAt: NOW }),
			JSON.stringify({ version: 1, fragment: "v=1", instance: "x", openedAt: NOW }),
			JSON.stringify({ version: 1, fragment: "v=1", instance: INSTANCE, openedAt: NOW, autoOpenBlocked: false }),
		]) {
			expect(parseStoredOrderDraft(raw)).toBeNull();
		}
		sessionStorage.setItem("agents-order-draft-v1", JSON.stringify({ version: 1, fragment: 3 }));
		expect(readStoredOrderDraft()).toBeNull();
		expect(sessionStorage.getItem("agents-order-draft-v1")).toBeNull();
	});

	it("gives every opening its own instance and updates or removes only that opening", () => {
		const listener = vi.fn();
		const unsubscribe = subscribeStoredOrderDraft(listener);
		storeOpenedOrderLink("v=1", NOW);
		const first = readStoredOrderDraft()?.instance as string;
		storeOpenedOrderLink("v=1", NOW);
		const second = readStoredOrderDraft()?.instance as string;
		expect(first).not.toBe(second);
		updateStoredOrderDraft(first, { acceptedAt: NOW });
		expect(readStoredOrderDraft()?.acceptedAt).toBeUndefined();
		updateStoredOrderDraft(second, { acceptedAt: NOW });
		expect(readStoredOrderDraft()?.acceptedAt).toBe(NOW);
		removeStoredOrderDraft(first);
		expect(readStoredOrderDraft()?.instance).toBe(second);
		removeStoredOrderDraft(second);
		expect(readStoredOrderDraft()).toBeNull();
		expect(listener).toHaveBeenCalled();
		unsubscribe();
	});

	it("turns the automatic review off for good and carries a manual-review opening", () => {
		storeOpenedOrderLink("v=1", NOW);
		const instance = readStoredOrderDraft()?.instance as string;
		blockStoredAutoOpen(instance);
		updateStoredOrderDraft(instance, { acceptedAt: NOW });
		expect(readStoredOrderDraft()).toMatchObject({ autoOpenBlocked: true, acceptedAt: NOW });
		storeOpenedOrderLink("v=1", NOW, { autoOpenBlocked: true });
		expect(readStoredOrderDraft()?.autoOpenBlocked).toBe(true);
	});

	it("keeps a record past its retention for the host, which removes it and says why", () => {
		storeOpenedOrderLink("v=1", NOW);
		const opened = readStoredOrderDraft() as StoredOrderDraft;
		expect(isStoredOrderDraftPastRetention(opened, NOW + STORED_DRAFT_RETENTION_MS)).toBe(false);
		expect(isStoredOrderDraftPastRetention(opened, NOW + STORED_DRAFT_RETENTION_MS + 1)).toBe(true);
		vi.spyOn(Date, "now").mockReturnValue(NOW + STORED_DRAFT_RETENTION_MS + 1);
		expect(isAutoOpenBlocked(opened.instance)).toBe(false);
		expect(readStoredOrderDraft()?.instance).toBe(opened.instance);
		updateStoredOrderDraft(opened.instance, { acceptedAt: NOW, expiresAt: EXPIRES_AT });
		const accepted = readStoredOrderDraft() as StoredOrderDraft;
		expect(isStoredOrderDraftPastRetention(accepted, EXPIRES_AT + STORED_DRAFT_RETENTION_MS)).toBe(false);
		expect(isStoredOrderDraftPastRetention(accepted, EXPIRES_AT + STORED_DRAFT_RETENTION_MS + 1)).toBe(true);
		expect(sessionStorage.getItem("agents-order-draft-v1")).not.toBeNull();
	});
});

interface ClaimsModule {
	claimDraftId: typeof claimDraftId;
	readDraftClaimState: typeof readDraftClaimState;
}

describe("draft ID claims in this browser", () => {
	let clock: number;
	let tokens: number;
	let locks: LockManager | null;
	let env: DraftClaimEnvironment;

	beforeEach(() => {
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		clock = NOW;
		tokens = 0;
		locks = createFakeLockManager();
		env = {
			now: () => clock,
			locks: () => locks,
			storage: () => localStorage,
			createToken: () => `token-${++tokens}`,
		};
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	async function claim(module: ClaimsModule = { claimDraftId, readDraftClaimState }) {
		return module.claimDraftId(ACCOUNT, ID, EXPIRES_AT, env);
	}

	it("rejects the same ID even when another tab has a stale, empty localStorage snapshot", async () => {
		// Independent synchronous snapshots, one shared origin database and lock manager.
		sessionStorage.clear();
		const otherTab = { ...env, storage: () => sessionStorage };
		const first = await claim();
		if (!first.ok) throw new Error("expected a claim");
		const tryAgain = () => claimDraftId(ACCOUNT, ID, EXPIRES_AT, otherTab);
		expect(await tryAgain()).toEqual({ ok: false, reason: "taken" });
		expect(first.claim.isHeld()).toBe(true);
		await first.claim.settle(true);
		sessionStorage.clear();
		expect(await tryAgain()).toEqual({ ok: false, reason: "taken" });
	});

	it("releases both records after a definite non-submission, but closing a tab does not free the ID", async () => {
		const first = await claim();
		if (!first.ok) throw new Error("expected a claim");
		await first.claim.settle(false);
		const next = await claim();
		expect(next.ok).toBe(true);
		localStorage.clear();
		vi.resetModules();
		expect(await claim(await import("@/lib/agents/draft-claims"))).toEqual({ ok: false, reason: "taken" });
	});

	it("fails closed when IndexedDB is missing or refuses to open", async () => {
		vi.stubGlobal("indexedDB", undefined);
		expect(canClaimDraftIds(env)).toBe(false);
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		vi.stubGlobal("indexedDB", new IDBFactory());
		vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
			throw new DOMException("denied", "SecurityError");
		});
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("none");
	});

	it("waits for transaction commit and never hands off on an abort", async () => {
		const put = IDBObjectStore.prototype.put;
		vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (this: IDBObjectStore, value, key) {
			const request = put.call(this, value, key);
			this.transaction.abort();
			return request;
		});
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		// The synchronous copy was already written. An aborted transaction must not make it safe to try again.
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("pending");
		expect(await claim()).toEqual({ ok: false, reason: "taken" });
	});

	it("does not rewrite an unreadable journal or treat an empty string as an unused ID", async () => {
		const signal = AbortSignal.timeout(5_000);
		await updateClaimJournal(signal, () => ({ next: "{", value: null }));
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		expect(localStorage.getItem(CLAIMS_KEY)).toBeNull();
		expect(await updateClaimJournal(signal, (raw) => ({ next: "{", value: raw }))).toBe("{");
		localStorage.setItem(CLAIMS_KEY, "");
		expect(canClaimDraftIds(env)).toBe(false);
	});

	it("shares the lock deadline with a stalled database open and ignores its late success", async () => {
		const controller = new AbortController();
		vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
		const open = new IDBOpenDBRequest();
		vi.spyOn(indexedDB, "open").mockReturnValueOnce(open);
		const pending = claim();
		expect(indexedDB.open).toHaveBeenCalledOnce();
		controller.abort(new DOMException("late", "TimeoutError"));
		expect(await pending).toEqual({ ok: false, reason: "unavailable" });
		const late = { transaction: vi.fn(), close: vi.fn() };
		Object.defineProperty(open, "result", { value: late });
		open.onsuccess?.(new Event("success"));
		expect(late.transaction).not.toHaveBeenCalled();
		expect(late.close).toHaveBeenCalledOnce();
		expect(localStorage.getItem(CLAIMS_KEY)).toBeNull();
		expect((await claim()).ok).toBe(true);
	});

	it("leaves no journal reservation when the local write cannot be read back", async () => {
		vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {});
		expect(await claim()).toEqual({ ok: false, reason: "unavailable" });
		expect((await claim()).ok).toBe(true);
	});

	it("respects a local-only claim from the previous version and distinct draft IDs", async () => {
		const key = `${ACCOUNT}:${ID}`;
		const previous = { token: "legacy", state: "submitted", expiresAt: EXPIRES_AT };
		localStorage.setItem(CLAIMS_KEY, JSON.stringify({ [key]: previous }));
		expect(await claim()).toEqual({ ok: false, reason: "taken" });
		const other = await claimDraftId(ACCOUNT, "different", EXPIRES_AT, env);
		if (!other.ok) throw new Error("expected a claim");
		await other.claim.settle(false);
		expect(JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}")).toEqual({ [key]: previous });
	});

	it("lets exactly one of two module instances claim an ID when the second starts between the first's read and write", async () => {
		vi.resetModules();
		const tabA = (await import("@/lib/agents/draft-claims")) as ClaimsModule;
		vi.resetModules();
		const tabB = (await import("@/lib/agents/draft-claims")) as ClaimsModule;
		expect(tabA).not.toBe(tabB);
		const setItem = localStorage.setItem.bind(localStorage);
		let secondTab: Promise<Awaited<ReturnType<typeof claim>>> | null = null;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
			secondTab ??= claim(tabB);
			setItem(key, value);
		});
		const first = await claim(tabA);
		const second = await (secondTab as unknown as Promise<Awaited<ReturnType<typeof claim>>>);
		expect(secondTab).not.toBeNull();
		expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
		expect(first.ok).toBe(true);
		expect(second).toEqual({ ok: false, reason: "taken" });
	});

	it("refuses a second claim of the same page while the first is unsettled, and after it was handed off", async () => {
		const first = await claim();
		expect(first.ok).toBe(true);
		expect(await claim()).toEqual({ ok: false, reason: "taken" });
		clock = NOW + 61_000;
		expect(await claim()).toEqual({ ok: false, reason: "taken" });
		if (first.ok) await first.claim.settle(true);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("submitted");
		expect(await claim()).toEqual({ ok: false, reason: "taken" });
	});

	it("keeps blocking at 59 and 61 seconds and after a crash, until the record's retention ends", async () => {
		expect((await claim()).ok).toBe(true);
		for (const elapsed of [59_000, 61_000, 60 * 60_000]) {
			clock = NOW + elapsed;
			expect(await claim()).toEqual({ ok: false, reason: "taken" });
		}
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("pending");
	});

	it("releases the ID only when the order was definitely not handed off, and only for the claiming token", async () => {
		const first = await claim();
		if (!first.ok) throw new Error("expected a claim");
		const stored = JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}");
		localStorage.setItem(
			CLAIMS_KEY,
			JSON.stringify({ [Object.keys(stored)[0]]: { ...(Object.values(stored)[0] as object), token: "another-tab" } }),
		);
		await first.claim.settle(false);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("pending");
		// Simulate clearing all site data, including the committed copy.
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		const second = await claim();
		if (!second.ok) throw new Error("expected a claim");
		await second.claim.settle(false);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("none");
		await second.claim.settle(true);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("none");
		expect((await claim()).ok).toBe(true);
	});

	it("holds the claim only while its own pending record can be read", async () => {
		const first = await claim();
		if (!first.ok) throw new Error("expected a claim");
		expect(first.claim.isHeld()).toBe(true);
		const stored = localStorage.getItem(CLAIMS_KEY) as string;
		const key = Object.keys(JSON.parse(stored))[0];
		localStorage.removeItem(CLAIMS_KEY);
		expect(first.claim.isHeld()).toBe(false);
		localStorage.setItem(CLAIMS_KEY, JSON.stringify({ [key]: { ...JSON.parse(stored)[key], token: "another-tab" } }));
		expect(first.claim.isHeld()).toBe(false);
		localStorage.setItem(CLAIMS_KEY, JSON.stringify({ [key]: { ...JSON.parse(stored)[key], state: "submitted" } }));
		expect(first.claim.isHeld()).toBe(false);
		localStorage.setItem(CLAIMS_KEY, "{");
		expect(first.claim.isHeld()).toBe(false);
		localStorage.setItem(CLAIMS_KEY, stored);
		expect(first.claim.isHeld()).toBe(true);
		const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("denied");
		});
		expect(first.claim.isHeld()).toBe(false);
		getItem.mockRestore();
		env.storage = () => null;
		expect(first.claim.isHeld()).toBe(false);
		env.storage = () => localStorage;
		await first.claim.settle(false);
		expect(first.claim.isHeld()).toBe(false);
	});

	it("records a handed-off ID again when its record went missing, but never over another tab's", async () => {
		const first = await claim();
		if (!first.ok) throw new Error("expected a claim");
		localStorage.removeItem(CLAIMS_KEY);
		await first.claim.settle(true);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("submitted");
		expect(await claim()).toEqual({ ok: false, reason: "taken" });

		// Simulate clearing all site data, including the committed copy.
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		const second = await claim();
		if (!second.ok) throw new Error("expected a claim");
		localStorage.removeItem(CLAIMS_KEY);
		await second.claim.settle(false);
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("none");

		const third = await claim();
		if (!third.ok) throw new Error("expected a claim");
		const key = `${ACCOUNT}:${ID}`;
		const theirs = { token: "another-tab", state: "pending", expiresAt: EXPIRES_AT };
		localStorage.setItem(CLAIMS_KEY, JSON.stringify({ [key]: theirs }));
		await third.claim.settle(true);
		expect(JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}")).toEqual({ [key]: theirs });
	});

	it("refuses a draft more than twelve hours past its expiry and keeps records longer than that", async () => {
		clock = EXPIRES_AT + CLAIM_WINDOW_MS;
		const late = await claim();
		expect(late.ok).toBe(true);
		if (late.ok) await late.claim.settle(true);
		clock = EXPIRES_AT + CLAIM_WINDOW_MS + 1;
		expect(await claim()).toEqual({ ok: false, reason: "too-old" });
		clock = EXPIRES_AT + CLAIM_RETENTION_MS;
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("submitted");
	});

	it("cleans records past their retention on read and on write, never one that can still be claimed", async () => {
		const other = "0x53410100bbbbbbbbbbbbbbbbbbbbbbbb";
		const kept = await claimDraftId(ACCOUNT, other, EXPIRES_AT + CLAIM_RETENTION_MS, env);
		expect(kept.ok).toBe(true);
		const old = await claim();
		if (!old.ok) throw new Error("expected a claim");
		await old.claim.settle(true);
		clock = EXPIRES_AT + CLAIM_RETENTION_MS + 1;
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("none");
		// Drain the prune's transaction before inspecting either store.
		await locks?.request("sairn-agent-draft-claims-v1", () => undefined);
		expect(Object.keys(JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}"))).toEqual([`${ACCOUNT}:${other}`]);
		const retained = await updateClaimJournal(AbortSignal.timeout(5_000), (raw) => {
			if (typeof raw !== "string") throw new Error("expected a journal");
			return { next: raw, value: Object.keys(JSON.parse(raw)) };
		});
		expect(retained).toEqual([`${ACCOUNT}:${other}`]);
		expect(await claim()).toEqual({ ok: false, reason: "too-old" });
		expect(await claimDraftId(ACCOUNT, other, EXPIRES_AT + CLAIM_RETENTION_MS, env)).toEqual({
			ok: false,
			reason: "taken",
		});
	});

	it("reports another tab's pending or submitted claim, at the start and later, but not its own or a release", async () => {
		const id = "0x53410100cccccccccccccccccccccccc";
		const key = `${ACCOUNT}:${id}`;
		const reports: string[] = [];
		function emit(value: object | null) {
			const newValue = value === null ? null : JSON.stringify(value);
			window.dispatchEvent(new StorageEvent("storage", { key: CLAIMS_KEY, newValue }));
		}
		localStorage.setItem(
			CLAIMS_KEY,
			JSON.stringify({ [key]: { token: "x", state: "pending", expiresAt: EXPIRES_AT } }),
		);
		const stop = subscribeDraftClaims(ACCOUNT, id, (state) => reports.push(state), env);
		expect(reports).toEqual(["pending"]);
		emit({ [key]: { token: "x", state: "submitted", expiresAt: EXPIRES_AT } });
		emit(null);
		emit({});
		expect(reports).toEqual(["pending", "submitted"]);
		stop();
		localStorage.clear();
		reports.length = 0;
		const own = await claimDraftId(ACCOUNT, id, EXPIRES_AT, env);
		if (!own.ok) throw new Error("expected a claim");
		const again = subscribeDraftClaims(ACCOUNT, id, (state) => reports.push(state), env);
		emit({ [key]: { token: "token", state: "pending", expiresAt: EXPIRES_AT } });
		expect(reports).toEqual([]);
		await own.claim.settle(false);
		emit({ [key]: { token: "y", state: "pending", expiresAt: EXPIRES_AT } });
		expect(reports).toEqual(["pending"]);
		again();
	});

	it("fails closed as unsupported without Web Locks, without storage, when the write fails or the record is unreadable", async () => {
		expect(canClaimDraftIds(env)).toBe(true);
		locks = null;
		expect(canClaimDraftIds(env)).toBe(false);
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		locks = createFakeLockManager();
		env.storage = () => null;
		expect(canClaimDraftIds(env)).toBe(false);
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		env.storage = () => localStorage;
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("quota");
		});
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		setItem.mockRestore();
		localStorage.setItem(CLAIMS_KEY, "{");
		expect(canClaimDraftIds(env)).toBe(false);
		expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		expect(readDraftClaimState(ACCOUNT, ID, env)).toBe("unavailable");
		localStorage.setItem(CLAIMS_KEY, JSON.stringify({ other: { token: 1 } }));
		expect(canClaimDraftIds(env)).toBe(false);
		localStorage.removeItem(CLAIMS_KEY);
		expect(canClaimDraftIds(env)).toBe(true);
	});

	it("reports a browser that refuses the lock as unsupported", async () => {
		for (const name of ["SecurityError", "NotSupportedError"]) {
			locks = { request: () => Promise.reject(new DOMException("refused", name)) } as unknown as LockManager;
			expect(await claim()).toEqual({ ok: false, reason: "unsupported" });
		}
	});

	it("reports a lock that could not be taken in time as unavailable, not as an unsupported browser", async () => {
		locks = { request: () => Promise.reject(new DOMException("timed out", "TimeoutError")) } as unknown as LockManager;
		expect(canClaimDraftIds(env)).toBe(true);
		expect(await claim()).toEqual({ ok: false, reason: "unavailable" });
	});
});

describe("draft ID check", () => {
	const answered: DraftIdQueryState = {
		data: { status: "unknownOid" },
		isSuccess: true,
		isError: false,
		fetchStatus: "idle",
		dataUpdatedAt: NOW + 10,
		errorUpdatedAt: 0,
	};

	it("counts only a current, settled answer fetched after the check started", () => {
		expect(deriveDraftIdStatus(answered, NOW, ID)).toBe("unused");
		expect(
			deriveDraftIdStatus(
				{ ...answered, data: { status: "order", order: { order: { cloid: ID }, status: "filled" } } },
				NOW,
				ID,
			),
		).toBe("used");
		expect(deriveDraftIdStatus({ ...answered, data: { status: "order" } }, NOW, ID)).toBe("failed");
		expect(deriveDraftIdStatus({ ...answered, data: { status: "order", order: {} } }, NOW, ID)).toBe("failed");
		expect(deriveDraftIdStatus({ ...answered, dataUpdatedAt: NOW - 1 }, NOW, ID)).toBe("checking");
		expect(deriveDraftIdStatus({ ...answered, fetchStatus: "fetching" }, NOW, ID)).toBe("checking");
		expect(deriveDraftIdStatus({ ...answered, fetchStatus: "paused" }, NOW, ID)).toBe("checking");
		expect(deriveDraftIdStatus({ ...answered, data: { status: "something else" } }, NOW, ID)).toBe("failed");
	});

	it("reads an answer as used only with an order that carries a status, and anything else it cannot read", () => {
		expect(readDraftIdAnswer({ status: "unknownOid" }, ID)).toEqual({ kind: "unused" });
		expect(readDraftIdAnswer({ status: "order", order: { order: { cloid: ID }, status: "filled" } }, ID)).toEqual({
			kind: "used",
			status: "filled",
		});
		expect(
			readDraftIdAnswer({ status: "order", order: { order: { cloid: ID }, status: "someStatusFromTheFuture" } }, ID),
		).toEqual({
			kind: "used",
			status: "someStatusFromTheFuture",
		});
		for (const unreadable of [
			undefined,
			null,
			"order",
			[],
			[{ status: "unknownOid" }],
			{ status: "unknownOid", order: null },
			{ status: "unknownOid", order: { order: { cloid: ID }, status: "filled" } },
			{},
			{ status: "order" },
			{ status: "order", order: null },
			{ status: "order", order: {} },
			{ status: "order", order: [] },
			{ status: "order", order: { order: { cloid: ID }, status: 5 } },
			{ status: "order", order: { order: { cloid: ID }, status: "" } },
			{ status: "order", order: { order: { cloid: ID }, status: null } },
			{ status: "order", order: { status: "filled" } },
			{ status: "order", order: { order: [], status: "filled" } },
			{ status: "order", order: { order: { cloid: `0x${"f".repeat(32)}` }, status: "filled" } },
			{ status: "order", order: { order: { cloid: 5 }, status: "filled" } },
			{ status: "unknown" },
		]) {
			expect(readDraftIdAnswer(unreadable, ID), JSON.stringify(unreadable)).toEqual({ kind: "unreadable" });
		}
	});

	it("never falls back to an earlier unused answer when the current check failed", () => {
		expect(
			deriveDraftIdStatus({ ...answered, isSuccess: false, isError: true, errorUpdatedAt: NOW + 20 }, NOW, ID),
		).toBe("failed");
		expect(deriveDraftIdStatus({ ...answered, errorUpdatedAt: NOW + 20 }, NOW, ID)).toBe("checking");
	});
});

describe("draft presentation helpers", () => {
	it("maps every decoder error to a plain category", () => {
		expect(getOrderLinkProblem("empty")).toBe("missing");
		for (const code of ["too-long", "malformed", "checksum"] as const)
			expect(getOrderLinkProblem(code)).toBe("damaged");
		expect(getOrderLinkProblem("unsupported")).toBe("unsupported");
		expect(getOrderLinkProblem("invalid")).toBe("invalid");
		expect(getOrderLinkProblem("expired")).toBe("expired");
		expect(getOrderLinkProblem("not-yet-valid")).toBe("clock");
	});

	it("dates a draft ten minutes before it expires and notes its age only after ten minutes", () => {
		const draftedAt = getDraftedAt({ expiresAt: NOW / 1000 + 600 });
		expect(draftedAt).toBe(NOW);
		expect(getDraftAgeMinutes(draftedAt, NOW + 9 * 60_000)).toBeNull();
		expect(getDraftAgeMinutes(draftedAt, NOW + 12 * 60_000)).toBe(12);
	});

	it("fills size or notional with the matching unit and leaves TP/SL off without prices", () => {
		const base = {
			network: "mainnet",
			market: "perp:BTC",
			assetId: 0,
			side: "sell",
			type: "market",
			reduceOnly: true,
			expiresAt: NOW / 1000,
			id: ID,
		} as const;
		expect(toAgentDraftFormFill({ ...base, size: "0.5" })).toMatchObject({
			sizeMode: "base",
			size: "0.5",
			orderType: "market",
			limitPrice: "",
			tpSlEnabled: false,
			reduceOnly: true,
		});
		expect(toAgentDraftFormFill({ ...base, notional: "250" })).toMatchObject({ sizeMode: "quote", size: "250" });
	});

	it("uses only fresh live prices as references", () => {
		const market = {
			markPx: "100",
			midPx: "101",
			markPriceStatus: "success",
			markPriceReceivedAt: NOW,
			midPriceReceivedAt: NOW - 60_000,
		};
		expect(getDraftReferencePrices(market, NOW)).toEqual({ mark: "100", mid: null });
		expect(getDraftReferencePrices({ ...market, markPriceStatus: "error" }, NOW)).toEqual({ mark: null, mid: null });
		expect(getDraftReferencePrices(undefined, NOW)).toEqual({ mark: null, mid: null });
	});

	it("waits for a missing reference and reports the worst deviation", () => {
		expect(getDraftCheckVerdict([], "100")).toEqual({ kind: "ok" });
		expect(getDraftCheckVerdict([{ code: "reference-missing", reference: "mark" }], "100")).toEqual({ kind: "wait" });
		const deviation = {
			code: "limit-price-deviation",
			reference: "mark",
			referencePrice: "100",
			maxDeviation: "0.05",
			bound: "95",
		} as unknown as Parameters<typeof getDraftCheckVerdict>[0][number];
		expect(getDraftCheckVerdict([deviation], "80")).toEqual({
			kind: "deviation",
			deviation: "0.2",
			maxDeviation: "0.05",
		});
		expect(getDraftCheckVerdict([{ code: "size-too-small" }], "100")).toEqual({ kind: "rejected" });
	});

	it("shortens accounts and writes the receipt line", () => {
		expect(shortenAccount(ACCOUNT)).toBe("0x1111…1111");
		expect(getDraftReceiptLine(ACCOUNT, ID)).toBe(`account ${ACCOUNT} draft ${ID}`);
	});
});

describe("automatic review decision", () => {
	const ready = {
		gate: "ready",
		active: true,
		formAtDraft: true,
		otherDialogOpen: false,
		stage: "submit",
		isMarkReady: true,
		canSubmit: true,
	} as const;

	it("opens only when everything is in place", () => {
		expect(decideAgentDraftAutoOpen(ready)).toBe("open");
	});

	it("waits while data is still loading", () => {
		expect(decideAgentDraftAutoOpen({ ...ready, stage: "balanceLoading" })).toBe("wait");
		expect(decideAgentDraftAutoOpen({ ...ready, gate: "wait" })).toBe("wait");
		expect(decideAgentDraftAutoOpen({ ...ready, isMarkReady: false })).toBe("wait");
		expect(decideAgentDraftAutoOpen({ ...ready, active: false })).toBe("wait");
	});

	it("never opens by itself when the user has a step to take or something else is open", () => {
		for (const stage of ["connect", "agent", "deposit", "builder", "balanceError"] as const) {
			expect(decideAgentDraftAutoOpen({ ...ready, stage })).toBe("never");
		}
		expect(decideAgentDraftAutoOpen({ ...ready, otherDialogOpen: true })).toBe("never");
		expect(decideAgentDraftAutoOpen({ ...ready, formAtDraft: false })).toBe("never");
		expect(decideAgentDraftAutoOpen({ ...ready, gate: "never" })).toBe("never");
		expect(decideAgentDraftAutoOpen({ ...ready, canSubmit: false })).toBe("never");
	});
});

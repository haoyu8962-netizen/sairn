// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
	acquireFundsActionMarker,
	clearCorruptFundsActionMarkerStorageSafely,
	clearFundsActionMarkersForTests,
	createFundsActionReference,
	FUNDS_ACTION_MARKER_LOCK_NAME,
	FUNDS_ACTION_MARKER_STORAGE_KEY,
	findPendingFundsAction,
	fundsActionReferencesEqual,
	getFundsActionMarkerStorageSnapshot,
	getFundsActionMarkers,
	persistFundsActionMarker,
	removeFundsActionMarker,
	removeFundsActionMarkerSafely,
} from "@/components/funds-action/funds-action-marker";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const TARGET = "0x2222222222222222222222222222222222222222" as const;
const STAKING_BASELINE = {
	kind: "staking",
	spotAvailable: "100",
	delegated: "0",
	undelegated: "0",
	totalPendingWithdrawal: "0",
	nPendingWithdrawals: 0,
	targetDelegation: "0",
} as const;

/** Like the browser's Web Locks: a request whose signal aborts before the grant gives up and rejects with its reason. */
function untilGrantedOrAborted(granted: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
	if (!signal) return granted;
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise((resolve, reject) => {
		function giveUp() {
			reject(signal?.reason);
		}
		signal.addEventListener("abort", giveUp, { once: true });
		granted.then(() => {
			signal.removeEventListener("abort", giveUp);
			resolve();
		});
	});
}

function installExclusiveLockManager() {
	const tails = new Map<string, Promise<void>>();
	const manager = {
		async request<T>(
			name: string,
			options: LockOptions,
			callback: (lock: Lock | null) => T | PromiseLike<T>,
		): Promise<T> {
			const previous = tails.get(name) ?? Promise.resolve();
			let release = () => {};
			const current = new Promise<void>((resolve) => {
				release = resolve;
			});
			tails.set(
				name,
				previous.then(() => current),
			);
			try {
				await untilGrantedOrAborted(previous, options.signal);
			} catch (reason) {
				previous.then(release);
				throw reason;
			}
			try {
				return await callback({ name, mode: "exclusive" } as Lock);
			} finally {
				release();
			}
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

function reference(overrides = {}) {
	return createFundsActionReference({
		env: "Mainnet",
		owner: OWNER,
		method: "vaultTransfer",
		target: TARGET,
		direction: "deposit",
		displayAmount: "12.5",
		atomicAmount: "12500000",
		atomicDecimals: 6,
		asset: "USDC",
		startedAt: 1720000000000,
		identityEpoch: "Mainnet:owner:1",
		historyBaseline: { version: 1, observedAt: 1720000000000, hashes: [] },
		stateBaseline: { kind: "vault", vaultEquity: "0", withdrawable: "100" },
		...overrides,
	});
}

describe("funds action marker", () => {
	beforeEach(() => {
		clearFundsActionMarkersForTests();
		installExclusiveLockManager();
	});

	afterEach(() => {
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
	});

	it("persists only the public operation tuple", () => {
		const marker = reference();
		expect(persistFundsActionMarker(marker)).toBe(true);
		expect(findPendingFundsAction("Mainnet", OWNER.toUpperCase())).toEqual(marker);
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBe(JSON.stringify([marker]));
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).not.toContain("privateKey");
	});

	it.each([
		{
			method: "vaultTransfer",
			target: TARGET,
			direction: "withdraw",
			atomicDecimals: 6,
			asset: "USDC",
			stateBaseline: { kind: "vault", vaultEquity: "100", withdrawable: "100" },
		},
		{
			method: "cDeposit",
			target: "staking",
			direction: "deposit",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cWithdraw",
			target: "staking",
			direction: "withdraw",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "tokenDelegate",
			target: TARGET,
			direction: "delegate",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "tokenDelegate",
			target: TARGET,
			direction: "undelegate",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		},
	])("accepts the valid $method/$direction operation tuple", (overrides) => {
		const marker = reference(overrides);

		expect(persistFundsActionMarker(marker)).toBe(true);
		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "available", markers: [marker] });
	});

	it("reads a Vault baseline saved before it recorded its balance source as a perp baseline", () => {
		const marker = reference();
		expect(marker.stateBaseline).toEqual({ kind: "vault", vaultEquity: "0", withdrawable: "100" });
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([marker]));

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "available", markers: [marker] });
	});

	it.each(["perp", "spot"] as const)("keeps a Vault baseline whose balance source is %s across storage", (source) => {
		const marker = reference({
			stateBaseline: { kind: "vault", vaultEquity: "0", withdrawable: "100", balanceSource: source },
		});

		expect(persistFundsActionMarker(marker)).toBe(true);
		const stored = findPendingFundsAction("Mainnet", OWNER);
		expect(stored).toEqual(marker);
		expect(stored && fundsActionReferencesEqual(stored, marker)).toBe(true);
		expect(
			fundsActionReferencesEqual(marker, {
				...marker,
				stateBaseline: { kind: "vault", vaultEquity: "0", withdrawable: "100" },
			}),
		).toBe(false);
	});

	it.each(["", "Spot", "unifiedAccount", null, 1, true])(
		"treats a Vault baseline whose balance source is %j as corrupt",
		(balanceSource) => {
			const marker = reference({
				stateBaseline: { kind: "vault", vaultEquity: "0", withdrawable: "100", balanceSource },
			});
			window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([marker]));

			expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
			window.localStorage.removeItem(FUNDS_ACTION_MARKER_STORAGE_KEY);
			expect(persistFundsActionMarker(marker)).toBe(false);
		},
	);

	it("refuses to persist a marker with mismatched action semantics", () => {
		const marker = reference({ direction: "delegate" });

		expect(persistFundsActionMarker(marker)).toBe(false);
		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "available", markers: [] });
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBeNull();
	});

	it("blocks a second marker for the same environment and owner", () => {
		expect(persistFundsActionMarker(reference())).toBe(true);
		expect(
			persistFundsActionMarker(reference({ method: "cDeposit", target: "staking", startedAt: 1720000000001 })),
		).toBe(false);
		expect(getFundsActionMarkers()).toHaveLength(1);
	});

	it("atomically lets only one concurrent tab claim an owner and environment", async () => {
		const first = reference();
		const second = reference({ method: "cDeposit", target: "staking", startedAt: 1720000000001 });

		const results = await Promise.all([acquireFundsActionMarker(first), acquireFundsActionMarker(second)]);

		expect(results.filter(Boolean)).toHaveLength(1);
		expect(getFundsActionMarkers()).toHaveLength(1);
	});

	it("preserves concurrent markers for different owners under the shared storage lock", async () => {
		const otherOwner = "0x3333333333333333333333333333333333333333" as const;
		const first = reference();
		const second = reference({ owner: otherOwner, startedAt: 1720000000001 });

		await expect(Promise.all([acquireFundsActionMarker(first), acquireFundsActionMarker(second)])).resolves.toEqual([
			true,
			true,
		]);
		expect(
			getFundsActionMarkers()
				.map((marker) => marker.owner)
				.sort(),
		).toEqual([OWNER, otherOwner].sort());
	});

	it("serializes removal with acquisition so an unrelated marker is never lost", async () => {
		const otherOwner = "0x3333333333333333333333333333333333333333" as const;
		const first = reference();
		const second = reference({ owner: otherOwner, startedAt: 1720000000001 });
		expect(persistFundsActionMarker(first)).toBe(true);

		await expect(
			Promise.all([removeFundsActionMarkerSafely(first.id), acquireFundsActionMarker(second)]),
		).resolves.toEqual([true, true]);
		expect(getFundsActionMarkers()).toEqual([second]);
	});

	it("gives up waiting for the lock when its signal aborts, stores nothing and leaves the lock usable", async () => {
		let releaseOtherTab!: () => void;
		const otherTab = navigator.locks.request(
			FUNDS_ACTION_MARKER_LOCK_NAME,
			{ mode: "exclusive" },
			() =>
				new Promise<void>((resolve) => {
					releaseOtherTab = resolve;
				}),
		);
		const abort = new AbortController();
		const onStored = vi.fn();
		const settled = vi.fn();
		void acquireFundsActionMarker(reference(), { signal: abort.signal, onStored }).then(settled);

		abort.abort(new Error("dialog closed"));

		await vi.waitFor(() => expect(settled).toHaveBeenCalledWith(false));
		releaseOtherTab();
		await otherTab;
		expect(onStored).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBeNull();
		await expect(acquireFundsActionMarker(reference())).resolves.toBe(true);
	});

	it("stores nothing when the lock is granted just before its signal aborts and the callback runs after it", async () => {
		const abort = new AbortController();
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				async request(name: string, _options: LockOptions, callback: (lock: Lock) => unknown) {
					abort.abort(new Error("dialog closed"));
					return callback({ name, mode: "exclusive" } as Lock);
				},
			},
		});
		const onStored = vi.fn();

		await expect(acquireFundsActionMarker(reference(), { signal: abort.signal, onStored })).resolves.toBe(false);
		expect(onStored).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBeNull();
	});

	it("reports a stored marker before the claim resolves, and only a stored one", async () => {
		const order: string[] = [];
		await acquireFundsActionMarker(reference(), {
			onStored: () => order.push(`stored ${getFundsActionMarkers().length}`),
		}).then((acquired) => order.push(`resolved ${acquired}`));

		expect(order).toEqual(["stored 1", "resolved true"]);

		const onConflictStored = vi.fn();
		await expect(
			acquireFundsActionMarker(reference({ method: "cDeposit", target: "staking", startedAt: 1720000000001 }), {
				onStored: onConflictStored,
			}),
		).resolves.toBe(false);
		expect(onConflictStored).not.toHaveBeenCalled();
	});

	it("reports a stored marker in the same synchronous step that stores it", async () => {
		const onStored = vi.fn();
		let reportedBeforeTheCallbackYielded: boolean | undefined;
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				async request(name: string, _options: LockOptions, callback: (lock: Lock) => unknown) {
					const result = callback({ name, mode: "exclusive" } as Lock);
					reportedBeforeTheCallbackYielded = onStored.mock.calls.length === 1;
					return result;
				},
			},
		});

		await expect(acquireFundsActionMarker(reference(), { onStored })).resolves.toBe(true);
		expect(reportedBeforeTheCallbackYielded).toBe(true);
	});

	it("asks whether it may store only once the lock is granted, and stores nothing when refused", async () => {
		let releaseOtherTab!: () => void;
		const otherTab = navigator.locks.request(
			FUNDS_ACTION_MARKER_LOCK_NAME,
			{ mode: "exclusive" },
			() =>
				new Promise<void>((resolve) => {
					releaseOtherTab = resolve;
				}),
		);
		const canStore = vi.fn(() => false);
		const onStored = vi.fn();
		const claim = acquireFundsActionMarker(reference(), { canStore, onStored });

		await Promise.resolve();
		expect(canStore).not.toHaveBeenCalled();
		releaseOtherTab();
		await otherTab;

		await expect(claim).resolves.toBe(false);
		expect(canStore).toHaveBeenCalledOnce();
		expect(onStored).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBeNull();
		await expect(acquireFundsActionMarker(reference(), { canStore: () => true, onStored })).resolves.toBe(true);
		expect(onStored).toHaveBeenCalledOnce();
	});

	it("asks whether it may store after reading the stored markers and before writing the new list", async () => {
		const getItem = vi.spyOn(Storage.prototype, "getItem");
		const setItem = vi.spyOn(Storage.prototype, "setItem");
		onTestFinished(() => {
			getItem.mockRestore();
			setItem.mockRestore();
		});
		const canStore = vi.fn(() => true);

		await expect(acquireFundsActionMarker(reference(), { canStore })).resolves.toBe(true);

		const read = getItem.mock.calls.findIndex(([key]) => key === FUNDS_ACTION_MARKER_STORAGE_KEY);
		const write = setItem.mock.calls.findIndex(([key]) => key === FUNDS_ACTION_MARKER_STORAGE_KEY);
		expect(read).not.toBe(-1);
		expect(write).not.toBe(-1);
		expect(canStore.mock.invocationCallOrder[0]).toBeGreaterThan(getItem.mock.invocationCallOrder[read]);
		expect(canStore.mock.invocationCallOrder[0]).toBeLessThan(setItem.mock.invocationCallOrder[write]);
	});

	it("uses collision-resistant ids even for otherwise identical same-millisecond references", () => {
		expect(reference().id).not.toBe(reference().id);
	});

	it("fails closed when cross-tab marker locking is unavailable", async () => {
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });

		await expect(acquireFundsActionMarker(reference())).resolves.toBe(false);
		expect(getFundsActionMarkers()).toEqual([]);
	});

	it("isolates markers by environment and owner", () => {
		expect(persistFundsActionMarker(reference())).toBe(true);
		expect(
			persistFundsActionMarker(
				reference({ env: "Testnet", identityEpoch: "Testnet:owner:1", startedAt: 1720000000001 }),
			),
		).toBe(true);
		expect(getFundsActionMarkers()).toHaveLength(2);
	});

	it("requires explicit removal and never expires by time", () => {
		const marker = reference({ startedAt: 1 });
		expect(persistFundsActionMarker(marker)).toBe(true);
		expect(findPendingFundsAction("Mainnet", OWNER)).toEqual(marker);
		expect(removeFundsActionMarker(marker.id)).toBe(true);
		expect(findPendingFundsAction("Mainnet", OWNER)).toBeNull();
	});

	it("keeps legacy markers readable but without proof that can auto-reconcile", () => {
		const marker = reference();
		const { historyBaseline: _history, stateBaseline: _state, ...legacy } = marker;
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([legacy]));

		expect(getFundsActionMarkers()).toEqual([legacy]);
		expect(getFundsActionMarkers()[0]?.historyBaseline).toBeUndefined();
	});

	it("keeps a semantically valid legacy staking marker readable", () => {
		const marker = reference({
			method: "tokenDelegate",
			target: TARGET,
			direction: "undelegate",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		});
		const { historyBaseline: _history, stateBaseline: _state, ...legacy } = marker;
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([legacy]));

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "available", markers: [legacy] });
	});

	it.each([
		{ method: "vaultTransfer", target: "staking" },
		{ method: "vaultTransfer", target: "0x0000000000000000000000000000000000000000" },
		{ method: "vaultTransfer", direction: "delegate" },
		{ method: "vaultTransfer", asset: "HYPE" },
		{ method: "vaultTransfer", atomicDecimals: 8 },
		{ method: "vaultTransfer", stateBaseline: STAKING_BASELINE },
		{
			method: "cDeposit",
			target: TARGET,
			direction: "deposit",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cDeposit",
			target: "staking",
			direction: "withdraw",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cWithdraw",
			target: "staking",
			direction: "deposit",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cWithdraw",
			target: "staking",
			direction: "withdraw",
			asset: "USDC",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cWithdraw",
			target: "staking",
			direction: "withdraw",
			asset: "HYPE",
			atomicDecimals: 6,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "cWithdraw",
			target: "staking",
			direction: "withdraw",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: { kind: "vault", vaultEquity: "0", withdrawable: "100" },
		},
		{
			method: "tokenDelegate",
			target: "staking",
			direction: "delegate",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "tokenDelegate",
			target: "0x0000000000000000000000000000000000000000",
			direction: "delegate",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
		{
			method: "tokenDelegate",
			target: TARGET,
			direction: "deposit",
			asset: "HYPE",
			atomicDecimals: 8,
			stateBaseline: STAKING_BASELINE,
		},
	])("treats a stored marker with mismatched action semantics as corrupt", (overrides) => {
		const marker = reference(overrides);
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([marker]));

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
		expect(getFundsActionMarkers()).toEqual([]);
		expect(findPendingFundsAction("Mainnet", OWNER)).toBeNull();
	});

	it("rejects invalid legacy action semantics without overwriting storage", () => {
		const marker = reference({
			method: "cDeposit",
			target: "staking",
			direction: "withdraw",
			atomicDecimals: 8,
			asset: "HYPE",
			stateBaseline: STAKING_BASELINE,
		});
		const { historyBaseline: _history, stateBaseline: _state, ...legacy } = marker;
		const raw = JSON.stringify([legacy]);
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, raw);

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
		expect(persistFundsActionMarker(reference())).toBe(false);
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBe(raw);
	});

	it("rejects a partially upgraded or malformed baseline", () => {
		const marker = reference();
		const { stateBaseline: _state, ...partial } = marker;
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([partial]));
		expect(getFundsActionMarkers()).toEqual([]);

		window.localStorage.setItem(
			FUNDS_ACTION_MARKER_STORAGE_KEY,
			JSON.stringify([{ ...marker, historyBaseline: { ...marker.historyBaseline, hashes: ["not-a-hash"] } }]),
		);
		expect(getFundsActionMarkers()).toEqual([]);
	});

	it("distinguishes corrupt storage and refuses to overwrite it", async () => {
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, "{not-json");

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
		expect(findPendingFundsAction("Mainnet", OWNER)).toBeNull();
		expect(persistFundsActionMarker(reference())).toBe(false);
		await expect(acquireFundsActionMarker(reference())).resolves.toBe(false);
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBe("{not-json");
	});

	it("treats duplicate marker ids as corrupt at the storage array boundary", () => {
		const first = reference();
		const second = {
			...reference({ owner: "0x3333333333333333333333333333333333333333", startedAt: 1720000000001 }),
			id: first.id,
		};
		const raw = JSON.stringify([first, second]);
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, raw);

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
		expect(persistFundsActionMarker(reference())).toBe(false);
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBe(raw);
	});

	it("treats multiple markers for one environment and owner as corrupt", () => {
		const raw = JSON.stringify([reference(), reference({ startedAt: 1720000000001 })]);
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, raw);

		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
		expect(findPendingFundsAction("Mainnet", OWNER)).toBeNull();
		expect(removeFundsActionMarker("missing")).toBe(false);
		expect(window.localStorage.getItem(FUNDS_ACTION_MARKER_STORAGE_KEY)).toBe(raw);
	});

	it("requires the recovery-only destructive clear before corrupt storage unlocks", async () => {
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([reference(), { broken: true }]));
		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });

		await expect(clearCorruptFundsActionMarkerStorageSafely()).resolves.toBe(true);
		expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "available", markers: [] });
		await expect(acquireFundsActionMarker(reference())).resolves.toBe(true);
	});

	it("fails closed when storage reads throw", async () => {
		const prototype = Object.getPrototypeOf(window.localStorage) as Storage;
		const original = prototype.getItem;
		prototype.getItem = () => {
			throw new Error("storage denied");
		};
		try {
			expect(getFundsActionMarkerStorageSnapshot()).toEqual({ status: "corrupt" });
			await expect(acquireFundsActionMarker(reference())).resolves.toBe(false);
		} finally {
			prototype.getItem = original;
		}
	});
});

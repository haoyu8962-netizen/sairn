// @vitest-environment jsdom

import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "0x1111111111111111111111111111111111111111";
const AGENT_STORAGE_KEY = `hyperliquid_agent_Mainnet_${OWNER}`;
const SESSION_GENERATION_KEY = `hyperliquid_agent_session_generation_Mainnet_${OWNER}`;

class TabSessionStorage implements Storage {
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
		return [...this.items.keys()][index] ?? null;
	}

	removeItem(key: string): void {
		this.items.delete(key);
	}

	setItem(key: string, value: string): void {
		this.items.set(key, String(value));
	}
}

function installExclusiveLockManager() {
	const queues = new Map<string, Promise<void>>();
	const manager = {
		async request<T>(
			name: string,
			optionsOrCallback: LockOptions | ((lock: Lock | null) => T | PromiseLike<T>),
			maybeCallback?: (lock: Lock | null) => T | PromiseLike<T>,
		): Promise<T> {
			const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback;
			if (!callback) throw new Error("Missing lock callback");
			const previous = queues.get(name) ?? Promise.resolve();
			let release = () => {};
			const current = new Promise<void>((resolve) => {
				release = resolve;
			});
			queues.set(
				name,
				previous.then(() => current),
			);
			await previous;
			try {
				return await callback({ name, mode: "exclusive" } as Lock);
			} finally {
				release();
			}
		},
	} as unknown as LockManager;
	Object.defineProperty(window.navigator, "locks", { configurable: true, value: manager });
}

// Two tabs of one origin share localStorage and Web Locks; each has its own sessionStorage and its own
// module instances (a tab never sees another tab's in-memory caches or blocked keys).
let activeStorage: TabSessionStorage;

async function openTab(storage = new TabSessionStorage()) {
	vi.resetModules();
	activeStorage = storage;
	const session = await import("@sairn/hl-react/signing/agent-registration-session");
	const agentStorage = await import("@sairn/hl-react/signing/agent-storage");
	const activeOwner = await import("@sairn/hl-react/signing/agent-session");
	const signers = await import("@sairn/hl-react/signing/agent-signer-cache");
	function run<T>(action: () => T): T {
		activeStorage = storage;
		return action();
	}
	return { storage, session, agentStorage, activeOwner, signers, run };
}

type Tab = Awaited<ReturnType<typeof openTab>>;

async function registerAgent(tab: Tab, scope: "local" | "session") {
	expect(await tab.run(() => tab.session.activateAgentRegistrationSession("Mainnet", OWNER))).toBe(true);
	const captured = await tab.run(() => tab.session.captureAgentRegistrationEpoch("Mainnet", OWNER));
	if (captured.status !== "ready") throw new Error(`Expected a registration epoch, got ${captured.status}`);
	const privateKey = generatePrivateKey();
	const publicKey = privateKeyToAccount(privateKey).address;
	expect(
		await tab.run(() =>
			tab.session.persistAgentForRegistration(
				captured.epoch,
				privateKey,
				publicKey,
				{ source: "local-registration" },
				{ scope },
			),
		),
	).toEqual({ status: "stored" });
	return publicKey.toLowerCase();
}

function registerSessionScopedAgent(tab: Tab) {
	return registerAgent(tab, "session");
}

function failGenerationWrites() {
	const setLocal = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
		if (key.startsWith("hyperliquid_agent_session_generation_")) throw new Error("QuotaExceededError");
		setLocal.call(this, key, value);
	});
	const setSession = TabSessionStorage.prototype.setItem;
	vi.spyOn(TabSessionStorage.prototype, "setItem").mockImplementation(function (
		this: TabSessionStorage,
		key: string,
		value: string,
	) {
		if (key.startsWith("hyperliquid_agent_session_generation_")) throw new Error("QuotaExceededError");
		setSession.call(this, key, value);
	});
}

function readKey(tab: Tab) {
	return tab.run(() => tab.agentStorage.readAgentFromStorage("Mainnet", OWNER)?.publicKey ?? null);
}

function readSnapshotKey(tab: Tab) {
	return tab.run(() => tab.agentStorage.getCachedAgentSnapshot("Mainnet", OWNER)?.publicKey ?? null);
}

function inspect(tab: Tab) {
	return tab.run(() => tab.agentStorage.inspectAgentStorageRecord("Mainnet", OWNER));
}

function activate(tab: Tab) {
	return tab.run(() => tab.session.activateAgentRegistrationSession("Mainnet", OWNER));
}

function disconnect(tab: Tab) {
	return tab.run(() => tab.session.closeAgentRegistrationSessionAndRemove("Mainnet", OWNER));
}

async function prepareApproval(tab: Tab) {
	const captured = await tab.run(() => tab.session.captureAgentRegistrationEpoch("Mainnet", OWNER));
	if (captured.status !== "ready") throw new Error("Expected a registration epoch");
	const privateKey = generatePrivateKey();
	const publicKey = privateKeyToAccount(privateKey).address;
	expect(
		await tab.run(() =>
			tab.session.persistAgentForRegistration(
				captured.epoch,
				privateKey,
				publicKey,
				{ source: "local-registration", approvalPendingAtMs: Date.now() },
				{ scope: "session" },
			),
		),
	).toEqual({ status: "stored" });
	return { epoch: captured.epoch, privateKey, publicKey };
}

function captureLease(tab: Tab, agentPublicKey?: `0x${string}`) {
	return tab.run(() =>
		tab.session.captureAgentRegistrationExecutionLease(
			"Mainnet",
			OWNER,
			agentPublicKey ? { agentPublicKey } : undefined,
		),
	);
}

async function submitApproval(tab: Tab, publicKey: `0x${string}`, execute = async () => undefined) {
	const lease = captureLease(tab, publicKey);
	if (!lease) throw new Error("Expected the pending key's lease");
	return tab.run(() => tab.session.startAgentRegistrationSubmission(lease, () => true, execute));
}

describe("session-scoped Agent keys after an explicit disconnect in another tab", () => {
	let tabA: Tab;
	let tabB: Tab;

	beforeEach(async () => {
		window.localStorage.clear();
		vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => activeStorage);
		installExclusiveLockManager();
		tabA = await openTab();
		tabB = await openTab();
	}, 60_000);

	afterEach(() => {
		tabA.run(() => tabA.activeOwner.clearActiveAgentOwner());
		vi.restoreAllMocks();
		window.localStorage.clear();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
	});

	it("does not bring tab A's key back when the owner logs in again after tab B disconnected", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);
		expect(readKey(tabA)).toBe(tabAKey);
		expect(readSnapshotKey(tabA)).toBe(tabAKey);

		expect((await disconnect(tabB)).status).toBe("closed");
		expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).not.toBeNull();
		expect(readKey(tabA)).toBeNull();
		expect(readSnapshotKey(tabA)).toBeNull();

		// The owner logs in again in tab B; its session provider reopens the shared registration session.
		expect(await activate(tabB)).toBe(true);

		expect(readKey(tabA)).toBeNull();
		expect(readSnapshotKey(tabA)).toBeNull();
		expect(inspect(tabA)).toEqual({ status: "absent" });
	});

	it("does not bring tab A's key back when tab A's own session provider reopens the session", async () => {
		await registerSessionScopedAgent(tabA);

		expect((await disconnect(tabB)).status).toBe("closed");
		expect(await activate(tabA)).toBe(true);

		expect(readKey(tabA)).toBeNull();
		expect(readSnapshotKey(tabA)).toBeNull();
		expect(inspect(tabA)).toEqual({ status: "absent" });
	});

	it("keeps a session-scoped key that tab A registers after the login again", async () => {
		await registerSessionScopedAgent(tabA);
		expect((await disconnect(tabB)).status).toBe("closed");

		const nextKey = await registerSessionScopedAgent(tabA);
		expect(readKey(tabA)).toBe(nextKey);
		expect(readSnapshotKey(tabA)).toBe(nextKey);
	});

	it("keeps every tab's session-scoped key while nobody disconnects", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);

		expect(await activate(tabB)).toBe(true);
		expect(await activate(tabA)).toBe(true);
		expect(readKey(tabA)).toBe(tabAKey);
		expect(readSnapshotKey(tabA)).toBe(tabAKey);
		expect(readKey(tabB)).toBeNull();
	});
	it("shows tab A the Stay Connected key that tab B registers after the login again", async () => {
		await registerSessionScopedAgent(tabA);
		expect((await disconnect(tabB)).status).toBe("closed");

		const persistentKey = await registerAgent(tabB, "local");

		expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).not.toBeNull();
		expect(readKey(tabA)).toBe(persistentKey);
		expect(readSnapshotKey(tabA)).toBe(persistentKey);
		expect(readKey(tabB)).toBe(persistentKey);
	});

	it("keeps a Stay Connected key in every tab while nobody disconnects", async () => {
		const persistentKey = await registerAgent(tabA, "local");

		expect(await activate(tabB)).toBe(true);
		expect(readKey(tabA)).toBe(persistentKey);
		expect(readKey(tabB)).toBe(persistentKey);
	});

	it("reports a failed disconnect and keeps the session open when the other tabs' keys cannot be retired", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);
		failGenerationWrites();

		expect(await disconnect(tabB)).toEqual({ status: "failed", reason: "write_failed" });
		expect(readKey(tabA)).toBe(tabAKey);
	});

	it("does not store a session-scoped key whose generation cannot be recorded", async () => {
		expect(await activate(tabA)).toBe(true);
		expect((await disconnect(tabB)).status).toBe("closed");
		expect(await activate(tabA)).toBe(true);
		const captured = await tabA.run(() => tabA.session.captureAgentRegistrationEpoch("Mainnet", OWNER));
		if (captured.status !== "ready") throw new Error("Expected a registration epoch");
		const privateKey = generatePrivateKey();
		const publicKey = privateKeyToAccount(privateKey).address;
		const setItem = tabA.storage.setItem.bind(tabA.storage);
		vi.spyOn(tabA.storage, "setItem").mockImplementation((key: string, value: string) => {
			if (key.startsWith("hyperliquid_agent_session_generation_")) throw new Error("QuotaExceededError");
			setItem(key, value);
		});

		const persisted = await tabA.run(() =>
			tabA.session.persistAgentForRegistration(
				captured.epoch,
				privateKey,
				publicKey,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(persisted.status).toBe("failed");
		expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).toBeNull();
		expect(readKey(tabA)).toBeNull();
	});
	it("does not bring tab A's key back after the shared storage is cleared and tab A's session storage is kept", async () => {
		await registerSessionScopedAgent(tabA);
		expect((await disconnect(tabB)).status).toBe("closed");

		window.localStorage.clear();
		expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).not.toBeNull();
		expect(readKey(tabA)).toBeNull();
		expect(readSnapshotKey(tabA)).toBeNull();
		expect(inspect(tabA)).toEqual({ status: "absent" });

		expect(await activate(tabB)).toBe(true);
		expect(readKey(tabA)).toBeNull();
	});

	it("rewrites a current session-scoped key without writing its generation again", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);
		const stored = tabA.run(() => tabA.agentStorage.readAgentFromStorage("Mainnet", OWNER));
		if (!stored) throw new Error("Expected the stored Agent");
		failGenerationWrites();

		const rewritten = tabA.run(() =>
			tabA.agentStorage.writeAgentToStorageAndVerify(
				"Mainnet",
				OWNER,
				stored.privateKey,
				stored.publicKey,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(rewritten.status).toBe("stored");
		expect(readKey(tabA)).toBe(tabAKey);
	});

	it("keeps the previous session-scoped record when a first generation cannot be created", async () => {
		const privateKey = generatePrivateKey();
		const publicKey = privateKeyToAccount(privateKey).address.toLowerCase();
		tabA.storage.setItem(AGENT_STORAGE_KEY, JSON.stringify({ privateKey, publicKey, source: "local-registration" }));
		expect(readKey(tabA)).toBe(publicKey);
		failGenerationWrites();

		const nextPrivateKey = generatePrivateKey();
		const written = tabA.run(() =>
			tabA.agentStorage.writeAgentToStorageAndVerify(
				"Mainnet",
				OWNER,
				nextPrivateKey,
				privateKeyToAccount(nextPrivateKey).address,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(written).toEqual({ status: "failed", reason: "write_failed" });
		expect(readKey(tabA)).toBe(publicKey);
	});

	it("keeps unmarked session-scoped keys readable when only this tab's first generation cannot be recorded", async () => {
		const privateKey = generatePrivateKey();
		const publicKey = privateKeyToAccount(privateKey).address.toLowerCase();
		tabA.storage.setItem(AGENT_STORAGE_KEY, JSON.stringify({ privateKey, publicKey, source: "local-registration" }));
		const otherPrivateKey = generatePrivateKey();
		const otherPublicKey = privateKeyToAccount(otherPrivateKey).address.toLowerCase();
		tabB.storage.setItem(
			AGENT_STORAGE_KEY,
			JSON.stringify({ privateKey: otherPrivateKey, publicKey: otherPublicKey, source: "local-registration" }),
		);
		const setItem = tabA.storage.setItem.bind(tabA.storage);
		vi.spyOn(tabA.storage, "setItem").mockImplementation((key: string, value: string) => {
			if (key === SESSION_GENERATION_KEY) throw new Error("QuotaExceededError");
			setItem(key, value);
		});

		const nextPrivateKey = generatePrivateKey();
		const written = tabA.run(() =>
			tabA.agentStorage.writeAgentToStorageAndVerify(
				"Mainnet",
				OWNER,
				nextPrivateKey,
				privateKeyToAccount(nextPrivateKey).address,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(written).toEqual({ status: "failed", reason: "write_failed" });
		expect(window.localStorage.getItem(SESSION_GENERATION_KEY)).toBeNull();
		expect(readKey(tabA)).toBe(publicKey);
		expect(inspect(tabA).status).not.toBe("absent");
		expect(readKey(tabB)).toBe(otherPublicKey);
	});

	it("puts this tab's generation back when the shared first generation cannot be recorded", async () => {
		const privateKey = generatePrivateKey();
		const publicKey = privateKeyToAccount(privateKey).address.toLowerCase();
		tabA.storage.setItem(AGENT_STORAGE_KEY, JSON.stringify({ privateKey, publicKey, source: "local-registration" }));
		const setLocal = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
			if (key === SESSION_GENERATION_KEY) throw new Error("QuotaExceededError");
			setLocal.call(this, key, value);
		});

		const nextPrivateKey = generatePrivateKey();
		const written = tabA.run(() =>
			tabA.agentStorage.writeAgentToStorageAndVerify(
				"Mainnet",
				OWNER,
				nextPrivateKey,
				privateKeyToAccount(nextPrivateKey).address,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(written).toEqual({ status: "failed", reason: "write_failed" });
		expect(tabA.storage.getItem(SESSION_GENERATION_KEY)).toBeNull();
		expect(readKey(tabA)).toBe(publicKey);
	});

	it("puts this tab's earlier generation back when the shared first generation cannot be recorded", async () => {
		tabA.storage.setItem(SESSION_GENERATION_KEY, "earlier-generation");
		const setLocal = Storage.prototype.setItem;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
			if (key === SESSION_GENERATION_KEY) throw new Error("QuotaExceededError");
			setLocal.call(this, key, value);
		});

		const nextPrivateKey = generatePrivateKey();
		const written = tabA.run(() =>
			tabA.agentStorage.writeAgentToStorageAndVerify(
				"Mainnet",
				OWNER,
				nextPrivateKey,
				privateKeyToAccount(nextPrivateKey).address,
				{ source: "local-registration" },
				{ scope: "session" },
			),
		);

		expect(written).toEqual({ status: "failed", reason: "write_failed" });
		expect(tabA.storage.getItem(SESSION_GENERATION_KEY)).toBe("earlier-generation");
		expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).toBeNull();
	});

	it.each([
		["a removal tombstone", "null"],
		["an unreadable record", "{"],
	])(
		"keeps %s over an older Stay Connected key when the new session-scoped record cannot be written",
		async (_case, blocker) => {
			const persistentPrivateKey = generatePrivateKey();
			window.localStorage.setItem(
				AGENT_STORAGE_KEY,
				JSON.stringify({
					privateKey: persistentPrivateKey,
					publicKey: privateKeyToAccount(persistentPrivateKey).address.toLowerCase(),
					source: "local-registration",
				}),
			);
			window.localStorage.setItem(SESSION_GENERATION_KEY, "current-generation");
			tabA.storage.setItem(SESSION_GENERATION_KEY, "earlier-generation");
			tabA.storage.setItem(AGENT_STORAGE_KEY, blocker);
			expect(readKey(tabA)).toBeNull();
			const setItem = tabA.storage.setItem.bind(tabA.storage);
			vi.spyOn(tabA.storage, "setItem").mockImplementation((key: string, value: string) => {
				if (key === AGENT_STORAGE_KEY) throw new Error("QuotaExceededError");
				setItem(key, value);
			});

			const nextPrivateKey = generatePrivateKey();
			const written = tabA.run(() =>
				tabA.agentStorage.writeAgentToStorageAndVerify(
					"Mainnet",
					OWNER,
					nextPrivateKey,
					privateKeyToAccount(nextPrivateKey).address,
					{ source: "local-registration" },
					{ scope: "session" },
				),
			);

			expect(written).toEqual({ status: "failed", reason: "write_failed" });
			expect(tabA.storage.getItem(AGENT_STORAGE_KEY)).toBe(blocker);
			const reloaded = await openTab(tabA.storage);
			expect(readKey(reloaded)).toBeNull();
			expect(readSnapshotKey(reloaded)).toBeNull();
		},
	);

	it.each([
		["a session-scoped key", "session"],
		["a Stay Connected key", "local"],
	] as const)("keeps the disconnecting tab's %s when the other tabs' keys cannot be retired", async (_case, scope) => {
		const key = await registerAgent(tabB, scope);
		failGenerationWrites();

		expect(await disconnect(tabB)).toEqual({ status: "failed", reason: "write_failed" });
		expect(readKey(tabB)).toBe(key);
		expect(readSnapshotKey(tabB)).toBe(key);
	});
	it("evicts the disconnecting tab's cached signer although its key is already retired when it is removed", async () => {
		await registerSessionScopedAgent(tabB);
		const stored = tabB.run(() => tabB.agentStorage.readAgentFromStorage("Mainnet", OWNER));
		if (!stored) throw new Error("Expected the stored Agent");
		tabB.signers.getCachedAgentSigner(stored.privateKey);
		expect(tabB.signers.signerCache.has(stored.privateKey)).toBe(true);

		expect((await disconnect(tabB)).status).toBe("closed");
		expect(tabB.signers.signerCache.has(stored.privateKey)).toBe(false);
	});
});

describe("an approved key while another tab registers a new one", () => {
	let tabA: Tab;
	let tabB: Tab;

	beforeEach(async () => {
		window.localStorage.clear();
		vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => activeStorage);
		installExclusiveLockManager();
		tabA = await openTab();
		tabB = await openTab();
	}, 60_000);

	afterEach(() => {
		tabA.run(() => tabA.activeOwner.clearActiveAgentOwner());
		vi.restoreAllMocks();
		window.localStorage.clear();
		Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
	});

	it("keeps tab A's key usable until tab B's approval is submitted", async () => {
		const tabAKey = (await registerSessionScopedAgent(tabA)) as `0x${string}`;
		const pending = await prepareApproval(tabB);

		expect(readKey(tabA)).toBe(tabAKey);
		expect(readSnapshotKey(tabA)).toBe(tabAKey);
		const lease = captureLease(tabA, tabAKey);
		if (!lease) throw new Error("Expected tab A's lease");
		const order = await tabA.run(() =>
			tabA.session.startAgentRegistrationExecution(
				lease,
				() => true,
				async () => "sent",
			),
		);
		expect(order.status).toBe("started");

		expect((await submitApproval(tabB, pending.publicKey)).status).toBe("started");
		expect(readKey(tabA)).toBeNull();
		expect(readSnapshotKey(tabA)).toBeNull();
		expect(captureLease(tabB, pending.publicKey)).not.toBeNull();
	});

	it("drops tab A's waiting request once tab B's approval is submitted, before tab A hears about it", async () => {
		const tabAKey = (await registerSessionScopedAgent(tabA)) as `0x${string}`;
		const pending = await prepareApproval(tabB);
		const agentLease = captureLease(tabA, tabAKey);
		const ownerLease = captureLease(tabA);
		if (!agentLease || !ownerLease) throw new Error("Expected tab A's leases");
		await submitApproval(tabB, pending.publicKey);

		const execute = vi.fn(async () => "sent");
		expect(await tabA.run(() => tabA.session.startAgentRegistrationExecution(agentLease, () => true, execute))).toEqual(
			{ status: "invalidated" },
		);
		expect(execute).not.toHaveBeenCalled();
		expect(
			(await tabA.run(() => tabA.session.startAgentRegistrationExecution(ownerLease, () => true, execute))).status,
		).toBe("started");
	});

	it("never exposes tab B's pending key to tab A, nor lets tab A commit over it", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);
		const pending = await prepareApproval(tabB);

		expect(captureLease(tabA, pending.publicKey)).toBeNull();
		expect(await tabA.run(() => tabA.session.captureAgentRegistrationEpoch("Mainnet", OWNER))).toEqual({
			status: "failed",
			reason: "registration_in_progress",
		});
		expect(readKey(tabA)).toBe(tabAKey);
	});

	it("keeps tab A's key after tab B's prompt is rejected, and a late approval of it is never sent", async () => {
		const tabAKey = await registerSessionScopedAgent(tabA);
		const pending = await prepareApproval(tabB);
		const lateLease = captureLease(tabB, pending.publicKey);
		if (!lateLease) throw new Error("Expected the pending key's lease");

		expect(
			await tabB.run(() =>
				tabB.session.cancelAgentRegistrationEpochAndRemove(pending.epoch, pending.publicKey, {
					preserveIfSubmissionStarted: true,
					reopen: true,
				}),
			),
		).toEqual({ status: "cancelled" });

		expect(readKey(tabA)).toBe(tabAKey);
		expect(readSnapshotKey(tabA)).toBe(tabAKey);
		const execute = vi.fn(async () => undefined);
		expect(await tabB.run(() => tabB.session.startAgentRegistrationSubmission(lateLease, () => true, execute))).toEqual(
			{ status: "invalidated" },
		);
		expect(execute).not.toHaveBeenCalled();
	});

	it("still retires tab A's key when tab B disconnects while its prompt is open", async () => {
		await registerSessionScopedAgent(tabA);
		await prepareApproval(tabB);
		expect((await disconnect(tabB)).status).toBe("closed");
		expect(await activate(tabB)).toBe(true);
		expect(readKey(tabA)).toBeNull();
	});

	it("drops tab A's request captured before tab B started registering, and starts one captured afterwards", async () => {
		const tabAKey = (await registerSessionScopedAgent(tabA)) as `0x${string}`;
		const earlierLeases = [captureLease(tabA, tabAKey), captureLease(tabA)];
		await prepareApproval(tabB);
		const execute = vi.fn(async () => "sent");
		async function start(lease: ReturnType<typeof captureLease>) {
			if (!lease) throw new Error("Expected tab A's lease");
			return tabA.run(() => tabA.session.startAgentRegistrationExecution(lease, () => true, execute));
		}

		for (const lease of earlierLeases) expect(await start(lease)).toEqual({ status: "invalidated" });
		expect(execute).not.toHaveBeenCalled();
		for (const lease of [captureLease(tabA, tabAKey), captureLease(tabA)]) {
			expect((await start(lease)).status).toBe("started");
		}
		expect(execute).toHaveBeenCalledTimes(2);
	});
});

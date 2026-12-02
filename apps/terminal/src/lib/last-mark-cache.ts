import { STORAGE_KEYS } from "@/config/app";
import { LAST_MARK_TTL_MS } from "@/config/time";

/**
 * Mainnet and testnet share this origin but not their markets (`@N` is a different pair on each),
 * so every entry is keyed by network and coin. The unkeyed v1 store cannot tell its network and is
 * removed rather than migrated; its entries expire within an hour anyway.
 */
type LastMarkNetwork = "Mainnet" | "Testnet";

export interface LastMarkEntry {
	markPx: string;
	oraclePx?: string;
	savedAt: number;
}

type Store = Record<string, LastMarkEntry>;

const WRITE_INTERVAL_MS = 5_000;
let cachedStorage: Storage | null = null;
let cachedStore: Store | null = null;
let cachedRaw: string | null = null;
let earliestExpiry = Infinity;
let dirty = false;
const pending = new Map<string, LastMarkEntry>();
let timer: ReturnType<typeof setTimeout> | undefined;
let listeningWindow: Window | null = null;

function handleStorageChange(event: StorageEvent) {
	if (event.storageArea && event.storageArea !== cachedStorage) return;
	if (event.key !== null && event.key !== STORAGE_KEYS.LAST_MARK) return;
	cachedStore = null;
	if (event.key === null || event.newValue === null) {
		pending.clear();
		dirty = false;
	}
}

function isLastMarkEntry(value: unknown): value is LastMarkEntry {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const entry = value as Partial<LastMarkEntry>;
	return (
		typeof entry.markPx === "string" &&
		(entry.oraclePx === undefined || typeof entry.oraclePx === "string") &&
		typeof entry.savedAt === "number" &&
		Number.isFinite(entry.savedAt)
	);
}

function isStore(value: unknown): value is Store {
	return (
		!!value &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		Object.values(value as Record<string, unknown>).every(isLastMarkEntry)
	);
}

function scheduleFlush() {
	if (timer === undefined) timer = setTimeout(flush, WRITE_INTERVAL_MS);
}

function prune(store: Store, now: number) {
	if (now <= earliestExpiry) return;
	earliestExpiry = Infinity;
	for (const [key, entry] of Object.entries(store)) {
		const expiresAt = entry.savedAt + LAST_MARK_TTL_MS;
		if (now > expiresAt) {
			delete store[key];
			pending.delete(key);
			dirty = true;
		} else {
			earliestExpiry = Math.min(earliestExpiry, expiresAt);
		}
	}
}

function readSnapshot(storage: Storage) {
	const raw = storage.getItem(STORAGE_KEYS.LAST_MARK);
	if (cachedStore && raw === cachedRaw) return cachedStore;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw ?? "{}");
	} catch {}
	const store = isStore(parsed) ? parsed : {};
	dirty = store !== parsed;
	for (const [key, entry] of pending) {
		if (store[key] && store[key].savedAt > entry.savedAt) pending.delete(key);
		else store[key] = entry;
	}
	earliestExpiry = -Infinity;
	cachedRaw = raw;
	cachedStore = store;
	return store;
}

function flush() {
	clearTimeout(timer);
	timer = undefined;
	if ((!dirty && !pending.size) || !cachedStorage) return;
	try {
		const store = readSnapshot(cachedStorage);
		prune(store, Date.now());
		if (!dirty && !pending.size) return;
		const raw = JSON.stringify(store);
		cachedStorage.setItem(STORAGE_KEYS.LAST_MARK, raw);
		cachedRaw = raw;
		pending.clear();
		dirty = false;
	} catch {}
}

function flushWhenHidden() {
	if (document.visibilityState === "hidden") flush();
}

function loadStore(): Store | null {
	if (typeof window === "undefined") return null;
	try {
		const storage = window.localStorage;
		if (listeningWindow !== window) {
			listeningWindow?.removeEventListener("storage", handleStorageChange);
			listeningWindow?.removeEventListener("pagehide", flush);
			listeningWindow?.document?.removeEventListener("visibilitychange", flushWhenHidden);
			window.addEventListener("storage", handleStorageChange);
			window.addEventListener("pagehide", flush);
			window.document?.addEventListener("visibilitychange", flushWhenHidden);
			listeningWindow = window;
		}
		if (cachedStorage !== storage) {
			clearTimeout(timer);
			timer = undefined;
			pending.clear();
			dirty = false;
			cachedStorage = storage;
			cachedStore = null;
			try {
				storage.removeItem(STORAGE_KEYS.LEGACY_LAST_MARK);
			} catch {}
		}
		const store = cachedStore ?? readSnapshot(storage);
		prune(store, Date.now());
		if (dirty || pending.size) scheduleFlush();
		return store;
	} catch {
		return null;
	}
}

export function loadLastMark(network: LastMarkNetwork, coin: string): LastMarkEntry | null {
	return loadStore()?.[`${network}:${coin}`] ?? null;
}

export function saveLastMark(network: LastMarkNetwork, coin: string, markPx: string, oraclePx?: string) {
	const store = loadStore();
	if (!store) return;
	const key = `${network}:${coin}`;
	const current = store[key];
	if (current?.markPx === markPx && current.oraclePx === oraclePx) return;
	const entry = { markPx, oraclePx, savedAt: Date.now() };
	store[key] = entry;
	earliestExpiry = Math.min(earliestExpiry, entry.savedAt + LAST_MARK_TTL_MS);
	pending.set(key, entry);
	scheduleFlush();
}

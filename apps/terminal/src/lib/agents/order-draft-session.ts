import { STORAGE_KEYS } from "@/config/app";

/**
 * The order link a tab is working on, kept in `sessionStorage` so it never leaves the tab and survives a sign-in,
 * a network switch or a reload before the form is filled. `/agents/order` writes the raw fragment (`opened`) before
 * its first render and marks it `accepted` once the link, network and market checks pass; the trade page removes
 * the record as soon as it fills the form, or when the draft is refused, ignored or ended. From then on the hint and
 * the forced review live only in memory, so a reload drops them together with the form. There is no timer, but a
 * record is never kept more than `STORED_DRAFT_RETENTION_MS` past the draft's expiry (past its opening while not yet
 * accepted). Each opening gets its own `instance`, which every later update and removal names. This module stays free
 * of the link decoder so the trade page's startup path only pays for `hasStoredOrderDraft`.
 */
export interface StoredOrderDraft {
	version: 1;
	fragment: string;
	/** This opening of the link; settlements and removals of an earlier opening leave it alone. */
	instance: string;
	/**
	 * When the link was opened in this tab (ms). The link's lifetime is judged at this moment only: the confirmation
	 * page and the trade page both decode the fragment at this time, however long they waited or reloaded since.
	 */
	openedAt: number;
	/** When `/agents/order` accepted it (ms): only a record carrying it is filled into the form. */
	acceptedAt?: number;
	/** The draft's expiry (ms), written on acceptance. */
	expiresAt?: number;
	/** Something since the link was opened rules out the automatic review for this opening, for good. */
	autoOpenBlocked?: true;
	/**
	 * The page met another account than the one the link names: until that account is connected the draft is not
	 * filled, signed out included, and the record is kept for the sign-in.
	 */
	awaitingAccount?: true;
}

export const STORED_DRAFT_RETENTION_MS = 12 * 60 * 60 * 1000;
/**
 * The query an order link carries when the user switched networks across origins, whose session storage this tab
 * cannot carry: it only rules the automatic review out for the new opening. Order values never come from the query.
 */
export const MANUAL_REVIEW_QUERY = "review=manual";
const MAX_FRAGMENT_LENGTH = 4096;
const INSTANCE_PATTERN = /^[0-9a-f]{32}$/;
const listeners = new Set<() => void>();
const blockedInstances = new Set<string>();
const awaitingInstances = new Set<string>();
let blockVersion = 0;
let openFailed = false;
let opening = 0;
let watch: AutoOpenWatch | null = null;

function notify(): void {
	for (const listener of listeners) listener();
}

/** Same-tab changes to the record, for `useSyncExternalStore` (session storage raises no event in its own tab). */
export function subscribeStoredOrderDraft(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The raw stored text: a stable snapshot that changes only when the record does. */
export function getStoredOrderDraftRaw(): string | null {
	if (openFailed) return null;
	try {
		return getSessionStorage()?.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT) ?? null;
	} catch {
		return null;
	}
}

function getSessionStorage(): Storage | null {
	if (typeof window === "undefined") return null;
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

function isTimestamp(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function createDraftInstance(): string {
	const bytes = new Uint8Array(16);
	globalThis.crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function parseStoredOrderDraft(raw: string | null): StoredOrderDraft | null {
	if (raw === null) return null;
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== "object" || value === null) return null;
	const record = value as Record<string, unknown>;
	if (record.version !== 1) return null;
	if (typeof record.fragment !== "string" || record.fragment.length > MAX_FRAGMENT_LENGTH) return null;
	if (typeof record.instance !== "string" || !INSTANCE_PATTERN.test(record.instance)) return null;
	if (!isTimestamp(record.openedAt)) return null;
	if (record.acceptedAt !== undefined && !isTimestamp(record.acceptedAt)) return null;
	if (record.expiresAt !== undefined && !isTimestamp(record.expiresAt)) return null;
	if (record.autoOpenBlocked !== undefined && record.autoOpenBlocked !== true) return null;
	if (record.awaitingAccount !== undefined && record.awaitingAccount !== true) return null;
	return {
		version: 1,
		fragment: record.fragment,
		instance: record.instance,
		openedAt: record.openedAt,
		...(record.acceptedAt === undefined ? null : { acceptedAt: record.acceptedAt }),
		...(record.expiresAt === undefined ? null : { expiresAt: record.expiresAt }),
		...(record.autoOpenBlocked ? { autoOpenBlocked: true as const } : null),
		...(record.awaitingAccount ? { awaitingAccount: true as const } : null),
	};
}

/** Whether the record is past its retention: its expiry (or, before acceptance, its opening) plus 12 hours. */
export function isStoredOrderDraftPastRetention(record: StoredOrderDraft, now: number): boolean {
	return now > (record.expiresAt ?? record.openedAt) + STORED_DRAFT_RETENTION_MS;
}

/** The one check the trade page runs at startup: is there anything for this tab at all. */
export function hasStoredOrderDraft(): boolean {
	return getStoredOrderDraftRaw() !== null;
}

/**
 * Reads the record; one that fails the structure check is removed and reads as none. A record past its retention is
 * returned as it is: only the draft host removes it, together with the notice that says why.
 */
export function readStoredOrderDraft(): StoredOrderDraft | null {
	if (openFailed) return null;
	const storage = getSessionStorage();
	if (!storage) return null;
	try {
		const raw = storage.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT);
		const record = parseStoredOrderDraft(raw);
		if (raw !== null && !record) {
			storage.removeItem(STORAGE_KEYS.AGENT_ORDER_DRAFT);
			notify();
			return null;
		}
		return record;
	} catch {
		return null;
	}
}

/** Writes the record and reads it back; `false` when storage is missing, refuses the write or holds something else. */
export function writeStoredOrderDraft(record: StoredOrderDraft): boolean {
	let written = false;
	try {
		const storage = getSessionStorage();
		if (storage) {
			const raw = JSON.stringify(record);
			storage.setItem(STORAGE_KEYS.AGENT_ORDER_DRAFT, raw);
			written = storage.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT) === raw;
		}
	} catch {
		written = false;
	}
	notify();
	return written;
}

/** Removes the record; given an instance, only when the stored record is that opening. */
export function removeStoredOrderDraft(instance?: string): void {
	try {
		const storage = getSessionStorage();
		if (!storage) return;
		if (instance !== undefined) {
			const current = parseStoredOrderDraft(storage.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT));
			if (current && current.instance !== instance) return;
		}
		storage.removeItem(STORAGE_KEYS.AGENT_ORDER_DRAFT);
	} catch {
		// Storage that cannot be written holds nothing to remove.
	}
	notify();
}

/** Counts the links opened in this page, stored or not: the confirmation page starts over for each one. */
export function getOrderLinkOpening(): number {
	return opening;
}

/** Whether the last opened link could not be kept: until a later one is, the tab reads as holding no link at all. */
export function didOrderLinkOpenFail(): boolean {
	return openFailed;
}

/**
 * Records an opened link's raw fragment (without `#`) as a new opening, replacing whatever the tab held before: the
 * old record is removed, the new one written and read back. When any step fails (no session storage included) this
 * returns `false` and, until a later opening is stored, every read treats the tab as holding no link, so an earlier
 * record that could not be removed is never taken for this link. The earlier opening's watch stops first, whatever
 * happens to this one. A fragment longer than the record allows is kept
 * cut to that length: still far beyond the link limit, so it decodes as too long.
 */
export function storeOpenedOrderLink(
	fragment: string,
	now = Date.now(),
	options: { autoOpenBlocked?: boolean } = {},
): boolean {
	const record: StoredOrderDraft = {
		version: 1,
		fragment: fragment.slice(0, MAX_FRAGMENT_LENGTH),
		instance: createDraftInstance(),
		openedAt: now,
		...(options.autoOpenBlocked ? { autoOpenBlocked: true as const } : null),
	};
	opening += 1;
	watch?.stop();
	openFailed = !replaceStoredOrderDraft(record);
	if (openFailed) {
		notify();
		return false;
	}
	if (record.autoOpenBlocked) blockedInstances.add(record.instance);
	else startAutoOpenWatch(record.instance);
	notify();
	return true;
}

function replaceStoredOrderDraft(record: StoredOrderDraft): boolean {
	const storage = getSessionStorage();
	if (!storage) return false;
	try {
		storage.removeItem(STORAGE_KEYS.AGENT_ORDER_DRAFT);
		if (storage.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT) !== null) return false;
		const raw = JSON.stringify(record);
		storage.setItem(STORAGE_KEYS.AGENT_ORDER_DRAFT, raw);
		return storage.getItem(STORAGE_KEYS.AGENT_ORDER_DRAFT) === raw;
	} catch {
		return false;
	}
}

/** Updates this opening's record; `false` when it is not the stored opening or the write did not hold. */
export function updateStoredOrderDraft(
	instance: string,
	patch: Partial<Pick<StoredOrderDraft, "acceptedAt" | "expiresAt" | "autoOpenBlocked" | "awaitingAccount">>,
): boolean {
	const current = readStoredOrderDraft();
	if (!current || current.instance !== instance) return false;
	return writeStoredOrderDraft({ ...current, ...patch });
}

/** Whether the automatic review is ruled out for this opening, in this page's memory or in its stored record. */
export function isAutoOpenBlocked(instance: string): boolean {
	if (blockedInstances.has(instance)) return true;
	const record = readStoredOrderDraft();
	return record?.instance === instance && record.autoOpenBlocked === true;
}

/** Changes whenever an opening's automatic review is ruled out, for `useSyncExternalStore`. */
export function getAutoOpenBlockVersion(): number {
	return blockVersion;
}

/**
 * Rules out the automatic review for this opening for good: at once in this page's memory, and in its stored record
 * so that it survives a reload or a same-origin network switch. Returns whether the stored record now carries it.
 */
export function blockStoredAutoOpen(instance: string): boolean {
	if (!blockedInstances.has(instance)) {
		blockedInstances.add(instance);
		blockVersion += 1;
	}
	stopAutoOpenWatch(instance);
	const current = readStoredOrderDraft();
	let stored = false;
	if (current?.instance === instance) {
		stored = current.autoOpenBlocked === true || writeStoredOrderDraft({ ...current, autoOpenBlocked: true });
	}
	notify();
	return stored;
}

/**
 * Remembers that this opening met another account than the one its link names: in this page's memory at once, and in
 * its stored record so that a reload or a sign-in redirect keeps waiting for that account.
 */
export function markAwaitingDraftAccount(record: StoredOrderDraft): void {
	awaitingInstances.add(record.instance);
	if (!record.awaitingAccount) updateStoredOrderDraft(record.instance, { awaitingAccount: true });
}

/** Whether this opening waits for the account its link names (see `markAwaitingDraftAccount`). */
export function isAwaitingDraftAccount(record: StoredOrderDraft): boolean {
	return record.awaitingAccount === true || awaitingInstances.has(record.instance);
}

/** Whether any dialog is open on the page (a wallet, terms, deposit or settings window). */
export function hasOpenDialog(): boolean {
	if (typeof document === "undefined") return false;
	return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

interface AutoOpenWatch {
	instance: string;
	/** The form right after the fill; `null` until the draft is filled. */
	fillSignature: string | null;
	/** The draft host is writing the fill: form changes now are not the user's. */
	filling: boolean;
	stop(): void;
}

/**
 * Watches an opening whose automatic review is still possible, from the moment the link is stored (or, after a
 * reload, from the trade page's mount) until the review is decided: the page being hidden or any dialog appearing
 * rules it out for good. The trade page adds the order-form watch (`watchOrderFormForAutoOpen`).
 */
export function startAutoOpenWatch(instance: string): void {
	if (typeof document === "undefined" || watch?.instance === instance || isAutoOpenBlocked(instance)) return;
	watch?.stop();
	function check() {
		if (document.visibilityState !== "visible" || hasOpenDialog()) blockStoredAutoOpen(instance);
	}
	document.addEventListener("visibilitychange", check);
	const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(check);
	observer?.observe(document.documentElement, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["role"],
	});
	const current: AutoOpenWatch = {
		instance,
		fillSignature: null,
		filling: false,
		stop: () => {
			document.removeEventListener("visibilitychange", check);
			observer?.disconnect();
			if (watch === current) watch = null;
		},
	};
	watch = current;
	check();
}

/** Ends the watch of an opening without ruling anything out (the review was decided, or the draft ended). */
export function stopAutoOpenWatch(instance: string): void {
	if (watch?.instance === instance) watch.stop();
}

/** The review was decided for this opening: no automatic review is considered again, and the watch ends. */
export function finishAutoOpen(instance: string): void {
	if (!blockedInstances.has(instance)) {
		blockedInstances.add(instance);
		blockVersion += 1;
	}
	stopAutoOpenWatch(instance);
	notify();
}

export function getAutoOpenWatch(): Readonly<Omit<AutoOpenWatch, "stop">> | null {
	return watch;
}

/** The draft host starts writing the fill into the form. */
export function beginAutoOpenFill(instance: string): void {
	if (watch?.instance === instance) watch.filling = true;
}

/** The draft host filled the form: from now on any form that differs from `signature` rules the review out. */
export function noteAutoOpenFilled(instance: string, signature: string): void {
	if (watch?.instance !== instance) return;
	watch.filling = false;
	watch.fillSignature = signature;
}

/** Forgets this page's openings, rulings and watch: for tests that share the module. */
export function resetOrderDraftSessionForTests(): void {
	watch?.stop();
	watch = null;
	openFailed = false;
	opening = 0;
	blockedInstances.clear();
	awaitingInstances.clear();
	blockVersion = 0;
}

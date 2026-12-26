import { STORAGE_KEYS } from "@/config/app";
import { updateClaimJournal } from "./draft-claim-journal";

/**
 * Same-browser record of AI draft IDs, so a link opened in two tabs (or a duplicated tab, which copies
 * `sessionStorage`) is submitted at most once from this browser. A submission claims the ID right before the
 * SDK call, inside a Web Lock and an IndexedDB transaction; the claim belongs to that
 * submission's token and only that token settles it: `submitted` once the order was handed off, released only
 * when it definitely was not. An unsettled claim (a page that closed or crashed mid-submission) keeps blocking:
 * its outcome is unknown. Records live until the draft's expiry plus `CLAIM_RETENTION_MS`, longer than a draft
 * can be claimed (`CLAIM_WINDOW_MS` after its expiry), so removing an old record never frees a claimable ID.
 * `orderStatus` covers other browsers and devices. A submission checks that its claim still stands (`isHeld`) after
 * its exchange check and at the exchange call; once browser data is cleared after that last check, this browser's
 * guarantee ends there and only `orderStatus` remains.
 */
export const CLAIM_WINDOW_MS = 12 * 60 * 60 * 1000;
export const CLAIM_RETENTION_MS = 24 * 60 * 60 * 1000;
const LOCK_NAME = "sairn-agent-draft-claims-v1";
const LOCK_TIMEOUT_MS = 5000;
/** Keys this page claimed and has not settled yet: its own claim is not another tab's. */
const heldHere = new Set<string>();

type ClaimState = "pending" | "submitted";

interface DraftClaimRecord {
	token: string;
	state: ClaimState;
	/** The draft's expiry (ms); the record is kept until this plus `CLAIM_RETENTION_MS`. */
	expiresAt: number;
}

/**
 * `unsupported`: this browser cannot keep claims at all (no Web Locks, no storage, a claim record it cannot read, or a
 * write it refuses); `unavailable`: the claim could not be made this time (the lock was not granted in time, or the
 * write did not read back).
 */
export type DraftClaimFailure = "taken" | "too-old" | "unavailable" | "unsupported";

export interface DraftIdClaim {
	/**
	 * Records the submission's outcome; `handedOff: false` releases the ID, anything else keeps it blocked. A handed-off
	 * ID whose record went missing (browser data cleared mid-submission) is recorded `submitted` again, unless another
	 * claim took its place.
	 */
	settle(handedOff: boolean): Promise<void>;
	/**
	 * Whether this claim's record still stands, read synchronously without the lock: present, `pending` and holding
	 * this claim's token. A removed, replaced or unreadable record, or no storage, is `false`, and so is a settled claim.
	 */
	isHeld(): boolean;
}

export type DraftClaimResult = { ok: true; claim: DraftIdClaim } | { ok: false; reason: DraftClaimFailure };

export interface DraftClaimEnvironment {
	now: () => number;
	locks: () => LockManager | null;
	storage: () => Storage | null;
	createToken: () => string;
}

function defaultLocks(): LockManager | null {
	if (typeof navigator === "undefined") return null;
	try {
		const locks = navigator.locks;
		return locks && typeof locks.request === "function" ? locks : null;
	} catch {
		return null;
	}
}

function defaultStorage(): Storage | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function defaultToken(): string {
	const bytes = new Uint8Array(16);
	globalThis.crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const DEFAULT_ENVIRONMENT: DraftClaimEnvironment = {
	now: () => Date.now(),
	locks: defaultLocks,
	storage: defaultStorage,
	createToken: defaultToken,
};

/** Without the network: the same ID on the other network is blocked as well, which only an altered link can meet. */
function claimKey(account: string, id: string): string {
	return `${account.toLowerCase()}:${id.toLowerCase()}`;
}

function isRecord(value: unknown): value is DraftClaimRecord {
	if (typeof value !== "object" || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.token === "string" &&
		(record.state === "pending" || record.state === "submitted") &&
		typeof record.expiresAt === "number" &&
		Number.isFinite(record.expiresAt)
	);
}

function isKept(record: DraftClaimRecord, now: number): boolean {
	return now <= record.expiresAt + CLAIM_RETENTION_MS;
}

interface ParsedRecords {
	records: Record<string, DraftClaimRecord>;
	/** Records past their retention were left out. */
	pruned: boolean;
}

/** The kept records; `null` when the stored value cannot be read, which callers treat as unavailable. */
function parseRecords(raw: unknown, now: number): ParsedRecords | null {
	if (raw === null || raw === undefined) return { records: {}, pruned: false };
	if (typeof raw !== "string") return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
	const records: Record<string, DraftClaimRecord> = {};
	let pruned = false;
	for (const [key, value] of Object.entries(parsed)) {
		if (!isRecord(value)) return null;
		if (isKept(value, now)) records[key] = value;
		else pruned = true;
	}
	return { records, pruned };
}

function readParsed(storage: Storage, now: number): ParsedRecords | null {
	try {
		return parseRecords(storage.getItem(STORAGE_KEYS.AGENT_DRAFT_CLAIMS), now);
	} catch {
		return null;
	}
}

function readRecords(storage: Storage, now: number): Record<string, DraftClaimRecord> | null {
	return readParsed(storage, now)?.records ?? null;
}

/**
 * Whether this browser can claim draft IDs at all: Web Locks, storage and a claim record it can read. A record it
 * cannot read is never reset here, since it may hold the claim of a submission whose outcome is unknown.
 */
export function canClaimDraftIds(env: DraftClaimEnvironment = DEFAULT_ENVIRONMENT): boolean {
	const storage = env.storage();
	return hasJournal() && env.locks() !== null && storage !== null && readParsed(storage, env.now()) !== null;
}

type ClaimLockResult<T> = { granted: true; value: T } | { granted: false; refused: boolean };

/** The browser refuses locks to this page (its settings or an embedding policy); asking again gives the same answer. */
function isLockRefusal(error: unknown): boolean {
	return error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotSupportedError");
}

type ClaimRecords = Record<string, DraftClaimRecord>;

function hasJournal(): boolean {
	try {
		return typeof indexedDB !== "undefined" && typeof indexedDB.open === "function";
	} catch {
		return false;
	}
}

function serialize(records: ClaimRecords): string | null {
	return Object.keys(records).length ? JSON.stringify(records) : null;
}

async function withClaimLock<T>(
	env: DraftClaimEnvironment,
	task: (copies: ClaimRecords[], now: number) => T,
): Promise<ClaimLockResult<T>> {
	const locks = env.locks();
	const storage = env.storage();
	if (!locks || !storage || !hasJournal()) return { granted: false, refused: true };
	try {
		const signal = AbortSignal.timeout(LOCK_TIMEOUT_MS);
		const value = await locks.request(LOCK_NAME, { mode: "exclusive", signal }, () =>
			updateClaimJournal(signal, (raw) => {
				const now = env.now();
				const previous = storage.getItem(STORAGE_KEYS.AGENT_DRAFT_CLAIMS);
				const local = parseRecords(previous, now);
				const journal = parseRecords(raw, now);
				if (!local || !journal) throw new Error("Unreadable draft claims");
				// Never replace a record for another token. A stale snapshot must not erase the journal.
				const result = task([local.records, journal.records], now);
				const next = serialize(local.records);
				if (previous !== next) {
					if (next === null) storage.removeItem(STORAGE_KEYS.AGENT_DRAFT_CLAIMS);
					else storage.setItem(STORAGE_KEYS.AGENT_DRAFT_CLAIMS, next);
					if (storage.getItem(STORAGE_KEYS.AGENT_DRAFT_CLAIMS) !== next)
						throw new DOMException("Draft claim not saved", "AbortError");
				}
				return { next: serialize(journal.records), value: result };
			}),
		);
		return { granted: true, value };
	} catch (error) {
		return { granted: false, refused: isLockRefusal(error) };
	}
}

/**
 * What this browser knows about a draft ID: `pending` while a submission holds it (or ended without settling),
 * `submitted` once one was handed off, `none` otherwise; `unavailable` when the record cannot be read.
 * This synchronous view is advisory. Only the locked transaction can grant a claim.
 */
export function readDraftClaimState(
	account: string,
	id: string,
	env: DraftClaimEnvironment = DEFAULT_ENVIRONMENT,
): ClaimState | "none" | "unavailable" {
	const storage = env.storage();
	if (!storage) return "unavailable";
	const parsed = readParsed(storage, env.now());
	if (!parsed) return "unavailable";
	if (parsed.pruned) void pruneDraftClaims(env);
	return parsed.records[claimKey(account, id)]?.state ?? "none";
}

/** Removes records past their retention, under the lock. */
export async function pruneDraftClaims(env: DraftClaimEnvironment = DEFAULT_ENVIRONMENT): Promise<void> {
	await withClaimLock(env, () => undefined);
}

/**
 * Claims the draft ID for one submission. Fails when any record of it exists (another tab, an earlier
 * submission of this page, or one whose outcome is unknown), when the draft expired more than
 * `CLAIM_WINDOW_MS` ago, when this browser cannot keep claims (`unsupported`: as `canClaimDraftIds`, or it refuses the lock), and when
 * the lock is not granted in time or the write does not read back (`unavailable`).
 */
export async function claimDraftId(
	account: string,
	id: string,
	expiresAt: number,
	env: DraftClaimEnvironment = DEFAULT_ENVIRONMENT,
): Promise<DraftClaimResult> {
	if (env.now() > expiresAt + CLAIM_WINDOW_MS) return { ok: false, reason: "too-old" };
	if (!env.locks() || !env.storage()) return { ok: false, reason: "unsupported" };
	const key = claimKey(account, id);
	const token = env.createToken();
	const outcome = await withClaimLock(env, (copies, now): DraftClaimFailure | "claimed" => {
		if (now > expiresAt + CLAIM_WINDOW_MS) return "too-old";
		if (copies.some((records) => records[key])) return "taken";
		for (const records of copies) records[key] = { token, state: "pending", expiresAt };
		return "claimed";
	});
	if (!outcome.granted) return { ok: false, reason: outcome.refused ? "unsupported" : "unavailable" };
	if (outcome.value !== "claimed") return { ok: false, reason: outcome.value };
	let settled = false;
	heldHere.add(key);
	return {
		ok: true,
		claim: {
			async settle(handedOff) {
				if (settled) return;
				settled = true;
				heldHere.delete(key);
				await withClaimLock(env, (copies) => {
					for (const records of copies) {
						const current = records[key];
						if (current && (current.token !== token || current.state !== "pending")) continue;
						if (handedOff) records[key] = { token, state: "submitted", expiresAt };
						else delete records[key];
					}
				});
			},
			isHeld() {
				if (settled) return false;
				const storage = env.storage();
				if (!storage) return false;
				const current = readRecords(storage, env.now())?.[key];
				return current?.token === token && current.state === "pending";
			},
		},
	};
}

/**
 * Calls back with the record's state when another tab claims the draft ID (`pending`, which may also be a claim a
 * closed tab never settled) or records it as `submitted`; it reads the current record once when it starts, so an
 * account that signed in after the fill learns about claims made before. A released claim calls nothing: a draft
 * ended by a claim does not come back. Claims this page holds itself are not reported.
 */
export function subscribeDraftClaims(
	account: string,
	id: string,
	onClaimed: (state: ClaimState) => void,
	env: DraftClaimEnvironment = DEFAULT_ENVIRONMENT,
): () => void {
	if (typeof window === "undefined") return () => {};
	const key = claimKey(account, id);
	function report(state: ClaimState | undefined) {
		if (state && !heldHere.has(key)) onClaimed(state);
	}
	function handleStorage(event: StorageEvent) {
		if (event.key !== STORAGE_KEYS.AGENT_DRAFT_CLAIMS) return;
		report(parseRecords(event.newValue, env.now())?.records[key]?.state);
	}
	window.addEventListener("storage", handleStorage);
	const current = readDraftClaimState(account, id, env);
	if (current === "pending" || current === "submitted") report(current);
	return () => window.removeEventListener("storage", handleStorage);
}

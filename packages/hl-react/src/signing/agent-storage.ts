import { useSyncExternalStore } from "react";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { evictAllAgentTradingClients, evictTradingClient } from "../clients";
import {
	invalidateAllExchangeRequestIdentities,
	invalidateExchangeRequestIdentity,
} from "../internal/exchange/request-scheduler";
import { LRU } from "../lru";
import { z } from "../zod";
import { evictAgentSigner, evictAllAgentSigners } from "./agent-signer-cache";
import { createMobileAgentName, MOBILE_AGENT_NAME_BASE } from "./mobile-agent";
import type { AgentWallet, HyperliquidEnv } from "./types";

const privateKeySchema = z
	.string()
	.regex(/^0x[0-9a-fA-F]{64}$/)
	.transform((v) => v.toLowerCase() as Hex);

const publicKeySchema = z
	.string()
	.regex(/^0x[0-9a-fA-F]{40}$/)
	.transform((v) => v.toLowerCase() as Address);

const agentKeySchema = z.object({
	privateKey: privateKeySchema,
	publicKey: publicKeySchema,
});

const nonMobileMetadataSchema = {
	agentNameBase: z.never().optional(),
	agentName: z.never().optional(),
	agentValidUntilMs: z.never().optional(),
	importedAtMs: z.never().optional(),
};

const localRegistrationAgentWalletSchema = agentKeySchema
	.extend({
		source: z.literal("local-registration"),
		approvalPendingAtMs: z.number().int().positive().safe().optional(),
		approvalSubmissionStartedAtMs: z.number().int().positive().safe().optional(),
		...nonMobileMetadataSchema,
	})
	.strict();

const mobileSyncAgentWalletSchema = agentKeySchema
	.extend({
		source: z.literal("mobile-sync"),
		approvalPendingAtMs: z.never().optional(),
		approvalSubmissionStartedAtMs: z.never().optional(),
		agentNameBase: z.literal(MOBILE_AGENT_NAME_BASE),
		agentName: z.string().min(1),
		agentValidUntilMs: z.number().int().positive().safe(),
		importedAtMs: z.number().int().positive().safe(),
	})
	.strict();

const sourcedAgentWalletSchema = z.discriminatedUnion("source", [
	localRegistrationAgentWalletSchema,
	mobileSyncAgentWalletSchema,
]);

const legacyLocalAgentWalletSchema = agentKeySchema
	.extend({
		source: z.undefined().optional(),
		approvalPendingAtMs: z.never().optional(),
		approvalSubmissionStartedAtMs: z.never().optional(),
		...nonMobileMetadataSchema,
	})
	.strict();

const agentWalletSchema = z
	.union([sourcedAgentWalletSchema, legacyLocalAgentWalletSchema])
	.superRefine((agent, ctx) => {
		try {
			if (privateKeyToAccount(agent.privateKey).address.toLowerCase() !== agent.publicKey.toLowerCase()) {
				ctx.addIssue({ code: "custom", message: "Agent key pair mismatch" });
			}
		} catch {
			ctx.addIssue({ code: "custom", message: "Invalid Agent private key" });
		}

		if (
			agent.source === "mobile-sync" &&
			(agent.agentName !== createMobileAgentName(agent.agentValidUntilMs) ||
				agent.importedAtMs >= agent.agentValidUntilMs)
		) {
			ctx.addIssue({ code: "custom", message: "Invalid canonical mobile Agent metadata" });
		}

		if (
			agent.source === "local-registration" &&
			agent.approvalSubmissionStartedAtMs !== undefined &&
			(agent.approvalPendingAtMs === undefined || agent.approvalSubmissionStartedAtMs < agent.approvalPendingAtMs)
		) {
			ctx.addIssue({ code: "custom", message: "Invalid Agent approval submission metadata" });
		}
	});

// Every field this version validates. A newer version may add others: they are kept and written
// back unchanged, never a reason to discard the key, while the fields listed here stay strict.
const KNOWN_AGENT_RECORD_FIELDS = new Set<string>([
	...Object.keys(localRegistrationAgentWalletSchema.shape),
	...Object.keys(mobileSyncAgentWalletSchema.shape),
	...Object.keys(legacyLocalAgentWalletSchema.shape),
]);

type UnknownAgentRecordFields = Record<string, unknown>;

interface StoredAgentRecord {
	agent: AgentWallet;
	unknownFields: UnknownAgentRecordFields;
}

function parseStoredAgentRecord(value: unknown): StoredAgentRecord | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const entries = Object.entries(value);
	const canonical = agentWalletSchema.safeParse(
		Object.fromEntries(entries.filter(([field]) => KNOWN_AGENT_RECORD_FIELDS.has(field))),
	);
	if (!canonical.success) return null;
	return {
		agent: canonical.data,
		unknownFields: Object.fromEntries(entries.filter(([field]) => !KNOWN_AGENT_RECORD_FIELDS.has(field))),
	};
}

function parseAgentWallet(value: unknown): AgentWallet | null {
	return parseStoredAgentRecord(value)?.agent ?? null;
}

function serializeAgentRecord(agent: AgentWallet, unknownFields: UnknownAgentRecordFields): string {
	return JSON.stringify({ ...unknownFields, ...agent });
}

function unknownFieldsToKeep(previous: StoredAgentRecord | null, next: AgentWallet): UnknownAgentRecordFields {
	if (!previous || previous.agent.privateKey !== next.privateKey || previous.agent.source !== next.source) return {};
	return previous.unknownFields;
}

export type AgentWalletMetadata = Omit<AgentWallet, "privateKey" | "publicKey">;

export type AgentStorageScope = "local" | "session";

export interface AgentStorageWriteOptions {
	scope?: AgentStorageScope;
}

export const PERSIST_TRADING_CONNECTION_STORAGE_KEY = "hyperliquid.persist_trading_connection";

export type AgentStorageWriteResult =
	| { status: "stored"; agent: AgentWallet }
	| {
			status: "failed";
			reason: "storage_unavailable" | "invalid_agent" | "write_failed" | "readback_mismatch";
	  };

export type AgentStorageRemovalResult =
	| { status: "removed" }
	| {
			status: "failed";
			reason: "storage_unavailable" | "remove_failed" | "readback_failed" | "readback_mismatch" | "notification_failed";
	  };

function getStorageKey(env: HyperliquidEnv, userAddress: string): string {
	return `hyperliquid_agent_${env}_${userAddress.toLowerCase()}`;
}

function getLocalAgentStorage(): Storage | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage ?? (typeof localStorage === "undefined" ? null : localStorage);
	} catch {
		return null;
	}
}

function getSessionAgentStorage(): Storage | null {
	if (typeof window === "undefined") return null;
	try {
		return window.sessionStorage ?? null;
	} catch {
		return null;
	}
}

function getAgentStorage(scope: AgentStorageScope): Storage | null {
	if (typeof window === "undefined") return null;
	return scope === "session" ? getSessionAgentStorage() : getLocalAgentStorage();
}

function getAvailableAgentStorages(): Storage[] {
	const local = getLocalAgentStorage();
	const session = getSessionAgentStorage();
	if (!local) return session ? [session] : [];
	return session && session !== local ? [session, local] : [local];
}

interface StoredAgentRecords {
	localRaw: string | null;
	sessionRaw: string | null;
}

const SESSION_AGENT_GENERATION_PREFIX = "hyperliquid_agent_session_generation";

function getSessionAgentGenerationKey(env: HyperliquidEnv, userAddress: string): string {
	return `${SESSION_AGENT_GENERATION_PREFIX}_${env}_${userAddress.toLowerCase()}`;
}

// A session-scoped key lives in one tab's sessionStorage, which another tab's verified removal cannot reach. The
// owner's current generation (localStorage) changes with every verified shutdown, and the tab records the
// generation its key was written under (sessionStorage); a key written under an earlier generation is never read
// again, even after the owner's registration session is reopened.
function isSessionAgentRecordCurrent(
	local: Storage,
	session: Storage | null,
	env: HyperliquidEnv,
	userAddress: string,
): boolean {
	if (!session || session === local) return true;
	const key = getSessionAgentGenerationKey(env, userAddress);
	return session.getItem(key) === local.getItem(key);
}

// Only a key that an earlier generation retired is skipped. A removal tombstone or other invalid data keeps its
// precedence, so a failed cleanup still fails closed instead of exposing an older persistent record.
function isAgentRecordRaw(raw: string): boolean {
	try {
		return parseAgentWallet(JSON.parse(raw)) !== null;
	} catch {
		return false;
	}
}

function createSessionAgentGeneration(): string | null {
	if (typeof window === "undefined" || typeof window.crypto?.randomUUID !== "function") return null;
	return window.crypto.randomUUID();
}

// The first generation is written to this tab before the shared storage, and this tab's value is put back when the
// shared write fails: a failure then changes nothing that this tab or another tab reads.
function createFirstSessionAgentGeneration(local: Storage, session: Storage, key: string): boolean {
	const generation = createSessionAgentGeneration();
	if (generation === null) return false;
	const previous = session.getItem(key);
	try {
		session.setItem(key, generation);
		if (session.getItem(key) === generation) {
			local.setItem(key, generation);
			if (local.getItem(key) === generation) return true;
		}
	} catch {
		// Restored below.
	}
	try {
		if (previous === null) session.removeItem(key);
		else session.setItem(key, previous);
	} catch {
		// A value that cannot be restored differs from the shared one, which hides this tab's record: fail closed.
	}
	return false;
}

// Runs before a session-scoped record is written, so a failure leaves the previous record as it was read. Only a key
// that an earlier generation retired is removed here; a tombstone or invalid data stays until the new record replaces
// it. The first write creates the owner's generation, which then never returns to "absent" for a key this version
// wrote.
function prepareSessionAgentGeneration(env: HyperliquidEnv, userAddress: string): boolean {
	const local = getLocalAgentStorage();
	const session = getSessionAgentStorage();
	if (!local || !session || session === local) return false;
	const key = getSessionAgentGenerationKey(env, userAddress);
	const recordKey = getStorageKey(env, userAddress);
	try {
		const raw = session.getItem(recordKey);
		if (raw !== null && !isSessionAgentRecordCurrent(local, session, env, userAddress) && isAgentRecordRaw(raw)) {
			session.removeItem(recordKey);
		}
		const generation = local.getItem(key);
		if (generation === null) return createFirstSessionAgentGeneration(local, session, key);
		if (session.getItem(key) !== generation) session.setItem(key, generation);
		return session.getItem(key) === generation;
	} catch {
		return false;
	}
}

/**
 * @internal Must be called while the registration lock for this owner is held, before the verified removal: it
 * retires the session-scoped keys that other tabs of this origin still hold for the owner.
 */
export function advanceSessionAgentGeneration(env: HyperliquidEnv, userAddress: string): boolean {
	const local = getLocalAgentStorage();
	const generation = createSessionAgentGeneration();
	if (!local || generation === null) return false;
	const key = getSessionAgentGenerationKey(env, userAddress);
	try {
		local.setItem(key, generation);
		if (local.getItem(key) !== generation) return false;
	} catch {
		return false;
	}
	invalidateSnapshotKey(getStorageKey(env, userAddress));
	try {
		window.dispatchEvent(new StorageEvent("storage", { key }));
	} catch {
		// The verified generation above already retires the old keys on their next read.
	}
	return true;
}

function readStoredAgentRecords(env: HyperliquidEnv, userAddress: string): StoredAgentRecords | null {
	if (typeof window === "undefined") return null;
	const key = getStorageKey(env, userAddress);
	try {
		const local = getLocalAgentStorage();
		if (!local) return null;
		const session = getSessionAgentStorage();
		const sessionRaw = session?.getItem(key) ?? null;
		const retired =
			sessionRaw !== null &&
			!isSessionAgentRecordCurrent(local, session, env, userAddress) &&
			isAgentRecordRaw(sessionRaw);
		return { localRaw: local.getItem(key), sessionRaw: retired ? null : sessionRaw };
	} catch {
		return null;
	}
}

function getPreferredStoredAgentRaw(records: StoredAgentRecords): string | null {
	return records.sessionRaw ?? records.localRaw;
}

export function readPersistTradingConnection(): boolean {
	try {
		return getLocalAgentStorage()?.getItem(PERSIST_TRADING_CONNECTION_STORAGE_KEY) === "true";
	} catch {
		return false;
	}
}

export function writePersistTradingConnection(persist: boolean): boolean {
	const storage = getLocalAgentStorage();
	if (!storage || typeof window === "undefined") return false;
	const value = String(persist);
	try {
		storage.setItem(PERSIST_TRADING_CONNECTION_STORAGE_KEY, value);
		if (storage.getItem(PERSIST_TRADING_CONNECTION_STORAGE_KEY) !== value) return false;
		window.dispatchEvent(new StorageEvent("storage", { key: PERSIST_TRADING_CONNECTION_STORAGE_KEY }));
		return true;
	} catch {
		return false;
	}
}

const REGISTRATION_SESSION_STORAGE_PREFIX = "hyperliquid_agent_registration_session";

function getRegistrationSessionStorageKey(env: HyperliquidEnv, userAddress: string): string {
	return `${REGISTRATION_SESSION_STORAGE_PREFIX}_${env}_${userAddress.toLowerCase()}`;
}

interface ActiveAgentRegistrationSession {
	registrationPublicKey?: string;
	registrationPendingAtMs?: number;
	registrationSubmissionStartedAtMs?: number;
}

function parseActiveAgentRegistrationSession(raw: string | null): ActiveAgentRegistrationSession | null | "legacy" {
	// Existing installations without a session record remain compatible. Once
	// a record exists, malformed and closing/closed records fail closed. Pending
	// records are new and are usable only with exact shared coordination.
	if (raw === null) return "legacy";
	try {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		const registrationPublicKey =
			typeof parsed.registrationPublicKey === "string" && /^0x[0-9a-fA-F]{40}$/.test(parsed.registrationPublicKey)
				? parsed.registrationPublicKey.toLowerCase()
				: undefined;
		const registrationPendingAtMs =
			typeof parsed.registrationPendingAtMs === "number" &&
			Number.isSafeInteger(parsed.registrationPendingAtMs) &&
			parsed.registrationPendingAtMs > 0
				? parsed.registrationPendingAtMs
				: undefined;
		const registrationSubmissionStartedAtMs =
			typeof parsed.registrationSubmissionStartedAtMs === "number" &&
			Number.isSafeInteger(parsed.registrationSubmissionStartedAtMs) &&
			parsed.registrationSubmissionStartedAtMs > 0
				? parsed.registrationSubmissionStartedAtMs
				: undefined;
		const hasRegistrationMetadata =
			parsed.registrationPublicKey !== undefined ||
			parsed.registrationPendingAtMs !== undefined ||
			parsed.registrationSubmissionStartedAtMs !== undefined;
		const isActive =
			parsed.version === 1 &&
			parsed.state === "active" &&
			typeof parsed.epoch === "string" &&
			parsed.epoch.length >= 16 &&
			(!hasRegistrationMetadata ||
				(registrationPublicKey !== undefined &&
					registrationPendingAtMs !== undefined &&
					(parsed.registrationSubmissionStartedAtMs === undefined ||
						(registrationSubmissionStartedAtMs !== undefined &&
							registrationSubmissionStartedAtMs >= registrationPendingAtMs))));
		if (!isActive) return null;
		return {
			...(registrationPublicKey === undefined ? {} : { registrationPublicKey }),
			...(registrationPendingAtMs === undefined ? {} : { registrationPendingAtMs }),
			...(registrationSubmissionStartedAtMs === undefined ? {} : { registrationSubmissionStartedAtMs }),
		};
	} catch {
		return null;
	}
}

// While another key is being registered, an approved key stays usable until that approval is submitted: only then does
// the exchange replace it. A pending key is usable only with its own exact coordination.
function isAgentRegistrationSessionUsable(raw: string | null, agent?: AgentWallet | null): boolean {
	const session = parseActiveAgentRegistrationSession(raw);
	if (session === null) return false;
	const isPendingAgent = agent?.source === "local-registration" && agent.approvalPendingAtMs !== undefined;
	if (session === "legacy" || session.registrationPublicKey === undefined) return !isPendingAgent;
	if (session.registrationPublicKey !== agent?.publicKey.toLowerCase()) {
		return !isPendingAgent && session.registrationSubmissionStartedAtMs === undefined;
	}
	return (
		isPendingAgent &&
		session.registrationPendingAtMs === agent.approvalPendingAtMs &&
		session.registrationSubmissionStartedAtMs === agent.approvalSubmissionStartedAtMs
	);
}

function readStoredAgentRecordWithFields(env: HyperliquidEnv, userAddress: string): StoredAgentRecord | null {
	try {
		const records = readStoredAgentRecords(env, userAddress);
		const raw = records ? getPreferredStoredAgentRaw(records) : null;
		return raw ? parseStoredAgentRecord(JSON.parse(raw)) : null;
	} catch {
		return null;
	}
}

function readStoredAgentRecord(env: HyperliquidEnv, userAddress: string): AgentWallet | null {
	return readStoredAgentRecordWithFields(env, userAddress)?.agent ?? null;
}

// Removal evicts every stored key of the slot, including a session-scoped key that an earlier generation retired.
function evictAllStoredAgentWallets(env: HyperliquidEnv, userAddress: string): void {
	const key = getStorageKey(env, userAddress);
	for (const storage of getAvailableAgentStorages()) {
		try {
			const raw = storage.getItem(key);
			evictAgentWallet(env, raw ? parseAgentWallet(JSON.parse(raw)) : null);
		} catch {
			// Malformed or unreadable data cannot identify a signer to evict.
		}
	}
}

/** @internal — used by the registration lock to revalidate cleanup targets. */
export type AgentStorageRecordInspection =
	| { status: "absent" }
	| { status: "valid"; agent: AgentWallet }
	| { status: "invalid" }
	| { status: "failed"; reason: "storage_unavailable" };

/** @internal — bypasses the session gate but never exposes an unvalidated record. */
export function inspectAgentStorageRecord(env: HyperliquidEnv, userAddress: string): AgentStorageRecordInspection {
	if (typeof window === "undefined") return { status: "failed", reason: "storage_unavailable" };

	const records = readStoredAgentRecords(env, userAddress);
	if (!records) return { status: "failed", reason: "storage_unavailable" };
	const raw = getPreferredStoredAgentRaw(records);
	if (raw === null) return { status: "absent" };

	try {
		const agent = parseAgentWallet(JSON.parse(raw));
		return agent ? { status: "valid", agent } : { status: "invalid" };
	} catch {
		return { status: "invalid" };
	}
}

/** @internal Must be called while the registration lock for this owner is held. */
export function markAgentApprovalSubmissionStartedAndVerify(
	env: HyperliquidEnv,
	userAddress: string,
	expectedPublicKey: Address,
	submissionStartedAtMs: number,
): AgentStorageWriteResult {
	const records = readStoredAgentRecords(env, userAddress);
	if (!records) return { status: "failed", reason: "storage_unavailable" };
	const raw = getPreferredStoredAgentRaw(records);
	if (raw === null) return { status: "failed", reason: "invalid_agent" };

	let agent: AgentWallet | null = null;
	try {
		agent = parseAgentWallet(JSON.parse(raw));
	} catch {
		return { status: "failed", reason: "invalid_agent" };
	}
	if (
		!agent ||
		agent.source !== "local-registration" ||
		agent.approvalPendingAtMs === undefined ||
		agent.publicKey.toLowerCase() !== expectedPublicKey.toLowerCase()
	) {
		return { status: "failed", reason: "invalid_agent" };
	}

	return writeAgentToStorageAndVerify(
		env,
		userAddress,
		agent.privateKey,
		agent.publicKey,
		{
			source: "local-registration",
			approvalPendingAtMs: agent.approvalPendingAtMs,
			approvalSubmissionStartedAtMs: submissionStartedAtMs,
		},
		{ scope: records.sessionRaw !== null ? "session" : "local" },
	);
}

// A verified cleanup attempt quarantines the exact slot immediately. If
// browser storage refuses both removal and tombstoning, this process must not
// recreate a signer from the stale value. Only a later verified write can
// reopen the slot.
const blockedAgentStorageKeys = new Set<string>();

function evictAgentWallet(env: HyperliquidEnv, agent: AgentWallet | null): void {
	if (!agent) return;
	evictAgentSigner(agent.privateKey);
	evictTradingClient(agent.publicKey, env === "Testnet");
}

export function readAgentFromStorage(env: HyperliquidEnv, userAddress: string): AgentWallet | null {
	if (typeof window === "undefined") return null;

	try {
		const key = getStorageKey(env, userAddress);
		if (blockedAgentStorageKeys.has(key)) return null;
		const sessionRaw = localStorage.getItem(getRegistrationSessionStorageKey(env, userAddress));
		const agent = readStoredAgentRecord(env, userAddress);
		return isAgentRegistrationSessionUsable(sessionRaw, agent) ? agent : null;
	} catch {
		return null;
	}
}

export function hasInvalidAgentStorageRecord(env: HyperliquidEnv, userAddress: string): boolean {
	if (typeof window === "undefined") return false;

	try {
		const key = getStorageKey(env, userAddress);
		if (blockedAgentStorageKeys.has(key)) return false;
		const sessionRaw = getLocalAgentStorage()?.getItem(getRegistrationSessionStorageKey(env, userAddress)) ?? null;
		if (parseActiveAgentRegistrationSession(sessionRaw) === null) return false;
		const records = readStoredAgentRecords(env, userAddress);
		const raw = records ? getPreferredStoredAgentRaw(records) : null;
		if (!raw) return false;
		return parseStoredAgentRecord(JSON.parse(raw)) === null;
	} catch {
		const records = readStoredAgentRecords(env, userAddress);
		return records ? getPreferredStoredAgentRaw(records) !== null : false;
	}
}

export function writeAgentToStorage(
	env: HyperliquidEnv,
	userAddress: string,
	privateKey: string,
	publicKey: string,
	metadata: AgentWalletMetadata = {},
	options: AgentStorageWriteOptions = {},
): void {
	if (typeof window === "undefined") return;

	const previousRecord = readStoredAgentRecordWithFields(env, userAddress);
	const previous = previousRecord?.agent ?? null;
	try {
		const key = getStorageKey(env, userAddress);
		const scope = options.scope ?? "local";
		const storage = getAgentStorage(scope);
		if (!storage) return;
		const data: AgentWallet = agentWalletSchema.parse({
			privateKey: privateKeySchema.parse(privateKey),
			publicKey: publicKeySchema.parse(publicKey),
			...metadata,
		});
		if (scope === "session" && !prepareSessionAgentGeneration(env, userAddress)) return;
		storage.setItem(key, serializeAgentRecord(data, unknownFieldsToKeep(previousRecord, data)));
		getAgentStorage(scope === "local" ? "session" : "local")?.removeItem(key);
		if (previous?.privateKey !== data.privateKey) {
			invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
			evictAgentWallet(env, previous);
		}
		invalidateSnapshotKey(key);
		window.dispatchEvent(new StorageEvent("storage", { key }));
	} catch {
		// Silent fail for storage errors
	}
}

/**
 * Persists an Agent and proves that the exact normalized record can be read
 * back before callers activate the corresponding session.
 */
export function writeAgentToStorageAndVerify(
	env: HyperliquidEnv,
	userAddress: string,
	privateKey: string,
	publicKey: string,
	metadata: AgentWalletMetadata = {},
	options: AgentStorageWriteOptions = {},
): AgentStorageWriteResult {
	if (typeof window === "undefined") {
		return { status: "failed", reason: "storage_unavailable" };
	}

	const previousRecord = readStoredAgentRecordWithFields(env, userAddress);
	const previous = previousRecord?.agent ?? null;
	let expected: AgentWallet;
	try {
		expected = agentWalletSchema.parse({
			privateKey: privateKeySchema.parse(privateKey),
			publicKey: publicKeySchema.parse(publicKey),
			...metadata,
		});
		if (privateKeyToAccount(expected.privateKey).address.toLowerCase() !== expected.publicKey.toLowerCase()) {
			return { status: "failed", reason: "invalid_agent" };
		}
	} catch {
		return { status: "failed", reason: "invalid_agent" };
	}

	const key = getStorageKey(env, userAddress);
	const scope = options.scope ?? "local";
	const storage = getAgentStorage(scope);
	if (!storage) return { status: "failed", reason: "storage_unavailable" };
	const alternateStorage = getAgentStorage(scope === "local" ? "session" : "local");
	const unknownFields = unknownFieldsToKeep(previousRecord, expected);
	if (scope === "session" && !prepareSessionAgentGeneration(env, userAddress)) {
		return { status: "failed", reason: "write_failed" };
	}
	try {
		storage.setItem(key, serializeAgentRecord(expected, unknownFields));
	} catch {
		return { status: "failed", reason: "write_failed" };
	}

	try {
		const raw = storage.getItem(key);
		const actualRecord = raw ? parseStoredAgentRecord(JSON.parse(raw)) : null;
		const actual = actualRecord?.agent ?? null;
		if (
			!actual ||
			JSON.stringify(actual) !== JSON.stringify(expected) ||
			JSON.stringify(actualRecord?.unknownFields) !== JSON.stringify(unknownFields)
		) {
			storage.removeItem(key);
			invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
			invalidateSnapshotKey(key);
			window.dispatchEvent(new StorageEvent("storage", { key }));
			return { status: "failed", reason: "readback_mismatch" };
		}
		if (alternateStorage) {
			alternateStorage.removeItem(key);
			if (alternateStorage.getItem(key) !== null) {
				storage.removeItem(key);
				invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
				invalidateSnapshotKey(key);
				window.dispatchEvent(new StorageEvent("storage", { key }));
				return { status: "failed", reason: "readback_mismatch" };
			}
		}
		invalidateSnapshotKey(key);
		if (previous?.privateKey !== actual.privateKey) {
			invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
			evictAgentWallet(env, previous);
		}
		blockedAgentStorageKeys.delete(key);
		window.dispatchEvent(new StorageEvent("storage", { key }));
		return { status: "stored", agent: actual };
	} catch {
		try {
			storage.removeItem(key);
		} catch {
			// The original readback failure remains the actionable result.
		}
		invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
		invalidateSnapshotKey(key);
		try {
			window.dispatchEvent(new StorageEvent("storage", { key }));
		} catch {
			// Cache invalidation above is sufficient if event construction fails.
		}
		return { status: "failed", reason: "readback_mismatch" };
	}
}

export function removeAgentFromStorage(env: HyperliquidEnv, userAddress: string): void {
	invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
	if (typeof window === "undefined") return;

	evictAllStoredAgentWallets(env, userAddress);
	const key = getStorageKey(env, userAddress);
	blockedAgentStorageKeys.add(key);
	for (const storage of getAvailableAgentStorages()) {
		try {
			storage.removeItem(key);
		} catch {
			try {
				storage.setItem(key, "null");
			} catch {
				// Security-sensitive callers use the verified removal API below.
			}
		}
	}
	invalidateSnapshotKey(key);
	try {
		window.dispatchEvent(new StorageEvent("storage", { key }));
	} catch {
		// Direct cache invalidation above keeps same-tab snapshots fresh.
	}
}

export function removeAgentFromStorageAndVerify(env: HyperliquidEnv, userAddress: string): AgentStorageRemovalResult {
	invalidateExchangeRequestIdentity(env, userAddress, undefined, "agent");
	// Registration teardown writes a closing session tombstone before removing
	// the key. Read the stored record directly so that tombstone cannot hide the
	// signer and trading-client identities that must be evicted.
	if (typeof window !== "undefined") evictAllStoredAgentWallets(env, userAddress);
	const key = getStorageKey(env, userAddress);
	blockedAgentStorageKeys.add(key);
	invalidateSnapshotKey(key);
	if (typeof window === "undefined") {
		return { status: "failed", reason: "storage_unavailable" };
	}

	const storages = getAvailableAgentStorages();
	if (storages.length === 0) {
		return { status: "failed", reason: "storage_unavailable" };
	}

	for (const storage of storages) {
		try {
			storage.removeItem(key);
		} catch {
			try {
				storage.setItem(key, "null");
			} catch {
				// The failed result remains retryable by the caller.
			}
			invalidateSnapshotKey(key);
			try {
				window.dispatchEvent(new StorageEvent("storage", { key }));
			} catch {
				// The failed result still reports that local cleanup is incomplete.
			}
			return { status: "failed", reason: "remove_failed" };
		}
	}

	for (const storage of storages) {
		try {
			if (storage.getItem(key) === null) continue;
		} catch {
			try {
				storage.setItem(key, "null");
			} catch {
				// The failed result remains retryable by the caller.
			}
			invalidateSnapshotKey(key);
			try {
				window.dispatchEvent(new StorageEvent("storage", { key }));
			} catch {
				// The failed result still reports that local cleanup is incomplete.
			}
			return { status: "failed", reason: "readback_failed" };
		}
		try {
			storage.setItem(key, "null");
		} catch {
			// The failed result remains retryable by the caller.
		}
		invalidateSnapshotKey(key);
		try {
			window.dispatchEvent(new StorageEvent("storage", { key }));
		} catch {
			// The failed result still reports that local cleanup is incomplete.
		}
		return { status: "failed", reason: "readback_mismatch" };
	}

	try {
		window.dispatchEvent(new StorageEvent("storage", { key }));
	} catch {
		invalidateSnapshotKey(key);
		return { status: "failed", reason: "notification_failed" };
	}

	return { status: "removed" };
}

// Bounded cache: entries are (env, address) pairs, keyed so useSyncExternalStore
// returns a stable reference across renders. Cap matches the signer/trading
// caches in clients.ts — a user switching between more wallets simply evicts
// older entries.
//
// Security note: entries contain the agent's private key material in memory.
// The backing key may be session-scoped or persistent; both variants are
// evicted on lifecycle shutdown and bounded here to the same small cache.
/** @internal — exported only for tests; do not consume from outside this package. */
export const snapshotCache = new LRU<
	string,
	{
		raw: string | null;
		localRaw: string | null;
		agentSessionRaw: string | null;
		registrationRaw: string | null;
		value: AgentWallet | null;
		version: number;
	}
>(4);
let cacheVersion = 0;

const STORAGE_KEY_PREFIX = "hyperliquid_agent_";
const storageSubscribers = new Set<() => void>();
let storageListenerTarget: Window | null = null;

// Single canonical derivation for the (env, address) cache key. Addresses from
// wagmi arrive EIP-55 checksum-cased; the storage key is always lowercase, so
// normalizing here keeps the set/read path and the StorageEvent invalidation
// path in lock-step.
function getCacheKey(env: HyperliquidEnv, userAddress: string): string {
	return `${env}:${userAddress.toLowerCase()}`;
}

function getStorageScope(storageKey: string): { env: HyperliquidEnv; address: string } | null {
	if (!storageKey.startsWith(STORAGE_KEY_PREFIX)) return null;
	const rest = storageKey.slice(STORAGE_KEY_PREFIX.length);
	const separator = rest.indexOf("_");
	if (separator === -1) return null;
	const env = rest.slice(0, separator);
	if (env !== "Mainnet" && env !== "Testnet") return null;
	const address = rest.slice(separator + 1);
	if (!address) return null;
	return { env, address };
}

function getRegistrationSessionScope(storageKey: string): { env: HyperliquidEnv; address: string } | null {
	const prefix = `${REGISTRATION_SESSION_STORAGE_PREFIX}_`;
	if (!storageKey.startsWith(prefix)) return null;
	const rest = storageKey.slice(prefix.length);
	const separator = rest.indexOf("_");
	if (separator === -1) return null;
	const env = rest.slice(0, separator);
	if (env !== "Mainnet" && env !== "Testnet") return null;
	const address = rest.slice(separator + 1);
	if (!address) return null;
	return { env, address };
}

function invalidateSnapshotCache() {
	cacheVersion++;
}

function invalidateSnapshotKey(storageKey: string | null) {
	// storageKey is null when localStorage.clear() fires the event; fall back
	// to a global bump in that case.
	if (storageKey === null || !storageKey.startsWith(STORAGE_KEY_PREFIX)) {
		invalidateSnapshotCache();
		return;
	}
	const scope = getStorageScope(storageKey);
	if (!scope) {
		invalidateSnapshotCache();
		return;
	}
	snapshotCache.delete(getCacheKey(scope.env, scope.address));
}

function evictAllCachedAgentWallets(): void {
	for (const key of Array.from(snapshotCache.keys())) {
		const entry = snapshotCache.get(key);
		if (entry?.value) {
			const separator = key.indexOf(":");
			const env = key.slice(0, separator);
			if (env === "Mainnet" || env === "Testnet") evictAgentWallet(env, entry.value);
		}
		snapshotCache.delete(key);
	}
	evictAllAgentSigners();
	evictAllAgentTradingClients();
}

function handleStorageEvent(event: StorageEvent): void {
	if (event.key === null) {
		invalidateAllExchangeRequestIdentities();
		evictAllCachedAgentWallets();
		invalidateSnapshotCache();
	} else {
		const scope = getStorageScope(event.key);
		if (scope) {
			invalidateExchangeRequestIdentity(scope.env, scope.address, undefined, "agent");
			let previous = event.oldValue;
			if (!previous) {
				previous = snapshotCache.get(getCacheKey(scope.env, scope.address))?.raw ?? null;
			}
			if (previous) {
				try {
					evictAgentWallet(scope.env, parseAgentWallet(JSON.parse(previous)));
				} catch {
					// Malformed prior data cannot identify a signer to evict.
				}
			}
		}
		const registrationScope = getRegistrationSessionScope(event.key);
		if (registrationScope) {
			let sessionRaw = typeof event.newValue === "string" ? event.newValue : null;
			if (sessionRaw === null) {
				try {
					sessionRaw = window.localStorage.getItem(event.key);
				} catch {
					sessionRaw = "invalid";
				}
			}
			if (!isAgentRegistrationSessionUsable(sessionRaw)) {
				invalidateExchangeRequestIdentity(registrationScope.env, registrationScope.address);
			}
		}
		invalidateSnapshotKey(event.key);
	}
	for (const callback of storageSubscribers) callback();
}

function ensureStorageListener(): void {
	if (typeof window === "undefined" || storageListenerTarget === window) return;
	if (storageListenerTarget) storageListenerTarget.removeEventListener("storage", handleStorageEvent);
	window.addEventListener("storage", handleStorageEvent);
	storageListenerTarget = window;
}

/** @internal — exported only for tests; do not consume from outside this package. */
export function getCachedAgentSnapshot(env: HyperliquidEnv, userAddress: string): AgentWallet | null {
	ensureStorageListener();
	const key = getCacheKey(env, userAddress);
	const entry = snapshotCache.get(key);
	const storageKey = getStorageKey(env, userAddress);
	const registrationStorageKey = getRegistrationSessionStorageKey(env, userAddress);
	if (blockedAgentStorageKeys.has(storageKey)) {
		if (entry?.value) evictAgentWallet(env, entry.value);
		snapshotCache.delete(key);
		return null;
	}
	let records: StoredAgentRecords | null;
	let registrationRaw: string | null;
	try {
		records = readStoredAgentRecords(env, userAddress);
		const local = getLocalAgentStorage();
		if (!records || !local) throw new Error("Agent storage unavailable");
		registrationRaw = local.getItem(registrationStorageKey);
	} catch {
		if (entry?.value) evictAgentWallet(env, entry.value);
		snapshotCache.delete(key);
		return null;
	}
	const raw = getPreferredStoredAgentRaw(records);
	const storedAgent = raw
		? (() => {
				try {
					return parseAgentWallet(JSON.parse(raw));
				} catch {
					return null;
				}
			})()
		: null;
	if (!isAgentRegistrationSessionUsable(registrationRaw, storedAgent)) {
		evictAgentWallet(env, entry?.value ?? storedAgent);
		snapshotCache.set(key, {
			raw,
			localRaw: records.localRaw,
			agentSessionRaw: records.sessionRaw,
			registrationRaw,
			value: null,
			version: cacheVersion,
		});
		return null;
	}
	if (
		entry?.localRaw === records.localRaw &&
		entry.agentSessionRaw === records.sessionRaw &&
		entry.registrationRaw === registrationRaw
	) {
		if (entry.version !== cacheVersion) snapshotCache.set(key, { ...entry, version: cacheVersion });
		return entry.value;
	}
	if (entry?.value) evictAgentWallet(env, entry.value);
	let value: AgentWallet | null = null;
	if (raw) {
		try {
			value = parseAgentWallet(JSON.parse(raw));
		} catch {
			value = null;
		}
	}
	snapshotCache.set(key, {
		raw,
		localRaw: records.localRaw,
		agentSessionRaw: records.sessionRaw,
		registrationRaw,
		value,
		version: cacheVersion,
	});
	return value;
}

/** @internal — exported only for tests; do not consume from outside this package. */
export function subscribeToStorage(callback: () => void): () => void {
	if (typeof window === "undefined") return () => {};
	ensureStorageListener();
	storageSubscribers.add(callback);
	return () => storageSubscribers.delete(callback);
}

export function useAgentWalletStorage(env: HyperliquidEnv, userAddress: string | undefined): AgentWallet | null {
	return useSyncExternalStore(
		subscribeToStorage,
		() => {
			if (!userAddress) return null;
			return getCachedAgentSnapshot(env, userAddress);
		},
		() => null,
	);
}

export function useInvalidAgentStorageRecord(env: HyperliquidEnv, userAddress: string | undefined): boolean {
	return useSyncExternalStore(
		subscribeToStorage,
		() => (userAddress ? hasInvalidAgentStorageRecord(env, userAddress) : false),
		() => false,
	);
}

export function useAgentWalletActions() {
	function setAgent(
		env: HyperliquidEnv,
		userAddress: string,
		privateKey: string,
		publicKey: string,
		metadata?: AgentWalletMetadata,
	) {
		writeAgentToStorage(env, userAddress, privateKey, publicKey, metadata);
	}

	function clearAgent(env: HyperliquidEnv, userAddress: string) {
		removeAgentFromStorage(env, userAddress);
	}

	function clearAgentVerified(env: HyperliquidEnv, userAddress: string) {
		return removeAgentFromStorageAndVerify(env, userAddress);
	}

	return { setAgent, clearAgent, clearAgentVerified };
}

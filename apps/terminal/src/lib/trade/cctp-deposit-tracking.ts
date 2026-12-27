import { runWithFundsActionLock } from "@sairn/hl-react/internal/exchange/funds-action-lock";
import type { Hash, TransactionReceipt } from "viem";
import {
	decodeFunctionResult,
	encodeEventTopics,
	encodeFunctionData,
	isAddress,
	isHex,
	numberToHex,
	padHex,
	size,
	sliceHex,
} from "viem";
import { getCctpDepositConfig } from "@/config/cctp-deposit";
import { DefinitiveDepositSourceFailureError } from "@/lib/hyperliquid/deposit-source-error";
import {
	addressToBytes32,
	assertCctpDepositReceipt,
	assertCctpDepositSourceTransaction,
	assertCctpSponsoredDepositReceipt,
	encodeCctpForwardHookData,
	USDC_EIP3009_AUTHORIZATION_ABI,
} from "@/lib/trade/cctp-deposit";

export type CctpDepositEnvironment = "Mainnet" | "Testnet";

export type CctpDepositForwardingStatus = { status: "waiting" } | { status: "forward-submitted"; forwardTxHash: Hash };

interface CctpDepositTrackingRecordBase {
	version: typeof CCTP_DEPOSIT_TRACKING_VERSION;
	env: CctpDepositEnvironment;
	owner: `0x${string}`;
	sourceHash: Hash;
	amount: string;
	createdAt: number;
	status: "source-submitted";
}

interface CctpDirectAuthorization {
	authNonce: Hash;
	validBefore: number;
	sourceBlock: number;
}

type WithoutDirectAuthorization = { [Key in keyof CctpDirectAuthorization]?: never };

export type CctpDepositTrackingRecord = CctpDepositTrackingRecordBase &
	(
		| ({ mode: "direct" } & WithoutDirectAuthorization)
		| ({ mode: "direct" } & CctpDirectAuthorization)
		| { mode: "sponsored"; authNonce: Hash; validBefore?: never; sourceBlock?: never }
	);

interface SaveCctpDepositTrackingRecordInputBase {
	env: CctpDepositEnvironment;
	owner: string;
	sourceHash: string;
	amount: string;
	createdAt?: number;
}

export type SaveCctpDepositTrackingRecordInput = SaveCctpDepositTrackingRecordInputBase &
	(
		| ({ mode?: "direct" } & WithoutDirectAuthorization)
		| { mode: "direct"; authNonce: string; validBefore: bigint | number; sourceBlock: bigint | number }
		| { mode: "sponsored"; authNonce: string; validBefore?: never; sourceBlock?: never }
	);

export interface CctpDepositTrackingStorageOptions {
	storage?: Storage;
	nowMs?: number;
}

export interface CctpSponsoredAuthorizationIntent {
	version: typeof CCTP_SPONSORED_AUTHORIZATION_INTENT_VERSION;
	env: CctpDepositEnvironment;
	owner: `0x${string}`;
	authNonce: Hash;
	amount: string;
	validBefore: number;
	createdAt: number;
	status: "submission-unresolved";
}

export interface SaveCctpSponsoredAuthorizationIntentInput {
	env: CctpDepositEnvironment;
	owner: string;
	authNonce: string;
	amount: string;
	validBefore: bigint | number;
	createdAt?: number;
}

export interface CircleCctpDepositMessageIdentity {
	env: CctpDepositEnvironment;
	owner: string;
	amount: string;
	mode: "direct" | "sponsored";
}

export interface FetchCircleCctpDepositStatusInput extends CircleCctpDepositMessageIdentity {
	sourceHash: string;
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
}

export interface FetchArbitrumCctpSourceReceiptStatusInput {
	env: CctpDepositEnvironment;
	sourceHash: string;
	owner: string;
	amount: string;
	mode?: "direct";
	authNonce?: string;
	validBefore?: number;
	sourceBlock?: number;
	consumingHash?: string;
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}

export interface FetchArbitrumSponsoredCctpSourceReceiptStatusInput {
	env: CctpDepositEnvironment;
	sourceHash: string;
	owner: string;
	amount: string;
	mode: "sponsored";
	authNonce: string;
	validBefore?: never;
	sourceBlock?: never;
	consumingHash?: never;
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}

export interface CctpDepositAuthorizationConsumer {
	version: typeof CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_VERSION;
	env: CctpDepositEnvironment;
	owner: `0x${string}`;
	sourceHash: Hash;
	authNonce: Hash;
	consumingHash: Hash;
}

export interface SaveCctpDepositAuthorizationConsumerInput {
	env: CctpDepositEnvironment;
	owner: string;
	sourceHash: string;
	consumingHash: string;
}

export type ArbitrumCctpSourceReceiptStatus = { status: "pending" } | { status: "confirmed-success"; sourceHash: Hash };

export const CCTP_DEPOSIT_TRACKING_VERSION = 2;
export const CCTP_DEPOSIT_TRACKING_MAX_RECORDS = 20;
export const CCTP_DEPOSIT_TRACKING_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const CCTP_DEPOSIT_TRACKING_STORAGE_PREFIX = "sairn:cctp-deposit-tracking:v1";
export const CCTP_SPONSORED_AUTHORIZATION_INTENT_VERSION = 1;
export const CCTP_SPONSORED_AUTHORIZATION_INTENT_STORAGE_PREFIX = "sairn:cctp-sponsored-authorization-intent:v1";
// The consumer of a replaced external-wallet deposit lives under its own prefix rather than as a new
// field of the tracking record: a tab still running the previous release rejects unknown record
// fields by deleting the record, which would lift the pending-deposit block in every tab.
export const CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_VERSION = 1;
export const CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_STORAGE_PREFIX = "sairn:cctp-deposit-authorization-consumer:v1";
// Block span of one `eth_getLogs` request while looking for the transaction that used an
// external-wallet authorization. Arbitrum documents no range limit for its public RPC (the
// node-providers page gives "no uptime, latency, or rate-limit guarantees"); commercial
// providers document caps between 100 and 10,000 blocks. 2,000 stays under the common
// 10,000 cap, and the one-hour authorization window (at most 14,400 blocks at Arbitrum One's
// 250 ms block time) then needs at most eight requests, which fits the receipt timeout.
export const CCTP_AUTHORIZATION_LOG_SCAN_BLOCKS = 2_000;
// A used authorization was consumed in a block before `validBefore`. Once the chain is this far
// past it, a log the RPC still does not return is not indexing lag of a recent block.
export const CCTP_AUTHORIZATION_CONSUMER_SEARCH_MARGIN_SECONDS = 600;
// How long an unresolved authorization waits before Arbitrum is asked again once the device clock has passed its
// `validBefore` but the chain has not yet shown that it can no longer execute.
export const CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS = 30;

const ARBITRUM_CCTP_SOURCE_DOMAIN = 3;
const CCTP_V2_MESSAGE_VERSION = 1;
const CCTP_V2_HEADER_BYTES = 148;
const CCTP_V2_BURN_TOKEN_OFFSET = CCTP_V2_HEADER_BYTES + 4;
const CCTP_V2_BURN_MINT_RECIPIENT_OFFSET = CCTP_V2_HEADER_BYTES + 36;
const CCTP_V2_BURN_AMOUNT_OFFSET = CCTP_V2_HEADER_BYTES + 68;
const CCTP_V2_BURN_MESSAGE_SENDER_OFFSET = CCTP_V2_HEADER_BYTES + 100;
const CCTP_V2_BURN_HOOK_DATA_OFFSET = CCTP_V2_HEADER_BYTES + 228;
const [AUTHORIZATION_USED_TOPIC] = encodeEventTopics({
	abi: USDC_EIP3009_AUTHORIZATION_ABI,
	eventName: "AuthorizationUsed",
});
const CCTP_DEPOSIT_TRACKING_CHANGE_EVENT = "sairn:cctp-deposit-tracking-change";
const CCTP_DEPOSIT_TRACKING_PROBE_PREFIX = "sairn:cctp-deposit-tracking-probe:v1";
const CCTP_SOURCE_RECEIPT_TIMEOUT_MS = 10_000;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;
const BYTES_32_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const ABI_BOOL_WORD_PATTERN = /^0x0{63}[01]$/;
const POSITIVE_DECIMAL_PATTERN = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const CIRCLE_CCTP_API_ORIGINS = {
	Mainnet: "https://iris-api.circle.com",
	Testnet: "https://iris-api-sandbox.circle.com",
} as const;
const LEGACY_TRACKING_RECORD_KEYS = ["amount", "createdAt", "env", "owner", "sourceHash", "status", "version"];
const DIRECT_TRACKING_RECORD_KEYS = ["amount", "createdAt", "env", "mode", "owner", "sourceHash", "status", "version"];
const DIRECT_AUTHORIZED_TRACKING_RECORD_KEYS = [
	"amount",
	"authNonce",
	"createdAt",
	"env",
	"mode",
	"owner",
	"sourceBlock",
	"sourceHash",
	"status",
	"validBefore",
	"version",
];
const SPONSORED_TRACKING_RECORD_KEYS = [
	"amount",
	"authNonce",
	"createdAt",
	"env",
	"mode",
	"owner",
	"sourceHash",
	"status",
	"version",
];
const AUTHORIZATION_CONSUMER_KEYS = ["authNonce", "consumingHash", "env", "owner", "sourceHash", "version"];
const SPONSORED_AUTHORIZATION_INTENT_KEYS = [
	"amount",
	"authNonce",
	"createdAt",
	"env",
	"owner",
	"status",
	"validBefore",
	"version",
];

export class CircleCctpDepositTrackingError extends Error {
	readonly httpStatus?: number;

	constructor(message: string, options?: { cause?: unknown; httpStatus?: number }) {
		super(message, { cause: options?.cause });
		this.name = "CircleCctpDepositTrackingError";
		this.httpStatus = options?.httpStatus;
	}
}

export class CctpDepositTrackingPersistenceError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, { cause: options?.cause });
		this.name = "CctpDepositTrackingPersistenceError";
	}
}

export class CctpAuthorizationIntentUnreadableError extends CctpDepositTrackingPersistenceError {
	constructor(options?: { cause?: unknown }) {
		super("Stored CCTP sponsored authorization data is invalid and cannot be trusted.", options);
		this.name = "CctpAuthorizationIntentUnreadableError";
	}
}

export class CctpDirectAuthorizationExpiredError extends DefinitiveDepositSourceFailureError {
	constructor() {
		super("source-receipt-mismatch", "The deposit authorization expired on Arbitrum without being used");
		this.name = "CctpDirectAuthorizationExpiredError";
	}
}

export class ArbitrumCctpSourceReceiptError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, { cause: options?.cause });
		this.name = "ArbitrumCctpSourceReceiptError";
	}
}

// Every request of the search succeeded, the chain is past `validBefore` by the margin above, and
// no `AuthorizationUsed` log names the transaction. A failed or timed-out request never yields it.
export class CctpAuthorizationConsumerNotFoundError extends ArbitrumCctpSourceReceiptError {
	constructor() {
		super("Arbitrum reports the deposit authorization as used, but no log names its transaction.");
		this.name = "CctpAuthorizationConsumerNotFoundError";
	}
}

// The authorization is used, so it can no longer execute again, but which transaction used it and
// how far Circle got are unknown. Recovery stops and reports the deposit as status unknown.
export class CctpDepositOutcomeUnknownError extends Error {
	constructor(message = "The deposit authorization was used, but its transaction could not be found on Arbitrum.") {
		super(message);
		this.name = "CctpDepositOutcomeUnknownError";
	}
}

// Circle marks the destination transaction as failed. The burn is final and anyone can still submit the
// attested message, so this is an unknown outcome, never a deposit failure.
export class CctpForwardFailedError extends CctpDepositOutcomeUnknownError {
	constructor() {
		super("Circle reports that forwarding this deposit failed.");
		this.name = "CctpForwardFailedError";
	}
}

export async function fetchArbitrumCctpSourceReceiptStatus({
	env,
	sourceHash,
	owner,
	amount,
	mode = "direct",
	authNonce,
	validBefore,
	sourceBlock,
	consumingHash,
	signal,
	fetchImpl = fetch,
	timeoutMs = CCTP_SOURCE_RECEIPT_TIMEOUT_MS,
}:
	| FetchArbitrumCctpSourceReceiptStatusInput
	| FetchArbitrumSponsoredCctpSourceReceiptStatusInput): Promise<ArbitrumCctpSourceReceiptStatus> {
	const normalizedSourceHash = normalizeHash(sourceHash, "CCTP source transaction hash");
	const normalizedOwner = normalizeOwner(owner);
	const normalizedAuthNonce =
		authNonce === undefined ? undefined : normalizeHash(authNonce, "CCTP authorization nonce");
	if (mode === "sponsored" && normalizedAuthNonce === undefined) {
		throw new ArbitrumCctpSourceReceiptError("Sponsored CCTP tracking requires its authorization nonce.");
	}
	const directAuthorization =
		mode === "direct" && normalizedAuthNonce !== undefined
			? {
					authNonce: normalizedAuthNonce,
					validBefore: normalizeAuthorizationValidBefore(validBefore),
					sourceBlock: normalizeBlockNumber(sourceBlock),
				}
			: undefined;
	const storedConsumingHash =
		directAuthorization && consumingHash !== undefined
			? normalizeHash(consumingHash, "CCTP authorization consumer hash")
			: undefined;
	if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt timeout is invalid.");
	}

	const controller = new AbortController();
	let timedOut = false;
	const handleAbort = () => controller.abort(signal?.reason);
	if (signal?.aborted) handleAbort();
	else signal?.addEventListener("abort", handleAbort, { once: true });
	const timeout = setTimeout(() => {
		timedOut = true;
		controller.abort(new DOMException("Arbitrum CCTP source receipt request timed out.", "TimeoutError"));
	}, timeoutMs);

	try {
		const config = getCctpDepositConfig(env === "Testnet");
		const request = (id: number, method: string, params: unknown[]) =>
			fetchArbitrumJsonRpc({
				fetchImpl,
				rpcUrl: config.rpcUrl,
				request: { jsonrpc: "2.0", id, method, params },
				signal: controller.signal,
			});
		const identity = { amount, authNonce: normalizedAuthNonce, env, mode, owner: normalizedOwner };
		async function confirmSourceTransaction(hash: Hash): Promise<ArbitrumCctpSourceReceiptStatus> {
			const receiptStatus = parseArbitrumCctpSourceReceiptResponse(
				await request(1, "eth_getTransactionReceipt", [hash]),
				{ ...identity, sourceHash: hash },
			);
			if (receiptStatus.status === "pending" || mode === "sponsored") return receiptStatus;
			parseArbitrumCctpSourceTransactionResponse(await request(2, "eth_getTransactionByHash", [hash]), {
				...identity,
				sourceHash: hash,
			});
			return receiptStatus;
		}

		if (storedConsumingHash && storedConsumingHash !== normalizedSourceHash) {
			const consumerStatus = await confirmSourceTransaction(storedConsumingHash);
			if (consumerStatus.status !== "pending") return consumerStatus;
		}
		const sourceStatus = await confirmSourceTransaction(normalizedSourceHash);
		if (sourceStatus.status !== "pending" || !directAuthorization) return sourceStatus;
		const consumingHash = await findDirectAuthorizationConsumer({
			authorization: directAuthorization,
			owner: normalizedOwner,
			request,
			usdc: config.usdc,
		});
		if (!consumingHash || consumingHash === normalizedSourceHash) return sourceStatus;
		return await confirmSourceTransaction(consumingHash);
	} catch (cause) {
		if (signal?.aborted) throw signal.reason ?? cause;
		if (cause instanceof DefinitiveDepositSourceFailureError) throw cause;
		if (cause instanceof ArbitrumCctpSourceReceiptError && !timedOut) throw cause;
		throw new ArbitrumCctpSourceReceiptError(
			timedOut
				? "The Arbitrum CCTP source receipt request timed out."
				: "Unable to query Arbitrum for the CCTP source receipt.",
			{ cause },
		);
	} finally {
		clearTimeout(timeout);
		signal?.removeEventListener("abort", handleAbort);
	}
}

async function findDirectAuthorizationConsumer({
	authorization,
	owner,
	request,
	usdc,
}: {
	authorization: CctpDirectAuthorization;
	owner: `0x${string}`;
	request: (id: number, method: string, params: unknown[]) => Promise<unknown>;
	usdc: `0x${string}`;
}): Promise<Hash | null> {
	const latestBlock = readRpcBlock(await request(3, "eth_getBlockByNumber", ["latest", false]), 3);
	if (latestBlock.number < BigInt(authorization.sourceBlock)) return null;
	const blockTag = numberToHex(latestBlock.number);
	const authorizationStateResult = readJsonRpcResult(
		await request(4, "eth_call", [
			{
				to: usdc,
				data: encodeFunctionData({
					abi: USDC_EIP3009_AUTHORIZATION_ABI,
					functionName: "authorizationState",
					args: [owner, authorization.authNonce],
				}),
			},
			blockTag,
		]),
		4,
	);
	let authorizationUsed: boolean;
	try {
		authorizationUsed = decodeFunctionResult({
			abi: USDC_EIP3009_AUTHORIZATION_ABI,
			functionName: "authorizationState",
			data: authorizationStateResult as `0x${string}`,
		});
	} catch (cause) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum USDC authorization state response is malformed.", { cause });
	}

	const validBefore = BigInt(authorization.validBefore);
	if (!authorizationUsed) {
		if (latestBlock.timestamp < validBefore) return null;
		throw new CctpDirectAuthorizationExpiredError();
	}

	// USDC accepts the authorization only in a block whose timestamp is before `validBefore`, and
	// Arbitrum block timestamps never decrease, so the scan stops at the first chunk that ends at
	// or after it instead of running to the latest block.
	const expectedTopics = [AUTHORIZATION_USED_TOPIC, padHex(owner, { size: 32 }), authorization.authNonce];
	const chunkBlocks = BigInt(CCTP_AUTHORIZATION_LOG_SCAN_BLOCKS);
	for (let fromBlock = BigInt(authorization.sourceBlock); fromBlock <= latestBlock.number; ) {
		const lastChunkBlock = fromBlock + chunkBlocks - 1n;
		const toBlock = lastChunkBlock < latestBlock.number ? lastChunkBlock : latestBlock.number;
		const [logs, toBlockTimestamp] = await Promise.all([
			request(5, "eth_getLogs", [
				{ address: usdc, topics: expectedTopics, fromBlock: numberToHex(fromBlock), toBlock: numberToHex(toBlock) },
			]).then((response) => readJsonRpcResult(response, 5)),
			toBlock === latestBlock.number
				? latestBlock.timestamp
				: request(6, "eth_getBlockByNumber", [numberToHex(toBlock), false]).then(
						(response) => readRpcBlock(response, 6, toBlock).timestamp,
					),
		]);
		const consumers = readAuthorizationConsumers(logs, usdc, expectedTopics);
		if (consumers.size > 1) {
			throw new ArbitrumCctpSourceReceiptError("Arbitrum reports more than one use of the deposit authorization.");
		}
		const [consumer] = consumers;
		if (consumer) return consumer;
		if (toBlockTimestamp >= validBefore) break;
		fromBlock = toBlock + 1n;
	}
	if (latestBlock.timestamp >= validBefore + BigInt(CCTP_AUTHORIZATION_CONSUMER_SEARCH_MARGIN_SECONDS)) {
		throw new CctpAuthorizationConsumerNotFoundError();
	}
	throw new ArbitrumCctpSourceReceiptError(
		"Arbitrum reports the deposit authorization as used, but its transaction is not visible yet.",
	);
}

function readAuthorizationConsumers(logs: unknown, usdc: `0x${string}`, topics: readonly Hash[]): Set<Hash> {
	if (!Array.isArray(logs)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum USDC authorization log response is malformed.");
	}
	const expectedTopics = topics.map((topic) => topic.toLowerCase());
	return new Set(
		logs
			.filter(
				(log) =>
					isRecord(log) &&
					log.removed !== true &&
					typeof log.address === "string" &&
					log.address.toLowerCase() === usdc.toLowerCase() &&
					Array.isArray(log.topics) &&
					log.topics.length === expectedTopics.length &&
					log.topics.every(
						(topic, index) => typeof topic === "string" && topic.toLowerCase() === expectedTopics[index],
					),
			)
			.map((log) => normalizeHash((log as Record<string, unknown>).transactionHash, "Arbitrum authorization log hash")),
	);
}

function readRpcBlock(response: unknown, id: number, expectedNumber?: bigint): { number: bigint; timestamp: bigint } {
	const block = readJsonRpcResult(response, id);
	if (!isRecord(block)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum block response is malformed.");
	}
	const number = readRpcQuantity(block.number, "block number");
	if (expectedNumber !== undefined && number !== expectedNumber) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum block response does not match the requested block.");
	}
	return { number, timestamp: readRpcQuantity(block.timestamp, "block timestamp") };
}

function rejectJsonRpcError(value: unknown): unknown {
	if (isRecord(value) && "error" in value) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum JSON-RPC request returned an error.");
	}
	return value;
}

function readJsonRpcResult(value: unknown, id: number): unknown {
	if (!isRecord(value) || value.jsonrpc !== "2.0" || value.id !== id || !("result" in value)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum JSON-RPC response is malformed.");
	}
	return value.result;
}

function readRpcQuantity(value: unknown, label: string): bigint {
	if (typeof value !== "string" || !/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(value)) {
		throw new ArbitrumCctpSourceReceiptError(`Arbitrum ${label} is malformed.`);
	}
	return BigInt(value);
}

export function parseArbitrumCctpSourceReceiptResponse(
	value: unknown,
	record: Pick<CctpDepositTrackingRecord, "amount" | "authNonce" | "env" | "mode" | "owner" | "sourceHash">,
): ArbitrumCctpSourceReceiptStatus {
	const normalizedExpectedSourceHash = normalizeHash(record.sourceHash, "Expected CCTP source transaction hash");
	if (!isRecord(value) || value.jsonrpc !== "2.0" || value.id !== 1 || !("result" in value)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response is malformed.");
	}
	if (value.result === null) return { status: "pending" };
	if (!isRecord(value.result)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response is malformed: invalid result.");
	}

	let receiptHash: Hash;
	try {
		receiptHash = normalizeHash(value.result.transactionHash, "Arbitrum CCTP source receipt transaction hash");
	} catch (cause) {
		throw new ArbitrumCctpSourceReceiptError(
			"Arbitrum CCTP source receipt response is malformed: invalid transaction hash.",
			{ cause },
		);
	}
	if (receiptHash !== normalizedExpectedSourceHash) {
		throw new ArbitrumCctpSourceReceiptError(
			"Arbitrum CCTP source receipt response does not match the tracked transaction.",
		);
	}

	if (value.result.status === "0x0") {
		throw new DefinitiveDepositSourceFailureError("source-transaction-reverted", "Transaction reverted on Arbitrum");
	}
	if (value.result.status !== "0x1") {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response has an invalid status.");
	}

	const receipt = {
		status: "success",
		logs: normalizeRpcReceiptLogs(value.result.logs),
	} as TransactionReceipt;
	try {
		const commonInput = {
			amountRaw: parseCctpTrackingAmountRaw(record.amount),
			config: getCctpDepositConfig(record.env === "Testnet"),
			receipt,
			user: normalizeOwner(record.owner),
		};
		if (record.mode === "sponsored") {
			if (!record.authNonce) throw new Error("Sponsored CCTP tracking record is missing its authorization nonce");
			assertCctpSponsoredDepositReceipt({ ...commonInput, authNonce: record.authNonce });
		} else {
			assertCctpDepositReceipt(commonInput);
		}
	} catch (cause) {
		throw createSourceReceiptMismatchError(cause);
	}
	return { status: "confirmed-success", sourceHash: normalizedExpectedSourceHash };
}

export function parseArbitrumCctpSourceTransactionResponse(
	value: unknown,
	record: Pick<CctpDepositTrackingRecord, "amount" | "env" | "owner" | "sourceHash"> & { authNonce?: Hash },
): void {
	const normalizedExpectedSourceHash = normalizeHash(record.sourceHash, "Expected CCTP source transaction hash");
	if (!isRecord(value) || value.jsonrpc !== "2.0" || value.id !== 2 || !("result" in value)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source transaction response is malformed.");
	}
	if (value.result === null) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source transaction is temporarily unavailable.");
	}
	if (!isRecord(value.result)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source transaction response is malformed: invalid result.");
	}
	const transactionHash = normalizeHash(value.result.hash, "Arbitrum CCTP source transaction hash");
	if (transactionHash !== normalizedExpectedSourceHash) {
		throw new ArbitrumCctpSourceReceiptError(
			"Arbitrum CCTP source transaction response does not match the tracked transaction.",
		);
	}
	if (
		typeof value.result.from !== "string" ||
		!isAddress(value.result.from, { strict: true }) ||
		typeof value.result.to !== "string" ||
		!isAddress(value.result.to, { strict: true }) ||
		typeof value.result.input !== "string" ||
		!isHex(value.result.input, { strict: true })
	) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source transaction response is malformed.");
	}

	try {
		assertCctpDepositSourceTransaction({
			amountRaw: parseCctpTrackingAmountRaw(record.amount),
			authNonce: record.authNonce,
			config: getCctpDepositConfig(record.env === "Testnet"),
			from: value.result.from,
			input: value.result.input,
			to: value.result.to,
			user: normalizeOwner(record.owner),
		});
	} catch (cause) {
		throw createSourceReceiptMismatchError(cause);
	}
}

async function fetchArbitrumJsonRpc({
	fetchImpl,
	rpcUrl,
	request,
	signal,
}: {
	fetchImpl: typeof fetch;
	rpcUrl: string;
	request: { jsonrpc: "2.0"; id: number; method: string; params: unknown[] };
	signal: AbortSignal;
}): Promise<unknown> {
	const response = await fetchImpl(rpcUrl, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/json" },
		body: JSON.stringify(request),
		signal,
	});
	if (!response.ok) {
		throw new ArbitrumCctpSourceReceiptError(
			`Arbitrum CCTP source receipt request failed with HTTP ${response.status}.`,
		);
	}
	try {
		return await response.json();
	} catch (cause) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response is malformed: expected JSON.", {
			cause,
		});
	}
}

function normalizeRpcReceiptLogs(value: unknown): TransactionReceipt["logs"] {
	if (!Array.isArray(value)) {
		throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response has invalid logs.");
	}
	return value.map((log) => {
		if (
			!isRecord(log) ||
			typeof log.address !== "string" ||
			!isAddress(log.address, { strict: true }) ||
			typeof log.data !== "string" ||
			!isHex(log.data, { strict: true }) ||
			!Array.isArray(log.topics) ||
			!log.topics.every((topic) => typeof topic === "string" && isHex(topic, { strict: true }))
		) {
			throw new ArbitrumCctpSourceReceiptError("Arbitrum CCTP source receipt response has an invalid log.");
		}
		return {
			address: log.address,
			data: log.data,
			topics: log.topics,
		} as TransactionReceipt["logs"][number];
	});
}

function parseCctpTrackingAmountRaw(amount: string): bigint {
	if (!isPositiveDecimal(amount)) throw new Error("Invalid CCTP tracking amount");
	const [whole = "", fraction = ""] = amount.split(".");
	if (fraction.length > 6) throw new Error("Invalid CCTP tracking amount precision");
	return BigInt(`${whole}${fraction.padEnd(6, "0")}`);
}

function createSourceReceiptMismatchError(cause: unknown): DefinitiveDepositSourceFailureError {
	const message = cause instanceof Error ? cause.message : "CCTP source transaction does not match the tracked deposit";
	return new DefinitiveDepositSourceFailureError("source-receipt-mismatch", message, { cause });
}

export function buildCircleCctpMessagesUrl(env: CctpDepositEnvironment, sourceHash: string): string {
	const normalizedSourceHash = normalizeHash(sourceHash, "CCTP source transaction hash");
	const url = new URL(`/v2/messages/${ARBITRUM_CCTP_SOURCE_DOMAIN}`, CIRCLE_CCTP_API_ORIGINS[env]);
	url.searchParams.set("transactionHash", normalizedSourceHash);
	return url.toString();
}

export function parseCircleCctpMessagesResponse(
	value: unknown,
	expectedSourceHash?: string,
	expectedDeposit?: CircleCctpDepositMessageIdentity,
): CctpDepositForwardingStatus {
	if (!isRecord(value) || !Array.isArray(value.messages)) {
		throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: messages must be an array.");
	}

	const normalizedExpectedSourceHash = expectedSourceHash
		? normalizeHash(expectedSourceHash, "Expected CCTP source transaction hash")
		: undefined;
	const sourceTxHash = normalizeHash(value.sourceTxHash, "Circle CCTP source transaction hash");
	if (normalizedExpectedSourceHash && sourceTxHash !== normalizedExpectedSourceHash) {
		throw new CircleCctpDepositTrackingError(
			"Circle CCTP response is malformed: source transaction hash does not match the request.",
		);
	}

	let messages = value.messages;
	if (expectedDeposit) {
		const matchingMessages = messages.filter((message) => {
			if (!isRecord(message)) {
				throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: every message must be an object.");
			}
			if (typeof message.message !== "string" || !isHex(message.message, { strict: true })) {
				throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: message bytes are invalid.");
			}
			return matchesCircleCctpDepositMessage(message.message, expectedDeposit);
		});
		if (matchingMessages.length === 0) return { status: "waiting" };
		if (matchingMessages.length > 1) {
			throw new CircleCctpDepositTrackingError(
				"Circle CCTP response is ambiguous: multiple messages match the tracked deposit.",
			);
		}
		messages = matchingMessages;
	}

	const forwardTxHashes = new Set<Hash>();
	for (const message of messages) {
		if (!isRecord(message)) {
			throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: every message must be an object.");
		}
		if (typeof message.status !== "string" || message.status.length === 0) {
			throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: message status is invalid.");
		}
		if (message.forwardState !== undefined && typeof message.forwardState !== "string") {
			throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: forwarding state is invalid.");
		}
		if (message.forwardState === "FAILED") throw new CctpForwardFailedError();
		if (message.forwardTxHash !== undefined) {
			forwardTxHashes.add(normalizeHash(message.forwardTxHash, "Circle CCTP forward transaction hash"));
		}
	}

	if (forwardTxHashes.size > 1) {
		throw new CircleCctpDepositTrackingError(
			"Circle CCTP response is ambiguous: multiple forward transaction hashes were returned.",
		);
	}
	const forwardTxHash = forwardTxHashes.values().next().value;
	return forwardTxHash ? { status: "forward-submitted", forwardTxHash } : { status: "waiting" };
}

function matchesCircleCctpDepositMessage(message: `0x${string}`, identity: CircleCctpDepositMessageIdentity): boolean {
	const config = getCctpDepositConfig(identity.env === "Testnet");
	const owner = normalizeOwner(identity.owner);
	const amountRaw = parseCctpTrackingAmountRaw(identity.amount);
	const expectedHookData = encodeCctpForwardHookData(owner);
	if (size(message) !== CCTP_V2_BURN_HOOK_DATA_OFFSET + size(expectedHookData)) return false;

	const expectedForwarder = addressToBytes32(config.cctpForwarder).toLowerCase();
	const expectedMessageSender = addressToBytes32(
		identity.mode === "sponsored" ? config.cctpExtensionV2 : config.cctpExtension,
	).toLowerCase();
	return (
		sliceHex(message, 0, 4).toLowerCase() === numberToHex(CCTP_V2_MESSAGE_VERSION, { size: 4 }).toLowerCase() &&
		sliceHex(message, 4, 8).toLowerCase() === numberToHex(config.sourceDomain, { size: 4 }).toLowerCase() &&
		sliceHex(message, 8, 12).toLowerCase() === numberToHex(config.destinationDomain, { size: 4 }).toLowerCase() &&
		sliceHex(message, 108, 140).toLowerCase() === expectedForwarder &&
		sliceHex(message, CCTP_V2_HEADER_BYTES, CCTP_V2_HEADER_BYTES + 4).toLowerCase() ===
			numberToHex(CCTP_V2_MESSAGE_VERSION, { size: 4 }).toLowerCase() &&
		sliceHex(message, CCTP_V2_BURN_TOKEN_OFFSET, CCTP_V2_BURN_MINT_RECIPIENT_OFFSET).toLowerCase() ===
			addressToBytes32(config.usdc).toLowerCase() &&
		sliceHex(message, CCTP_V2_BURN_MINT_RECIPIENT_OFFSET, CCTP_V2_BURN_AMOUNT_OFFSET).toLowerCase() ===
			expectedForwarder &&
		sliceHex(message, CCTP_V2_BURN_AMOUNT_OFFSET, CCTP_V2_BURN_MESSAGE_SENDER_OFFSET).toLowerCase() ===
			numberToHex(amountRaw, { size: 32 }).toLowerCase() &&
		sliceHex(message, CCTP_V2_BURN_MESSAGE_SENDER_OFFSET, CCTP_V2_BURN_MESSAGE_SENDER_OFFSET + 32).toLowerCase() ===
			expectedMessageSender &&
		sliceHex(message, CCTP_V2_BURN_HOOK_DATA_OFFSET).toLowerCase() === expectedHookData.toLowerCase()
	);
}

export async function fetchCircleCctpDepositStatus({
	amount,
	env,
	mode,
	owner,
	sourceHash,
	signal,
	fetchImpl = fetch,
}: FetchCircleCctpDepositStatusInput): Promise<CctpDepositForwardingStatus> {
	const normalizedSourceHash = normalizeHash(sourceHash, "CCTP source transaction hash");
	let response: Response;
	try {
		response = await fetchImpl(buildCircleCctpMessagesUrl(env, normalizedSourceHash), {
			method: "GET",
			headers: { Accept: "application/json" },
			signal,
		});
	} catch (cause) {
		if (signal?.aborted) throw cause;
		throw new CircleCctpDepositTrackingError("Unable to query Circle for the CCTP deposit status.", { cause });
	}

	if (response.status === 404) return { status: "waiting" };
	if (!response.ok) {
		throw new CircleCctpDepositTrackingError(`Circle CCTP status request failed with HTTP ${response.status}.`, {
			httpStatus: response.status,
		});
	}

	let value: unknown;
	try {
		value = await response.json();
	} catch (cause) {
		throw new CircleCctpDepositTrackingError("Circle CCTP response is malformed: expected JSON.", { cause });
	}
	return parseCircleCctpMessagesResponse(value, normalizedSourceHash, { amount, env, mode, owner });
}

export function getCctpDepositTrackingStorageKey(env: CctpDepositEnvironment, owner: string): string {
	return `${CCTP_DEPOSIT_TRACKING_STORAGE_PREFIX}:${env.toLowerCase()}:${normalizeOwner(owner)}`;
}

export function getCctpDepositTrackingRecordStorageKey(
	env: CctpDepositEnvironment,
	owner: string,
	sourceHash: string,
): string {
	return `${getCctpDepositTrackingStorageKey(env, owner)}:${normalizeHash(sourceHash, "CCTP source transaction hash")}`;
}

export function getCctpDepositAuthorizationConsumerStorageKey(
	env: CctpDepositEnvironment,
	owner: string,
	sourceHash: string,
): string {
	return `${CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_STORAGE_PREFIX}:${env.toLowerCase()}:${normalizeOwner(owner)}:${normalizeHash(sourceHash, "CCTP source transaction hash")}`;
}

export function getCctpSponsoredAuthorizationIntentStorageKey(env: CctpDepositEnvironment, owner: string): string {
	return `${CCTP_SPONSORED_AUTHORIZATION_INTENT_STORAGE_PREFIX}:${env.toLowerCase()}:${normalizeOwner(owner)}`;
}

export function readCctpSponsoredAuthorizationIntent(
	env: CctpDepositEnvironment,
	owner: string,
	options: CctpDepositTrackingStorageOptions = {},
): CctpSponsoredAuthorizationIntent | null {
	const nowMs = getNowMs(options.nowMs);
	const storage = getStorage(options.storage);
	const normalizedOwner = normalizeOwner(owner);
	const key = getCctpSponsoredAuthorizationIntentStorageKey(env, normalizedOwner);
	let serialized: string | null;
	try {
		serialized = storage.getItem(key);
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("CCTP sponsored authorization storage is unavailable.", {
			cause,
		});
	}
	if (serialized === null) return null;

	let intent: CctpSponsoredAuthorizationIntent;
	try {
		intent = normalizeSponsoredAuthorizationIntent(JSON.parse(serialized), env, normalizedOwner, nowMs);
	} catch (cause) {
		throw new CctpAuthorizationIntentUnreadableError({ cause });
	}
	return intent;
}

export function isCctpAuthorizationIntentLocallyActive(
	intent: Pick<CctpSponsoredAuthorizationIntent, "validBefore">,
	nowMs: number = Date.now(),
): boolean {
	return intent.validBefore > Math.floor(nowMs / 1000);
}

export type CctpAuthorizationIntentSettlement =
	| { status: "none" }
	| { status: "unresolved"; intent: CctpSponsoredAuthorizationIntent };

export type CctpAuthorizationIntentInspection =
	| CctpAuthorizationIntentSettlement
	| { status: "can-no-longer-execute"; intent: CctpSponsoredAuthorizationIntent };

export interface SettleCctpSponsoredAuthorizationIntentOptions extends CctpDepositTrackingStorageOptions {
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}

/**
 * An unresolved authorization may still execute on Arbitrum until a block's timestamp reaches its `validBefore`.
 * The device clock cannot prove that: it can run ahead of the chain. The intent therefore counts as finished only on
 * Arbitrum's evidence, read from the latest block: the authorization is used (it can never execute again), or it is
 * unused and that block's timestamp is at or past `validBefore` (USDC rejects it from then on, and block timestamps
 * never decrease). Before the local clock reaches `validBefore` no request is made, and a failed or ambiguous answer
 * keeps the intent unresolved. Inspecting writes nothing.
 */
export async function inspectCctpSponsoredAuthorizationIntent(
	env: CctpDepositEnvironment,
	owner: string,
	options: SettleCctpSponsoredAuthorizationIntentOptions = {},
): Promise<CctpAuthorizationIntentInspection> {
	const { signal, fetchImpl, timeoutMs, ...storageOptions } = options;
	const intent = readCctpSponsoredAuthorizationIntent(env, owner, storageOptions);
	if (intent === null) return { status: "none" };
	if (isCctpAuthorizationIntentLocallyActive(intent, getNowMs(storageOptions.nowMs))) {
		return { status: "unresolved", intent };
	}
	let chainState: { used: boolean; latestBlockTimestamp: bigint };
	try {
		chainState = await fetchCctpAuthorizationChainState({
			env,
			owner: intent.owner,
			authNonce: intent.authNonce,
			signal,
			fetchImpl,
			timeoutMs,
		});
	} catch (error) {
		if (signal?.aborted) throw signal.reason ?? error;
		return { status: "unresolved", intent };
	}
	if (!chainState.used && chainState.latestBlockTimestamp < BigInt(intent.validBefore)) {
		return { status: "unresolved", intent };
	}
	return { status: "can-no-longer-execute", intent };
}

/**
 * Inspects the stored authorization and removes it once Arbitrum shows it can no longer execute. Only the deposit
 * gate calls this, inside the owner's funds-action lock, which is also where a new intent is written, so the removal
 * cannot delete an intent saved after the inspection read it.
 */
export async function settleCctpSponsoredAuthorizationIntent(
	env: CctpDepositEnvironment,
	owner: string,
	options: SettleCctpSponsoredAuthorizationIntentOptions = {},
): Promise<CctpAuthorizationIntentSettlement> {
	const inspection = await inspectCctpSponsoredAuthorizationIntent(env, owner, options);
	if (inspection.status !== "can-no-longer-execute") return inspection;
	const { intent } = inspection;
	try {
		removeCctpSponsoredAuthorizationIntent(env, intent.owner, intent.authNonce, {
			storage: options.storage,
			nowMs: options.nowMs,
		});
	} catch {
		return { status: "unresolved", intent };
	}
	return { status: "none" };
}

async function fetchCctpAuthorizationChainState({
	env,
	owner,
	authNonce,
	signal,
	fetchImpl = fetch,
	timeoutMs = CCTP_SOURCE_RECEIPT_TIMEOUT_MS,
}: {
	env: CctpDepositEnvironment;
	owner: `0x${string}`;
	authNonce: Hash;
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}): Promise<{ used: boolean; latestBlockTimestamp: bigint }> {
	const controller = new AbortController();
	const handleAbort = () => controller.abort(signal?.reason);
	if (signal?.aborted) handleAbort();
	else signal?.addEventListener("abort", handleAbort, { once: true });
	const timeout = setTimeout(() => {
		controller.abort(new DOMException("Arbitrum authorization state request timed out.", "TimeoutError"));
	}, timeoutMs);
	try {
		const config = getCctpDepositConfig(env === "Testnet");
		const request = (id: number, method: string, params: unknown[]) =>
			fetchArbitrumJsonRpc({
				fetchImpl,
				rpcUrl: config.rpcUrl,
				request: { jsonrpc: "2.0", id, method, params },
				signal: controller.signal,
			});
		const latestBlock = readRpcBlock(
			rejectJsonRpcError(await request(1, "eth_getBlockByNumber", ["latest", false])),
			1,
		);
		const authorizationStateResult = readJsonRpcResult(
			rejectJsonRpcError(
				await request(2, "eth_call", [
					{
						to: config.usdc,
						data: encodeFunctionData({
							abi: USDC_EIP3009_AUTHORIZATION_ABI,
							functionName: "authorizationState",
							args: [owner, authNonce],
						}),
					},
					numberToHex(latestBlock.number),
				]),
			),
			2,
		);
		if (typeof authorizationStateResult !== "string" || !ABI_BOOL_WORD_PATTERN.test(authorizationStateResult)) {
			throw new ArbitrumCctpSourceReceiptError("Arbitrum USDC authorization state response is malformed.");
		}
		return { used: authorizationStateResult.endsWith("1"), latestBlockTimestamp: latestBlock.timestamp };
	} finally {
		clearTimeout(timeout);
		signal?.removeEventListener("abort", handleAbort);
	}
}

export function saveCctpSponsoredAuthorizationIntent(
	input: SaveCctpSponsoredAuthorizationIntentInput,
	options: CctpDepositTrackingStorageOptions = {},
): CctpSponsoredAuthorizationIntent {
	const nowMs = getNowMs(options.nowMs);
	const storage = getStorage(options.storage);
	const owner = normalizeOwner(input.owner);
	if (readCctpSponsoredAuthorizationIntent(input.env, owner, { storage, nowMs })) {
		throw new CctpDepositTrackingPersistenceError(
			"An unresolved CCTP sponsored authorization already exists for this account.",
		);
	}
	const validBefore = normalizeAuthorizationValidBefore(input.validBefore);
	if (validBefore <= Math.floor(nowMs / 1000)) {
		throw new CctpDepositTrackingPersistenceError("CCTP sponsored authorization is already expired.");
	}
	const intent = normalizeSponsoredAuthorizationIntent(
		{
			amount: input.amount,
			authNonce: normalizeHash(input.authNonce, "CCTP authorization nonce"),
			createdAt: input.createdAt ?? nowMs,
			env: input.env,
			owner,
			status: "submission-unresolved",
			validBefore,
			version: CCTP_SPONSORED_AUTHORIZATION_INTENT_VERSION,
		},
		input.env,
		owner,
		nowMs,
	);
	writeSponsoredAuthorizationIntent(storage, getCctpSponsoredAuthorizationIntentStorageKey(input.env, owner), intent);
	return intent;
}

export function removeCctpSponsoredAuthorizationIntent(
	env: CctpDepositEnvironment,
	owner: string,
	authNonce: string,
	options: CctpDepositTrackingStorageOptions = {},
): void {
	const nowMs = getNowMs(options.nowMs);
	const storage = getStorage(options.storage);
	const normalizedOwner = normalizeOwner(owner);
	const normalizedAuthNonce = normalizeHash(authNonce, "CCTP authorization nonce");
	const intent = readCctpSponsoredAuthorizationIntent(env, normalizedOwner, { storage, nowMs });
	if (intent === null) return;
	if (intent.authNonce !== normalizedAuthNonce) {
		throw new CctpDepositTrackingPersistenceError(
			"CCTP sponsored authorization does not match the unresolved submission.",
		);
	}
	removeTrackingRecordStorageKey(storage, getCctpSponsoredAuthorizationIntentStorageKey(env, normalizedOwner));
}

/**
 * Removes the stored authorization intent inside the owner's funds-action lock, the lock under which a deposit writes a
 * new intent, so a removal decided from a receipt or a recovery poll cannot delete an intent another tab saved after the
 * nonce comparison. A lock that cannot be taken, or storage that cannot be updated, keeps the intent: the deposit gate
 * then settles it from Arbitrum's evidence before it signs anything new.
 */
export async function removeCctpSponsoredAuthorizationIntentUnderFundsLock(
	env: CctpDepositEnvironment,
	owner: string,
	authNonce: string,
	options: CctpDepositTrackingStorageOptions = {},
): Promise<boolean> {
	try {
		await runWithFundsActionLock(env, owner, async () => {
			removeCctpSponsoredAuthorizationIntent(env, owner, authNonce, options);
		});
		return true;
	} catch {
		return false;
	}
}

export function getCctpDepositTrackingStorageSnapshot(env: CctpDepositEnvironment, owner: string): string {
	const storage = getStorage(undefined);
	const keyPrefix = `${getCctpDepositTrackingStorageKey(env, owner)}:`;
	try {
		return getStorageKeys(storage)
			.filter((key) => key.startsWith(keyPrefix))
			.sort()
			.map((key) => `${key}=${storage.getItem(key) ?? ""}`)
			.join("\n");
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking storage is unavailable.", { cause });
	}
}

export function subscribeCctpDepositTrackingRecords(
	env: CctpDepositEnvironment,
	owner: string,
	onStoreChange: () => void,
): () => void {
	if (typeof window === "undefined") return () => undefined;
	const keyPrefix = `${getCctpDepositTrackingStorageKey(env, owner)}:`;
	const handleStorage = (event: StorageEvent) => {
		if (event.key === null || event.key.startsWith(keyPrefix)) onStoreChange();
	};
	const handleLocalChange = (event: Event) => {
		const key = (event as CustomEvent<{ key?: unknown }>).detail?.key;
		if (typeof key === "string" && key.startsWith(keyPrefix)) onStoreChange();
	};

	window.addEventListener("storage", handleStorage);
	window.addEventListener(CCTP_DEPOSIT_TRACKING_CHANGE_EVENT, handleLocalChange);
	return () => {
		window.removeEventListener("storage", handleStorage);
		window.removeEventListener(CCTP_DEPOSIT_TRACKING_CHANGE_EVENT, handleLocalChange);
	};
}

export function assertCctpDepositTrackingStorageWritable(
	env: CctpDepositEnvironment,
	owner: string,
	options: Pick<CctpDepositTrackingStorageOptions, "storage"> = {},
): void {
	const storage = getStorage(options.storage);
	const probeKey = `${CCTP_DEPOSIT_TRACKING_PROBE_PREFIX}:${env.toLowerCase()}:${normalizeOwner(owner)}`;
	const probeValue = "writable";
	try {
		storage.setItem(probeKey, probeValue);
		if (storage.getItem(probeKey) !== probeValue) throw new Error("CCTP deposit tracking probe readback failed");
		storage.removeItem(probeKey);
		if (storage.getItem(probeKey) !== null) throw new Error("CCTP deposit tracking probe cleanup failed");
	} catch (cause) {
		try {
			storage.removeItem(probeKey);
		} catch {}
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking storage is unavailable.", { cause });
	}
}

export function readCctpDepositTrackingRecords(
	env: CctpDepositEnvironment,
	owner: string,
	options: CctpDepositTrackingStorageOptions = {},
): CctpDepositTrackingRecord[] {
	const nowMs = getNowMs(options.nowMs);
	const storage = getStorage(options.storage);
	const normalizedOwner = normalizeOwner(owner);
	const keyPrefix = `${getCctpDepositTrackingStorageKey(env, normalizedOwner)}:`;
	let recordKeys: string[];
	try {
		recordKeys = getStorageKeys(storage).filter((key) => key.startsWith(keyPrefix));
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking storage is unavailable.", { cause });
	}

	const records: CctpDepositTrackingRecord[] = [];
	for (const key of recordKeys) {
		try {
			const sourceHash = normalizeHash(key.slice(keyPrefix.length), "Stored CCTP source transaction hash");
			const serialized = storage.getItem(key);
			if (serialized === null) continue;
			const record = normalizeTrackingRecord(JSON.parse(serialized), env, normalizedOwner, nowMs);
			if (record.sourceHash !== sourceHash) throw new Error("CCTP tracking key and source hash mismatch");
			records.push(record);
		} catch (cause) {
			try {
				storage.removeItem(key);
				notifyTrackingChange(key);
			} catch {}
			throw new CctpDepositTrackingPersistenceError(
				"Stored CCTP deposit tracking data is invalid and cannot be trusted.",
				{ cause },
			);
		}
	}

	const activeRecords = records
		.filter((record) => nowMs - record.createdAt < CCTP_DEPOSIT_TRACKING_MAX_AGE_MS)
		.sort(compareTrackingRecords)
		.slice(0, CCTP_DEPOSIT_TRACKING_MAX_RECORDS);
	const activeHashes = new Set(activeRecords.map((record) => record.sourceHash));
	for (const record of records) {
		if (!activeHashes.has(record.sourceHash)) {
			removeTrackingRecordStorageKey(
				storage,
				getCctpDepositTrackingRecordStorageKey(env, normalizedOwner, record.sourceHash),
			);
		}
	}
	removeOrphanedAuthorizationConsumers(storage, env, normalizedOwner, activeHashes);
	return activeRecords;
}

function removeOrphanedAuthorizationConsumers(
	storage: Storage,
	env: CctpDepositEnvironment,
	owner: `0x${string}`,
	activeHashes: ReadonlySet<Hash>,
): void {
	const consumerPrefix = `${CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_STORAGE_PREFIX}:${env.toLowerCase()}:${owner}:`;
	try {
		for (const key of getStorageKeys(storage)) {
			if (key.startsWith(consumerPrefix) && !activeHashes.has(key.slice(consumerPrefix.length) as Hash)) {
				storage.removeItem(key);
			}
		}
	} catch {}
}

export function readCctpDepositAuthorizationConsumer(
	record: CctpDepositTrackingRecord,
	options: Pick<CctpDepositTrackingStorageOptions, "storage"> = {},
): Hash | null {
	if (record.mode !== "direct" || record.authNonce === undefined) return null;
	const storage = getStorage(options.storage);
	const key = getCctpDepositAuthorizationConsumerStorageKey(record.env, record.owner, record.sourceHash);
	let serialized: string | null;
	try {
		serialized = storage.getItem(key);
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking storage is unavailable.", { cause });
	}
	if (serialized === null) return null;
	try {
		return normalizeAuthorizationConsumer(JSON.parse(serialized), record).consumingHash;
	} catch {
		try {
			storage.removeItem(key);
		} catch {}
		return null;
	}
}

export function saveCctpDepositAuthorizationConsumer(
	input: SaveCctpDepositAuthorizationConsumerInput,
	options: CctpDepositTrackingStorageOptions = {},
): CctpDepositAuthorizationConsumer {
	const storage = getStorage(options.storage);
	const sourceHash = normalizeHash(input.sourceHash, "CCTP source transaction hash");
	const record = readCctpDepositTrackingRecords(input.env, input.owner, {
		storage,
		nowMs: options.nowMs,
	}).find((candidate) => candidate.sourceHash === sourceHash);
	if (!record || record.mode !== "direct" || record.authNonce === undefined) {
		throw new CctpDepositTrackingPersistenceError("No external-wallet CCTP deposit authorization is tracked for it.");
	}
	const consumer = normalizeAuthorizationConsumer(
		{
			version: CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_VERSION,
			env: record.env,
			owner: record.owner,
			sourceHash: record.sourceHash,
			authNonce: record.authNonce,
			consumingHash: normalizeHash(input.consumingHash, "CCTP authorization consumer hash"),
		},
		record,
	);
	const key = getCctpDepositAuthorizationConsumerStorageKey(record.env, record.owner, record.sourceHash);
	try {
		const serialized = JSON.stringify(consumer);
		storage.setItem(key, serialized);
		if (storage.getItem(key) !== serialized) throw new Error("CCTP authorization consumer readback failed");
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("Unable to persist CCTP deposit tracking data.", { cause });
	}
	return consumer;
}

function normalizeAuthorizationConsumer(
	value: unknown,
	record: CctpDepositTrackingRecord,
): CctpDepositAuthorizationConsumer {
	if (!isRecord(value)) throw new Error("Expected a CCTP authorization consumer");
	const keys = Object.keys(value).sort();
	if (
		value.version !== CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_VERSION ||
		keys.length !== AUTHORIZATION_CONSUMER_KEYS.length ||
		!keys.every((key, index) => key === AUTHORIZATION_CONSUMER_KEYS[index])
	) {
		throw new Error("Unexpected or unsupported CCTP authorization consumer fields");
	}
	if (
		value.env !== record.env ||
		value.owner !== record.owner ||
		value.sourceHash !== record.sourceHash ||
		value.authNonce !== record.authNonce
	) {
		throw new Error("CCTP authorization consumer does not belong to the tracked deposit");
	}
	const consumingHash = normalizeHash(value.consumingHash, "Stored CCTP authorization consumer hash");
	if (consumingHash !== value.consumingHash || consumingHash === record.sourceHash) {
		throw new Error("Stored CCTP authorization consumer hash is invalid");
	}
	return {
		version: CCTP_DEPOSIT_AUTHORIZATION_CONSUMER_VERSION,
		env: record.env,
		owner: record.owner,
		sourceHash: record.sourceHash,
		authNonce: value.authNonce as Hash,
		consumingHash,
	};
}

export function saveCctpDepositTrackingRecord(
	input: SaveCctpDepositTrackingRecordInput,
	options: CctpDepositTrackingStorageOptions = {},
): CctpDepositTrackingRecord {
	const nowMs = getNowMs(options.nowMs);
	const storage = getStorage(options.storage);
	const record = normalizeTrackingRecord(
		{
			version: CCTP_DEPOSIT_TRACKING_VERSION,
			env: input.env,
			owner: normalizeOwner(input.owner),
			sourceHash: normalizeHash(input.sourceHash, "CCTP source transaction hash"),
			amount: input.amount,
			createdAt: input.createdAt ?? nowMs,
			...getSavedRecordMode(input),
			status: "source-submitted",
		},
		input.env,
		normalizeOwner(input.owner),
		nowMs,
	);
	writeTrackingRecord(
		storage,
		getCctpDepositTrackingRecordStorageKey(input.env, record.owner, record.sourceHash),
		record,
	);
	readCctpDepositTrackingRecords(input.env, record.owner, { storage, nowMs });
	return record;
}

function getSavedRecordMode(input: SaveCctpDepositTrackingRecordInput) {
	if (input.mode === "sponsored") {
		return { mode: "sponsored", authNonce: normalizeHash(input.authNonce, "CCTP authorization nonce") } as const;
	}
	if (input.authNonce === undefined) return { mode: "direct" } as const;
	return {
		mode: "direct",
		authNonce: normalizeHash(input.authNonce, "CCTP authorization nonce"),
		validBefore: normalizeAuthorizationValidBefore(input.validBefore),
		sourceBlock: normalizeBlockNumber(input.sourceBlock),
	} as const;
}

export function removeCctpDepositTrackingRecord(
	env: CctpDepositEnvironment,
	owner: string,
	sourceHash: string,
	options: CctpDepositTrackingStorageOptions = {},
): void {
	const storage = getStorage(options.storage);
	const normalizedOwner = normalizeOwner(owner);
	const normalizedSourceHash = normalizeHash(sourceHash, "CCTP source transaction hash");
	if (options.nowMs !== undefined) getNowMs(options.nowMs);
	removeTrackingRecordStorageKey(
		storage,
		getCctpDepositTrackingRecordStorageKey(env, normalizedOwner, normalizedSourceHash),
	);
	try {
		storage.removeItem(getCctpDepositAuthorizationConsumerStorageKey(env, normalizedOwner, normalizedSourceHash));
	} catch {}
}

function normalizeTrackingRecord(
	value: unknown,
	env: CctpDepositEnvironment,
	owner: `0x${string}`,
	nowMs: number,
): CctpDepositTrackingRecord {
	if (!isRecord(value)) throw new Error("Expected a CCTP deposit tracking record");
	const keys = Object.keys(value).sort();
	const isLegacyDirect =
		value.version === 1 &&
		keys.length === LEGACY_TRACKING_RECORD_KEYS.length &&
		keys.every((key, index) => key === LEGACY_TRACKING_RECORD_KEYS[index]);
	let mode: "direct" | "sponsored";
	if (isLegacyDirect) {
		mode = "direct";
	} else if (value.mode === "direct" || value.mode === "sponsored") {
		mode = value.mode;
	} else {
		throw new Error("Unexpected or unsupported CCTP tracking fields");
	}
	const hasDirectAuthorization = mode === "direct" && "authNonce" in value;
	let expectedKeys = DIRECT_TRACKING_RECORD_KEYS;
	if (mode === "sponsored") expectedKeys = SPONSORED_TRACKING_RECORD_KEYS;
	else if (hasDirectAuthorization) expectedKeys = DIRECT_AUTHORIZED_TRACKING_RECORD_KEYS;
	if (
		!isLegacyDirect &&
		(value.version !== CCTP_DEPOSIT_TRACKING_VERSION ||
			keys.length !== expectedKeys.length ||
			!keys.every((key, index) => key === expectedKeys[index]))
	) {
		throw new Error("Unexpected or unsupported CCTP tracking fields");
	}
	if (value.env !== env) throw new Error("CCTP tracking environment mismatch");
	if (value.owner !== owner) throw new Error("CCTP tracking owner mismatch");
	if (value.status !== "source-submitted") throw new Error("Invalid CCTP tracking status");
	if (!isPositiveDecimal(value.amount)) throw new Error("Invalid CCTP tracking amount");
	if (
		typeof value.createdAt !== "number" ||
		!Number.isSafeInteger(value.createdAt) ||
		value.createdAt <= 0 ||
		value.createdAt > nowMs + MAX_FUTURE_CLOCK_SKEW_MS
	) {
		throw new Error("Invalid CCTP tracking timestamp");
	}
	const sourceHash = normalizeHash(value.sourceHash, "Stored CCTP source transaction hash");
	if (sourceHash !== value.sourceHash) throw new Error("Stored CCTP source transaction hash must be normalized");
	const commonRecord = {
		version: CCTP_DEPOSIT_TRACKING_VERSION,
		env,
		owner,
		sourceHash,
		amount: value.amount,
		createdAt: value.createdAt,
		status: "source-submitted",
	} as const;
	if (mode === "direct" && !hasDirectAuthorization) return { ...commonRecord, mode };
	const authNonce = normalizeHash(value.authNonce, "Stored CCTP authorization nonce");
	if (authNonce !== value.authNonce) throw new Error("Stored CCTP authorization nonce must be normalized");
	if (mode === "sponsored") return { ...commonRecord, mode, authNonce };
	return {
		...commonRecord,
		mode,
		authNonce,
		validBefore: normalizeAuthorizationValidBefore(value.validBefore),
		sourceBlock: normalizeBlockNumber(value.sourceBlock),
	};
}

function normalizeSponsoredAuthorizationIntent(
	value: unknown,
	env: CctpDepositEnvironment,
	owner: `0x${string}`,
	nowMs: number,
): CctpSponsoredAuthorizationIntent {
	if (!isRecord(value)) throw new Error("Expected a CCTP sponsored authorization intent");
	const keys = Object.keys(value).sort();
	if (
		value.version !== CCTP_SPONSORED_AUTHORIZATION_INTENT_VERSION ||
		keys.length !== SPONSORED_AUTHORIZATION_INTENT_KEYS.length ||
		!keys.every((key, index) => key === SPONSORED_AUTHORIZATION_INTENT_KEYS[index])
	) {
		throw new Error("Unexpected or unsupported CCTP sponsored authorization fields");
	}
	if (value.env !== env) throw new Error("CCTP sponsored authorization environment mismatch");
	if (value.owner !== owner) throw new Error("CCTP sponsored authorization owner mismatch");
	if (value.status !== "submission-unresolved") throw new Error("Invalid CCTP sponsored authorization status");
	if (!isPositiveDecimal(value.amount)) throw new Error("Invalid CCTP sponsored authorization amount");
	if (
		typeof value.createdAt !== "number" ||
		!Number.isSafeInteger(value.createdAt) ||
		value.createdAt <= 0 ||
		value.createdAt > nowMs + MAX_FUTURE_CLOCK_SKEW_MS
	) {
		throw new Error("Invalid CCTP sponsored authorization timestamp");
	}
	const validBefore = normalizeAuthorizationValidBefore(value.validBefore);
	const authNonce = normalizeHash(value.authNonce, "Stored CCTP authorization nonce");
	if (authNonce !== value.authNonce) throw new Error("Stored CCTP authorization nonce must be normalized");
	return {
		version: CCTP_SPONSORED_AUTHORIZATION_INTENT_VERSION,
		env,
		owner,
		authNonce,
		amount: value.amount,
		validBefore,
		createdAt: value.createdAt,
		status: "submission-unresolved",
	};
}

function normalizeAuthorizationValidBefore(value: unknown): number {
	if (typeof value === "bigint") {
		if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
			throw new Error("Invalid CCTP sponsored authorization expiry");
		}
		return Number(value);
	}
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
		throw new Error("Invalid CCTP sponsored authorization expiry");
	}
	return value;
}

function normalizeBlockNumber(value: unknown): number {
	const blockNumber = typeof value === "bigint" ? Number(value) : value;
	if (typeof blockNumber !== "number" || !Number.isSafeInteger(blockNumber) || blockNumber < 0) {
		throw new Error("Invalid CCTP source block number");
	}
	return blockNumber;
}

function writeSponsoredAuthorizationIntent(
	storage: Storage,
	key: string,
	intent: CctpSponsoredAuthorizationIntent,
): void {
	try {
		const serialized = JSON.stringify(intent);
		storage.setItem(key, serialized);
		if (storage.getItem(key) !== serialized) throw new Error("CCTP sponsored authorization readback failed");
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("Unable to persist CCTP sponsored authorization data.", {
			cause,
		});
	}
	notifyTrackingChange(key);
}

function writeTrackingRecord(storage: Storage, key: string, record: CctpDepositTrackingRecord): void {
	try {
		const serialized = JSON.stringify(record);
		storage.setItem(key, serialized);
		if (storage.getItem(key) !== serialized) throw new Error("CCTP deposit tracking readback failed");
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("Unable to persist CCTP deposit tracking data.", { cause });
	}
	notifyTrackingChange(key);
}

function removeTrackingRecordStorageKey(storage: Storage, key: string): void {
	try {
		storage.removeItem(key);
		if (storage.getItem(key) !== null) throw new Error("CCTP deposit tracking removal readback failed");
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("Unable to persist CCTP deposit tracking data.", { cause });
	}
	notifyTrackingChange(key);
}

function notifyTrackingChange(key: string): void {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new CustomEvent(CCTP_DEPOSIT_TRACKING_CHANGE_EVENT, { detail: { key } }));
}

function getStorageKeys(storage: Storage): string[] {
	const keys: string[] = [];
	for (let index = 0; index < storage.length; index += 1) {
		const key = storage.key(index);
		if (key !== null) keys.push(key);
	}
	return keys;
}

function compareTrackingRecords(left: CctpDepositTrackingRecord, right: CctpDepositTrackingRecord): number {
	if (left.createdAt !== right.createdAt) return right.createdAt - left.createdAt;
	return left.sourceHash.localeCompare(right.sourceHash);
}

function getStorage(storage: Storage | undefined): Storage {
	if (storage) return storage;
	try {
		if (typeof window === "undefined") throw new Error("Window is unavailable");
		return window.localStorage;
	} catch (cause) {
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking storage is unavailable.", { cause });
	}
}

function getNowMs(nowMs: number | undefined): number {
	const value = nowMs ?? Date.now();
	if (!Number.isSafeInteger(value) || value <= 0) {
		throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking time is invalid.");
	}
	return value;
}

function normalizeOwner(owner: string): `0x${string}` {
	if (!isAddress(owner)) throw new CctpDepositTrackingPersistenceError("CCTP deposit tracking owner is invalid.");
	return owner.toLowerCase() as `0x${string}`;
}

function normalizeHash(value: unknown, label: string): Hash {
	if (typeof value !== "string" || !BYTES_32_PATTERN.test(value)) {
		throw new CircleCctpDepositTrackingError(`${label} must be a 32-byte hexadecimal value.`);
	}
	return value.toLowerCase() as Hash;
}

function isPositiveDecimal(value: unknown): value is string {
	return (
		typeof value === "string" && value.length <= 128 && POSITIVE_DECIMAL_PATTERN.test(value) && /[1-9]/.test(value)
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

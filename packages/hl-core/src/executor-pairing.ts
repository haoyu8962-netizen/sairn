import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { DraftNetwork } from "./market-ids.ts";

export const EXECUTOR_AGENT_NAME = "sairn-ai";
export const EXECUTOR_APPROVAL_DAYS = { mainnet: 7, testnet: 30 } as const;
/** How long an account code and a connection request are accepted. */
export const EXECUTOR_CODE_LIFETIME_MS = 600_000;
const CLOCK_SKEW_MS = 30_000;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const ZERO = "0x0000000000000000000000000000000000000000";

/** A short-lived public account hint, never an authorization. The site still verifies the selected signer in v1. */
export function createExecutorAccountCode(network: DraftNetwork, owner: string, issuedAt: number): string {
	const address = owner.toLowerCase();
	if (
		(network !== "mainnet" && network !== "testnet") ||
		!ADDRESS.test(address) ||
		address === ZERO ||
		!Number.isSafeInteger(issuedAt + EXECUTOR_CODE_LIFETIME_MS) ||
		issuedAt <= 0
	)
		throw new RangeError("Invalid account code");
	const text = `sairn-account:1:${network}:${issuedAt}:${address}`;
	return `${text}:${bytesToHex(sha256(utf8ToBytes(text))).slice(0, 24)}`;
}

export function readExecutorAccountCode(code: string, network: DraftNetwork, now: number): string | null {
	if (code.length > 120 || !Number.isSafeInteger(now)) return null;
	const [, , , timestamp, address] = code.split(":");
	const issuedAt = Number(timestamp);
	if (!address || issuedAt > now + CLOCK_SKEW_MS || now >= issuedAt + EXECUTOR_CODE_LIFETIME_MS) return null;
	try {
		return createExecutorAccountCode(network, address, issuedAt) === code ? address : null;
	} catch {
		return null;
	}
}

export interface ExecutorPairingInput {
	request: string;
	check: string;
}

/** Public copy check only. Anyone can make a matching pair. Compare both full addresses on the user's own devices. */
export function createExecutorPairing(
	network: DraftNetwork,
	owner: string,
	agent: string,
	issuedAt: number,
): ExecutorPairingInput {
	const account = owner.toLowerCase();
	const address = agent.toLowerCase();
	if (
		(network !== "mainnet" && network !== "testnet") ||
		!ADDRESS.test(account) ||
		!ADDRESS.test(address) ||
		account === address ||
		account === ZERO ||
		address === ZERO ||
		!Number.isSafeInteger(issuedAt) ||
		issuedAt <= 0 ||
		!Number.isSafeInteger(issuedAt + EXECUTOR_CODE_LIFETIME_MS)
	)
		throw new RangeError("Invalid executor pairing");
	const prefix = `${EXECUTOR_AGENT_NAME}:1:${network}:${issuedAt}:${address}`;
	const digest = bytesToHex(sha256(utf8ToBytes(`${prefix}:${account}`)));
	return { request: `${prefix}:${digest.slice(0, 24)}`, check: digest.slice(24, 32) };
}

/** Derive the expected request from the selected account and network, never switch either based on input. */
export function readExecutorPairing(
	input: ExecutorPairingInput,
	network: DraftNetwork,
	owner: string,
	now: number,
): { address: string; expiresAt: number } | null {
	if (input.request.length > 112 || !/^[0-9a-f]{8}$/i.test(input.check) || !Number.isSafeInteger(now)) return null;
	const [, , , timestamp, address] = input.request.split(":");
	const issuedAt = Number(timestamp);
	const expiresAt = issuedAt + EXECUTOR_CODE_LIFETIME_MS;
	if (!address || issuedAt > now + CLOCK_SKEW_MS || now >= expiresAt) return null;
	try {
		const expected = createExecutorPairing(network, owner, address, issuedAt);
		if (input.request !== expected.request || input.check.toLowerCase() !== expected.check) return null;
		return { address, expiresAt };
	} catch {
		return null;
	}
}

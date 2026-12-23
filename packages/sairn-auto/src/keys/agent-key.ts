import { closeSync, fsyncSync, openSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generatePrivateKey, type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { readTextIfPresent, syncDirectory } from "../journal/directory.ts";

/**
 * The keys that this computer made for the executor. Each lies in a file of its own that is named after its address, so
 * that a file can neither be taken for another key's nor name an address it cannot sign for. No error of this module
 * says anything about what is in a file.
 */

const FILE_NAME = /^agent-(0x[0-9a-f]{40})\.key$/;
const KEY_TEXT = /^0x[0-9a-f]{64}\n?$/;

export class KeyFileError extends Error {
	constructor(agent: string) {
		super(`The key file of ${agent} does not hold that agent's key.`);
		this.name = "KeyFileError";
	}
}

function keyPath(directory: string, agent: string): string {
	return join(directory, `agent-${agent}.key`);
}

/** Null when this computer does not have it. */
export function readAgentKey(directory: string, agent: string): PrivateKeyAccount | null {
	const text = readTextIfPresent(keyPath(directory, agent));
	if (text === null) return null;
	if (!KEY_TEXT.test(text)) throw new KeyFileError(agent);
	let account: PrivateKeyAccount;
	try {
		account = privateKeyToAccount(text.trim() as `0x${string}`);
	} catch {
		throw new KeyFileError(agent);
	}
	if (account.address.toLowerCase() !== agent) throw new KeyFileError(agent);
	return account;
}

/** The addresses of all keys in the directory. */
export function listAgents(directory: string): string[] {
	return readdirSync(directory).flatMap((name) => FILE_NAME.exec(name)?.[1] ?? []);
}

/** The ones that no authorization uses. */
export function findUnusedKeys(directory: string, used: { agent: string } | null): string[] {
	return listAgents(directory).filter((agent) => agent !== used?.agent);
}

/** Makes a new key and returns its address once the key is on the disk for certain. */
export function createAgentKey(directory: string): string {
	const key = generatePrivateKey();
	const agent = privateKeyToAccount(key).address.toLowerCase();
	const descriptor = openSync(keyPath(directory, agent), "wx", 0o600);
	try {
		writeFileSync(descriptor, `${key}\n`);
		fsyncSync(descriptor);
	} finally {
		closeSync(descriptor);
	}
	syncDirectory(directory);
	return agent;
}

export function deleteAgentKey(directory: string, agent: string): void {
	unlinkSync(keyPath(directory, agent));
	syncDirectory(directory);
}

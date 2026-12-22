// @vitest-environment jsdom

import { HttpRequestError, type IRequestTransport } from "@nktkas/hyperliquid";
import { AbstractWalletError } from "@nktkas/hyperliquid/signing";
import { createExchangeClient } from "@sairn/hl-react/clients";
import {
	ExchangeRequestInvalidatedError,
	unwrapExchangeSignerGuardError,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isExchangeSignerFailureBeforeSending } from "@/lib/errors/action-error";
import { createOwnerSignerClient } from "../../../../../packages/hl-react/src/signing/owner-signer-client";

/**
 * Pins the SDK order the Vault and Staking release rests on (ADR 0058 decision 4, 2026-12-17): a failure of the
 * wallet's address read, chain-id read or signature reaches the caller as an outer `AbstractWalletError` and the
 * exchange endpoint is never called; a failure of the transport never does. An SDK upgrade that sends before it
 * signs, retries, or wraps transport errors breaks these cases.
 */

const ACCOUNT = privateKeyToAccount(`0x${"0".repeat(63)}b`);
const VAULT = "0x3333333333333333333333333333333333333333";
const VALIDATOR = "0x4444444444444444444444444444444444444444";

type Client = ReturnType<typeof createExchangeClient>;
type Failure = "getAddresses" | "getChainId" | "signTypedData" | "malformedSignature";

const METHODS = [
	{
		name: "vaultTransfer",
		userSigned: false,
		run: (c: Client) => c.vaultTransfer({ vaultAddress: VAULT, isDeposit: true, usd: 1_000_000 }),
	},
	{ name: "cDeposit", userSigned: true, run: (c: Client) => c.cDeposit({ wei: 100_000_000 }) },
	{ name: "cWithdraw", userSigned: true, run: (c: Client) => c.cWithdraw({ wei: 100_000_000 }) },
	{
		name: "tokenDelegate",
		userSigned: true,
		run: (c: Client) => c.tokenDelegate({ validator: VALIDATOR, wei: 100_000_000, isUndelegate: false }),
	},
] as const;

function wallet(failure?: Failure) {
	return {
		getAddresses: async () => {
			if (failure === "getAddresses") throw Object.assign(new Error("Disconnected"), { code: 4900 });
			return [ACCOUNT.address];
		},
		getChainId: async () => {
			if (failure === "getChainId") throw Object.assign(new Error("Disconnected"), { code: 4900 });
			return 42_161;
		},
		signTypedData: async (typedData: Parameters<typeof ACCOUNT.signTypedData>[0]) => {
			if (failure === "signTypedData") throw new Error("Embedded wallet iframe timed out");
			if (failure === "malformedSignature") return "0x1234" as `0x${string}`;
			return ACCOUNT.signTypedData(typedData);
		},
	};
}

function countingTransport(fail?: () => Error) {
	const request = vi.fn(async (endpoint: string) => {
		if (endpoint === "exchange" && fail) throw fail();
		return { status: "ok", response: { type: "default" } };
	});
	return { transport: { isTestnet: false, request } as unknown as IRequestTransport, request };
}

function clients(failure: Failure | undefined, transport: IRequestTransport) {
	const owner = createOwnerSignerClient(
		{ ownerAddress: ACCOUNT.address, wallet: wallet(failure), assertCurrent: () => {} },
		false,
		transport,
	);
	if (!owner) throw new Error("Missing owner client");
	return {
		external: createExchangeClient(wallet(failure) as never, false, undefined, transport),
		owner,
	};
}

async function outcome(pending: Promise<unknown>): Promise<unknown> {
	return pending.then(undefined, unwrapExchangeSignerGuardError).then(
		() => {
			throw new Error("expected a rejection");
		},
		(error: unknown) => error,
	);
}

function exchangeCalls(request: ReturnType<typeof countingTransport>["request"]): number {
	return request.mock.calls.filter(([endpoint]) => endpoint === "exchange").length;
}

describe("a wallet failure is reported as AbstractWalletError before any exchange call", () => {
	beforeAll(() => {
		Object.defineProperty(window.navigator, "locks", {
			configurable: true,
			value: {
				request(name: string, options: unknown, maybeCallback?: (lock: Lock | null) => unknown) {
					const callback = (typeof options === "function" ? options : maybeCallback) as (lock: Lock | null) => unknown;
					return Promise.resolve(callback({ name, mode: "exclusive" } as Lock));
				},
			},
		});
	});

	beforeEach(() => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new TypeError("network disabled in tests");
			}),
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const cases = METHODS.flatMap((method) =>
		(["getAddresses", "getChainId", "signTypedData", "malformedSignature"] as const)
			.filter((failure) => failure !== "getChainId" || method.userSigned)
			.flatMap((failure) => (["external", "owner"] as const).map((kind) => [method.name, failure, kind] as const)),
	);

	it.each(cases)("%s with a failing %s (%s signer)", async (name, failure, kind) => {
		const method = METHODS.find((entry) => entry.name === name);
		if (!method) throw new Error(`Unknown method ${name}`);
		const { transport, request } = countingTransport();
		const error = await outcome(method.run(clients(failure, transport)[kind]));

		expect(exchangeCalls(request)).toBe(0);
		if (kind === "owner" && failure === "getAddresses") {
			// The owner client reports an unreadable owner as an identity drop, also before any exchange call.
			expect(error).toBeInstanceOf(ExchangeRequestInvalidatedError);
			return;
		}
		expect((error as Error).name).toBe("AbstractWalletError");
		expect(isExchangeSignerFailureBeforeSending(error)).toBe(true);
	});

	it.each(
		METHODS.flatMap((method) =>
			(["external", "owner"] as const).flatMap((kind) =>
				[
					["an HTTP error caused by the wallet wrapper", () => new HttpRequestError({ cause: walletWrapper() })],
					["a plain error caused by the wallet wrapper", () => new Error("send failed", { cause: walletWrapper() })],
					["a network error that names the wrapper", () => new TypeError("AbstractWalletError: Failed to fetch")],
				].map(([label, fail]) => [method.name, kind, label, fail] as const),
			),
		),
	)("%s (%s signer) keeps the transport's own error when the transport throws %s", async (name, kind, _label, fail) => {
		const method = METHODS.find((entry) => entry.name === name);
		if (!method) throw new Error(`Unknown method ${name}`);
		const { transport, request } = countingTransport(fail as () => Error);
		const error = await outcome(method.run(clients(undefined, transport)[kind]));

		expect(exchangeCalls(request)).toBe(1);
		expect((error as Error).name).not.toBe("AbstractWalletError");
		expect(isExchangeSignerFailureBeforeSending(error)).toBe(false);
	});
});

function walletWrapper() {
	return new AbstractWalletError("Failed to sign the typed data using the wallet", { cause: new Error("Timed out") });
}

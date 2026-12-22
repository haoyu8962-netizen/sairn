// @vitest-environment jsdom

import { AbstractWalletError, HttpRequestError, HttpTransport, type IRequestTransport } from "@nktkas/hyperliquid";
import { createExchangeClient } from "@sairn/hl-react/clients";
import {
	ExchangeActionDeadlineError,
	ExchangeRequestInvalidatedError,
	unwrapExchangeSignerGuardError,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
	isExchangeRequestHandedToTransportError,
	isExchangeRequestNotSentError,
	isExchangeRequestStoppedBeforeSending,
} from "@/lib/errors/action-error";
import { createOwnerSignerClient } from "../../../../../packages/hl-react/src/signing/owner-signer-client";

const ACCOUNT = privateKeyToAccount(`0x${"0".repeat(63)}9`);
const DESTINATION = "0x2222222222222222222222222222222222222222";

function caught(promise: Promise<unknown>): Promise<unknown> {
	return promise.then(
		() => {
			throw new Error("expected a rejection");
		},
		(error: unknown) => error,
	);
}

function unwrapped(error: unknown): unknown {
	try {
		unwrapExchangeSignerGuardError(error);
	} catch (thrown) {
		return thrown;
	}
	throw new Error("unwrapExchangeSignerGuardError must throw");
}

function countingTransport() {
	const request = vi.fn(async (_endpoint: string) => ({ status: "ok", response: { type: "default" } }));
	return { transport: { isTestnet: false, request } as unknown as IRequestTransport, request };
}

function exchangeCalls(request: ReturnType<typeof countingTransport>["request"]): number {
	return request.mock.calls.filter(([endpoint]) => endpoint === "exchange").length;
}

describe("unwrapExchangeSignerGuardError (ADR 0058 decision 4)", () => {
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

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it.each([
		["an identity change", () => new ExchangeRequestInvalidatedError("after-signature")],
		["a deadline", () => new ExchangeActionDeadlineError()],
	])("keeps a transport abort whose reason is %s once fetch was called", async (_label, reason) => {
		let fetchCalls = 0;
		vi.stubGlobal("fetch", (_url: unknown, init: RequestInit) => {
			fetchCalls += 1;
			return new Promise((_resolve, reject) => {
				init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
			});
		});
		const controller = new AbortController();
		const pending = caught(
			new HttpTransport({ isTestnet: true })
				.request("exchange", { action: {} }, controller.signal)
				.then(undefined, unwrapExchangeSignerGuardError),
		);
		await vi.waitFor(() => expect(fetchCalls).toBe(1));
		const abortReason = reason();
		controller.abort(abortReason);

		const error = await pending;
		expect(error).toBeInstanceOf(HttpRequestError);
		expect((error as HttpRequestError).cause).toBe(abortReason);
		expect(isExchangeRequestNotSentError(error)).toBe(false);
		expect(isExchangeRequestStoppedBeforeSending(error)).toBe(false);
		expect(isExchangeRequestHandedToTransportError(error)).toBe(true);
	});

	it("keeps the outer after-signature phase when the owner transport drops the request", async () => {
		let signed = false;
		let checksAfterSignature = 0;
		let armed = false;
		const owner = {
			ownerAddress: ACCOUNT.address,
			wallet: {
				getAddresses: async () => {
					// The first check after the signature runs inside the signer; the second one is the transport's.
					if (signed) {
						checksAfterSignature += 1;
						armed = checksAfterSignature >= 2;
					}
					return [ACCOUNT.address];
				},
				getChainId: async () => 42_161,
				signTypedData: async (typedData: Parameters<typeof ACCOUNT.signTypedData>[0]) => {
					const signature = await ACCOUNT.signTypedData(typedData);
					signed = true;
					return signature;
				},
			},
			assertCurrent: () => {
				if (armed) throw new ExchangeRequestInvalidatedError();
			},
		};
		const { transport, request } = countingTransport();
		const client = createOwnerSignerClient(owner as never, false, transport);
		if (!client) throw new Error("Missing owner client");

		const error = await caught(
			client.withdraw3({ destination: DESTINATION, amount: "1" }).then(undefined, unwrapExchangeSignerGuardError),
		);

		expect(armed).toBe(true);
		expect(error).toBeInstanceOf(ExchangeRequestInvalidatedError);
		expect((error as ExchangeRequestInvalidatedError).phase).toBe("after-signature");
		expect(exchangeCalls(request)).toBe(0);
	});

	it("still surfaces a guard error that the SDK wrapped as the signer's failure", async () => {
		const owner = {
			ownerAddress: ACCOUNT.address,
			wallet: {
				getAddresses: async () => [ACCOUNT.address],
				getChainId: async () => 42_161,
				signTypedData: (typedData: Parameters<typeof ACCOUNT.signTypedData>[0]) => ACCOUNT.signTypedData(typedData),
			},
			assertCurrent: () => {
				throw new ExchangeRequestInvalidatedError();
			},
		};
		const owned = countingTransport();
		const ownerClient = createOwnerSignerClient(owner as never, false, owned.transport);
		if (!ownerClient) throw new Error("Missing owner client");
		const raw = await caught(ownerClient.withdraw3({ destination: DESTINATION, amount: "1" }));
		expect((raw as Error).name).toBe("AbstractWalletError");
		const invalidated = unwrapped(raw);
		expect(invalidated).toBeInstanceOf(ExchangeRequestInvalidatedError);
		expect((invalidated as ExchangeRequestInvalidatedError).phase).toBe("before-signature");
		expect(exchangeCalls(owned.request)).toBe(0);

		const expired = {
			current: { queuedAt: Date.now() - 20_000, queuedAtMonotonic: performance.now() - 20_000, deadlineMs: 15_000 },
		};
		const late = countingTransport();
		const wallet = {
			getAddresses: async () => [ACCOUNT.address],
			getChainId: async () => 42_161,
			signTypedData: vi.fn((typedData: Parameters<typeof ACCOUNT.signTypedData>[0]) =>
				ACCOUNT.signTypedData(typedData),
			),
		};
		const lateClient = createExchangeClient(wallet as never, false, undefined, late.transport, expired);
		const lateRaw = await caught(lateClient.withdraw3({ destination: DESTINATION, amount: "1" }));
		expect((lateRaw as Error).name).toBe("AbstractWalletError");
		expect(unwrapped(lateRaw)).toBeInstanceOf(ExchangeActionDeadlineError);
		expect(wallet.signTypedData).not.toHaveBeenCalled();
		expect(exchangeCalls(late.request)).toBe(0);
	});

	it("never lifts a wallet wrapper out of another error, and keeps a wrapper whose cause is not a guard error", () => {
		const walletFailure = new AbstractWalletError("Failed to sign the typed data using the wallet", {
			cause: new ExchangeRequestInvalidatedError("before-signature"),
		});
		const plain = new Error("request failed", { cause: walletFailure });
		const http = new HttpRequestError({ detail: "Request aborted", cause: walletFailure });
		expect(unwrapped(plain)).toBe(plain);
		expect(unwrapped(http)).toBe(http);

		const timeout = new AbstractWalletError("Failed to sign the typed data using the wallet", {
			cause: new Error("Timed out"),
		});
		expect(unwrapped(timeout)).toBe(timeout);
	});
});

import { HttpRequestError, TransportError, WebSocketRequestError } from "@nktkas/hyperliquid";
import { AbstractWalletError } from "@nktkas/hyperliquid/signing";
import { WalletAccountMismatchError } from "@sairn/hl-react";
import { UserRejectedRequestError } from "viem";
import { describe, expect, it } from "vitest";
import type { StakingActionSubmission } from "../domain/staking";
import {
	assertStakingActionPreflight,
	buildStakingExchangeParameters,
	classifyStakingActionError,
	createStakingIdentityKey,
	decideStakingActionError,
	StakingActionPreflightError,
} from "../use-staking-actions";

const VALIDATOR = "0x1111111111111111111111111111111111111111" as const;
const SIGNER = "0x2222222222222222222222222222222222222222" as const;

function submission(
	kind: StakingActionSubmission["request"]["kind"],
	overrides: Partial<StakingActionSubmission["request"]> = {},
): StakingActionSubmission {
	return {
		request: {
			kind,
			maxAmount: "10",
			...(kind === "delegate" || kind === "undelegate" ? { validator: VALIDATOR } : {}),
			...overrides,
		},
		amount: "2",
		wei: 200_000_000,
	};
}

function validator(overrides: Record<string, unknown> = {}) {
	return {
		validator: VALIDATOR,
		signer: SIGNER,
		name: "Validator",
		description: "Verified fixture",
		nRecentBlocks: 100,
		stake: 100_000_000,
		isJailed: false,
		unjailableAfter: null,
		isActive: true,
		commission: "0.03",
		stats: [
			["day", { uptimeFraction: "1", predictedApr: "0.02", nSamples: 10 }],
			["week", { uptimeFraction: "1", predictedApr: "0.03", nSamples: 70 }],
			["month", { uptimeFraction: "1", predictedApr: "0.04", nSamples: 300 }],
		],
		...overrides,
	};
}

describe("staking action safety", () => {
	it("requires a fresh exact Spot balance for cDeposit", () => {
		expect(() =>
			assertStakingActionPreflight(submission("cDeposit"), {
				spot: { balances: [{ coin: "HYPE", token: 150, total: "2", hold: "0" }] },
			}),
		).not.toThrow();
		expect(() =>
			assertStakingActionPreflight(submission("cDeposit"), {
				spot: { balances: [{ coin: "HYPE", token: 150, total: "1.99999999", hold: "0" }] },
			}),
		).toThrow(StakingActionPreflightError);
	});

	it("fails closed at five pending cWithdraw operations and on insufficient staking availability", () => {
		expect(() =>
			assertStakingActionPreflight(submission("cWithdraw"), {
				summary: { delegated: "5", undelegated: "2", totalPendingWithdrawal: "1", nPendingWithdrawals: 4 },
			}),
		).not.toThrow();
		expect(() =>
			assertStakingActionPreflight(submission("cWithdraw"), {
				summary: { delegated: "5", undelegated: "2", totalPendingWithdrawal: "1", nPendingWithdrawals: 5 },
			}),
		).toThrow(StakingActionPreflightError);
		expect(() =>
			assertStakingActionPreflight(submission("cWithdraw"), {
				summary: { delegated: "5", undelegated: "1.99", totalPendingWithdrawal: "1", nPendingWithdrawals: 0 },
			}),
		).toThrow(StakingActionPreflightError);
	});

	it("requires an active non-jailed validator and fresh staking availability for delegation", () => {
		const ready = {
			summary: { delegated: "5", undelegated: "2", totalPendingWithdrawal: "0", nPendingWithdrawals: 0 },
			delegations: [],
			validators: [validator()],
		};
		expect(() => assertStakingActionPreflight(submission("delegate"), ready)).not.toThrow();
		expect(() =>
			assertStakingActionPreflight(submission("delegate"), {
				...ready,
				validators: [validator({ isJailed: true })],
			}),
		).toThrow(StakingActionPreflightError);
	});

	it("requires an exact unlocked delegation before undelegating", () => {
		const snapshot = {
			delegations: [{ validator: VALIDATOR, amount: "2", lockedUntilTimestamp: 999 }],
			validators: [validator()],
		};
		expect(() => assertStakingActionPreflight(submission("undelegate"), snapshot, 1_000)).not.toThrow();
		expect(() =>
			assertStakingActionPreflight(
				submission("undelegate"),
				{ ...snapshot, delegations: [{ validator: VALIDATOR, amount: "2", lockedUntilTimestamp: 1_001 }] },
				1_000,
			),
		).toThrow(StakingActionPreflightError);
	});

	it("clears only deterministic post-preflight errors and treats every other post-dispatch failure as unknown", () => {
		expect(classifyStakingActionError(new Error("provider unavailable"), false)).toBe("preflight");
		expect(classifyStakingActionError({ code: 4001 }, true)).toBe("rejected");
		const wrappedRejection = new Error("Failed to sign the typed data using the wallet", {
			cause: { code: 4001, message: "User rejected the request" },
		});
		wrappedRejection.name = "AbstractWalletError";
		expect(classifyStakingActionError(wrappedRejection, true)).toBe("rejected");
		expect(classifyStakingActionError(new Error("Request rejected by user"), true)).toBe("rejected");
		expect(classifyStakingActionError(new Error("You rejected the request in the wallet"), true)).toBe("rejected");
		expect(classifyStakingActionError(new Error("Request rejected by Hyperliquid"), true)).toBe("unknown");
		const apiError = new Error("bad request");
		apiError.name = "ApiRequestError";
		expect(classifyStakingActionError(apiError, true)).toBe("apiError");
		const validationError = new Error("invalid wei");
		validationError.name = "ValidationError";
		expect(classifyStakingActionError(validationError, true)).toBe("apiError");
		expect(classifyStakingActionError(new Error("transport disconnected"), true)).toBe("unknown");
		const deadlineError = Object.assign(new Error("deadline"), { name: "ExchangeActionDeadlineError" });
		expect(classifyStakingActionError(deadlineError, true)).toBe("preflight");
		expect(decideStakingActionError(deadlineError, true)).toEqual({
			result: "apiError",
			clearMarker: true,
			reconcile: false,
		});
		expect(decideStakingActionError({ code: 4001 }, true)).toEqual({
			result: "rejected",
			clearMarker: true,
			reconcile: false,
		});
		expect(decideStakingActionError(apiError, true)).toEqual({
			result: "apiError",
			clearMarker: true,
			reconcile: false,
		});
		expect(decideStakingActionError(new Error("lost response"), true)).toEqual({
			result: "unknown",
			clearMarker: false,
			reconcile: true,
		});
	});

	it("releases the marker for a signature that recovers to another account, since nothing was sent", () => {
		const mismatch = new WalletAccountMismatchError();
		const wrappedMismatch = new AbstractWalletError("Failed to sign the typed data using the wallet", {
			cause: new WalletAccountMismatchError(),
		});
		for (const error of [mismatch, wrappedMismatch]) {
			expect(classifyStakingActionError(error, true)).toBe("preflight");
			expect(decideStakingActionError(error, true)).toEqual({
				result: "apiError",
				clearMarker: true,
				reconcile: false,
			});
		}
	});

	it("releases the marker for every error raised before the SDK call, also past the SDK boundary", () => {
		const names = [
			"AgentRegistrationPreExecutionGuardTimeoutError",
			"ExchangeActionDeadlineError",
			"ExchangeRequestInvalidatedError",
			"FundsActionFeedbackCause",
			"FundsActionLockTimeoutError",
			"FundsActionLockUnavailableError",
			"LegalActionNotAllowedError",
		];
		for (const name of names) {
			const direct = Object.assign(new Error(name), { name });
			const wrapped = new AbstractWalletError("Failed to sign the typed data using the wallet", { cause: direct });
			for (const error of [direct, wrapped]) {
				expect(classifyStakingActionError(error, true), name).toBe("preflight");
				expect(decideStakingActionError(error, true).clearMarker, name).toBe(true);
			}
		}
	});

	it("keeps the marker when a not-sent error is only the cause of an error that may have been sent", () => {
		const causes = [
			new WalletAccountMismatchError(),
			...["FundsActionLockTimeoutError", "LegalActionNotAllowedError", "ExchangeActionDeadlineError"].map((name) =>
				Object.assign(new Error(name), { name }),
			),
		];
		const errors = causes.flatMap((cause) => [
			new HttpRequestError({ cause }),
			Object.assign(new Error("unverified"), { name: "ExchangeResponseUnverifiedError", cause }),
		]);
		for (const error of errors) {
			expect(classifyStakingActionError(error, true)).toBe("unknown");
			expect(decideStakingActionError(error, true)).toEqual({
				result: "unknown",
				clearMarker: false,
				reconcile: true,
			});
		}
	});

	it("keeps the marker when a sent request's response body reads like a wallet rejection", () => {
		const gateway = new HttpRequestError({
			response: new Response("User rejected the request", { status: 502 }),
			detail: "User rejected the request",
		});
		const client = new HttpRequestError({
			response: new Response("User denied", { status: 400 }),
			detail: "User denied",
		});
		const socket = new WebSocketRequestError("User rejected the request");
		const transport = new TransportError("User denied");
		const unverified = Object.assign(new Error("User rejected the request"), {
			name: "ExchangeResponseUnverifiedError",
		});
		for (const error of [gateway, client, socket, transport, unverified]) {
			expect(classifyStakingActionError(error, true), error.name).toBe("unknown");
			expect(decideStakingActionError(error, true).clearMarker).toBe(false);
		}
	});

	it("still treats a transport error raised before the SDK boundary as nothing sent", () => {
		const errors = [
			new HttpRequestError({ detail: "Request timed out after 10000 ms" }),
			new HttpRequestError({
				response: new Response("User rejected the request", { status: 502 }),
				detail: "User rejected the request",
			}),
			new TransportError("socket closed"),
			new WebSocketRequestError("socket closed"),
		];
		for (const error of errors) {
			expect(classifyStakingActionError(error, false), error.message).toBe("preflight");
			expect(decideStakingActionError(error, false)).toEqual({
				result: "apiError",
				clearMarker: true,
				reconcile: false,
			});
		}
	});

	it("keeps a wallet rejection wrapped by the SDK a rejection after the SDK boundary", () => {
		const rejection = new AbstractWalletError("Failed to sign the typed data using the wallet", {
			cause: new UserRejectedRequestError(new Error("User rejected the request.")),
		});
		expect(classifyStakingActionError(rejection, true)).toBe("rejected");
		expect(decideStakingActionError(rejection, true)).toEqual({
			result: "rejected",
			clearMarker: true,
			reconcile: false,
		});
	});

	describe("a signer failure the SDK raised before sending (2026-12-17)", () => {
		function signingFailure(cause?: unknown) {
			return new AbstractWalletError("Failed to sign the typed data using the wallet", cause ? { cause } : undefined);
		}

		it.each([
			["a timeout", new Error("Timed out")],
			["an EIP-1193 disconnect", Object.assign(new Error("Disconnected"), { code: 4900 })],
			[
				"a Privy error",
				Object.assign(new Error("Request timed out"), { name: "PrivyClientError", type: "client_request_timeout" }),
			],
			["no cause (malformed signature)", undefined],
		])("releases the marker without reconciling for %s", (_label, cause) => {
			const error = signingFailure(cause);
			expect(classifyStakingActionError(error, true)).toBe("preflight");
			expect(decideStakingActionError(error, true)).toEqual({
				result: "apiError",
				clearMarker: true,
				reconcile: false,
			});
		});

		it("keeps a wallet rejection a rejection", () => {
			expect(classifyStakingActionError(signingFailure(Object.assign(new Error("denied"), { code: 4001 })), true)).toBe(
				"rejected",
			);
		});

		it("keeps the marker when the wrapper is not the outer error", () => {
			const wrapper = signingFailure(new Error("Timed out"));
			for (const error of [
				new Error("request failed", { cause: wrapper }),
				new HttpRequestError({ cause: wrapper }),
				new HttpRequestError({ detail: "AbstractWalletError: User rejected the request" }),
				new Error("Failed to acquire the Hyperliquid nonce lock"),
			]) {
				expect(classifyStakingActionError(error, true), error.message).toBe("unknown");
				expect(decideStakingActionError(error, true), error.message).toEqual({
					result: "unknown",
					clearMarker: false,
					reconcile: true,
				});
			}
		});
	});

	it("maps all four reviewed operations to the exact pinned SDK fields", () => {
		expect(buildStakingExchangeParameters(submission("cDeposit"))).toEqual({
			method: "cDeposit",
			params: { wei: 200_000_000 },
		});
		expect(buildStakingExchangeParameters(submission("cWithdraw"))).toEqual({
			method: "cWithdraw",
			params: { wei: 200_000_000 },
		});
		expect(buildStakingExchangeParameters(submission("delegate"))).toEqual({
			method: "tokenDelegate",
			params: { validator: VALIDATOR, wei: 200_000_000, isUndelegate: false },
		});
		expect(buildStakingExchangeParameters(submission("undelegate"))).toEqual({
			method: "tokenDelegate",
			params: { validator: VALIDATOR, wei: 200_000_000, isUndelegate: true },
		});
	});

	it("binds UI sessions to normalized owner, signer, client, environment, and access state", () => {
		const base = {
			env: "Mainnet" as const,
			clientKey: VALIDATOR,
			owner: VALIDATOR,
			walletAddress: VALIDATOR,
			sessionMode: "wallet" as const,
			hasWalletAccess: true,
		};
		expect(createStakingIdentityKey(base)).toBe(
			createStakingIdentityKey({ ...base, owner: VALIDATOR.toUpperCase() as `0x${string}` }),
		);
		expect(createStakingIdentityKey(base)).not.toBe(createStakingIdentityKey({ ...base, env: "Testnet" }));
		expect(createStakingIdentityKey(base)).not.toBe(createStakingIdentityKey({ ...base, walletAddress: SIGNER }));
	});
});

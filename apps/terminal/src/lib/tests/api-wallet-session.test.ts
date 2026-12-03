import { AbstractWalletError } from "@nktkas/hyperliquid/signing";
import { LegalActionNotAllowedError } from "@sairn/hl-react/legal";
import { describe, expect, it } from "vitest";
import { createApiWalletActionState, transitionApiWalletAction } from "@/components/api-wallet/api-wallet-action-state";
import {
	classifyApiWalletApprovalFailure,
	findApiWalletApprovalNotSentError,
	isApiWalletExchangeRejection,
} from "@/components/api-wallet/api-wallet-approval-errors";
import {
	type ApiWalletSessionIdentity,
	canKeepApiWalletActionAway,
	isUnsavedApiWalletAuthorization,
	settleApiWalletIdentity,
} from "@/components/api-wallet/api-wallet-session";
import { getExplicitApprovalDelivery, recordExplicitApprovalDelivery } from "@/hooks/wallet/explicit-approval-delivery";
import { TradingRegionBlockedError } from "@/lib/geo/trading-region";

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER = "0x9999999999999999999999999999999999999999";

const OWNER_SESSION: ApiWalletSessionIdentity = {
	env: "Mainnet",
	accountAddress: OWNER,
	signingAddress: OWNER,
	sessionMode: "wallet",
};
const DISCONNECTED: ApiWalletSessionIdentity = {
	env: "Mainnet",
	accountAddress: undefined,
	signingAddress: undefined,
	sessionMode: "disconnected",
};

function heldFrom(identity: ApiWalletSessionIdentity) {
	return {
		accountAddress: identity.accountAddress,
		signingAddress: identity.signingAddress,
		sessionMode: identity.sessionMode,
	};
}

function unsavedAuthorization() {
	let state = transitionApiWalletAction(createApiWalletActionState("authorize"), { type: "review" });
	state = transitionApiWalletAction(state, { type: "requestSignature" });
	state = transitionApiWalletAction(state, { type: "signatureAccepted" });
	state = transitionApiWalletAction(state, { type: "submissionAccepted" });
	state = transitionApiWalletAction(state, { type: "resolve", result: "success" });
	expect(state).toMatchObject({ stage: "done", result: "success", credentialsSaved: false });
	return state;
}

function named(name: string, cause?: unknown) {
	const error = new Error(name, cause === undefined ? undefined : { cause });
	error.name = name;
	return error;
}

describe("settleApiWalletIdentity", () => {
	it("keeps the settled identity while the live session reports nobody", () => {
		expect(settleApiWalletIdentity(DISCONNECTED, heldFrom(OWNER_SESSION))).toEqual(OWNER_SESSION);
	});

	it.each([
		{ label: "another account", live: { ...OWNER_SESSION, accountAddress: OTHER, signingAddress: OTHER } },
		{ label: "another signer", live: { ...DISCONNECTED, signingAddress: OTHER } },
		{ label: "another session mode", live: { ...DISCONNECTED, sessionMode: "agent-only" } },
	])("follows the live session as soon as it names $label", ({ live }) => {
		expect(settleApiWalletIdentity(live, heldFrom(OWNER_SESSION))).toEqual(live);
	});

	it("never holds the network", () => {
		expect(settleApiWalletIdentity({ ...DISCONNECTED, env: "Testnet" }, heldFrom(OWNER_SESSION)).env).toBe("Testnet");
	});
});

describe("canKeepApiWalletActionAway", () => {
	const nobodyObserved = { signedIn: true, connected: false, address: undefined };

	it("allows it when the wallet left without anyone taking its place", () => {
		expect(canKeepApiWalletActionAway(OWNER_SESSION, DISCONNECTED, nobodyObserved)).toBe(true);
		expect(
			canKeepApiWalletActionAway(OWNER_SESSION, DISCONNECTED, { signedIn: true, connected: true, address: OWNER }),
		).toBe(true);
	});

	it.each([
		{ label: "another network", current: { ...DISCONNECTED, env: "Testnet" }, observed: nobodyObserved },
		{ label: "another account", current: { ...OWNER_SESSION, accountAddress: OTHER }, observed: nobodyObserved },
		{ label: "a signer", current: { ...DISCONNECTED, signingAddress: OWNER }, observed: nobodyObserved },
		{
			label: "an Agent-only session",
			current: { ...DISCONNECTED, sessionMode: "agent-only" },
			observed: nobodyObserved,
		},
		{
			label: "another connected wallet",
			current: DISCONNECTED,
			observed: { signedIn: true, connected: true, address: OTHER },
		},
		{
			label: "signing out",
			current: DISCONNECTED,
			observed: { signedIn: false, connected: false, address: undefined },
		},
	])("ends it on $label", ({ current, observed }) => {
		expect(canKeepApiWalletActionAway(OWNER_SESSION, current, observed)).toBe(false);
	});
});

describe("isUnsavedApiWalletAuthorization", () => {
	it("matches only a successful authorization whose key has not been saved", () => {
		const unsaved = unsavedAuthorization();
		const saved = transitionApiWalletAction(unsaved, { type: "acknowledgeCredentials" });
		const review = transitionApiWalletAction(createApiWalletActionState("authorize"), { type: "review" });
		expect(isUnsavedApiWalletAuthorization(unsaved)).toBe(true);
		expect([saved, review, undefined].map(isUnsavedApiWalletAuthorization)).toEqual([false, false, false]);
	});
});

describe("findApiWalletApprovalNotSentError", () => {
	it.each([
		{ label: "a regional refusal", error: new TradingRegionBlockedError(true) },
		{ label: "a legal refusal", error: new LegalActionNotAllowedError("terms_required") },
		{ label: "a signer mismatch", error: named("WalletAccountMismatchError") },
		{ label: "a parameter validation failure", error: named("ValidationError") },
		{ label: "the start deadline", error: named("ExchangeActionDeadlineError") },
		{ label: "an invalidated request", error: named("ExchangeRequestInvalidatedError") },
	])("finds $label", ({ error }) => {
		expect(findApiWalletApprovalNotSentError(error)).toBe(error);
	});

	it("follows the SDK wallet wrapper through five layers and stops at the sixth", () => {
		const wrapIn = (layers: number, error: unknown): unknown =>
			layers === 0 ? error : wrapIn(layers - 1, new AbstractWalletError(`layer ${layers}`, { cause: error }));
		const mismatch = named("WalletAccountMismatchError");
		expect(findApiWalletApprovalNotSentError(wrapIn(5, mismatch))).toBe(mismatch);
		expect(findApiWalletApprovalNotSentError(wrapIn(6, mismatch))).toBeUndefined();
	});

	it.each([
		{ label: "an exchange rejection", error: named("ApiRequestError") },
		{ label: "a transport failure", error: named("HttpRequestError") },
		{ label: "an unknown error with a not-sent cause", error: named("Error", named("WalletAccountMismatchError")) },
		{
			label: "a wallet wrapper around an unknown error",
			error: new AbstractWalletError("x", { cause: named("Error") }),
		},
	])("does not treat $label as not sent", ({ error }) => {
		expect(findApiWalletApprovalNotSentError(error)).toBeUndefined();
	});

	it("recognises only a named exchange rejection", () => {
		expect(isApiWalletExchangeRejection(named("ApiRequestError"))).toBe(true);
		expect(isApiWalletExchangeRejection(named("HttpRequestError"))).toBe(false);
		expect(isApiWalletExchangeRejection({ name: "ApiRequestError" })).toBe(false);
	});
});

describe("classifyApiWalletApprovalFailure", () => {
	const rejection = Object.assign(new Error("User rejected the request."), { code: 4001 });
	const signerFailure = new AbstractWalletError("signer failed", { cause: named("Error") });

	it("reconciles a request handed to the transport whatever its error says", () => {
		for (const error of [rejection, named("LegalActionNotAllowedError"), named("HttpRequestError")]) {
			expect(classifyApiWalletApprovalFailure(error, "maybe-sent")).toEqual({ kind: "maybe-sent" });
		}
	});

	it("keeps the exchange's own answer an exchange rejection", () => {
		expect(classifyApiWalletApprovalFailure(named("ApiRequestError"), "maybe-sent")).toEqual({
			kind: "exchange-rejected",
		});
	});

	it("returns any error the transport was never asked to send as not sent, except a rejection in the wallet", () => {
		expect(classifyApiWalletApprovalFailure(signerFailure, "not-sent")).toEqual({
			kind: "not-sent",
			reason: signerFailure,
		});
		expect(classifyApiWalletApprovalFailure(rejection, "not-sent")).toEqual({ kind: "wallet-rejected" });
	});

	it("decides from the error alone when the approval recorded nothing", () => {
		const mismatch = named("WalletAccountMismatchError");
		expect(classifyApiWalletApprovalFailure(mismatch, undefined)).toEqual({ kind: "not-sent", reason: mismatch });
		expect(classifyApiWalletApprovalFailure(rejection, undefined)).toEqual({ kind: "wallet-rejected" });
		expect(classifyApiWalletApprovalFailure(signerFailure, undefined)).toEqual({ kind: "maybe-sent" });
	});
});

describe("explicit approval delivery", () => {
	it("never downgrades a request that may have been sent", () => {
		const error = new Error("late");
		recordExplicitApprovalDelivery(error, "maybe-sent");
		recordExplicitApprovalDelivery(error, "not-sent");
		expect(getExplicitApprovalDelivery(error)).toBe("maybe-sent");
		expect(getExplicitApprovalDelivery("thrown text")).toBeUndefined();
	});
});

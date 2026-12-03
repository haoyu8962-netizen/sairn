import type { ApiWalletActionState } from "./api-wallet-action-state";

/** The session an API wallet action, its one-time key and its execution lease belong to. Addresses are lowercase. */
export interface ApiWalletSessionIdentity {
	env: string;
	accountAddress: string | undefined;
	signingAddress: string | undefined;
	sessionMode: string;
}

export interface ObservedWalletAccount {
	signedIn: boolean;
	connected: boolean;
	address: string | undefined;
}

export function createApiWalletIdentityKey(identity: ApiWalletSessionIdentity): string {
	return `${identity.env}:${identity.accountAddress ?? "disconnected"}:${identity.signingAddress ?? "no-signer"}:${identity.sessionMode}`;
}

/**
 * The identity the page binds its action to. `held` carries the account, signer and session mode as
 * `useHeldWhileResolving(…, useFundsSessionHold())` returns them: the values the session last settled on while it
 * resolves (a reconnect, the wallet directory initialising), the live ones otherwise. The network is never held.
 * A held value also ends as soon as the live session names another account or signer, or a session mode other
 * than `disconnected`, so nothing kept for one identity is ever shown or sent for another.
 */
export function settleApiWalletIdentity(
	live: ApiWalletSessionIdentity,
	held: Omit<ApiWalletSessionIdentity, "env">,
): ApiWalletSessionIdentity {
	const candidate = { ...held, env: live.env };
	return isDefiniteIdentitySwitch(candidate, live) ? live : candidate;
}

/**
 * A successful authorization whose one-time key has not been saved yet. The Agent is already approved on chain and
 * its key cannot be shown again, so this is the one action the page keeps after its wallet left
 * (`canKeepApiWalletActionAway`); every other stage follows the live session.
 */
export function isUnsavedApiWalletAuthorization(state: ApiWalletActionState | undefined): boolean {
	return (
		state?.action === "authorize" && state.stage === "done" && state.result === "success" && !state.credentialsSaved
	);
}

/**
 * Whether the session allows an action of `actionIdentity` to stay open while the settled identity is `current`:
 * only when the session lost its wallet without naming anyone else. The user is still signed in, the wallet
 * reported a disconnect and Privy removed it from its directory, so the session is not resolving and settles as
 * `disconnected` (`docs/wallet-session-reconnect-practice.md`, E2). Another account or signer, a session mode
 * other than `disconnected`, another network, signing out, or a wallet that is connected to another address ends it
 * at once.
 */
export function canKeepApiWalletActionAway(
	actionIdentity: ApiWalletSessionIdentity,
	current: ApiWalletSessionIdentity,
	observedWallet: ObservedWalletAccount,
): boolean {
	if (!observedWallet.signedIn) return false;
	if (current.env !== actionIdentity.env) return false;
	if (current.accountAddress !== undefined || current.signingAddress !== undefined) return false;
	if (current.sessionMode !== "disconnected") return false;
	const observedAddress = observedWallet.address?.toLowerCase();
	return !observedWallet.connected || !observedAddress || observedAddress === actionIdentity.signingAddress;
}

function isDefiniteIdentitySwitch(settled: ApiWalletSessionIdentity, live: ApiWalletSessionIdentity): boolean {
	if (live.accountAddress !== undefined && live.accountAddress !== settled.accountAddress) return true;
	if (live.signingAddress !== undefined && live.signingAddress !== settled.signingAddress) return true;
	return live.sessionMode !== "disconnected" && live.sessionMode !== settled.sessionMode;
}

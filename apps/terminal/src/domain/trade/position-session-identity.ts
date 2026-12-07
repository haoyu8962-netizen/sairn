export type PositionSessionEnv = "Mainnet" | "Testnet";

/**
 * The signing identity a position dialog session is compared with. While the wallet session resolves nothing
 * is decided; once it has resolved, `owner` is the exact signing owner, or `null` when the wallet account and
 * the signing account are not the same one (or nobody is connected).
 */
export type PositionSessionIdentity =
	| { resolved: false }
	| { resolved: true; owner: string | null; env: PositionSessionEnv };

export interface PositionSessionIdentityInput {
	isResolving: boolean;
	isConnected: boolean;
	address: string | undefined;
	clientKey: string;
	env: PositionSessionEnv;
}

export function resolvePositionSessionIdentity(input: PositionSessionIdentityInput): PositionSessionIdentity {
	if (input.isResolving) return { resolved: false };
	const owner = input.clientKey.toLowerCase();
	const ownsSigningAccount =
		input.isConnected && !!input.address && input.clientKey !== "disconnected" && input.address.toLowerCase() === owner;
	return { resolved: true, owner: ownsSigningAccount ? owner : null, env: input.env };
}

/** True only for a resolved identity that differs from the session's owner or network. */
export function isForeignPositionSession(
	session: { owner: string; env: string },
	identity: PositionSessionIdentity,
): boolean {
	if (!identity.resolved) return false;
	return identity.owner === null || session.owner.toLowerCase() !== identity.owner || session.env !== identity.env;
}

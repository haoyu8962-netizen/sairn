import { t } from "@lingui/core/macro";
import { useConnectWallet, usePrivy, useWallets } from "@privy-io/react-auth";
import { useSetActiveWallet } from "@privy-io/wagmi";
import { markExchangeIdentityReplaced } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { type Address, getAddress, isAddress, zeroAddress } from "viem";
import { useConnection } from "wagmi";
import { useEmailEmbeddedWallet } from "@/hooks/wallet/use-email-embedded-wallet";
import {
	closeAgentRegistrationSessionAndRemove,
	getActiveAgentOwner,
	useHyperliquid,
	useHyperliquidOptional,
} from "@/lib/hyperliquid";
import { clearPrivyLoginMethod, usePrivyLoginIntent } from "@/lib/wallet/privy-login-method";
import { hasPersistedPrivySession } from "@/lib/wallet/privy-session-hint";
import {
	getExternalWalletIntentAddress,
	getPrivyEmailAddress,
	getPrivyEmbeddedWalletAddress,
	hasPrivyEmbeddedWallet,
	hasSameWalletAddress,
	resolvePrivyWalletIntent,
	selectPrivyWagmiWallet,
} from "@/lib/wallet/privy-wagmi";
import {
	hasWalletSessionResolvingExpired,
	reportWalletSessionUnsettled,
	subscribeWalletSessionResolvingExpiry,
} from "@/lib/wallet/session-resolving-clock";

interface VerifiedExternalWalletOwner {
	privyUserId: string;
	env: "Mainnet" | "Testnet";
	address: Address;
}

let verifiedExternalWalletOwner: VerifiedExternalWalletOwner | null = null;

function rememberVerifiedExternalWalletOwner(owner: VerifiedExternalWalletOwner): void {
	verifiedExternalWalletOwner = owner;
}

function readVerifiedExternalWalletOwner(
	privyUserId: string | undefined,
	env: "Mainnet" | "Testnet",
): Address | undefined {
	if (
		!privyUserId ||
		verifiedExternalWalletOwner?.privyUserId !== privyUserId ||
		verifiedExternalWalletOwner.env !== env
	) {
		return undefined;
	}
	return verifiedExternalWalletOwner.address;
}

function notifyWalletConnectionFailure(): void {
	toast.error(t`Wallet connection failed. Unlock your wallet, approve the connection, then retry.`);
}

function notifyEmailWalletUnavailable(): void {
	toast.error(t`Your email wallet is unavailable. Disconnect, then log in again with the same email.`);
}

async function removeOwnerTradingSession(env: "Mainnet" | "Testnet", ownerAddress: Address): Promise<boolean> {
	let shutdown: Awaited<ReturnType<typeof closeAgentRegistrationSessionAndRemove>>;
	try {
		shutdown = await closeAgentRegistrationSessionAndRemove(env, ownerAddress);
	} catch {
		toast.error(t`Disconnect failed: the local trading key could not be removed. Please retry.`);
		return false;
	}
	if (shutdown.status !== "failed") return true;

	if (shutdown.reason === "lock_unavailable") {
		toast.error(t`Disconnecting requires Web Locks support. Update your browser and try again.`);
	} else if (shutdown.reason === "owner_cleanup_failed") {
		toast.error(t`Disconnect failed: the local trading session could not be cleared. Please retry.`);
	} else {
		toast.error(t`Disconnect failed: the local trading key could not be removed. Please retry.`);
	}
	return false;
}

/** @internal — exported only for deterministic session-boundary tests. */
export function clearVerifiedExternalWalletOwner(): void {
	verifiedExternalWalletOwner = null;
}

export function useWalletSession() {
	const { ready, authenticated, isModalOpen, login, logout, user } = usePrivy();
	const { ready: walletsReady, wallets } = useWallets();
	const {
		address: connectedWalletAddress,
		isConnected: walletConnected,
		isConnecting,
		isReconnecting,
	} = useConnection();
	const hyperliquid = useHyperliquidOptional();
	const sessionReady = ready && walletsReady;
	const signerReady = sessionReady && walletConnected && !isConnecting && !isReconnecting;
	const agentOnlySession = hyperliquid?.sessionMode === "agent-only";
	const privyWalletVisible = sessionReady && authenticated && !agentOnlySession;
	const loginIntent = usePrivyLoginIntent(privyWalletVisible ? user?.id : undefined);
	const walletIntent = privyWalletVisible ? resolvePrivyWalletIntent(user, loginIntent) : "unavailable";

	const embeddedWalletAddress = privyWalletVisible ? getPrivyEmbeddedWalletAddress(user) : undefined;
	const externalWalletIntentAddress =
		walletIntent === "external" ? getExternalWalletIntentAddress(user, loginIntent) : undefined;
	const selectedPrivyWallet =
		sessionReady && (walletIntent === "embedded" || walletIntent === "external")
			? selectPrivyWagmiWallet({ loginIntent, wallets, user })
			: undefined;
	const selectedWalletIsActive =
		signerReady && !!selectedPrivyWallet && hasSameWalletAddress(selectedPrivyWallet.address, connectedWalletAddress);
	const embeddedWalletIsActive =
		selectedWalletIsActive && hasSameWalletAddress(selectedPrivyWallet?.address, embeddedWalletAddress);
	const externalWalletIsActive = walletIntent === "external" && selectedWalletIsActive;
	const walletAddress = resolveSessionWalletAddress({
		walletIntent,
		embeddedWalletIsActive,
		externalWalletIsActive,
		embeddedWalletAddress,
		connectedWalletAddress,
	});
	const hasWalletSession = signerReady && privyWalletVisible && !!walletAddress;
	const agentAddress =
		agentOnlySession && hyperliquid.clientKey !== "disconnected" ? (hyperliquid.clientKey as `0x${string}`) : undefined;
	const address = hasWalletSession ? walletAddress : agentAddress;
	const displayAddress = address;
	const sessionMode = hyperliquid?.sessionMode ?? (hasWalletSession ? "wallet" : "disconnected");
	const walletUnsettled =
		(!ready && hasPersistedPrivySession()) ||
		(ready &&
			authenticated &&
			(!walletsReady || isConnecting || isReconnecting || (!!selectedPrivyWallet && !walletConnected)));
	const resolvingExpired = useSyncExternalStore(
		subscribeWalletSessionResolvingExpiry,
		hasWalletSessionResolvingExpired,
		hasWalletSessionResolvingExpired,
	);
	useEffect(() => {
		// Behind an Agent-only session the Privy identity is masked, so this instance cannot judge the
		// wallet session; the instance outside the Hyperliquid provider keeps reporting for everyone.
		if (!agentOnlySession) reportWalletSessionUnsettled(walletUnsettled);
	}, [agentOnlySession, walletUnsettled]);
	const isResolving = !agentOnlySession && walletUnsettled && !resolvingExpired;

	return {
		ready: sessionReady,
		authenticationReady: ready,
		authenticationModalOpen: isModalOpen === true,
		walletDirectoryReady: walletsReady,
		authenticated,
		login,
		logout,
		user,
		address,
		displayAddress,
		walletAddress,
		connectedWalletAddress,
		embeddedWalletAddress,
		externalWalletIntentAddress,
		walletConnected,
		walletIntent,
		isConnected: !!address,
		isConnecting,
		isReconnecting,
		/**
		 * The session can still become a wallet session: Privy is initialising in a browser that holds a
		 * stored Privy session, its wallet directory is initialising, wagmi is connecting or reconnecting, or
		 * the expected wallet is in the directory and wagmi has no account yet. It ends after WALLET_SESSION_RESOLVING_MAX_MS at the latest. Presentation only: while it holds,
		 * a surface neither concludes "disconnected" nor enables anything. Never true for an Agent-only
		 * session, an established wallet session, a visitor who is not signed in, or a wagmi account that
		 * differs from the expected wallet.
		 */
		isResolving,
		sessionMode,
		hasWalletAccess: sessionMode === "wallet" && hasWalletSession,
	};
}

function resolveSessionWalletAddress({
	walletIntent,
	embeddedWalletIsActive,
	externalWalletIsActive,
	embeddedWalletAddress,
	connectedWalletAddress,
}: {
	walletIntent: ReturnType<typeof resolvePrivyWalletIntent>;
	embeddedWalletIsActive: boolean;
	externalWalletIsActive: boolean;
	embeddedWalletAddress: `0x${string}` | undefined;
	connectedWalletAddress: `0x${string}` | undefined;
}): `0x${string}` | undefined {
	if (walletIntent === "embedded") return embeddedWalletIsActive ? embeddedWalletAddress : undefined;
	return walletIntent === "external" && externalWalletIsActive ? connectedWalletAddress : undefined;
}

export function useReconnectWallet() {
	const { authenticated, login, user } = usePrivy();
	const { ready: walletsReady, wallets } = useWallets();
	const { connectWallet } = useConnectWallet();
	const { setActiveWallet } = useSetActiveWallet();
	const { needsEmbeddedWallet, ensureEmailEmbeddedWallet } = useEmailEmbeddedWallet();
	const [isReconnecting, setIsReconnecting] = useState(false);
	const loginIntent = usePrivyLoginIntent(authenticated ? user?.id : undefined);
	const walletIntent = authenticated ? resolvePrivyWalletIntent(user, loginIntent) : "unavailable";

	const reconnectWallet = useCallback(async () => {
		if (isReconnecting || !walletsReady) return;

		setIsReconnecting(true);
		try {
			if (!authenticated) {
				login();
				return;
			}

			if (walletIntent === "ambiguous" || walletIntent === "unavailable") {
				if (getPrivyEmailAddress(user)) notifyEmailWalletUnavailable();
				else notifyWalletConnectionFailure();
				return;
			}

			const preferredWallet = selectPrivyWagmiWallet({ loginIntent, wallets, user });
			if (preferredWallet) {
				await setActiveWallet(preferredWallet);
				return;
			}
			if (walletIntent === "embedded") {
				// An email session must never fall back to an arbitrary
				// external wallet while its exact embedded signer is absent
				// or ambiguous. A session that has no wallet yet retries the
				// shared silent creation instead.
				if (needsEmbeddedWallet) {
					await ensureEmailEmbeddedWallet();
					return;
				}
				notifyEmailWalletUnavailable();
				return;
			}

			const expectedAddress = getExternalWalletIntentAddress(user, loginIntent);
			if (!expectedAddress) {
				notifyWalletConnectionFailure();
				return;
			}
			// Not shortenAddress: lib/format would join every startup chunk that uses the wallet session.
			const checksumAddress = getAddress(expectedAddress);
			const walletAddress = `${checksumAddress.slice(0, 6)}...${checksumAddress.slice(-4)}`;
			connectWallet({
				walletChainType: "ethereum-only",
				description: t`Connect the wallet with address ${walletAddress}`,
			});
		} catch {
			if (walletIntent === "embedded" || (walletIntent === "ambiguous" && !!getPrivyEmailAddress(user))) {
				notifyEmailWalletUnavailable();
			} else {
				notifyWalletConnectionFailure();
			}
		} finally {
			setIsReconnecting(false);
		}
	}, [
		authenticated,
		connectWallet,
		ensureEmailEmbeddedWallet,
		isReconnecting,
		login,
		loginIntent,
		needsEmbeddedWallet,
		setActiveWallet,
		user,
		walletIntent,
		wallets,
		walletsReady,
	]);

	return { reconnectWallet, walletsReady, isReconnecting };
}

export function useDisconnectWallet() {
	const { authenticated, logout, user } = usePrivy();
	const { embeddedWalletAddress, externalWalletIntentAddress, walletAddress, walletIntent } = useWalletSession();
	const { clientKey, env, sessionMode } = useHyperliquid();
	const [isDisconnecting, setIsDisconnecting] = useState(false);
	const embeddedSession = walletIntent === "embedded";
	const privyUserId = authenticated ? user?.id : undefined;
	const hasNoTradingOwner =
		authenticated && embeddedSession && sessionMode === "disconnected" && !hasPrivyEmbeddedWallet(user);

	useEffect(() => {
		if (!authenticated || !privyUserId) {
			clearVerifiedExternalWalletOwner();
			return;
		}
		if (
			verifiedExternalWalletOwner &&
			(verifiedExternalWalletOwner.privyUserId !== privyUserId || verifiedExternalWalletOwner.env !== env)
		) {
			clearVerifiedExternalWalletOwner();
		}
		if (walletIntent === "ambiguous") {
			clearVerifiedExternalWalletOwner();
			return;
		}
		if (embeddedSession || sessionMode !== "wallet") return;

		const exactWallet = normalizeEvmAddress(walletAddress);
		const activeClient = normalizeEvmAddress(clientKey === "disconnected" ? undefined : clientKey);
		if (exactWallet && activeClient && hasSameWalletAddress(exactWallet, activeClient)) {
			rememberVerifiedExternalWalletOwner({ privyUserId, env, address: exactWallet });
		}
	}, [authenticated, clientKey, embeddedSession, env, privyUserId, sessionMode, walletAddress, walletIntent]);

	async function disconnectWallet() {
		if (isDisconnecting) return;
		setIsDisconnecting(true);
		try {
			const ownerAddress = resolveDisconnectOwner({
				authenticated,
				clientKey,
				embeddedWalletAddress,
				embeddedSession,
				env,
				externalWalletIntentAddress,
				privyUserId,
				sessionMode,
				walletAddress,
				walletIntent,
			});
			if (!ownerAddress && !hasNoTradingOwner) {
				toast.error(t`Disconnect failed: the active trading account could not be verified. Please retry.`);
				return;
			}
			const ownerToClose = ownerAddress ?? resolveHiddenAgentOnlyOwner(env);
			if (ownerToClose && !(await removeOwnerTradingSession(env, ownerToClose))) return;
			if (ownerToClose) markExchangeIdentityReplaced(env, ownerToClose);
			if (hasNoTradingOwner && resolveHiddenAgentOnlyOwner(env)) {
				toast.error(t`Disconnect failed: the active trading account could not be verified. Please retry.`);
				return;
			}

			clearVerifiedExternalWalletOwner();
			if (sessionMode === "agent-only") {
				return;
			}
			try {
				await logout();
				clearPrivyLoginMethod(privyUserId);
			} catch {
				toast.error(
					t`The wallet session could not be closed, but the local trading key was removed. Retry disconnecting the wallet.`,
				);
			}
		} finally {
			setIsDisconnecting(false);
		}
	}

	return {
		disconnectWallet,
		isDisconnecting,
	};
}

/**
 * A Privy login hides the stored agent-only owner without replacing it. Logging out of a session
 * that never had an owner would hand the device back to that Agent, so it is closed first.
 */
function resolveHiddenAgentOnlyOwner(env: "Mainnet" | "Testnet"): Address | undefined {
	const stored = getActiveAgentOwner();
	return stored?.env === env ? normalizeEvmAddress(stored.address) : undefined;
}

function normalizeEvmAddress(value: string | null | undefined): Address | undefined {
	if (!value) return undefined;
	const candidate = value.startsWith("0X") ? `0x${value.slice(2)}` : value;
	if (!isAddress(candidate, { strict: false }) || candidate.toLowerCase() === zeroAddress) return undefined;
	return candidate.toLowerCase() as Address;
}

function resolveDisconnectOwner({
	authenticated,
	clientKey,
	embeddedWalletAddress,
	embeddedSession,
	env,
	externalWalletIntentAddress,
	privyUserId,
	sessionMode,
	walletAddress,
	walletIntent,
}: {
	authenticated: boolean;
	clientKey: string;
	embeddedWalletAddress: Address | undefined;
	embeddedSession: boolean;
	env: "Mainnet" | "Testnet";
	externalWalletIntentAddress: string | undefined;
	privyUserId: string | undefined;
	sessionMode: "wallet" | "agent-only" | "disconnected";
	walletAddress: Address | undefined;
	walletIntent: ReturnType<typeof resolvePrivyWalletIntent>;
}): Address | undefined {
	const activeClient = normalizeEvmAddress(clientKey === "disconnected" ? undefined : clientKey);

	if (sessionMode === "agent-only") {
		return activeClient;
	}
	if (walletIntent === "ambiguous" || walletIntent === "unavailable") return undefined;

	const exactWallet = normalizeEvmAddress(walletAddress);
	if (sessionMode === "wallet") {
		if (!exactWallet || !activeClient || !hasSameWalletAddress(activeClient, exactWallet)) return undefined;
		return exactWallet;
	}

	if (!authenticated) return undefined;
	if (embeddedSession) return normalizeEvmAddress(embeddedWalletAddress);
	// A page loaded while the login wallet is locked, removed or on another account never verified an owner,
	// but Privy linked the login address only after that wallet signed for it.
	return readVerifiedExternalWalletOwner(privyUserId, env) ?? normalizeEvmAddress(externalWalletIntentAddress);
}

import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useHyperliquid } from "@/lib/hyperliquid";

/**
 * The identity that keys the phone account tabs' shared view state (position filters, expanded cards):
 * `network:address` of the connected account, or null without one. It is held while the wallet session
 * resolves (`useFundsSessionHold`), so a reconnect that settles back on the same account keeps that state.
 * Another owner or network, another wallet account observed during the reconnect, and a settled disconnect
 * still change it. MobileTerminal, MobilePositionsView and MobilePositionsTab all read it, so the state one of
 * them owns is the state the others match.
 */
export function useMobileAccountViewIdentity(): string | null {
	const { address, isConnected } = useWalletSession();
	const { env } = useHyperliquid();
	const held = useFundsSessionHold();
	const liveIdentity = isConnected && address ? `${env}:${address.toLowerCase()}` : null;
	return useHeldWhileResolving(liveIdentity, held);
}

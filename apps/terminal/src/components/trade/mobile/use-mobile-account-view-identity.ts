import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useHyperliquid } from "@/lib/hyperliquid";

/**
 * The identity that keys the phone account tabs' shared view state (position filters, expanded cards):
 * `network:address` of the connected account, or null without one. It is held while the wallet session
 * resolves (`useFundsSessionHold`), so a reconnect that settles back on the same account keeps that state.
 * Another owner or network, another wallet account observed during the reconnect, and a settled disconnect
 * still change it. Each caller holds its own copy, and one that mounts while the session resolves has nothing
 * settled to hold, so it reads null until the session settles. Only the owner of a state keys it by this identity
 * (MobileTerminal on the Trade and Markets pages, otherwise MobilePositionsView or MobilePositionsTab for their own
 * fallback state); a view or tab that is passed a state uses it as it is, so one that mounts during a reconnect
 * (another account tab, the other page) shows what the owner holds instead of starting from All.
 */
export function useMobileAccountViewIdentity(): string | null {
	const { address, isConnected } = useWalletSession();
	const { env } = useHyperliquid();
	const held = useFundsSessionHold();
	const liveIdentity = isConnected && address ? `${env}:${address.toLowerCase()}` : null;
	return useHeldWhileResolving(liveIdentity, held);
}

import { type PositionSessionIdentity, resolvePositionSessionIdentity } from "@/domain/trade/position-session-identity";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useHyperliquid } from "@/lib/hyperliquid";

export function usePositionSessionIdentity(): PositionSessionIdentity {
	const { isResolving, isConnected, address } = useWalletSession();
	const { clientKey, env } = useHyperliquid();
	return resolvePositionSessionIdentity({ isResolving, isConnected, address, clientKey, env });
}

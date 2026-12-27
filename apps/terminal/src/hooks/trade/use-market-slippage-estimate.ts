import { estimateMarketSlippage, type MarketSlippageEstimate } from "@/domain/trade/order/slippage";
import { useInfo } from "@/lib/hyperliquid";
import { type Numeric, toBig } from "@/lib/trade/numbers";
import { ORDERBOOK_POLL_OPTIONS } from "@/lib/trade/orderbook-poll";
import type { Side } from "@/lib/trade/types";

export function useMarketSlippageEstimate(
	coin: string | undefined,
	side: Side,
	size: Numeric,
	enabled: boolean,
): MarketSlippageEstimate | null {
	const requestedSize = toBig(size);
	const isActive = enabled && !!coin && !!requestedSize && requestedSize.gt(0);

	const { data } = useInfo(
		"l2Book",
		{ coin: coin ?? "" },
		{
			...ORDERBOOK_POLL_OPTIONS,
			enabled: isActive,
			refetchInterval: isActive && ORDERBOOK_POLL_OPTIONS.refetchInterval,
		},
	);

	if (!isActive || !data || data.coin !== coin) return null;
	return estimateMarketSlippage({ levels: data.levels, side, size });
}

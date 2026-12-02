import { useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { shouldSubscribeToMarketStats } from "../market-stats-subscription";
import { MarketsInfoContext } from "./markets-info-context";
import { useMarketsInfoInternal } from "./useMarketsInfo";

export { useMarketsInfoContext } from "./markets-info-context";

interface MarketsInfoProviderProps {
	children: ReactNode;
}

export function MarketsInfoProvider({ children }: MarketsInfoProviderProps) {
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const marketsInfo = useMarketsInfoInternal({
		updateInterval: 5000,
		alwaysSubscribeAll: true,
		subscriptionsEnabled: shouldSubscribeToMarketStats(pathname),
	});

	return <MarketsInfoContext.Provider value={marketsInfo}>{children}</MarketsInfoContext.Provider>;
}

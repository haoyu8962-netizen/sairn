import { useMemo } from "react";
import { getTwapViewState, type TwapActivationHistory } from "@/domain/trade/twap";
import { useSubscription } from "@/lib/hyperliquid";
import { useConfirmedTwapFacts } from "@/stores/use-twap-facts-store";

interface Props {
	address: string | undefined;
	isConnected: boolean;
	activeTwaps: readonly (readonly [twapId: number, state: unknown])[] | undefined;
	isActiveListCurrent: boolean;
}

/** What is known about the start and the ending of the TWAPs in the active list, for `getTwapActivation`. */
export function useTwapActivationHistory({
	address,
	isConnected,
	activeTwaps,
	isActiveListCurrent,
}: Props): TwapActivationHistory {
	const { data, status, isStale, isFromPreviousConnection } = useSubscription(
		"userTwapHistory",
		{ user: address ?? "0x0" },
		{ enabled: isConnected && !!address },
	);
	const activeIds = useMemo(() => activeTwaps?.map(([twapId]) => twapId), [activeTwaps]);
	const confirmed = useConfirmedTwapFacts({
		user: isConnected ? address : undefined,
		activeIds,
		isActiveListCurrent,
		events: data?.history,
	});
	const viewState = getTwapViewState({ isConnected, status, hasData: data !== undefined, isStale });
	return { events: data?.history, isCurrent: viewState === "ready" && !isFromPreviousConnection, confirmed };
}

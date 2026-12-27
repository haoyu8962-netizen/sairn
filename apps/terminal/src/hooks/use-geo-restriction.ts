import { useQuery } from "@tanstack/react-query";
import { getGeo } from "@/lib/geo/get-geo";
import { deriveTradingRegionVerdict, getGeoDevOverride, getGeoQueryKey } from "@/lib/geo/trading-region";

const GEO_RECHECK_BASE_MS = 5_000;
const GEO_RECHECK_MAX_MS = 60_000;

export function useGeoRestriction() {
	const override = getGeoDevOverride();
	const { data, isError, isFetching, refetch } = useQuery({
		queryKey: getGeoQueryKey(override),
		queryFn: () => getGeo({ data: { override } }),
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
		retry: 1,
		refetchInterval: ({ state }) =>
			state.status === "error" && Math.min(GEO_RECHECK_BASE_MS * 2 ** (state.errorUpdateCount - 1), GEO_RECHECK_MAX_MS),
	});
	const { actionsBlocked, tradeRestricted, isResolved } = deriveTradingRegionVerdict(data, isError);

	return {
		actionsBlocked,
		tradeRestricted,
		country: data?.country ?? null,
		proxy: data?.proxy ?? false,
		isResolving: isFetching,
		isError,
		isResolved,
		retry: refetch,
	};
}

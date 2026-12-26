import { canUseL2Decompression, FastAssetCtxsLockedError, useSubscription } from "@sairn/hl-react";
import { useEffect, useState } from "react";
import { LIVE_MARK_MAX_STALE_MS } from "@/domain/trade/market-price";
import { reportFastMarketPricesFallback } from "../markets/market-ctxs-fallback";

const FAST_MARKET_PRICES_SUPPORTED = canUseL2Decompression();

/**
 * The page-wide `fastAssetCtxs` stream: every market's mark and mid price, a complete snapshot right after
 * subscribing and changes about once a second. Every consumer passes the same options, because the first
 * one to subscribe sets the shared entry's threshold and throttling for all of them.
 *
 * `isAvailable` turns false for the life of the hook when the browser cannot decode the stream or the
 * stream is locked on its connection; the consumer then takes its prices from another source.
 */
export function useFastMarketPrices(enabled: boolean) {
	const [failed, setFailed] = useState(false);
	const isAvailable = FAST_MARKET_PRICES_SUPPORTED && !failed;
	const subscription = useSubscription("fastAssetCtxs", undefined, {
		enabled: enabled && isAvailable,
		maxStaleMs: LIVE_MARK_MAX_STALE_MS,
	});
	const { error } = subscription;

	useEffect(() => {
		if (!(error instanceof FastAssetCtxsLockedError)) return;
		reportFastMarketPricesFallback(error);
		setFailed(true);
	}, [error]);

	return { ...subscription, isAvailable };
}

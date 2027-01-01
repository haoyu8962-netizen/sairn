import { useEffect, useRef } from "react";
import { SEO_DEFAULTS } from "@/config/seo";
import { isLiveMarkPriceReady, resolveActiveMarketPrice } from "@/domain/trade/market-price";
import { useOnlineStatus } from "@/hooks/use-mobile";
import { useNumberFormat } from "@/lib/format";
import { getMarketApiCoin, getSpotMarketApiCoin, useSelectedMarketInfo, useSubscription } from "@/lib/hyperliquid";
import { buildMarketDocumentTitle } from "@/lib/seo";

export function TabTitleSync() {
	useDocumentTitle();
	return null;
}

export function useDocumentTitle() {
	const lastWrittenTitleRef = useRef<string | null>(null);
	const { formatPrice } = useNumberFormat();
	const isOnline = useOnlineStatus();
	const { data: market } = useSelectedMarketInfo();

	const isSpot = market?.kind === "spot";
	const perpCoin = getMarketApiCoin(market);
	const spotCoin = getSpotMarketApiCoin(market);

	const perpEnabled = !!perpCoin && !isSpot;
	const spotEnabled = !!spotCoin && isSpot;
	const perpCtx = useSubscription(
		"activeAssetCtx",
		{ coin: perpCoin },
		{ enabled: perpEnabled, pauseWhenHidden: false },
	);
	const spotCtx = useSubscription(
		"activeSpotAssetCtx",
		{ coin: spotCoin },
		{ enabled: spotEnabled, pauseWhenHidden: false },
	);
	const selectedCtx = isSpot ? spotCtx : perpCtx;
	const price = resolveActiveMarketPrice({
		coin: isSpot ? spotCoin : perpCoin,
		enabled: isSpot ? spotEnabled : perpEnabled,
		data: selectedCtx.data,
		subscriptionStatus: selectedCtx.status,
		isStale: selectedCtx.isStale,
		lastMessageAt: selectedCtx.lastMessageAt,
	});
	const markPx =
		isOnline && isLiveMarkPriceReady(price.status, price.markPx, price.receivedAt) ? price.markPx : undefined;
	const pairName = market?.pairName;
	const szDecimals = market?.szDecimals;

	useEffect(() => {
		if (document.title !== lastWrittenTitleRef.current && document.title !== SEO_DEFAULTS.defaultTitle) return;
		const title = getMarketTitle(
			markPx && formatPrice(markPx, { szDecimals, marketType: isSpot ? "spot" : "perp", style: "decimal" }),
			pairName,
		);
		document.title = title;
		lastWrittenTitleRef.current = title;
	}, [formatPrice, isSpot, markPx, pairName, szDecimals]);

	useEffect(() => {
		return () => {
			if (lastWrittenTitleRef.current !== null && document.title === lastWrittenTitleRef.current) {
				document.title = SEO_DEFAULTS.defaultTitle;
			}
			lastWrittenTitleRef.current = null;
		};
	}, []);
}

function getMarketTitle(price: string | undefined, pairName: string | undefined): string {
	return pairName ? buildMarketDocumentTitle(price, pairName) : SEO_DEFAULTS.defaultTitle;
}

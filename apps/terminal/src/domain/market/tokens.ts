import type { MarketSpotToken as SpotToken } from "@sairn/hl-react";
import { DEFAULT_QUOTE_TOKEN, TOKEN_ICON_BASE_URL, USDC_TRANSFER_DECIMALS } from "@/config/app";
import {
	LOCAL_MARKET_ICONS,
	MARKET_ICON_PLATES,
	type MarketIconPlate,
	SHARED_HIP3_ICON_MARKETS,
	SHARED_SPOT_TOKEN_ICONS,
} from "@/config/market-icons";
import { categoryMapping, type MarketCategory, NO_SPOT_PREFIX_ASSETS } from "@/config/tokens";
import { PERP_MARKET_NAME_SEPARATOR, SPOT_MARKET_NAME_SEPARATOR } from "./display";
import type { MarketKind } from "./types";

const LOCAL_ICON_BASE_URL = "/coins";

/** `kPEPE` on the main dex is 1000 PEPE: the icon source files it under `PEPE`. A HIP-3 `kX` need not be 1000 X. */
const THOUSAND_UNIT_PREFIX = /^k(?=[A-Z])/;

export function getIconUrlFromPair(tokenName: string, kind?: MarketKind) {
	if (kind === "spot") {
		const [base] = tokenName.split(SPOT_MARKET_NAME_SEPARATOR);
		return `${TOKEN_ICON_BASE_URL}/${base}_spot.svg`;
	}

	if (kind === "perp" || kind === "builderPerp") {
		const [base] = tokenName.split(PERP_MARKET_NAME_SEPARATOR);
		return `${TOKEN_ICON_BASE_URL}/${base}.svg`;
	}

	return `${TOKEN_ICON_BASE_URL}/${tokenName}.svg`;
}

export function getIconUrlFromMarketName(tokenName: string, kind?: MarketKind) {
	if (kind === "spot") {
		if (NO_SPOT_PREFIX_ASSETS[tokenName]) {
			return `${TOKEN_ICON_BASE_URL}/${NO_SPOT_PREFIX_ASSETS[tokenName]}.svg`;
		}
		return `${TOKEN_ICON_BASE_URL}/${tokenName}_spot.svg`;
	}
	const file = kind === "perp" ? tokenName.replace(THOUSAND_UNIT_PREFIX, "") : tokenName;
	return `${TOKEN_ICON_BASE_URL}/${file}.svg`;
}

export function getSharedIconUrl(coin: string): string | undefined {
	const sharedMarket = SHARED_HIP3_ICON_MARKETS.get(coin);
	return sharedMarket ? getIconUrlFromMarketName(sharedMarket, "builderPerp") : undefined;
}

export function getSharedSpotIconUrl(tokenId: string): string | undefined {
	const coin = SHARED_SPOT_TOKEN_ICONS.get(tokenId);
	return coin && getIconUrlFromMarketName(coin, "perp");
}

export function getLocalIconUrl(coin: string): string | undefined {
	const file = LOCAL_MARKET_ICONS.get(coin);
	return file && `${LOCAL_ICON_BASE_URL}/${file}`;
}

export function getMarketIconPlate(iconUrl: string): MarketIconPlate | undefined {
	if (!iconUrl.startsWith(`${TOKEN_ICON_BASE_URL}/`)) return undefined;
	return MARKET_ICON_PLATES.get(iconUrl.slice(TOKEN_ICON_BASE_URL.length + 1).replace(/\.svg$/, ""));
}

export function getTokenTransferDecimals(token: SpotToken | undefined): number {
	if (token?.name === DEFAULT_QUOTE_TOKEN) return USDC_TRANSFER_DECIMALS;
	return token?.transferDecimals ?? USDC_TRANSFER_DECIMALS;
}

export function isTokenInCategory(token: string, category: MarketCategory) {
	if (category === "all") return true;
	return categoryMapping[token]?.includes(category) ?? false;
}

export type { MarketCategory };

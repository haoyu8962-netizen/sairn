import type { MarketSpotToken as SpotToken } from "@sairn/hl-react";
import { DEFAULT_QUOTE_TOKEN, TOKEN_ICON_BASE_URL, USDC_TRANSFER_DECIMALS } from "@/config/app";
import { categoryMapping, type MarketCategory, NO_SPOT_PREFIX_ASSETS } from "@/config/tokens";
import { PERP_MARKET_NAME_SEPARATOR, SPOT_MARKET_NAME_SEPARATOR } from "./display";
import type { MarketKind } from "./types";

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
	return `${TOKEN_ICON_BASE_URL}/${tokenName}.svg`;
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

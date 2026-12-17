import type { MetaResponse, SpotMetaResponse } from "@nktkas/hyperliquid";

/** Market catalog answers in the shape the terminal's catalog validation accepts, for the AI draft tests. */
export function catalogPerpMeta(
	universe: Array<{ name: string; szDecimals: number; maxLeverage: number; isDelisted?: boolean }>,
	collateralToken = 0,
): MetaResponse {
	return {
		universe: universe.map((asset) => ({ marginTableId: 0, ...asset })),
		marginTables: [],
		collateralToken,
	} as unknown as MetaResponse;
}

export function catalogSpotMeta(
	tokens: Array<{ name: string; index: number; szDecimals: number }>,
	universe: Array<{ name: string; index: number; tokens: [number, number] }> = [],
): SpotMetaResponse {
	return {
		tokens: tokens.map((token) => ({
			weiDecimals: 8,
			tokenId: `0x${token.index.toString(16).padStart(32, "0")}`,
			isCanonical: true,
			fullName: null,
			...token,
		})),
		universe: universe.map((pair) => ({ isCanonical: true, ...pair })),
	} as unknown as SpotMetaResponse;
}

/** A catalog state that lets a page conclude a market is missing (fresh, complete, idle). */
export const AUTHORITATIVE_CATALOG_STATE = {
	status: "ready",
	canResolveNotFound: true,
	isRefreshing: false,
	isRestoring: false,
	isPaused: false,
	isStale: false,
	error: null,
} as const;

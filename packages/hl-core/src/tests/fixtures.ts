import type { PerpMetaInput, SpotMetaInput } from "../market-ids.ts";

/**
 * Small metadata samples in the shape of `meta` and `spotMeta`. The spot token and pair indexes of BTC, ETH,
 * SOL, HYPE and USDC are the real ones (mainnet and testnet); the other entries are synthetic.
 */
export const MAINNET_PERP_META: PerpMetaInput = {
	collateralToken: 0,
	universe: [
		{ name: "BTC", szDecimals: 5, maxLeverage: 40 },
		{ name: "ETH", szDecimals: 4, maxLeverage: 25 },
		{ name: "OLD", szDecimals: 1, maxLeverage: 3, isDelisted: true },
		{ name: "kPEPE", szDecimals: 0, maxLeverage: 10 },
		{ name: "HYPE", szDecimals: 2, maxLeverage: 10, onlyIsolated: true },
	],
};

export const MAINNET_SPOT_META: SpotMetaInput = {
	tokens: [
		{ name: "USDC", index: 0, szDecimals: 8 },
		{ name: "PURR", index: 1, szDecimals: 0 },
		{ name: "HYPE", index: 150, szDecimals: 2 },
		{ name: "UBTC", index: 197, szDecimals: 5 },
		{ name: "UETH", index: 221, szDecimals: 4 },
		{ name: "USOL", index: 254, szDecimals: 3 },
		{ name: "BTC", index: 900, szDecimals: 2 },
		{ name: "TWIN", index: 901, szDecimals: 2 },
		{ name: "TWIN", index: 902, szDecimals: 2 },
	],
	universe: [
		{ name: "PURR/USDC", index: 0, tokens: [1, 0] },
		{ name: "@107", index: 107, tokens: [150, 0] },
		{ name: "@142", index: 142, tokens: [197, 0] },
		{ name: "@151", index: 151, tokens: [221, 0] },
		{ name: "@156", index: 156, tokens: [254, 0] },
		{ name: "@500", index: 500, tokens: [900, 0] },
		{ name: "@501", index: 501, tokens: [901, 0] },
		{ name: "@502", index: 502, tokens: [902, 0] },
		{ name: "@503", index: 503, tokens: [197, 150] },
	],
};

export const TESTNET_SPOT_META: SpotMetaInput = {
	tokens: [
		{ name: "USDC", index: 0, szDecimals: 8 },
		{ name: "HYPE", index: 1105, szDecimals: 2 },
		{ name: "UNIT", index: 1129, szDecimals: 5 },
		{ name: "UETH", index: 1242, szDecimals: 4 },
		{ name: "USOL", index: 1279, szDecimals: 3 },
		{ name: "UBTC", index: 1300, szDecimals: 5 },
	],
	universe: [
		{ name: "@1035", index: 1035, tokens: [1105, 0] },
		{ name: "@1054", index: 1054, tokens: [1129, 0] },
		{ name: "@1137", index: 1137, tokens: [1242, 0] },
		{ name: "@1165", index: 1165, tokens: [1279, 0] },
		{ name: "@1200", index: 1200, tokens: [1300, 0] },
	],
};

export type SpotTokenNetwork = "Mainnet" | "Testnet";

/** Token index, the token name that index must carry, and the name the official terminal shows. */
export type SpotTokenDisplayNameEntry = readonly [index: number, tokenName: string, displayName: string];

/**
 * The official terminal's spot display names, in its order (docs/spot-market-names.md owns the
 * source, the re-sync procedure and the entries left out). Hyperliquid's API has no such table.
 */
export const SPOT_TOKEN_DISPLAY_NAMES: Readonly<Record<SpotTokenNetwork, readonly SpotTokenDisplayNameEntry[]>> = {
	Mainnet: [
		[197, "UBTC", "BTC"],
		[221, "UETH", "ETH"],
		[254, "USOL", "SOL"],
		[269, "UFART", "FARTCOIN"],
		[268, "USDT0", "USDT"],
		[292, "HPENGU", "PENGU"],
		[297, "XAUT0", "XAUT"],
		[299, "UPUMP", "PUMP"],
		[26, "PUMP", "PUMP-26"],
		[19, "ANSEM", "ANSEM-19"],
		[293, "PAIR", "PEAR"],
		[71, "PEAR", "PEAR-71"],
		[844, "UANSEM", "ANSEM"],
		[319, "UUUSPX", "SPX"],
		[320, "UBONK", "BONK"],
		[246, "WMNT", "MNT"],
		[343, "UXPL", "XPL"],
		[361, "UDZ", "2Z"],
		[338, "UENA", "ENA"],
		[164, "MON", "MONPRO"],
		[383, "UMON", "MON"],
		[395, "MMOVE", "MOVE"],
		[419, "UZEC", "ZEC"],
		[437, "HSEI", "SEI"],
		[443, "UVIRT", "VIRTUAL"],
		[451, "UAVAX", "AVAX"],
		[513, "ONEAR", "NEAR"],
		[842, "HNIL", "NIL"],
		[1255, "LZCC", "CC"],
	],
	Testnet: [
		[1129, "UNIT", "BTC"],
		[1242, "UETH", "ETH"],
		[1279, "USOL", "SOL"],
		[1301, "UFART", "FARTCOIN"],
		[1204, "TZERO", "USDT"],
		[1344, "UPUMP", "PUMP"],
		[1370, "USPXS", "SPX"],
		[1398, "UXPL", "XPL"],
		[1427, "UDZ", "2Z"],
		[1426, "UMON", "MON"],
		[1526, "XZEC", "ZEC"],
		[1834, "UAVAX", "AVAX"],
		[1588, "UUVIRT", "VIRTUAL"],
	],
};

interface ProtocolToken {
	index: number;
	name: string;
}

/**
 * Display names by token index: the official table's name when the token at that index carries the
 * recorded name, otherwise the protocol name, suffixed with the index when a table entry shows it.
 */
export function getSpotTokenDisplayNames(
	tokens: readonly ProtocolToken[],
	network: SpotTokenNetwork,
): ReadonlyMap<number, string> {
	const entries = new Map(
		SPOT_TOKEN_DISPLAY_NAMES[network].map(([index, tokenName, displayName]) => [index, [tokenName, displayName]]),
	);
	const names = new Map<number, string>();
	const tableNames = new Set<string>();
	for (const token of tokens) {
		const [tokenName, displayName] = entries.get(token.index) ?? [];
		if (tokenName !== token.name || !displayName) continue;
		names.set(token.index, displayName);
		tableNames.add(displayName);
	}
	for (const token of tokens) {
		if (names.has(token.index)) continue;
		names.set(token.index, tableNames.has(token.name) ? `${token.name}-${token.index}` : token.name);
	}
	return names;
}

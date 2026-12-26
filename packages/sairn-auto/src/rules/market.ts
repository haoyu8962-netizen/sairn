import {
	buildMarketDirectory,
	type DraftNetwork,
	type SpotMetaInput,
	USDC_TOKEN_INDEX,
} from "@sairn/hl-core/market-ids";
import { isDraftMarket } from "@sairn/hl-core/order-link";
import { isValidSizeDecimalsForAsset } from "@sairn/hl-core/rounding";

export interface SpotMarket {
	id: string;
	assetId: number;
	/** The exchange's name of the pair, such as `@142`. */
	coin: string;
	baseToken: number;
	quoteToken: number;
	szDecimals: number;
}

/**
 * The spot market of an ID, when the exchange's metadata agrees with the pinned list: the pair index is the pinned
 * one and the quote is token 0. Null otherwise. A name alone never identifies a market, so another pair that shows the
 * same name neither replaces the pinned one nor hides it.
 */
export function findSpotMarket(network: DraftNetwork, meta: SpotMetaInput, id: string): SpotMarket | null {
	const entry = buildMarketDirectory(network, null, meta)
		.byId.get(id)
		?.find((candidate) => candidate.kind === "spot" && isDraftMarket(network, candidate));
	if (!entry) return null;
	if (!isValidSizeDecimalsForAsset(entry.assetId, entry.szDecimals)) return null;
	const pairs = meta.universe.filter((pair) => pair.name === entry.coin);
	const [baseToken, quoteToken] = pairs[0]?.tokens ?? [];
	if (pairs.length !== 1 || baseToken === undefined || quoteToken !== USDC_TOKEN_INDEX) return null;
	return { id, assetId: entry.assetId, coin: entry.coin, baseToken, quoteToken, szDecimals: entry.szDecimals };
}

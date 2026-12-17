import { getSpotTokenDisplayNames } from "./spot-token-display-names.ts";

/**
 * Market IDs the AI tools and the confirmation link use: `perp:BTC` for a main-DEX perpetual and
 * `spot:BTC/USDC` for a spot pair, written with the names Sairn shows. Protocol names (`UBTC`, `@142`) never
 * appear in an ID; each entry carries its asset ID and protocol coin for checking.
 */
export type DraftNetwork = "mainnet" | "testnet";
export type MarketKind = "perp" | "spot";

export interface MarketRef {
	kind: MarketKind;
	base: string;
	quote: "USDC" | (string & {});
}

export interface MarketEntry {
	id: string;
	kind: MarketKind;
	assetId: number;
	/** The protocol coin: the perp name (`BTC`) or the spot pair name (`@142`, `PURR/USDC`). */
	coin: string;
	base: string;
	quote: string;
	/**
	 * The protocol token index of the quote: the perp collateral token or the spot quote token. Absent when the
	 * metadata did not say; only index 0 is USDC, whatever another token is called.
	 */
	quoteToken?: number;
	szDecimals: number;
	maxLeverage?: number;
	onlyIsolated?: boolean;
}

export interface MarketDirectory {
	network: DraftNetwork;
	markets: readonly MarketEntry[];
	/** Every entry under its ID; two spot pairs that show the same names share one ID. */
	byId: ReadonlyMap<string, readonly MarketEntry[]>;
	byAssetId: ReadonlyMap<number, MarketEntry>;
}

/** The subset of the `meta` response the directory reads (main DEX only). */
export interface PerpMetaInput {
	universe: readonly {
		name: string;
		szDecimals: number;
		maxLeverage?: number;
		onlyIsolated?: boolean;
		isDelisted?: boolean;
	}[];
	/** The SDK always sends it; a missing value is still read as an unknown quote, never as USDC. */
	collateralToken?: number;
}

/** The subset of the `spotMeta` response the directory reads. */
export interface SpotMetaInput {
	tokens: readonly { name: string; index: number; szDecimals: number }[];
	universe: readonly { name: string; index: number; tokens: readonly number[] }[];
}

export type MarketResolution =
	| { status: "found"; market: MarketEntry }
	| { status: "ambiguous"; candidates: readonly MarketEntry[] }
	| { status: "not-found"; suggestions: readonly MarketEntry[] };

const PERP_QUOTE = "USDC";
/** Hyperliquid's USDC token index; the only quote token a draft may use. */
export const USDC_TOKEN_INDEX = 0;
/** The quote shown for a perp whose metadata names no collateral token. */
export const UNKNOWN_QUOTE = "unknown";
const SPOT_ASSET_ID_OFFSET = 10000;
const MARKET_ID_PATTERN = /^(perp|spot):(.+)$/i;
/** A market name has no separator, space, control, format (bidirectional or invisible) or unassigned character. */
const MARKET_NAME_PATTERN = /^[^\s:/?#&=%+\p{C}]+$/u;
const MAX_SUGGESTIONS = 5;

function isMarketName(value: string): boolean {
	return MARKET_NAME_PATTERN.test(value);
}

/** Reads `perp:BTC` or `spot:BTC/USDC`; the kind may be in any case and is normalised, the names are kept as written. */
export function parseMarketId(id: string): MarketRef | null {
	const match = MARKET_ID_PATTERN.exec(id);
	if (!match) return null;
	const kind = match[1].toLowerCase() as MarketKind;
	const rest = match[2];
	if (kind === "perp") return isMarketName(rest) ? { kind, base: rest, quote: PERP_QUOTE } : null;
	const parts = rest.split("/");
	if (parts.length !== 2 || !isMarketName(parts[0]) || !isMarketName(parts[1])) return null;
	return { kind, base: parts[0], quote: parts[1] };
}

export function formatMarketId(ref: MarketRef): string {
	return ref.kind === "perp" ? `perp:${ref.base}` : `spot:${ref.base}/${ref.quote}`;
}

function toSpotTokenNetwork(network: DraftNetwork) {
	return network === "mainnet" ? "Mainnet" : "Testnet";
}

/**
 * The name a quote token shows: USDC for index 0, otherwise its display name, suffixed with its index when that
 * name is also USDC in any case (or `token-<index>` when the token is unknown), so only index 0 ever reads as
 * USDC, in `resolveMarket` too, which ignores case.
 */
function quoteName(index: number, tokenNames: ReadonlyMap<number, string>): string {
	if (index === USDC_TOKEN_INDEX) return PERP_QUOTE;
	const name = tokenNames.get(index);
	if (name === undefined) return `token-${index}`;
	return name.toUpperCase() === PERP_QUOTE ? `${name}-${index}` : name;
}

export function buildMarketDirectory(
	network: DraftNetwork,
	perpMeta: PerpMetaInput | null | undefined,
	spotMeta: SpotMetaInput | null | undefined,
): MarketDirectory {
	const tokens = spotMeta?.tokens ?? [];
	const tokenNames = getSpotTokenDisplayNames(tokens, toSpotTokenNetwork(network));
	const tokensByIndex = new Map(tokens.map((token) => [token.index, token]));
	const markets: MarketEntry[] = [];

	const collateralToken = perpMeta?.collateralToken;
	const collateral = Number.isSafeInteger(collateralToken) ? collateralToken : undefined;
	const perpQuote = collateral === undefined ? UNKNOWN_QUOTE : quoteName(collateral, tokenNames);
	perpMeta?.universe.forEach((asset, index) => {
		if (asset.isDelisted || !isMarketName(asset.name)) return;
		markets.push({
			id: formatMarketId({ kind: "perp", base: asset.name, quote: perpQuote }),
			kind: "perp",
			assetId: index,
			coin: asset.name,
			base: asset.name,
			quote: perpQuote,
			...(collateral === undefined ? null : { quoteToken: collateral }),
			szDecimals: asset.szDecimals,
			...(asset.maxLeverage === undefined ? null : { maxLeverage: asset.maxLeverage }),
			...(asset.onlyIsolated ? { onlyIsolated: true } : null),
		});
	});

	for (const pair of spotMeta?.universe ?? []) {
		const [baseIndex, quoteIndex] = pair.tokens;
		const baseToken = tokensByIndex.get(baseIndex);
		const base = tokenNames.get(baseIndex);
		const quote = tokenNames.has(quoteIndex) ? quoteName(quoteIndex, tokenNames) : undefined;
		if (!baseToken || !base || !quote || !isMarketName(base) || !isMarketName(quote)) continue;
		markets.push({
			id: formatMarketId({ kind: "spot", base, quote }),
			kind: "spot",
			assetId: SPOT_ASSET_ID_OFFSET + pair.index,
			coin: pair.name,
			base,
			quote,
			quoteToken: quoteIndex,
			szDecimals: baseToken.szDecimals,
		});
	}

	const byId = new Map<string, MarketEntry[]>();
	const byAssetId = new Map<number, MarketEntry>();
	for (const market of markets) {
		byId.set(market.id, [...(byId.get(market.id) ?? []), market]);
		byAssetId.set(market.assetId, market);
	}
	return { network, markets, byId, byAssetId };
}

function preferExactCase(
	markets: readonly MarketEntry[],
	isExact: (market: MarketEntry) => boolean,
): readonly MarketEntry[] {
	const exact = markets.filter(isExact);
	return exact.length > 0 ? exact : markets;
}

function toResolution(candidates: readonly MarketEntry[], suggestions: () => readonly MarketEntry[]): MarketResolution {
	if (candidates.length === 1) return { status: "found", market: candidates[0] };
	if (candidates.length > 1) return { status: "ambiguous", candidates };
	return { status: "not-found", suggestions: suggestions() };
}

function suggest(directory: MarketDirectory, name: string): readonly MarketEntry[] {
	const needle = name.toLowerCase();
	if (!needle) return [];
	return directory.markets
		.filter((market) => market.base.toLowerCase().includes(needle) || market.coin.toLowerCase() === needle)
		.slice(0, MAX_SUGGESTIONS);
}

/**
 * Finds the market a person or an AI named: a full ID (`perp:BTC`, `spot:BTC/USDC`), a spot pair (`BTC/USDC`) or a
 * bare name (`BTC`, which is ambiguous when both a perp and a spot pair carry it). Names match exactly first,
 * then without regard to case; protocol names only appear among the suggestions.
 */
export function resolveMarket(directory: MarketDirectory, input: string): MarketResolution {
	const text = input.trim();
	const ref = parseMarketId(text);
	if (ref) {
		const id = formatMarketId(ref);
		const lowerId = id.toLowerCase();
		const matches = preferExactCase(
			directory.markets.filter((market) => market.id.toLowerCase() === lowerId),
			(market) => market.id === id,
		);
		return toResolution(matches, () => suggest(directory, ref.base));
	}
	const slash = text.indexOf("/");
	if (slash >= 0) {
		const base = text.slice(0, slash);
		const quote = text.slice(slash + 1);
		const matches = preferExactCase(
			directory.markets.filter(
				(market) =>
					market.kind === "spot" &&
					market.base.toLowerCase() === base.toLowerCase() &&
					market.quote.toLowerCase() === quote.toLowerCase(),
			),
			(market) => market.base === base && market.quote === quote,
		);
		return toResolution(matches, () => suggest(directory, base));
	}
	const matches = preferExactCase(
		directory.markets.filter((market) => market.base.toLowerCase() === text.toLowerCase()),
		(market) => market.base === text,
	);
	return toResolution(matches, () => suggest(directory, text));
}

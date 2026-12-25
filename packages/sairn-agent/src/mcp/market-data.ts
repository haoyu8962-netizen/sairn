import {
	buildMarketDirectory,
	type MarketDirectory,
	type MarketEntry,
	type MarketResolution,
	resolveMarket,
	USDC_TOKEN_INDEX,
} from "@sairn/hl-core/market-ids";
import { isDraftMarket } from "@sairn/hl-core/order-link";
import { getSpotTokenDisplayNames } from "@sairn/hl-core/spot-token-display-names";
import Big from "big.js";
import { ToolError } from "./errors.ts";
import type { CallScope, InfoClient } from "./info-client.ts";
import {
	isDisplayName,
	isProtocolCoin,
	type PerpContext,
	type PerpSnapshot,
	readPerpSnapshot,
	readSpotSnapshot,
	type SpotContext,
	type SpotSnapshot,
	upstreamInvalid,
} from "./upstream.ts";

/**
 * Per instance: the market list for 60 seconds, prices until five seconds after they were asked for (ADR 0071). Prices
 * whose answer took longer than that still serve the call that waited for them. Every answer says when they were read.
 */
export const MARKET_LIST_TTL_MS = 60_000;
export const PRICE_TTL_MS = 5_000;
const SLOW_PRICE_TTL_MS = 1_000;
const BOOK_KEY = "marketBook";

export interface MarketBook {
	directory: MarketDirectory;
	/** Spot token index → the full name its deployer wrote; untrusted text. */
	tokenFullNames: ReadonlyMap<number, string>;
	/** Spot token index → the name Sairn shows (`UBTC` shows as BTC); only names that pass `isDisplayName`. */
	tokenNames: ReadonlyMap<number, string>;
	/** Spot token index → its protocol name (`UBTC`), only names that pass `isDisplayName`. */
	tokenProtocolNames: ReadonlyMap<number, string>;
	/** Every protocol token name of the list, to check a token an account answer names (a fee token). */
	knownTokens: ReadonlySet<string>;
	/** Protocol coin (`BTC`, `@142`) → its market, for reading account data. */
	byCoin: ReadonlyMap<string, MarketEntry>;
	/** Spot asset ID → the pair's base and quote token indexes, to check a fresh answer against. */
	spotPairTokens: ReadonlyMap<number, readonly [number, number]>;
	/**
	 * Market list entries Hyperliquid sent that could not be read. While any exist the list may be missing a market
	 * that shares a name, so no market is resolved from it and nothing is drafted.
	 */
	unreadable: number;
	/** Readable, listed markets left out because a name in them is not one Sairn shows (spaces, punctuation). */
	hidden: number;
}

export interface MarketPrices {
	mark: string;
	mid: string | null;
	prevDay: string;
	dayVolumeUsdc: string;
	perp: Pick<PerpContext, "funding" | "openInterest" | "oraclePx"> | null;
}

/** An answer about every market, with the moment just before it was asked for. */
export type Timed<Snapshot> = Snapshot & { readAt: number };

/** The moment the older of the answers behind some prices was asked for. */
export function pricesAsOf(...snapshots: readonly Timed<unknown>[]): string {
	return new Date(Math.min(...snapshots.map(({ readAt }) => readAt))).toISOString();
}

export interface FreshMarket {
	/** The market as the answers the prices came from describe it. */
	market: MarketEntry;
	/** Whether a link may draft it, decided from that same answer. */
	draftable: boolean;
	prices: MarketPrices;
	pricesAsOf: string;
}

/** What a tool may show for a market in a list or as a candidate. */
export function describeCandidate(entry: MarketEntry) {
	return { market: entry.id, kind: entry.kind, assetId: entry.assetId, coin: entry.coin };
}

/** Whether every name of the entry is one Sairn may show as a name, not only as untrustedText. */
function isPresentable(entry: MarketEntry): boolean {
	return isProtocolCoin(entry.coin) && isDisplayName(entry.base) && isDisplayName(entry.quote);
}

function directoryOf(directory: MarketDirectory, markets: readonly MarketEntry[]): MarketDirectory {
	const byId = new Map<string, MarketEntry[]>();
	const byAssetId = new Map<number, MarketEntry>();
	for (const market of markets) {
		byId.set(market.id, [...(byId.get(market.id) ?? []), market]);
		byAssetId.set(market.assetId, market);
	}
	return { network: directory.network, markets, byId, byAssetId };
}

/** The directory of the presentable markets in the answers, and how many were left out. */
function buildPresentableDirectory(
	network: MarketDirectory["network"],
	perp: PerpSnapshot | null,
	spot: SpotSnapshot | null,
): { directory: MarketDirectory; hidden: number } {
	const full = buildMarketDirectory(network, perp?.meta, spot?.meta);
	const markets = full.markets.filter(isPresentable);
	const listed =
		(perp?.meta.universe.filter((asset) => asset.isDelisted !== true).length ?? 0) + (spot?.meta.universe.length ?? 0);
	return { directory: directoryOf(full, markets), hidden: listed - markets.length };
}

function sameEntry(left: MarketEntry, right: MarketEntry): boolean {
	return (
		left.id === right.id &&
		left.kind === right.kind &&
		left.assetId === right.assetId &&
		left.coin === right.coin &&
		left.base === right.base &&
		left.quote === right.quote &&
		left.quoteToken === right.quoteToken &&
		left.szDecimals === right.szDecimals &&
		left.maxLeverage === right.maxLeverage &&
		left.onlyIsolated === right.onlyIsolated
	);
}

function staleData(): ToolError {
	return new ToolError(
		"STALE_DATA",
		"The market list changed while Sairn was reading it.",
		"Call the tool once more, and tell the user if the market's details changed.",
	);
}

function incompleteList(): ToolError {
	return new ToolError(
		"UPSTREAM_INVALID",
		"Hyperliquid's market list has entries Sairn cannot read, so it cannot tell for sure which market is meant.",
		"Call the tool once more later. Do not guess the market.",
	);
}

export class MarketData {
	readonly #info: InfoClient;

	constructor(info: InfoClient) {
		this.#info = info;
	}

	perpSnapshot(scope: CallScope): Promise<Timed<PerpSnapshot>> {
		return this.#snapshot("metaAndAssetCtxs", readPerpSnapshot, scope);
	}

	spotSnapshot(scope: CallScope): Promise<Timed<SpotSnapshot>> {
		return this.#snapshot("spotMetaAndAssetCtxs", readSpotSnapshot, scope);
	}

	#snapshot<Snapshot>(type: string, read: (value: unknown) => Snapshot, scope: CallScope): Promise<Timed<Snapshot>> {
		const ttl = ({ readAt }: Timed<Snapshot>) =>
			Math.min(Math.max(readAt + PRICE_TTL_MS - this.#info.now(), SLOW_PRICE_TTL_MS), PRICE_TTL_MS);
		return this.#info.cached(type, ttl, scope, async (loadScope) => {
			const readAt = this.#info.now();
			return { ...read(await this.#info.post({ type }, loadScope)), readAt };
		});
	}

	/** The market list for reading, cached for a minute; a list with unreadable entries only for as long as prices. */
	book(scope: CallScope): Promise<MarketBook> {
		const ttl = (book: MarketBook) => (book.unreadable > 0 ? PRICE_TTL_MS : MARKET_LIST_TTL_MS);
		return this.#info.cached(BOOK_KEY, ttl, scope, async (loadScope) => {
			const [perp, spot] = await Promise.all([this.perpSnapshot(loadScope), this.spotSnapshot(loadScope)]);
			const { directory, hidden } = buildPresentableDirectory(this.#info.network, perp, spot);
			const tokenFullNames = new Map<number, string>();
			for (const token of spot.meta.tokens) {
				if (token.fullName !== null) tokenFullNames.set(token.index, token.fullName);
			}
			const tokenNames = new Map<number, string>();
			for (const [index, name] of getSpotTokenDisplayNames(
				spot.meta.tokens,
				this.#info.network === "mainnet" ? "Mainnet" : "Testnet",
			)) {
				if (isDisplayName(name)) tokenNames.set(index, name);
			}
			const tokenProtocolNames = new Map<number, string>();
			for (const token of spot.meta.tokens) {
				if (isDisplayName(token.name)) tokenProtocolNames.set(token.index, token.name);
			}
			const byCoin = new Map(directory.markets.map((entry) => [entry.coin, entry]));
			const spotPairTokens = new Map(spot.meta.universe.map((pair) => [10000 + pair.index, pair.tokens] as const));
			return {
				directory,
				tokenFullNames,
				tokenNames,
				tokenProtocolNames,
				knownTokens: new Set(tokenProtocolNames.values()),
				byCoin,
				spotPairTokens,
				unreadable: perp.unreadable + spot.unreadable,
				hidden,
			};
		});
	}

	/**
	 * The one market `input` names in the cached list, or AMBIGUOUS_MARKET / MARKET_NOT_FOUND with the candidates to
	 * offer the user. For reading only; drafting resolves in fresh answers (`resolveForDraft`).
	 */
	async resolve(input: string, scope: CallScope): Promise<{ book: MarketBook; market: MarketEntry }> {
		const book = await this.book(scope);
		if (book.unreadable > 0) throw incompleteList();
		const resolution = resolveMarket(book.directory, input);
		if (resolution.status !== "found") throw resolutionError(resolution);
		return { book, market: resolution.market };
	}

	/**
	 * Both market answers of one round and the directory they make together. Each is as old as the price cache allows, or
	 * older by the time the other one took to come; `pricesAsOf` says so, and the confirmation page checks again.
	 */
	async #snapshots(scope: CallScope, requireComplete: boolean): Promise<Snapshots> {
		const [perp, spot] = await Promise.all([this.perpSnapshot(scope), this.spotSnapshot(scope)]);
		if (requireComplete && perp.unreadable + spot.unreadable > 0) throw incompleteList();
		return { perp, spot, directory: buildPresentableDirectory(this.#info.network, perp, spot).directory };
	}

	/**
	 * Fresh prices (as old as the price cache allows) for a market resolved in the cached list, from answers whose metadata must
	 * describe the market exactly as the cached list does (name, asset ID, collateral or pair tokens, precision,
	 * leverage, listing). The fresh entry is built from both answers, as the cached one was, so names that depend on
	 * the spot token list (a perp's collateral) compare alike. When they differ, the cached list is dropped and
	 * STALE_DATA is returned, so nothing is computed from a list that no longer matches.
	 */
	async fresh(market: MarketEntry, scope: CallScope): Promise<FreshMarket> {
		const book = await this.book(scope);
		const snapshots = await this.#snapshots(scope, false);
		const current = snapshots.directory.byAssetId.get(market.assetId);
		if (!this.#unchanged(book, snapshots, market, current)) throw staleData();
		return priced(snapshots, current);
	}

	/**
	 * The market a draft names: resolved in the cached list, then resolved again from the raw input in one round of
	 * fresh, complete answers (no older than the price cache allows) with its prices from the same answers. The second
	 * resolution must be unique (AMBIGUOUS_MARKET when a market listed since then shares the name) and the same market
	 * with the same details (STALE_DATA otherwise, and the cached list is dropped so every tool reads it again).
	 */
	async resolveForDraft(input: string, scope: CallScope): Promise<FreshMarket & { directory: MarketDirectory }> {
		const { book, market } = await this.resolve(input, scope);
		const snapshots = await this.#snapshots(scope, true);
		const resolution = resolveMarket(snapshots.directory, input);
		if (resolution.status === "ambiguous") {
			this.#info.invalidate(BOOK_KEY);
			throw resolutionError(resolution);
		}
		const current = resolution.status === "found" ? resolution.market : undefined;
		if (!this.#unchanged(book, snapshots, market, current)) throw staleData();
		return { ...priced(snapshots, current), directory: snapshots.directory };
	}

	/** Whether the fresh entry is the cached one, spot pair tokens included; when not, the cached list is dropped. */
	#unchanged(
		book: MarketBook,
		snapshots: Snapshots,
		cached: MarketEntry,
		current: MarketEntry | undefined,
	): current is MarketEntry {
		const pair = snapshots.spot.meta.universe.find((candidate) => 10000 + candidate.index === cached.assetId);
		const tokens = book.spotPairTokens.get(cached.assetId);
		const samePair =
			cached.kind === "perp" ||
			(pair !== undefined && tokens !== undefined && pair.tokens[0] === tokens[0] && pair.tokens[1] === tokens[1]);
		if (current !== undefined && sameEntry(current, cached) && samePair) return true;
		this.#info.invalidate(BOOK_KEY);
		return false;
	}
}

interface Snapshots {
	perp: Timed<PerpSnapshot>;
	spot: Timed<SpotSnapshot>;
	directory: MarketDirectory;
}

/** The error for an input that names no market or several; the messages never repeat the input. */
function resolutionError(resolution: Exclude<MarketResolution, { status: "found" }>): ToolError {
	if (resolution.status === "ambiguous") {
		return new ToolError(
			"AMBIGUOUS_MARKET",
			"The market argument matches more than one market.",
			"Show the candidates to the user and let them choose. Do not pick one yourself.",
			{ candidates: resolution.candidates.slice(0, 10).map(describeCandidate) },
		);
	}
	return new ToolError(
		"MARKET_NOT_FOUND",
		"No market matches the market argument. Write perp:BTC for a perpetual or spot:BTC/USDC for a spot pair.",
		"Call get_markets with a query, or show the suggestions to the user.",
		{ suggestions: resolution.suggestions.map(describeCandidate) },
	);
}

/** The market's prices from the answers its entry was built from. */
function priced(snapshots: Snapshots, market: MarketEntry): FreshMarket {
	const found = {
		market,
		draftable: canDraft(snapshots.directory, market),
		pricesAsOf: pricesAsOf(snapshots.perp, snapshots.spot),
	};
	if (market.kind === "perp") {
		const context = snapshots.perp.contexts[market.assetId];
		if (!context) throw upstreamInvalid("market price");
		return {
			...found,
			prices: {
				mark: context.markPx,
				mid: context.midPx,
				prevDay: context.prevDayPx,
				dayVolumeUsdc: context.dayNtlVlm,
				perp: { funding: context.funding, openInterest: context.openInterest, oraclePx: context.oraclePx },
			},
		};
	}
	const context: SpotContext | undefined = snapshots.spot.contexts.get(market.coin);
	if (!context) throw upstreamInvalid("market price");
	return {
		...found,
		prices: {
			mark: context.markPx,
			mid: context.midPx,
			prevDay: context.prevDayPx,
			dayVolumeUsdc: context.dayNtlVlm,
			perp: null,
		},
	};
}

/**
 * A token an account answer names (a fee token), shown as a name only when the spot token list has a token of that
 * name; anything else is returned as untrustedText.
 */
export function knownTokenName(book: MarketBook, name: string): { name: string | null; untrusted: string | null } {
	return book.knownTokens.has(name) ? { name, untrusted: null } : { name: null, untrusted: name };
}

/** Whether a link may draft this market: on the draft list, and the only market that shows this ID. */
export function canDraft(directory: MarketDirectory, entry: MarketEntry): boolean {
	return isDraftMarket(directory.network, entry) && directory.byId.get(entry.id)?.length === 1;
}

/**
 * The USDC price of each spot token that trades against USDC (token index 0), from the pair's mark price; when a
 * token has several USDC pairs the one with the lowest pair index counts. Tokens without such a pair have no price.
 */
export function spotTokenUsdcPrices(snapshot: SpotSnapshot): Map<number, string> {
	const prices = new Map<number, string>();
	const pairs = [...snapshot.meta.universe].sort((left, right) => left.index - right.index);
	for (const pair of pairs) {
		const [base, quote] = pair.tokens;
		if (quote !== USDC_TOKEN_INDEX || prices.has(base)) continue;
		const context = snapshot.contexts.get(pair.name);
		if (context && Big(context.markPx).gt(0)) prices.set(base, context.markPx);
	}
	return prices;
}

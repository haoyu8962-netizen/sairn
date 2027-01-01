import type { UserFillsResponse, UserTwapSliceFillsResponse } from "@nktkas/hyperliquid";
import Big from "big.js";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { getToolbarNonZeroPnl } from "@/domain/trade/trading-toolbar-metrics";
import type { NumberFormatters } from "@/lib/format";
import type { UnifiedMarket } from "@/lib/hyperliquid";
import { fetchHistoryPageWithRetry, fetchTimeRangeHistory } from "@/lib/trade/history-pagination";
import { HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, requestPacedItemWeightedPage } from "@/lib/trade/history-walk-pacer";
import type { InfoWeightPacer } from "@/lib/trade/info-weight-pacer";

export const TWAP_SLICE_FILLS_EXPORT_LIMIT = 10_000;
/** Largest page observed from `userTwapSliceFillsByTime`; the pacer reserves its weight before each request. */
export const TWAP_SLICE_FILLS_OBSERVED_PAGE_SIZE = 2_000;

const FEE_DECIMALS = 5;
const EXACT_FEE_LIMIT = new Big("0.001");

const UNSIGNED_DECIMAL_PATTERN = /^\d+(?:\.\d+)?$/;
const SIGNED_DECIMAL_PATTERN = /^-?\d+(?:\.\d+)?$/;
const TRANSACTION_HASH_PATTERN = /^0x[a-fA-F0-9]{64}$/;
const ACCOUNT_ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

export function isValidUserFillHistoryItem(item: unknown): item is UserFillsResponse[number] {
	if (!isRecord(item)) return false;
	return (
		typeof item.time === "number" &&
		Number.isSafeInteger(item.time) &&
		item.time >= 0 &&
		typeof item.oid === "number" &&
		Number.isSafeInteger(item.oid) &&
		item.oid >= 0 &&
		typeof item.tid === "number" &&
		Number.isSafeInteger(item.tid) &&
		item.tid >= 0 &&
		typeof item.coin === "string" &&
		item.coin.length > 0 &&
		typeof item.hash === "string" &&
		TRANSACTION_HASH_PATTERN.test(item.hash) &&
		typeof item.px === "string" &&
		UNSIGNED_DECIMAL_PATTERN.test(item.px) &&
		typeof item.sz === "string" &&
		UNSIGNED_DECIMAL_PATTERN.test(item.sz) &&
		typeof item.startPosition === "string" &&
		SIGNED_DECIMAL_PATTERN.test(item.startPosition) &&
		typeof item.closedPnl === "string" &&
		SIGNED_DECIMAL_PATTERN.test(item.closedPnl) &&
		typeof item.fee === "string" &&
		SIGNED_DECIMAL_PATTERN.test(item.fee) &&
		typeof item.feeToken === "string" &&
		item.feeToken.length > 0 &&
		typeof item.dir === "string" &&
		item.dir.length > 0 &&
		typeof item.crossed === "boolean" &&
		(item.side === "A" || item.side === "B") &&
		isValidUserFillLiquidation(item.liquidation) &&
		(item.twapId === null || (typeof item.twapId === "number" && Number.isSafeInteger(item.twapId) && item.twapId >= 0))
	);
}

function isValidUserFillLiquidation(value: unknown): boolean {
	if (value === undefined) return true;
	if (!isRecord(value)) return false;
	return (
		typeof value.markPx === "string" &&
		UNSIGNED_DECIMAL_PATTERN.test(value.markPx) &&
		(value.method === "market" || value.method === "backstop") &&
		(value.liquidatedUser === undefined ||
			(typeof value.liquidatedUser === "string" && ACCOUNT_ADDRESS_PATTERN.test(value.liquidatedUser)))
	);
}

export function filterNonTwapUserFills(fills: UserFillsResponse): UserFillsResponse {
	return fills.filter((fill) => fill.twapId === null);
}

export function getUserFillKey(fill: UserFillsResponse[number]): string {
	return `${fill.time}:${fill.coin}:${fill.tid}`;
}

export function isValidUserTwapSliceFillHistoryItem(item: unknown): item is UserTwapSliceFillsResponse[number] {
	if (!isRecord(item)) return false;
	return (
		typeof item.twapId === "number" &&
		Number.isSafeInteger(item.twapId) &&
		item.twapId >= 0 &&
		isValidUserFillHistoryItem(item.fill)
	);
}

export function getUserTwapSliceFillKey(entry: UserTwapSliceFillsResponse[number]): string {
	return getUserFillKey(entry.fill);
}

export function normalizeUserTwapSliceFills(entries: UserTwapSliceFillsResponse): UserFillsResponse {
	return entries.map((entry) => ({ ...entry.fill, twapId: entry.twapId }));
}

export interface UserTwapSliceFillHistoryResult {
	items: UserFillsResponse;
	truncated: boolean;
}

interface FetchUserTwapSliceFillHistoryOptions {
	endTime: number;
	maxPages?: number;
	pacer: InfoWeightPacer;
	signal: AbortSignal;
}

/**
 * Walks `userTwapSliceFillsByTime` forward from the epoch. The page size of this endpoint is not
 * documented, so paging ends on an empty or overlap-only page instead of on a short page, and an
 * out-of-order page fails closed. Only the latest {@link TWAP_SLICE_FILLS_EXPORT_LIMIT} fills are kept.
 * Every attempt, retries included, waits for room for a full page in `pacer` (the tab's shared history
 * pacer in production) and is recorded against it: a returned page at its item-weighted cost, any
 * other outcome at the full-page reserve, since the server may have counted it. A 408, 429 or 5xx
 * attempt is retried up to three times, and a 429 without `Retry-After` waits
 * {@link HISTORY_WALK_RATE_LIMIT_FALLBACK_MS}.
 */
export async function fetchUserTwapSliceFillHistory(
	requestPage: (startTime: number, endTime: number, signal: AbortSignal) => Promise<UserTwapSliceFillsResponse>,
	options: FetchUserTwapSliceFillHistoryOptions,
): Promise<UserTwapSliceFillHistoryResult> {
	const { pacer } = options;

	const result = await fetchTimeRangeHistory({
		endTime: options.endTime,
		fetchPage: (startTime, endTime, signal) =>
			fetchHistoryPageWithRetry(
				(requestSignal) =>
					requestPacedItemWeightedPage(
						pacer,
						TWAP_SLICE_FILLS_OBSERVED_PAGE_SIZE,
						(pacedSignal) => requestPage(startTime, endTime, pacedSignal),
						requestSignal,
					),
				{ rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal },
			),
		getKey: getUserTwapSliceFillKey,
		getTime: (entry: UserTwapSliceFillsResponse[number]) => entry.fill.time,
		...(options.maxPages === undefined ? {} : { maxPages: options.maxPages }),
		requireAscending: true,
		retainLatestItems: TWAP_SLICE_FILLS_EXPORT_LIMIT,
		reportRetentionLoss: true,
		signal: options.signal,
		validateItem: isValidUserTwapSliceFillHistoryItem,
	});
	return {
		items: normalizeUserTwapSliceFills(result.items),
		truncated: result.truncated,
	};
}

export function getUserFillNotional(fill: UserFillsResponse[number]): string | null {
	try {
		return new Big(fill.px).times(fill.sz).toString();
	} catch {
		return null;
	}
}

/**
 * A fill's closed PnL as the official terminal shows it (`l4`), net of the fee: the exchange's
 * `closedPnl` leaves the fee out, so a fee paid in the market's quote or collateral token is
 * subtracted as is and any other fee (a spot buy pays in the base token) at the fill price. An
 * opening fill therefore shows its fee as a loss. Null when the result is zero, when a value is not
 * a number, or when the catalog cannot tell the market's quote token while a fee was paid.
 */
export function getUserFillNetClosedPnl(
	fill: Pick<UserFillsResponse[number], "closedPnl" | "coin" | "fee" | "feeToken" | "px">,
	market: UnifiedMarket | undefined,
): string | null {
	try {
		const closedPnl = new Big(fill.closedPnl);
		const fee = new Big(fill.fee);
		if (fee.eq(0)) return getToolbarNonZeroPnl(closedPnl.toString());
		const quoteToken = getUserFillQuoteToken(fill, market);
		if (quoteToken === null) return null;
		const feeInQuote = fill.feeToken === quoteToken ? fee : fee.times(fill.px);
		return getToolbarNonZeroPnl(closedPnl.minus(feeInQuote).toString());
	} catch {
		return null;
	}
}

export function getUserFillQuoteToken(
	{ coin, feeToken }: Pick<UserFillsResponse[number], "coin" | "feeToken">,
	market: UnifiedMarket | undefined,
): string | null {
	if (coin.startsWith("#")) return feeToken;
	if (market?.kind === "spot") return market.tokensInfo[1]?.name ?? null;
	if (market?.kind === "builderPerp") return market.quoteToken?.name ?? null;
	if (market?.kind === "perp") return DEFAULT_QUOTE_TOKEN;
	return coin.includes(":") || coin.includes("/") || coin.startsWith("@") ? null : DEFAULT_QUOTE_TOKEN;
}

export function formatUserFillNetPnl(
	amount: string,
	quoteToken: string | null,
	{ formatToken, formatUSD }: Pick<NumberFormatters, "formatToken" | "formatUSD">,
	getTokenDisplayName: (token: string) => string,
): string {
	if (quoteToken === DEFAULT_QUOTE_TOKEN) return formatUSD(amount, { signDisplay: "exceptZero" });
	return formatToken(amount, {
		compact: false,
		decimals: 2,
		signDisplay: "exceptZero",
		symbol: quoteToken === null ? undefined : getTokenDisplayName(quoteToken),
	});
}

/**
 * A fill's fee in its token, with five decimals. A spot buy pays in the base token, where five decimals
 * turn 0.0000035 UBTC (a $500 buy) into zero and 0.000015 UBTC into 0.00002, so a fee or rebate below
 * 0.001 keeps every digit the exchange sent. From 0.001 up the rounding stays within 0.5% of the fee.
 */
export function formatUserFillFee(
	{ fee, feeToken }: Pick<UserFillsResponse[number], "fee" | "feeToken">,
	{ formatDecimalString, formatToken }: Pick<NumberFormatters, "formatDecimalString" | "formatToken">,
	getTokenDisplayName: (token: string) => string,
): string {
	const symbol = getTokenDisplayName(feeToken);
	if (needsExactFee(fee)) return `${formatDecimalString(fee)} ${symbol}`;
	return formatToken(fee, { compact: false, decimals: FEE_DECIMALS, symbol });
}

function needsExactFee(fee: string): boolean {
	if (!SIGNED_DECIMAL_PATTERN.test(fee)) return false;
	const size = new Big(fee).abs();
	return size.gt(0) && size.lt(EXACT_FEE_LIMIT);
}

export function hasUserFillExplorerTransaction(fill: UserFillsResponse[number]): boolean {
	return !/^0x0{64}$/i.test(fill.hash);
}

export function mergeUserFillSources(...sources: ReadonlyArray<UserFillsResponse | undefined>): UserFillsResponse {
	const fillsById = new Map<string, UserFillsResponse[number]>();

	for (const source of sources) {
		for (const fill of source ?? []) {
			fillsById.set(getUserFillKey(fill), fill);
		}
	}

	return [...fillsById.values()].sort((a, b) => b.time - a.time);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

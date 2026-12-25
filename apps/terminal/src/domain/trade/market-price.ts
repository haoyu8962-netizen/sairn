import { toBig } from "@/lib/trade/numbers";

export const LIVE_MARK_MAX_STALE_MS = 10_000;
export const LIVE_EXECUTION_PRICE_MAX_AGE_MS = 10_000;

export type MarkPriceStatus = "idle" | "loading" | "success" | "stale" | "error";

type SubscriptionStatus = "idle" | "subscribing" | "active" | "error";

export interface FastMarketPrice {
	markPx?: string;
	midPx?: string | null;
}

interface ResolveFastMarketPriceInput {
	coin: string;
	enabled: boolean;
	data: Readonly<Record<string, FastMarketPrice>> | undefined;
	subscriptionStatus: SubscriptionStatus;
	isStale: boolean;
	lastMessageAt: number | undefined;
}

interface ActiveMarketPriceEvent {
	coin: string;
	ctx: FastMarketPrice;
}

interface ResolveActiveMarketPriceInput {
	coin: string;
	enabled: boolean;
	data: ActiveMarketPriceEvent | undefined;
	subscriptionStatus: SubscriptionStatus;
	isStale: boolean;
	lastMessageAt: number | undefined;
}

export interface LiveMarketPriceSnapshot {
	markPx: string | undefined;
	midPx: string | null | undefined;
	status: MarkPriceStatus;
	receivedAt: number | undefined;
	midReceivedAt: number | undefined;
}

type MarketValue = string | number | null | undefined;

export type MarketHeadlinePriceSource = "assetCtxMid" | "assetCtxMark" | null;

export interface MarketHeadlinePriceSample {
	source: MarketHeadlinePriceSource;
	value: MarketValue;
}

function getPositivePrice(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	return toBig(value)?.gt(0) ? value : undefined;
}

export function selectMarketHeadlinePrice({
	assetCtxMidPx,
	assetCtxMarkPx,
}: {
	assetCtxMidPx: MarketValue;
	assetCtxMarkPx: MarketValue;
}): MarketHeadlinePriceSample {
	if (isPositivePrice(assetCtxMidPx)) return { source: "assetCtxMid", value: assetCtxMidPx };
	if (assetCtxMidPx == null && isPositivePrice(assetCtxMarkPx))
		return { source: "assetCtxMark", value: assetCtxMarkPx };
	return { source: null, value: undefined };
}

/**
 * Each market's mid, or its mark while its book has no mid, keyed by coin like `allMids`, which shows the
 * last trade instead of the mark there. A market without a valid price is left out, and a frame without
 * any valid price is no snapshot at all.
 */
export function getFastMarketMids(
	data: Readonly<Record<string, FastMarketPrice>> | undefined,
): Record<string, string> | undefined {
	if (!data) return undefined;
	const mids: Record<string, string> = {};
	for (const [coin, price] of Object.entries(data)) {
		const { value } = selectMarketHeadlinePrice({ assetCtxMidPx: price.midPx, assetCtxMarkPx: price.markPx });
		if (typeof value === "string") mids[coin] = value;
	}
	return Object.keys(mids).length > 0 ? mids : undefined;
}

function isPositivePrice(value: MarketValue): boolean {
	return toBig(value)?.gt(0) === true;
}

export function resolveFastMarketPrice({
	coin,
	enabled,
	data,
	subscriptionStatus,
	isStale,
	lastMessageAt,
}: ResolveFastMarketPriceInput): LiveMarketPriceSnapshot {
	const fastPrice = data?.[coin];
	const markPx = getPositivePrice(fastPrice?.markPx);
	const midPx = fastPrice?.midPx === null ? null : getPositivePrice(fastPrice?.midPx);
	const midReceivedAt = midPx !== undefined ? lastMessageAt : undefined;

	if (!enabled) return { markPx, midPx, status: "idle", receivedAt: lastMessageAt, midReceivedAt };
	if (subscriptionStatus === "error") {
		return { markPx, midPx, status: "error", receivedAt: lastMessageAt, midReceivedAt };
	}
	if (subscriptionStatus !== "active" || !data) {
		return { markPx, midPx, status: "loading", receivedAt: lastMessageAt, midReceivedAt };
	}
	if (!markPx) return { markPx, midPx, status: "error", receivedAt: lastMessageAt, midReceivedAt };
	if (lastMessageAt === undefined) {
		return { markPx, midPx, status: "loading", receivedAt: lastMessageAt, midReceivedAt };
	}

	return {
		markPx,
		midPx,
		status: isStale ? "stale" : "success",
		receivedAt: lastMessageAt,
		midReceivedAt,
	};
}

export function resolveActiveMarketPrice({
	coin,
	enabled,
	data,
	subscriptionStatus,
	isStale,
	lastMessageAt,
}: ResolveActiveMarketPriceInput): LiveMarketPriceSnapshot {
	const matchesCoin = data?.coin === coin;
	const markPx = matchesCoin ? getPositivePrice(data.ctx.markPx) : undefined;
	const midPx = matchesCoin ? (data.ctx.midPx === null ? null : getPositivePrice(data.ctx.midPx)) : undefined;

	const midReceivedAt = midPx !== undefined ? lastMessageAt : undefined;
	if (!enabled) return { markPx, midPx, status: "idle", receivedAt: lastMessageAt, midReceivedAt };
	if (subscriptionStatus === "error") {
		return { markPx, midPx, status: "error", receivedAt: lastMessageAt, midReceivedAt };
	}
	if (subscriptionStatus !== "active" || !data || !matchesCoin) {
		return { markPx, midPx, status: "loading", receivedAt: lastMessageAt, midReceivedAt };
	}
	if (!markPx) return { markPx, midPx, status: "error", receivedAt: lastMessageAt, midReceivedAt };

	return {
		markPx,
		midPx,
		status: isStale ? "stale" : "success",
		receivedAt: lastMessageAt,
		midReceivedAt,
	};
}

export function isLiveMarkPriceReady(
	status: MarkPriceStatus,
	markPx: string | undefined,
	receivedAt: number | undefined,
	now = Date.now(),
): boolean {
	if (status !== "success" || !getPositivePrice(markPx) || receivedAt === undefined) return false;
	const age = now - receivedAt;
	return age >= 0 && age <= LIVE_MARK_MAX_STALE_MS;
}

export function getOrderEntryReferencePrice(
	market:
		| {
				midPx?: string | null;
				markPx?: string;
				markPriceStatus?: MarkPriceStatus;
				midPriceReceivedAt?: number;
				markPriceReceivedAt?: number;
		  }
		| undefined,
	now = Date.now(),
): string | undefined {
	const price = market?.midPx ?? market?.markPx;
	const receivedAt = market?.midPx == null ? market?.markPriceReceivedAt : market?.midPriceReceivedAt;
	return isLiveMarkPriceReady(market?.markPriceStatus ?? "idle", price, receivedAt, now) ? price : undefined;
}

export function isLiveExecutionPriceReceiptFresh(receivedAt: number | undefined, now = performance.now()): boolean {
	if (receivedAt === undefined || !Number.isFinite(receivedAt) || !Number.isFinite(now)) return false;
	const age = now - receivedAt;
	return age >= 0 && age <= LIVE_EXECUTION_PRICE_MAX_AGE_MS;
}

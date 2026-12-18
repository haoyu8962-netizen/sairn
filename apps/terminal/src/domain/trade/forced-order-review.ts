import { getFrontendMarketOrderPrice } from "@sairn/hl-core/rounding";
import type { HyperliquidEnv } from "@sairn/hl-react";
import type { OrderType } from "@/config/trade";
import type { AssetAvailabilityStatus } from "@/domain/trade/order/availability";
import { hasOpenLeverageChange } from "@/lib/trade/leverage-change-tracker";
import { type MarginMode, readExactMarginSettings } from "@/lib/trade/margin-mode";
import { toBig } from "@/lib/trade/numbers";
import type { Side } from "@/lib/trade/types";

/**
 * A review the user must see whatever the saved confirmation preference says: an order the user
 * did not type (an AI draft) is shown with its market, amount, account and network, and its
 * confirm control ignores presses for `FORCED_REVIEW_ACTIVATION_DELAY_MS` after it opens.
 */
export interface ForcedOrderReview {
	network: HyperliquidEnv;
	accountAddress: `0x${string}`;
	source: "ai-draft";
}

/**
 * What an order-entry surface needs to submit its current form through a forced review: the review
 * itself, the draft's client order ID for the first submission only, and a callback that learns
 * whether the order reached the exchange call.
 */
export interface ForcedOrderSubmit {
	review: ForcedOrderReview;
	clientOrderId?: `0x${string}`;
	/**
	 * Claims `clientOrderId` for one submission right before the order carrying it is sent, then asks the exchange
	 * whether the ID is still unknown for the account; anything but a claim sends nothing. The claim keeps one browser
	 * from submitting the same draft twice, from one tab or two; the exchange check covers a submission made from
	 * another browser or device before it, not one made at the same moment.
	 */
	claimClientOrderId?: (context: ClientOrderIdClaimContext) => Promise<ClientOrderIdClaimResult>;
	onSettled?: (outcome: { handedOff: boolean }) => void;
}

/** What the submission gives the claim: its network and that network's info client, for one fresh `orderStatus` request. */
export interface ClientOrderIdClaimContext {
	network: HyperliquidEnv;
	info: {
		orderStatus(params: { user: `0x${string}`; oid: `0x${string}` }, signal?: AbortSignal): Promise<unknown>;
	};
}

/**
 * `null`: the ID cannot be claimed this time (taken in this browser, the draft no longer current, the lock not granted
 * in time); `"unsupported"`: this browser cannot keep claims at all (no Web Locks, no storage or a claim record it
 * cannot read or write); `"used"`: the exchange already knows the ID; `"unchecked"`: the exchange could not be asked
 * or its answer was not understood.
 */
export type ClientOrderIdClaimResult = ClientOrderIdClaim | "used" | "unchecked" | "unsupported" | null;

/** A claimed client order ID; the submission that claimed it settles it once with whether it was handed off. */
export interface ClientOrderIdClaim {
	settle(handedOff: boolean): Promise<void> | void;
	/**
	 * Whether the draft behind the ID may still be sent; checked after every wait between the claim and the exchange
	 * call, the last time at the exchange call itself. `false` sends nothing and releases the claim.
	 */
	isCurrent(): boolean;
}

export interface OrderReviewIdentity {
	network: HyperliquidEnv;
	accountAddress: string;
}

/** A presentation guard against an accidental double press, not a security control. */
export const FORCED_REVIEW_ACTIVATION_DELAY_MS = 1000;

export function matchesForcedReviewIdentity(
	review: ForcedOrderReview,
	identity: OrderReviewIdentity | null | undefined,
): boolean {
	if (!identity) return false;
	return (
		identity.network === review.network && identity.accountAddress.toLowerCase() === review.accountAddress.toLowerCase()
	);
}

interface ForcedReviewWorstPriceParams {
	assetId: number;
	side: Side;
	orderType: OrderType;
	szDecimals: number;
	referencePx: number | string;
	slippageBps: number | string;
}

/**
 * The worst price a market order can fill at: the protocol price the FrontendMarket order is
 * signed with for this reference price and slippage. The review shows it and passes it to the
 * submit path as `worstPriceLimit`; other order types have no such row.
 */
export function getForcedReviewWorstPrice(params: ForcedReviewWorstPriceParams): string | undefined {
	if (params.orderType !== "market") return undefined;
	const price = getFrontendMarketOrderPrice({
		assetId: params.assetId,
		side: params.side,
		szDecimals: params.szDecimals,
		markPx: params.referencePx,
		slippageBps: params.slippageBps,
	});
	return toBig(price)?.gt(0) ? price : undefined;
}

/**
 * Whether the price about to be signed is worse for the user than the limit the review showed:
 * higher for a buy, lower for a sell. Both are protocol-rounded price strings; an unreadable
 * value counts as worse so the order is not sent.
 */
export function isWorseThanWorstPriceLimit(side: Side, signedPrice: string | number, limit: string): boolean {
	const signed = toBig(signedPrice);
	const bound = toBig(limit);
	if (!signed || !bound || bound.lte(0) || signed.lte(0)) return true;
	return side === "buy" ? signed.gt(bound) : signed.lt(bound);
}

/**
 * The leverage and margin mode a forced review of a perp order showed, read from the exchange's
 * live per-asset settings when it opened. `null` means the setting was unknown, which fails closed.
 */
export interface ReviewedMarginSettings {
	leverage: number | null;
	marginMode: MarginMode | null;
}

/** The exchange's live leverage and margin mode for the selected perp market (`activeAssetData`). */
export interface LiveMarginSettings {
	/** Identifies the network, account and market in the record of leverage changes this page sent. */
	changeKey: string;
	accountAddress: string | undefined;
	assetId: number | undefined;
	status: AssetAvailabilityStatus;
	receivedAt: number | undefined;
	maxAgeMs: number;
	leverage: number | null;
	marginMode: MarginMode | null;
}

export function getReviewedMarginSettings(live: LiveMarginSettings | null | undefined): ReviewedMarginSettings {
	if (!live || live.status !== "success" || hasOpenLeverageChange(live.changeKey)) {
		return { leverage: null, marginMode: null };
	}
	return { leverage: live.leverage, marginMode: live.marginMode };
}

interface ReviewedMarginTarget {
	assetId: number;
	accountAddress: string;
}

/**
 * Whether the exchange still applies the leverage and margin mode the review showed to this
 * account and market: a successful snapshot no older than its limit, no leverage change of this
 * page still open, and both values equal. A snapshot can lag behind the exchange, so the submit
 * path also asks the exchange itself (`matchesReviewedMarginSettings`).
 * A missing, stale or different value is not current, so the order is not sent.
 */
export function isReviewedMarginSettingsCurrent(
	reviewed: ReviewedMarginSettings,
	live: LiveMarginSettings | null | undefined,
	target: ReviewedMarginTarget,
	now: number,
): boolean {
	if (reviewed.leverage === null || reviewed.marginMode === null || !live) return false;
	if (live.status !== "success" || live.receivedAt === undefined) return false;
	const age = now - live.receivedAt;
	if (!Number.isFinite(live.maxAgeMs) || live.maxAgeMs <= 0 || age < 0 || age > live.maxAgeMs) return false;
	if (live.assetId !== target.assetId) return false;
	if (live.accountAddress?.toLowerCase() !== target.accountAddress.toLowerCase()) return false;
	if (hasOpenLeverageChange(live.changeKey)) return false;
	return live.leverage === reviewed.leverage && live.marginMode === reviewed.marginMode;
}

/** Whether the exchange's answer to a fresh `activeAssetData` request names this market and account with the reviewed settings. */
export function matchesReviewedMarginSettings(
	reviewed: ReviewedMarginSettings,
	answer: { user: string; coin: string; leverage?: unknown },
	target: { coin: string; accountAddress: string },
): boolean {
	if (answer.coin !== target.coin || answer.user.toLowerCase() !== target.accountAddress.toLowerCase()) return false;
	const { leverage, marginMode } = readExactMarginSettings(answer.leverage);
	return leverage !== null && leverage === reviewed.leverage && marginMode === reviewed.marginMode;
}

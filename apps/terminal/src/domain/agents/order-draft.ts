import type { DraftIssue } from "@sairn/hl-core/draft-check";
import {
	buildMarketDirectory,
	type DraftNetwork,
	type MarketDirectory,
	type PerpMetaInput,
	type SpotMetaInput,
} from "@sairn/hl-core/market-ids";
import { ORDER_LINK_TTL_SECONDS, type OrderDraft, type OrderLinkErrorCode } from "@sairn/hl-core/order-link";
import { isUnknownOrderResponse } from "@sairn/hl-core/order-status";
import Big from "big.js";
import { LIVE_MARK_MAX_STALE_MS } from "@/domain/trade/market-price";
import {
	areAllPerpMetasValid,
	isSpotMetaValid,
	type MarketCatalogState,
} from "@/lib/hyperliquid/markets/market-catalog-state";
import type { AgentDraftIdStatus } from "@/stores/use-agent-draft-store";
import type { OrderFormFill } from "@/stores/use-order-entry-store";

/** A draft opened more than this long after it was written carries a "check the prices" note (plan §21.2). */
export const AGENT_DRAFT_AGE_NOTE_MS = 10 * 60 * 1000;

export type OrderLinkProblem = "missing" | "damaged" | "unsupported" | "invalid" | "expired" | "clock";

/** The plain-language category of a link the page refuses (plan §22.9); the raw link is never shown. */
export function getOrderLinkProblem(code: OrderLinkErrorCode): OrderLinkProblem {
	switch (code) {
		case "empty":
			return "missing";
		case "too-long":
		case "malformed":
		case "checksum":
			return "damaged";
		case "unsupported":
			return "unsupported";
		case "invalid":
			return "invalid";
		case "expired":
			return "expired";
		case "not-yet-valid":
			return "clock";
	}
}

/** When the AI wrote the draft: every link lives exactly `ORDER_LINK_TTL_SECONDS`, so it is its expiry minus that. */
export function getDraftedAt(draft: Pick<OrderDraft, "expiresAt">): number {
	return (draft.expiresAt - ORDER_LINK_TTL_SECONDS) * 1000;
}

/** Whole minutes since the draft was written once it is older than the note threshold, otherwise null. */
export function getDraftAgeMinutes(draftedAt: number, now: number): number | null {
	const age = now - draftedAt;
	if (!Number.isFinite(age) || age <= AGENT_DRAFT_AGE_NOTE_MS) return null;
	return Math.floor(age / 60_000);
}

export function toAgentDraftFormFill(draft: OrderDraft): OrderFormFill {
	const hasTpSl = draft.takeProfit !== undefined || draft.stopLoss !== undefined;
	return {
		side: draft.side,
		orderType: draft.type,
		sizeMode: draft.notional !== undefined ? "quote" : "base",
		size: draft.notional ?? draft.size ?? "",
		limitPrice: draft.type === "limit" ? (draft.limitPrice ?? "") : "",
		tif: draft.type === "limit" ? (draft.tif ?? "Gtc") : "Gtc",
		reduceOnly: draft.reduceOnly,
		tpSlEnabled: hasTpSl,
		tpPrice: draft.takeProfit ?? "",
		slPrice: draft.stopLoss ?? "",
	};
}

/**
 * The draft market directory from the catalog's raw answers, only when both pass the terminal's own catalog
 * validation and say in a readable way which markets are delisted; an answer of any other shape is no directory (the
 * catalog is unavailable), never a thrown error or a market wrongly called unsupported.
 */
export function buildDraftMarketDirectory(
	network: DraftNetwork,
	allPerpMetas: unknown,
	spotMeta: unknown,
): MarketDirectory | null {
	if (!areAllPerpMetasValid(allPerpMetas) || !isSpotMetaValid(spotMeta)) return null;
	const [perpMeta] = allPerpMetas;
	const universe: Array<{ isDelisted?: unknown }> = perpMeta.universe;
	if (universe.some(({ isDelisted }) => isDelisted !== undefined && typeof isDelisted !== "boolean")) return null;
	return buildMarketDirectory(network, perpMeta as PerpMetaInput, spotMeta as SpotMetaInput);
}

export type DraftMarketLookup = "found" | "wait" | "not-found" | "unavailable";

/**
 * Whether a draft's market can be judged from the catalog, by the trade route's rule (`getTradeTerminalBootStatus`):
 * a missing market is `not-found` only while the catalog is authoritative (`canResolveNotFound`: complete, fresh and
 * idle), so a list restored from an earlier visit never calls a newly listed market unsupported. While the catalog
 * restores, loads, refreshes or is paused offline the page waits; otherwise (failed, stale and idle, or no directory
 * could be built from its answers) it offers Retry.
 */
export function getDraftMarketLookup(
	found: boolean,
	hasDirectory: boolean,
	catalogState: MarketCatalogState,
): DraftMarketLookup {
	if (found) return "found";
	if (catalogState.isRestoring || catalogState.status === "loading" || catalogState.isRefreshing) return "wait";
	if (catalogState.canResolveNotFound) return hasDirectory ? "not-found" : "unavailable";
	if (catalogState.isPaused || catalogState.status === "paused" || catalogState.status === "restoring") return "wait";
	return "unavailable";
}

interface ReferenceMarket {
	markPx?: string;
	midPx?: string | null;
	markPriceStatus?: string;
	markPriceReceivedAt?: number;
	midPriceReceivedAt?: number;
}

function isFresh(receivedAt: number | undefined, now: number): boolean {
	if (receivedAt === undefined) return false;
	const age = now - receivedAt;
	return age >= 0 && age <= LIVE_MARK_MAX_STALE_MS;
}

/** The mark and mid a draft is checked against, each only while live; a stale or missing one is null. */
export function getDraftReferencePrices(
	market: ReferenceMarket | undefined,
	now: number,
): { mark: string | null; mid: string | null } {
	const live = market?.markPriceStatus === "success";
	return {
		mark: live && market?.markPx && isFresh(market.markPriceReceivedAt, now) ? market.markPx : null,
		mid: live && market?.midPx && isFresh(market.midPriceReceivedAt, now) ? market.midPx : null,
	};
}

export type DraftCheckVerdict =
	| { kind: "ok" }
	| { kind: "wait" }
	| { kind: "deviation"; deviation: string; maxDeviation: string }
	| { kind: "rejected" };

/**
 * What the page does with the shared draft check: a missing reference price waits for live data (no conclusion
 * is drawn), a limit price too far on the losing side is refused with the measured deviation, any other issue
 * is refused, and no issue fills the form.
 */
export function getDraftCheckVerdict(issues: readonly DraftIssue[], limitPrice: string | undefined): DraftCheckVerdict {
	if (issues.length === 0) return { kind: "ok" };
	if (issues.some((issue) => issue.code === "reference-missing")) return { kind: "wait" };
	const deviations = issues.flatMap((issue) => (issue.code === "limit-price-deviation" ? [issue] : []));
	if (deviations.length > 0 && limitPrice !== undefined) {
		const worst = deviations
			.map((issue) => Big(limitPrice).minus(issue.referencePrice).abs().div(issue.referencePrice))
			.reduce((left, right) => (left.gt(right) ? left : right));
		return { kind: "deviation", deviation: worst.toString(), maxDeviation: deviations[0].maxDeviation };
	}
	return { kind: "rejected" };
}

/** The parts of the `orderStatus` query a draft ID check reads. */
export interface DraftIdQueryState {
	data: unknown;
	isSuccess: boolean;
	isError: boolean;
	fetchStatus: "fetching" | "paused" | "idle";
	dataUpdatedAt: number;
	errorUpdatedAt: number;
}

export type DraftIdAnswer = { kind: "unused" } | { kind: "used"; status: string } | { kind: "unreadable" };

/**
 * Reads an `orderStatus` answer about a draft ID; the SDK returns the transport's answer without checking its shape.
 * `unused` only for an explicit `unknownOid`; `used` for an order that carries its own record and a non-empty status,
 * a status this terminal does not know included, so a new status is never taken for an unused ID; anything else, an
 * order that names another client order ID included, is `unreadable`.
 */
export function readDraftIdAnswer(answer: unknown, id: string): DraftIdAnswer {
	if (typeof answer !== "object" || answer === null || Array.isArray(answer)) return { kind: "unreadable" };
	const { status, order } = answer as { status?: unknown; order?: unknown };
	if (isUnknownOrderResponse(answer)) return { kind: "unused" };
	if (status !== "order" || typeof order !== "object" || order === null || Array.isArray(order)) {
		return { kind: "unreadable" };
	}
	const { order: record, status: orderStatus } = order as { order?: unknown; status?: unknown };
	if (typeof record !== "object" || record === null || Array.isArray(record)) return { kind: "unreadable" };
	const { cloid } = record as { cloid?: unknown };
	if (cloid !== undefined && cloid !== null) {
		if (typeof cloid !== "string" || cloid.toLowerCase() !== id.toLowerCase()) return { kind: "unreadable" };
	}
	return typeof orderStatus === "string" && orderStatus !== ""
		? { kind: "used", status: orderStatus }
		: { kind: "unreadable" };
}

/**
 * Whether the exchange knows the draft ID, from the `orderStatus` query of this check. Only an answer that the current
 * query fetched successfully, that is not being refreshed, and that arrived after the check started (`since`) and after
 * the last failure counts; a failed or refreshing query never falls back to an earlier answer.
 */
export function deriveDraftIdStatus(query: DraftIdQueryState, since: number, id: string): AgentDraftIdStatus {
	if (query.fetchStatus !== "idle") return "checking";
	if (query.isError) return "failed";
	if (!query.isSuccess || query.dataUpdatedAt < since || query.dataUpdatedAt <= query.errorUpdatedAt) return "checking";
	const answer = readDraftIdAnswer(query.data, id);
	if (answer.kind === "used") return "used";
	return answer.kind === "unused" ? "unused" : "failed";
}

/** The first and last four hex digits of an address, as the page shows other accounts. */
export function shortenAccount(address: string): string {
	return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** The line a user pastes back to the AI so it can find the order: the account and the draft ID. */
export function getDraftReceiptLine(account: string, id: string): string {
	return `account ${account} draft ${id}`;
}

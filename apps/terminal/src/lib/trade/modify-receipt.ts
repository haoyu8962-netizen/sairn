import { msg } from "@lingui/core/macro";
import type { OrderExecutionSummary } from "@/domain/trade/order-execution-summary";
import { type OrderReply, readOrderReply, readOrderResponse } from "@/domain/trade/order-reply";
import { isAmbiguousExchangeRequestError, isApiOrderResponseError } from "@/domain/trade/order-tracking";
import { throwIfAnyResponseError } from "@/domain/trade/orders";
import { toBig } from "@/lib/trade/numbers";
import {
	getPendingTradingActionActions,
	type PendingOrderModification,
} from "@/stores/use-pending-trading-action-store";
import {
	syncPendingTradingActionFeedback,
	updatePendingTradingActionFeedback,
} from "./pending-trading-action-feedback";

export type ModifyReceipt =
	| { kind: "resting"; oid: number }
	| Extract<OrderReply, { kind: "filled" }>
	| { kind: "waiting" }
	| { kind: "none" };

/**
 * What the exchange answered for a single-order modify (`batchModify` with one entry): the order it
 * now rests as, a fill, a waiting status, or nothing that accepts the modification.
 */
export function parseModifyReceipt(statuses: readonly unknown[] | undefined): ModifyReceipt {
	if (!statuses || statuses.length !== 1) return { kind: "none" };
	// The submitted modification carries no client order ID, so there is none to compare the reply with.
	const reply = readOrderReply(statuses[0], undefined);
	if (reply.kind === "resting") return { kind: "resting", oid: reply.orderId };
	if (reply.kind === "waiting" || reply.kind === "filled") return reply;
	return { kind: "none" };
}

/**
 * The fill a `filled` receipt reports against the size the modification asked for, or undefined when
 * the receipt names more than was requested (which no modification of this order can explain).
 */
function readReceiptExecution(
	action: PendingOrderModification,
	fill: Extract<OrderReply, { kind: "filled" }>,
): OrderExecutionSummary | undefined {
	const requestedSize = action.expectedSize ?? action.originalSize;
	const filledSize = toBig(fill.filledSize);
	const requested = toBig(requestedSize);
	if (!filledSize || !requested || filledSize.gt(requested)) return;
	return {
		evidence: "exchange-response",
		filledSize: fill.filledSize,
		requestedSize,
		averagePrice: fill.averagePrice,
		orderIds: [fill.orderId],
		completeness: filledSize.eq(requested) ? "full" : "partial",
	};
}

/**
 * Whether a failed modify request leaves its outcome unknown: the request may have reached the exchange, or the
 * error was read from the reply to another kind of action.
 */
export function isUnknownModifyOutcome(cause: unknown): boolean {
	return (
		isAmbiguousExchangeRequestError(cause) || (isApiOrderResponseError(cause) && !readOrderResponse(cause.response))
	);
}

/**
 * Throws the refusal an order response states. Otherwise records the receipt on its pending action: a fill
 * settles it at once (Filled when it is the requested size, partially filled with the reported amount when it is less), a resting or waiting
 * status leaves it awaiting the open-orders snapshot (tracked by the receipt's order id), and an answer
 * that is not an order response, has no valid status, or names a fill larger than requested, leaves it
 * unconfirmed, so a remaining size alone cannot confirm it later.
 */
export function settleModifyReceipt(
	action: PendingOrderModification,
	response: unknown,
): "awaiting" | "filled" | "partial" | "unconfirmed" {
	const reply = readOrderResponse(response);
	if (reply?.kind === "rejected") throw new Error(reply.error);
	const statuses = reply?.statuses;
	throwIfAnyResponseError(statuses);
	const receipt = parseModifyReceipt(statuses);
	const actions = getPendingTradingActionActions();
	const execution = receipt.kind === "filled" ? readReceiptExecution(action, receipt) : undefined;
	if (receipt.kind === "filled" && !execution) {
		actions.markModificationUnconfirmed(action.id);
		syncPendingTradingActionFeedback({ ...action, phase: "unconfirmed" }, "modify");
		return "unconfirmed";
	}
	if (execution?.completeness === "partial") {
		actions.resolveModification(action.id);
		updatePendingTradingActionFeedback(action, "modify", { status: "partial", totalCount: 1, execution });
		return "partial";
	}
	if (receipt.kind === "filled") {
		actions.resolveModification(action.id);
		updatePendingTradingActionFeedback(action, "modify", { status: "success", message: msg`Filled` });
		return "filled";
	}
	if (receipt.kind === "none") {
		actions.markModificationUnconfirmed(action.id);
		syncPendingTradingActionFeedback({ ...action, phase: "unconfirmed" }, "modify");
		return "unconfirmed";
	}
	actions.markModificationAwaiting(
		action.id,
		undefined,
		undefined,
		receipt.kind === "resting" ? receipt.oid : undefined,
	);
	syncPendingTradingActionFeedback({ ...action, phase: "awaiting" }, "modify");
	return "awaiting";
}

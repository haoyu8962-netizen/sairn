import { msg } from "@lingui/core/macro";
import type { OrderExecutionSummary } from "@/domain/trade/order-execution-summary";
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
	| { kind: "filled"; oid: number }
	| { kind: "waiting" }
	| { kind: "none" };

function readOid(value: unknown): number | null {
	if (!value || typeof value !== "object" || !("oid" in value)) return null;
	const { oid } = value;
	return typeof oid === "number" && Number.isSafeInteger(oid) && oid >= 0 ? oid : null;
}

function hasFillAmounts(value: unknown): boolean {
	if (!value || typeof value !== "object" || !("totalSz" in value) || !("avgPx" in value)) return false;
	const { totalSz, avgPx } = value;
	return (
		typeof totalSz === "string" && typeof avgPx === "string" && Boolean(toBig(totalSz)?.gt(0) && toBig(avgPx)?.gt(0))
	);
}

/**
 * What the exchange answered for a single-order modify (`batchModify` with one entry): the order it
 * now rests as, a fill, a waiting status, or nothing that accepts the modification.
 */
export function parseModifyReceipt(statuses: readonly unknown[] | undefined): ModifyReceipt {
	if (!statuses || statuses.length !== 1) return { kind: "none" };
	const [status] = statuses;
	if (status === "waitingForFill" || status === "waitingForTrigger") return { kind: "waiting" };
	if (!status || typeof status !== "object") return { kind: "none" };
	if ("resting" in status) {
		const oid = readOid(status.resting);
		return oid === null ? { kind: "none" } : { kind: "resting", oid };
	}
	if ("filled" in status) {
		const oid = readOid(status.filled);
		return oid === null || !hasFillAmounts(status.filled) ? { kind: "none" } : { kind: "filled", oid };
	}
	return { kind: "none" };
}

/**
 * The fill a `filled` receipt reports against the size the modification asked for, or undefined when
 * the receipt names more than was requested (which no modification of this order can explain).
 */
function readReceiptExecution(
	action: PendingOrderModification,
	statuses: readonly unknown[] | undefined,
): OrderExecutionSummary | undefined {
	const status = statuses?.[0];
	if (!status || typeof status !== "object" || !("filled" in status)) return;
	const filled = status.filled;
	const oid = readOid(filled);
	if (oid === null || !filled || typeof filled !== "object" || !("totalSz" in filled) || !("avgPx" in filled)) return;
	const { totalSz, avgPx } = filled;
	if (typeof totalSz !== "string" || typeof avgPx !== "string") return;
	const requestedSize = action.expectedSize ?? action.originalSize;
	const filledSize = toBig(totalSz);
	const requested = toBig(requestedSize);
	if (!filledSize || !requested || filledSize.gt(requested)) return;
	return {
		evidence: "exchange-response",
		filledSize: totalSz,
		requestedSize,
		averagePrice: avgPx,
		orderIds: [oid],
		completeness: filledSize.eq(requested) ? "full" : "partial",
	};
}

/**
 * Records a modify receipt on its pending action: a fill settles it at once (Filled when it is the
 * requested size, partially filled with the reported amount when it is less), a resting or waiting
 * status leaves it awaiting the open-orders snapshot (tracked by the receipt's order id), and an answer
 * without a valid status, or a fill larger than requested, leaves it unconfirmed, so a remaining size
 * alone cannot confirm it later.
 */
export function settleModifyReceipt(
	action: PendingOrderModification,
	statuses: readonly unknown[] | undefined,
): "awaiting" | "filled" | "partial" | "unconfirmed" {
	const receipt = parseModifyReceipt(statuses);
	const actions = getPendingTradingActionActions();
	const execution = receipt.kind === "filled" ? readReceiptExecution(action, statuses) : undefined;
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

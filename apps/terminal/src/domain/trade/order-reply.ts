import Big from "big.js";

export type OrderReply =
	| { kind: "waiting" }
	| { kind: "resting"; orderId: number }
	| { kind: "filled"; orderId: number; filledSize: string; averagePrice: string }
	| { kind: "rejected"; error: string }
	| { kind: "invalid" };

export type OrderResponse = { kind: "rejected"; error: string } | { kind: "statuses"; statuses: readonly unknown[] };

/** An order as it was sent. A reply that names a client order ID is evidence for the order that carries the same one. */
export interface SubmittedOrder {
	c?: string;
}

const REPLY_FIELDS = ["error", "resting", "filled"] as const;
const INVALID_REPLY: OrderReply = { kind: "invalid" };

/**
 * Reads the envelope of an order response: the refusal of the whole request, or the entries of an accepted
 * `order` response. Null for anything else, such as the reply to another action, whose entries prove nothing
 * about the submitted orders.
 */
export function readOrderResponse(response: unknown): OrderResponse | null {
	if (!isRecord(response)) return null;
	if (response.status === "err" && typeof response.response === "string") {
		return { kind: "rejected", error: response.response };
	}
	if (response.status !== "ok" || !isRecord(response.response) || response.response.type !== "order") return null;
	const { data } = response.response;
	return isRecord(data) && Array.isArray(data.statuses) ? { kind: "statuses", statuses: data.statuses } : null;
}

/**
 * Reads one entry of an order response against the order submitted at the same position. An entry states exactly
 * one outcome with every required field valid; one that states two outcomes, names another client order ID, or
 * reports a fill without a positive plain decimal size and price, proves nothing and is `invalid`, so the tracker
 * asks the exchange again and no notification shows a fill from it. The client order ID is optional in a reply.
 */
export function readOrderReply(status: unknown, order: SubmittedOrder | undefined): OrderReply {
	if (status === "waitingForFill" || status === "waitingForTrigger") return { kind: "waiting" };
	if (!isRecord(status)) return INVALID_REPLY;
	const fields = REPLY_FIELDS.filter((field) => status[field] !== undefined);
	if (fields.length !== 1) return INVALID_REPLY;
	if (typeof status.error === "string") return { kind: "rejected", error: status.error };
	const placed = status.resting ?? status.filled;
	if (!isRecord(placed) || !isOrderId(placed.oid) || !namesSubmittedOrder(placed.cloid, order)) return INVALID_REPLY;
	if (status.resting !== undefined) return { kind: "resting", orderId: placed.oid };
	const { totalSz, avgPx } = placed;
	if (!isPositiveDecimalString(totalSz) || !isPositiveDecimalString(avgPx)) return INVALID_REPLY;
	return { kind: "filled", orderId: placed.oid, filledSize: totalSz, averagePrice: avgPx };
}

function isOrderId(oid: unknown): oid is number {
	return typeof oid === "number" && Number.isSafeInteger(oid) && oid >= 0;
}

/** Whether a client order ID the exchange returned can belong to the submitted order; one it left out still can. */
export function namesSubmittedOrder(cloid: unknown, order: SubmittedOrder | undefined): boolean {
	if (cloid === undefined) return true;
	if (typeof cloid !== "string" || !/^0x[a-fA-F0-9]{32}$/.test(cloid)) return false;
	return order?.c === undefined || cloid.toLowerCase() === order.c.toLowerCase();
}

function isPositiveDecimalString(value: unknown): value is string {
	return typeof value === "string" && /^[0-9]+(\.[0-9]+)?$/.test(value) && Big(value).gt(0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

import Big from "big.js";

export type OrderReply =
	| { kind: "waiting" }
	| { kind: "resting" }
	| { kind: "filled"; filledSize: string }
	| { kind: "rejected"; error: string }
	| { kind: "invalid" };

const REPLY_FIELDS = ["error", "resting", "filled"] as const;
const INVALID_REPLY: OrderReply = { kind: "invalid" };

/**
 * Reads one entry of an order response. An entry states exactly one outcome with every required field valid;
 * one that states two outcomes, or a fill without a positive size and price, proves nothing and is `invalid`,
 * so the tracker asks the exchange again and no notification shows a fill from it.
 */
export function readOrderReply(status: unknown): OrderReply {
	if (status === "waitingForFill" || status === "waitingForTrigger") return { kind: "waiting" };
	if (!isRecord(status)) return INVALID_REPLY;
	const fields = REPLY_FIELDS.filter((field) => status[field] !== undefined);
	if (fields.length !== 1) return INVALID_REPLY;
	if (typeof status.error === "string") return { kind: "rejected", error: status.error };
	if (isRecord(status.resting)) return hasValidOrderIdentity(status.resting) ? { kind: "resting" } : INVALID_REPLY;
	if (!isRecord(status.filled) || !hasValidOrderIdentity(status.filled)) return INVALID_REPLY;
	const { totalSz, avgPx } = status.filled;
	if (!isPositiveDecimal(totalSz) || !isPositiveDecimal(avgPx)) return INVALID_REPLY;
	return { kind: "filled", filledSize: String(totalSz) };
}

function hasValidOrderIdentity({ oid, cloid }: Record<string, unknown>): boolean {
	const validOid = typeof oid === "number" && Number.isSafeInteger(oid) && oid >= 0;
	return validOid && (cloid === undefined || (typeof cloid === "string" && /^0x[a-fA-F0-9]{32}$/.test(cloid)));
}

function isPositiveDecimal(value: unknown): value is string | number {
	if (typeof value !== "string" && typeof value !== "number") return false;
	try {
		return Big(value).gt(0);
	} catch {
		return false;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

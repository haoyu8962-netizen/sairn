import Big from "big.js";
import type { Plan } from "../personal/plan.ts";
import { readInteger, readList, readObject, readText } from "./fields.ts";
import { refusedBeforehand } from "./order-answers.ts";
import { readable, unsigned } from "./personal-snapshots.ts";

export interface Receipt {
	state:
		| "unknown"
		| "not_sent"
		| "rejected"
		| "open"
		| "filled"
		| "partial"
		| "canceled"
		| "triggered"
		| "updated"
		| "observed"
		| "reviewed";
	oid?: number;
	statusAt?: number;
	filledSize?: string;
	averagePrice?: string;
	/** What remains unfilled, independent of whether it is still resting. */
	unfilled?: string;
	protection?: "verified" | "other_stop" | "flat" | "unverified";
}
export function pending(receipt: Receipt) {
	return receipt.state === "unknown";
}
function matches(oid: unknown, cloid: unknown, plan: Extract<Plan, { type: "order" }>) {
	readable(readInteger(oid) > 0 && (cloid === undefined || cloid === plan.cloid));
	return readInteger(oid);
}
/** Unknown is the safe default for duplicate nonces, unexpected text and interrupted replies. */
export function readReceipt(value: unknown, plan: Plan): Receipt {
	const outer = readObject(value);
	if (outer.status !== "ok") {
		const rejected = outer.status === "err" && typeof outer.response === "string" && refusedBeforehand(outer.response);
		return { state: rejected ? "rejected" : "unknown" };
	}
	const response = readObject(outer.response);
	if (plan.type === "updateLeverage") {
		readable(response.type === "default");
		return { state: "updated" };
	}
	readable(response.type === plan.type);
	const list = readList(readObject(response.data).statuses);
	readable(list.length === 1 || (plan.type === "order" && plan.stop && list.length === 2));
	if (plan.type === "cancel" && list[0] === "success") return { state: "canceled", oid: plan.target.oid };
	const row = readObject(list[0]);
	readable(Object.keys(row).length === 1);
	if (typeof row.error === "string" && row.error.length > 0) return { state: "rejected" };
	readable(plan.type === "order");
	if (row.resting) {
		const resting = readObject(row.resting);
		const oid = matches(resting.oid, resting.cloid, plan);
		readable("trigger" in plan.orderType || plan.orderType.limit.tif !== "Ioc");
		return { state: "open", oid };
	}
	const fill = readObject(row.filled);
	const oid = matches(fill.oid, fill.cloid, plan);
	const averagePrice = unsigned(fill.avgPx, true),
		filledSize = unsigned(fill.totalSz, true);
	const left = Big(plan.size).minus(filledSize);
	readable(left.gte(0) && (plan.buy ? Big(averagePrice).lte(plan.limitPrice) : Big(averagePrice).gte(plan.limitPrice)));
	return { state: left.eq(0) ? "filled" : "partial", oid, filledSize, averagePrice, unfilled: left.toFixed() };
}

export function readStatus(
	input: unknown,
	plan: Exclude<Plan, { type: "updateLeverage" }>,
	previous: Receipt,
): Receipt {
	const raw = readObject(input);
	if (raw.status === "unknownOid") return previous;
	readable(raw.status === "order");
	const record = readObject(raw.order),
		order = readObject(record.order),
		status = readText(record.status);
	const oid = readInteger(order.oid);
	readable(oid > 0 && order.coin === plan.coin && (previous.oid === undefined || oid === previous.oid));
	const canceled =
		status === "canceled" || status.endsWith("Canceled") || status === "scheduledCancel" || status === "internalCancel";
	if (plan.type === "cancel") {
		readable(oid === plan.target.oid);
		if (canceled) return { state: "canceled", oid };
		if (status === "filled" || status === "triggered") return { state: "rejected", oid };
		return previous;
	}
	readable(
		order.cloid === plan.cloid &&
			order.side === (plan.buy ? "B" : "A") &&
			Big(unsigned(order.origSz, true)).eq(plan.size) &&
			Big(unsigned(order.limitPx, true)).eq(plan.limitPrice) &&
			order.reduceOnly === plan.reduceOnly,
	);
	if ("trigger" in plan.orderType)
		readable(order.isTrigger === true && Big(unsigned(order.triggerPx, true)).eq(plan.orderType.trigger.triggerPx));
	const unfilled = unsigned(order.sz),
		filled = Big(plan.size).minus(unfilled);
	readable(filled.gte(0));
	// A lagging or contradictory status must not erase an already established fill.
	if (previous.filledSize !== undefined && filled.lt(previous.filledSize)) return { ...previous, state: "unknown" };
	// A later lookup that omits the timestamp must not shorten the settlement window.
	const statusAt = record.statusTimestamp === undefined ? previous.statusAt : readInteger(record.statusTimestamp);
	if (statusAt !== undefined && previous.statusAt !== undefined && statusAt < previous.statusAt) return previous;
	const sameFill = previous.oid === oid && previous.filledSize !== undefined && filled.eq(previous.filledSize);
	const facts = {
		oid,
		...(statusAt === undefined ? {} : { statusAt }),
		filledSize: filled.toFixed(),
		unfilled,
		...(sameFill && previous.averagePrice ? { averagePrice: previous.averagePrice } : {}),
	};
	if (status === "open") return { state: "open", ...facts };
	if (status === "filled" && filled.eq(plan.size)) return { state: "filled", ...facts };
	// The exchange also calls an IOC that ran out of liquidity `filled`. Its remainder cannot rest, so this is its end.
	const isIoc = "limit" in plan.orderType && plan.orderType.limit.tif === "Ioc";
	if (status === "filled" && isIoc && filled.gt(0)) return { state: "partial", ...facts };
	if (status === "triggered") return { state: "triggered", oid };
	if (canceled) return { state: "canceled", ...facts };
	if (status === "rejected" || status.endsWith("Rejected"))
		return filled.gt(0) ? { state: "unknown", ...facts } : { state: "rejected", oid };
	return previous;
}

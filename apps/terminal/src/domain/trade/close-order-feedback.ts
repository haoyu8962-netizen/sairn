import { toBig } from "@/lib/trade/numbers";
import { readOrderReply, readOrderResponse, type SubmittedOrder } from "./order-reply";

export interface CloseOrderFeedbackTarget {
	assetId: number;
	market?: string;
	size?: string;
}

export interface CloseOrderFeedbackChild extends CloseOrderFeedbackTarget {
	filledSize?: string;
	status: "pending" | "filled" | "filled-unverified" | "partial" | "accepted" | "rejected" | "unknown" | "canceled";
	error?: string;
}

export function getCloseOrderFeedbackTarget(target: {
	assetId: number;
	coin: string;
	signedPositionSize: string;
}): CloseOrderFeedbackTarget {
	return { assetId: target.assetId, market: target.coin, size: toBig(target.signedPositionSize)?.abs().toString() };
}

/** `targets` and `orders` describe the same submitted orders, position by position. */
export function getCloseOrderFeedbackChildren(
	targets: readonly CloseOrderFeedbackTarget[],
	orders: readonly SubmittedOrder[],
	response: unknown,
): CloseOrderFeedbackChild[] {
	const batch = readOrderResponse(response);
	const batchError = batch?.kind === "rejected" ? batch.error : undefined;
	const items = batch?.kind === "statuses" ? batch.statuses : [];
	const sharedError = items.length === 1 && targets.length > 1 ? getStatusError(items[0]) : undefined;
	return targets.map((target, index) => {
		const status = items.length === targets.length ? items[index] : undefined;
		const error = batchError ?? sharedError ?? getStatusError(status);
		if (error) return { ...target, status: "rejected", error };
		const reply = readOrderReply(status, orders[index]);
		if (reply.kind === "filled") {
			const actual = toBig(reply.filledSize);
			const expected = toBig(target.size);
			if (!actual || !expected?.gt(0) || actual.gt(expected)) return { ...target, status: "unknown" };
			return { ...target, filledSize: reply.filledSize, status: actual.eq(expected) ? "filled" : "partial" };
		}
		if (reply.kind === "resting" || reply.kind === "waiting") return { ...target, status: "accepted" };
		return { ...target, status: "unknown" };
	});
}

export function summarizeCloseOrderFeedback(children: readonly CloseOrderFeedbackChild[]) {
	return {
		filledCount: children.filter((child) => child.status === "filled").length,
		totalCount: children.length,
		hasPartialFill: children.some((child) => child.status === "partial"),
		hasUnknown: children.some(
			(child) => child.status === "unknown" || child.status === "accepted" || child.status === "pending",
		),
	};
}

function getStatusError(value: unknown): string | undefined {
	const reply = readOrderReply(value, undefined);
	return reply.kind === "rejected" ? reply.error : undefined;
}

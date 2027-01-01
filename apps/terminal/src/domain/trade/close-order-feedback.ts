import { toBig } from "@/lib/trade/numbers";
import { readOrderReply } from "./order-reply";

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

export function getCloseOrderFeedbackChildren(
	targets: readonly CloseOrderFeedbackTarget[],
	response: unknown,
): CloseOrderFeedbackChild[] {
	const envelope = asRecord(response);
	const batchError =
		envelope?.status === "err" && typeof envelope.response === "string" ? envelope.response : undefined;
	const statuses = asRecord(asRecord(envelope?.response)?.data)?.statuses;
	const items = Array.isArray(statuses) ? statuses : [];
	const sharedError = items.length === 1 && targets.length > 1 ? getStatusError(items[0]) : undefined;
	return targets.map((target, index) => {
		const status = items.length === targets.length ? items[index] : undefined;
		const error = batchError ?? sharedError ?? getStatusError(status);
		if (error) return { ...target, status: "rejected", error };
		const reply = readOrderReply(status);
		if (reply.kind === "filled") {
			const actual = toBig(reply.filledSize);
			const expected = toBig(target.size);
			if (!actual || !expected?.gt(0) || actual.gt(expected)) return { ...target, status: "unknown" };
			return { ...target, filledSize: reply.filledSize, status: actual.eq(expected) ? "filled" : "partial" };
		}
		if (reply.kind === "resting" || reply.kind === "waiting" || status === "success") {
			return { ...target, status: "accepted" };
		}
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

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function getStatusError(value: unknown): string | undefined {
	const reply = readOrderReply(value);
	return reply.kind === "rejected" ? reply.error : undefined;
}

import { describe, expect, it } from "vitest";
import { getCloseOrderFeedbackChildren, summarizeCloseOrderFeedback } from "@/domain/trade/close-order-feedback";

const targets = [
	{ assetId: 1, market: "BTC", size: "0.100000000000000001" },
	{ assetId: 100_001, market: "xyz:TEST", size: "2" },
];

const orders = [{ c: `0x${"01".repeat(16)}` }, { c: `0x${"02".repeat(16)}` }];

function response(statuses: unknown[]) {
	return { status: "ok", response: { type: "order", data: { statuses } } };
}

describe("close order feedback", () => {
	it("keeps decimal fill quantities exact and counts only complete fills", () => {
		const children = getCloseOrderFeedbackChildren(
			targets,
			orders,
			response([
				{ filled: { totalSz: "0.100000000000000000", avgPx: "100", oid: 1 } },
				{ filled: { totalSz: "2.000", avgPx: "100", oid: 2 } },
			]),
		);
		expect(children).toEqual([
			{ ...targets[0], status: "partial", filledSize: "0.100000000000000000" },
			{ ...targets[1], status: "filled", filledSize: "2.000" },
		]);
		expect(summarizeCloseOrderFeedback(children)).toMatchObject({
			filledCount: 1,
			totalCount: 2,
			hasPartialFill: true,
		});
	});

	it("preserves per-market rejection and distinguishes accepted from filled", () => {
		const children = getCloseOrderFeedbackChildren(
			targets,
			orders,
			response([{ resting: { oid: 1 } }, { error: "No liquidity" }]),
		);
		expect(children).toEqual([
			{ ...targets[0], status: "accepted" },
			{ ...targets[1], status: "rejected", error: "No liquidity" },
		]);
		expect(summarizeCloseOrderFeedback(children)).toMatchObject({ filledCount: 0, hasUnknown: true });
	});

	it("attaches a shared batch rejection to every target", () => {
		expect(getCloseOrderFeedbackChildren(targets, orders, response([{ error: "Batch rejected" }]))).toEqual(
			targets.map((target) => ({ ...target, status: "rejected", error: "Batch rejected" })),
		);
	});

	it.each([
		undefined,
		response([]),
		response([{ filled: { totalSz: "1", avgPx: "100", oid: 1 } }]),
		response([{ filled: { totalSz: "9", avgPx: "100", oid: 1 } }, {}]),
	])("does not infer execution from a missing, malformed or oversized response", (raw) => {
		const children = getCloseOrderFeedbackChildren(targets, orders, raw);
		expect(children.every((child) => child.status === "unknown")).toBe(true);
		expect(summarizeCloseOrderFeedback(children).filledCount).toBe(0);
	});

	it.each([
		["a cancel response", { status: "ok", response: { type: "cancel" } }],
		["a response without a type", { status: "ok", response: {} }],
		["a response whose status is not ok", { status: "err", response: { type: "order" } }],
		["a response without a status", { response: { type: "order" } }],
	])("reads no entry of %s", (_label, envelope) => {
		for (const status of [{ filled: { totalSz: "1", avgPx: "100", oid: 1 } }, { resting: { oid: 1 } }, "success"]) {
			const raw = { ...envelope, response: { ...envelope.response, data: { statuses: [status, status] } } };
			expect(getCloseOrderFeedbackChildren(targets, orders, raw)).toEqual(
				targets.map((target) => ({ ...target, status: "unknown" })),
			);
		}
	});

	it("does not accept the bare success of a cancel reply as an order", () => {
		expect(getCloseOrderFeedbackChildren(targets, orders, response(["success", "waitingForFill"]))).toEqual([
			{ ...targets[0], status: "unknown" },
			{ ...targets[1], status: "accepted" },
		]);
	});

	it("keeps the evidence of a valid fill beside an entry with amounts that are not plain decimal strings", () => {
		const valid = { filled: { totalSz: "2", avgPx: "100", oid: 2 } };
		for (const fill of [
			{ totalSz: 0.1, avgPx: "100", oid: 1 },
			{ totalSz: "1e-1", avgPx: "100", oid: 1 },
			{ totalSz: "0.1", avgPx: 100, oid: 1 },
		]) {
			expect(getCloseOrderFeedbackChildren(targets, orders, response([{ filled: fill }, valid]))).toEqual([
				{ ...targets[0], status: "unknown" },
				{ ...targets[1], status: "filled", filledSize: "2" },
			]);
		}
	});

	it("gives an entry to a market only when it names the order submitted for that market", () => {
		const fills = [
			{ filled: { totalSz: "0.1", avgPx: "100", oid: 1, cloid: orders[1].c } },
			{ filled: { totalSz: "2", avgPx: "100", oid: 2, cloid: orders[1].c } },
		];
		expect(getCloseOrderFeedbackChildren(targets, orders, response(fills))).toEqual([
			{ ...targets[0], status: "unknown" },
			{ ...targets[1], status: "filled", filledSize: "2" },
		]);
	});
});

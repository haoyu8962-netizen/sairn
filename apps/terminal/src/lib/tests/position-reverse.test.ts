import { describe, expect, it } from "vitest";
import { buildPositionReverseOrder, getPositionReverseTargetStatus } from "@/domain/trade/position-reverse";

describe("buildPositionReverseOrder", () => {
	it("doubles a large long position without converting through JavaScript number", () => {
		const plan = buildPositionReverseOrder({
			assetId: 31,
			signedPositionSize: "9007199254740993.123",
			szDecimals: 3,
			referencePx: "100",
			slippageBps: "50",
		});

		expect(plan.errors).toEqual([]);
		expect(plan.reverseSize).toBe("18014398509481986.246");
		expect(plan.orders).toEqual([
			{
				a: 31,
				b: false,
				p: "99.5",
				s: "18014398509481986.246",
				r: false,
				t: { limit: { tif: "FrontendMarket" } },
			},
		]);
	});

	it("uses the opposite buy side for a short position", () => {
		const plan = buildPositionReverseOrder({
			assetId: 31,
			signedPositionSize: "-0.125",
			szDecimals: 3,
			referencePx: "100",
			slippageBps: "50",
		});

		expect(plan.errors).toEqual([]);
		expect(plan.side).toBe("buy");
		expect(plan.orders[0]).toMatchObject({ b: true, p: "100.5", s: "0.25", r: false });
	});

	it("fails instead of truncating abs(szi) * 2 at the market precision", () => {
		const plan = buildPositionReverseOrder({
			assetId: 31,
			signedPositionSize: "0.0004",
			szDecimals: 3,
			referencePx: "100",
			slippageBps: "50",
		});

		expect(plan.orders).toEqual([]);
		expect(plan.errors).toEqual(["position-size-below-precision"]);
	});

	it.each([
		["position", { signedPositionSize: "NaN" }, "invalid-position-size"],
		["price", { referencePx: "0" }, "invalid-reference-price"],
		["slippage", { slippageBps: "501" }, "invalid-slippage"],
	] as const)("rejects an invalid %s decimal string", (_label, override, expectedError) => {
		const plan = buildPositionReverseOrder({
			assetId: 31,
			signedPositionSize: "1.25",
			szDecimals: 3,
			referencePx: "100",
			slippageBps: "50",
			...override,
		});

		expect(plan.orders).toEqual([]);
		expect(plan.errors).toContain(expectedError);
	});
});

describe("getPositionReverseTargetStatus", () => {
	const target = { assetId: 31, dex: "", szDecimals: 3, signedPositionSize: "1.500", marginMode: "cross" as const };
	const ready = {
		pending: false,
		marketsLoaded: true,
		market: { kind: "perp" as const, assetId: 31, szDecimals: 3 },
		position: { szi: "1.5", marginMode: "cross" },
	};

	it("is ready while the live position still equals the confirmed one", () => {
		expect(getPositionReverseTargetStatus(target, ready)).toBe("ready");
	});

	it("waits without a conclusion while identity, positions or markets are not settled", () => {
		expect(getPositionReverseTargetStatus(target, { ...ready, pending: true })).toBe("pending");
		expect(getPositionReverseTargetStatus(target, { ...ready, marketsLoaded: false })).toBe("pending");
		expect(getPositionReverseTargetStatus(target, { ...ready, pending: true, position: undefined })).toBe("pending");
	});

	it("reports a closed position", () => {
		expect(getPositionReverseTargetStatus(target, { ...ready, position: undefined })).toBe("closed");
		expect(getPositionReverseTargetStatus(target, { ...ready, position: { szi: "0", marginMode: "cross" } })).toBe(
			"closed",
		);
	});

	it("reports a position that changed sides", () => {
		expect(getPositionReverseTargetStatus(target, { ...ready, position: { szi: "-1.5", marginMode: "cross" } })).toBe(
			"side-changed",
		);
	});

	it("reports a resized position, another margin mode or another market binding as changed", () => {
		expect(getPositionReverseTargetStatus(target, { ...ready, position: { szi: "2", marginMode: "cross" } })).toBe(
			"changed",
		);
		expect(getPositionReverseTargetStatus(target, { ...ready, position: { szi: "1.5", marginMode: "isolated" } })).toBe(
			"changed",
		);
		expect(getPositionReverseTargetStatus(target, { ...ready, market: { ...ready.market, szDecimals: 2 } })).toBe(
			"changed",
		);
		expect(getPositionReverseTargetStatus(target, { ...ready, market: undefined })).toBe("changed");
		expect(
			getPositionReverseTargetStatus(target, {
				...ready,
				market: { kind: "builderPerp", dex: "xyz", assetId: 31, szDecimals: 3 },
			}),
		).toBe("changed");
	});
});

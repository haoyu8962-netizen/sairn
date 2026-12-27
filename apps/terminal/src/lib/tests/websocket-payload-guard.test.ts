import { estimatePayloadSizeBytes, isPayloadOversized } from "@sairn/hl-react/internal/websocket/payload-guard";
import {
	getPayloadLimitBytesForSubscriptionKey,
	shouldDropOversizedPayloadForSubscriptionKey,
	WS_RELIABILITY_LIMITS,
} from "@sairn/hl-react/internal/websocket/reliability";
import { describe, expect, it } from "vitest";

describe("websocket payload guard", () => {
	it("estimates payload size for nested structures", () => {
		const payload = {
			coin: "BTC",
			levels: [
				{ px: "100000.1", sz: "2.1" },
				{ px: "100000.2", sz: "2.2" },
			],
		};

		const size = estimatePayloadSizeBytes(payload);
		expect(size).toBeGreaterThan(0);
	});

	it("flags oversized payloads", () => {
		const payload = { blob: "x".repeat(4096) };
		const result = isPayloadOversized(payload, 512);
		expect(result.oversized).toBe(true);
		expect(result.estimatedBytes).toBeGreaterThan(512);
	});

	it("maps subscription key to payload limit", () => {
		const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "BTC" }]);
		const limit = getPayloadLimitBytesForSubscriptionKey(key);
		expect(limit).toBe(WS_RELIABILITY_LIMITS.payload.perMethodMaxBytes.l2Book);
	});

	it("falls back to default payload limit for unknown key", () => {
		const limit = getPayloadLimitBytesForSubscriptionKey("not-json");
		expect(limit).toBe(WS_RELIABILITY_LIMITS.payload.defaultMaxBytes);
	});

	it("preserves oversized user and account payloads by default", () => {
		for (const method of ["openOrders", "spotState", "allDexsClearinghouseState", "webData3"]) {
			const key = JSON.stringify(["hl", "subscription", method, { user: "0xabc" }]);
			expect(shouldDropOversizedPayloadForSubscriptionKey(key)).toBe(false);
		}
	});

	it("keeps the payload guard enabled for market streams", () => {
		const key = JSON.stringify(["hl", "subscription", "l2Book", { coin: "BTC" }]);
		expect(shouldDropOversizedPayloadForSubscriptionKey(key)).toBe(true);
	});

	it("accepts the all-market spot contexts at the size mainnet sends", () => {
		const key = JSON.stringify(["hl", "subscription", "spotAssetCtxs", {}]);
		const frame = Array.from({ length: 1_313 }, (_, index) => ({
			coin: `@${index}`,
			prevDayPx: "0.00012345",
			dayNtlVlm: "1234567.8901234",
			markPx: "0.00012345",
			midPx: "0.00012345",
			circulatingSupply: "99999999999.12345",
			totalSupply: "99999999999.12345",
			dayBaseVlm: "12345678901.0",
		}));

		expect(isPayloadOversized(frame, WS_RELIABILITY_LIMITS.payload.defaultMaxBytes).oversized).toBe(true);
		expect(isPayloadOversized(frame, getPayloadLimitBytesForSubscriptionKey(key)).oversized).toBe(false);
	});
});

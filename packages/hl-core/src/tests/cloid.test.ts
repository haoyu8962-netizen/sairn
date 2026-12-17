import { describe, expect, it } from "vitest";
import { createDraftId, isDraftId, readOrderSource } from "../cloid.ts";

describe("draft order IDs", () => {
	it("lays out prefix, source, reserved byte and twelve random bytes", () => {
		const id = createDraftId((length) => Uint8Array.from({ length }, (_, index) => index * 17));
		expect(id).toBe("0x5341010000112233445566778899aabb");
		expect(isDraftId(id)).toBe(true);
		expect(readOrderSource(id)).toBe("draft");
	});

	it("uses the platform's random source by default", () => {
		const first = createDraftId();
		const second = createDraftId();
		expect(isDraftId(first)).toBe(true);
		expect(first).not.toBe(second);
	});

	it("refuses a random source that returns the wrong number of bytes", () => {
		expect(() => createDraftId(() => new Uint8Array(11))).toThrow(RangeError);
		expect(() => createDraftId(() => new Uint8Array(13))).toThrow(RangeError);
	});

	it("accepts only the exact lowercase draft layout as a draft ID", () => {
		for (const value of [
			"0x53410100a1b2c3d4e5f60718293a4b5C",
			"0x53410200a1b2c3d4e5f60718293a4b5c",
			"0x53410101a1b2c3d4e5f60718293a4b5c",
			"0x53410100a1b2c3d4e5f60718293a4b",
			"0x53410100a1b2c3d4e5f60718293a4b5c00",
			"53410100a1b2c3d4e5f60718293a4b5c00",
			42,
			null,
		]) {
			expect(isDraftId(value), String(value)).toBe(false);
		}
	});

	it("reads the source of any order ID in the layout, whatever its case", () => {
		expect(readOrderSource("0x53410200a1b2c3d4e5f60718293a4b5c")).toBe("auto");
		expect(readOrderSource("0x53410300A1B2C3D4E5F60718293A4B5C")).toBe("strategy");
		expect(readOrderSource("0x53410400a1b2c3d4e5f60718293a4b5c")).toBeNull();
		expect(readOrderSource("0x53410101a1b2c3d4e5f60718293a4b5c")).toBeNull();
		expect(readOrderSource("0x12340100a1b2c3d4e5f60718293a4b5c")).toBeNull();
		expect(readOrderSource("0x1234")).toBeNull();
	});
});

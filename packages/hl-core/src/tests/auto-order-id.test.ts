import { describe, expect, it } from "vitest";
import { type AutoOrderIdInput, createAutoOrderId } from "../auto-order-id.ts";
import { isDraftId, readOrderSource } from "../cloid.ts";

const ACCOUNT = `0x${"ab".repeat(20)}`;
const REQUEST: AutoOrderIdInput = { network: "testnet", account: ACCOUNT, requestId: "buy-1", orderIndex: 0 };

describe("automatic order IDs", () => {
	it("matches vectors computed outside this package", () => {
		// python3: sha256(json.dumps(["intent", network, account, requestId, index], separators=(",", ":"), ensure_ascii=False))
		expect(createAutoOrderId(REQUEST)).toBe("0x53410200eb9f8083da5cbf6dce61b5c3");
		expect(createAutoOrderId({ ...REQUEST, network: "mainnet" })).toBe("0x534102003b1ab6f2fc875c6422d68dd4");
		expect(createAutoOrderId({ ...REQUEST, orderIndex: 1 })).toBe("0x5341020071be9b9e143b80786b26f44e");
		expect(createAutoOrderId({ ...REQUEST, requestId: "买入-1" })).toBe("0x5341020070720c3abf051ff8fa5c0a75");
	});

	it("does not depend on how the account address is written", () => {
		const upper = `0x${"AB".repeat(20)}`;
		expect(createAutoOrderId({ ...REQUEST, account: upper })).toBe(createAutoOrderId(REQUEST));
	});

	it("carries the automatic source byte and is never a draft ID", () => {
		const id = createAutoOrderId(REQUEST);
		expect(readOrderSource(id)).toBe("auto");
		expect(isDraftId(id)).toBe(false);
	});

	it("keeps requests apart that would read the same when their parts are joined", () => {
		const ids = [
			createAutoOrderId({ ...REQUEST, requestId: "a", orderIndex: 11 }),
			createAutoOrderId({ ...REQUEST, requestId: "a1", orderIndex: 1 }),
			createAutoOrderId({ ...REQUEST, requestId: "a,1", orderIndex: 1 }),
			createAutoOrderId({ ...REQUEST, requestId: 'a",1', orderIndex: 1 }),
			createAutoOrderId({ ...REQUEST, account: `0x${"ab".repeat(19)}ac` }),
		];
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("refuses an input it cannot derive a stable ID from", () => {
		for (const input of [
			{ ...REQUEST, account: ACCOUNT.slice(0, -1) },
			{ ...REQUEST, account: ACCOUNT.slice(2) },
			{ ...REQUEST, requestId: "" },
			{ ...REQUEST, orderIndex: -1 },
			{ ...REQUEST, orderIndex: 0.5 },
		]) {
			expect(() => createAutoOrderId(input), JSON.stringify(input)).toThrow(RangeError);
		}
	});
});

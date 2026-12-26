import { describe, expect, it } from "vitest";
import { createExecutorPairing, EXECUTOR_APPROVAL_DAYS, readExecutorPairing } from "../executor-pairing.ts";

const OWNER = `0x${"a".repeat(40)}`;
const AGENT = `0x${"b".repeat(40)}`;
const ZERO = `0x${"0".repeat(40)}`;
const NOW = 1_740_000_000_000;
const input = createExecutorPairing("testnet", OWNER.toUpperCase(), AGENT, NOW);

describe("public executor pairing", () => {
	it("uses a stable request without the owner, and a separate copy check", () => {
		expect(input).toEqual({
			request: `sairn-ai:1:testnet:${NOW}:${AGENT}:e1c9accfe362d922a1319f1c`,
			check: "1f99059d",
		});
		expect(input.request).not.toContain(OWNER);
		expect(input.request).not.toContain(input.check);
		expect(EXECUTOR_APPROVAL_DAYS).toEqual({ mainnet: 7, testnet: 30 });
	});
	it.each(["mainnet", "testnet"] as const)("binds the %s account, address, network and validity", (network) => {
		const pair = createExecutorPairing(network, OWNER, AGENT, NOW);
		for (const time of [NOW - 30_000, NOW, NOW + 599_999]) {
			expect(readExecutorPairing({ ...pair, check: pair.check.toUpperCase() }, network, OWNER, time)).toEqual({
				address: AGENT,
				expiresAt: NOW + 600_000,
			});
		}
		for (const time of [NOW - 30_001, NOW + 600_000, NaN, Infinity]) {
			expect(readExecutorPairing(pair, network, OWNER, time)).toBeNull();
		}
		expect(readExecutorPairing(pair, network === "mainnet" ? "testnet" : "mainnet", OWNER, NOW)).toBeNull();
		expect(readExecutorPairing(pair, network, `0x${"c".repeat(40)}`, NOW)).toBeNull();
	});
	it("fails closed on raw values, truncated or changed inputs, and trailing data", () => {
		for (const request of [
			"",
			AGENT,
			`0x${"e".repeat(64)}`,
			`https://example.org/#${input.request}`,
			input.request.slice(0, -1),
			input.request.replace(AGENT, ZERO),
			input.request.replace(AGENT, OWNER),
			input.request.replace("1:", "2:"),
			input.request.replace(String(NOW), String(NOW + 1)),
			input.request.replace("sairn-ai", "other"),
			input.request.replace(AGENT, `0x${"d".repeat(40)}`),
			`${input.request}:more`,
			"a".repeat(2048),
		])
			expect(readExecutorPairing({ ...input, request }, "testnet", OWNER, NOW)).toBeNull();
		for (const check of ["", "00000000", `${input.check}0`, "        "]) {
			expect(readExecutorPairing({ ...input, check }, "testnet", OWNER, NOW)).toBeNull();
		}
	});
	it("does not create self, zero or malformed requests", () => {
		for (const [owner, agent] of [
			[OWNER, OWNER.toUpperCase()],
			[ZERO, AGENT],
			[OWNER, ZERO],
			["", AGENT],
			[OWNER, "abc"],
		] as const) {
			expect(() => createExecutorPairing("testnet", owner, agent, NOW)).toThrow(RangeError);
		}
	});
});

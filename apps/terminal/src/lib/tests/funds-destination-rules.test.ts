import { zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { isFundsDestinationAddress } from "@/domain/trade/funds-destination-address";
import { isHyperCoreSystemAddress } from "@/domain/trade/hypercore-system-address";
import { PreTransferCheckExecutionError } from "@/domain/trade/pre-transfer-check";
import { assertSendDestinationUnchanged, getSendDestinationVerdict } from "@/domain/trade/send-destination";
import { getWithdrawDestinationIssue } from "@/domain/trade/withdraw-destination";

const OWNER = "0x52908400098527886E0F7030069857D2E4169EE7";

describe("send destination verdict", () => {
	it("sends at once to an active destination without a fee", () => {
		expect(
			getSendDestinationVerdict({ fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true }),
		).toEqual({ kind: "send" });
	});

	it("asks for a review when an activation fee is due or the destination has never sent a transaction", () => {
		expect(
			getSendDestinationVerdict({ fee: "1.0", isSanctioned: false, userExists: false, userHasSentTx: false }),
		).toEqual({ kind: "review", fee: "1.0", feeDue: true, destinationHasSentTx: false });
		expect(
			getSendDestinationVerdict({ fee: "0", isSanctioned: false, userExists: true, userHasSentTx: false }),
		).toEqual({
			kind: "review",
			fee: "0",
			feeDue: false,
			destinationHasSentTx: false,
		});
		expect(getSendDestinationVerdict({ fee: "1", isSanctioned: false, userExists: true, userHasSentTx: true })).toEqual(
			{
				kind: "review",
				fee: "1",
				feeDue: true,
				destinationHasSentTx: true,
			},
		);
	});

	it("refuses a sanctioned destination", () => {
		expect(
			getSendDestinationVerdict({ fee: "0.0", isSanctioned: true, userExists: true, userHasSentTx: true }),
		).toEqual({
			kind: "sanctioned",
		});
	});

	it.each([
		null,
		"ok",
		{ fee: "-1", isSanctioned: false, userHasSentTx: true },
		{ fee: "1e3", isSanctioned: false, userHasSentTx: true },
		{ fee: 1, isSanctioned: false, userHasSentTx: true },
		{ fee: "0", isSanctioned: "no", userHasSentTx: true },
		{ fee: "0", isSanctioned: false },
		{ fee: "0", isSanctioned: false, userHasSentTx: true },
		{ fee: "0", isSanctioned: false, userExists: "yes", userHasSentTx: true },
	])("sends nothing for an answer without the documented shape: %o", (answer) => {
		expect(getSendDestinationVerdict(answer)).toEqual({ kind: "unavailable" });
	});
});

describe("send destination recheck before signing", () => {
	const active = { fee: "0", destinationHasSentTx: true };
	const reviewedNewAccount = { fee: "1", destinationHasSentTx: false };

	function reasonOf(reviewed: { fee: string; destinationHasSentTx: boolean }, answer: unknown) {
		try {
			assertSendDestinationUnchanged(reviewed, answer);
			return null;
		} catch (error) {
			if (error instanceof PreTransferCheckExecutionError) return error.reason;
			throw error;
		}
	}

	it("lets a send through when the fresh answer asks for nothing the user has not seen", () => {
		expect(reasonOf(active, { fee: "0.0", isSanctioned: false, userExists: true, userHasSentTx: true })).toBeNull();
		expect(
			reasonOf(reviewedNewAccount, { fee: "1.0", isSanctioned: false, userExists: false, userHasSentTx: false }),
		).toBeNull();
		expect(
			reasonOf(reviewedNewAccount, { fee: "1", isSanctioned: false, userExists: true, userHasSentTx: true }),
		).toBeNull();
	});

	it("refuses a destination that became sanctioned", () => {
		expect(reasonOf(active, { fee: "0", isSanctioned: true, userExists: true, userHasSentTx: true })).toBe(
			"sanctioned",
		);
	});

	it("refuses a fee other than the one the user saw", () => {
		expect(reasonOf(active, { fee: "1", isSanctioned: false, userExists: false, userHasSentTx: false })).toBe(
			"changed",
		);
		expect(
			reasonOf(reviewedNewAccount, { fee: "2", isSanctioned: false, userExists: false, userHasSentTx: false }),
		).toBe("changed");
	});

	it("refuses a loss warning the user did not see", () => {
		expect(reasonOf(active, { fee: "0", isSanctioned: false, userExists: true, userHasSentTx: false })).toBe(
			"unavailable",
		);
	});

	it.each([
		null,
		{},
		{ fee: "0", isSanctioned: false, userHasSentTx: true },
		{ fee: "-1", isSanctioned: false, userExists: true, userHasSentTx: true },
	])("refuses an answer without the documented shape: %o", (answer) => {
		expect(reasonOf(active, answer)).toBe("unavailable");
	});
});

describe("funds destination address", () => {
	it("refuses the zero address in any letter case", () => {
		expect(isFundsDestinationAddress(zeroAddress)).toBe(false);
		expect(isFundsDestinationAddress("0X0000000000000000000000000000000000000000")).toBe(false);
	});

	it("accepts any other valid address and refuses malformed text", () => {
		expect(isFundsDestinationAddress("0x2222222222222222222222222222222222222222")).toBe(true);
		expect(isFundsDestinationAddress("0x0000000000000000000000000000000000000001")).toBe(true);
		expect(isFundsDestinationAddress("not-an-address")).toBe(false);
		expect(isFundsDestinationAddress("")).toBe(false);
	});
});

describe("HyperCore system addresses", () => {
	it.each([
		["the HYPE system address", "0x2222222222222222222222222222222222222222"],
		["the USDC system address (token 0)", "0x2000000000000000000000000000000000000000"],
		["the PURR system address (token 200)", "0x20000000000000000000000000000000000000c8"],
		["the highest token index the prefix allows", "0x200000000000000000000000ffffffffffffffff"],
		["a checksum form", "0x20000000000000000000000000000000000000C8"],
		["a mixed-case checksum form", "0x200000000000000000000000ffFFFFFffFffFfff"],
		["an upper-case form", "0x200000000000000000000000FFFFFFFFFFFFFFFF"],
		["an upper-case prefix", "0X2222222222222222222222222222222222222222"],
	])("recognises %s", (_case, address) => {
		expect(isHyperCoreSystemAddress(address)).toBe(true);
	});

	it.each([
		["an address one digit past the HYPE system address", "0x2222222222222222222222222222222222222223"],
		["an address that starts with 0x21", "0x2100000000000000000000000000000000000000"],
		["an address with a non-zero digit inside the prefix", "0x2000000000000000000000010000000000000000"],
		["the address one below the prefix", "0x1fffffffffffffffffffffffffffffffffffffff"],
		["a small address", "0x0000000000000000000000000000000000000001"],
		["the zero address", "0x0000000000000000000000000000000000000000"],
		["an ordinary checksum address", OWNER],
		["an ordinary repeated-digit address", "0x4444444444444444444444444444444444444444"],
		["the prefix alone", "0x200000000000000000000000"],
		["a prefix with too many digits", "0x20000000000000000000000000000000000000000"],
		["a prefix with a non-hex digit", "0x20000000000000000000000000000000000000zz"],
		["the HYPE system address with surrounding spaces", " 0x2222222222222222222222222222222222222222 "],
		["malformed text", "not-an-address"],
		["an empty field", ""],
	])("does not treat %s as a system address", (_case, address) => {
		expect(isHyperCoreSystemAddress(address)).toBe(false);
	});

	it("stays a valid funds destination for withdrawals, which go to another chain", () => {
		expect(isFundsDestinationAddress("0x2000000000000000000000000000000000000000")).toBe(true);
	});
});

describe("withdraw destination rules", () => {
	it("refuses the wallet itself in any letter case", () => {
		expect(getWithdrawDestinationIssue(` ${OWNER} `, [OWNER.toLowerCase()])).toBe("self");
		expect(getWithdrawDestinationIssue(OWNER.toLowerCase(), [null, OWNER])).toBe("self");
	});

	it("refuses the USDC token contracts of both networks", () => {
		expect(getWithdrawDestinationIssue("0xaf88d065e77c8cC2239327C5EDb3A432268e5831", [OWNER])).toBe("usdc-contract");
		expect(getWithdrawDestinationIssue("0x75faf114eafb1bdbe2f0316df893fd58ce46aa4d", [OWNER])).toBe("usdc-contract");
	});

	it("accepts any other address and leaves an empty field to the required-field check", () => {
		expect(getWithdrawDestinationIssue("0x2222222222222222222222222222222222222222", [OWNER])).toBeNull();
		expect(getWithdrawDestinationIssue("", [OWNER])).toBeNull();
	});
});

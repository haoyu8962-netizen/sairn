import { AbstractWalletError, HttpRequestError, TransportError, WebSocketRequestError } from "@nktkas/hyperliquid";
import { WalletAccountMismatchError } from "@sairn/hl-react";
import { ExchangeActionDeadlineError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import {
	atomicAmountFits,
	classifyVaultMutationFailure,
	floorDecimalStringToAtomic,
	formatVaultOperationReference,
	getVaultBalance,
	getVaultBalanceSource,
	getVaultDepositAvailable,
	verifyVaultActionPreflight,
} from "@/components/vaults/vault-action-domain";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const OTHER_OWNER = "0x2222222222222222222222222222222222222222" as const;
const VAULT = "0x3333333333333333333333333333333333333333" as const;
const LEADER = "0x4444444444444444444444444444444444444444" as const;
const NOW = 1_786_579_200_000;

describe("Vault action preflight", () => {
	it("floors server ceilings to micro-USDC and compares atomic strings without Number precision loss", () => {
		expect(floorDecimalStringToAtomic("1.23456789", 6)).toBe("1234567");
		expect(floorDecimalStringToAtomic("9007199254740993.9999999", 6)).toBe("9007199254740993999999");
		expect(atomicAmountFits("9007199254740993999999", "9007199254740994000000")).toBe(true);
		expect(atomicAmountFits("9007199254740994000001", "9007199254740994000000")).toBe(false);
	});

	it("requires a fresh open Vault and exact available balance for deposits", () => {
		const accepted = verifyVaultActionPreflight({
			action: "deposit",
			vaultAddress: VAULT,
			ownerAddress: OWNER,
			amountAtomic: "12345678",
			detailSnapshot: rawDetail(),
			equitiesSnapshot: [],
			clearinghouseSnapshot: { withdrawable: "12.3456789" },
			spotClearinghouseSnapshot: null,
			accountAbstraction: "disabled",
			now: NOW,
		});
		expect(accepted).toMatchObject({ valid: true, availableAtomic: "12345678" });

		expect(
			verifyVaultActionPreflight({
				action: "deposit",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "12345679",
				detailSnapshot: rawDetail(),
				equitiesSnapshot: [],
				clearinghouseSnapshot: { withdrawable: "12.3456789" },
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toEqual({ valid: false, error: "amountExceedsAvailable" });
		expect(
			verifyVaultActionPreflight({
				action: "deposit",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "5000000",
				detailSnapshot: { ...rawDetail(), isClosed: true },
				equitiesSnapshot: [],
				clearinghouseSnapshot: { withdrawable: "100" },
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toEqual({ valid: false, error: "depositsClosed" });
	});

	function deposit(overrides: Partial<Parameters<typeof verifyVaultActionPreflight>[0]> = {}) {
		return verifyVaultActionPreflight({
			action: "deposit",
			vaultAddress: VAULT,
			ownerAddress: OWNER,
			amountAtomic: "10000000",
			detailSnapshot: rawDetail(),
			equitiesSnapshot: [],
			clearinghouseSnapshot: { withdrawable: "0.0" },
			spotClearinghouseSnapshot: {
				balances: [{ coin: "USDC", token: 0, total: "10.1", hold: "0.0", entryNtl: "0.0" }],
			},
			accountAbstraction: "unifiedAccount",
			now: NOW,
			...overrides,
		});
	}

	it("draws a shared-balance account's deposit from spot USDC that is not on hold", () => {
		expect(deposit()).toMatchObject({ valid: true, availableAmount: "10.1", availableAtomic: "10100000" });
		expect(deposit({ accountAbstraction: "portfolioMargin" })).toMatchObject({ valid: true, availableAmount: "10.1" });
		expect(
			deposit({
				spotClearinghouseSnapshot: {
					balances: [{ coin: "USDC", token: 0, total: "20", hold: "15", spotHold: "2", entryNtl: "0" }],
				},
				amountAtomic: "18000000",
			}),
		).toMatchObject({ valid: true, availableAmount: "18" });
		expect(deposit({ amountAtomic: "10100001" })).toEqual({ valid: false, error: "amountExceedsAvailable" });
		expect(deposit({ accountAbstraction: "disabled" })).toEqual({ valid: false, error: "amountExceedsAvailable" });
	});

	it.each([null, undefined, "default", "unknown", "somethingNew"])(
		"fails a deposit closed when the account mode is %s",
		(accountAbstraction) => {
			expect(deposit({ accountAbstraction })).toEqual({ valid: false, error: "balanceUnavailable" });
		},
	);

	it("reads a borrowing Portfolio Margin account's negative USDC total as nothing available, not as unreadable", () => {
		const borrowing = { balances: [{ coin: "USDC", token: 0, total: "-12.5", hold: "0.0", entryNtl: "0.0" }] };
		expect(
			getVaultDepositAvailable({
				accountAbstraction: "portfolioMargin",
				clearinghouseSnapshot: undefined,
				spotClearinghouseSnapshot: borrowing,
			}),
		).toBe("0");
		expect(getVaultBalance("spot", { clearinghouseSnapshot: undefined, spotClearinghouseSnapshot: borrowing })).toBe(
			"0",
		);
		expect(
			deposit({ accountAbstraction: "portfolioMargin", spotClearinghouseSnapshot: borrowing, amountAtomic: "5000000" }),
		).toEqual({ valid: false, error: "amountExceedsAvailable" });
		for (const total of ["-", "-1.", "--1", "-01", "-1e3"]) {
			expect(
				getVaultBalance("spot", {
					clearinghouseSnapshot: undefined,
					spotClearinghouseSnapshot: { balances: [{ coin: "USDC", total, hold: "0" }] },
				}),
				total,
			).toBeNull();
		}
	});

	it.each([
		["unifiedAccount", "spot"],
		["portfolioMargin", "spot"],
		["disabled", "perp"],
		["dexAbstraction", "perp"],
		["default", "perp"],
		[undefined, "perp"],
		["somethingNew", "perp"],
	])("reads the balance of a %s account from %s", (accountAbstraction, source) => {
		expect(getVaultBalanceSource(accountAbstraction)).toBe(source);
	});

	function spotUsdc(balances: unknown[]) {
		return getVaultBalance("spot", { clearinghouseSnapshot: undefined, spotClearinghouseSnapshot: { balances } });
	}

	it.each([
		{ rows: "a row that is not an object", balances: [null] },
		{ rows: "a row without a coin", balances: [{ total: "100", hold: "0" }] },
		{ rows: "a row whose coin is not a string", balances: [{ coin: 0, total: "100", hold: "0" }] },
		{ rows: "an unidentifiable row beside another coin", balances: [{ coin: "HYPE", total: "1", hold: "0" }, null] },
		{
			rows: "an unidentifiable row beside USDC",
			balances: [
				{ coin: "USDC", total: "100", hold: "0" },
				{ total: "1", hold: "0" },
			],
		},
	])("reads no spot USDC balance from a snapshot with $rows", ({ balances }) => {
		expect(spotUsdc(balances)).toBeNull();
		expect(
			getVaultDepositAvailable({
				accountAbstraction: "unifiedAccount",
				clearinghouseSnapshot: undefined,
				spotClearinghouseSnapshot: { balances },
			}),
		).toBeNull();
	});

	it("reads a missing USDC row as zero only when every spot row names its coin", () => {
		expect(spotUsdc([])).toBe("0");
		expect(spotUsdc([{ coin: "HYPE", token: 150, total: "3", hold: "0", entryNtl: "0" }])).toBe("0");
		expect(
			spotUsdc([
				{ coin: "HYPE", token: 150, total: "3", hold: "0", entryNtl: "0" },
				{ coin: "USDC", token: 0, total: "7", hold: "2", entryNtl: "0" },
			]),
		).toBe("5");
	});

	it("reads each balance source from its own snapshot", () => {
		const snapshots = {
			clearinghouseSnapshot: { withdrawable: "7.5" },
			spotClearinghouseSnapshot: { balances: [{ coin: "USDC", total: "20", hold: "15", spotHold: "2" }] },
		};
		expect(getVaultBalance("perp", snapshots)).toBe("7.5");
		expect(getVaultBalance("spot", snapshots)).toBe("18");
		expect(getVaultBalance("perp", { ...snapshots, clearinghouseSnapshot: undefined })).toBeNull();
		expect(getVaultBalance("spot", { ...snapshots, spotClearinghouseSnapshot: undefined })).toBeNull();
	});

	it("lets the leader add to its own Vault after deposits from others are disabled", () => {
		const closedToOthers = rawDetail({ allowDeposits: false });
		expect(deposit({ detailSnapshot: closedToOthers })).toEqual({ valid: false, error: "depositsClosed" });
		expect(deposit({ detailSnapshot: closedToOthers, ownerAddress: LEADER })).toMatchObject({ valid: true });
		expect(
			deposit({ detailSnapshot: rawDetail({ allowDeposits: false, isClosed: true }), ownerAddress: LEADER }),
		).toEqual({ valid: false, error: "depositsClosed" });
		const checksummedLeader = getAddress("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");
		expect(
			deposit({
				detailSnapshot: rawDetail({ allowDeposits: false, leader: checksummedLeader }),
				ownerAddress: checksummedLeader.toLowerCase() as `0x${string}`,
			}),
		).toMatchObject({ valid: true });
	});

	it("requires the official minimum deposit, which rises to 10 USDC above $100M of TVL", () => {
		expect(deposit({ amountAtomic: "4999999" })).toEqual({ valid: false, error: "belowMinimumDeposit" });
		expect(deposit({ amountAtomic: "5000000" })).toMatchObject({ valid: true });
		const largeSnapshot = { accountValueHistory: [[NOW, "100000001"]], pnlHistory: [[NOW, "0"]], vlm: "0" };
		const largeVault = rawDetail({
			portfolio: [
				["day", largeSnapshot],
				["week", largeSnapshot],
				["month", largeSnapshot],
				["allTime", largeSnapshot],
			],
		});
		expect(deposit({ detailSnapshot: largeVault, amountAtomic: "9999999" })).toEqual({
			valid: false,
			error: "belowMinimumDeposit",
		});
		expect(deposit({ detailSnapshot: largeVault, amountAtomic: "10000000" })).toMatchObject({ valid: true });
		const boundarySnapshot = { accountValueHistory: [[NOW, "100000000"]], pnlHistory: [[NOW, "0"]], vlm: "0" };
		const boundaryVault = rawDetail({
			portfolio: [
				["day", boundarySnapshot],
				["week", boundarySnapshot],
				["month", boundarySnapshot],
				["allTime", boundarySnapshot],
			],
		});
		expect(deposit({ detailSnapshot: boundaryVault, amountAtomic: "5000000" })).toMatchObject({ valid: true });
	});

	it("fails withdrawals closed for missing exact equity, server locks, and fresh maximum changes", () => {
		const lockedEquity = [{ vaultAddress: VAULT, equity: "10", lockedUntilTimestamp: NOW + 1 }];
		expect(
			verifyVaultActionPreflight({
				action: "withdraw",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "1000000",
				detailSnapshot: rawDetail({ followerState: null }),
				equitiesSnapshot: lockedEquity,
				clearinghouseSnapshot: null,
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toEqual({ valid: false, error: "withdrawalLocked" });

		expect(
			verifyVaultActionPreflight({
				action: "withdraw",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "1000001",
				detailSnapshot: rawDetail({ followerState: null, maxWithdrawable: 1.0000019 }),
				equitiesSnapshot: [{ vaultAddress: VAULT, equity: "10", lockedUntilTimestamp: NOW }],
				clearinghouseSnapshot: null,
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toMatchObject({ valid: true, availableAtomic: "1000001" });

		expect(
			verifyVaultActionPreflight({
				action: "withdraw",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "1",
				detailSnapshot: rawDetail({ followerState: null }),
				equitiesSnapshot: [],
				clearinghouseSnapshot: null,
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toEqual({ valid: false, error: "equityUnavailable" });
	});

	it("rejects a refreshed follower identity that differs from the signing owner", () => {
		expect(
			verifyVaultActionPreflight({
				action: "deposit",
				vaultAddress: VAULT,
				ownerAddress: OWNER,
				amountAtomic: "1",
				detailSnapshot: rawDetail({
					followerState: {
						user: OTHER_OWNER,
						vaultEquity: "1",
						pnl: "0",
						allTimePnl: "0",
						daysFollowing: 1,
						vaultEntryTime: NOW - 1,
						lockupUntil: NOW,
					},
				}),
				equitiesSnapshot: [],
				clearinghouseSnapshot: { withdrawable: "1" },
				spotClearinghouseSnapshot: null,
				accountAbstraction: "disabled",
				now: NOW,
			}),
		).toEqual({ valid: false, error: "ownerMismatch" });
	});
});

describe("Vault mutation result safety", () => {
	function signingFailure(cause: unknown) {
		return new AbstractWalletError("Failed to sign the typed data using the wallet", { cause });
	}

	it("treats a discarded signature for a different owner as deterministic", () => {
		const mismatch = new WalletAccountMismatchError();
		expect(classifyVaultMutationFailure(mismatch)).toBe("deterministic");
		expect(classifyVaultMutationFailure(signingFailure(mismatch))).toBe("deterministic");
	});

	it.each([
		"AgentRegistrationPreExecutionGuardTimeoutError",
		"ExchangeActionDeadlineError",
		"ExchangeRequestInvalidatedError",
		"FundsActionFeedbackCause",
		"FundsActionLockTimeoutError",
		"FundsActionLockUnavailableError",
		"LegalActionNotAllowedError",
	])("recognises %s before sending, directly and through the SDK wallet wrapper", (name) => {
		const error = Object.assign(new Error(name), { name });
		expect(classifyVaultMutationFailure(error)).toBe("deterministic");
		expect(classifyVaultMutationFailure(signingFailure(error))).toBe("deterministic");
	});

	it("recognises a wallet rejection by code inside the SDK wallet wrapper", () => {
		expect(classifyVaultMutationFailure(signingFailure({ code: 4001 }))).toBe("rejected");
	});

	it.each([
		[502, "Bad Gateway", "User rejected the request"],
		[500, "Internal Server Error", "user denied transaction signature"],
		[200, "OK", "<html>request rejected by user</html>"],
		[400, "Bad Request", "User denied the request"],
	] as const)("keeps HTTP %i ambiguous when the body reads like a wallet rejection", (status, statusText, body) => {
		const error = new HttpRequestError({
			response: new Response(body, { status, statusText }),
			detail: `upstream said: ${body}`,
		});
		expect(classifyVaultMutationFailure(error)).toBe("ambiguous");
	});

	it.each([
		new TransportError("User rejected the request"),
		new WebSocketRequestError("User rejected the request"),
		Object.assign(new Error("User rejected the request"), { name: "ExchangeResponseUnverifiedError" }),
	])("keeps $name ambiguous even when it mentions a user rejection", (error) => {
		expect(classifyVaultMutationFailure(error)).toBe("ambiguous");
	});

	it("does not infer non-dispatch from the cause of a transport or unverified response error", () => {
		const http = new HttpRequestError({ cause: new WalletAccountMismatchError() });
		const unverified = Object.assign(new Error("unverified", { cause: new ExchangeActionDeadlineError() }), {
			name: "ExchangeResponseUnverifiedError",
		});
		expect(classifyVaultMutationFailure(http)).toBe("ambiguous");
		expect(classifyVaultMutationFailure(unverified)).toBe("ambiguous");
	});

	it("does not infer non-dispatch through arbitrary wrappers or deeper causes", () => {
		for (const cause of [new WalletAccountMismatchError(), new ExchangeActionDeadlineError()]) {
			expect(classifyVaultMutationFailure(new Error("wrapped", { cause }))).toBe("ambiguous");
		}
	});

	describe("a signer failure the SDK raised before sending (2026-12-17)", () => {
		it.each([
			["a timeout", new Error("Timed out")],
			["an EIP-1193 disconnect", Object.assign(new Error("Disconnected"), { code: 4900 })],
			[
				"a Privy error",
				Object.assign(new Error("Request timed out"), { name: "PrivyClientError", type: "client_request_timeout" }),
			],
			["no cause (malformed signature)", undefined],
		])("releases the marker for %s", (_label, cause) => {
			const error = new AbstractWalletError("Invalid signature length", cause ? { cause } : undefined);
			expect(classifyVaultMutationFailure(error)).toBe("deterministic");
		});

		it("keeps a wallet rejection a rejection", () => {
			expect(classifyVaultMutationFailure(signingFailure(Object.assign(new Error("denied"), { code: 4001 })))).toBe(
				"rejected",
			);
		});

		it("keeps every failure the wrapper is not the outer error of ambiguous", () => {
			const wrapper = signingFailure(new Error("Timed out"));
			for (const error of [
				new Error("request failed", { cause: wrapper }),
				new HttpRequestError({ cause: wrapper }),
				new HttpRequestError({ detail: "AbstractWalletError: User rejected the request" }),
				new Error("Failed to acquire the Hyperliquid nonce lock"),
			]) {
				expect(classifyVaultMutationFailure(error), error.message).toBe("ambiguous");
			}
		});
	});

	it("clears only rejected and deterministic SDK failures", () => {
		expect(classifyVaultMutationFailure({ code: 4001, message: "User rejected" })).toBe("rejected");
		const apiError = new Error("bad request");
		apiError.name = "ApiRequestError";
		expect(classifyVaultMutationFailure(apiError)).toBe("deterministic");
		const validationError = new Error("bad amount");
		validationError.name = "ValidationError";
		expect(classifyVaultMutationFailure(validationError)).toBe("deterministic");
		expect(classifyVaultMutationFailure(new ExchangeActionDeadlineError())).toBe("deterministic");
		expect(classifyVaultMutationFailure(new Error("transport disconnected"))).toBe("ambiguous");
	});

	it("classifies an exchange rejection by its source even when its text mentions a user rejection", () => {
		const apiError = new Error("User rejected the request because the vault is closed");
		apiError.name = "ApiRequestError";
		expect(classifyVaultMutationFailure(apiError)).toBe("deterministic");
	});

	it("formats only the public operation tuple", () => {
		const reference = formatVaultOperationReference({
			env: "Mainnet",
			owner: OWNER,
			method: "vaultTransfer",
			target: VAULT,
			direction: "withdraw",
			atomicAmount: "1000000",
			startedAt: NOW,
			identityEpoch: "identity-epoch",
		});
		expect(reference).toBe(`Mainnet|${OWNER}|vaultTransfer|${VAULT}|withdraw|1000000|${NOW}|identity-epoch`);
		expect(reference).not.toMatch(/private|signature|secret/i);
	});
});

function rawDetail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const snapshot = {
		accountValueHistory: [[NOW, "100"]],
		pnlHistory: [[NOW, "0"]],
		vlm: "100",
	};
	return {
		name: "Safety Vault",
		vaultAddress: VAULT,
		leader: LEADER,
		description: "Fixture",
		portfolio: [
			["day", snapshot],
			["week", snapshot],
			["month", snapshot],
			["allTime", snapshot],
		],
		apr: 0.1,
		followerState: null,
		leaderFraction: 0.1,
		leaderCommission: 0.1,
		followers: [],
		maxDistributable: 0,
		maxWithdrawable: 10,
		isClosed: false,
		relationship: { type: "normal" },
		allowDeposits: true,
		alwaysCloseOnWithdraw: false,
		...overrides,
	};
}

import Big from "big.js";
import type { FundsActionVaultBalanceSource } from "@/components/funds-action/funds-action-marker";
import type { FundsActionMatch } from "@/components/funds-action/funds-action-reconciliation";
import { USDC_ATOMIC_DECIMALS } from "@/components/funds-action/funds-amount";
import {
	isExchangeRequestHandedToTransportError,
	isExchangeRequestStoppedBeforeSending,
	isExchangeSignerFailureBeforeSending,
	isWalletAccountMismatchError,
	isWalletRejectionError,
} from "@/lib/errors/action-error";
import { formatDecimalFloor } from "@/lib/trade/numbers";
import {
	deriveVaultOwnerView,
	getVaultMinimumDeposit,
	isSignedDecimal,
	isUnsignedDecimal,
	isVaultLeader,
	normalizeVaultAddress,
	parseVaultDetailsSnapshot,
	parseVaultEquitiesSnapshot,
	type VaultDetail,
	type VaultOwnerView,
} from "./domain/vaults";

export type VaultFundsAction = "deposit" | "withdraw";

export type VaultActionPreflightFailure =
	| "detailUnavailable"
	| "vaultMismatch"
	| "ownerMismatch"
	| "depositsClosed"
	| "belowMinimumDeposit"
	| "balanceUnavailable"
	| "equityUnavailable"
	| "withdrawalLocked"
	| "withdrawalUnavailable"
	| "amountExceedsAvailable";

export type VaultActionPreflightResult =
	| {
			valid: true;
			detail: VaultDetail;
			owner: VaultOwnerView | null;
			availableAmount: string;
			availableAtomic: string;
	  }
	| { valid: false; error: VaultActionPreflightFailure };

export interface VerifyVaultActionPreflightInput {
	action: VaultFundsAction;
	vaultAddress: `0x${string}`;
	ownerAddress: `0x${string}`;
	amountAtomic: string;
	detailSnapshot: unknown;
	equitiesSnapshot: unknown;
	clearinghouseSnapshot: unknown;
	spotClearinghouseSnapshot: unknown;
	accountAbstraction: unknown;
	now: number;
}

/**
 * Verifies the authoritative snapshots immediately before a Vault signature.
 * Every decimal comparison stays in Big.js and server number ceilings are
 * conservatively floored to the six atomic USDC decimals accepted by the SDK.
 */
export function verifyVaultActionPreflight({
	action,
	vaultAddress,
	ownerAddress,
	amountAtomic,
	detailSnapshot,
	equitiesSnapshot,
	clearinghouseSnapshot,
	spotClearinghouseSnapshot,
	accountAbstraction,
	now,
}: VerifyVaultActionPreflightInput): VaultActionPreflightResult {
	const parsedDetail = parseVaultDetailsSnapshot(detailSnapshot);
	if (parsedDetail.status !== "valid") return { valid: false, error: "detailUnavailable" };
	const detail = parsedDetail.detail;
	if (normalizeVaultAddress(detail.vaultAddress) !== normalizeVaultAddress(vaultAddress)) {
		return { valid: false, error: "vaultMismatch" };
	}
	if (
		detail.followerState &&
		normalizeVaultAddress(detail.followerState.user) !== normalizeVaultAddress(ownerAddress)
	) {
		return { valid: false, error: "ownerMismatch" };
	}

	if (action === "deposit") {
		if (detail.isClosed || (!detail.allowDeposits && !isVaultLeader(detail, ownerAddress))) {
			return { valid: false, error: "depositsClosed" };
		}
		const minimumAtomic = floorDecimalStringToAtomic(getVaultMinimumDeposit(detail), USDC_ATOMIC_DECIMALS);
		if (minimumAtomic === null || !atomicAmountFits(minimumAtomic, amountAtomic)) {
			return { valid: false, error: "belowMinimumDeposit" };
		}
		const availableAmount = getVaultDepositAvailable({
			accountAbstraction,
			clearinghouseSnapshot,
			spotClearinghouseSnapshot,
		});
		if (availableAmount === null) return { valid: false, error: "balanceUnavailable" };
		const availableAtomic = floorDecimalStringToAtomic(availableAmount, USDC_ATOMIC_DECIMALS);
		if (availableAtomic === null) return { valid: false, error: "balanceUnavailable" };
		if (!atomicAmountFits(amountAtomic, availableAtomic)) {
			return { valid: false, error: "amountExceedsAvailable" };
		}
		return { valid: true, detail, owner: null, availableAmount, availableAtomic };
	}

	const parsedEquities = parseVaultEquitiesSnapshot(equitiesSnapshot);
	if (parsedEquities.status !== "valid") return { valid: false, error: "equityUnavailable" };
	const targetEquities = parsedEquities.equities.filter(
		(equity) => normalizeVaultAddress(equity.vaultAddress) === normalizeVaultAddress(vaultAddress),
	);
	if (targetEquities.length !== 1) return { valid: false, error: "equityUnavailable" };
	const owner = deriveVaultOwnerView({
		detail,
		account: { status: "ready", equities: parsedEquities.equities },
		now,
	});
	if (owner.status !== "ready") return { valid: false, error: "equityUnavailable" };
	if (owner.isLocked) return { valid: false, error: "withdrawalLocked" };
	if (!owner.canWithdraw) return { valid: false, error: "withdrawalUnavailable" };
	const availableAtomic = floorDecimalStringToAtomic(owner.maxWithdrawable, USDC_ATOMIC_DECIMALS);
	if (availableAtomic === null) return { valid: false, error: "withdrawalUnavailable" };
	if (!atomicAmountFits(amountAtomic, availableAtomic)) {
		return { valid: false, error: "amountExceedsAvailable" };
	}
	return {
		valid: true,
		detail,
		owner,
		availableAmount: owner.maxWithdrawable,
		availableAtomic,
	};
}

export interface VaultBalanceSnapshots {
	clearinghouseSnapshot: unknown;
	spotClearinghouseSnapshot: unknown;
}

interface VaultDepositBalanceSnapshots extends VaultBalanceSnapshots {
	accountAbstraction: unknown;
}

/** Unified and Portfolio Margin accounts fund a Vault deposit from spot USDC, like the official terminal. */
export function vaultDepositUsesSpotBalance(accountAbstraction: unknown): boolean {
	return accountAbstraction === "unifiedAccount" || accountAbstraction === "portfolioMargin";
}

/**
 * Where an account mode keeps the balance a Vault transfer draws from and returns to. Hyperliquid documents that a
 * Unified or Portfolio Margin account holds every balance in its spot clearinghouse state and that its individual
 * perp dex states are not meaningful; every other mode, an unknown one included, keeps it in the perp dex, as the
 * official terminal assumes.
 */
export function getVaultBalanceSource(accountAbstraction: unknown): FundsActionVaultBalanceSource {
	return vaultDepositUsesSpotBalance(accountAbstraction) ? "spot" : "perp";
}

/** The owner's balance in one source: spot USDC that is not on hold, or the main perp dex `withdrawable`. */
export function getVaultBalance(
	source: FundsActionVaultBalanceSource,
	{ clearinghouseSnapshot, spotClearinghouseSnapshot }: VaultBalanceSnapshots,
): string | null {
	return source === "spot"
		? parseSpotUsdcAvailable(spotClearinghouseSnapshot)
		: parseClearinghouseWithdrawable(clearinghouseSnapshot);
}

/**
 * The balance a Vault deposit draws from, as on the official terminal: spot USDC that is not on
 * hold when the account shares its quote balance with perps (Unified account, Portfolio Margin),
 * otherwise the perp withdrawable. Any other or unknown account mode fails closed.
 */
/** Account modes a Vault deposit can be funded from; any other or unknown mode fails closed. */
export function vaultDepositModeIsSupported(accountAbstraction: unknown): boolean {
	return (
		vaultDepositUsesSpotBalance(accountAbstraction) ||
		accountAbstraction === "disabled" ||
		accountAbstraction === "dexAbstraction"
	);
}

export function getVaultDepositAvailable({
	accountAbstraction,
	...snapshots
}: VaultDepositBalanceSnapshots): string | null {
	if (!vaultDepositModeIsSupported(accountAbstraction)) return null;
	return getVaultBalance(getVaultBalanceSource(accountAbstraction), snapshots);
}

/**
 * A snapshot proves that the account holds no USDC only when every row names its coin: a row that cannot be identified
 * could be the USDC row, so it makes the balance unreadable rather than zero.
 */
function parseSpotUsdcAvailable(value: unknown): string | null {
	if (!isRecord(value) || !Array.isArray(value.balances)) return null;
	const balances: unknown[] = value.balances;
	if (!balances.every(isSpotBalanceRow)) return null;
	const usdcBalances = balances.filter((balance) => balance.coin === "USDC");
	if (usdcBalances.length > 1) return null;
	const usdc = usdcBalances[0];
	if (!usdc) return "0";
	const hold = usdc.spotHold ?? usdc.hold;
	if (!isSignedDecimal(usdc.total) || !isUnsignedDecimal(hold)) return null;
	const available = new Big(usdc.total).minus(hold);
	return available.gt(0) ? formatDecimalFloor(available.toString(), USDC_ATOMIC_DECIMALS) : "0";
}

export function parseClearinghouseWithdrawable(value: unknown): string | null {
	if (!isRecord(value) || !isUnsignedDecimal(value.withdrawable)) return null;
	return value.withdrawable;
}

export function floorDecimalStringToAtomic(value: string, decimals: number): string | null {
	if (!isUnsignedDecimal(value) || !Number.isSafeInteger(decimals) || decimals < 0) return null;
	try {
		return new Big(value).times(new Big(10).pow(decimals)).round(0, Big.roundDown).toFixed(0);
	} catch {
		return null;
	}
}

export function atomicAmountFits(amountAtomic: string, availableAtomic: string): boolean {
	if (!/^\d+$/.test(amountAtomic) || !/^\d+$/.test(availableAtomic)) return false;
	try {
		return new Big(amountAtomic).gt(0) && new Big(amountAtomic).lte(availableAtomic);
	} catch {
		return false;
	}
}

export type VaultMutationFailureKind = "rejected" | "deterministic" | "ambiguous";

/** An application-side guard rejected the request before the SDK dispatch boundary. */
export class VaultLocalPreDispatchError extends Error {
	constructor() {
		super("Vault request was cancelled before dispatch");
		this.name = "VaultLocalPreDispatchError";
	}
}

/**
 * Classify by source before wallet keywords (ADR 0024 decision 1). Transport failures stay ambiguous.
 * A known pre-send failure can also be the direct cause of the SDK's AbstractWalletError, and any other
 * outer AbstractWalletError is a signer failure before sending (ADR 0058 decision 4, 2026-12-17).
 */
export function classifyVaultMutationFailure(error: unknown): VaultMutationFailureKind {
	if (isExchangeRequestHandedToTransportError(error)) return "ambiguous";
	if (
		error instanceof Error &&
		(error.name === "ApiRequestError" ||
			error.name === "ValidationError" ||
			error.name === "VaultLocalPreDispatchError" ||
			error.name === "FundsActionLockTimeoutError" ||
			error.name === "FundsActionLockUnavailableError" ||
			error.name === "LegalActionNotAllowedError" ||
			error.name === "ExchangeRequestInvalidatedError" ||
			error.name === "ExchangeActionDeadlineError" ||
			error.name === "WalletAccountMismatchError")
	) {
		return "deterministic";
	}
	if (isExchangeRequestStoppedBeforeSending(error) || isWalletAccountMismatchError(error)) return "deterministic";
	if (isWalletRejectionError(error)) return "rejected";
	return isExchangeSignerFailureBeforeSending(error) ? "deterministic" : "ambiguous";
}

export function formatVaultOperationReference(input: {
	env: string;
	owner: string;
	method: "vaultTransfer";
	target: string;
	direction: VaultFundsAction;
	atomicAmount: string;
	startedAt: number;
	identityEpoch: string;
}): string {
	return [
		input.env,
		input.owner.toLowerCase(),
		input.method,
		input.target.toLowerCase(),
		input.direction,
		input.atomicAmount,
		String(input.startedAt),
		input.identityEpoch,
	].join("|");
}

export interface VaultActionReceipt extends FundsActionMatch {
	operationReference: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSpotBalanceRow(value: unknown): value is Record<string, unknown> & { coin: string } {
	return isRecord(value) && typeof value.coin === "string";
}

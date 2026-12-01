import type { InfoClient } from "@nktkas/hyperliquid";
import type { Address } from "viem";
import { MissingWalletError, WalletAccountMismatchError } from "../../errors";
import { LegalActionNotAllowedError } from "../../legal";
import { isBuilderFeeApproved } from "../../signing/agent-utils";
import { readPendingBuilderFee, writePendingBuilderFee } from "../../signing/builder-fee-submission-storage";
import type { BuilderConfig, HyperliquidEnv } from "../../signing/types";
import { getReceiptAgeMs } from "../websocket/staleness";
import { BuilderFeeApprovalInProgressError, BuilderFeeApprovalUnavailableError } from "./builder-fee-approval-errors";
import { FundsActionLockUnavailableError, runWithExclusiveActionLock } from "./funds-action-lock";
import {
	assertExchangeSigningDeadline,
	EXCHANGE_ACTION_START_DEADLINE_MS,
	ExchangeActionDeadlineError,
	ExchangeRequestInvalidatedError,
	type ExchangeSigningDeadlineSlot,
	hasExchangeActionDeadlinePassed,
} from "./request-scheduler";

interface BuilderFeeApproval {
	env: HyperliquidEnv;
	owner: Address;
	builder: NonNullable<BuilderConfig>;
	info: Pick<InfoClient, "maxBuilderFee">;
	deadline: ExchangeSigningDeadlineSlot;
	assertCurrent: () => void;
}

function remainingTime(deadline: ExchangeSigningDeadlineSlot): number {
	const entry = deadline.current;
	if (entry?.deadlineMs === undefined) throw new ExchangeActionDeadlineError();
	const remaining = entry.deadlineMs - getReceiptAgeMs(entry.queuedAt, entry.queuedAtMonotonic);
	if (remaining <= 0) throw new ExchangeActionDeadlineError();
	return Math.ceil(remaining);
}

// One attempt, bounded by the pinned SDK's default HTTP request timeout.
const CONFIRM_ALLOWANCE_TIMEOUT_MS = 10_000;

async function readAllowance(
	{ info, owner, builder }: BuilderFeeApproval,
	waitMs: number,
	timeoutError: Error,
): Promise<number> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const allowance = await Promise.race([
			info.maxBuilderFee({ user: owner, builder: builder.b }, controller.signal),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					reject(timeoutError);
					controller.abort(timeoutError);
				}, waitMs);
			}),
		]);
		if (!Number.isSafeInteger(allowance) || allowance < 0) throw new Error("Invalid maxBuilderFee response");
		return allowance;
	} catch (error) {
		if (error instanceof ExchangeActionDeadlineError) throw error;
		throw new Error("Could not load builder fee status", { cause: error });
	} finally {
		clearTimeout(timer);
	}
}

async function withBuilderFeeLock<T>(
	name: string,
	waitMs: number,
	timeoutError: Error,
	task: () => Promise<T>,
): Promise<T> {
	try {
		return await runWithExclusiveActionLock(name, task, waitMs, timeoutError);
	} catch (error) {
		if (error instanceof FundsActionLockUnavailableError)
			throw new BuilderFeeApprovalUnavailableError({ cause: error });
		throw error;
	}
}

function isDefinitiveFailure(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	if (error.name === "HttpRequestError" || error.name === "ApiRequestError") {
		if (!("response" in error)) return false;
		const response = error.response;
		if (!response || typeof response !== "object" || !("status" in response)) return false;
		if (error.name === "ApiRequestError") {
			return response.status === "err" && "response" in response && typeof response.response === "string";
		}
		const status = response.status;
		return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 499;
	}
	return (
		error.name === "AbstractWalletError" ||
		error.name === "ValidationError" ||
		error instanceof ExchangeRequestInvalidatedError ||
		error instanceof ExchangeActionDeadlineError ||
		error instanceof MissingWalletError ||
		error instanceof WalletAccountMismatchError ||
		error instanceof LegalActionNotAllowedError
	);
}

type ApprovalResult = { submitted: false; allowance: number } | { submitted: true; allowance?: number };

async function isAttemptLive(name: string): Promise<boolean> {
	try {
		return await navigator.locks.request(name, { mode: "exclusive", ifAvailable: true }, (lock) => lock === null);
	} catch (error) {
		throw new BuilderFeeApprovalUnavailableError({ cause: error });
	}
}

async function submitAndVerify(approval: BuilderFeeApproval, submit: () => Promise<void>): Promise<ApprovalResult> {
	approval.assertCurrent();
	assertExchangeSigningDeadline(approval.deadline);
	try {
		await submit();
		return { submitted: true };
	} catch (error) {
		if (isDefinitiveFailure(error)) throw error;
		const allowance = await readAllowance(
			approval,
			CONFIRM_ALLOWANCE_TIMEOUT_MS,
			new Error("Builder fee status confirmation timed out"),
		).catch(() => undefined);
		if (allowance !== undefined && isBuilderFeeApproved(allowance, approval.builder.f)) {
			return { submitted: true, allowance };
		}
		throw error;
	}
}

export async function submitBuilderFeeIfNeeded(
	approval: BuilderFeeApproval,
	submit: () => Promise<void>,
): Promise<ApprovalResult> {
	const { env, owner, builder, deadline, assertCurrent } = approval;
	const scope = `${env}:${owner.toLowerCase()}:${builder.b.toLowerCase()}`;
	const lockName = `hyperliquid_builder_fee:${scope}`;
	const pendingLock = `hyperliquid_builder_fee_pending:${scope}:`;
	const key = `${lockName}:pending:v1`;
	const id = globalThis.crypto?.randomUUID?.();
	if (!id) throw new BuilderFeeApprovalUnavailableError();

	const busyError = new BuilderFeeApprovalInProgressError();
	const deadlineError = new ExchangeActionDeadlineError();

	// Acquire this attempt's lock before publishing its ID. Browser context destruction releases it.
	return withBuilderFeeLock(pendingLock + id, remainingTime(deadline), deadlineError, async () => {
		const observed = await withBuilderFeeLock(lockName, remainingTime(deadline), busyError, async () => {
			assertCurrent();
			const pending = readPendingBuilderFee(key);
			if (pending !== null) {
				if (await isAttemptLive(pendingLock + pending)) throw busyError;
				writePendingBuilderFee(key, null);
			}
			const allowance = await readAllowance(approval, remainingTime(deadline), deadlineError);
			assertCurrent();
			if (isBuilderFeeApproved(allowance, builder.f)) return allowance;
			assertExchangeSigningDeadline(deadline);
			writePendingBuilderFee(key, id);
			if (hasExchangeActionDeadlinePassed(deadline)) {
				writePendingBuilderFee(key, null);
				throw deadlineError;
			}
		});
		if (observed !== undefined) return { submitted: false, allowance: observed };
		try {
			return await submitAndVerify(approval, submit);
		} finally {
			// If cleanup fails, the next explicit attempt can reclaim the record once this lock is released.
			await withBuilderFeeLock(lockName, EXCHANGE_ACTION_START_DEADLINE_MS, busyError, async () => {
				if (readPendingBuilderFee(key) === id) writePendingBuilderFee(key, null);
			}).catch(() => undefined);
		}
	});
}

import type { InfoClient } from "@nktkas/hyperliquid";
import type { Address } from "viem";
import { isBuilderFeeApproved } from "../../signing/agent-utils";
import type { BuilderConfig, HyperliquidEnv } from "../../signing/types";
import { getReceiptAgeMs } from "../websocket/staleness";
import { runWithExclusiveActionLock } from "./funds-action-lock";
import {
	assertExchangeSigningDeadline,
	ExchangeActionDeadlineError,
	type ExchangeSigningDeadlineSlot,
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

async function readLockedAllowance({ info, owner, builder, deadline }: BuilderFeeApproval): Promise<number> {
	const controller = new AbortController();
	const timeoutError = new ExchangeActionDeadlineError();
	const waitMs = remainingTime(deadline);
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

export async function submitBuilderFeeIfNeeded(
	approval: BuilderFeeApproval,
	submit: () => Promise<void>,
): Promise<boolean> {
	const { env, owner, builder, deadline, assertCurrent } = approval;
	const lockName = `hyperliquid_builder_fee:${env}:${owner.toLowerCase()}:${builder.b.toLowerCase()}`;
	return runWithExclusiveActionLock(
		lockName,
		async () => {
			assertCurrent();
			const allowance = await readLockedAllowance(approval);
			assertCurrent();
			assertExchangeSigningDeadline(deadline);
			if (isBuilderFeeApproved(allowance, builder.f)) return false;
			await submit();
			return true;
		},
		remainingTime(deadline),
		new ExchangeActionDeadlineError(),
	);
}

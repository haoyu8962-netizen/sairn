import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import { EXECUTOR_APPROVAL_DAYS } from "@sairn/hl-core/executor-pairing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { NO_BUY_BEFORE_EXPIRY_MS } from "../limits.ts";
import {
	AMOUNT_PATTERN,
	ensure,
	exactKeys,
	isMarket,
	type Market,
	readScope,
	type Scope,
	validInput,
} from "./contract.ts";

export interface Policy {
	markets: Market[];
	maxOrder: string;
	maxDaily: string;
	maxPosition: string;
	maxLeverage: number;
}
export type SessionAmounts = Pick<Policy, "maxOrder" | "maxDaily" | "maxPosition">;

/** A session can replace only the three local USDC amounts. */
export function sessionPolicy(base: Policy, amounts: SessionAmounts): Policy {
	const { maxOrder, maxDaily, maxPosition } = amounts;
	return readPolicy({ ...base, maxOrder, maxDaily, maxPosition });
}
export type Mode = "disabled" | "unifiedAccount";
export interface Profile extends Scope {
	owner: string;
	agent: string;
	mode: Mode;
	policy: Policy;
	issuedAt: number;
}
export interface ActiveProfile extends Profile {
	approvedUntil: number;
}
export function checkAddress(value: unknown): asserts value is string {
	validInput(typeof value === "string" && /^0x[0-9a-f]{40}$/.test(value) && !/^0x0+$/.test(value));
}

export const MIN_ORDER_LIMIT = "10";
export const MAX_ORDER_LIMIT = "1000";
export const MAX_TOTAL_LIMIT = "3000";

/** Compare decimal strings exactly, both during local setup and when loading a saved policy. */
export function fitsPolicyAmount(value: unknown, minimum: string, maximum: string): boolean {
	if (typeof value !== "string" || !AMOUNT_PATTERN.test(value)) return false;
	const amount = readBoundedDecimal(value);
	return amount?.gte(minimum) === true && amount.lte(maximum);
}

export function readPolicy(input: unknown): Policy {
	validInput(typeof input === "object" && input !== null);
	exactKeys(input as Record<string, unknown>, ["markets", "maxOrder", "maxPosition", "maxDaily", "maxLeverage"]);
	const { markets, maxOrder, maxDaily, maxPosition, maxLeverage } = input as Policy;
	validInput(
		Array.isArray(markets) && markets.length > 0 && markets.every(isMarket) && new Set(markets).size === markets.length,
	);
	ensure(
		fitsPolicyAmount(maxOrder, MIN_ORDER_LIMIT, MAX_ORDER_LIMIT) &&
			fitsPolicyAmount(maxDaily, maxOrder, MAX_TOTAL_LIMIT) &&
			fitsPolicyAmount(maxPosition, maxOrder, MAX_TOTAL_LIMIT) &&
			Number.isSafeInteger(maxLeverage) &&
			maxLeverage >= 1 &&
			maxLeverage <= 3,
		"INVALID_LIMITS",
		"单笔 10–1000 USDC，24 小时和永续总仓位上限各不低于单笔且不超过 3000 USDC，杠杆上限为 1–3 的整数。",
	);
	return { markets, maxOrder, maxDaily, maxPosition, maxLeverage };
}
export function readProfile(input: unknown, network: DraftNetwork): Profile {
	validInput(typeof input === "object" && input !== null);
	const p = input as Profile;
	readScope(p.network, p.profileId);
	checkAddress(p.owner);
	checkAddress(p.agent);
	validInput(
		p.owner !== p.agent &&
			network === p.network &&
			Number.isSafeInteger(p.issuedAt) &&
			p.issuedAt > 0 &&
			(p.mode === "disabled" || p.mode === "unifiedAccount"),
	);
	return { ...p, policy: readPolicy(p.policy) };
}
export function localEnd(p: Profile): number {
	return p.issuedAt + EXECUTOR_APPROVAL_DAYS[p.network] * 86_400_000;
}
export function usableUntil(p: ActiveProfile): number {
	return Math.min(localEnd(p), p.approvedUntil);
}
/** The last moment at which more than 24 hours remain, so that new risk may still be taken. */
export function entriesUntil(p: ActiveProfile): number {
	return usableUntil(p) - NO_BUY_BEFORE_EXPIRY_MS - 1;
}

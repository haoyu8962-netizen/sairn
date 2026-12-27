import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import { EXECUTOR_APPROVAL_DAYS } from "@sairn/hl-core/executor-pairing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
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
export function readPolicy(input: unknown): Policy {
	validInput(typeof input === "object" && input !== null);
	exactKeys(input as Record<string, unknown>, ["markets", "maxOrder", "maxPosition", "maxDaily", "maxLeverage"]);
	const { markets, maxOrder, maxDaily, maxPosition, maxLeverage } = input as Policy;
	validInput(
		Array.isArray(markets) && markets.length > 0 && markets.every(isMarket) && new Set(markets).size === markets.length,
	);
	const fits = (value: unknown, cap: string) =>
		typeof value === "string" &&
		AMOUNT_PATTERN.test(value) &&
		readBoundedDecimal(value)?.gte(10) &&
		readBoundedDecimal(value)?.lte(cap);
	ensure(
		fits(maxOrder, "1000") &&
			fits(maxDaily, "3000") &&
			fits(maxPosition, "3000") &&
			fits(maxOrder, maxDaily) &&
			fits(maxOrder, maxPosition) &&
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

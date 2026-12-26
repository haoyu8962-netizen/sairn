import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { AccountFill, NamedAgent, OtherHolding, TokenBalance } from "../exchange-port.ts";
import { readDecimal, readFlag, readInteger, readList, readObject, readText, UnreadableAnswerError } from "./fields.ts";

/** The most fills one answer holds; a list of that length may not be all of them. */
const MAX_FILLS = 2_000;

/** What the exchange itself does with leftovers too small to sell. */
const DUST_CONVERSION = "Spot Dust Conversion";

/** Outcome positions (`+1230`, and `o1230` for a pair of them) stand among the balances and are no tokens. */
const OUTCOME_COIN = /^[+o]\d+$/;

export function readBalances(value: unknown): TokenBalance[] {
	return readList(readObject(value).balances).flatMap((entry) => {
		const { coin, token, total, hold } = readObject(entry);
		if (token === undefined && OUTCOME_COIN.test(readText(coin))) return [];
		return [{ token: readInteger(token), total: readDecimal(total), hold: readDecimal(hold) }];
	});
}

export function readRequestBudget(value: unknown): number {
	const { nRequestsCap, nRequestsUsed } = readObject(value);
	return readInteger(nRequestsCap) - readInteger(nRequestsUsed);
}

/** The same judgement as the terminal's: accepted terms, an allowed user and a known restriction other than `a`. */
export function readLegalAllowed(value: unknown): boolean {
	const { acceptedTerms, userAllowed, restrictions } = readObject(value);
	const isRestrictionFine = ["n", "o", "u"].includes(readText(restrictions));
	return readFlag(acceptedTerms) && readFlag(userAllowed) && isRestrictionFine;
}

export interface ListedAgent extends NamedAgent {
	validUntil: number | null;
}

/** What replaces an agent that was revoked. */
const NO_AGENT = `0x${"0".repeat(40)}`;

export function readAgents(value: unknown): ListedAgent[] {
	const agents = readList(value).map((entry) => {
		const { name, address, validUntil } = readObject(entry);
		const end = validUntil === null ? null : readInteger(validUntil);
		return { name: readText(name), address: readText(address).toLowerCase(), validUntil: end };
	});
	return agents.filter(({ address }) => address !== NO_AGENT);
}

/** The account that an address is an agent of; null when it is none. */
export function readOwner(value: unknown): string | null {
	const { role, data } = readObject(value);
	return readText(role) === "agent" ? readText(readObject(data).user).toLowerCase() : null;
}

function readSide(value: unknown): AccountFill["side"] {
	if (value !== "A" && value !== "B") throw new UnreadableAnswerError("a side");
	return value === "B" ? "buy" : "sell";
}

export function readFills(value: unknown): AccountFill[] {
	const entries = readList(value).map(readObject);
	if (entries.length >= MAX_FILLS) throw new UnreadableAnswerError("a complete list of fills");
	return entries
		.filter(({ dir }) => dir !== DUST_CONVERSION)
		.map(({ cloid, coin, side, sz, px, time }) => ({
			cloid: cloid === undefined || cloid === null ? null : readText(cloid),
			coin: readText(coin),
			side: readSide(side),
			size: readDecimal(sz),
			price: readDecimal(px),
			time: readInteger(time),
		}));
}

function isPositive(value: unknown): boolean {
	return readBoundedDecimal(readDecimal(value))?.gt(0) === true;
}

function hasStake(value: unknown): boolean {
	const { delegated, undelegated, totalPendingWithdrawal } = readObject(value);
	return [delegated, undelegated, totalPendingWithdrawal].some(isPositive);
}

function hasLoan(value: unknown): boolean {
	return readList(readObject(value).tokenToState).some((entry) => {
		const { borrow, supply } = readObject(readList(entry)[1]);
		return [borrow, supply].some((side) => isPositive(readObject(side).value));
	});
}

export interface HoldingAnswers {
	subAccounts: unknown;
	leadingVaults: unknown;
	userVaultEquities: unknown;
	delegatorSummary: unknown;
	borrowLendUserState: unknown;
	clearinghouseState: unknown;
}

export function readOtherHoldings(answers: HoldingAnswers): OtherHolding[] {
	const { subAccounts, leadingVaults, userVaultEquities, clearinghouseState } = answers;
	const found: Readonly<Record<OtherHolding, boolean>> = {
		"sub-accounts": subAccounts !== null && readList(subAccounts).length > 0,
		"led-vaults": readList(leadingVaults).length > 0,
		"vault-deposits": readList(userVaultEquities).length > 0,
		staking: hasStake(answers.delegatorSummary),
		"borrow-lend": hasLoan(answers.borrowLendUserState),
		"perp-positions": readList(readObject(clearinghouseState).assetPositions).length > 0,
	};
	return (Object.keys(found) as OtherHolding[]).filter((name) => found[name]);
}

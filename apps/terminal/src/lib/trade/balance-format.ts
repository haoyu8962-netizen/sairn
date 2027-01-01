import Big, { type RoundingMode } from "big.js";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import type { NumberFormatters } from "@/lib/format";
import { type Numeric, toBig } from "@/lib/trade/numbers";

interface BalanceAmountOptions {
	decimals: number;
	symbol?: string;
}

/**
 * A held or available token amount cut to `decimals`, never rounded up: a balance of 9.993 reads 9 with no
 * decimals, as the size and Max fields fill it. A negative balance (a debt) is never shown smaller than it is.
 */
export function formatBalanceAmount(
	value: Numeric,
	options: BalanceAmountOptions,
	numberFormat: Pick<NumberFormatters, "formatDecimalString">,
): string {
	return formatTokenAmount(value, toBig(value)?.lt(0) ? Big.roundUp : Big.roundDown, options, numberFormat);
}

/** An amount the user owes, given as a positive number: never shown smaller than it is. */
export function formatDebtAmount(
	value: Numeric,
	options: BalanceAmountOptions,
	numberFormat: Pick<NumberFormatters, "formatDecimalString">,
): string {
	return formatTokenAmount(value, Big.roundUp, options, numberFormat);
}

function formatTokenAmount(
	value: Numeric,
	rounding: RoundingMode,
	{ decimals, symbol }: BalanceAmountOptions,
	numberFormat: Pick<NumberFormatters, "formatDecimalString">,
): string {
	const amount = toBig(value);
	if (!amount) return FALLBACK_VALUE_PLACEHOLDER;
	const shown = numberFormat.formatDecimalString(amount.toFixed(decimals, rounding));
	return symbol ? `${shown} ${symbol}` : shown;
}

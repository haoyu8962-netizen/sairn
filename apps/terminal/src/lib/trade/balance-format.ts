import Big from "big.js";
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
	{ decimals, symbol }: BalanceAmountOptions,
	numberFormat: Pick<NumberFormatters, "formatDecimalString">,
): string {
	const amount = toBig(value);
	if (!amount) return FALLBACK_VALUE_PLACEHOLDER;
	const shown = numberFormat.formatDecimalString(amount.toFixed(decimals, amount.lt(0) ? Big.roundUp : Big.roundDown));
	return symbol ? `${shown} ${symbol}` : shown;
}

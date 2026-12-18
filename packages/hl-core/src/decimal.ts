import Big from "big.js";

export type Numeric = string | number | null | undefined | Big;

export function toBig(value: Numeric): Big | null {
	if (value == null || value === "") return null;
	if (value instanceof Big) return value;
	try {
		if (typeof value === "number") {
			if (!Number.isFinite(value)) return null;
			return new Big(value);
		}
		const trimmed = (value as string).trim();
		return trimmed ? new Big(trimmed) : null;
	} catch {
		return null;
	}
}

/** The longest decimal text `readBoundedDecimal` reads, before any parsing. */
export const BOUNDED_DECIMAL_MAX_LENGTH = 64;
/** The largest power of ten, up or down, `readBoundedDecimal` accepts: plain notation then stays short. */
export const BOUNDED_DECIMAL_MAX_EXPONENT = 40;

const DECIMAL_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Reads decimal text from an untrusted source (an AI tool argument, a link value) without letting it cost more
 * than its length: text longer than 64 characters, or a value whose magnitude lies beyond 10^±40, is refused
 * before anything expands it, so `1e100000000` cannot make `toFixed` build a hundred-million-digit string.
 * Returns null for anything that is not such a decimal.
 */
export function readBoundedDecimal(value: string | null | undefined): Big | null {
	if (typeof value !== "string") return null;
	if (value.length > BOUNDED_DECIMAL_MAX_LENGTH) return null;
	const text = value.trim();
	if (!DECIMAL_TEXT.test(text)) return null;
	let parsed: Big;
	try {
		parsed = new Big(text);
	} catch {
		return null;
	}
	return Math.abs(parsed.e) > BOUNDED_DECIMAL_MAX_EXPONENT ? null : parsed;
}

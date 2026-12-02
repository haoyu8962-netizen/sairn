/**
 * HyperCore moves tokens to HyperEVM through system addresses: `0x2222…2222` for HYPE, and
 * `0x2000…0000` plus the token index for every other spot token (the first 24 hex digits are `2`
 * followed by 23 zeros). The match ignores letter case, so a checksum or upper-case form is still
 * recognised, and only a complete 40-digit address counts.
 *
 * The ledger uses it to label transfers that crossed to HyperEVM, and Send refuses these addresses:
 * Send moves funds between HyperCore accounts, and the official HyperEVM guide says assets other than
 * HYPE sent to `0x2222…` are lost (`docs/runtime-guardrails.md`, Send).
 */
const HYPERCORE_SYSTEM_ADDRESS = /^0x(?:2{40}|20{23}[0-9a-f]{16})$/i;

export function isHyperCoreSystemAddress(value: string): boolean {
	return HYPERCORE_SYSTEM_ADDRESS.test(value);
}

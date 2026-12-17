import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { ToolError } from "./errors.ts";

/**
 * Size and shape rules every tool result follows. A client received a 40,000-character result whole and cut an
 * 80,000-character one into a file (stage 0, Claude Code 2.1.351), so the complete `tools/call` result (the
 * structured content plus the same JSON as text, plan §14.1) stays below `RESULT_CHARACTER_LIMIT`, with room left
 * for the JSON-RPC envelope.
 */
export const RESULT_CHARACTER_LIMIT = 40_000;
export const RESULT_CHARACTER_BUDGET = 38_000;

export type StructuredResult = Record<string, unknown>;

function wrap(structuredContent: StructuredResult) {
	return { content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }], structuredContent };
}

export function resultSize(structuredContent: StructuredResult): number {
	return JSON.stringify(wrap(structuredContent)).length;
}

/**
 * The complete `tools/call` result. This is the last check before an answer leaves: tools fit their lists before
 * this, and a result that still does not fit is refused with RESULT_TOO_LARGE, never cut.
 */
export function toCallToolResult(structuredContent: StructuredResult) {
	const result = wrap(structuredContent);
	if (JSON.stringify(result).length > RESULT_CHARACTER_BUDGET) {
		throw new ToolError(
			"RESULT_TOO_LARGE",
			"The answer is too large to return in one result.",
			"Call the tool again with a smaller limit or a narrower filter (market, kind, since or include).",
		);
	}
	return result;
}

/** `0x1234…abcd`: enough to recognise an address without repeating it in full. */
export function shortAddress(address: string): string {
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export interface CommonFields {
	network: DraftNetwork;
	account: string | null;
	asOf: string;
}

export function commonFields(network: DraftNetwork, account: string | null, now: number): CommonFields {
	return { network, account: account === null ? null : shortAddress(account), asOf: new Date(now).toISOString() };
}

/**
 * The largest prefix of `items` whose rendered result fits the budget, found by bisection over the prefix length.
 * `render` must grow with the number of items it is given.
 */
export function fitPrefix<T>(
	items: readonly T[],
	render: (kept: readonly T[]) => StructuredResult,
): { result: StructuredResult; kept: number } {
	const full = render(items);
	if (resultSize(full) <= RESULT_CHARACTER_BUDGET) return { result: full, kept: items.length };
	let low = 0;
	let high = items.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (resultSize(render(items.slice(0, middle))) <= RESULT_CHARACTER_BUDGET) low = middle;
		else high = middle - 1;
	}
	return { result: render(items.slice(0, low)), kept: low };
}

/** Text written by someone else (a token's full name), kept as written but bounded in length. */
export const UNTRUSTED_TEXT_MAX_LENGTH = 200;

export function untrustedText(value: string | null | undefined): string | null {
	if (value === null || value === undefined || value.length === 0) return null;
	return value.length > UNTRUSTED_TEXT_MAX_LENGTH ? `${value.slice(0, UNTRUSTED_TEXT_MAX_LENGTH)}…` : value;
}

/**
 * The untrustedText of a record whose fields may carry protocol text Sairn does not know: one line per such field,
 * `field: text`, each text bounded; null when every field held a known value.
 */
export function untrustedFields(fields: Readonly<Record<string, string | null>>): string | null {
	const lines = Object.entries(fields)
		.filter((entry): entry is [string, string] => entry[1] !== null)
		.map(([field, text]) => `${field}: ${untrustedText(text)}`);
	return lines.length > 0 ? lines.join("\n") : null;
}

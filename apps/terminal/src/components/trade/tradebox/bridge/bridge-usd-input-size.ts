/**
 * Presentation of the Bridge USD amount field: the field is as wide as the amount it holds, in `ch` of
 * its own font, and the font steps down the named scale as the amount grows, so every typed digit
 * stays readable inside the dialog instead of scrolling out of a fixed-width box
 * (`.claude/rules/style-ui-guide.md`, Input suffixes and amount fields).
 */
export const BRIDGE_USD_INPUT_PLACEHOLDER = "0.00";

export const BRIDGE_USD_INPUT_SIZE_STEPS = [
	{ maxChars: 9, className: "text-4xl" },
	{ maxChars: 13, className: "text-xl" },
	{ maxChars: Number.POSITIVE_INFINITY, className: "text-lg" },
] as const;

export type BridgeUsdInputTextClass = (typeof BRIDGE_USD_INPUT_SIZE_STEPS)[number]["className"];

function getDisplayedLength(value: string): number {
	return Math.max(value.length, BRIDGE_USD_INPUT_PLACEHOLDER.length);
}

export function getBridgeUsdInputTextClass(value: string): BridgeUsdInputTextClass {
	const length = getDisplayedLength(value);
	for (const step of BRIDGE_USD_INPUT_SIZE_STEPS) {
		if (length <= step.maxChars) return step.className;
	}
	return "text-lg";
}

export function getBridgeUsdInputWidth(value: string): string {
	return `calc(${getDisplayedLength(value)}ch + 0.25em + 2px)`;
}

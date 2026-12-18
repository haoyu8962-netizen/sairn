export type MarginMode = "cross" | "isolated";

interface LeverageConfig {
	type: "cross" | "isolated";
	value: number;
	rawUsd?: string;
}

export function isIsolatedLeverage(leverage: LeverageConfig | undefined | null): boolean {
	return leverage?.type === "isolated";
}

/**
 * The exchange's leverage setting read without any default: the mode must be exactly `cross` or
 * `isolated` and the leverage a positive integer. Anything else is unknown, never assumed cross.
 */
export function readExactMarginSettings(
	leverage: unknown,
): { leverage: number; marginMode: MarginMode } | { leverage: null; marginMode: null } {
	const unknownSettings = { leverage: null, marginMode: null };
	if (!leverage || typeof leverage !== "object" || !("type" in leverage) || !("value" in leverage)) {
		return unknownSettings;
	}
	const { type, value } = leverage;
	if (type !== "cross" && type !== "isolated") return unknownSettings;
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return unknownSettings;
	return { leverage: value, marginMode: type };
}

export function getMarginModeFromLeverage(leverage: LeverageConfig | undefined | null): MarginMode {
	return leverage?.type === "isolated" ? "isolated" : "cross";
}

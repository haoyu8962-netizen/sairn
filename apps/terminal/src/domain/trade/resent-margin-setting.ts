import { msg } from "@lingui/core/macro";
import { LocalizedActionError } from "@/lib/errors/localized-action-error";
import type { LeverageChangeSettings } from "@/lib/trade/leverage-change-tracker";
import { readExactMarginSettings } from "@/lib/trade/margin-mode";

/** What the user changed; `updateLeverage` has no single-field form, so the other setting is sent again with it. */
export interface LeverageChangeIntent extends LeverageChangeSettings {
	kind: "leverage" | "mode" | "modeAndLeverage";
}

/** An answer this old may no longer hold; normally only milliseconds pass between it and the signature. */
export const RESENT_SETTING_MAX_AGE_MS = 3_000;

/** Whether `settings` has the same value as `intent` for the setting the user did not change. */
export function keepsResentSetting(intent: LeverageChangeIntent, settings: LeverageChangeSettings): boolean {
	if (intent.kind === "mode") return settings.leverage === intent.leverage;
	if (intent.kind === "leverage") return settings.mode === intent.mode;
	return true;
}

/**
 * Stops a change that would silently overwrite the setting the user did not touch: the exchange's answer to a fresh
 * `activeAssetData` request must name this account and market and still hold the value that is about to be sent again.
 */
export function assertResentSettingCurrent(
	intent: LeverageChangeIntent,
	answer: { user?: unknown; coin?: unknown; leverage?: unknown } | null | undefined,
	target: { accountAddress: string; coin: string },
): void {
	const { leverage, marginMode } = readExactMarginSettings(answer?.leverage);
	if (
		answer?.coin !== target.coin ||
		typeof answer.user !== "string" ||
		answer.user.toLowerCase() !== target.accountAddress.toLowerCase() ||
		leverage === null
	) {
		throw new LocalizedActionError(msg`Active asset data is unavailable`);
	}
	if (keepsResentSetting(intent, { mode: marginMode, leverage })) return;
	throw new LocalizedActionError(
		intent.kind === "mode"
			? msg`Leverage changed before margin mode update`
			: msg`Margin mode changed before leverage update`,
	);
}

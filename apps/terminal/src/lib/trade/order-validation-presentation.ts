import { isOrderSizeValidationError } from "@/domain/trade/order-size-validation";
import type { TpSlPriceErrors } from "@/domain/trade/tpsl-price-validation";
import {
	enterLimitPriceValidator,
	enterSizeValidator,
	enterTriggerPriceValidator,
	type OrderInputContext,
} from "@/lib/errors/definitions/order-input";
import {
	limitPriceTickValidator,
	triggerPriceTickValidator,
	twapStopPriceTickValidator,
	twapTriggerPriceTickValidator,
} from "@/lib/errors/definitions/price-tick";
import { scaleValidators } from "@/lib/errors/definitions/scale";
import {
	twapMinutesRangeValidator,
	twapStopPricePositiveValidator,
	twapTriggerPricePositiveValidator,
} from "@/lib/errors/definitions/twap";
import { runValidators, type ValidationError } from "@/lib/errors/types";
import { toBig } from "@/lib/trade/numbers";
import type { BaseOrderInput } from "@/lib/trade/use-order-validation";
import type { Translate } from "@/lib/translate";

interface PresentationState {
	accountReady: boolean;
	marketReady: boolean;
	positionReady: boolean;
	draft: {
		size: string;
		limitPrice: string;
		triggerPrice: string;
		tpPrice: string;
		slPrice: string;
		scaleStartPrice: string;
		scaleEndPrice: string;
		scaleLevels: number | null;
	};
}

const MARKET_PRICE_COMPARISON_CODES = new Set(["TRG_001", "TRG_002", "TRG_003", "TRG_004", "TWAP_005", "TWAP_006"]);
const POSITION_DEPENDENT_CODES = new Set(["TRG_005", "TRG_006", "TRG_007"]);

const draftValidators = [
	enterSizeValidator,
	enterLimitPriceValidator,
	enterTriggerPriceValidator,
	limitPriceTickValidator,
	triggerPriceTickValidator,
	twapTriggerPriceTickValidator,
	twapStopPriceTickValidator,
	twapMinutesRangeValidator,
	twapTriggerPricePositiveValidator,
	twapStopPricePositiveValidator,
	...scaleValidators,
];

export function getOrderValidationPresentation(
	errors: readonly ValidationError[],
	state: PresentationState,
	disconnectedDraft?: { input: BaseOrderInput & OrderInputContext & { markPx: number }; translate: Translate },
): ValidationError[] {
	if (!state.accountReady && !disconnectedDraft) return [];
	const visibleErrors = disconnectedDraft
		? runValidators(draftValidators, disconnectedDraft.input, disconnectedDraft.translate)
		: errors;
	return visibleErrors.filter((error) => {
		if (error.category === "connection" || error.category === "market" || error.id === "no-balance") return false;
		if (
			!state.marketReady &&
			(isOrderSizeValidationError(error) || error.category === "tpsl" || MARKET_PRICE_COMPARISON_CODES.has(error.code))
		)
			return false;
		if (!state.positionReady && POSITION_DEPENDENT_CODES.has(error.code)) return false;
		if (!state.draft.size.trim() && isOrderSizeValidationError(error)) return false;
		if ((error.id === "enter-limit-price" || error.id === "spot-enter-limit-price") && !state.draft.limitPrice.trim())
			return false;
		if (error.id === "enter-trigger-price" && !state.draft.triggerPrice.trim()) return false;
		if (error.id === "enter-tpsl-price" && !state.draft.tpPrice.trim() && !state.draft.slPrice.trim()) return false;
		if (error.id === "scale-levels-range" && state.draft.scaleLevels === null) return false;
		if (
			error.id === "enter-price-range" &&
			(!state.draft.scaleStartPrice.trim() || !state.draft.scaleEndPrice.trim()) &&
			![state.draft.scaleStartPrice, state.draft.scaleEndPrice].some(
				(value) => value.trim() !== "" && !toBig(value)?.gt(0),
			)
		)
			return false;
		return true;
	});
}

export function isInlineTpSlValidationError(error: ValidationError, priceErrors: TpSlPriceErrors): boolean {
	return (
		(error.id === "tp-price-invalid" && priceErrors.tp) ||
		(error.id === "sl-price-invalid" && priceErrors.sl) ||
		error.id === "tpsl-return-invalid"
	);
}

const PRICE_FIELD_ERROR_IDS: Record<"limit" | "trigger", ReadonlySet<string>> = {
	limit: new Set(["enter-limit-price", "spot-enter-limit-price", "limit-price-tick"]),
	trigger: new Set(["enter-trigger-price", "trigger-price-tick"]),
};

export function getOrderPriceFieldErrorMessage(errors: readonly ValidationError[], field: "limit" | "trigger"): string {
	return errors
		.filter((error) => PRICE_FIELD_ERROR_IDS[field].has(error.id))
		.map((error) => error.message)
		.join(" • ");
}

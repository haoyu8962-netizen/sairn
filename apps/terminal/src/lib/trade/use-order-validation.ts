import { useLingui } from "@lingui/react";
import type { MarkPriceStatus } from "@/domain/trade/market-price";
import { type PerpOrderContext, validatePerpOrder } from "@/lib/errors/stacks/perp-order";
import { type SpotOrderContext, validateSpotOrder } from "@/lib/errors/stacks/spot-order";
import type { ValidationError } from "@/lib/errors/types";
import type { FormValidationResult, Side } from "@/lib/trade/types";

export interface BaseOrderInput {
	assetId: number | null;
	szDecimals: number;
	isConnected: boolean;
	isWalletLoading: boolean;
	availableBalance: number;
	hasMarket: boolean;
	hasAssetIndex: boolean;
	markPriceStatus: MarkPriceStatus;
	requiresLiveMarkPrice: boolean;
	needsAgentApproval: boolean;
	isReadyToTrade: boolean;
	price: number;
	sizeValue: number;
	orderValue: number;
	side: Side;
	usesLimitPrice: boolean;
	usesTriggerPrice: boolean;
	limitPriceInput: string;
	triggerPriceInput: string;
	triggerPriceNum: number | null;
	formatDecimalString: (value: string) => string;
	scaleOrder: boolean;
	twapOrder: boolean;
	scaleStartPriceInput: string;
	scaleEndPriceInput: string;
	exceedsQuoteAmount: boolean;
	scaleStartPriceNum: number | null;
	scaleEndPriceNum: number | null;
	scaleLevelsNum: number | null;
	scaleSkewNum: number | null;
	twapMinutesNum: number | null;
	twapTriggerPriceNum: number | null;
	twapStopPriceNum: number | null;
	twapPricesEnabled: boolean;
	twapTriggerPriceInput: string;
	twapStopPriceInput: string;
}

export interface SpotOrderFields {
	markPx: number;
	baseAvailable: number;
	quoteAvailable: number;
	baseToken: string;
	quoteToken: string;
	quoteCost?: number;
}

export interface PerpOrderFields {
	orderType: string;
	markPx: number;
	maxSize: number;
	exceedsMaxSize?: boolean;
	requiresAvailableBalance?: boolean;
	stopOrder: boolean;
	takeProfitOrder: boolean;
	positionSize: number | string | null;
	sizeForOrder?: string;
	reduceOnly: boolean;
	openInterestCapped: boolean;
	tpSlEnabled: boolean;
	canUseTpSl: boolean;
	tpSlReturnInvalid: boolean;
	tpPriceNum: number | null;
	slPriceNum: number | null;
}

type SpotValidationInput = BaseOrderInput & SpotOrderFields & { isSpotMarket: true };
type PerpValidationInput = BaseOrderInput & PerpOrderFields & { isSpotMarket: false };
type ValidationInput = SpotValidationInput | PerpValidationInput;

export function spotInput(base: BaseOrderInput, spot: SpotOrderFields): SpotValidationInput {
	return { ...base, ...spot, isSpotMarket: true };
}

export function perpInput(base: BaseOrderInput, perp: PerpOrderFields): PerpValidationInput {
	return { ...base, ...perp, isSpotMarket: false };
}

function toResult(result: {
	valid: boolean;
	errors: ValidationError[];
	canSubmit: boolean;
	needsApproval: boolean;
}): FormValidationResult {
	return {
		valid: result.valid,
		errors: result.errors.map((e) => e.message),
		validationErrors: result.errors,
		canSubmit: result.canSubmit,
		needsApproval: result.needsApproval,
	};
}

export function useOrderValidation(input: ValidationInput): FormValidationResult {
	const { _ } = useLingui();
	if (input.isSpotMarket) {
		const context: SpotOrderContext = input;
		return toResult(validateSpotOrder(context, _));
	}

	const context: PerpOrderContext = input;
	return toResult(validatePerpOrder(context, _));
}

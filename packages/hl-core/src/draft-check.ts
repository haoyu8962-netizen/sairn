import Big from "big.js";
import { readBoundedDecimal } from "./decimal.ts";
import { type MarketEntry, USDC_TOKEN_INDEX } from "./market-ids.ts";
import {
	convertQuoteToSize,
	formatLimitPriceForOrder,
	formatPriceForOrder,
	formatSizeForOrder,
	getOffTickPriceExample,
	isValidSizeDecimalsForAsset,
	type OrderSide,
	type PriceFormatOptions,
} from "./rounding.ts";
import {
	DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION,
	DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION,
	ORDER_MIN_NOTIONAL_USD,
	QUOTE_SIZE_INPUT_MAX_DECIMALS,
} from "./trading-rules.ts";

/**
 * The checks an order draft passes before an AI tool writes its link and again before the page fills the form.
 * Results are machine codes with the values a message needs; the wording belongs to each caller.
 */
export interface DraftCheckInput {
	market: MarketEntry;
	side: OrderSide;
	type: "limit" | "market";
	size?: string;
	notional?: string;
	limitPrice?: string;
	takeProfit?: string;
	stopLoss?: string;
	reduceOnly: boolean;
	reference: { mark?: string | null; mid?: string | null };
}

export type DraftPriceField = "limitPrice" | "takeProfit" | "stopLoss";
export type DraftReference = "mark" | "mid";

export type DraftIssue =
	| { code: "market-precision-invalid" }
	| { code: "amount-missing" }
	| { code: "amount-invalid"; field: "size" | "notional" }
	| { code: "size-precision"; maxDecimals: number; example: string }
	| { code: "notional-precision"; maxDecimals: number; example: string }
	| { code: "size-too-small" }
	| { code: "limit-price-missing" }
	| { code: "limit-price-not-allowed" }
	| { code: "price-invalid"; field: DraftPriceField }
	| { code: "price-off-tick"; field: DraftPriceField; example: string }
	| { code: "reference-missing"; reference: DraftReference }
	| { code: "below-min-notional"; minimum: string; notional: string }
	| {
			code: "limit-price-deviation";
			reference: DraftReference;
			referencePrice: string;
			maxDeviation: string;
			bound: string;
	  }
	| { code: "tpsl-not-allowed" }
	| { code: "reduce-only-not-allowed" }
	| { code: "tpsl-wrong-side"; field: "takeProfit" | "stopLoss"; referencePrice: string };

/** Every value a draft carries is read through the bounded reader, so a huge exponent fails fast instead of expanding. */
function positive(value: string | null | undefined): Big | null {
	const parsed = readBoundedDecimal(value);
	return parsed?.gt(0) ? parsed : null;
}

function decimalPlaces(value: Big): number {
	return Math.max(0, value.c.length - value.e - 1);
}

/** The bound a drafted limit price may reach on its losing side: 3% to sell spot for USDC or reduce a position, 1% otherwise. */
export function getDraftLimitPriceMaxDeviation(input: Pick<DraftCheckInput, "market" | "side" | "reduceOnly">): string {
	const exits =
		input.reduceOnly ||
		(input.market.kind === "spot" && input.side === "sell" && input.market.quoteToken === USDC_TOKEN_INDEX);
	return exits ? DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION : DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION;
}

interface DraftSizing {
	size: string;
	conversion: { price: Big; basis: "limit" | "mark" } | null;
}

function conversionPrice(input: DraftCheckInput): DraftSizing["conversion"] {
	const basis = input.type === "limit" ? "limit" : "mark";
	const price = positive(basis === "limit" ? input.limitPrice : input.reference.mark);
	return price && { basis, price };
}

/**
 * The base size a draft orders, in plain notation: its size, or its notional converted at the limit price (limit) or the mark
 * (market) and floored to the market's size decimals, as the order form converts a quote amount. Null when the
 * amount or the price is missing, or the market's size decimals are invalid.
 */
export function resolveDraftSizing(input: DraftCheckInput): DraftSizing | null {
	if (!isValidSizeDecimalsForAsset(input.market.assetId, input.market.szDecimals)) return null;
	if (input.size !== undefined) {
		const size = positive(input.size);
		return size && { size: size.toFixed(), conversion: null };
	}
	const notional = positive(input.notional);
	const conversion = conversionPrice(input);
	if (!notional || !conversion) return null;
	return {
		size: convertQuoteToSize(notional, conversion.price, input.market.szDecimals),
		conversion,
	};
}

export function resolveDraftSize(input: DraftCheckInput): string | null {
	return resolveDraftSizing(input)?.size ?? null;
}

/** The reference a market draft's take-profit and stop-loss are compared with: the mid, or the mark without a mid. */
function marketTpSlReference(input: DraftCheckInput): DraftReference {
	return input.reference.mid == null ? "mark" : "mid";
}

/**
 * The price take-profit and stop-loss are compared with, as the order form compares them (`getOrderPrice` and
 * `getTpSlPriceErrors`): the limit price of a limit draft, the reference above for a market draft. The form rounds
 * it to the market's tick before comparing, so this does too; null when nothing positive is left to compare with.
 */
function tpSlReferencePrice(input: DraftCheckInput, format: PriceFormatOptions): Big | null {
	const price = positive(input.type === "limit" ? input.limitPrice : input.reference[marketTpSlReference(input)]);
	return price ? positive(formatPriceForOrder(price, format)) : null;
}

function checkPrices(
	input: DraftCheckInput,
	format: PriceFormatOptions,
	precisionValid: boolean,
	issues: DraftIssue[],
): void {
	if (input.type === "limit" && input.limitPrice === undefined) issues.push({ code: "limit-price-missing" });
	if (input.type === "market" && input.limitPrice !== undefined) issues.push({ code: "limit-price-not-allowed" });
	const prices: [DraftPriceField, string | undefined, OrderSide | undefined][] = [
		["limitPrice", input.limitPrice, input.side],
		["takeProfit", input.takeProfit, undefined],
		["stopLoss", input.stopLoss, undefined],
	];
	for (const [field, value, side] of prices) {
		if (value === undefined) continue;
		const price = positive(value);
		if (!price) {
			issues.push({ code: "price-invalid", field });
			continue;
		}
		if (!precisionValid) continue;
		const example = getOffTickPriceExample(price, format, side);
		if (example !== null) issues.push({ code: "price-off-tick", field, example });
	}
}

/** Reports amount problems; false when there is no single positive amount the minimum could be checked with. */
function checkAmount(input: DraftCheckInput, precisionValid: boolean, issues: DraftIssue[]): boolean {
	if ((input.size === undefined) === (input.notional === undefined)) {
		issues.push({ code: "amount-missing" });
		return false;
	}
	const field = input.size !== undefined ? "size" : "notional";
	const amount = positive(input.size ?? input.notional);
	if (!amount) {
		issues.push({ code: "amount-invalid", field });
		return false;
	}
	if (field === "size" && precisionValid && decimalPlaces(amount) > input.market.szDecimals) {
		const example = formatSizeForOrder(amount, input.market.szDecimals);
		issues.push({ code: "size-precision", maxDecimals: input.market.szDecimals, example });
	}
	if (field === "notional" && decimalPlaces(amount) > QUOTE_SIZE_INPUT_MAX_DECIMALS) {
		const example = amount.round(QUOTE_SIZE_INPUT_MAX_DECIMALS, Big.roundDown).toFixed();
		issues.push({ code: "notional-precision", maxDecimals: QUOTE_SIZE_INPUT_MAX_DECIMALS, example });
	}
	return true;
}

/** The order form enforces the minimum on every order, reduce-only included, and so does a draft (no exception). */
function checkMinimum(input: DraftCheckInput, issues: DraftIssue[]): void {
	const sizing = resolveDraftSizing(input);
	if (!sizing) return;
	const price = (sizing.conversion ?? conversionPrice(input))?.price;
	if (!price) return;
	const size = Big(sizing.size);
	if (size.lte(0)) {
		issues.push({ code: "size-too-small" });
		return;
	}
	const notional = size.times(price);
	if (notional.gte(ORDER_MIN_NOTIONAL_USD)) return;
	issues.push({ code: "below-min-notional", minimum: String(ORDER_MIN_NOTIONAL_USD), notional: notional.toFixed() });
}

function checkDeviation(input: DraftCheckInput, format: PriceFormatOptions, issues: DraftIssue[]): void {
	const limitPrice = input.type === "limit" ? positive(input.limitPrice) : null;
	if (!limitPrice) return;
	const maxDeviation = getDraftLimitPriceMaxDeviation(input);
	const isBuy = input.side === "buy";
	for (const reference of ["mark", "mid"] as const) {
		const referencePrice = positive(input.reference[reference]);
		if (!referencePrice) continue;
		const bound = referencePrice.times(isBuy ? Big(1).plus(maxDeviation) : Big(1).minus(maxDeviation));
		if (isBuy ? limitPrice.lte(bound) : limitPrice.gte(bound)) continue;
		issues.push({
			code: "limit-price-deviation",
			reference,
			referencePrice: referencePrice.toFixed(),
			maxDeviation,
			bound: formatLimitPriceForOrder(bound, format, input.side),
		});
	}
}

function checkTpSl(
	input: DraftCheckInput,
	format: PriceFormatOptions,
	precisionValid: boolean,
	issues: DraftIssue[],
): void {
	if (input.takeProfit === undefined && input.stopLoss === undefined) return;
	if (input.reduceOnly || input.market.kind === "spot") {
		issues.push({ code: "tpsl-not-allowed" });
		return;
	}
	if (!precisionValid) return;
	const reference = tpSlReferencePrice(input, format);
	if (!reference) {
		const missing = marketTpSlReference(input);
		const isReported = issues.some((issue) => issue.code === "reference-missing" && issue.reference === missing);
		if (input.type === "market" && !isReported) issues.push({ code: "reference-missing", reference: missing });
		return;
	}
	const isBuy = input.side === "buy";
	const onTick = (value: string | undefined) => {
		const price = positive(value);
		return price ? positive(formatPriceForOrder(price, format)) : null;
	};
	const takeProfit = onTick(input.takeProfit);
	const stopLoss = onTick(input.stopLoss);
	if (takeProfit && (isBuy ? !takeProfit.gt(reference) : !takeProfit.lt(reference))) {
		issues.push({ code: "tpsl-wrong-side", field: "takeProfit", referencePrice: reference.toFixed() });
	}
	if (stopLoss && (isBuy ? !stopLoss.lt(reference) : !stopLoss.gt(reference))) {
		issues.push({ code: "tpsl-wrong-side", field: "stopLoss", referencePrice: reference.toFixed() });
	}
}

/**
 * Every problem the draft has, in a stable order; an empty list means the draft may be linked and filled. A market
 * whose size decimals the protocol does not allow gets `market-precision-invalid`, and no conclusion that depends
 * on those decimals (size precision, ticks, minimum, deviation bound, TP/SL side) is drawn.
 */
export function checkOrderDraft(input: DraftCheckInput): DraftIssue[] {
	const issues: DraftIssue[] = [];
	const format = { assetId: input.market.assetId, szDecimals: input.market.szDecimals };
	const precisionValid = isValidSizeDecimalsForAsset(format.assetId, format.szDecimals);
	if (!precisionValid) issues.push({ code: "market-precision-invalid" });
	if (input.reduceOnly && input.market.kind === "spot") issues.push({ code: "reduce-only-not-allowed" });
	const references: readonly DraftReference[] = input.type === "limit" ? ["mark", "mid"] : ["mark"];
	for (const reference of references) {
		if (!positive(input.reference[reference])) issues.push({ code: "reference-missing", reference });
	}
	const hasAmount = checkAmount(input, precisionValid, issues);
	checkPrices(input, format, precisionValid, issues);
	if (precisionValid) {
		if (hasAmount) checkMinimum(input, issues);
		checkDeviation(input, format, issues);
	}
	checkTpSl(input, format, precisionValid, issues);
	return issues;
}

import type { OrderActionStage } from "@/domain/trade/order-action-stage";
/**
 * Core trading types used across order entry, validation, and execution.
 */

import type { ValidationError } from "@/lib/errors/types";

export type Side = "buy" | "sell";
export type SizeMode = "base" | "quote";

export interface FormValidationResult {
	valid: boolean;
	errors: string[];
	validationErrors: ValidationError[];
	canSubmit: boolean;
	needsApproval: boolean;
}

export interface ButtonContent {
	text: string;
	action: () => void;
	disabled: boolean;
	disabledReason?: string;
	opensDeposit?: boolean;
	variant: "cyan" | "buy" | "sell";
	/** The order-action stage the button stands for; an AI draft's automatic review reads it. */
	stage?: OrderActionStage;
}

export interface TpSlState {
	enabled: boolean;
	tp: string;
	sl: string;
}

export type ActiveModal = "wallet" | "marginMode" | "leverage" | "accountMode" | "maxSlippage" | null;

export interface OrderRequest {
	a: number;
	b: boolean;
	p: string;
	s: string;
	r: boolean;
	t: OrderTimeInForce | OrderTrigger;
}

export interface OrderTimeInForce {
	limit: { tif: "Gtc" | "Ioc" | "Alo" | "FrontendMarket" | "LiquidationMarket" };
}

export interface OrderTrigger {
	trigger: {
		isMarket: boolean;
		triggerPx: string;
		tpsl: "tp" | "sl";
	};
}

export type OrderGrouping = "na" | "normalTpsl" | "positionTpsl";

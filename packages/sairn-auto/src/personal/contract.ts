import type { DraftNetwork } from "@sairn/hl-core/market-ids";

/** The MCP process imports this vocabulary, never the execution or persistence modules. */
export const MARKETS = [
	"spot:BTC/USDC",
	"spot:ETH/USDC",
	"spot:SOL/USDC",
	"spot:HYPE/USDC",
	"perp:BTC",
	"perp:ETH",
	"perp:SOL",
	"perp:HYPE",
] as const;
export type Market = (typeof MARKETS)[number];
export const ACTIONS = {
	buy_spot: "买入现货",
	sell_spot: "卖出现货",
	open_long: "开多",
	open_short: "开空",
	close_long: "平多",
	close_short: "平空",
	take_profit: "止盈",
	stop_loss: "止损",
	set_leverage: "设置杠杆",
	cancel: "撤销指定委托",
} as const;
export type Action = keyof typeof ACTIONS;
export interface Intent {
	requestId: string;
	action: Action;
	market: Market;
	size?: string;
	/** Preview-only. The decision fixes a concrete quantity before it is shown or journalled. */
	closeAll?: true;
	notional?: string;
	limitPrice?: string;
	stopLoss?: string;
	triggerPrice?: string;
	leverage?: number;
	marginMode?: "cross" | "isolated";
	oid?: number;
}
export const REQUEST_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const AMOUNT_PATTERN = /^(?:0|[1-9]\d{0,13})(?:\.\d{1,12})?$/;
export const METHODS = [
	"get_status",
	"get_account",
	"get_quote",
	"get_order",
	"preview_order",
	"place_order",
	"stop_trading",
] as const;
export type Method = (typeof METHODS)[number];
export interface Scope {
	network: DraftNetwork;
	profileId: string;
}
export type Access = "local" | "preview";
export interface Message extends Scope {
	method: Method;
	args: Record<string, unknown>;
	askedAt: number;
	access: Access;
}
export class Refused extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.code = code;
	}
}
export function ensure(ok: unknown, code: string, message: string): asserts ok {
	if (!ok) throw new Refused(code, message);
}
export function validInput(ok: unknown): asserts ok {
	ensure(ok, "INVALID_INPUT", "参数不完整、冲突或越界。请检查市场、方向、数量及价格。");
}
export function readScope(network: unknown, profileId: unknown): Scope {
	validInput(
		(network === "mainnet" || network === "testnet") && typeof profileId === "string" && ID_PATTERN.test(profileId),
	);
	return { network, profileId };
}
export function isMarket(value: unknown): value is Market {
	return typeof value === "string" && MARKETS.some((m) => m === value);
}
export function isRequestId(value: unknown): value is string {
	return typeof value === "string" && REQUEST_PATTERN.test(value);
}
export function exactKeys(input: Record<string, unknown>, names: string[]) {
	validInput(Object.keys(input).every((k) => names.includes(k)));
}
export function readIntent(input: Record<string, unknown>): Intent {
	const { market, action, requestId } = input;
	validInput(
		isMarket(market) && isRequestId(requestId) && typeof action === "string" && Object.hasOwn(ACTIONS, action),
	);
	const perp = market.startsWith("perp:");
	const base = ["requestId", "action", "market"];
	if (action === "cancel") {
		exactKeys(input, [...base, "oid"]);
		validInput(typeof input.oid === "number" && Number.isSafeInteger(input.oid) && input.oid > 0);
	} else if (action === "set_leverage") {
		exactKeys(input, [...base, "leverage", "marginMode"]);
		validInput(
			perp &&
				typeof input.leverage === "number" &&
				Number.isSafeInteger(input.leverage) &&
				input.leverage >= 1 &&
				(input.marginMode === "cross" || input.marginMode === "isolated"),
		);
	} else {
		const trigger = action === "take_profit" || action === "stop_loss";
		validInput(perp === (action !== "buy_spot" && action !== "sell_spot"));
		const open = action === "open_long" || action === "open_short";
		const close = action === "close_long" || action === "close_short";
		exactKeys(input, [
			...base,
			"size",
			"limitPrice",
			...(trigger ? ["triggerPrice"] : ["notional"]),
			...(open ? ["stopLoss"] : []),
			...(close ? ["closeAll"] : []),
		]);
		for (const field of ["size", "notional", "limitPrice", "triggerPrice", "stopLoss"]) {
			const value = input[field];
			if (Object.hasOwn(input, field))
				validInput(typeof value === "string" && AMOUNT_PATTERN.test(value) && !/^0(?:\.0+)?$/.test(value));
		}
		if (Object.hasOwn(input, "closeAll"))
			validInput(close && input.closeAll === true && input.size === undefined && input.notional === undefined);
		else if (trigger) validInput(input.triggerPrice !== undefined);
		else {
			validInput((input.size === undefined) !== (input.notional === undefined));
			if (input.notional !== undefined)
				validInput(action === "buy_spot" || action === "open_long" || action === "open_short");
			if (open)
				ensure(
					input.stopLoss !== undefined,
					"STOP_REQUIRED",
					"开仓须提供明确的止损触发价，可由本人指定或委托智能体拟定后核对。",
				);
		}
	}
	return input as unknown as Intent;
}

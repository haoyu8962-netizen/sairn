import { createDraftId } from "@sairn/hl-core/cloid";
import { checkOrderDraft, type DraftCheckInput, type DraftIssue, resolveDraftSizing } from "@sairn/hl-core/draft-check";
import type { MarketDirectory, MarketEntry } from "@sairn/hl-core/market-ids";
import {
	buildOrderLink,
	decodeOrderFragment,
	matchDraftMarket,
	ORDER_LINK_TTL_SECONDS,
	type OrderDraft,
	type OrderDraftTif,
} from "@sairn/hl-core/order-link";
import { getFrontendMarketOrderPrice } from "@sairn/hl-core/rounding";
import { DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT, ORDER_MIN_NOTIONAL_USD } from "@sairn/hl-core/trading-rules";
import Big from "big.js";
import { ACCOUNT_ARGUMENT, DECIMAL_PATTERN, MARKET_ARGUMENT, objectArguments } from "../arguments.ts";
import { invalidArgument, ToolError, type ToolErrorCode } from "../errors.ts";
import type { FreshMarket, MarketPrices } from "../market-data.ts";
import { commonFields } from "../result.ts";
import { resultSchema, S, type ToolDefinition } from "../tool.ts";

/**
 * Base fee rates of the order form (`apps/terminal/src/config/trade.ts`; a test keeps them equal). The estimate uses
 * the taker rate unless the order can only add liquidity (ALO). It leaves out the builder fee, which the deployment
 * configures, and any volume or staking discount.
 */
export const FEE_RATES = {
	perp: { taker: "0.00045", maker: "0.00015" },
	spot: { taker: "0.0007", maker: "0.0004" },
} as const;

const TIME_IN_FORCE: Readonly<Record<string, OrderDraftTif>> = { gtc: "Gtc", ioc: "Ioc", alo: "Alo" };

const PRICE_FIELD_NAMES = {
	limitPrice: "limitPrice",
	takeProfit: "takeProfitPrice",
	stopLoss: "stopLossPrice",
} as const;

interface DraftArguments {
	market: string;
	side: "buy" | "sell";
	type: "limit" | "market";
	size?: string;
	notional?: string;
	limitPrice?: string;
	timeInForce?: "gtc" | "ioc" | "alo";
	reduceOnly?: boolean;
	takeProfitPrice?: string;
	stopLossPrice?: string;
	account?: string;
}

/** The error code each check result answers with, most fundamental first. */
const ISSUE_CODES: Readonly<Record<DraftIssue["code"], ToolErrorCode>> = {
	"market-precision-invalid": "MARKET_NOT_ALLOWED",
	"amount-missing": "INVALID_ARGUMENT",
	"amount-invalid": "INVALID_ARGUMENT",
	"size-precision": "INVALID_ARGUMENT",
	"notional-precision": "INVALID_ARGUMENT",
	"limit-price-missing": "INVALID_ARGUMENT",
	"limit-price-not-allowed": "INVALID_ARGUMENT",
	"price-invalid": "INVALID_ARGUMENT",
	"price-off-tick": "INVALID_ARGUMENT",
	"tpsl-not-allowed": "INVALID_ARGUMENT",
	"reduce-only-not-allowed": "INVALID_ARGUMENT",
	"tpsl-wrong-side": "INVALID_ARGUMENT",
	"reference-missing": "STALE_DATA",
	"limit-price-deviation": "PRICE_DEVIATION",
	"size-too-small": "MIN_NOTIONAL",
	"below-min-notional": "MIN_NOTIONAL",
};
const CODE_PRIORITY: readonly ToolErrorCode[] = [
	"MARKET_NOT_ALLOWED",
	"INVALID_ARGUMENT",
	"STALE_DATA",
	"PRICE_DEVIATION",
	"MIN_NOTIONAL",
];

const NEXT_STEPS: Partial<Record<ToolErrorCode, string>> = {
	MARKET_NOT_ALLOWED: "Explain why to the user. Do not switch to another market on your own.",
	INVALID_ARGUMENT: "Fix the arguments as each issue describes (examples are valid values) and call draft_order again.",
	STALE_DATA: "Call get_quote for current prices, let the user decide again, then call draft_order again.",
	PRICE_DEVIATION:
		"Call get_quote for current prices and tell the user. Ask before using a price within the bound; never pick one yourself.",
	MIN_NOTIONAL: `Tell the user that an order must be worth at least ${ORDER_MIN_NOTIONAL_USD} USDC and ask for a new amount.`,
};

function describeIssue(issue: DraftIssue, market: MarketEntry): string {
	switch (issue.code) {
		case "market-precision-invalid":
			return `${market.id} reports a size precision that orders cannot use, so it cannot be drafted.`;
		case "amount-missing":
			return "Give exactly one of size (base amount) and notional (USDC value).";
		case "amount-invalid":
			return `${issue.field} must be greater than 0.`;
		case "size-precision":
			return `size allows at most ${issue.maxDecimals} decimals on ${market.id}, for example ${issue.example}.`;
		case "notional-precision":
			return `notional allows at most ${issue.maxDecimals} decimals, for example ${issue.example}.`;
		case "limit-price-missing":
			return "A limit order needs limitPrice.";
		case "limit-price-not-allowed":
			return "A market order takes no limitPrice. Leave it out, or use type limit.";
		case "price-invalid":
			return `${PRICE_FIELD_NAMES[issue.field]} must be greater than 0.`;
		case "price-off-tick":
			return `${PRICE_FIELD_NAMES[issue.field]} is not a valid price step on ${market.id}. A valid nearby price is ${issue.example}.`;
		case "tpsl-not-allowed":
			return "Take-profit and stop-loss prices are only available on perp orders that are not reduce-only.";
		case "reduce-only-not-allowed":
			return "reduceOnly is only available on perp markets.";
		case "tpsl-wrong-side":
			return `${PRICE_FIELD_NAMES[issue.field]} is on the wrong side of the order price ${issue.referencePrice}.`;
		case "reference-missing":
			return `The current ${issue.reference} price of ${market.id} is not available.`;
		case "limit-price-deviation":
			return `limitPrice is more than ${Big(issue.maxDeviation).times(100).toFixed()}% worse than the ${issue.reference} price ${issue.referencePrice}. The worst allowed limit price is ${issue.bound}.`;
		case "size-too-small":
			return "The order size rounds down to 0.";
		case "below-min-notional":
			return `The order is worth ${Big(issue.notional).round(2, Big.roundDown).toFixed()} USDC; the minimum is ${issue.minimum} USDC.`;
	}
}

function issuesError(issues: readonly DraftIssue[], market: MarketEntry): ToolError {
	const described = issues.map((issue) => ({
		...issue,
		code: ISSUE_CODES[issue.code],
		issue: issue.code,
		message: describeIssue(issue, market),
	}));
	const code =
		CODE_PRIORITY.find((candidate) => described.some((issue) => issue.code === candidate)) ?? "INVALID_ARGUMENT";
	const first = described.find((issue) => issue.code === code);
	return new ToolError(
		code,
		first?.message ?? "The order cannot be drafted.",
		NEXT_STEPS[code] ?? NEXT_STEPS.INVALID_ARGUMENT ?? "",
		{
			issues: described.map(({ code: _code, ...rest }) => rest),
		},
	);
}

function checkArgumentShape(args: DraftArguments): void {
	if ((args.size === undefined) === (args.notional === undefined)) {
		throw invalidArgument(
			"Give exactly one of size (base amount) and notional (USDC value), not both and not neither.",
		);
	}
	if (args.type === "limit" && args.limitPrice === undefined) throw invalidArgument("A limit order needs limitPrice.");
	if (args.type === "market" && args.limitPrice !== undefined) {
		throw invalidArgument("A market order takes no limitPrice. Leave it out, or use type limit.");
	}
}

function notAllowed(market: MarketEntry): ToolError {
	return new ToolError(
		"MARKET_NOT_ALLOWED",
		`${market.id} cannot be drafted. Drafts cover main-DEX USDC perpetuals and spot BTC, ETH, SOL and HYPE against USDC.`,
		NEXT_STEPS.MARKET_NOT_ALLOWED ?? "",
	);
}

interface Estimate {
	size: string;
	conversionPrice: string | null;
	conversionPriceBasis: "limit" | "mark" | null;
	averagePriceBasis: "mid" | "mark" | "limit";
	notional: string;
	averagePrice: string;
	worstPrice: string;
	worstPriceBasis: string;
	fee: string;
}

/** The link carries no slippage: the page uses the user's own setting, so a market draft's bound is only an example. */
const MARKET_WORST_PRICE_BASIS = `Uses the default ${DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT}% slippage. The user's own slippage setting may differ. Sairn shows the actual bound at confirmation.`;

/** Estimates for the summary, from the same reference prices the checks used. They are labelled as estimates. */
function estimate(args: DraftArguments, check: DraftCheckInput, prices: MarketPrices): Estimate {
	const sizing = resolveDraftSizing(check);
	if (sizing === null) throw new ToolError("INTERNAL_ERROR", "Sairn could not size this draft.", "Try again once.");
	const market = check.market;
	const reference = prices.mid ?? prices.mark;
	const worstPrice =
		args.type === "limit"
			? (args.limitPrice as string)
			: getFrontendMarketOrderPrice({
					assetId: market.assetId,
					side: args.side,
					szDecimals: market.szDecimals,
					markPx: reference,
					slippageBps: Big(DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT).times(100).toFixed(),
				});
	const averagePrice = args.type === "limit" ? (args.limitPrice as string) : reference;
	const notional = Big(sizing.size).times(averagePrice);
	const rates = FEE_RATES[market.kind === "spot" ? "spot" : "perp"];
	const rate = args.type === "limit" && args.timeInForce === "alo" ? rates.maker : rates.taker;
	return {
		size: sizing.size,
		conversionPrice: sizing.conversion?.price.toFixed() ?? null,
		conversionPriceBasis: sizing.conversion?.basis ?? null,
		averagePriceBasis: args.type === "limit" ? "limit" : prices.mid === null ? "mark" : "mid",
		notional: notional.round(2, Big.roundHalfUp).toFixed(),
		averagePrice,
		worstPrice,
		worstPriceBasis: args.type === "limit" ? "The limit price." : MARKET_WORST_PRICE_BASIS,
		fee: notional.times(rate).round(4, Big.roundUp).toFixed(),
	};
}

/**
 * What a limit order's time in force means for when it fills. The mark price is no order book, so a limit past it is
 * only said to possibly cross the book, never to fill.
 */
function limitWarnings(args: DraftArguments, prices: MarketPrices): string[] {
	const limit = Big(args.limitPrice as string);
	const pastMark = args.side === "buy" ? limit.gt(prices.mark) : limit.lt(prices.mark);
	const past = `The limit price is past the mark price ${prices.mark}`;
	switch (args.timeInForce ?? "gtc") {
		case "alo":
			return [
				"ALO (add liquidity only): the order only rests on the order book. If it would fill at once, the exchange rejects it instead.",
				...(pastMark ? [`${past}, so it may cross the order book and be rejected.`] : []),
			];
		case "ioc":
			return [
				"IOC: whatever does not fill at once at the limit price or better is canceled; the order may not fill at all.",
			];
		default:
			return [
				"A limit order may rest on the order book and fill later, partly or never.",
				...(pastMark ? [`${past}, so part or all of it may fill at once if it crosses the order book.`] : []),
			];
	}
}

function warnings(args: DraftArguments, { prices, pricesAsOf, market }: FreshMarket, result: Estimate) {
	const list = [
		`Estimates use the prices of ${pricesAsOf}; Sairn rechecks prices at confirmation.`,
		"Confirm only once on one device to avoid duplicate orders.",
	];
	if (args.type === "market" && args.timeInForce !== undefined) {
		list.push("timeInForce was ignored: a market order fills at once or the rest is canceled.");
	}
	if (args.type === "market") {
		if (result.averagePriceBasis === "mid") {
			list.push("This estimate uses the mid price. In Sairn, Order Value uses the mark price and may differ.");
		}
		list.push(
			`Estimated worst price ${result.worstPrice} at default ${DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT}% slippage. The user's own slippage setting may allow a worse one. Check the bound in Sairn.`,
			"Depth is unknown. The order may not fill.",
		);
	}
	if (args.type === "limit") list.push(...limitWarnings(args, prices));
	if (args.notional !== undefined) {
		list.push(
			args.type === "market"
				? "The fill value may exceed the USDC amount. Review the rounded size and worst price in Sairn."
				: "Check the rounded size and final value in Sairn.",
		);
	}
	if (market.kind === "spot" && args.side === "buy") {
		list.push(`On a spot buy the fee is taken from the ${market.base} received.`);
	}
	if (args.account === undefined) list.push("No account was given. Choose one in Sairn.");
	return list;
}

function sameDecimal(left: string | undefined, right: string | undefined): boolean {
	if (left === undefined || right === undefined) return left === right;
	return Big(left).eq(right);
}

/** The link must read back as the exact draft on the exact market, or nothing is returned. */
function verifyLink(
	url: string,
	draft: OrderDraft,
	directory: MarketDirectory,
	market: MarketEntry,
	now: number,
): void {
	const hash = new URL(url).hash;
	const decoded = decodeOrderFragment(hash, { now });
	const fail = () =>
		new ToolError("INTERNAL_ERROR", "Sairn could not prepare a valid confirmation link.", "Try again once.");
	if (!decoded.ok) throw fail();
	const read = decoded.draft;
	if (matchDraftMarket(directory, read) !== market) throw fail();
	const same =
		read.network === draft.network &&
		read.account === draft.account?.toLowerCase() &&
		read.market === draft.market &&
		read.assetId === draft.assetId &&
		read.side === draft.side &&
		read.type === draft.type &&
		read.tif === draft.tif &&
		read.reduceOnly === draft.reduceOnly &&
		read.expiresAt === draft.expiresAt &&
		read.id === draft.id &&
		sameDecimal(read.size, draft.size) &&
		sameDecimal(read.notional, draft.notional) &&
		sameDecimal(read.limitPrice, draft.limitPrice) &&
		sameDecimal(read.takeProfit, draft.takeProfit) &&
		sameDecimal(read.stopLoss, draft.stopLoss);
	if (!same) throw fail();
}

function summarize(args: DraftArguments, market: MarketEntry, result: Estimate): string {
	const kind = market.kind === "perp" ? "perpetual" : "spot";
	const amount =
		args.size !== undefined
			? `${result.size} ${market.base}`
			: `${args.notional} USDC converted at the ${result.conversionPriceBasis} price ${result.conversionPrice}, rounded down to ${result.size} ${market.base}`;
	const price =
		args.type === "limit"
			? `limit ${args.limitPrice}`
			: `market, estimated worst price ${result.worstPrice} at Sairn's default ${DEFAULT_MARKET_ORDER_SLIPPAGE_PERCENT}% slippage (check the actual bound in Sairn)`;
	const extras = [
		args.reduceOnly ? "reduce only" : null,
		args.takeProfitPrice ? `take profit ${args.takeProfitPrice}` : null,
		args.stopLossPrice ? `stop loss ${args.stopLossPrice}` : null,
	].filter((value) => value !== null);
	const tail = extras.length > 0 ? ` (${extras.join(", ")})` : "";
	return `Draft only, not submitted: ${args.side} ${amount} on ${market.id} (${kind}), ${price}${tail}, about ${result.notional} USDC at the ${result.averagePriceBasis} price ${result.averagePrice}. The user must confirm in Sairn.`;
}

const decimalArgument = (description: string) =>
	({ type: "string", pattern: DECIMAL_PATTERN, maxLength: 61, description }) as const;

export const draftOrder: ToolDefinition = {
	name: "draft_order",
	title: "Draft an order",
	description: "Draft one order for review in Sairn. Return confirmUrl to the user. Never submits.",
	inputSchema: objectArguments(
		{
			market: MARKET_ARGUMENT,
			side: { type: "string", enum: ["buy", "sell"] },
			type: { type: "string", enum: ["market", "limit"] },
			size: decimalArgument("Base amount. Provide size or notional, not both."),
			notional: decimalArgument("USDC amount converted to size at the mark (market) or limit price, rounded down."),
			limitPrice: decimalArgument("Required for limit orders; not allowed for market orders."),
			timeInForce: { type: "string", enum: ["gtc", "ioc", "alo"], default: "gtc" },
			reduceOnly: { type: "boolean", default: false },
			takeProfitPrice: decimalArgument("Perp only, not with reduceOnly."),
			stopLossPrice: decimalArgument("Perp only, not with reduceOnly."),
			account: { ...ACCOUNT_ARGUMENT, description: "Optional. Address the user wants to trade with." },
		},
		["market", "side", "type"],
	),
	outputSchema: resultSchema({
		status: S.enumOf(["not_submitted"]),
		draftId: S.string,
		summary: S.string,
		confirmUrl: S.string,
		expiresAt: S.string,
		market: S.string,
		kind: S.enumOf(["perp", "spot"]),
		assetId: S.integer,
		side: S.enumOf(["buy", "sell"]),
		type: S.enumOf(["market", "limit"]),
		timeInForce: S.nullableEnumOf(["gtc", "ioc", "alo"]),
		reduceOnly: S.boolean,
		size: S.nullableDecimal,
		notional: S.nullableDecimal,
		limitPrice: S.nullableDecimal,
		takeProfitPrice: S.nullableDecimal,
		stopLossPrice: S.nullableDecimal,
		estimate: S.object({
			isEstimate: S.boolean,
			pricesAsOf: S.string,
			referenceMark: S.decimal,
			referenceMid: S.nullableDecimal,
			conversionPrice: S.nullableDecimal,
			conversionPriceBasis: S.nullableEnumOf(["mark", "limit"]),
			averagePriceBasis: S.enumOf(["mid", "mark", "limit"]),
			size: S.decimal,
			notionalUsdc: S.decimal,
			averagePrice: S.decimal,
			worstPrice: S.decimal,
			worstPriceBasis: S.string,
			feeUsdc: S.decimal,
			feeBasis: S.string,
		}),
		warnings: S.array(S.string),
	}),
	async run(input, context) {
		const args = input as unknown as DraftArguments;
		checkArgumentShape(args);
		const { directory, ...fresh } = await context.markets.resolveForDraft(args.market, context.scope);
		const { market, draftable, prices } = fresh;
		if (!draftable) throw notAllowed(market);
		const reduceOnly = args.reduceOnly ?? false;
		const check: DraftCheckInput = {
			market,
			side: args.side,
			type: args.type,
			size: args.size,
			notional: args.notional,
			limitPrice: args.limitPrice,
			takeProfit: args.takeProfitPrice,
			stopLoss: args.stopLossPrice,
			reduceOnly,
			reference: { mark: prices.mark, mid: prices.mid },
		};
		const issues = checkOrderDraft(check);
		if (issues.length > 0) throw issuesError(issues, market);
		const result = estimate(args, check, prices);
		const now = context.now();
		const timeInForce = args.type === "limit" ? (args.timeInForce ?? "gtc") : null;
		const draft: OrderDraft = {
			network: context.network,
			...(args.account === undefined ? null : { account: args.account.toLowerCase() as `0x${string}` }),
			market: market.id,
			assetId: market.assetId,
			side: args.side,
			type: args.type,
			...(timeInForce === null ? null : { tif: TIME_IN_FORCE[timeInForce] }),
			reduceOnly,
			...(args.size === undefined ? null : { size: args.size }),
			...(args.notional === undefined ? null : { notional: args.notional }),
			...(args.limitPrice === undefined ? null : { limitPrice: args.limitPrice }),
			...(args.takeProfitPrice === undefined ? null : { takeProfit: args.takeProfitPrice }),
			...(args.stopLossPrice === undefined ? null : { stopLoss: args.stopLossPrice }),
			expiresAt: Math.floor(now / 1000) + ORDER_LINK_TTL_SECONDS,
			id: createDraftId(context.randomBytes),
		};
		let confirmUrl: string;
		try {
			confirmUrl = buildOrderLink(context.appOrigin, draft);
		} catch {
			throw invalidArgument("The draft is too long or has a value a confirmation link cannot carry.");
		}
		verifyLink(confirmUrl, draft, directory, market, now);
		return {
			...commonFields(context.network, args.account?.toLowerCase() ?? null, now),
			status: "not_submitted",
			draftId: draft.id,
			summary: summarize({ ...args, reduceOnly }, market, result),
			confirmUrl,
			expiresAt: new Date(draft.expiresAt * 1000).toISOString(),
			market: market.id,
			kind: market.kind,
			assetId: market.assetId,
			side: args.side,
			type: args.type,
			timeInForce,
			reduceOnly,
			size: args.size ?? null,
			notional: args.notional ?? null,
			limitPrice: args.limitPrice ?? null,
			takeProfitPrice: args.takeProfitPrice ?? null,
			stopLossPrice: args.stopLossPrice ?? null,
			estimate: {
				isEstimate: true,
				pricesAsOf: fresh.pricesAsOf,
				referenceMark: prices.mark,
				referenceMid: prices.mid,
				conversionPrice: result.conversionPrice,
				conversionPriceBasis: result.conversionPriceBasis,
				averagePriceBasis: result.averagePriceBasis,
				size: result.size,
				notionalUsdc: result.notional,
				averagePrice: result.averagePrice,
				worstPrice: result.worstPrice,
				worstPriceBasis: result.worstPriceBasis,
				feeUsdc: result.fee,
				feeBasis: "Base rate only, excluding builder fees and discounts. Maker for ALO, otherwise taker.",
			},
			warnings: warnings(args, fresh, result),
		};
	},
};

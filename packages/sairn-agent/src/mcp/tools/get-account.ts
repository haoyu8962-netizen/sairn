import { readOrderSource } from "@sairn/hl-core/cloid";
import { USDC_TOKEN_INDEX } from "@sairn/hl-core/market-ids";
import Big from "big.js";
import { ACCOUNT_ARGUMENT, objectArguments } from "../arguments.ts";
import { ToolError } from "../errors.ts";
import { type MarketBook, pricesAsOf, spotTokenUsdcPrices } from "../market-data.ts";
import { POSITION_SIZED_NOTE } from "../order-state.ts";
import { commonFields, fitPrefix, type StructuredResult, untrustedFields } from "../result.ts";
import { isCurrentSnapshot } from "../time.ts";
import { type JsonSchema, requireAccount, resultSchema, S, type ToolDefinition } from "../tool.ts";
import {
	ACCOUNT_MODES,
	type AccountMode,
	type ClearinghouseState,
	type FrontendOrder,
	type PerpSnapshot,
	readClearinghouseState,
	readOpenOrders,
	readSpotClearinghouseState,
	readUserAbstraction,
	type SpotBalance,
	type SpotClearinghouseState,
} from "../upstream.ts";

const SECTIONS = ["balances", "positions", "openOrders"] as const;
type Section = (typeof SECTIONS)[number];
/** Open orders take a request of their own, so they are read only when asked for. */
const DEFAULT_SECTIONS: readonly Section[] = ["balances", "positions"];
/** An account state older than this, by the server clock, is not shown: a source of our own can fall behind. */
export const ACCOUNT_MAX_AGE_MS = 60_000;
const MAX_LIST = 100;
/** Unpriced tokens are listed by name up to this many; unpricedCount always has the whole number. */
const MAX_UNPRICED_NAMES = 20;

/**
 * What this tool reads (machine-readable in `scope`): spot balances in full; positions, margin and open orders of the
 * main perp DEX and spot only. Builder-deployed perp DEXs (HIP-3) are not read, so their positions, margin and open
 * orders are not in any list or total.
 */
const SCOPE = {
	spotBalances: "all",
	perpDexs: "main_only",
	openOrders: "main_perp_dex_and_spot",
	otherPerpDexs: "not_read",
} as const;
const OPEN_ORDERS_NOT_READ = "not_read";

/** A section that is null in the answer; the AI must not take it for an empty one. */
function noteOnMissingSections(include: ReadonlySet<Section>): string {
	const missing = SECTIONS.filter((section) => !include.has(section));
	if (missing.length === 0) return "";
	return ` Not listed because they were not asked for: ${missing.join(", ")}; null there does not mean that there are none. Before saying anything about them, call get_account again with include ${JSON.stringify(SECTIONS)}.`;
}

export type EquityBasis = "unified-spot-balances" | "perp-plus-spot" | "unavailable";

/**
 * How the balances add up, following the terminal's account overview (`domain/trade/account-overview.ts`): in a
 * unified or portfolio-margin account the perp margin is part of the spot USDC balance, so equity is the value of
 * the spot balances alone and the perp account value is never added to it; in a separate account (`disabled`)
 * perp and spot balances are distinct and add up. Any other mode is not combined at all.
 */
export function equityBasis(accountMode: AccountMode | null): EquityBasis {
	if (accountMode === "unifiedAccount" || accountMode === "portfolioMargin") return "unified-spot-balances";
	if (accountMode === "disabled") return "perp-plus-spot";
	return "unavailable";
}

function equityNote(basis: EquityBasis, accountMode: AccountMode | null): string {
	return `${NOTES[basis]}${accountMode === "portfolioMargin" ? PORTFOLIO_MARGIN_NOTE : ""} ${SCOPE_NOTE}`;
}

function combineEquity(basis: EquityBasis, perpAccountValue: string, spotValue: string): string | null {
	if (basis === "unified-spot-balances") return spotValue;
	if (basis === "perp-plus-spot") return Big(perpAccountValue).plus(spotValue).toFixed();
	return null;
}

const NOTES: Record<EquityBasis, string> = {
	"unified-spot-balances":
		"Unified account: perp margin is part of the spot USDC balance, so equity is the value of the spot balances only. Do not add perp.accountValue to it. In this mode perp.accountValue and perp.withdrawable are not usable balances; use availableUsdc.shared.",
	"perp-plus-spot": "Separate perp and spot balances: equity is perp.accountValue plus the value of the spot balances.",
	unavailable:
		"Sairn does not combine balances for this account mode. The parts are listed separately; do not add them up.",
};
const PORTFOLIO_MARGIN_NOTE =
	" Portfolio margin can borrow against collateral when an order is placed, so an order may spend more than the available amounts shown, and what can be withdrawn depends on the account's health.";
const SCOPE_NOTE =
	"equityUsdc covers spot balances and the main perp DEX only; positions, margin and open orders on other perp DEXs (HIP-3) are not read and not included.";
const FUNDING_SIGN_NOTE = "A negative fundingSinceOpen was paid by the account, a positive one received.";

/**
 * The part of a balance that is not held, as in the terminal (`docs/order-entry-surface-parity.md`, 现货可用数量). A
 * portfolio-margin order can spend more by borrowing, which PORTFOLIO_MARGIN_NOTE says. The exchange's
 * `tokenToAvailableAfterMaintenance` is the distance to liquidation, not an available balance.
 */
function freeAmount(total: string, hold: string): string {
	const free = Big(total).minus(hold);
	return free.gt(0) ? free.toFixed() : "0";
}

function sourceOf(cloid: string | null): string | null {
	return cloid === null ? null : readOrderSource(cloid);
}

function describeOrder(order: FrontendOrder, book: MarketBook) {
	return {
		market: book.byCoin.get(order.coin)?.id ?? null,
		coin: order.coin,
		side: order.side,
		orderType: order.orderType.value,
		size: order.sz,
		originalSize: order.origSz,
		limitPrice: order.limitPx,
		triggerPrice: order.triggerPx,
		reduceOnly: order.reduceOnly,
		waitingForTrigger: order.waitingForTrigger,
		timeInForce: order.tif?.value ?? null,
		untrustedText: untrustedFields({ orderType: order.orderType.text, timeInForce: order.tif?.text ?? null }),
		orderId: String(order.oid),
		cloid: order.cloid,
		source: sourceOf(order.cloid),
		placedAt: new Date(order.timestamp).toISOString(),
	};
}

function describePositions(state: ClearinghouseState, book: MarketBook, perp: PerpSnapshot) {
	return state.positions.map((position) => {
		const market = book.byCoin.get(position.coin);
		const fresh = market?.kind === "perp" && perp.meta.universe[market.assetId]?.name === position.coin;
		const mark = fresh ? (perp.contexts[market.assetId]?.markPx ?? null) : null;
		const size = Big(position.szi);
		const distance =
			mark !== null && position.liquidationPx !== null && Big(mark).gt(0)
				? Big(mark).minus(position.liquidationPx).abs().div(mark).times(100).round(2, Big.roundHalfUp).toFixed(2)
				: null;
		return {
			market: market?.kind === "perp" ? market.id : null,
			coin: position.coin,
			side: size.lt(0) ? "short" : "long",
			size: size.abs().toFixed(),
			entryPrice: position.entryPx,
			markPrice: mark,
			positionValue: position.positionValue,
			unrealizedPnl: position.unrealizedPnl,
			returnOnEquity: position.returnOnEquity,
			leverage: position.leverage,
			marginMode: position.leverageType,
			marginUsed: position.marginUsed,
			liquidationPrice: position.liquidationPx,
			liquidationDistancePercent: distance,
			// The exchange counts what the account paid; the terminal and get_history show payments as negative.
			fundingSinceOpen: Big(position.cumFundingSinceOpen).times(-1).toFixed(),
		};
	});
}

interface BalanceRow {
	token: string | null;
	coin: string | null;
	untrustedText: string | null;
	total: string;
	hold: string;
	available: string;
	valueUsdc: string | null;
}

function tokenUsdcPrice(token: number | null, prices: Map<number, string>): string | undefined {
	if (token === USDC_TOKEN_INDEX) return "1";
	return token === null ? undefined : prices.get(token);
}

function describeBalances(spot: SpotClearinghouseState, book: MarketBook, prices: Map<number, string>) {
	const rows: BalanceRow[] = [];
	const unpriced: (string | null)[] = [];
	let value = Big(0);
	for (const balance of spot.balances) {
		const total = Big(balance.total);
		if (total.eq(0)) continue;
		const { token, coin, untrusted } = balanceNames(balance, book);
		const price = tokenUsdcPrice(balance.token, prices);
		const rowValue = price === undefined ? null : total.times(price).toFixed();
		if (rowValue === null) unpriced.push(token);
		else value = value.plus(rowValue);
		rows.push({
			token,
			coin,
			untrustedText: untrusted,
			total: balance.total,
			hold: balance.hold,
			available: freeAmount(balance.total, balance.hold),
			valueUsdc: rowValue,
		});
	}
	rows.sort((left, right) => {
		if (left.valueUsdc === null || right.valueUsdc === null) return left.valueUsdc === null ? 1 : -1;
		return Big(right.valueUsdc).cmp(left.valueUsdc);
	});
	return { rows, unpriced, value: value.toFixed() };
}

function unpricedSummary(unpriced: readonly (string | null)[]) {
	const named = unpriced.filter((name) => name !== null);
	return { names: named.slice(0, MAX_UNPRICED_NAMES), count: unpriced.length };
}

/**
 * The names a balance row shows: Sairn's display name of the token and the protocol's coin, only when the coin is the
 * name the spot token list gives that token index (and one Sairn may show); otherwise the row's text goes to
 * untrustedText. Outcome rows (`+N`, `oN`) keep their coin.
 */
function balanceNames(balance: SpotBalance, book: MarketBook) {
	if (balance.token === null) return { token: balance.coin, coin: balance.coin, untrusted: null };
	if (book.tokenProtocolNames.get(balance.token) !== balance.coin) {
		return { token: null, coin: null, untrusted: balance.coin };
	}
	return { token: book.tokenNames.get(balance.token) ?? balance.coin, coin: balance.coin, untrusted: null };
}

function usdcAvailable(spot: SpotClearinghouseState): string {
	const usdc = spot.balances.find((balance) => balance.token === USDC_TOKEN_INDEX);
	return usdc ? freeAmount(usdc.total, usdc.hold) : "0";
}

const positionSchema = S.object({
	market: S.nullableString,
	coin: S.string,
	side: S.enumOf(["long", "short"]),
	size: S.decimal,
	entryPrice: S.decimal,
	markPrice: S.nullableDecimal,
	positionValue: S.decimal,
	unrealizedPnl: S.decimal,
	returnOnEquity: S.decimal,
	leverage: S.integer,
	marginMode: S.string,
	marginUsed: S.decimal,
	liquidationPrice: S.nullableDecimal,
	liquidationDistancePercent: S.nullableDecimal,
	fundingSinceOpen: S.decimal,
});

const balanceSchema = S.object({
	token: S.nullableString,
	coin: S.nullableString,
	untrustedText: S.nullableString,
	total: S.decimal,
	hold: S.decimal,
	available: S.decimal,
	valueUsdc: S.nullableDecimal,
});

export const openOrderSchema: JsonSchema = S.object({
	market: S.nullableString,
	coin: S.string,
	side: S.enumOf(["buy", "sell"]),
	orderType: S.nullableString,
	size: S.decimal,
	originalSize: S.decimal,
	limitPrice: S.decimal,
	triggerPrice: S.nullableDecimal,
	reduceOnly: S.boolean,
	waitingForTrigger: S.boolean,
	timeInForce: S.nullableString,
	untrustedText: S.nullableString,
	orderId: S.string,
	cloid: S.nullableString,
	source: S.nullableEnumOf(["draft", "auto", "strategy"]),
	placedAt: S.string,
});

const nullableList = (items: JsonSchema): JsonSchema => ({ type: ["array", "null"], items });

export const getAccount: ToolDefinition = {
	name: "get_account",
	title: "Read an account",
	description:
		"Read public balances, available USDC, equity and positions for spot and the main perp DEX only (no HIP-3). Request openOrders in include. Null means unread. For partial equityCoverage report a subtotal. Follow summary.note. Never add perp.accountValue to unified equity.",
	inputSchema: objectArguments({
		account: ACCOUNT_ARGUMENT,
		include: {
			type: "array",
			items: { type: "string", enum: SECTIONS },
			uniqueItems: true,
			maxItems: SECTIONS.length,
			description:
				"Sections to list; the others are null, which does not mean that there are none. Default: balances and positions. For open orders ask for all three. The summary is always included.",
		},
	}),
	outputSchema: resultSchema({
		pricesAsOf: S.string,
		accountMode: S.nullableEnumOf(ACCOUNT_MODES),
		untrustedText: S.nullableString,
		scope: S.object({
			spotBalances: S.enumOf([SCOPE.spotBalances]),
			perpDexs: S.enumOf([SCOPE.perpDexs]),
			openOrders: S.enumOf([SCOPE.openOrders, OPEN_ORDERS_NOT_READ]),
			otherPerpDexs: S.enumOf([SCOPE.otherPerpDexs]),
		}),
		summary: S.object({
			equityUsdc: S.nullableDecimal,
			equityCoverage: S.enumOf(["complete_in_scope", "partial", "unavailable"]),
			equityBasis: S.enumOf(["unified-spot-balances", "perp-plus-spot", "unavailable"]),
			availableUsdc: S.object({ shared: S.nullableDecimal, perp: S.nullableDecimal, spot: S.nullableDecimal }),
			unpricedTokens: S.array(S.string),
			unpricedCount: S.integer,
			note: S.string,
		}),
		perp: S.object({
			accountValue: S.decimal,
			totalNotional: S.decimal,
			totalMarginUsed: S.decimal,
			maintenanceMarginUsed: S.decimal,
			withdrawable: S.decimal,
			includedInSpotBalances: S.boolean,
		}),
		balances: nullableList(balanceSchema),
		positions: nullableList(positionSchema),
		openOrders: nullableList(openOrderSchema),
		omitted: S.object({ balances: S.integer, positions: S.integer, openOrders: S.integer }),
		unreadableOpenOrders: S.integer,
		note: S.string,
	}),
	async run(args, context) {
		const account = requireAccount(args);
		const include = new Set<Section>((args.include as Section[] | undefined) ?? DEFAULT_SECTIONS);
		const scope = context.scope;
		const [mode, perpState, spotState, orders, book, perp, spot] = await Promise.all([
			context.info.post({ type: "userAbstraction", user: account }, scope).then(readUserAbstraction),
			context.info.post({ type: "clearinghouseState", user: account }, scope).then(readClearinghouseState),
			context.info.post({ type: "spotClearinghouseState", user: account }, scope).then(readSpotClearinghouseState),
			include.has("openOrders")
				? context.info.post({ type: "frontendOpenOrders", user: account }, scope).then(readOpenOrders)
				: Promise.resolve(null),
			context.markets.book(scope),
			context.markets.perpSnapshot(scope),
			context.markets.spotSnapshot(scope),
		]);
		if (!isCurrentSnapshot(perpState.time, context.now(), ACCOUNT_MAX_AGE_MS)) {
			throw new ToolError(
				"STALE_DATA",
				"The account state Sairn received is older than a minute or more than 5 seconds ahead of the server clock.",
				"Call get_account again shortly. If this persists, check the server clock. Do not use older account data to decide.",
			);
		}
		const basis = equityBasis(mode.value);
		const orderList = orders?.records ?? null;
		const unreadableOpenOrders = orders?.skipped.length ?? 0;
		const balances = describeBalances(spotState, book, spotTokenUsdcPrices(spot));
		const sharedUsdc = basis === "unified-spot-balances";
		const equityUsdc = combineEquity(basis, perpState.accountValue, balances.value);
		const note = equityNote(basis, mode.value);
		const unpriced = unpricedSummary(balances.unpriced);
		const positions = describePositions(perpState, book, perp).slice(0, MAX_LIST);
		const balanceRows = balances.rows.slice(0, MAX_LIST);
		const openOrders = (orderList ?? []).map((order) => describeOrder(order, book)).slice(0, MAX_LIST);
		const totals = {
			balances: balances.rows.length,
			positions: perpState.positions.length,
			openOrders: orderList?.length ?? 0,
		};
		const render = (kept: { balances: number; positions: number; openOrders: number }): StructuredResult => ({
			...commonFields(context.network, account, context.now()),
			pricesAsOf: pricesAsOf(perp, spot),
			accountMode: mode.value,
			untrustedText: untrustedFields({ accountMode: mode.text }),
			scope: include.has("openOrders") ? SCOPE : { ...SCOPE, openOrders: OPEN_ORDERS_NOT_READ },
			summary: {
				equityUsdc,
				equityBasis: basis,
				equityCoverage: equityUsdc === null ? "unavailable" : unpriced.count > 0 ? "partial" : "complete_in_scope",
				availableUsdc: {
					shared: sharedUsdc ? usdcAvailable(spotState) : null,
					perp: basis === "perp-plus-spot" ? perpState.withdrawable : null,
					spot: basis === "perp-plus-spot" ? usdcAvailable(spotState) : null,
				},
				unpricedTokens: unpriced.names,
				unpricedCount: unpriced.count,
				note:
					equityUsdc !== null && unpriced.count > 0
						? `${note} Tokens without a USDC price (unpricedTokens, unpricedCount) are left out of equity. Report only a priced subtotal. Even a zero subtotal does not mean the account is empty.`
						: note,
			},
			perp: {
				accountValue: perpState.accountValue,
				totalNotional: perpState.totalNtlPos,
				totalMarginUsed: perpState.totalMarginUsed,
				maintenanceMarginUsed: perpState.crossMaintenanceMarginUsed,
				withdrawable: perpState.withdrawable,
				includedInSpotBalances: sharedUsdc,
			},
			balances: include.has("balances") ? balanceRows.slice(0, kept.balances) : null,
			positions: include.has("positions") ? positions.slice(0, kept.positions) : null,
			openOrders: include.has("openOrders") ? openOrders.slice(0, kept.openOrders) : null,
			omitted: {
				balances: include.has("balances") ? totals.balances - kept.balances : 0,
				positions: include.has("positions") ? totals.positions - kept.positions : 0,
				openOrders: include.has("openOrders") ? totals.openOrders - kept.openOrders : 0,
			},
			unreadableOpenOrders,
			note: `Positions and open orders are from the main perp DEX and spot only (see scope). A non-zero omitted count means the list was cut to fit; ask the user to see the rest in Sairn.${noteOnMissingSections(include)}${
				unreadableOpenOrders > 0
					? " unreadableOpenOrders counts open orders Sairn could not read; they are not in openOrders."
					: ""
			} ${FUNDING_SIGN_NOTE} ${POSITION_SIZED_NOTE} A null accountMode, orderType or timeInForce means the exchange sent a value Sairn does not know; its text is in untrustedText.`,
		});
		const kept = { balances: balanceRows.length, positions: positions.length, openOrders: openOrders.length };
		for (const section of ["openOrders", "balances", "positions"] as const) {
			const fitted = fitPrefix(Array.from({ length: kept[section] }), (items) =>
				render({ ...kept, [section]: items.length }),
			);
			kept[section] = fitted.kept;
			if (fitted.kept > 0) break;
		}
		return render(kept);
	},
};

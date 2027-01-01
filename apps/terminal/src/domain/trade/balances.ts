import type { SpotMarket, UnifiedMarket } from "@sairn/hl-react";
import Big from "big.js";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { isSupportedAccountAbstraction } from "@/domain/trade/account-abstraction";
import type { AssetAvailabilityStatus } from "@/domain/trade/order/availability";
import type {
	AccountAbstraction,
	AccountBalances,
	MarginSummary,
	PerpPosition,
	SpotBalance,
} from "@/hooks/trade/use-account-balances";
import type { UnifiedMarketInfo } from "@/lib/hyperliquid/hooks/useMarketsInfo";
import { toBig, toSafeBig } from "@/lib/trade/numbers";
import type { Side } from "@/lib/trade/types";

export type { AccountAbstraction };

const PORTFOLIO_MARGIN_REPAY_FACTOR = "1.02";

export function getMarketQuoteToken(market: UnifiedMarket | undefined): string {
	if (!market) return DEFAULT_QUOTE_TOKEN;

	if (market.kind === "spot") {
		return market.tokensInfo?.[1]?.name ?? DEFAULT_QUOTE_TOKEN;
	}

	if (market.kind === "builderPerp") {
		return market.quoteToken?.name ?? DEFAULT_QUOTE_TOKEN;
	}

	return DEFAULT_QUOTE_TOKEN;
}

export interface SpotBalanceData {
	baseAvailable: number;
	quoteAvailable: number;
	baseName: string;
	quoteName: string;
}

export interface BalanceRow {
	asset: string;
	type: "perp" | "spot";
	/** The DEX whose own account the row is, `""` for the main one. Set only in Manual mode, where each DEX has one. */
	dex?: string;
	available: string;
	transferable: string;
	tradeAvailable?: string | null;
	inOrder: string;
	total: string;
	/** `null` while the row has no price and the price stream or the spot catalog is not ready. */
	usdValue: string | null;
	entryNtl: string;
}

export interface PerpSummary {
	accountValue?: string | number | null;
	totalMarginUsed?: string | number | null;
	totalNtlPos?: string | number | null;
}

export interface PerpBalanceRowOptions {
	marginSummary?: MarginSummary | null;
	quoteToken?: string;
	tokenUsdPrices?: TokenUsdPrices;
	tokenUsdPricesReady?: boolean;
	tradeAvailable?: string | null;
}

export function getSpotBalance(balances: SpotBalance[] | null | undefined, coin: string): SpotBalance | null {
	if (!balances?.length) return null;
	return balances.find((balance) => balance.coin === coin) ?? null;
}

/** Prices keyed by coin: market mids, and the USD token prices `addSpotMarketPriceAliases` derives from them. */
export type TokenUsdPrices = Record<string, string> | null | undefined;

/** An outcome's balance is the token `+N`; its price is that of the outcome market `#N`, whose mid the official terminal reads. */
const OUTCOME_TOKEN_PREFIX = "+";

export function addSpotMarketPriceAliases(
	tokenUsdPrices: TokenUsdPrices,
	spotMarkets: readonly SpotMarket[],
): TokenUsdPrices {
	if (!tokenUsdPrices) return tokenUsdPrices;

	const result: Record<string, string> = Object.create(null);
	const resolvedTokenPrices = new Map<string, { price: Big; hops: number }>([
		[DEFAULT_QUOTE_TOKEN, { price: Big(1), hops: 0 }],
	]);
	const pairs: Array<{ base: string; quote: string; mid: Big }> = [];

	// Only the spot catalog can identify which market mids price spot balances.
	for (const market of spotMarkets) {
		const baseToken = market.tokensInfo[0];
		const quoteToken = market.tokensInfo[1];
		const mid = toBig(tokenUsdPrices[market.name]);
		if (!baseToken || !quoteToken || !mid?.gt(0)) continue;
		pairs.push({ base: baseToken.name, quote: quoteToken.name, mid });
	}

	for (let pass = 0; pass < pairs.length; pass++) {
		let changed = false;
		for (const pair of pairs) {
			const quotePrice = resolvedTokenPrices.get(pair.quote);
			if (!quotePrice) continue;

			const hops = quotePrice.hops + 1;
			const current = resolvedTokenPrices.get(pair.base);
			if (current && current.hops <= hops) continue;

			const price = pair.mid.times(quotePrice.price);
			resolvedTokenPrices.set(pair.base, { price, hops });
			result[pair.base] = price.toString();
			changed = true;
		}
		if (!changed) break;
	}

	for (const [coin, mid] of Object.entries(tokenUsdPrices)) {
		if (!/^#\d+$/.test(coin)) continue;
		const outcomeToken = `${OUTCOME_TOKEN_PREFIX}${coin.slice(1)}`;
		if (!(outcomeToken in result)) result[outcomeToken] = mid;
	}

	return result;
}

/**
 * The USD value of a spot balance row at the current price. A token without a price is worth zero, as
 * in the official balances table: its entry notional is what it cost, not what it is worth now. That
 * holds only while the price stream and the spot catalog are current; before that, the value is unknown (`null`).
 */
function getSpotUsdValue(
	balance: Pick<SpotBalance, "coin" | "total">,
	tokenUsdPrices?: TokenUsdPrices,
	tokenUsdPricesReady = true,
): string | null {
	if (balance.coin === DEFAULT_QUOTE_TOKEN) return balance.total ?? "0";

	const price = toBig(tokenUsdPrices?.[balance.coin]);
	if (price?.gt(0)) {
		return toSafeBig(balance.total).times(price).toString();
	}

	return tokenUsdPricesReady ? "0" : null;
}

function getTokenUsdPrice(token: string | null | undefined, tokenUsdPrices?: TokenUsdPrices): Big | null {
	if (token === DEFAULT_QUOTE_TOKEN) return Big(1);
	const price = token ? toBig(tokenUsdPrices?.[token]) : null;
	return price?.gt(0) ? price : null;
}

/** Converts a collateral-denominated amount to USD without inventing a price. */
export function getTokenAmountUsdValue(
	value: string | number | null | undefined,
	token: string | null | undefined,
	tokenUsdPrices?: TokenUsdPrices,
): string | null {
	const amount = toBig(value);
	if (!amount) return null;
	if (amount.eq(0)) return "0";
	const price = getTokenUsdPrice(token, tokenUsdPrices);
	return price ? amount.times(price).toString() : null;
}

/**
 * The USD value of the spot balances, as the official terminal's portfolio value (`Ig`) sums it: a
 * token that has no price in a complete price snapshot (no market route to USDC) counts as 0 rather
 * than making the whole value unavailable, and never at its entry notional. Without a price snapshot,
 * or for an invalid balance, the value is unavailable; callers pass prices only once the snapshot is
 * current, so a loading or failed price stream still leaves it unavailable.
 */
export function getSpotAccountValueUsdValue(
	spotBalances: SpotBalance[] | null | undefined,
	tokenUsdPrices?: TokenUsdPrices,
): string | null {
	let totalUsd = Big(0);
	for (const balance of spotBalances ?? []) {
		const total = toBig(balance.total);
		if (!total) return null;
		if (total.eq(0)) continue;
		if (balance.coin !== DEFAULT_QUOTE_TOKEN && !tokenUsdPrices) return null;
		const price = getTokenUsdPrice(balance.coin, tokenUsdPrices);
		if (price) totalUsd = totalUsd.plus(total.times(price));
	}
	return totalUsd.toString();
}

interface AccountFundsSnapshot {
	perpStateStatus: AssetAvailabilityStatus;
	spotStateStatus: AssetAvailabilityStatus;
	clearinghouseStates: readonly (readonly [string, { marginSummary: Pick<MarginSummary, "accountValue"> }])[];
	spotBalances: SpotBalance[] | null | undefined;
}

/**
 * Whether current, successful all-DEX and spot snapshots show perp equity on any DEX or any spot
 * balance: a funded account, even when none of it is free to trade. The official terminal asks for a
 * deposit only when an account holds nothing; a missing, stale or failed snapshot is never "funded".
 */
export function hasAccountFunds(snapshot: AccountFundsSnapshot): boolean {
	if (snapshot.perpStateStatus !== "success" || snapshot.spotStateStatus !== "success") return false;
	if (snapshot.clearinghouseStates.some(([, state]) => toSafeBig(state.marginSummary.accountValue).gt(0))) return true;
	return (snapshot.spotBalances ?? []).some((balance) => toSafeBig(balance.total).gt(0));
}

export function isQuoteBalanceSharedWithPerps(accountAbstraction: AccountAbstraction | null | undefined): boolean {
	return accountAbstraction === "unifiedAccount" || accountAbstraction === "portfolioMargin";
}

export type BalanceAccountMode = "unified" | "portfolioMargin" | "separate" | "unavailable";

export interface AccountBalanceSummary {
	mode: BalanceAccountMode;
	isAvailable: boolean;
	usesSpotStateForPerps: boolean;
	accountEquity: number;
	balance: number;
	available: number;
	withdrawable: number;
	spotUsdcWithdrawable: number;
	spotUsdcTotal: number;
	spotUsdcAvailable: number;
	spotUsdcHold: number;
	spotAccountValue: number;
	perpAccountValue: number;
	perpWithdrawable: number;
	perpMarginUsed: number;
	perpTotalRawUsd: number;
	hasSpotFundsWhenPerpWithdrawableZero: boolean;
}

export interface PerpRiskSummary {
	totalNtlPos: number;
	totalMarginUsed: number;
	crossMaintenanceMarginUsed: number;
	unrealizedPnl: number;
}

export interface PerpRiskSummaryValue {
	totalNtlPos: string;
	totalMarginUsed: string;
	crossMaintenanceMarginUsed: string;
	unrealizedPnl: string;
}

interface PerpRiskState {
	marginSummary?: MarginSummary | null;
	crossMaintenanceMarginUsed?: string | number | null;
	assetPositions?: PerpPosition[] | null;
}

export interface PerpRiskUsdState extends PerpRiskState {
	collateralToken: string | null | undefined;
}

export function accountOverviewNeedsTokenUsdPrices({
	accountValues = [],
	spotBalances = [],
	perpRiskStates = [],
}: {
	accountValues?: readonly { token: string | null | undefined; value: string | number | null | undefined }[];
	spotBalances?: readonly SpotBalance[];
	perpRiskStates?: readonly PerpRiskUsdState[];
}): boolean {
	for (const { token, value } of accountValues) {
		if (token && token !== DEFAULT_QUOTE_TOKEN && toBig(value)?.eq(0) === false) return true;
	}

	for (const balance of spotBalances) {
		if (balance.coin !== DEFAULT_QUOTE_TOKEN && toBig(balance.total)?.eq(0) === false) return true;
	}

	for (const state of perpRiskStates) {
		if (!state.collateralToken || state.collateralToken === DEFAULT_QUOTE_TOKEN) continue;
		if (
			[
				state.marginSummary?.totalNtlPos,
				state.marginSummary?.totalMarginUsed,
				state.crossMaintenanceMarginUsed,
				...(state.assetPositions ?? []).map((position) => position.position.unrealizedPnl),
			].some((value) => toBig(value)?.eq(0) === false)
		)
			return true;
	}

	return false;
}

interface PerpDexRiskState extends PerpRiskState {
	dex: string;
}

interface PerpDexCollateralToken {
	dex: string;
	token: number;
}

function getBalanceMode(accountAbstraction: AccountAbstraction | null | undefined): BalanceAccountMode {
	if (accountAbstraction === "unifiedAccount") return "unified";
	if (accountAbstraction === "portfolioMargin") return "portfolioMargin";
	if (accountAbstraction === "disabled") return "separate";
	return "unavailable";
}

export function getPerpRiskSummaryValue(states: PerpRiskState[]): PerpRiskSummaryValue {
	let totalNtlPos = Big(0);
	let totalMarginUsed = Big(0);
	let crossMaintenanceMarginUsed = Big(0);
	let unrealizedPnl = Big(0);

	for (const state of states) {
		totalNtlPos = totalNtlPos.plus(toSafeBig(state.marginSummary?.totalNtlPos));
		totalMarginUsed = totalMarginUsed.plus(toSafeBig(state.marginSummary?.totalMarginUsed));
		crossMaintenanceMarginUsed = crossMaintenanceMarginUsed.plus(toSafeBig(state.crossMaintenanceMarginUsed));
		for (const pos of state.assetPositions ?? []) {
			unrealizedPnl = unrealizedPnl.plus(toSafeBig(pos.position.unrealizedPnl));
		}
	}

	return {
		totalNtlPos: totalNtlPos.toString(),
		totalMarginUsed: totalMarginUsed.toString(),
		crossMaintenanceMarginUsed: crossMaintenanceMarginUsed.toString(),
		unrealizedPnl: unrealizedPnl.toString(),
	};
}

/** Aggregates perp risk after converting each DEX from its collateral token into USD. */
export function getPerpRiskSummaryUsdValue(
	states: readonly PerpRiskUsdState[],
	tokenUsdPrices?: TokenUsdPrices,
): PerpRiskSummaryValue | null {
	let totalNtlPos = Big(0);
	let totalMarginUsed = Big(0);
	let crossMaintenanceMarginUsed = Big(0);
	let unrealizedPnl = Big(0);

	for (const state of states) {
		const stateTotalNtlPos = toBig(state.marginSummary?.totalNtlPos);
		const stateTotalMarginUsed = toBig(state.marginSummary?.totalMarginUsed);
		const stateCrossMaintenance = toBig(state.crossMaintenanceMarginUsed);
		if (!stateTotalNtlPos || !stateTotalMarginUsed || !stateCrossMaintenance) return null;

		let stateUnrealizedPnl = Big(0);
		for (const position of state.assetPositions ?? []) {
			const positionPnl = toBig(position.position.unrealizedPnl);
			if (!positionPnl) return null;
			stateUnrealizedPnl = stateUnrealizedPnl.plus(positionPnl);
		}

		const hasValue =
			!stateTotalNtlPos.eq(0) ||
			!stateTotalMarginUsed.eq(0) ||
			!stateCrossMaintenance.eq(0) ||
			!stateUnrealizedPnl.eq(0);
		if (!hasValue) continue;

		const price = getTokenUsdPrice(state.collateralToken, tokenUsdPrices);
		if (!price) return null;
		totalNtlPos = totalNtlPos.plus(stateTotalNtlPos.times(price));
		totalMarginUsed = totalMarginUsed.plus(stateTotalMarginUsed.times(price));
		crossMaintenanceMarginUsed = crossMaintenanceMarginUsed.plus(stateCrossMaintenance.times(price));
		unrealizedPnl = unrealizedPnl.plus(stateUnrealizedPnl.times(price));
	}

	return {
		totalNtlPos: totalNtlPos.toString(),
		totalMarginUsed: totalMarginUsed.toString(),
		crossMaintenanceMarginUsed: crossMaintenanceMarginUsed.toString(),
		unrealizedPnl: unrealizedPnl.toString(),
	};
}

export function getPerpRiskSummary(states: PerpRiskState[]): PerpRiskSummary {
	const summary = getPerpRiskSummaryValue(states);
	return {
		totalNtlPos: Number(summary.totalNtlPos),
		totalMarginUsed: Number(summary.totalMarginUsed),
		crossMaintenanceMarginUsed: Number(summary.crossMaintenanceMarginUsed),
		unrealizedPnl: Number(summary.unrealizedPnl),
	};
}

export function getUnifiedAccountMarginRatioValue({
	states,
	collaterals,
	spotBalances,
}: {
	states: readonly PerpDexRiskState[];
	collaterals: readonly PerpDexCollateralToken[];
	spotBalances: SpotBalance[] | null | undefined;
}): string | null {
	const collateralTokenByDex = new Map(collaterals.map(({ dex, token }) => [dex, token]));
	const crossMaintenanceByToken = new Map<number, Big>();
	const isolatedMarginByToken = new Map<number, Big>();

	for (const state of states) {
		const token = collateralTokenByDex.get(state.dex);
		const crossMaintenance = toBig(state.crossMaintenanceMarginUsed);
		if (!crossMaintenance || crossMaintenance.lt(0)) return null;
		if (token === undefined) {
			if (!crossMaintenance.eq(0) || (state.assetPositions?.length ?? 0) > 0) return null;
			continue;
		}

		crossMaintenanceByToken.set(token, (crossMaintenanceByToken.get(token) ?? Big(0)).plus(crossMaintenance));
		for (const position of state.assetPositions ?? []) {
			if (position.position.leverage.type !== "isolated") continue;
			const marginUsed = toBig(position.position.marginUsed);
			if (!marginUsed || marginUsed.lt(0)) return null;
			isolatedMarginByToken.set(token, (isolatedMarginByToken.get(token) ?? Big(0)).plus(marginUsed));
		}
	}

	const spotTotalByToken = new Map<number, Big>();
	for (const balance of spotBalances ?? []) {
		if (!("token" in balance) || typeof balance.token !== "number") continue;
		const total = toBig(balance.total);
		if (!total) return null;
		spotTotalByToken.set(balance.token, total);
	}

	let maxRatio = Big(0);
	for (const [token, crossMaintenance] of crossMaintenanceByToken) {
		if (crossMaintenance.eq(0)) continue;
		const spotTotal = spotTotalByToken.get(token);
		if (!spotTotal) return null;
		const available = spotTotal.minus(isolatedMarginByToken.get(token) ?? Big(0));
		if (available.lte(0)) return null;
		const ratio = crossMaintenance.div(available);
		if (ratio.gt(maxRatio)) maxRatio = ratio;
	}

	return maxRatio.toString();
}

export function getSpotAccountValueValue(
	spotBalances: SpotBalance[] | null | undefined,
	tokenUsdPrices?: TokenUsdPrices,
): string {
	return (spotBalances ?? [])
		.reduce((sum, balance) => sum.plus(toSafeBig(getSpotUsdValue(balance, tokenUsdPrices))), Big(0))
		.toString();
}

export function getSpotAccountValue(
	spotBalances: SpotBalance[] | null | undefined,
	tokenUsdPrices?: TokenUsdPrices,
): number {
	return Number(getSpotAccountValueValue(spotBalances, tokenUsdPrices));
}

export function getAccountEquityValue({
	accountAbstraction,
	marginSummary,
	perpSummary,
	spotBalances,
	tokenUsdPrices,
}: {
	accountAbstraction: AccountAbstraction | null | undefined;
	marginSummary: MarginSummary | null | undefined;
	perpSummary: PerpSummary | null | undefined;
	spotBalances: SpotBalance[] | null | undefined;
	tokenUsdPrices?: TokenUsdPrices;
}): string {
	if (!isSupportedAccountAbstraction(accountAbstraction)) return "0";
	if (isQuoteBalanceSharedWithPerps(accountAbstraction)) {
		return getSpotAccountValueValue(spotBalances, tokenUsdPrices);
	}

	return toSafeBig(marginSummary?.accountValue ?? perpSummary?.accountValue).toString();
}

export function getAccountBalanceSummary({
	accountAbstraction,
	marginSummary,
	perpSummary,
	withdrawable,
	spotBalances,
	tokenUsdPrices,
	allowSpotStateForPerps,
}: {
	accountAbstraction: AccountAbstraction | null | undefined;
	marginSummary: MarginSummary | null | undefined;
	perpSummary: PerpSummary | null | undefined;
	withdrawable: string | number | null | undefined;
	spotBalances: SpotBalance[] | null | undefined;
	tokenUsdPrices?: TokenUsdPrices;
	allowSpotStateForPerps?: boolean;
}): AccountBalanceSummary {
	const mode = getBalanceMode(accountAbstraction);
	const usesSpotStateForPerps = (allowSpotStateForPerps ?? true) && isQuoteBalanceSharedWithPerps(accountAbstraction);
	const usdcBalance = getSpotBalance(spotBalances, DEFAULT_QUOTE_TOKEN);
	const spotUsdcTotal = toSafeBig(usdcBalance?.total).toNumber();
	const spotUsdcHold = toSafeBig(usdcBalance?.hold).toNumber();
	// The L1 locks margin and resting orders through `hold`, so total - hold is what an order or a swap can spend, as in
	// the official app; withdrawals use the same value here. `tokenToAvailableAfterMaintenance` is the distance to
	// liquidation, not an available balance.
	const spotUsdcAvailable = getSpotTransferable(usdcBalance);
	const spotAccountValue = getSpotAccountValue(spotBalances, tokenUsdPrices);

	const perpAccountValue = toSafeBig(marginSummary?.accountValue ?? perpSummary?.accountValue).toNumber();
	const perpWithdrawable = toSafeBig(withdrawable).toNumber();
	const perpMarginUsed = toSafeBig(marginSummary?.totalMarginUsed ?? perpSummary?.totalMarginUsed).toNumber();
	const perpTotalRawUsd = toSafeBig(marginSummary?.totalRawUsd).toNumber();
	if (mode === "unavailable") {
		return {
			mode,
			isAvailable: false,
			usesSpotStateForPerps: false,
			accountEquity: 0,
			balance: 0,
			available: 0,
			withdrawable: 0,
			spotUsdcWithdrawable: 0,
			spotUsdcTotal: 0,
			spotUsdcAvailable: 0,
			spotUsdcHold: 0,
			spotAccountValue: 0,
			perpAccountValue: 0,
			perpWithdrawable: 0,
			perpMarginUsed: 0,
			perpTotalRawUsd: 0,
			hasSpotFundsWhenPerpWithdrawableZero: false,
		};
	}

	return {
		mode,
		isAvailable: true,
		usesSpotStateForPerps,
		accountEquity: usesSpotStateForPerps ? spotAccountValue : perpAccountValue,
		balance: usesSpotStateForPerps ? spotAccountValue : perpTotalRawUsd,
		available: usesSpotStateForPerps ? spotUsdcAvailable : perpWithdrawable,
		withdrawable: usesSpotStateForPerps ? spotUsdcAvailable : perpWithdrawable,
		spotUsdcWithdrawable: spotUsdcAvailable,
		spotUsdcTotal,
		spotUsdcAvailable,
		spotUsdcHold,
		spotAccountValue,
		perpAccountValue,
		perpWithdrawable,
		perpMarginUsed,
		perpTotalRawUsd,
		hasSpotFundsWhenPerpWithdrawableZero: perpWithdrawable <= 0 && spotUsdcAvailable > 0,
	};
}

export function getPerpAvailable(
	accountValue: string | number | null | undefined,
	marginUsed: string | number | null | undefined,
): number {
	const av = toSafeBig(accountValue);
	const mu = toSafeBig(marginUsed);
	return Math.max(0, av.minus(mu).toNumber());
}

export function getAvailableFromTotals(
	total: string | number | null | undefined,
	hold: string | number | null | undefined,
): number {
	return toSafeBig(getAvailableFromTotalsValue(total, hold)).toNumber();
}

export function getAvailableFromTotalsValue(
	total: string | number | null | undefined,
	hold: string | number | null | undefined,
): string {
	const available = toSafeBig(total).minus(toSafeBig(hold));
	return available.gt(0) ? available.toString() : "0";
}

/**
 * Spot balance free for an order, swap or transfer: total minus hold, in every account mode. The official transfer
 * forms subtract only `spotHold` when it is present, so this is never more than theirs.
 */
export function getSpotTransferableValue(balance: SpotBalance | null | undefined): string {
	return getAvailableFromTotalsValue(balance?.total, balance?.hold);
}

export function getSpotTransferable(balance: SpotBalance | null | undefined): number {
	return toSafeBig(getSpotTransferableValue(balance)).toNumber();
}

/**
 * Base tokens a spot sell can use. Under portfolio margin a sell also repays the quote debt it was collateral for, so
 * the official form allows up to the debt's worth of supplied tokens, with a 2% margin, when that is more. `price` is
 * the live mark price: without one the debt cannot be sized, so only the free balance counts.
 */
export function getSpotSellAvailableValue({
	accountAbstraction,
	baseBalance,
	quoteBalance,
	price,
}: {
	accountAbstraction: AccountAbstraction | null | undefined;
	baseBalance: SpotBalance | null | undefined;
	quoteBalance: SpotBalance | null | undefined;
	price: string | number | null | undefined;
}): string {
	const transferable = getSpotTransferableValue(baseBalance);
	const basePrice = toBig(price);
	if (accountAbstraction !== "portfolioMargin" || !basePrice?.gt(0)) return transferable;
	const supplied = baseBalance && "supplied" in baseBalance ? toSafeBig(baseBalance.supplied) : Big(0);
	const borrowed = quoteBalance && "borrowed" in quoteBalance ? toSafeBig(quoteBalance.borrowed) : Big(0);
	const debtSize = borrowed.times(PORTFOLIO_MARGIN_REPAY_FACTOR).div(basePrice);
	const repayable = debtSize.lt(supplied) ? debtSize : supplied;
	return repayable.gt(transferable) ? repayable.toString() : transferable;
}

interface SpotBalanceValues {
	baseAvailable: string;
	quoteAvailable: string;
	baseName: string;
	quoteName: string;
}

/** The same balances as `getSpotBalanceData` with every digit kept, for display. */
export function getSpotBalanceValues(
	spotBalances: SpotBalance[] | null | undefined,
	market: UnifiedMarketInfo | undefined,
	accountAbstraction?: AccountAbstraction | null,
	markPx?: number,
): SpotBalanceValues {
	const quoteName = getMarketQuoteToken(market);

	if (!market) {
		return { baseAvailable: "0", quoteAvailable: "0", baseName: "", quoteName };
	}

	if (market.kind === "spot") {
		const baseName = market.tokensInfo?.[0]?.name ?? "";
		const baseBalance = getSpotBalance(spotBalances, baseName);
		const quoteBalance = getSpotBalance(spotBalances, quoteName);

		return {
			baseAvailable: getSpotSellAvailableValue({
				accountAbstraction,
				baseBalance,
				quoteBalance,
				price: market.markPriceStatus === "success" ? markPx : undefined,
			}),
			quoteAvailable: getSpotTransferableValue(quoteBalance),
			baseName,
			quoteName,
		};
	}

	if (market.kind === "perp" || market.kind === "builderPerp") {
		const quoteBalance = getSpotBalance(spotBalances, quoteName);
		return {
			baseAvailable: "0",
			quoteAvailable: getSpotTransferableValue(quoteBalance),
			baseName: "",
			quoteName,
		};
	}

	return { baseAvailable: "0", quoteAvailable: "0", baseName: "", quoteName };
}

export function getSpotBalanceData(
	spotBalances: SpotBalance[] | null | undefined,
	market: UnifiedMarketInfo | undefined,
	accountAbstraction?: AccountAbstraction | null,
	markPx?: number,
): SpotBalanceData {
	const values = getSpotBalanceValues(spotBalances, market, accountAbstraction, markPx);
	return {
		...values,
		baseAvailable: toSafeBig(values.baseAvailable).toNumber(),
		quoteAvailable: toSafeBig(values.quoteAvailable).toNumber(),
	};
}

export function getAvailableBalanceToken(market: UnifiedMarketInfo | undefined, side: Side): string {
	if (market?.kind === "spot") {
		const token = side === "sell" ? market.tokensInfo?.[0] : market.tokensInfo?.[1];
		return token?.displayName ?? token?.name ?? "";
	}
	if (market?.kind === "builderPerp") {
		return market.quoteToken?.displayName ?? market.quoteToken?.name ?? DEFAULT_QUOTE_TOKEN;
	}
	return DEFAULT_QUOTE_TOKEN;
}

export function getPerpBalanceRows(
	perpSummary: PerpSummary | null | undefined,
	spotBalances: SpotBalance[] | null | undefined,
	accountAbstraction: AccountAbstraction | null,
	withdrawable?: string | number | null,
	options?: PerpBalanceRowOptions,
): BalanceRow[] {
	if (!isSupportedAccountAbstraction(accountAbstraction)) return [];
	const quoteToken = options?.quoteToken ?? DEFAULT_QUOTE_TOKEN;
	const tradeAvailable = options?.tradeAvailable;
	const hasTradeCapacity = toBig(tradeAvailable)?.gt(0) ?? false;
	if (isQuoteBalanceSharedWithPerps(accountAbstraction)) {
		const quoteBalance = getSpotBalance(spotBalances, quoteToken);
		const quoteTotal = toBig(quoteBalance?.total);
		if ((quoteBalance && quoteTotal?.gt(0)) || hasTradeCapacity) {
			return [
				{
					asset: quoteToken,
					type: "perp",
					available: getSpotTransferableValue(quoteBalance),
					transferable: getSpotTransferableValue(quoteBalance),
					tradeAvailable,
					inOrder: quoteBalance?.hold ?? "0",
					total: quoteBalance?.total ?? "0",
					usdValue: quoteBalance
						? getSpotUsdValue(quoteBalance, options?.tokenUsdPrices, options?.tokenUsdPricesReady)
						: "0",
					entryNtl: quoteBalance?.entryNtl ?? "0",
				},
			];
		}
		return [];
	}

	const total =
		options?.marginSummary?.accountValue ?? perpSummary?.accountValue ?? options?.marginSummary?.totalRawUsd ?? "0";
	const totalValue = toBig(total);
	if ((!totalValue || totalValue.eq(0)) && !hasTradeCapacity) return [];
	const perpAccountValue = toSafeBig(perpSummary?.accountValue);

	// The API's withdrawable already accounts for margin held by open orders, which
	// totalMarginUsed (position margin only) does not. Transfers are additionally floored
	// at 10% of open notional (transfer_margin_required = max(initial_margin, 0.1 * ntl),
	// see trading/margining), so subtract that floor too or the remainder shows up as a
	// phantom order hold for >10x-leverage positions.
	const availableValue =
		withdrawable == null
			? Big(getPerpAvailable(perpSummary?.accountValue, perpSummary?.totalMarginUsed))
			: toSafeBig(withdrawable);
	const available = availableValue.gt(0) ? availableValue.toString() : "0";
	const positionMargin = toSafeBig(perpSummary?.totalMarginUsed);
	const transferFloor = toSafeBig(perpSummary?.totalNtlPos).abs().times("0.1");
	const transferMarginRequired = transferFloor.gt(positionMargin) ? transferFloor : positionMargin;
	const orderHold = perpAccountValue.minus(transferMarginRequired).minus(availableValue);
	const inOrder = withdrawable == null || orderHold.lt(0) ? "0" : orderHold.toString();

	return [
		{
			asset: quoteToken,
			type: "perp",
			available,
			transferable: available,
			tradeAvailable,
			inOrder,
			total: total.toString(),
			usdValue: getSpotUsdValue(
				{ coin: quoteToken, total: total.toString() },
				options?.tokenUsdPrices,
				options?.tokenUsdPricesReady,
			),
			entryNtl: total.toString(),
		},
	];
}

export interface PerpDexAccount {
	dex: string;
	marginSummary: MarginSummary | null;
	perpSummary: PerpSummary | null;
	withdrawable: string;
}

/** Every DEX account of a snapshot; `balances` supplies its own DEX when only the REST fallback knows it. */
export function getPerpDexAccounts(
	balances: Pick<
		AccountBalances,
		"allDexClearinghouseStates" | "dex" | "marginSummary" | "perpSummary" | "withdrawable"
	>,
): PerpDexAccount[] {
	const accounts: PerpDexAccount[] = balances.allDexClearinghouseStates.map(([dex, state]) => ({
		dex,
		marginSummary: state?.marginSummary ?? null,
		perpSummary: state?.crossMarginSummary ?? null,
		withdrawable: state?.withdrawable ?? "0",
	}));
	if (accounts.some((account) => account.dex === balances.dex)) return accounts;
	const { dex, marginSummary, perpSummary, withdrawable } = balances;
	return [...accounts, { dex, marginSummary, perpSummary, withdrawable }];
}

/**
 * The Balances list and its count need a Manual account's spot balances, its main balance from the all-DEX snapshot
 * whatever market is selected, and one readable account value per DEX. Without them the snapshot has not arrived yet:
 * the other rows are not complete and prove nothing empty.
 */
export function isManualSnapshotIncomplete({
	accountAbstraction,
	accounts,
	allDexClearinghouseStates,
	hasOwnerBalanceSnapshots,
}: Pick<AccountBalances, "accountAbstraction" | "allDexClearinghouseStates" | "hasOwnerBalanceSnapshots"> & {
	accounts: readonly PerpDexAccount[];
}): boolean {
	if (accountAbstraction !== "disabled") return false;
	return (
		!hasOwnerBalanceSnapshots ||
		!allDexClearinghouseStates.some(([dex]) => dex === "") ||
		new Set(accounts.map(({ dex }) => dex)).size !== accounts.length ||
		accounts.some(
			({ marginSummary, perpSummary }) => !toBig(marginSummary?.accountValue) || !toBig(perpSummary?.accountValue),
		)
	);
}

const UNKNOWN_COLLATERAL_ASSET = "—";

/**
 * A Manual account holds a separate balance on every DEX, so each one with a value is a row whatever market is
 * selected. The trade capacity belongs to the selected market, hence to its DEX's row alone. A DEX the market
 * catalog does not know yet has no token name and no USD value.
 */
export function getManualPerpBalanceRows({
	accounts,
	collateralTokenByDex,
	selectedDex,
	tokenUsdPrices,
	tokenUsdPricesReady,
	tradeAvailable,
}: {
	accounts: readonly PerpDexAccount[];
	collateralTokenByDex: ReadonlyMap<string, string>;
	selectedDex: string;
	tokenUsdPrices?: TokenUsdPrices;
	tokenUsdPricesReady?: boolean;
	tradeAvailable?: string | null;
}): BalanceRow[] {
	return accounts.flatMap(({ dex, marginSummary, perpSummary, withdrawable }) => {
		const collateralToken = collateralTokenByDex.get(dex);
		const rows = getPerpBalanceRows(perpSummary, undefined, "disabled", withdrawable, {
			marginSummary,
			quoteToken: collateralToken,
			tokenUsdPrices,
			tokenUsdPricesReady,
			tradeAvailable: dex === selectedDex ? tradeAvailable : undefined,
		});
		return rows.map((row) =>
			collateralToken ? { ...row, dex } : { ...row, dex, asset: UNKNOWN_COLLATERAL_ASSET, usdValue: null },
		);
	});
}

export function getSpotBalanceRows(
	spotBalances: SpotBalance[] | null | undefined,
	accountAbstraction: AccountAbstraction | null,
	tokenUsdPrices?: TokenUsdPrices,
	sharedQuoteToken = DEFAULT_QUOTE_TOKEN,
	tokenUsdPricesReady = true,
): BalanceRow[] {
	if (!isSupportedAccountAbstraction(accountAbstraction)) return [];
	const rows: BalanceRow[] = [];
	const shouldHideSharedQuote = isQuoteBalanceSharedWithPerps(accountAbstraction);

	for (const balance of spotBalances ?? []) {
		if (shouldHideSharedQuote && balance.coin === sharedQuoteToken) continue;

		const total = toBig(balance.total);
		if (!total || total.eq(0)) continue;

		rows.push({
			asset: balance.coin,
			type: "spot",
			available: getSpotTransferableValue(balance),
			transferable: getSpotTransferableValue(balance),
			inOrder: balance.hold ?? "0",
			total: balance.total ?? "0",
			usdValue: getSpotUsdValue(balance, tokenUsdPrices, tokenUsdPricesReady),
			entryNtl: balance.entryNtl ?? "0",
		});
	}

	rows.sort((a, b) => toSafeBig(b.usdValue).cmp(toSafeBig(a.usdValue)));
	return rows;
}

export function getBalanceRowDisplayAvailable(row: BalanceRow): string | null {
	return row.tradeAvailable === undefined ? row.available : row.tradeAvailable;
}

export function getBalanceRows(
	perpSummary: PerpSummary | null | undefined,
	spotBalances: SpotBalance[] | null | undefined,
	accountAbstraction: AccountAbstraction | null,
	withdrawable?: string | number | null,
	tokenUsdPrices?: TokenUsdPrices,
): BalanceRow[] {
	return [
		...getPerpBalanceRows(perpSummary, spotBalances, accountAbstraction, withdrawable),
		...getSpotBalanceRows(spotBalances, accountAbstraction, tokenUsdPrices),
	];
}

export function getTotalUsdValue(rows: BalanceRow[]): number {
	return rows.reduce((sum, row) => Big(sum).plus(toSafeBig(row.usdValue)).toNumber(), 0);
}

const ALWAYS_SHOWN_BALANCE_ASSET = "HYPE";

/**
 * Keeps rows worth at least `minUsd`, and the HYPE row whatever its value, as the official terminal does.
 * A row whose value is not known yet stays: it is not known to be small.
 */
export function filterBalanceRowsByUsdValue(rows: BalanceRow[], minUsd: number): BalanceRow[] {
	return rows.filter(
		(row) => row.asset === ALWAYS_SHOWN_BALANCE_ASSET || row.usdValue === null || toSafeBig(row.usdValue).gte(minUsd),
	);
}
